/* LetterSteward — app shell. Two views (Start, Writing brief) plus focused panels. Everything stays in this tab. */
(() => {
  'use strict';
  const D = window.RAO_DETECT, S = window.LS_SCRUB, SUM = window.LS_SUM, AI = window.LS_AI;
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (_) { } } };
  const stamp = () => new Date().toISOString().slice(0, 10);
  let tt; function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3400); }

  const KINDS = { ps: 'Personal statement', cv: 'CV', eval: 'Evaluation / prior letter', other: 'Other' };
  const fresh = () => ({
    docs: [], nextId: 1, notesDoc: null, extra: [], level: 'strict', catOv: {}, dirty: true, out: new Map(), key: new Map(), maps: null, learned: null,
    issues: [], reviewed: new Set(), okIssues: new Set(), active: null, brief: null, pstate: {}, showAll: false,
    questions: null, answers: [], skipped: new Set(), letter: '', coach: null, drafts: null, view: 'start',
  });
  let st = fresh();
  const ai = { provider: AI.PROVIDERS[store.get('ls.provider')] ? store.get('ls.provider') : 'relay', keys: {} };

  // ---------- views ----------
  function show(v) {
    if (v !== 'start' && !st.brief) v = 'start';
    st.view = v;
    $$('.view').forEach(x => x.classList.toggle('hidden', x.id !== 'v-' + v));
    hidePop();
    if (v === 'start') $('#btnPrepare').textContent = st.brief ? 'Back to writing brief' : 'Prepare writing brief';
    if (v === 'brief') renderBrief();
    if (v === 'privacy') renderPrivacy();
    if (v === 'docs') renderDocs();
    if (v === 'editor') renderEditor();
    if (v === 'ai') renderAI();
    window.scrollTo(0, 0);
  }
  // Browser / phone Back closes the open window, otherwise moves up inside the app: panel -> brief -> start.
  // Only view names go in the browser history.
  const LEVEL = { start: 0, brief: 1 }, lvl = v => LEVEL[v] ?? 2;
  let stack = [];
  const trail = window.AppBack.screens({
    at: () => ({ view: st.view }),
    go: ({ view }) => {
      if (view !== 'start' && !st.brief) return false;
      show(view);
      stack = stack.filter(x => x.n < history.state.n).concat({ v: view, n: history.state.n });
    },
    // close as Cancel, so Back never adds, sends or accepts anything
    back: () => { const d = $$('dialog[open]').pop(); if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close('cancel'); },
  });
  stack.push({ v: 'start', n: history.state.n });
  const showModal = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () { this.returnValue = ''; showModal.call(this); trail.panel(); };
  function nav(v) {
    if (v !== 'start' && !st.brief) v = 'start';
    const cur = stack[stack.length - 1].v;
    if (v === cur) return show(v);
    const up = [...stack].reverse().find(x => x.v === v);
    if (lvl(v) < lvl(cur) && up) { history.go(up.n - history.state.n); return; } // Back shows it
    show(v); trail.moved(); stack.push({ v, n: history.state.n });
  }
  $$('[data-back]').forEach(b => b.addEventListener('click', () => nav('brief')));
  document.addEventListener('app-home', e => { e.preventDefault(); nav('start'); }); // home keeps everything; the Start page offers a way back to the brief
  $('#btnNew').addEventListener('click', () => {
    if ((st.docs.length || st.letter) && !confirm('Start a new letter? This erases the current documents, brief and letter from this page.')) return;
    st = fresh(); notes.length = 0; for (const id of ['#obs', '#purpose', '#lnName', '#obs2', '#purpose2', '#lnName2']) $(id).value = '';
    renderFiles(); updatePrepare(); nav('start');
  });
  window.addEventListener('beforeunload', e => { if (st.docs.length || st.letter) { e.preventDefault(); e.returnValue = ''; } });

  // two copies of the inputs (Start and Manage documents) stay in sync
  for (const [a, b] of [['#obs', '#obs2'], ['#purpose', '#purpose2'], ['#lnName', '#lnName2']]) {
    $(a).addEventListener('input', () => { $(b).value = $(a).value; onInput(a); });
    $(b).addEventListener('input', () => { $(a).value = $(b).value; onInput(a); });
  }
  let inT; function onInput(id) { updatePrepare(); if (!st.brief) return; clearTimeout(inT); inT = setTimeout(() => { if (id !== '#purpose') st.dirty = true; if (id === '#obs') st.questions = null; prepare(false); }, 500); }
  const updatePrepare = () => { $('#btnPrepare').disabled = !(st.docs.length || $('#obs').value.trim()); };

  // ---------- learner ----------
  function learner() {
    const parts = $('#lnName').value.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return { first: '', last: '', aliases: [] };
    return { first: parts[0], middle: parts.length > 2 ? parts.slice(1, -1).join(' ') : '', last: parts.length > 1 ? parts[parts.length - 1] : '', aliases: parts.length === 1 ? [parts[0]] : [] };
  }

  // ---------- documents ----------
  const kindOf = (name, text) => S.docKind(name, text);
  function addDoc(name, text) {
    text = String(text || '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');
    if (!text.trim()) { fileNote(`${name}: no readable text found.`); return; }
    st.docs.push({ id: st.nextId++, name, kind: kindOf(name, text), text, overrides: {}, manual: [], spans: [] });
    st.dirty = true; renderFiles(); updatePrepare();
    if (st.brief) prepare(false);
    if (st.view === 'docs') renderDocs();
  }
  const notes = [];
  function fileNote(msg) { notes.push(msg); renderFiles(); toast(msg); }
  function renderFiles() {
    $('#files').innerHTML = st.docs.map(d => `<span class="file">${esc(d.name)}<select class="kind" data-kind="${d.id}" aria-label="Type of ${esc(d.name)}" title="What is this document? Only evaluations and prior letters count as third-party feedback.">${Object.entries(KINDS).map(([k, t]) => `<option value="${k}"${k === d.kind ? ' selected' : ''}>${t}</option>`).join('')}</select><button class="x" data-del="${d.id}" aria-label="Remove ${esc(d.name)}">✕</button></span>`).join('')
      + notes.map(n => `<span class="file bad">${esc(n)}</span>`).join('');
  }
  function delDoc(id) { st.docs = st.docs.filter(d => d.id !== id); st.dirty = true; renderFiles(); updatePrepare(); if (st.brief) prepare(false); }
  $('#files').addEventListener('click', e => { const id = +e.target.dataset.del; if (id) delDoc(id); });
  $('#files').addEventListener('change', e => { const d = st.docs.find(x => x.id === +e.target.dataset.kind); if (!d) return; d.kind = e.target.value; if (st.brief) prepare(false); });
  for (const b of ['#btnPaste', '#btnPaste2']) $(b).addEventListener('click', () => { $('#pasteText').value = ''; $('#dlgPaste').showModal(); });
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
      if (text.replace(/\s/g, '').length < 40 * pdf.numPages) throw new Error('this looks like a scanned image with no readable text. Paste the text instead.');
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
    } catch (e) { fileNote(`${f.name}: ${e.message}`); }
  }
  const readFiles = async files => { for (const f of files) await readFile(f); };
  for (const id of ['#fileIn', '#fileIn2']) $(id).addEventListener('change', e => { readFiles([...e.target.files]); e.target.value = ''; });
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => readFiles([...e.dataTransfer.files]));
  window.addEventListener('dragover', e => e.preventDefault()); window.addEventListener('drop', e => e.preventDefault());

  // ---------- scrubbing ----------
  function cats() { const c = S.catsFor(st.level); for (const [k, v] of Object.entries(st.catOv)) c[k] = v; return c; }
  function allDocs() {
    const docs = [...st.docs], n = $('#obs').value.trim();
    if (n) { if (!st.notesDoc) st.notesDoc = { id: 'notes', name: 'Your observations', kind: 'notes', overrides: {}, manual: [], spans: [] }; if (st.notesDoc.text !== n) { st.notesDoc.text = n; st.notesDoc.overrides = {}; } docs.push(st.notesDoc); }
    return docs;
  }
  // file names can contain the learner's name: anything exported or sent is labelled by kind only
  const label = (d, i) => d.kind === 'notes' ? 'Your observations' : `${KINDS[d.kind] || 'Document'} ${i + 1}`;
  function scrub() {
    const docs = allDocs();
    if (st.dirty) { st.learned = S.detectAll(docs, { learner: learner(), customRedact: st.extra }).learned; st.dirty = false; }
    const r = S.scrubAll(docs, { cats: cats() });
    st.key = r.key; st.maps = r.maps;
    const l = learner(), full = [l.first, l.last].filter(Boolean).join(' ');
    if (full) st.key.set('[name]', { orig: full });
    st.out = new Map(docs.map((d, i) => [d.id, { doc: d, label: label(d, i), ...r.docs[i] }]));
    st.issues = S.validate(combined(), l);
  }
  const combined = () => [...st.out.values()].map(o => `=== ${o.label} ===\n\n${o.text}`).join('\n\n');
  // scrub a short piece of text (answers, purpose, an edited letter) with the documents' learned names and numbering
  function scrubLine(t) {
    t = String(t || '').trim(); if (!t) return '';
    const d = { id: 'line', text: t, overrides: {}, manual: [] };
    S.detectAll([d], { learner: learner(), customRedact: st.extra, learned: st.learned });
    const maps = Object.fromEntries(Object.entries(st.maps || { person: new Map(), school: new Map(), institution: new Map() }).map(([k, m]) => [k, new Map(m)]));
    return S.render(d, cats(), maps, null).text;
  }
  // "please check": uncertain detections and leak-check findings not yet reviewed
  function checks() {
    const out = [];
    for (const o of st.out.values()) for (const sp of o.doc.spans) if (sp.conf === 'review') {
      const k = o.doc.id + '|' + S.spKey(sp); if (st.reviewed.has(k)) continue;
      out.push({ type: 'span', k, o, sp, on: S.isOn(o.doc, sp, cats()), what: (S.CATS[sp.cat] || {}).label || sp.cat, ctx: o.doc.text.slice(Math.max(0, sp.s - 40), sp.e + 40).replace(/\s+/g, ' ') });
    }
    for (const i of st.issues) { const k = 'v|' + i.kind; if (!st.okIssues.has(k)) out.push({ type: 'issue', k, issue: i, high: i.severity === 'block', what: i.kind, ctx: i.ex[0] || '' }); }
    return out;
  }
  const highRisk = () => checks().filter(c => c.type === 'issue' && c.high);

  // ---------- prepare the brief ----------
  function prepare(navigate) {
    if (!$('#lnName').value.trim()) {
      const g = S.guessLearner(st.docs);
      if (g) { const n = [g.first, g.middle, g.last].filter(Boolean).join(' '); $('#lnName').value = n; $('#lnName2').value = n; st.dirty = true; toast(`Learner’s name found: “${n}”. It becomes [name]. Change it under Manage documents.`); }
    }
    scrub();
    const scrubbedNotes = st.out.get('notes') ? st.out.get('notes').text : '';
    const answered = st.answers.filter(a => a.saved && a.a.trim()).map(a => scrubLine(a.a)).join('\n');
    const docs = [...st.out.values()].filter(o => o.doc.kind !== 'notes').map(o => ({ name: o.label, kind: o.doc.kind, text: o.text }));
    st.brief = SUM.brief(docs, [scrubbedNotes, answered].filter(Boolean).join('\n'));
    if (!st.questions) { st.questions = SUM.questions(st.brief, scrubbedNotes); st.answers = st.answers.filter(a => a.i >= 1000); st.skipped = new Set([...st.skipped].filter(i => i >= 1000)); }
    if (navigate) nav('brief'); else if (st.view === 'brief') renderBrief(); else if (st.view === 'privacy') renderPrivacy();
  }
  $('#btnPrepare').addEventListener('click', () => prepare(true));

  // ---------- brief ----------
  const pstate = p => st.pstate[p.id] || (st.pstate[p.id] = { use: true, dismissed: false, text: null, editing: false });
  const ptext = p => pstate(p).text ?? p.text;
  const approved = () => st.brief.points.filter(p => !pstate(p).dismissed && pstate(p).use);
  function renderStrip() {
    const nDocs = st.docs.length, removed = [...st.out.values()].reduce((n, o) => n + o.segs.filter(s => s.t === 'red').length, 0), nCheck = checks().length;
    $('#stripText').innerHTML = [`${nDocs} document${nDocs === 1 ? '' : 's'} added`, `${removed} potential identifier${removed === 1 ? '' : 's'} removed`, nCheck ? `<b class="attn">${nCheck} item${nCheck === 1 ? '' : 's'} need${nCheck === 1 ? 's' : ''} review</b>` : ''].filter(Boolean).join(' · ');
  }
  function renderBrief() {
    renderStrip();
    const vis = st.brief.points.filter(p => !pstate(p).dismissed), shown = st.showAll ? vis : vis.slice(0, 5);
    $('#points').innerHTML = shown.length ? shown.map(p => {
      const s = pstate(p);
      return `<div class="point${s.use ? ' used' : ''}" data-id="${p.id}">
        <div class="p-label">${esc(p.label)}</div>
        ${s.editing ? `<textarea class="p-edit" rows="3">${esc(ptext(p))}</textarea>` : `<div class="p-text">${esc(ptext(p))}</div>`}
        <div class="p-meta"><span class="src src-${p.source}">${esc(p.sourceLabel)}</span><span class="muted small">${p.source === 'writer' ? '' : 'Source: ' + esc(p.from) + ' · <button class="link small" data-act="kind">wrong?</button>'}</span>
          <span class="p-acts"><button class="tiny${s.use ? ' on' : ''}" data-act="use">${s.use ? '✓ In letter' : 'Use in letter'}</button><button class="tiny" data-act="edit">${s.editing ? 'Done' : 'Edit'}</button><button class="tiny" data-act="dismiss">Dismiss</button></span></div>
      </div>`;
    }).join('') : '<p class="muted">No points yet. Add your observations or more documents.</p>';
    const more = vis.length - 5;
    $('#btnMore').hidden = more <= 0; $('#btnMore').textContent = st.showAll ? 'Show fewer' : `Show ${more} more`;
    renderQuestions();
  }
  $('#btnMore').addEventListener('click', () => { st.showAll = !st.showAll; renderBrief(); });
  $('#points').addEventListener('click', e => {
    const act = e.target.dataset.act; if (!act) return;
    if (act === 'kind') { nav('docs'); toast('Set the right type for each document. Only evaluations and prior letters count as third-party feedback.'); return; }
    const id = e.target.closest('.point').dataset.id, p = st.brief.points.find(x => x.id === id), s = pstate(p);
    if (act === 'use') s.use = !s.use;
    if (act === 'dismiss') { s.dismissed = true; toast('Point dismissed.'); }
    if (act === 'edit') { if (s.editing) { const v = $('.p-edit', e.target.closest('.point')).value.trim(); s.text = v ? scrubLine(v) : null; } s.editing = !s.editing; }
    renderBrief();
  });
  function renderQuestions() {
    const qs = st.questions || [];
    const html = qs.map((q, i) => {
      if (i >= 1000 || !q || st.skipped.has(i)) return '';
      const a = st.answers.find(x => x.i === i);
      if (a && a.saved) return `<div class="q done"><div class="q-text">${esc(q)}</div><div class="muted small">✓ Added to your points · <button class="link" data-q="${i}" data-act="reopen">Edit answer</button></div></div>`;
      return `<div class="q"><div class="q-text">${esc(q)}</div><textarea rows="2" data-q="${i}" placeholder="A sentence or two is enough.">${esc(a ? a.a : '')}</textarea>
        <div class="q-acts"><button class="tiny" data-q="${i}" data-act="skip">Skip</button><button class="tiny on" data-q="${i}" data-act="save">Add to my points</button></div></div>`;
    }).join('');
    $('#qs').innerHTML = html || '<p class="muted small">All questions answered or skipped.</p>';
  }
  $('#qs').addEventListener('click', e => {
    const i = e.target.dataset.q, act = e.target.dataset.act; if (i == null || !act) return;
    const idx = +i; let a = st.answers.find(x => x.i === idx);
    if (act === 'skip') st.skipped.add(idx);
    if (act === 'save') {
      const v = $(`textarea[data-q="${idx}"]`).value.trim(); if (!v) { toast('Write a short answer first, or skip.'); return; }
      if (!a) { a = { i: idx, q: st.questions[idx], a: '' }; st.answers.push(a); } a.a = v; a.saved = true; prepare(false); return;
    }
    if (act === 'reopen' && a) { a.saved = false; prepare(false); return; }
    renderQuestions();
  });
  $('#qs').addEventListener('input', e => { const idx = +e.target.dataset.q; if (isNaN(idx)) return; let a = st.answers.find(x => x.i === idx); if (!a) { a = { i: idx, q: st.questions[idx], a: '' }; st.answers.push(a); } a.a = e.target.value; });

  function download(name, text) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const guard = () => !highRisk().length || confirm('The privacy check still flags possible identifiers. Download anyway?');
  const briefPoints = () => approved().map(p => ({ ...p, text: ptext(p) }));
  $('#btnDlBrief').addEventListener('click', () => { if (guard()) download(`writing-brief-${stamp()}.txt`, SUM.briefText(st.brief, { purpose: scrubLine($('#purpose').value), points: briefPoints() })); });
  $('#btnPrivacy').addEventListener('click', () => nav('privacy'));
  $('#btnDocs').addEventListener('click', () => nav('docs'));
  $('#btnWrite').addEventListener('click', () => nav('editor'));
  $('#btnAI').addEventListener('click', () => nav('ai'));

  // ---------- privacy review ----------
  const PLAIN = { applicant: 'Learner’s name', person: 'Other names', email: 'Emails', phone: 'Phone numbers', address: 'Addresses', id: 'ID numbers', dob: 'Birth dates', url: 'Links', custom: 'Your removals', progdata: 'Program data', patient: 'Patient details', health: 'Health details', school: 'Schools', institution: 'Institutions', writerTitle: 'Titles', geo: 'Places & countries', gender: 'Gender', demographic: 'Identity details', identityOrg: 'Identity organizations', age: 'Ages', dates: 'Dates', training: 'Training level', scores: 'Scores', honors: 'Honors', pubs: 'Publications', visa: 'Visa / citizenship' };
  function renderPrivacy() {
    const counts = {};
    for (const o of st.out.values()) for (const s of o.segs) if (s.t === 'red') counts[s.sp.cat] = (counts[s.sp.cat] || 0) + 1;
    $('#removedCats').innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span class="chip">${esc(PLAIN[k] || k)} <b>${n}</b></span>`).join('') || '<span class="muted small">Nothing removed yet.</span>';
    const cs = checks();
    $('#checkCount').textContent = cs.length || '';
    $('#checkList').innerHTML = cs.length ? cs.map(c => c.type === 'span'
      ? `<div class="chk" data-k="${esc(c.k)}"><div class="grow"><b>${esc(c.what)}</b> <span class="muted small">(uncertain, now ${c.on ? 'removed' : 'kept'})</span><div class="ctx">…${esc(c.ctx)}…</div></div><span class="btns"><button class="tiny" data-ck="keep">Keep</button><button class="tiny on" data-ck="remove">Remove</button></span></div>`
      : `<div class="chk${c.high ? ' high' : ''}" data-k="${esc(c.k)}"><div class="grow"><b>${c.high ? '⛔ ' : ''}${esc(c.what)}</b> <span class="muted small">×${c.issue.n}</span><div class="ctx">…${esc(c.ctx)}…</div></div><span class="btns"><button class="tiny" data-ck="ok">Not an identifier</button></span></div>`).join('')
      : '<p class="muted small">Nothing flagged. Still read the text, especially distinctive stories.</p>';
    if (!st.out.has(st.active)) st.active = [...st.out.keys()][0];
    $('#docTabs').innerHTML = [...st.out.values()].map(o => `<button data-id="${o.doc.id}" class="${o.doc.id === st.active ? 'on' : ''}">${esc(o.doc.kind === 'notes' ? 'Your observations' : o.doc.name)}</button>`).join('');
    const o = st.out.get(st.active);
    $('#docView').innerHTML = o ? o.segs.map(s => s.t === 'text' ? esc(s.v)
      : `<mark class="${s.t === 'red' ? 'red' : 'kept'}${s.sp.conf === 'review' ? ' unsure' : ''}" data-k="${S.spKey(s.sp)}" tabindex="0">${esc(s.v)}</mark>`).join('') : '';
    $('#levels').innerHTML = Object.entries(S.LEVELS).map(([k, v]) => `<label class="check"><input type="radio" name="level" value="${k}"${k === st.level ? ' checked' : ''}><span><b>${esc(v.label)}</b> <span class="muted small">${esc(v.desc)}</span></span></label>`).join('');
    const c = cats();
    $('#cats').innerHTML = Object.keys(S.CATS).map(k => `<label class="check small"><input type="checkbox" data-cat="${k}"${c[k] ? ' checked' : ''}> ${esc(PLAIN[k] || k)}</label>`).join('');
    renderStrip();
  }
  function rescrubAndRender() { prepare(false); renderPrivacy(); }
  $('#checkList').addEventListener('click', e => {
    const b = e.target.dataset.ck; if (!b) return;
    const k = e.target.closest('.chk').dataset.k, c = checks().find(x => x.k === k); if (!c) return;
    if (c.type === 'span') { c.o.doc.overrides[S.spKey(c.sp)] = b === 'remove'; st.reviewed.add(k); }
    else st.okIssues.add(k);
    rescrubAndRender();
  });
  $('#docTabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.active = isNaN(+b.dataset.id) ? b.dataset.id : +b.dataset.id; renderPrivacy(); });
  // highlight menu: Keep / Remove
  let popFor = null;
  function hidePop() { $('#pop').classList.add('hidden'); popFor = null; }
  $('#docView').addEventListener('click', e => {
    const m = e.target.closest('mark'); if (!m) return;
    const o = st.out.get(st.active), sp = o.doc.spans.find(x => S.spKey(x) === m.dataset.k); if (!sp) return;
    const on = S.isOn(o.doc, sp, cats()); popFor = { o, sp };
    const pop = $('#pop'), r = m.getBoundingClientRect();
    pop.innerHTML = `<div class="small muted">${esc(PLAIN[sp.cat] || sp.cat)}: “${esc(sp.text)}”</div><div class="btns"><button class="tiny${on ? '' : ' on'}" data-pk="keep">Keep</button><button class="tiny${on ? ' on' : ''}" data-pk="remove">Remove</button></div>`;
    pop.style.left = Math.min(window.innerWidth - 270, Math.max(8, r.left + window.scrollX)) + 'px'; pop.style.top = (r.bottom + window.scrollY + 6) + 'px';
    pop.classList.remove('hidden'); e.stopPropagation();
  });
  $('#docView').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('mark')) { e.preventDefault(); e.target.click(); } });
  $('#pop').addEventListener('click', e => {
    const b = e.target.dataset.pk; if (!b || !popFor) return;
    popFor.o.doc.overrides[S.spKey(popFor.sp)] = b === 'remove'; st.reviewed.add(popFor.o.doc.id + '|' + S.spKey(popFor.sp));
    hidePop(); rescrubAndRender();
  });
  document.addEventListener('click', e => { if (!e.target.closest('#pop')) hidePop(); });
  function addTerm() {
    const t = ($('#addTerm').value || String(window.getSelection() || '')).trim().replace(/\s+/g, ' ');
    if (t.length < 2 || t.length > 120 || /\[[A-Za-z]/.test(t)) { toast('Type a word or phrase (or select one in the text).'); return; }
    if (!st.extra.includes(t)) st.extra.push(t);
    $('#addTerm').value = ''; st.dirty = true; rescrubAndRender(); toast(`Removed “${t}” from every document.`);
  }
  $('#btnAddTerm').addEventListener('mousedown', e => e.preventDefault());
  $('#btnAddTerm').addEventListener('click', addTerm);
  $('#addTerm').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addTerm(); } });
  $('#levels').addEventListener('change', e => { if (e.target.name === 'level') { st.level = e.target.value; st.catOv = {}; rescrubAndRender(); } });
  $('#cats').addEventListener('change', e => { const k = e.target.dataset.cat; if (k) { st.catOv[k] = e.target.checked; rescrubAndRender(); } });
  $('#btnDlScrubbed').addEventListener('click', () => { if (guard()) download(`scrubbed-${stamp()}.txt`, 'Scrubbed by LetterSteward (assisted privacy review; check before sharing).\n\n' + combined()); });

  // ---------- documents panel ----------
  function renderDocs() {
    $('#docRows').innerHTML = st.docs.length ? st.docs.map(d => `<div class="doc-row" data-id="${d.id}"><span class="grow">${esc(d.name)}</span>
      <select aria-label="Document type">${Object.entries(KINDS).map(([k, t]) => `<option value="${k}"${k === d.kind ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <button class="tiny" data-del="${d.id}">Remove</button></div>`).join('') : '<p class="muted">No documents. Your observations alone are fine too.</p>';
  }
  $('#docRows').addEventListener('change', e => { const row = e.target.closest('.doc-row'); if (!row) return; const d = st.docs.find(x => x.id === +row.dataset.id); d.kind = e.target.value; prepare(false); toast('Document type updated.'); });
  $('#docRows').addEventListener('click', e => { const id = +e.target.dataset.del; if (id) { delDoc(id); renderDocs(); } });

  // ---------- editor ----------
  function renderEditor() {
    $('#letter').value = st.letter;
    $('#structure').innerHTML = SUM.STRUCTURE.map(s => `<li>${esc(s)}</li>`).join('');
    const pts = approved();
    $('#sidePoints').innerHTML = pts.length ? pts.map(p => `<div class="side-pt"><span class="src src-${p.source}">${esc(p.sourceLabel)}</span>${p.source === 'writer' ? '' : `<span class="muted small"> from ${esc(p.from)}</span>`}<div>${esc(ptext(p))}</div><button class="tiny" data-ins="${p.id}">Insert</button></div>`).join('') : '<p class="muted small">No points selected. Pick some in the brief.</p>';
  }
  $('#letter').addEventListener('input', () => { st.letter = $('#letter').value; });
  $('#sidePoints').addEventListener('click', e => {
    const id = e.target.dataset.ins; if (!id) return; const p = st.brief.points.find(x => x.id === id), ta = $('#letter');
    // a learner's own claim is attributed, never written as the writer's observation
    const ins = (p.source === 'learner' ? '[name] describes: ' : p.source === 'third' ? 'Others noted: ' : '') + ptext(p);
    const at = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, at) + ins + ' ' + ta.value.slice(at); st.letter = ta.value; ta.focus();
  });
  $('#btnFill').addEventListener('click', () => {
    const before = $('#letter').value, after = S.restore(before, st.key);
    if (after === before) { toast('No placeholders with known names to fill in.'); return; }
    $('#letter').value = after; st.letter = after; toast('Names filled in on this device. Fill [DATE], [LOCATION] and similar by hand.');
  });
  $('#btnCopyLetter').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('#letter').value); toast('Copied.'); } catch (_) { toast('Copy failed. Use Download.'); } });
  $('#btnDlLetter').addEventListener('click', () => download(`letter-${stamp()}.txt`, $('#letter').value));

  // ---------- AI ----------
  for (const [k, p] of Object.entries(AI.PROVIDERS)) $('#aiProvider').add(new Option(p.label, k));
  for (const [k, t] of Object.entries(SUM.TONES)) $('#aiTone').add(new Option(t.label, k));
  function loadProvider() {
    const p = ai.provider, P = AI.PROVIDERS[p];
    $('#aiProvider').value = p; $('#aiModel').value = store.get('ls.model.' + p) || P.model;
    $('#aiKey').value = ai.keys[p] || store.get('ls.key.' + p) || ''; $('#aiKey').placeholder = `${P.label} API key (kept in memory only)`;
    $('#aiKey').hidden = !!P.relay; $('#aiRemember').closest('label').hidden = !!P.relay;
    $('#aiRemember').checked = !!store.get('ls.key.' + p);
    $('#provLine').innerHTML = P.relay
      ? `<span class="ai-acct"><span class="dot${pwd() ? '' : ' off'}"></span>${pwd() ? 'Lin’s Claude is ready.' : 'Lin’s Claude asks for the password Dr. Lin gave you.'} · <a href="${P.policy}" target="_blank" rel="noopener noreferrer">data policy</a></span>`
      : `${esc(P.label)} · <a href="${P.policy}" target="_blank" rel="noopener noreferrer">data policy</a>`;
    $('#policyLink').href = P.policy;
  }
  $('#aiProvider').addEventListener('change', () => { ai.provider = $('#aiProvider').value; store.set('ls.provider', ai.provider); loadProvider(); });
  $('#aiModel').addEventListener('change', () => store.set('ls.model.' + ai.provider, $('#aiModel').value.trim() || null));
  $('#aiKey').addEventListener('input', () => { ai.keys[ai.provider] = $('#aiKey').value.trim(); if ($('#aiRemember').checked) store.set('ls.key.' + ai.provider, ai.keys[ai.provider] || null); });
  $('#aiRemember').addEventListener('change', () => store.set('ls.key.' + ai.provider, $('#aiRemember').checked ? ($('#aiKey').value.trim() || null) : null));
  function renderAI() { loadProvider(); renderCoach(); renderDraft(); }

  // the payload: approved points (answers included, as writer observations); full documents only when ticked
  function payloadItems() {
    const items = approved().map(p => ({ label: p.label, text: ptext(p), sourceLabel: p.sourceLabel, on: true }));
    for (const a of (st.coach ? st.coach.answers : []).filter(x => x.a && !x.added)) items.push({ label: a.q, text: scrubLine(a.a), sourceLabel: SUM.SOURCES.writer, on: true });
    return items;
  }
  function material(items, withDocs) {
    return {
      purpose: scrubLine($('#purpose').value), length: +$('#aiLen').value || 400,
      points: items.filter(i => i.on).map(i => ({ label: i.label, text: i.text, sourceLabel: i.sourceLabel })), answers: [],
      docs: withDocs ? [...st.out.values()].filter(o => o.doc.kind !== 'notes').map(o => ({ name: o.label, text: o.text })) : [],
    };
  }
  const HARD = ["Learner's name", 'Email address', 'Phone / fax number', 'Social Security number', 'Record / account number'];
  function outgoingOK(text) {
    const hard = S.validate(text, learner()).filter(i => HARD.includes(i.kind));
    if (hard.length) toast(`Not sent: the text still contains ${hard.map(i => i.kind.toLowerCase()).join(', ')}. Fix it in privacy review.`);
    return !hard.length;
  }
  // checkpoint: show and confirm exactly what will be sent
  function checkpoint(build, local) {
    return new Promise(res => {
      if (local) { /* a prompt to copy: nothing is sent, so no key or password */ }
      else if (AI.PROVIDERS[ai.provider].relay) { if (!pwd()) { if (window.LS_LOCK) window.LS_LOCK.ask().then(ok => { loadProvider(); if (ok) checkpoint(build, local).then(res); else res(null); }); else res(null); return; } }
      else if (!$('#aiKey').value.trim()) { toast(`Enter your ${AI.PROVIDERS[ai.provider].label} API key first.`); $('#aiKey').focus(); return res(null); }
      const items = payloadItems(), dlg = $('#dlgSend'), hr = highRisk();
      $('#sendOk').textContent = local ? 'Create prompt' : `Send to ${AI.PROVIDERS[ai.provider].label.split(' ')[0]}`;
      $('#dlgSend h2').textContent = local ? 'Exactly what the prompt will contain' : 'Exactly what will be sent';
      $('#sendBlock').innerHTML = hr.length ? `<p class="issue">⛔ Resolve in privacy review first: ${hr.map(c => esc(c.what)).join(', ')}.</p>` : '';
      $('#sendDocs').checked = false;
      $('#sendItems').innerHTML = items.length ? items.map((it, i) => `<div class="send-item"><input type="checkbox" data-si="${i}" checked aria-label="Include this item"><div class="grow"><div class="small"><b>${esc(it.label)}</b> <span class="src">${esc(it.sourceLabel)}</span></div><textarea rows="2" data-st="${i}">${esc(it.text)}</textarea></div></div>`).join('') : '<p class="muted">No approved points yet. Only the letter purpose will be sent.</p>';
      $('#sendOk').disabled = !!hr.length;
      dlg.addEventListener('close', () => {
        if (dlg.returnValue === 'privacy') { nav('privacy'); return res(null); }
        if (dlg.returnValue !== 'ok') return res(null);
        $$('#sendItems [data-si]').forEach(c => { items[+c.dataset.si].on = c.checked; });
        $$('#sendItems [data-st]').forEach(t => { items[+t.dataset.st].text = scrubLine(t.value); });
        const m = material(items, $('#sendDocs').checked), msg = build(m);
        if (!outgoingOK(msg.user)) return res(null);
        res({ m, msg });
      }, { once: true });
      dlg.showModal();
    });
  }
  // a refused password (changed or revoked) asks for it again; the work on the page is kept
  const aiErr = e => { if (e.status === 401 && window.LS_LOCK) window.LS_LOCK.reprompt('Your password was not accepted. Enter it again, then retry.'); return e.message; };
  const pwd = () => (window.LS_LOCK && window.LS_LOCK.password()) || '';
  const call = (msg, signal) => AI.draft(ai.provider, { password: pwd(), key: $('#aiKey').value.trim(), model: $('#aiModel').value.trim() || AI.PROVIDERS[ai.provider].model, system: msg.system, user: msg.user, signal });

  // coaching: questions one at a time
  $('#btnCoach').addEventListener('click', async () => {
    const r = await checkpoint(m => AI.buildQuestions(m)); if (!r) return;
    st.coach = { loading: true, qs: [], i: 0, answers: [] }; renderCoach();
    try { const out = await call(r.msg); st.coach = { qs: AI.parseQuestions(out.text), i: 0, answers: [] }; if (!st.coach.qs.length) st.coach.error = 'No questions came back. Try again.'; }
    catch (e) { st.coach = { qs: [], i: 0, answers: [], error: aiErr(e) }; }
    renderCoach();
  });
  function renderCoach() {
    const c = st.coach, el = $('#coach'); el.classList.toggle('hidden', !c); if (!c) return;
    if (c.loading) { el.innerHTML = '<div class="spinner"></div>'; return; }
    if (c.error) { el.innerHTML = `<p class="issue">${esc(c.error)}</p>`; return; }
    if (c.i < c.qs.length) {
      const a = c.answers[c.i] || { q: c.qs[c.i], a: '' };
      el.innerHTML = `<div class="muted small">Question ${c.i + 1} of ${c.qs.length}</div><div class="q-text big-q">${esc(c.qs[c.i])}</div>
        <textarea id="coachA" rows="3" placeholder="A sentence or two. It’s fine not to remember.">${esc(a.a)}</textarea>
        <div class="q-acts"><button class="tiny" id="coachIdk">I don’t remember</button><button class="tiny on" id="coachNext">${c.i + 1 < c.qs.length ? 'Next' : 'Finish'}</button></div>`;
      $('#coachIdk').onclick = () => { c.answers[c.i] = { q: c.qs[c.i], a: '' }; c.i++; renderCoach(); };
      $('#coachNext').onclick = () => { c.answers[c.i] = { q: c.qs[c.i], a: $('#coachA').value.trim() }; c.i++; renderCoach(); };
      $('#coachA').focus();
      return;
    }
    const got = c.answers.filter(a => a.a);
    el.innerHTML = `<p><b>${got.length ? `You answered ${got.length} question${got.length === 1 ? '' : 's'}.` : 'No answers this time, and that’s fine.'}</b></p>
      ${got.map(a => `<div class="side-pt"><span class="src src-writer">Your observation</span><div class="small muted">${esc(a.q)}</div><div>${esc(a.a)}</div></div>`).join('')}
      <div class="q-acts">${got.some(a => !a.added) ? '<button id="coachAdd">Update my brief</button>' : ''}<button class="primary" id="coachDraft">Draft letter</button></div>`;
    if ($('#coachAdd')) $('#coachAdd').onclick = () => { addCoachAnswers(); toast('Added to your brief as your observations.'); renderCoach(); };
    $('#coachDraft').onclick = () => { addCoachAnswers(); $('#btnDraft').click(); };
  }
  function addCoachAnswers() {
    if (!st.coach) return;
    for (const a of st.coach.answers.filter(x => x.a && !x.added)) { const i = 1000 + st.answers.length; st.questions = st.questions || []; st.questions[i] = a.q; st.answers.push({ i, q: a.q, a: a.a, saved: true }); a.added = true; }
    prepare(false);
  }

  // drafting: one draft by default; three tones under More options
  let ctl = null;
  $('#btnDraft').addEventListener('click', async () => {
    const compare = $('#aiCompare').checked, tones = compare ? Object.keys(SUM.TONES) : [$('#aiTone').value];
    const r = await checkpoint(m => AI.build(m, tones[0])); if (!r) return;
    if (ctl) ctl.abort(); ctl = new AbortController(); const signal = ctl.signal;
    st.drafts = { m: r.m, list: tones.map(t => ({ tone: t, status: 'loading' })) }; renderDraft();
    await Promise.all(st.drafts.list.map(async d => {
      try { const out = await call(AI.build(r.m, d.tone), signal); Object.assign(d, { status: 'done', ...AI.split(out.text), truncated: out.truncated }); }
      catch (e) { if (e.name !== 'AbortError') Object.assign(d, { status: 'error', error: aiErr(e) }); }
      renderDraft();
    }));
  });
  function renderDraft() {
    const el = $('#draftArea'), D0 = st.drafts; el.classList.toggle('hidden', !D0); if (!D0) return;
    el.style.setProperty('--n', D0.list.length);
    el.innerHTML = `<div class="draft-grid">${D0.list.map((d, i) => {
      const head = D0.list.length > 1 ? `<h3>${esc(SUM.TONES[d.tone].label)}</h3>` : '<h3>Draft</h3>';
      if (d.status === 'loading') return `<div class="card">${head}<div class="spinner"></div></div>`;
      if (d.status === 'error') return `<div class="card">${head}<p class="issue">${esc(d.error)}</p></div>`;
      const claims = d.notes.split('\n').map(x => x.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean);
      return `<div class="card">${head}<textarea class="draft-text" data-d="${i}">${esc(d.letter)}</textarea>
        ${d.truncated ? '<p class="issue small">The draft was cut off.</p>' : ''}
        ${claims.length ? `<div class="claims"><b>Check these claims</b><ul>${claims.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
        <div class="btns"><button class="tiny" data-rev="warmer" data-d="${i}">Make warmer</button><button class="tiny" data-rev="concise" data-d="${i}">Make more concise</button><button class="tiny" data-rev="opening" data-d="${i}">Strengthen the opening</button></div>
        <div class="btns"><button class="tiny on" data-use="${i}">Open in my letter</button><button class="tiny" data-copy="${i}">Copy</button></div></div>`;
    }).join('')}</div>`;
  }
  $('#draftArea').addEventListener('input', e => { const i = e.target.dataset.d; if (i != null && e.target.matches('textarea')) st.drafts.list[+i].letter = e.target.value; });
  $('#draftArea').addEventListener('click', async e => {
    const t = e.target, i = +(t.dataset.d ?? t.dataset.use ?? t.dataset.copy); if (isNaN(i)) return; const d = st.drafts.list[i];
    if (t.dataset.use != null) { st.letter = d.letter; nav('editor'); toast('Draft moved into your letter. “Fill in real names” is under the editor.'); return; }
    if (t.dataset.copy != null) { try { await navigator.clipboard.writeText(d.letter); toast('Copied.'); } catch (_) { toast('Copy failed.'); } return; }
    if (t.dataset.rev) {
      // the writer may have typed real names into the draft: scrub it again before it leaves
      const msg = AI.buildRevision(st.drafts.m, scrubLine(d.letter), t.dataset.rev);
      if (!outgoingOK(msg.user)) return;
      d.status = 'loading'; renderDraft();
      try { const out = await call(msg); Object.assign(d, { status: 'done', ...AI.split(out.text), truncated: out.truncated }); }
      // a failed revision keeps the draft as it was
      catch (err) { d.status = 'done'; toast('Revision failed: ' + aiErr(err)); }
      renderDraft();
    }
  });

  // a prompt to paste into the writer's own AI: same checkpoint, no request
  $('#btnPortable').addEventListener('click', async () => {
    const r = await checkpoint(m => ({ user: AI.buildPortable(m, $('#aiTone').value) }), true); if (!r) return;
    $('#portableText').value = r.msg.user; $('#portable').classList.remove('hidden'); $('#portable').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#btnCopyPrompt').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('#portableText').value); toast('Prompt copied. Paste it into your AI.'); } catch (_) { $('#portableText').select(); toast('Press Ctrl+C (or ⌘C) to copy.'); } });
  $('#btnDlPrompt').addEventListener('click', () => download(`letter-prompt-${stamp()}.txt`, $('#portableText').value));

  renderFiles(); updatePrepare(); show('start');
  // for the header (shell.js): what can be downloaded right now
  window.LS_APP = { toast, has: () => ({ brief: !!st.brief, letter: !!$('#letter').value.trim() }) };
})();
