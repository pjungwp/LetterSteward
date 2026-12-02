/* LetterSteward — app shell. Everything runs in this tab; nothing is stored except (optionally) the AI key. */
(() => {
  'use strict';
  const D = window.RAO_DETECT, S = window.LS_SCRUB, SUM = window.LS_SUM, AI = window.LS_AI;
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const list = v => String(v || '').split(/[,;\n]/).map(x => x.trim()).filter(x => x.length >= 2);
  const store = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (_) { } } };

  const KINDS = { ps: 'Personal statement', cv: 'CV / resume', eval: 'Evaluation / prior letter', other: 'Other' };
  const st = {
    docs: [], nextId: 1, level: 'standard', catOv: {}, dirty: true, result: null, active: null, sum: null, packetText: '',
    drafts: {}, provider: store.get('ls.provider') || 'anthropic',
  };

  // ---------- toast ----------
  let tt; function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200); }

  // ---------- navigation ----------
  function go(view) {
    if ((view === 'review' || view === 'summary' || view === 'drafts') && !hasContent()) { toast('Add at least one document or your notes first.'); view = 'inputs'; }
    if (view !== 'inputs') ensureScrubbed();
    $$('.view').forEach(v => v.classList.toggle('hidden', v.id !== 'view-' + view));
    $$('#steps button').forEach(b => b.classList.toggle('on', b.dataset.view === view));
    if (view === 'review') renderReview();
    if (view === 'summary') renderSummary();
    if (view === 'drafts') renderDraftsSetup();
    window.scrollTo(0, 0);
  }
  $$('#steps button').forEach(b => b.addEventListener('click', () => go(b.dataset.view)));
  $$('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));

  // ---------- inputs ----------
  const learner = () => ({ first: $('#lnFirst').value.trim(), middle: $('#lnMiddle').value.trim(), last: $('#lnLast').value.trim(), aliases: list($('#lnAliases').value) });
  const typeKey = () => $('#wType').value;
  const notesText = () => $('#wNotes').value.trim();
  const hasContent = () => st.docs.length > 0 || notesText().length > 0;
  for (const sel of ['#wType', '#wType2']) { const el = $(sel); for (const [k, t] of Object.entries(SUM.TYPES)) el.add(new Option(t.label, k)); }
  $('#wType').addEventListener('change', () => { $('#wType2').value = typeKey(); });
  $('#wType2').addEventListener('change', () => { $('#wType').value = $('#wType2').value; renderSummary(); });
  for (const id of ['#lnFirst', '#lnMiddle', '#lnLast', '#lnAliases', '#alwaysRemove', '#keepList', '#wNotes']) $(id).addEventListener('input', () => { st.dirty = true; });
  for (const [k, t] of Object.entries(KINDS)) $('#pasteKind').add(new Option(t, k));

  function guessKind(name, text) {
    const c = D.classify(name, text);
    if (c === 'ps') return 'ps'; if (c === 'cv') return 'cv'; if (c === 'lor' || c === 'mspe') return 'eval';
    if (/curriculum vitae|\bresume\b|\bcv\b/i.test(name)) return 'cv';
    return 'other';
  }
  function addDoc(name, text, kind) {
    text = String(text || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');
    if (!text.trim()) { toast(`${name}: no readable text found.`); return; }
    const d = { id: st.nextId++, name: name || `Document ${st.nextId - 1}`, kind: kind || guessKind(name, text), text, overrides: {}, manual: [], spans: [] };
    st.docs.push(d); st.dirty = true;
    // fill in the learner's name from the document when the fields are empty
    if (!$('#lnFirst').value && !$('#lnLast').value) {
      const g = D.guessApplicant(name, text);
      if (g && (g.first || g.last)) { $('#lnFirst').value = g.first || ''; $('#lnMiddle').value = g.middle || ''; $('#lnLast').value = g.last || ''; toast(`Learner name guessed from "${name}". Please check it.`); }
    }
    renderDocList();
  }
  function renderDocList() {
    const el = $('#docList');
    if (!st.docs.length) { el.innerHTML = '<p class="muted small">No documents yet.</p>'; return; }
    el.innerHTML = st.docs.map(d => `<div class="doc-row" data-id="${d.id}">
      <input class="dname" value="${esc(d.name)}" aria-label="Document name">
      <select class="dkind" aria-label="Kind">${Object.entries(KINDS).map(([k, t]) => `<option value="${k}"${k === d.kind ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <span class="muted small">${(d.text.match(/\S+/g) || []).length.toLocaleString()} words</span>
      <button class="ghost dview">View original</button>
      <button class="ghost danger ddel" aria-label="Remove">Remove</button>
    </div>`).join('');
  }
  $('#docList').addEventListener('input', e => { const row = e.target.closest('.doc-row'); if (!row) return; const d = st.docs.find(x => x.id === +row.dataset.id); if (e.target.classList.contains('dname')) d.name = e.target.value; });
  $('#docList').addEventListener('change', e => { const row = e.target.closest('.doc-row'); if (!row) return; const d = st.docs.find(x => x.id === +row.dataset.id); if (e.target.classList.contains('dkind')) { d.kind = e.target.value; st.dirty = true; } });
  $('#docList').addEventListener('click', e => {
    const row = e.target.closest('.doc-row'); if (!row) return; const d = st.docs.find(x => x.id === +row.dataset.id);
    if (e.target.classList.contains('ddel')) { st.docs = st.docs.filter(x => x !== d); st.dirty = true; renderDocList(); }
    if (e.target.classList.contains('dview')) { const w = $('#pasteText'); $('#pasteName').value = d.name; $('#pasteKind').value = d.kind; w.value = d.text; $('#dlgPaste').dataset.edit = d.id; $('#pasteOk').textContent = 'Save'; $('#dlgPaste').showModal(); }
  });
  $('#btnPaste').addEventListener('click', () => { $('#pasteName').value = ''; $('#pasteText').value = ''; $('#pasteKind').value = 'ps'; delete $('#dlgPaste').dataset.edit; $('#pasteOk').textContent = 'Add'; $('#dlgPaste').showModal(); });
  $('#dlgPaste').addEventListener('close', () => {
    const dlg = $('#dlgPaste'); if (dlg.returnValue !== 'ok') return;
    const name = $('#pasteName').value.trim() || KINDS[$('#pasteKind').value], text = $('#pasteText').value, kind = $('#pasteKind').value;
    if (dlg.dataset.edit) { const d = st.docs.find(x => x.id === +dlg.dataset.edit); if (d) { d.name = name; d.kind = kind; d.text = text.replace(/\r\n?/g, '\n'); d.overrides = {}; st.dirty = true; renderDocList(); } }
    else addDoc(name, text, kind);
  });

  // ---------- file reading ----------
  if (window.pdfjsLib) window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
  async function readPdf(buf) {
    const task = window.pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, verbosity: 0 });
    const pdf = await task.promise; let text = '';
    try {
      for (let p = 1; p <= pdf.numPages; p++) {
        const tc = await (await pdf.getPage(p)).getTextContent(); let lastY = null, lastEnd = null, lineStart = true;
        if (p > 1) text += '\n\n';
        for (const it of tc.items) {
          if (!('str' in it)) continue;
          const x = it.transform[4], y = it.transform[5];
          if (lastY !== null && Math.abs(y - lastY) > 2 && !text.endsWith('\n')) { text += '\n'; lineStart = true; }
          else if (lastEnd !== null && x - lastEnd > 1.5 && !/\s$/.test(text) && !/^\s/.test(it.str) && it.str && !lineStart) text += ' ';
          if (it.str) { text += it.str; lineStart = false; }
          if (it.hasEOL) { text += '\n'; lineStart = true; }
          lastY = y; lastEnd = x + (it.width || 0);
        }
      }
      if (text.replace(/\s/g, '').length < 40 * pdf.numPages) throw new Error('This PDF looks like a scanned image with no readable text. Paste the text instead.');
      return text;
    } finally { try { await task.destroy(); } catch (_) { } }
  }
  async function readFile(f) {
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    try {
      if (ext === 'pdf' || f.type === 'application/pdf') return addDoc(f.name, await readPdf(await f.arrayBuffer()));
      if (ext === 'docx') { const r = await window.mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() }); return addDoc(f.name, r.value); }
      if (ext === 'doc') throw new Error('Old .doc files are not supported. Save as .docx or PDF, or paste the text.');
      if (ext === 'rtf') { const raw = await f.text(); return addDoc(f.name, raw.replace(/\\par[d]?/g, '\n').replace(/\{\*?\\[^{}]+}|[{}]|\\[a-z]+-?\d* ?/gi, '')); }
      return addDoc(f.name, await f.text());
    } catch (e) { toast(`${f.name}: ${e.message}`); }
  }
  async function readFiles(files) { for (const f of files) await readFile(f); }
  $('#fileIn').addEventListener('change', e => { readFiles([...e.target.files]); e.target.value = ''; });
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => readFiles([...e.dataTransfer.files]));
  window.addEventListener('dragover', e => e.preventDefault()); window.addEventListener('drop', e => e.preventDefault());

  // ---------- scrubbing ----------
  function allDocs() {
    const docs = [...st.docs];
    const n = notesText();
    if (n) { if (!st.notesDoc) st.notesDoc = { id: 'notes', name: 'Your observations', kind: 'notes', overrides: {}, manual: [], spans: [] }; if (st.notesDoc.text !== n) { st.notesDoc.text = n; st.notesDoc.overrides = {}; } docs.push(st.notesDoc); }
    return docs;
  }
  function cats() { const c = S.catsFor(st.level); for (const [k, v] of Object.entries(st.catOv)) c[k] = v; return c; }
  function ensureScrubbed() {
    if (st.dirty) {
      S.detectAll(allDocs(), { learner: learner(), customRedact: list($('#alwaysRemove').value), keep: list($('#keepList').value) });
      st.dirty = false;
    }
    recompute();
  }
  function recompute() {
    const docs = allDocs();
    st.result = S.scrubAll(docs, { cats: cats() });
    const l = learner(), full = [l.first, l.last].filter(Boolean).join(' ') || (l.aliases[0] || '');
    if (full) st.result.key.set('[LEARNER]', { orig: full, cat: 'applicant' });
    st.out = new Map(docs.map((d, i) => [d.id, { doc: d, ...st.result.docs[i] }]));
    st.issues = S.validate(scrubbedCombined(), l);
  }
  // file names can contain the learner's name, so exported documents are labelled by kind only
  const safeLabel = (o, i) => o.doc.kind === 'notes' ? 'Your observations' : `${KINDS[o.doc.kind] || 'Document'} ${i + 1}`;
  const scrubbedCombined = () => [...st.out.values()].map((o, i) => `=== ${safeLabel(o, i)} ===\n\n${o.text}`).join('\n\n');

  // ---------- review ----------
  const CAT_GROUPS = [['Always recommended', S.ALWAYS], ['Optional', Object.keys(S.CATS).filter(k => !S.ALWAYS.includes(k))]];
  function renderReview() {
    $('#levels').innerHTML = Object.entries(S.LEVELS).map(([k, v]) => `<label class="level${k === st.level ? ' on' : ''}"><input type="radio" name="level" value="${k}"${k === st.level ? ' checked' : ''}><span><b>${v.label}</b><small>${v.desc}</small></span></label>`).join('');
    const c = cats(), counts = {};
    for (const o of st.out.values()) for (const sp of o.doc.spans) counts[sp.cat] = (counts[sp.cat] || 0) + 1;
    $('#cats').innerHTML = CAT_GROUPS.map(([g, ks]) => `<div class="small muted">${g}</div>` + ks.map(k => `<label class="check small"><input type="checkbox" data-cat="${k}"${c[k] ? ' checked' : ''}> ${esc(S.CATS[k].label)} <span class="count">${counts[k] || 0}</span></label>`).join('')).join('');
    const ids = [...st.out.keys()];
    if (!ids.includes(st.active)) st.active = ids[0];
    $('#docTabs').innerHTML = [...st.out.values()].map(o => `<button data-id="${o.doc.id}" class="${o.doc.id === st.active ? 'on' : ''}">${esc(o.doc.name)} <span class="count">${o.segs.filter(s => s.t === 'red').length}</span></button>`).join('');
    renderDocView(); renderChecks();
  }
  function renderDocView() {
    const o = st.out.get(st.active); if (!o) { $('#docView').innerHTML = ''; return; }
    $('#docView').innerHTML = o.segs.map(s => {
      if (s.t === 'text') return esc(s.v);
      const k = S.spKey(s.sp), lab = S.CATS[s.sp.cat] ? S.CATS[s.sp.cat].label : s.sp.cat, unsure = s.sp.conf === 'review' ? ' unsure' : '';
      return s.t === 'red'
        ? `<mark class="red${unsure}" data-k="${k}" title="${esc(lab)}${unsure ? ' (uncertain)' : ''}: “${esc(s.orig)}”. Click to keep.">${esc(s.v)}</mark>`
        : `<mark class="kept${unsure}" data-k="${k}" title="${esc(lab)}: kept. Click to remove.">${esc(s.v)}</mark>`;
    }).join('');
  }
  function renderChecks() {
    const is = st.issues || [];
    $('#checks').innerHTML = !is.length ? '<p class="ok small">✓ No leftover identifiers found by the independent check. Still read through it yourself.</p>'
      : is.map(i => `<div class="issue ${i.severity}"><b>${i.severity === 'block' ? '⛔' : '⚠️'} ${esc(i.kind)}</b> ×${i.n}${i.ex.map(x => `<div class="ex">…${esc(x)}…</div>`).join('')}</div>`).join('') + '<p class="small muted">⛔ items must be fixed (or explicitly overridden) before AI drafting. Use “Remove more” to fix them.</p>';
    const b = $$('#steps button')[1]; b.classList.toggle('alert', is.some(i => i.severity === 'block'));
  }
  $('#levels').addEventListener('change', e => { if (e.target.name === 'level') { st.level = e.target.value; st.catOv = {}; recompute(); renderReview(); } });
  $('#cats').addEventListener('change', e => { const k = e.target.dataset.cat; if (!k) return; st.catOv[k] = e.target.checked; recompute(); renderReview(); });
  $('#docTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.active = isNaN(+b.dataset.id) ? b.dataset.id : +b.dataset.id; renderReview(); });
  $('#docView').addEventListener('click', e => {
    const m = e.target.closest('mark'); if (!m) return;
    const o = st.out.get(st.active), sp = o.doc.spans.find(x => S.spKey(x) === m.dataset.k); if (!sp) return;
    o.doc.overrides[m.dataset.k] = !S.isOn(o.doc, sp, cats());
    recompute(); renderReview();
  });
  function addTerms(terms) {
    const cur = list($('#alwaysRemove').value), add = terms.map(t => t.trim()).filter(t => t.length >= 2 && !cur.includes(t));
    if (!add.length) return;
    $('#alwaysRemove').value = [...cur, ...add].join(', '); st.dirty = true; ensureScrubbed(); renderReview(); toast(`Removing "${add.join('", "')}" everywhere.`);
  }
  $('#btnAddTerm').addEventListener('click', () => { addTerms([$('#addTerm').value]); $('#addTerm').value = ''; });
  $('#addTerm').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#btnAddTerm').click(); } });
  $('#btnRedactSel').addEventListener('click', () => {
    const t = String(window.getSelection() || '').trim();
    if (!t || /\[[A-Z]/.test(t)) { toast('Select some text in the document first (not a placeholder).'); return; }
    if (t.length > 120) { toast('Select a shorter phrase (up to 120 characters).'); return; }
    addTerms([t.replace(/\s+/g, ' ')]);
  });

  // ---------- downloads ----------
  function download(name, text) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const stamp = () => new Date().toISOString().slice(0, 10);
  const SCRUB_HEADER = () => `Scrubbed by LetterSteward on ${stamp()} (level: ${S.LEVELS[st.level].label}). Bracketed placeholders replace removed details. Review before sharing.\n\n`;
  function blockGuard() {
    if ((st.issues || []).some(i => i.severity === 'block')) return confirm('The leak check still flags possible identifiers (⛔). Download anyway?');
    return true;
  }
  $('#btnDlScrubbed').addEventListener('click', () => { ensureScrubbed(); if (blockGuard()) download(`scrubbed-documents-${stamp()}.txt`, SCRUB_HEADER() + scrubbedCombined()); });

  // ---------- summary ----------
  function buildSummary() {
    const docs = [...st.out.values()].map(o => ({ name: o.doc.name, kind: o.doc.kind, text: o.text }));
    st.sum = SUM.summarize(docs);
    const rel = scrubLine($('#wRel').value), purpose = scrubLine($('#wPurpose').value);
    st.prompts = SUM.prompts(st.sum, typeKey(), { relationship: rel });
    st.packetText = SUM.packet(st.sum, st.prompts, { purpose, relationship: rel });
  }
  function renderSummary() {
    buildSummary(); $('#wType2').value = typeKey();
    const s = st.sum, p = st.prompts;
    $('#sumTitle').textContent = `Summary for: ${p.type}`;
    const q = x => `<blockquote>${esc(x)}</blockquote>`;
    const left = `
      <div class="card"><h3>Suggested outline</h3><ol>${p.outline.map(o => `<li>${esc(o)}</li>`).join('')}</ol></div>
      <div class="card"><h3>Writing prompts</h3><ol class="prompts">${p.prompts.map(x => `<li><b>${esc(x.q)}</b>${x.hints.length ? `<ul>${x.hints.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ol></div>
      <div class="card"><h3>Tone phrase bank</h3>${Object.values(SUM.TONES).map(t => `<p><b>${esc(t.label)}</b>: <span class="muted">${esc(t.guide)}</span><br>${t.phrases.map(x => `<span class="chip">${esc(x)}</span>`).join(' ')}</p>`).join('')}</div>`;
    const right = `
      <div class="card"><h3>At a glance</h3><p class="small muted">${s.docs.length} source${s.docs.length === 1 ? '' : 's'}, ${s.words.toLocaleString()} words. ${s.sections.map(x => `${esc(x.label)}: ${x.items.length}`).join(' · ')}</p>
        <h4>Strongest themes</h4>${s.themes.slice(0, 6).map((t, i) => `<div class="theme"><div class="bar" style="--w:${Math.round(100 * t.score / (s.themes[0].score || 1))}%"></div><b>${i + 1}. ${esc(t.label)}</b>${t.evidence.slice(0, 2).map(e => q(e.s)).join('')}</div>`).join('') || '<p class="muted">Not enough text to find themes.</p>'}</div>
      ${s.quantified.length ? `<div class="card"><h3>Measurable accomplishments</h3><ul>${s.quantified.map(x => `<li>${esc(x.s)}</li>`).join('')}</ul></div>` : ''}
      ${s.leaderRoles.length ? `<div class="card"><h3>Leadership roles</h3><ul>${s.leaderRoles.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${s.sections.map(x => `<div class="card"><h3>${esc(x.label)} <span class="count">${x.items.length}</span></h3><ul>${x.items.slice(0, 12).map(i => `<li>${esc(i)}</li>`).join('')}${x.items.length > 12 ? `<li class="muted">… ${x.items.length - 12} more</li>` : ''}</ul></div>`).join('')}
      ${s.quotable.length ? `<div class="card"><h3>In their own words</h3>${s.quotable.map(x => q(x.s)).join('')}</div>` : ''}`;
    $('#sumBody').innerHTML = `<div>${left}</div><div>${right}</div>`;
  }
  $('#btnCopyPacket').addEventListener('click', async () => { try { await navigator.clipboard.writeText(st.packetText); toast('Summary copied.'); } catch (_) { toast('Copy failed. Use Download instead.'); } });
  $('#btnDlPacket').addEventListener('click', () => { if (blockGuard()) download(`summary-${stamp()}.txt`, st.packetText); });
  $('#btnDlAll').addEventListener('click', () => { if (blockGuard()) download(`summary-and-scrubbed-${stamp()}.txt`, st.packetText + '\n\n\n' + SCRUB_HEADER() + scrubbedCombined()); });

  // ---------- AI drafts ----------
  for (const [k, p] of Object.entries(AI.PROVIDERS)) $('#aiProvider').add(new Option(p.label, k));
  const keyFor = p => sessionKeys[p] || store.get('ls.key.' + p) || '';
  const sessionKeys = {};
  function loadProvider() {
    const p = st.provider; $('#aiProvider').value = p;
    $('#aiModel').value = store.get('ls.model.' + p) || AI.PROVIDERS[p].model;
    $('#aiKey').value = keyFor(p); $('#aiKey').placeholder = AI.PROVIDERS[p].keyHint;
    $('#aiRemember').checked = !!store.get('ls.key.' + p);
    $('#policyLink').href = AI.PROVIDERS[p].policy;
  }
  $('#aiProvider').addEventListener('change', () => { st.provider = $('#aiProvider').value; store.set('ls.provider', st.provider); loadProvider(); });
  $('#aiModel').addEventListener('change', () => store.set('ls.model.' + st.provider, $('#aiModel').value.trim() || null));
  $('#aiKey').addEventListener('input', () => { sessionKeys[st.provider] = $('#aiKey').value.trim(); if ($('#aiRemember').checked) store.set('ls.key.' + st.provider, sessionKeys[st.provider] || null); });
  $('#aiRemember').addEventListener('change', () => store.set('ls.key.' + st.provider, $('#aiRemember').checked ? ($('#aiKey').value.trim() || null) : null));
  $('#tones').innerHTML = Object.entries(SUM.TONES).map(([k, t]) => `<label class="check tone"><input type="checkbox" value="${k}" checked> <span><b>${esc(t.label)}</b><small>${esc(t.guide)}</small></span></label>`).join('');
  function material() {
    const notes = st.out.get('notes');
    return {
      summaryText: st.packetText, notes: notes ? notes.text : '',
      docs: [...st.out.values()].filter(o => o.doc.kind !== 'notes').map((o, i) => ({ name: safeLabel(o, i), text: o.text })),
      purpose: scrubLine($('#wPurpose').value), relationship: scrubLine($('#wRel').value),
      length: +$('#aiLen').value || 450, includeDocs: $('#aiScope').value === 'docs',
    };
  }
  // purpose and relationship lines are scrubbed with the same engine before they can be sent
  function scrubLine(t) {
    t = String(t || '').trim(); if (!t) return '';
    const d = { id: 'line', text: t, overrides: {}, manual: [] };
    S.detectAll([d], { learner: learner(), customRedact: list($('#alwaysRemove').value), keep: list($('#keepList').value) });
    return S.scrubAll([d], { cats: cats() }).docs[0].text;
  }
  const tonesOn = () => $$('#tones input:checked').map(i => i.value);
  function renderDraftsSetup() {
    loadProvider(); buildSummary();
    const m = material(), ex = AI.build(m, typeKey(), tonesOn()[0] || 'balanced');
    $('#aiPreview').textContent = `SYSTEM INSTRUCTIONS (${tonesOn().length || 1} request${tonesOn().length > 1 ? 's' : ''}, one per tone; only the tone line differs)\n\n${ex.system}\n\n────────\nUSER MESSAGE\n\n${ex.user}`;
    renderDrafts();
  }
  $('#aiScope').addEventListener('change', renderDraftsSetup); $('#aiLen').addEventListener('change', renderDraftsSetup); $('#tones').addEventListener('change', renderDraftsSetup);

  $('#btnGenerate').addEventListener('click', () => {
    if (!tonesOn().length) { toast('Choose at least one tone.'); return; }
    if (!$('#aiKey').value.trim()) { toast(`Enter your ${AI.PROVIDERS[st.provider].label} API key.`); $('#aiKey').focus(); return; }
    ensureScrubbed(); renderDraftsSetup();
    const is = st.issues || [], block = is.filter(i => i.severity === 'block');
    $('#gateProv').textContent = AI.PROVIDERS[st.provider].label;
    $('#gateIssues').innerHTML = is.length ? `<div class="issue ${block.length ? 'block' : 'warn'}"><b>${block.length ? '⛔ The leak check still flags possible identifiers:' : '⚠️ The leak check has warnings:'}</b>${is.map(i => `<div>${esc(i.kind)} ×${i.n}${i.ex[0] ? ` <span class="ex">…${esc(i.ex[0])}…</span>` : ''}</div>`).join('')}</div>${block.length ? '<label class="check"><input type="checkbox" class="gate"> I checked each flagged item and it is not an identifier.</label>' : ''}` : '<p class="ok">✓ The independent leak check found no leftover identifiers.</p>';
    $$('#dlgGate .gate').forEach(c => { c.checked = false; });
    $('#gateOk').disabled = true; $('#dlgGate').showModal();
  });
  $('#dlgGate').addEventListener('change', () => { $('#gateOk').disabled = !$$('#dlgGate .gate').every(c => c.checked); });
  $('#dlgGate').addEventListener('close', () => { if ($('#dlgGate').returnValue === 'ok') generate(); });

  let ctl = null;
  async function generate() {
    if (ctl) ctl.abort(); ctl = new AbortController();
    const prov = st.provider, key = $('#aiKey').value.trim(), model = $('#aiModel').value.trim() || AI.PROVIDERS[prov].model, m = material(), signal = ctl.signal;
    // last line of defence: re-check the exact outgoing text for the learner's name and direct identifiers
    const probe = AI.build(m, typeKey(), 'balanced').user, hard = S.validate(probe, learner()).filter(i => ['Learner\'s name', 'Email address', 'Phone / fax number', 'Social Security number', 'Record / account number'].includes(i.kind));
    if (hard.length) { toast(`Not sent: the outgoing text still contains ${hard.map(i => i.kind.toLowerCase()).join(', ')}. Fix it in step 2.`); return; }
    st.drafts = {}; for (const t of tonesOn()) st.drafts[t] = { status: 'loading', prov, model };
    renderDrafts();
    await Promise.all(tonesOn().map(async tone => {
      const msg = AI.build(m, typeKey(), tone);
      try { const r = await AI.draft(prov, { key, model, system: msg.system, user: msg.user, signal }); Object.assign(st.drafts[tone], { status: 'done', ...AI.split(r.text), model: r.model || model, truncated: r.truncated }); }
      catch (e) { if (e.name === 'AbortError') return; Object.assign(st.drafts[tone], { status: 'error', error: e.message }); }
      renderDrafts();
    }));
  }
  function shown(t) { return $('#restoreNames').checked ? S.restore(t, st.result.key) : t; }
  function renderDrafts() {
    const ks = Object.keys(st.drafts); $('#draftCard').hidden = !ks.length; if (!ks.length) return;
    $('#drafts').style.setProperty('--n', ks.length);
    $('#drafts').innerHTML = ks.map(k => {
      const d = st.drafts[k], t = SUM.TONES[k];
      const body = d.status === 'loading' ? '<div class="spinner" aria-label="Writing"></div><p class="muted small">Writing…</p>'
        : d.status === 'error' ? `<p class="issue block">${esc(d.error)}</p>`
        : `<div class="letter" contenteditable="${$('#restoreNames').checked ? 'false' : 'true'}" spellcheck="true" data-tone="${k}" title="${$('#restoreNames').checked ? 'Untick “Fill in real names” to edit' : 'You can edit this draft here'}">${esc(shown(d.letter))}</div>${d.truncated ? '<p class="issue warn small">The response was cut off. Try a shorter length.</p>' : ''}${d.notes ? `<details open class="notes"><summary>Notes for the writer</summary><div>${esc(shown(d.notes)).replace(/\n/g, '<br>')}</div></details>` : ''}
           <div class="btns"><button data-copy="${k}">Copy</button><button data-dl="${k}">Download .txt</button></div><p class="small muted">${esc(d.model || '')} · ${(d.letter.match(/\S+/g) || []).length} words</p>`;
      return `<div class="draft"><h3>${esc(t.label)}</h3>${body}</div>`;
    }).join('');
  }
  $('#restoreNames').addEventListener('change', renderDrafts);
  $('#drafts').addEventListener('input', e => { const el = e.target.closest('.letter'); if (!el) return; const d = st.drafts[el.dataset.tone]; d.letter = el.innerText; d.edited = true; });
  $('#drafts').addEventListener('click', async e => {
    const k = e.target.dataset.copy || e.target.dataset.dl; if (!k) return;
    const text = $(`.letter[data-tone="${k}"]`).innerText;
    if (e.target.dataset.copy) { try { await navigator.clipboard.writeText(text); toast('Draft copied.'); } catch (_) { toast('Copy failed.'); } }
    else download(`draft-${k}-${stamp()}.txt`, text);
  });

  // ---------- misc ----------
  $('#btnAbout').addEventListener('click', () => $('#dlgAbout').showModal());
  $('#btnClear').addEventListener('click', () => {
    if (!confirm('Erase all documents, names, notes and drafts from this page? (A remembered API key stays unless you untick “Remember”.)')) return;
    if (ctl) ctl.abort();
    $$('#view-inputs input, #view-inputs textarea').forEach(i => { i.value = ''; });
    Object.assign(st, { docs: [], notesDoc: null, catOv: {}, dirty: true, result: null, out: new Map(), sum: null, packetText: '', drafts: {}, issues: [] });
    renderDocList(); renderDrafts(); go('inputs'); toast('Cleared.');
  });
  window.addEventListener('beforeunload', e => { if (hasContent()) { e.preventDefault(); e.returnValue = ''; } });
  renderDocList(); loadProvider();
})();
