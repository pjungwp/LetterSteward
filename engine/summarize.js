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
        for (const [k, c] of hits) { theme[k].score += c * w; theme[k].evidence.push({ s, score: c * w + (ACTION.test(s) ? 1 : 0) + (NUM.test(s) ? 1 : 0), doc: d.name }); }
        if (NUM.test(s) && (ACTION.test(s) || hits.length) && n <= 60) quantified.push({ s, doc: d.name });
        if ((d.kind === 'ps' || d.kind === 'notes' || d.kind === 'other') && n >= 10 && n <= 45 && !VAGUE.test(s)) {
          const sc = hits.reduce((a, [, c]) => a + c, 0) + (ACTION.test(s) ? 2 : 0) + (NUM.test(s) ? 1 : 0) + (/\b(?:I|my|we)\b/.test(s) ? 0.5 : 0) + (/\b(?:because|taught me|learned|realized|showed me|why)\b/i.test(s) ? 1.5 : 0) + (d.kind === 'notes' ? 2 : 0);
          quotable.push({ s, score: sc, doc: d.name });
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

  // general reference-letter prompts, true for any learner
  const TIPS = [
    'How do you know them? Role, setting, how long, how closely.',
    'One story only you can tell: a specific moment you saw yourself.',
    'What sets them apart from peers at the same level? Be concrete.',
    'Show growth: feedback you gave and what they did with it.',
    'How do patients, peers or the team respond to them?',
    'Close with a clear level of endorsement for the specific role.',
  ];

  // writing points drawn from this learner's materials (short)
  function points(sum) {
    const out = [], used = q => out.some(o => o.quote === q), sensitive = q => /\[(?:HEALTH|PATIENT) DETAIL\]/.test(q);
    // one quote per theme, never the same quote twice, never a removed health or patient passage
    for (const t of sum.themes) { if (out.length >= 3) break; const e = t.evidence.find(x => !used(x.s) && !sensitive(x.s)); if (e) out.push({ label: t.label, quote: e.s }); }
    for (const q of sum.quantified.filter(x => !used(x.s) && !sensitive(x.s)).slice(0, 2)) out.push({ label: 'Accomplishment', quote: q.s });
    { const r = sum.leaderRoles.find(x => !used(x)); if (r) out.push({ label: 'Leadership role', quote: r }); }
    const own = sum.quotable.find(q => !used(q.s) && !sensitive(q.s));
    if (own) out.push({ label: 'In their words', quote: own.s });
    return out.slice(0, 6);
  }

  // ---------- plain-text summary ----------
  function packet(sum) {
    const L = ['LetterSteward summary (scrubbed: bracketed placeholders replace removed details)', ''];
    L.push('WRITING POINTS'); for (const p of points(sum)) L.push(`- ${p.label}: ${p.quote}`); L.push('');
    if (sum.sections.length) { L.push('AT A GLANCE'); for (const s of sum.sections) L.push(`- ${s.label}: ${s.items.slice(0, 3).join(' | ')}${s.items.length > 3 ? ` (+${s.items.length - 3})` : ''}`); L.push(''); }
    L.push('LETTER PROMPTS'); for (const t of TIPS) L.push(`- ${t}`);
    return L.join('\n');
  }

  const API = { THEMES, TONES, TIPS, parseSections, sentences, summarize, points, packet };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.LS_SUM = API;
})(typeof self !== 'undefined' ? self : this);
