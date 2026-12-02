/* LetterSteward — rule-based summary of scrubbed materials and writing prompts (pure, offline, Node-testable).
   Works only on text that has already been scrubbed. No model, no network: section parsing, a theme lexicon,
   sentence scoring and templates. */
(function (root) {
  'use strict';

  // ---------- themes ----------
  const THEMES = {
    clinical: { label: 'Clinical skill & patient care', words: ['patient care', 'clinical', 'bedside', 'diagnos', 'history and physical', 'differential', 'management plan', 'procedur', 'deliver', 'triage', 'presentation', 'assessment', 'examination', 'rounds', 'clerkship', 'rotation', 'sub-internship', 'acting internship'] },
    compassion: { label: 'Compassion & communication', words: ['compassion', 'empath', 'listen', 'trust', 'comfort', 'dignity', 'communicat', 'rapport', 'bedside manner', 'kindness', 'humanis', 'caring', 'advocate for', 'patient-centered', 'shared decision'] },
    leadership: { label: 'Leadership & initiative', words: ['led ', 'lead ', 'leader', 'founded', 'founder', 'president', 'chair', 'director', 'organized', 'initiated', 'launched', 'spearheaded', 'coordinator', 'captain', 'established', 'created', 'built', 'managed', 'oversaw', 'representative'] },
    research: { label: 'Research & scholarship', words: ['research', 'study', 'publication', 'published', 'manuscript', 'abstract', 'poster', 'podium', 'journal', 'data', 'hypothes', 'analysis', 'investigat', 'quality improvement', ' qi ', 'irb', 'grant', 'author', 'presented at', 'conference'] },
    teaching: { label: 'Teaching & mentorship', words: ['teach', 'tutor', 'mentor', 'instruct', 'educat', 'curriculum', 'peer', 'workshop', 'lecture', 'coach', 'near-peer', 'teaching assistant', 'simulation'] },
    service: { label: 'Service, advocacy & community', words: ['volunteer', 'community', 'underserved', 'free clinic', 'outreach', 'advocacy', 'advocat', 'equity', 'access', 'service', 'food bank', 'shelter', 'nonprofit', 'non-profit', 'refugee', 'rural', 'public health', 'health fair'] },
    teamwork: { label: 'Teamwork & professionalism', words: ['team', 'collaborat', 'interdisciplinary', 'interprofessional', 'professional', 'reliab', 'dependab', 'accountab', 'punctual', 'colleague', 'nurses', 'respect', 'integrity', 'work ethic'] },
    resilience: { label: 'Resilience & growth', words: ['resilien', 'overcame', 'overcome', 'challenge', 'adversity', 'persever', 'grit', 'setback', 'learned from', 'growth', 'feedback', 'improv', 'adapt', 'first-generation', 'first generation', 'balanced', 'while working'] },
    curiosity: { label: 'Curiosity & intellect', words: ['curio', 'question', 'intellect', 'inquisitive', 'read about', 'evidence', 'literature', 'learn', 'think critically', 'critical thinking', 'problem-solving', 'problem solving', 'analytic', 'knowledge'] },
    awards: { label: 'Honors & recognition', words: ['award', 'honor', 'scholarship', 'recognized', 'recognition', 'dean\'s list', 'prize', 'fellowship', 'selected', 'nominated', 'distinction', 'alpha omega alpha', 'gold humanism', 'cum laude'] },
  };

  // ---------- CV sections ----------
  const HEADINGS = [
    ['education', /^(?:education(?:al background)?|academic (?:history|background|training)|degrees?)$/i],
    ['experience', /^(?:(?:professional |work |clinical |relevant )?experiences?|employment(?: history)?|work history|positions?(?: held)?)$/i],
    ['research', /^(?:research(?: experience| activities| projects)?|scholarly (?:activity|activities|work)|quality improvement(?: projects)?)$/i],
    ['publications', /^(?:publications?|peer[- ]reviewed publications?|manuscripts?|abstracts?(?: and posters?)?|presentations?(?: and (?:posters?|publications?))?|posters?(?: and presentations?)?|oral presentations?|bibliography)$/i],
    ['leadership', /^(?:leadership(?: experience| roles| positions| activities)?|leadership (?:and|&) service)$/i],
    ['service', /^(?:(?:community )?service|volunteer(?:ing| work| experience| activities)?|community (?:involvement|engagement|outreach)|outreach|advocacy)$/i],
    ['teaching', /^(?:teaching(?: experience| activities)?|mentor(?:ing|ship)|tutoring|education(?:al)? activities)$/i],
    ['awards', /^(?:awards?|honou?rs?(?: (?:and|&) awards?)?|awards? (?:and|&) honou?rs?|scholarships?|recognition|distinctions?)$/i],
    ['skills', /^(?:skills|languages?|technical skills|certifications?|licen[cs]es?(?: (?:and|&) certifications?)?|interests|hobbies(?: (?:and|&) interests)?|personal interests)$/i],
    ['memberships', /^(?:(?:professional )?memberships?|professional (?:societies|organizations|affiliations)|affiliations)$/i],
  ];
  const SEC_LABEL = { education: 'Education', experience: 'Experience', research: 'Research', publications: 'Publications & presentations', leadership: 'Leadership', service: 'Service & volunteering', teaching: 'Teaching & mentoring', awards: 'Honors & awards', skills: 'Skills, languages & interests', memberships: 'Memberships' };
  function headingOf(line) {
    const t = line.trim().replace(/[:\-–—_=*#|•]+$/, '').replace(/^[#*•\-\s]+/, '').trim();
    if (!t || t.length > 60) return null;
    for (const [k, re] of HEADINGS) if (re.test(t)) return k;
    return null;
  }
  function parseSections(text) {
    const lines = String(text).split(/\r?\n/), secs = []; let cur = null;
    for (const raw of lines) {
      const h = headingOf(raw);
      if (h) { cur = { key: h, label: SEC_LABEL[h], items: [] }; secs.push(cur); continue; }
      if (!cur) continue;
      const line = raw.replace(/^\s*(?:[•●▪◦\-*–]|\d+[.)])\s*/, '').trim();
      if (!line) continue;
      const cont = cur.items.length && (/^[a-z(,;&]/.test(line) || /^\s{4,}/.test(raw) && !/^\s*(?:[•●▪◦\-*–]|\d+[.)])/.test(raw));
      if (cont) cur.items[cur.items.length - 1] += ' ' + line; else cur.items.push(line);
    }
    return secs.filter(s => s.items.length);
  }

  // ---------- sentences ----------
  function sentences(text) {
    const flat = String(text).replace(/\r/g, '').replace(/([^\n.!?:])\n(?=[a-z(])/g, '$1 ');
    const out = [];
    for (const block of flat.split(/\n+/)) for (const m of block.matchAll(/[^.!?]+[.!?]+["”’)]*|[^.!?]+$/g)) { const s = m[0].trim(); if (s) out.push(s); }
    return out;
  }
  const wc = s => (s.match(/\S+/g) || []).length;
  const ACTION = /\b(?:led|founded|created|built|organized|launched|developed|designed|implemented|initiated|established|taught|mentored|trained|published|presented|won|earned|raised|increased|reduced|improved|coordinated|managed|directed|served as|volunteered|advocated|conducted|analy[sz]ed|wrote|co-authored|authored|recruited|secured|received|completed)\b/i;
  const NUM = /(?:\$\s?\d[\d,.]*\s?(?:k|K|million|M)?|\b\d[\d,]*(?:\.\d+)?\s?%|\b\d[\d,]{0,6}\+?\s+(?:patients?|students?|volunteers?|members?|participants?|hours?|families|people|residents?|children|peers|events?|sessions?|clinics?|projects?|publications?|posters?|abstracts?|presentations?|years?|months?|weeks?|languages?|countries|schools?|communities|attendees|teams?)\b)/i;
  function themeHits(s) {
    const low = ' ' + s.toLowerCase() + ' ', hits = [];
    for (const [k, t] of Object.entries(THEMES)) { let n = 0; for (const w of t.words) if (low.includes(w)) n++; if (n) hits.push([k, n]); }
    return hits;
  }
  const VAGUE = /^(?:i (?:am|have always been) (?:passionate|excited|interested)|ever since i was|i want to be a doctor|thank you)/i;

  // ---------- summary ----------
  // docs: [{ name, kind: 'ps'|'cv'|'notes'|'other', text }] — scrubbed text only
  function summarize(docs) {
    const all = docs.map(d => d.text).join('\n\n');
    const theme = {}; for (const k of Object.keys(THEMES)) theme[k] = { key: k, label: THEMES[k].label, score: 0, evidence: [] };
    const quotable = [], quantified = [];
    const seen = new Set();
    for (const d of docs) {
      const w = d.kind === 'notes' ? 2 : d.kind === 'ps' ? 1.5 : 1;
      for (const s of sentences(d.text)) {
        const n = wc(s); if (n < 5) continue;
        const key = s.toLowerCase().replace(/\W+/g, ' ').trim(); if (seen.has(key)) continue; seen.add(key);
        const hits = themeHits(s);
        for (const [k, c] of hits) { theme[k].score += c * w; theme[k].evidence.push({ s, score: c * w + (ACTION.test(s) ? 1 : 0) + (NUM.test(s) ? 1 : 0), doc: d.name, kind: d.kind }); }
        if (NUM.test(s) && (ACTION.test(s) || hits.length) && n <= 60) quantified.push({ s, doc: d.name, kind: d.kind });
        if ((d.kind === 'ps' || d.kind === 'notes' || d.kind === 'other' || d.kind === 'eval') && n >= 10 && n <= 45 && !VAGUE.test(s)) {
          const sc = hits.reduce((a, [, c]) => a + c, 0) + (ACTION.test(s) ? 2 : 0) + (NUM.test(s) ? 1 : 0) + (/\b(?:I|my|we)\b/.test(s) ? 0.5 : 0) + (/\b(?:because|taught me|learned|realized|showed me|why)\b/i.test(s) ? 1.5 : 0) + (d.kind === 'notes' ? 2 : 0);
          quotable.push({ s, score: sc, doc: d.name, kind: d.kind });
        }
      }
    }
    for (const t of Object.values(theme)) { t.evidence.sort((a, b) => b.score - a.score); t.evidence = t.evidence.slice(0, 3); }
    const themes = Object.values(theme).filter(t => t.score > 0).sort((a, b) => b.score - a.score);
    quotable.sort((a, b) => b.score - a.score);

    // CV sections from every document that has headings
    const sections = []; for (const d of docs) for (const s of parseSections(d.text)) { const ex = sections.find(x => x.key === s.key); if (ex) ex.items.push(...s.items); else sections.push({ ...s, doc: d.name }); }
    const leaderRoles = [];
    for (const d of docs) for (const line of String(d.text).split(/\n/)) { const l = line.trim(); if (l.length > 6 && l.length < 160 && /\b(?:President|Vice[- ]President|Chair|Co-?Chair|Founder|Co-?Founder|Director|Coordinator|Captain|Lead(?:er)?|Representative|Chief|Officer|Treasurer|Secretary|Editor)\b/.test(l)) leaderRoles.push(l.replace(/^\s*(?:[•●▪◦\-*–]|\d+[.)])\s*/, '')); }
    const counts = {};
    for (const s of sections) counts[s.key] = s.items.length;
    const words = wc(all);
    return {
      words, docs: docs.map(d => ({ name: d.name, kind: d.kind, words: wc(d.text) })),
      themes, quotable: dedupe(quotable).slice(0, 8), quantified: dedupe(quantified).slice(0, 10),
      sections, leaderRoles: [...new Set(leaderRoles)].slice(0, 10), counts,
    };
  }
  function dedupe(arr) { const out = [], seen = new Set(); for (const x of arr) { const k = x.s.slice(0, 60).toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(x); } return out; }

  const TONES = {
    balanced: { label: 'Balanced', guide: 'Standard, balanced positive: warm, professional and specific. A clear, credible endorsement in which every claim is backed by an example.' },
    enthusiastic: { label: 'Enthusiastic', guide: 'Enthusiastically positive: the highest level of endorsement, vivid and specific, with comparisons only where they can be supported.' },
    neutral: { label: 'Neutral', guide: 'Cautiously neutral: factual, measured and verifiable. Describes the role and observed performance without superlatives, and stays fair.' },
  };

  // ---------- writing brief: short, editable points with provenance ----------
  const SOURCES = { writer: 'Your observation', learner: 'Learner’s account', third: 'Third-party feedback' };
  const sourceOf = kind => kind === 'notes' ? 'writer' : kind === 'eval' ? 'third' : 'learner';
  const KIND_LABEL = { ps: 'personal statement', cv: 'CV', eval: 'evaluation / prior letter', other: 'document', notes: 'your notes' };
  const sensitive = q => /\[(?:HEALTH|PATIENT) DETAIL\]/.test(q);
  const hash = t => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return 'p' + (h >>> 0).toString(36); };
  const clip = (t, n = 240) => t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t;
  function bestLabel(text) { const h = themeHits(text).sort((a, b) => b[1] - a[1])[0]; return h ? THEMES[h[0]].label : null; }

  // docs: scrubbed [{ name, kind, text }]; observations: scrubbed writer notes (string)
  function brief(docs, observations) {
    const sum = summarize(docs.filter(d => d.kind !== 'notes'));
    const pts = [], used = new Set();
    const add = (label, text, kind, docName) => { const t = String(text || '').trim(); if (!t || used.has(t) || sensitive(t)) return; used.add(t); const src = sourceOf(kind); pts.push({ id: hash(src + t), label, text: clip(t), source: src, sourceLabel: SOURCES[src], from: KIND_LABEL[kind] || 'document', doc: docName }); };
    // the writer's own observations come first, one point per paragraph or line
    for (const para of String(observations || '').split(/\n+/).map(x => x.trim()).filter(x => x.split(/\s+/).length >= 3)) add(bestLabel(para) || 'Your observation', para, 'notes');
    // then one point per theme from the materials (no scores shown), third-party feedback preferred
    for (const t of sum.themes) {
      const ev = t.evidence.filter(e => !used.has(e.s) && !sensitive(e.s)).sort((a, b) => (b.kind === 'eval') - (a.kind === 'eval') || b.score - a.score)[0];
      if (ev) add(t.label, ev.s, ev.kind, ev.doc);
    }
    for (const q of sum.quantified) add('Measurable accomplishment', q.s, q.kind, q.doc);
    for (const q of sum.quotable) add(bestLabel(q.s) || 'In their own words', q.s, q.kind, q.doc);
    const writer = pts.filter(p => p.source === 'writer'), rest = pts.filter(p => p.source !== 'writer');
    return { points: [...writer, ...rest].slice(0, 10), sum };
  }

  // rule-based questions chosen from gaps in what the writer has said (work without AI)
  function questions(brief, observations) {
    const obs = String(observations || ''), out = [];
    const hasRelationship = /\b(?:supervis|worked with|work with|rotation|clerkship|weeks?|months?|years?|attending|mentor|course|taught|teach|precept|advis|PI\b|lab)/i.test(obs);
    const hasStory = sentences(obs).some(s => wc(s) >= 15 && /\b(?:when|after|once|during|one day|I (?:saw|watched|noticed|remember))\b/i.test(s));
    if (!hasRelationship) out.push('How do you know [name]: your role, the setting, and for how long?');
    if (!hasStory) out.push('What did you see [name] do that changed your opinion of them?');
    const top = (brief.sum.themes[0] || {}).label;
    if (top && !obs) out.push(`Their materials emphasize ${top.toLowerCase()}. Did you see that yourself? What happened?`);
    out.push('Can you recall [name]’s words or actions in one patient or team interaction?');
    out.push('Which strength impressed you most, even if it sounds ordinary as an adjective? What did it look like in practice?');
    return out.slice(0, 3);
  }

  // short structure shown beside the editor
  const STRUCTURE = [
    'Who you are and what you are recommending [name] for',
    'How you know them: role, setting, how long',
    'One specific story you saw yourself',
    'Their distinctive strengths, each with evidence',
    'A clear closing endorsement',
  ];

  // plain-text writing brief for download
  function briefText(b, opt = {}) {
    const L = ['LetterSteward writing brief', '(Assisted privacy review: bracketed placeholders replace details that were removed. Check before sharing.)', ''];
    if (opt.purpose) L.push(`Letter purpose: ${opt.purpose}`, '');
    const used = (opt.points || b.points).filter(p => p.use !== false && !p.dismissed);
    L.push('POINTS WORTH USING'); for (const p of used) L.push(`- ${p.label}: ${p.text}`, `    (${p.sourceLabel}, ${p.from})`); L.push('');
    if (opt.answers && opt.answers.length) { L.push('YOUR ANSWERS'); for (const a of opt.answers) L.push(`- ${a.q}`, `    ${a.a}`); L.push(''); }
    L.push('SUGGESTED STRUCTURE'); STRUCTURE.forEach((x, i) => L.push(`${i + 1}. ${x}`));
    return L.join('\n');
  }

  const API = { THEMES, TONES, SOURCES, STRUCTURE, parseSections, sentences, summarize, brief, questions, briefText };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.LS_SUM = API;
})(typeof self !== 'undefined' ? self : this);
