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

  // ---------- writing types ----------
  const TYPES = {
    reference: { label: 'Reference / recommendation letter', outline: ['Opening: who you are, the position or program, and a one-line endorsement', 'How you know [LEARNER]: role, setting, how long, how closely', 'Strength 1 with a specific example you observed', 'Strength 2 with a specific example', 'Character and professionalism (teamwork, reliability, growth)', 'Comparison with peers you have worked with (only if you can support it)', 'Closing: clear level of recommendation and offer to be contacted'] },
    residency: { label: 'Residency / fellowship letter (medical)', outline: ['Opening: your role and the specialty, plus a one-line endorsement', 'Context: rotation or setting, duration, level of supervision', 'Clinical skills: data gathering, reasoning, plans, procedures', 'Knowledge and growth: how they used feedback', 'Interpersonal: patients, families, nurses and team', 'Professionalism, work ethic and fit for the specialty', 'Comparative ranking (only if you can support it) and a closing endorsement'] },
    evaluation: { label: 'Narrative evaluation / assessment', outline: ['Context: rotation or course, dates [DATE], setting', 'Observed strengths (behavior-based, specific)', 'Areas for continued growth (actionable, specific)', 'Professionalism and teamwork', 'Overall summary matched to the competency framework you use'] },
    award: { label: 'Award / honor nomination', outline: ['The award and why [LEARNER] fits its criteria', 'Signature accomplishment with measurable impact', 'Supporting accomplishments mapped to each criterion', 'Character and how others describe them', 'Closing: a strong, specific endorsement'] },
    scholarship: { label: 'Scholarship / graduate school / program admission', outline: ['Opening: the program and your endorsement', 'How you know [LEARNER]', 'Academic ability and intellectual curiosity, with evidence', 'Drive, resilience and initiative', 'Fit with the program goals', 'Closing endorsement'] },
    job: { label: 'Employment reference', outline: ['Your role and working relationship', 'Responsibilities they held', 'Performance and reliability, with examples', 'Skills relevant to the new role', 'Teamwork and conduct', 'Would you hire or work with them again?'] },
    custom: { label: 'Other / custom', outline: ['Purpose and audience', 'Context of your relationship', 'Key points with specific evidence', 'Closing'] },
  };

  const TONES = {
    balanced: { label: 'Standard, balanced positive', short: 'Balanced', guide: 'Warm, professional and specific. A clear, credible endorsement in which every claim is supported by an example.', phrases: ['I am pleased to recommend…', 'consistently demonstrated…', 'a reliable and valued member of the team', 'I recommend [LEARNER] for…', 'performed at the level I expect of a strong [TRAINING LEVEL]'] },
    enthusiastic: { label: 'Enthusiastically positive', short: 'Enthusiastic', guide: 'The highest level of endorsement. Vivid and specific, with comparative statements where you can back them up.', phrases: ['without reservation', 'my highest recommendation', 'among the very best I have worked with in [N] years', 'I would be delighted to have [LEARNER] join our own program', 'exceptional, and I do not use that word lightly'] },
    neutral: { label: 'Cautiously neutral', short: 'Neutral', guide: 'Factual, measured and verifiable. Describes the role and observed performance without superlatives, and stays fair.', phrases: ['I am able to comment on…', 'during the [N] weeks I worked with [LEARNER]', '[LEARNER] completed the expected responsibilities of…', 'met the expectations of the rotation', 'I can confirm that…'] },
  };

  // ---------- prompts for hand-writing ----------
  function prompts(sum, typeKey, extra = {}) {
    const T = TYPES[typeKey] || TYPES.reference, out = [];
    const top = sum.themes.slice(0, 4);
    const ev = k => (sum.themes.find(t => t.key === k) || { evidence: [] }).evidence.map(e => e.s);
    out.push({ q: 'How do you know [LEARNER]?', hints: ['Your role, the setting, how long, and how closely you supervised them.', extra.relationship ? `Your notes: ${extra.relationship}` : 'Add a sentence on how many learners you have worked with at this level, which gives your comparison context.'] });
    for (const t of top) out.push({ q: `Show "${t.label.toLowerCase()}" with one specific moment you saw yourself.`, hints: ev(t.key).slice(0, 2).map(s => `From their materials: “${s}”`) });
    if (sum.quantified.length) out.push({ q: 'Which measurable accomplishment best supports your endorsement?', hints: sum.quantified.slice(0, 3).map(x => `“${x.s}”`) });
    if (sum.leaderRoles.length) out.push({ q: 'Is one leadership role worth naming, and what changed because of their leadership?', hints: sum.leaderRoles.slice(0, 3) });
    out.push({ q: 'What would you say about their growth or response to feedback?', hints: ev('resilience').slice(0, 1).map(s => `“${s}”`) });
    if (sum.quotable.length) out.push({ q: 'What drives them, in their own words? Connect it to what you observed.', hints: sum.quotable.slice(0, 2).map(x => `“${x.s}”`) });
    out.push({ q: 'Closing: state your level of recommendation clearly.', hints: Object.values(TONES).map(t => `${t.short}: ${t.phrases[0]} / ${t.phrases[1]}`) });
    return { type: T.label, outline: T.outline, prompts: out.filter(p => p.q) };
  }

  // ---------- plain-text packet ----------
  function packet(sum, pr, opt = {}) {
    const L = [];
    L.push(`LetterSteward summary: ${pr.type}`, '(Scrubbed. Bracketed placeholders stand for removed details.)', '');
    if (opt.purpose) L.push(`Purpose / recipient: ${opt.purpose}`);
    if (opt.relationship) L.push(`Relationship: ${opt.relationship}`);
    if (opt.purpose || opt.relationship) L.push('');
    L.push('SUGGESTED OUTLINE'); pr.outline.forEach((o, i) => L.push(`${i + 1}. ${o}`)); L.push('');
    L.push('THEMES IN THEIR MATERIALS');
    for (const t of sum.themes.slice(0, 6)) { L.push(`- ${t.label}`); for (const e of t.evidence.slice(0, 2)) L.push(`    “${e.s}”`); }
    L.push('');
    if (sum.quantified.length) { L.push('MEASURABLE ACCOMPLISHMENTS'); for (const q of sum.quantified) L.push(`- ${q.s}`); L.push(''); }
    if (sum.leaderRoles.length) { L.push('LEADERSHIP ROLES'); for (const r of sum.leaderRoles) L.push(`- ${r}`); L.push(''); }
    for (const s of sum.sections) { L.push(`${s.label.toUpperCase()} (${s.items.length})`); for (const it of s.items.slice(0, 12)) L.push(`- ${it}`); if (s.items.length > 12) L.push(`- … ${s.items.length - 12} more`); L.push(''); }
    if (sum.quotable.length) { L.push('IN THEIR OWN WORDS'); for (const q of sum.quotable) L.push(`- “${q.s}”`); L.push(''); }
    L.push('WRITING PROMPTS'); pr.prompts.forEach((p, i) => { L.push(`${i + 1}. ${p.q}`); for (const h of p.hints) L.push(`    • ${h}`); }); L.push('');
    L.push('TONE PHRASE BANK'); for (const t of Object.values(TONES)) L.push(`- ${t.label}: ${t.phrases.join(' · ')}`);
    return L.join('\n');
  }

  const API = { THEMES, TYPES, TONES, parseSections, sentences, summarize, prompts, packet };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.LS_SUM = API;
})(typeof self !== 'undefined' ? self : this);
