/* LetterSteward — app shell. Everything runs in this tab; nothing is stored except (optionally) the AI key. */
(() => {
  'use strict';
  const D = window.RAO_DETECT, S = window.LS_SCRUB, SUM = window.LS_SUM, AI = window.LS_AI;
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (_) { } } };
  const stamp = () => new Date().toISOString().slice(0, 10);

  const st = { docs: [], nextId: 1, extra: [], dirty: true, out: new Map(), active: null, issues: [], sum: null, packet: '', qa: [], drafts: {}, provider: store.get('ls.provider') || 'anthropic', gateOK: false };

  let tt; function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200); }

  // ---------- learner ----------
  function learner() {
    const parts = $('#lnName').value.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return { first: '', last: '', aliases: [] };
    return { first: parts[0], middle: parts.length > 2 ? parts.slice(1, -1).join(' ') : '', last: parts.length > 1 ? parts[parts.length - 1] : '', aliases: parts.length === 1 ? [parts[0]] : [] };
  }
  let nameT; $('#lnName').addEventListener('input', () => { clearTimeout(nameT); nameT = setTimeout(() => { st.dirty = true; refresh(); }, 400); });

  // ---------- documents ----------
  function kindOf(name, text) { const c = D.classify(name, text); return c === 'ps' ? 'ps' : c === 'cv' ? 'cv' : 'other'; }
  function addDoc(name, text) {
    text = String(text || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');
    if (!text.trim()) { toast(`${name}: no readable text found.`); return; }
    const d = { id: st.nextId++, name, kind: kindOf(name, text), text, overrides: {}, manual: [], spans: [] };
    st.docs.push(d); st.active = d.id;
    if (!$('#lnName').value.trim()) { const g = D.guessApplicant(name, text); if (g && (g.first || g.last)) { $('#lnName').value = [g.first, g.middle, g.last].filter(Boolean).join(' '); toast('Learner name found in the document. Check it.'); } }
    st.dirty = true; refresh();
  }
  function renderFiles() {
    $('#files').innerHTML = st.docs.map(d => `<span class="file">${esc(d.name)}<button class="x" data-del="${d.id}" aria-label="Remove ${esc(d.name)}">✕</button></span>`).join('');
  }
  $('#files').addEventListener('click', e => { const id = +e.target.dataset.del; if (!id) return; st.docs = st.docs.filter(d => d.id !== id); st.dirty = true; refresh(); });
  $('#btnPaste').addEventListener('click', () => { $('#pasteText').value = ''; $('#dlgPaste').showModal(); });
  $('#dlgPaste').addEventListener('close', () => { if ($('#dlgPaste').returnValue === 'ok') addDoc(`Pasted text ${st.docs.length + 1}`, $('#pasteText').value); });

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
      if (text.replace(/\s/g, '').length < 40 * pdf.numPages) throw new Error('looks like a scanned image with no text. Paste the text instead.');
      return text;
    } finally { try { await task.destroy(); } catch (_) { } }
  }
  async function readFile(f) {
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    try {
      if (ext === 'pdf' || f.type === 'application/pdf') return addDoc(f.name, await readPdf(await f.arrayBuffer()));
      if (ext === 'docx') return addDoc(f.name, (await window.mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() })).value);
      if (ext === 'doc') throw new Error('old .doc files are not supported. Save as .docx or PDF.');
      if (ext === 'rtf') { const raw = await f.text(); return addDoc(f.name, raw.replace(/\\par[d]?/g, '\n').replace(/\{\*?\\[^{}]+}|[{}]|\\[a-z]+-?\d* ?/gi, '')); }
      return addDoc(f.name, await f.text());
    } catch (e) { toast(`${f.name}: ${e.message}`); }
  }
  const readFiles = async files => { for (const f of files) await readFile(f); };
  $('#fileIn').addEventListener('change', e => { readFiles([...e.target.files]); e.target.value = ''; });
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => readFiles([...e.dataTransfer.files]));
  window.addEventListener('dragover', e => e.preventDefault()); window.addEventListener('drop', e => e.preventDefault());

  // ---------- scrubbing (strict by default) ----------
  const cats = () => S.catsFor('strict');
  // file names can contain the learner's name, so exported and sent documents are labelled by kind only
  const KIND = { ps: 'Personal statement', cv: 'CV', other: 'Document' };
  const label = (o, i) => `${KIND[o.doc.kind] || 'Document'} ${i + 1}`;
  function scrub() {
    if (st.dirty) { st.learned = S.detectAll(st.docs, { learner: learner(), customRedact: st.extra }).learned; st.dirty = false; }
    const r = S.scrubAll(st.docs, { cats: cats() });
    st.key = r.key; st.maps = r.maps;
    const l = learner(), full = [l.first, l.last].filter(Boolean).join(' ');
    if (full) st.key.set('[name]', { orig: full });
    st.out = new Map(st.docs.map((d, i) => [d.id, { doc: d, ...r.docs[i] }]));
    st.issues = S.validate(combined(), l);
  }
  const combined = () => [...st.out.values()].map((o, i) => `=== ${label(o, i)} ===\n\n${o.text}`).join('\n\n');
  function scrubLine(t) {
    t = String(t || '').trim(); if (!t) return '';
    const d = { id: 'line', text: t, overrides: {}, manual: [] };
    S.detectAll([d], { learner: learner(), customRedact: st.extra, learned: st.learned });
    // reuse the documents' numbering so [PERSON 2] in an answer is the same [PERSON 2] as in the documents
    const maps = Object.fromEntries(Object.entries(st.maps || { person: new Map(), school: new Map(), institution: new Map() }).map(([k, m]) => [k, new Map(m)]));
    return S.render(d, cats(), maps, null).text;
  }

  function refresh() {
    renderFiles();
    const any = st.docs.length > 0;
    for (const id of ['#secScrub', '#secSum']) $(id).classList.toggle('hidden', !any);
    if (!any) { $('#secAI').classList.add('hidden'); return; }
    scrub(); renderScrub(); renderSummary();
  }

  function renderScrub() {
    if (!st.out.has(st.active)) st.active = st.docs[0].id;
    const removed = [...st.out.values()].reduce((n, o) => n + o.segs.filter(s => s.t === 'red').length, 0);
    const block = st.issues.filter(i => i.severity === 'block');
    $('#scrubStatus').innerHTML = `${removed} item${removed === 1 ? '' : 's'} removed · ` + (block.length
      ? `<span class="bad" title="${esc(block.map(i => `${i.kind}: …${i.ex[0] || ''}…`).join('\n'))}">⛔ check: ${esc(block.map(i => i.kind.toLowerCase()).join(', '))}</span>`
      : st.issues.length ? `<span class="warnc" title="${esc(st.issues.map(i => `${i.kind}: …${i.ex[0] || ''}…`).join('\n'))}">⚠️ ${esc(st.issues.map(i => i.kind.toLowerCase()).join(', '))}</span>` : '<span class="good">✓ leak check clear</span>');
    $('#docTabs').innerHTML = st.docs.length < 2 ? '' : st.docs.map(d => `<button data-id="${d.id}" class="${d.id === st.active ? 'on' : ''}">${esc(d.name)}</button>`).join('');
    const o = st.out.get(st.active);
    $('#docView').innerHTML = o.segs.map(s => s.t === 'text' ? esc(s.v)
      : s.t === 'red' ? `<mark class="red" data-k="${S.spKey(s.sp)}" title="Removed: “${esc(s.orig)}”. Click to keep.">${esc(s.v)}</mark>`
      : `<mark class="kept" data-k="${S.spKey(s.sp)}" title="Kept. Click to remove.">${esc(s.v)}</mark>`).join('');
  }
  $('#docTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.active = +b.dataset.id; renderScrub(); });
  $('#docView').addEventListener('click', e => {
    const m = e.target.closest('mark'); if (!m) return;
    const o = st.out.get(st.active), sp = o.doc.spans.find(x => S.spKey(x) === m.dataset.k); if (!sp) return;
    o.doc.overrides[m.dataset.k] = !S.isOn(o.doc, sp, cats());
    scrub(); renderScrub(); renderSummary();
  });
  function addTerm() {
    let t = ($('#addTerm').value || String(window.getSelection() || '')).trim().replace(/\s+/g, ' ');
    if (t.length < 2 || t.length > 120 || /\[[A-Za-z]/.test(t)) { toast('Type a word or phrase to remove (or select one in the text).'); return; }
    if (!st.extra.includes(t)) st.extra.push(t);
    $('#addTerm').value = ''; st.dirty = true; refresh(); toast(`Removed “${t}” everywhere.`);
  }
  $('#btnAddTerm').addEventListener('mousedown', e => e.preventDefault()); // keep a text selection alive
  $('#btnAddTerm').addEventListener('click', addTerm);
  $('#addTerm').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addTerm(); } });

  function download(name, text) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const guard = () => !st.issues.some(i => i.severity === 'block') || confirm('The leak check still flags possible identifiers. Download anyway?');
  $('#btnDlScrubbed').addEventListener('click', () => { if (guard()) download(`scrubbed-${stamp()}.txt`, combined()); });

  // ---------- summary ----------
  function renderSummary() {
    st.sum = SUM.summarize([...st.out.values()].map((o, i) => ({ name: label(o, i), kind: o.doc.kind, text: o.text })));
    st.packet = SUM.packet(st.sum);
    const pts = SUM.points(st.sum);
    $('#points').innerHTML = pts.length ? pts.map(p => `<div class="point"><b>${esc(p.label)}</b><span>${esc(p.quote)}</span></div>`).join('') : '<p class="muted">Not enough text yet.</p>';
    $('#tips').innerHTML = SUM.TIPS.map(t => `<li>${esc(t)}</li>`).join('');
    $('#glance').innerHTML = st.sum.sections.map(s => `<li><b>${esc(s.label)}</b> ${s.items.length}</li>`).join('') || `<li>${st.sum.words.toLocaleString()} words</li>`;
  }
  $('#btnCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(st.packet); toast('Copied.'); } catch (_) { toast('Copy failed. Use Download.'); } });
  $('#btnDl').addEventListener('click', () => { if (guard()) download(`summary-${stamp()}.txt`, st.packet + '\n\n\n' + combined()); });

  // ---------- AI assist ----------
  for (const [k, p] of Object.entries(AI.PROVIDERS)) $('#aiProvider').add(new Option(p.label, k));
  const sessionKeys = {};
  function loadProvider() {
    const p = st.provider; $('#aiProvider').value = p;
    $('#aiModel').value = store.get('ls.model.' + p) || AI.PROVIDERS[p].model;
    $('#aiKey').value = sessionKeys[p] || store.get('ls.key.' + p) || ''; $('#aiKey').placeholder = `API key (${AI.PROVIDERS[p].keyHint})`;
    $('#aiRemember').checked = !!store.get('ls.key.' + p);
  }
  $('#aiProvider').addEventListener('change', () => { st.provider = $('#aiProvider').value; store.set('ls.provider', st.provider); loadProvider(); });
  $('#aiModel').addEventListener('change', () => store.set('ls.model.' + st.provider, $('#aiModel').value.trim() || null));
  $('#aiKey').addEventListener('input', () => { sessionKeys[st.provider] = $('#aiKey').value.trim(); if ($('#aiRemember').checked) store.set('ls.key.' + st.provider, sessionKeys[st.provider] || null); });
  $('#aiRemember').addEventListener('change', () => store.set('ls.key.' + st.provider, $('#aiRemember').checked ? ($('#aiKey').value.trim() || null) : null));
  $('#tones').innerHTML = Object.entries(SUM.TONES).map(([k, t]) => `<label class="chip-check" title="${esc(t.guide)}"><input type="checkbox" value="${k}" checked><span>${esc(t.label)}</span></label>`).join('');
  $('#btnAI').addEventListener('click', () => { $('#secAI').classList.remove('hidden'); loadProvider(); $('#secAI').scrollIntoView({ behavior: 'smooth' }); });
  $('#btnAIClose').addEventListener('click', () => $('#secAI').classList.add('hidden'));

  function material() {
    return {
      summaryText: st.packet, purpose: scrubLine($('#aiFor').value), length: 450,
      docs: [...st.out.values()].map((o, i) => ({ name: label(o, i), text: o.text })),
      qa: st.qa.map(x => ({ q: x.q, a: scrubLine(x.a) })),
    };
  }
  // confirm once per session; the outgoing text is always re-checked for hard identifiers
  function gate() {
    return new Promise(res => {
      const hard = st.issues.filter(i => i.severity === 'block');
      if (st.gateOK && !hard.length) return res(true);
      $('#gateProv').textContent = AI.PROVIDERS[st.provider].label;
      $('#gateIssues').innerHTML = hard.length ? `<p class="issue">⛔ Leak check flags: ${hard.map(i => `${esc(i.kind)} (…${esc(i.ex[0] || '')}…)`).join('; ')}</p>` : '';
      $('#gateChk').checked = false; $('#gateOk').disabled = true;
      const dlg = $('#dlgGate');
      dlg.addEventListener('close', () => { const ok = dlg.returnValue === 'ok'; if (ok && !hard.length) st.gateOK = true; res(ok); }, { once: true });
      dlg.showModal();
    });
  }
  $('#gateChk').addEventListener('change', () => { $('#gateOk').disabled = !$('#gateChk').checked; });
  function outgoingOK(text) {
    const hard = S.validate(text, learner()).filter(i => ["Learner's name", 'Email address', 'Phone / fax number', 'Social Security number', 'Record / account number'].includes(i.kind));
    if (hard.length) toast(`Not sent: the text still contains ${hard.map(i => i.kind.toLowerCase()).join(', ')}. Remove it in step 2.`);
    return !hard.length;
  }
  function ready() {
    if (!$('#aiKey').value.trim()) { toast(`Enter your ${AI.PROVIDERS[st.provider].label} API key.`); $('#aiKey').focus(); return false; }
    return true;
  }
  const call = (msg, signal) => AI.draft(st.provider, { key: $('#aiKey').value.trim(), model: $('#aiModel').value.trim() || AI.PROVIDERS[st.provider].model, system: msg.system, user: msg.user, signal });

  // questions
  $('#btnAsk').addEventListener('click', async () => {
    if (!ready() || !(await gate())) return;
    const msg = AI.buildQuestions(material()); if (!outgoingOK(msg.user)) return;
    $('#btnAsk').disabled = true; $('#qa').innerHTML = '<div class="spinner"></div>';
    try {
      const r = await call(msg);
      const qs = AI.parseQuestions(r.text);
      st.qa = qs.map(q => ({ q, a: '' })); renderQA();
      if (!qs.length) $('#qa').innerHTML = '<p class="muted">No questions came back. Try again.</p>';
    } catch (e) { $('#qa').innerHTML = `<p class="issue">${esc(e.message)}</p>`; }
    $('#btnAsk').disabled = false; $('#btnAsk').textContent = 'Ask again';
  });
  function renderQA() {
    $('#qa').innerHTML = st.qa.map((x, i) => `<label class="qa"><span>${esc(x.q)}</span><textarea rows="2" data-i="${i}" placeholder="Your answer (optional; names are removed before sending)">${esc(x.a)}</textarea></label>`).join('')
      + (st.qa.length ? '<p class="muted small">Answer what you can, then write drafts. Your answers come first in the letter.</p>' : '');
  }
  $('#qa').addEventListener('input', e => { const i = e.target.dataset.i; if (i != null) st.qa[+i].a = e.target.value; });

  // drafts
  let ctl = null;
  $('#btnDraft').addEventListener('click', async () => {
    const tones = $$('#tones input:checked').map(i => i.value);
    if (!tones.length) { toast('Pick at least one tone.'); return; }
    if (!ready() || !(await gate())) return;
    const m = material(); if (!outgoingOK(AI.build(m, 'balanced').user)) return;
    if (ctl) ctl.abort(); ctl = new AbortController(); const signal = ctl.signal;
    st.drafts = {}; for (const t of tones) st.drafts[t] = { status: 'loading' };
    renderDrafts();
    await Promise.all(tones.map(async t => {
      try { const r = await call(AI.build(m, t), signal); Object.assign(st.drafts[t], { status: 'done', ...AI.split(r.text), model: r.model, truncated: r.truncated }); }
      catch (e) { if (e.name === 'AbortError') return; Object.assign(st.drafts[t], { status: 'error', error: e.message }); }
      renderDrafts();
    }));
  });
  const shown = t => $('#restoreNames').checked ? S.restore(t, st.key) : t;
  function renderDrafts() {
    const ks = Object.keys(st.drafts); $('#restoreWrap').classList.toggle('hidden', !ks.length);
    $('#drafts').style.setProperty('--n', Math.max(1, ks.length));
    const ro = $('#restoreNames').checked;
    $('#drafts').innerHTML = ks.map(k => {
      const d = st.drafts[k], t = SUM.TONES[k];
      const body = d.status === 'loading' ? '<div class="spinner"></div>'
        : d.status === 'error' ? `<p class="issue">${esc(d.error)}</p>`
        : `<div class="letter" contenteditable="${ro ? 'false' : 'true'}" data-tone="${k}">${esc(shown(d.letter))}</div>
           ${d.truncated ? '<p class="issue small">Cut off; try again.</p>' : ''}
           ${d.notes ? `<details class="notes"><summary>Notes</summary>${esc(shown(d.notes)).replace(/\n/g, '<br>')}</details>` : ''}
           <div class="btns"><button data-copy="${k}">Copy</button><button data-dl="${k}">Download</button></div>`;
      return `<div class="draft"><h4>${esc(t.label)}</h4>${body}</div>`;
    }).join('');
  }
  $('#restoreNames').addEventListener('change', renderDrafts);
  $('#drafts').addEventListener('input', e => { const el = e.target.closest('.letter'); if (el && !$('#restoreNames').checked) st.drafts[el.dataset.tone].letter = el.innerText; });
  $('#drafts').addEventListener('click', async e => {
    const k = e.target.dataset.copy || e.target.dataset.dl; if (!k) return;
    const text = $(`.letter[data-tone="${k}"]`).innerText;
    if (e.target.dataset.copy) { try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch (_) { toast('Copy failed.'); } }
    else download(`draft-${k}-${stamp()}.txt`, text);
  });

  // ---------- misc ----------
  $('#btnAbout').addEventListener('click', () => $('#dlgAbout').showModal());
  $('#btnClear').addEventListener('click', () => {
    if (st.docs.length && !confirm('Erase all documents and drafts from this page?')) return;
    if (ctl) ctl.abort();
    Object.assign(st, { docs: [], extra: [], dirty: true, out: new Map(), qa: [], drafts: {}, issues: [] });
    $('#lnName').value = ''; $('#aiFor').value = ''; $('#qa').innerHTML = ''; $('#drafts').innerHTML = ''; $('#btnAsk').textContent = 'Ask me questions';
    refresh(); window.scrollTo(0, 0);
  });
  window.addEventListener('beforeunload', e => { if (st.docs.length) { e.preventDefault(); e.returnValue = ''; } });
  refresh();
})();
