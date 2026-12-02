/* LetterSteward — scrubbing layer on top of the detection engine (pure, runs offline, Node-testable).
   detect.js finds the spans; this file adds letter-specific detectors (patient details, personal health
   disclosures), scrub levels, shared numbered placeholders across documents, a local re-identification key,
   and an independent leak check of the finished text. */
(function (root) {
  'use strict';
  const D = (typeof module !== 'undefined' && module.exports) ? require('./detect.js') : root.RAO_DETECT;

  // ---------- levels ----------
  const ALWAYS = ['applicant', 'person', 'email', 'phone', 'address', 'id', 'dob', 'url', 'custom', 'progdata', 'patient', 'health', 'unusual'];
  const LEVELS = {
    essential: { label: 'Identifiers only', desc: 'Names, contact details, ID numbers, addresses, links, patient details and personal health disclosures.', cats: [] },
    standard: { label: 'Standard (recommended)', desc: 'Identifiers + schools, hospitals, places, dates, writer titles and publication titles.', cats: ['school', 'institution', 'writerTitle', 'geo', 'dates', 'pubs'] },
    strict: { label: 'Everything sensitive (default)', desc: 'Identifiers + schools, hospitals, cities, states, countries, dates, titles, publications, gender, race / ethnicity / religion / language, identity organizations, age and visa status.', cats: ['school', 'institution', 'writerTitle', 'geo', 'dates', 'pubs', 'gender', 'demographic', 'identityOrg', 'age', 'visa'] },
    maximum: { label: 'Maximum', desc: 'Standard + gender (pronouns become they/them), race / ethnicity / religion / language, identity organizations, age, visa status and training level.', cats: ['school', 'institution', 'writerTitle', 'geo', 'dates', 'pubs', 'gender', 'demographic', 'identityOrg', 'age', 'visa', 'training'] },
  };
  const ALL_CATS = Object.keys(D.CATS);
  function catsFor(level) {
    const on = new Set([...ALWAYS, ...((LEVELS[level] || LEVELS.strict).cats)]);
    return Object.fromEntries(ALL_CATS.map(k => [k, on.has(k)]));
  }

  // ---------- extra detectors: patient details and personal health disclosures ----------
  const CONDITIONS = [
    'cancer', 'leukemia', 'lymphoma', 'tumou?r', 'diabetes', 'type [12] diabetes', 'depression', 'major depressive disorder', 'anxiety(?: disorder)?', 'panic attacks?', 'bipolar(?: disorder)?',
    'schizophrenia', 'ADHD', 'ADD', 'autism', 'autistic', 'dyslexia', 'eating disorder', 'anorexia', 'bulimia', 'PTSD', 'OCD', 'epilepsy', 'seizures?', 'stroke', 'heart attack', 'HIV', 'AIDS', 'hepatitis [ABC]?',
    'lupus', "Crohn['’]?s(?: disease)?", 'ulcerative colitis', 'multiple sclerosis', 'cerebral palsy', 'cystic fibrosis', 'sickle cell(?: disease| anemia)?', 'miscarriages?', 'stillbirth', 'infertility', 'IVF',
    'pregnan(?:cy|t)', 'disabilit(?:y|ies)', 'chronic (?:illness|pain|disease|fatigue)', 'addiction', 'alcoholism', 'substance use(?: disorder)?', 'overdosed?', 'suicid(?:e|al)(?: attempt| ideation)?', 'self-harm',
    'transplant', 'dialysis', 'chemotherapy', 'chemo', 'radiation therapy', 'amputation', 'deafness', 'hearing loss', 'blindness', 'visual impairment', 'wheelchair', 'concussion', 'traumatic brain injury', 'TBI',
    'mental (?:health|illness)', 'psychiatric hospitali[sz]ation', 'hospitali[sz]ed', 'surgery', 'Alzheimer[\'’]?s', 'dementia', 'Parkinson[\'’]?s', 'ALS', 'COVID(?:-19)?', 'long COVID', 'tuberculosis', 'cleft (?:lip|palate)',
  ];
  const COND = `(?:${CONDITIONS.join('|')})`;
  const PERSONAL = /\b(?:I|I['’](?:ve|d|m)|my|My|me|myself|mine|our|we|mother|father|mom|dad|mum|brother|sister|sibling|grandmother|grandfather|grandma|grandpa|aunt|uncle|cousin|son|daughter|husband|wife|partner|spouse|fianc[eé]e?|family|parents?|child(?:ren)?)\b/;
  const SENT = /[^.!?\n]+(?:[.!?]+|\n|$)/g;
  const condRe = new RegExp(`(?:(?:was |were |been |being )?diagnosed (?:with|as having) |(?:battle|battled|struggle[sd]?|living|lived|coping|coped|suffer(?:ed|s|ing)?) with |(?:survivor of|recovery from|recovering from|history of) )?(?:(?:severe|chronic|acute|terminal|stage (?:[IV]+|[1-4])|metastatic|aggressive|rare|early-onset|childhood|postpartum|generali[sz]ed|clinical|recurrent|breast|lung|colon|colorectal|ovarian|cervical|uterine|prostate|pancreatic|brain|skin|thyroid|bone|blood|kidney|liver|heart|spinal|testicular|bladder|stomach|gastric|juvenile|gestational|major)\\s+)*${COND}\\b`, 'giu');
  function healthSpans(text) {
    const out = [];
    for (const sm of text.matchAll(SENT)) {
      const sent = sm[0]; if (!PERSONAL.test(sent)) continue;
      condRe.lastIndex = 0; let m;
      while ((m = condRe.exec(sent))) {
        // clinical discussion of patients ("patients with diabetes") is not a personal disclosure
        const before = sent.slice(Math.max(0, m.index - 40), m.index);
        if (/\bpatients?\b[^.]{0,25}$/i.test(before) && !/\b(?:my|our)\s+(?:own\s+)?$/i.test(before)) continue;
        out.push({ s: sm.index + m.index, e: sm.index + m.index + m[0].length, cat: 'health', conf: 'review' });
      }
    }
    return out;
  }
  const PATIENT_RE = [
    /\b(?:MRN|Medical Record(?: Number| No\.?| #)?|Med(?:ical)? Rec(?:ord)? #|Account(?: Number| No\.?| #)|Acct\.? #|Health Plan(?: ID| Number| No\.?)?|Member ID|Policy(?: Number| No\.?| #)|Encounter(?: ID| #)|Visit(?: ID| #)|Device (?:ID|Serial(?: Number)?)|Serial (?:Number|No\.?|#))\s*[:#]?\s*[A-Z0-9][A-Z0-9\-]{3,20}\b/g,
    /\b(?:Room|Rm\.?|Bed|Bay|Unit|Ward|Exam Room|OR|Suite)\s*#?\s*\d{1,4}[A-Z]?\b(?=[^\n]{0,60}\b(?:patient|admitted|delivered|labor|surgery|bedside|nurse|family|code|rounds|she|he|they)\b)/gi,
    /\b(?:patient|pt\.?|client)\s+(?:named|called|initials|known as)?\s*(?:(?:Mr|Mrs|Ms|Miss|Mx)\.?\s+)?(?:[A-Z]\.\s?){1,3}(?=[\s,;:)]|$)/g,
    /\b(?:Mr|Mrs|Ms|Miss|Mx)\.?\s+[A-Z]\.(?:\s?[A-Z]\.){0,2}(?=[\s,;:)]|$)/g,
    /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
    /\b(?:license plate|plate number|VIN)\s*[:#]?\s*[A-Z0-9\-]{4,17}\b/gi,
  ];
  function patientSpans(text) {
    const out = [];
    for (const r of PATIENT_RE) { r.lastIndex = 0; for (const m of text.matchAll(r)) out.push({ s: m.index, e: m.index + m[0].length, cat: 'patient', conf: 'high' }); }
    return out;
  }
  // places the dictionaries don't know ("Övörkhangai Province", "Sükhbaatar Square")
  const PLACE_RE = /(?<![\p{L}])\p{Lu}[\p{L}'’\-]+(?:[ \t]+\p{Lu}[\p{L}'’\-]+){0,2}[ \t]+(?:Square|Province|Prefecture|Region|District|Oblast|Governorate|Municipality|Village|Township|Canton|Territory|Island|Islands|Mountains?|River|Valley|Reservation|Pueblo|Barrio|Neighborhood|Neighbourhood)(?![\p{L}])/gu;
  // nationalities and languages missing from the demographic list
  const DEMONYMS = 'Afghan Albanian Algerian Argentine Argentinian Armenian Australian Austrian Azerbaijani Bangladeshi Belarusian Belgian Bolivian Bosnian Brazilian British Bulgarian Burmese Cameroonian Canadian Chilean Colombian Congolese Costa Rican Croatian Cuban Czech Danish Dominican Dutch Ecuadorian Egyptian Emirati English Estonian Ethiopian Fijian Finnish French Georgian German Ghanaian Greek Guatemalan Guyanese Honduran Hungarian Icelandic Indonesian Iranian Iraqi Irish Israeli Italian Ivorian Jamaican Japanese Jordanian Kazakh Kenyan Kurdish Kuwaiti Kyrgyz Lao Laotian Latvian Lebanese Liberian Libyan Lithuanian Malagasy Malaysian Malian Maltese Mexican Moldovan Mongolian Montenegrin Moroccan Mozambican Namibian Nepalese Nicaraguan Nigerien Norwegian Omani Palestinian Panamanian Paraguayan Persian Peruvian Polish Portuguese Puerto Rican Qatari Romanian Russian Rwandan Salvadoran Samoan Saudi Scottish Senegalese Serbian Sierra Leonean Singaporean Slovak Slovenian Spanish Sudanese Swedish Swiss Syrian Tajik Tamil Tanzanian Tibetan Tongan Trinidadian Tunisian Turkish Turkmen Ugandan Ukrainian Uruguayan Uzbek Venezuelan Welsh Yemeni Zambian Zimbabwean Amharic Arabic Bengali Cantonese Farsi Hebrew Hindi Igbo Kannada Khmer Malayalam Mandarin Marathi Oromo Pashto Quechua Swahili Tagalog Telugu Tigrinya Twi Urdu Wolof Yiddish Yoruba Zulu Creole Patois';
  const DEMONYM_RE = new RegExp(`(?<![\\p{L}])(?:${DEMONYMS.split(' ').sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}])`, 'gu');
  // capitalized words with letters outside basic English (Sükhbaatar, Benítez) are likely names or places: flag for review
  const UNUSUAL_RE = /(?<![\p{L}\[])\p{Lu}[\p{L}'’\-]*[À-ÖØ-öø-ÿĀ-ž][\p{L}'’\-]*(?![\p{L}])/gu;
  function placeSpans(text) {
    const out = [];
    for (const m of text.matchAll(PLACE_RE)) out.push({ s: m.index, e: m.index + m[0].length, cat: 'geo', conf: 'high' });
    for (const m of text.matchAll(DEMONYM_RE)) out.push({ s: m.index, e: m.index + m[0].length, cat: 'demographic', conf: 'high' });
    for (const m of text.matchAll(UNUSUAL_RE)) out.push({ s: m.index, e: m.index + m[0].length, cat: 'unusual', conf: 'review' });
    // "Saint Brigid", "St. Luke's": hospitals, schools and towns are usually named this way
    for (const m of text.matchAll(SAINT_RE)) out.push({ s: m.index, e: m.index + m[0].length, cat: 'institution', conf: 'high' });
    return out;
  }
  const SAINT_RE = /\b(?:Saint|St\.)[ \t]+[A-Z][a-z]+(?:['’]s)?(?:[ \t]+(?:Medical Center|Hospital|Health|University|College|School|Clinic|Church))?/g;

  // the learner's name: labelled fields first, then a bare name line at the top of a document (most CVs and statements)
  const NOT_NAME = /^(?:Personal|Statement|Curriculum|Vitae|Resume|Résumé|Letter|Evaluation|Recommendation|Summary|Medical|Student|Performance|Dear|To|Clerkship|Internal|Medicine|Application|Research|Experience|Education|Contact|Page|Draft|Final|Narrative|Comments)$/i;
  function guessLearner(docs) {
    for (const d of docs) { const g = D.guessApplicant(d.name, d.text); if (g && g.first && g.last) return { first: g.first, middle: g.middle || '', last: g.last }; }
    const votes = new Map();
    for (const d of docs) {
      const t = d.text || '', head = t.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 5);
      for (const line of head) {
        const m = line.match(/^([A-Z][a-z'’\-]+)(?:[ \t]+([A-Z][a-z'’\-]+|[A-Z]\.))?[ \t]+([A-Z][a-z'’\-]+)$/);
        if (!m || [m[1], m[2], m[3]].some(w => w && NOT_NAME.test(w))) continue;
        const k = m[1] + ' ' + m[3], v = votes.get(k) || { first: m[1], middle: m[2] && !/\.$/.test(m[2]) ? m[2] : '', last: m[3], n: 0 };
        v.n += 1 + (new RegExp('\\b' + m[1] + '|' + m[3], 'i').test((t.match(/[\w.+-]+@[\w-]+\.[\w.]+/) || [''])[0]) ? 1 : 0);
        if (m[2] && !/\.$/.test(m[2])) v.middle = m[2];
        votes.set(k, v);
        break;
      }
    }
    const best = [...votes.values()].sort((a, b) => b.n - a.n)[0];
    return best ? { first: best.first, middle: best.middle, last: best.last } : null;
  }
  const extra = text => [...patientSpans(text), ...healthSpans(text), ...placeSpans(text)];

  // ---------- detection over a set of documents (two passes: detect → learn names/places → detect again) ----------
  const spKey = sp => sp.s + ':' + sp.e;
  function learnerCtx(l) {
    if (!l) return undefined;
    const aliases = (l.aliases || []).map(x => String(x).trim()).filter(Boolean);
    if (l.preferred) aliases.push(l.preferred);
    return { first: l.first || '', middle: l.middle || '', last: l.last || '', aliases };
  }
  function detectAll(docs, opt = {}) {
    const learner = learnerCtx(opt.learner);
    const base = { applicant: learner && (learner.first || learner.last || learner.aliases.length) ? learner : undefined, customRedact: opt.customRedact || [], keep: opt.keep || [], extra };
    const run = learned => docs.map(d => D.detect(d.text || '', { ...base, manual: d.manual || [], learned }));
    // opt.learned: names and places already learned from other documents (e.g. when scrubbing a short answer)
    const prior = opt.learned || {}, merged = { geo: [...(prior.geo || [])], person: [...(prior.person || [])], school: [...(prior.school || [])], institution: [...(prior.institution || [])] };
    const p1 = run(opt.learned || null);
    for (const sp of p1) { const l = D.learnTerms(sp); for (const k in merged) merged[k].push(...(l[k] || [])); }
    const p2 = run(merged);
    docs.forEach((d, i) => { d.spans = p2[i]; });
    docs.learned = merged;
    return docs;
  }

  // ---------- applying decisions ----------
  // decision for one span: per-span override wins; otherwise the category toggle decides (uncertain spans included — safer)
  function isOn(doc, sp, cats) {
    const k = spKey(sp);
    if (doc.overrides && k in doc.overrides) return !!doc.overrides[k];
    if (sp.cat === 'identityOrg') return !!(cats.identityOrg || cats.demographic);
    if (sp.cat === 'age' && sp.age >= 90) return true; // HIPAA Safe Harbor: ages over 89 are identifiers
    return !!cats[sp.cat];
  }
  const NUMBERED = { person: 'PERSON', school: 'SCHOOL', institution: 'INSTITUTION' };
  function buildMaps(docs, cats) {
    const maps = { person: new Map(), school: new Map(), institution: new Map() };
    for (const d of docs) for (const sp of d.spans || []) if (maps[sp.cat] && isOn(d, sp, cats)) { const k = sp.key || sp.text.toLowerCase(); if (!maps[sp.cat].has(k)) maps[sp.cat].set(k, maps[sp.cat].size + 1); }
    return maps;
  }
  function placeholder(sp, maps) {
    const poss = /['’]s$/.test(sp.text) && (sp.cat === 'applicant' || sp.cat === 'person') ? "'s" : '';
    if (NUMBERED[sp.cat]) { const m = maps[sp.cat], k = sp.key || sp.text.toLowerCase(); if (!m.has(k)) m.set(k, m.size + 1); return `[${NUMBERED[sp.cat]} ${m.get(k)}]` + poss; }
    switch (sp.cat) {
      case 'applicant': return '[name]' + poss;
      case 'gender': return sp.repl || '[GENDER]';
      case 'age': return sp.age >= 90 ? '[AGE 90+]' : '[AGE]';
      case 'dates': return /^\d{4}$/.test(sp.text) ? '[YEAR]' : /^Class of/.test(sp.text) ? 'Class of [YEAR]' : '[DATE]';
      default: return `[${(D.CATS[sp.cat] || { ph: 'REDACTED' }).ph}]`;
    }
  }
  // returns the scrubbed text plus segments for display; key maps each placeholder back to what it replaced (local only)
  function render(doc, cats, maps, key) {
    const segs = []; let out = '', i = 0;
    for (const sp of doc.spans || []) {
      if (sp.s < i) continue;
      const on = isOn(doc, sp, cats);
      if (sp.s > i) segs.push({ t: 'text', v: doc.text.slice(i, sp.s) });
      if (on) {
        const ph = placeholder(sp, maps);
        segs.push({ t: 'red', v: ph, sp, orig: sp.text });
        out += doc.text.slice(i, sp.s) + ph;
        if (key && /^\[(?:name|PERSON \d|SCHOOL \d|INSTITUTION \d)/.test(ph)) { const bare = ph.replace(/'s$/, ''); if (!key.has(bare)) key.set(bare, { orig: sp.text.replace(/['’]s$/, ''), cat: sp.cat }); }
      } else {
        segs.push({ t: 'kept', v: sp.text, sp });
        out += doc.text.slice(i, sp.e);
      }
      i = sp.e;
    }
    if (i < doc.text.length) segs.push({ t: 'text', v: doc.text.slice(i) });
    out += doc.text.slice(i);
    return { text: out.replace(/(\[[A-Za-z][A-Za-z/ 0-9+]*\])(?:[ \t]+\1)+/g, '$1'), segs };
  }
  function scrubAll(docs, opt = {}) {
    const cats = opt.cats || catsFor(opt.level || 'strict');
    const maps = buildMaps(docs, cats), key = new Map();
    const out = docs.map(d => ({ id: d.id, ...render(d, cats, maps, key) }));
    return { cats, maps, key, docs: out };
  }

  // ---------- independent leak check of finished text (does not rely on the detector's spans) ----------
  function validate(body, learner) {
    const out = [], ctx = (i, n) => body.slice(Math.max(0, i - 30), i + n + 30).replace(/\s+/g, ' ').trim();
    const chk = (kind, re, filt, severity = 'block') => { const hits = [...body.matchAll(re)].filter(m => !filt || filt(m)); if (hits.length) out.push({ kind, n: hits.length, severity, ex: hits.slice(0, 3).map(m => ctx(m.index, m[0].length)) }); };
    if (learner) {
      const l = learnerCtx(learner), needles = [l.first, l.middle, l.last, ...l.aliases].filter(x => x && x.length >= 2);
      const joined = body.toLowerCase().replace(/(\w)[-'’·.](?=\w)/g, '$1');
      for (const nd of needles) {
        const q = nd.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '');
        if (q.length < 2) continue;
        const re = new RegExp(`(?<![a-z0-9])${q.replace(/ /g, '\\s+')}(?![a-z0-9])`, 'g');
        const hits = [...joined.normalize('NFD').replace(/[̀-ͯ]/g, '').matchAll(re)];
        if (hits.length) out.push({ kind: "Learner's name", n: hits.length, severity: 'block', ex: hits.slice(0, 3).map(m => ctx(m.index, m[0].length)) });
      }
    }
    chk('Email address', /[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/g);
    chk('Phone / fax number', /\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g);
    chk('Social Security number', /(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)/g);
    chk('ZIP code', /(?:\b(?:[A-Z]{2}|US)[ \t]+|^[ \t]*)\d{5}(?:-\d{4})?\b/gm);
    chk('Street address', /\b\d{1,6}(?:-?[A-Z])?[ \t]+(?:[A-Z][a-z]+[ \t]+){1,3}(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Blvd|Boulevard|Pike|Ln|Lane|Way|Ct|Court|Pkwy|Hwy)\b/g);
    chk('Suite / unit number', /\b(?:Unit|Suite|Apt)[ \t]*#?\d+/g);
    chk('Long ID number', /(?<![\d.\-\/])\d{7,10}(?![\d.\-\/])/g);
    chk('Record / account number', /\b(?:MRN|Medical Record|Account|Acct|Member ID|Policy)\s*(?:Number|No\.?|#)?\s*[:#]?\s*(?!\[)[A-Z0-9-]{4,}/gi);
    chk('Web link', /(?:https?:\/\/|www\.)[^\s<>()"]+/gi);
    chk('Social media handle', /(?<![\w@.])@[A-Za-z0-9_]{3,30}\b/g, null, 'warn');
    chk('Full date', /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},?\s+\d{4}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, null, 'warn');
    chk('Date of birth label', /(?<!\[)\b(?:Date of Birth|DOB|Birth ?date)\b[\s:\-]*[^\s:\-\[\]]/gi);
    chk('Titled name (Dr./Mr./Ms. + name)', /\b(?:Dr|Mr|Mrs|Ms|Prof)\.?\s+(?!\[)[A-Z][a-z]{2,}/g, null, 'warn');
    chk('Health disclosure wording', /\b(?:I|my|My)\b[^.\n]{0,40}\bdiagnosed with\b(?![^.\n]{0,40}\[HEALTH)/g, null, 'warn');
    return out;
  }

  // ---------- re-identification: put the real details back into a draft, on this device only ----------
  function restore(text, key) {
    return String(text).replace(/\[(?:name|PERSON \d+|SCHOOL \d+|INSTITUTION \d+)\]/g, (m) => { const k = key && key.get(m); return k ? k.orig : m; });
  }

  // what kind of document this is, decided by its content; the file name is only a hint. Only writing ABOUT the
  // learner (evaluations, prior letters) is third-party: a first-person statement stays the learner's own account,
  // whatever the file is called (a file named "letter request" or "reference packet" is often the learner's own).
  function docKind(name, text) {
    const t = String(text || '').slice(0, 20000), c = D.classify('', t), byName = D.classify(name || '', '');
    const words = (t.match(/[A-Za-z']+/g) || []).length || 1;
    const mine = (t.match(/\b(?:my|me|myself)\b/gi) || []).length / words;
    const about = (t.match(/\b(?:the (?:student|applicant|candidate|resident|learner)|he|she|his|him|hers?)\b/gi) || []).length / words;
    const evalWords = /\b(?:evaluation|evaluator|evaluated|clerkship grade|recommend(?:ation)?|i (?:have )?(?:known|supervised|worked with|had the (?:pleasure|privilege))|pleasure to (?:write|recommend)|to whom it may concern|dean'?s letter|mspe)\b/i.test(t);
    if (c === 'cv' || c === 'scores' || c === 'transcript') return 'cv';
    if ((c === 'lor' || c === 'mspe' || evalWords) && about > mine) return 'eval';
    if (c === 'ps' || mine >= 0.008 && mine >= about) return 'ps';
    if (byName === 'cv') return 'cv';
    if ((byName === 'lor' || byName === 'mspe') && about > mine) return 'eval';
    if (byName === 'ps') return 'ps';
    return mine > about ? 'ps' : 'other';
  }

  const API = { docKind, guessLearner, LEVELS, ALWAYS, catsFor, healthSpans, patientSpans, detectAll, isOn, spKey, scrubAll, render, placeholder, validate, restore, CATS: D.CATS };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.LS_SCRUB = API;
})(typeof self !== 'undefined' ? self : this);
