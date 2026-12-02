/* LetterSteward — detection engine (pure, runs offline).
   Ported from Dr. Lin's Residency Application Organizer (linsapporganizer/detect.js).
   LetterSteward changes: 'health' and 'patient' categories, ctx.extra hook for extra detectors, resolve exported. */
(function (root) {
  const L = (typeof module !== 'undefined' && module.exports) ? require('./lists.js') : root.RAO_LISTS;

  // ---------- Category definitions ----------
  const CATS = {
    // Tier 1 — always on by default
    applicant:   { tier: 1, label: 'Applicant name', ph: 'APPLICANT', prio: 95 },
    person:      { tier: 1, label: 'Other names (letter writers, etc.)', ph: 'PERSON', prio: 80, numbered: true },
    email:       { tier: 1, label: 'Email addresses', ph: 'EMAIL', prio: 90 },
    phone:       { tier: 1, label: 'Phone / fax numbers', ph: 'PHONE', prio: 90 },
    address:     { tier: 1, label: 'Street address, city-state-ZIP', ph: 'ADDRESS', prio: 88 },
    id:          { tier: 1, label: 'ID numbers (AAMC, NRMP, USMLE, SSN…)', ph: 'ID', prio: 90 },
    dob:         { tier: 1, label: 'Date of birth', ph: 'DOB', prio: 91 },
    url:         { tier: 1, label: 'Web links & social handles', ph: 'URL', prio: 89 },
    custom:      { tier: 1, label: 'Your "always redact" list', ph: 'REDACTED', prio: 100 },
    progdata:    { tier: 1, label: "Program's own review status & ResidencyCAS scores", ph: 'PROGRAM DATA', prio: 92 },
    // Tier 2 — optional
    school:      { tier: 2, label: 'Medical school / university', ph: 'SCHOOL', prio: 60, numbered: true },
    institution: { tier: 2, label: 'Hospitals & institutions', ph: 'INSTITUTION', prio: 60, numbered: true },
    writerTitle: { tier: 2, label: "Letter writers' titles & departments", ph: 'TITLE', prio: 50 },
    geo:         { tier: 2, label: 'City, state, country, hometown', ph: 'LOCATION', prio: 45 },
    gender:      { tier: 2, label: 'Gender (pronouns → they/them)', ph: 'GENDER', prio: 30 },
    demographic: { tier: 2, label: 'Race, ethnicity, religion, language', ph: 'DEMOGRAPHIC', prio: 40 },
    identityOrg: { tier: 2, label: 'Identity-based organizations (LMSA, SNMA…)', ph: 'ORGANIZATION', prio: 42 },
    age:         { tier: 2, label: 'Age', ph: 'AGE', prio: 50 },
    dates:       { tier: 2, label: 'Dates & years (incl. graduation year)', ph: 'DATE', prio: 35 },
    training:    { tier: 2, label: 'Training level (MS4, PGY-1, chief…)', ph: 'TRAINING LEVEL', prio: 40 },
    scores:      { tier: 2, label: 'Board scores & percentiles', ph: 'SCORE', prio: 55 },
    honors:      { tier: 2, label: 'Honor societies & clerkship grades', ph: 'HONOR/GRADE', prio: 55 },
    pubs:        { tier: 2, label: 'Publication & poster titles, author lists', ph: 'PUBLICATION', prio: 70 },
    visa:        { tier: 2, label: 'Visa, citizenship & couples-match status', ph: 'STATUS', prio: 55 },
    // LetterSteward additions
    patient:     { tier: 1, label: 'Patient details (age + condition, room/bed, record numbers)', ph: 'PATIENT DETAIL', prio: 86 },
    health:      { tier: 1, label: "Personal health disclosures (learner's or family's)", ph: 'HEALTH DETAIL', prio: 58 },
    unusual:     { tier: 1, label: 'Unusual names or places (please check)', ph: 'NAME OR PLACE', prio: 44 },
  };

  // ---------- helpers ----------
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const LB = '(?<![\\p{L}\\p{N}])', RB = '(?![\\p{L}\\p{N}])';
  const NP = "\\p{Lu}[\\p{L}'’\\-]+";              // name part
  const NAMESEQ = `${NP}(?:[ \\t]+(?:\\p{Lu}\\.|${NP})){0,3}`;
  const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
  const DATE = `(?:${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}\\s+${MONTH}\\s+\\d{4}|\\d{1,2}[\\/\\-.]\\d{1,2}[\\/\\-.](?:\\d{4}|\\d{2})|\\d{1,2}\\/\\d{4}|\\d{4}-\\d{2}-\\d{2}|${MONTH}\\s+\\d{4}|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?![\\d:]))`;
  const CREDS = '(?:M\\.?D\\.?|D\\.?O\\.?|Ph\\.?D\\.?|MPH|MBA|MSc|MS|MEd|MHPE|MHA|MSCE|RN|CNM|NP|PA-C|FACOG|FACOOG|FACS|FACP|FAAP|FACEP|DrPH|MBBS|MSN|DNP)';
  const altList = arr => arr.slice().sort((a, b) => b.length - a.length).map(esc).join('|');
  const re = (src, flags = 'gu') => new RegExp(src, flags);

  function* matches(regex, text) {
    regex.lastIndex = 0; let m;
    while ((m = regex.exec(text))) { yield m; if (m[0].length === 0) regex.lastIndex++; }
  }
  // index of capture group g within match
  function groupSpan(m, g) {
    const full = m[0], sub = m[g];
    if (sub == null) return null;
    const off = full.indexOf(sub, g > 1 && m[g - 1] ? full.indexOf(m[g - 1]) + m[g - 1].length : 0);
    const o = off >= 0 ? off : full.indexOf(sub);
    return [m.index + o, m.index + o + sub.length];
  }

  // ---------- pre-compiled patterns ----------
  const P = {};
  P.email = re('[\\p{L}\\p{N}._%+\\-]+@[\\p{L}\\p{N}\\-]+(?:\\.[\\p{L}\\p{N}\\-]+)+');
  P.url = re('(?:https?:\\/\\/|www\\.)[^\\s<>()"]+|\\b(?:linkedin|twitter|x|instagram|facebook|github|doximity|tiktok|youtube)\\.com\\/[^\\s<>()"]+', 'giu');
  P.handle = re('(?<![\\w@.])@[A-Za-z0-9_]{3,30}\\b', 'g');
  P.phone = re('(?<![\\d\\-])(?:\\+?1[\\s.\\-]?)?(?:\\(\\d{3}\\)\\s?|\\d{3}[\\s.\\-])\\d{3}[\\s.\\-]\\d{4}(?:\\s*(?:x|ext\\.?)\\s*\\d{1,5})?(?![\\d\\-])', 'g');
  P.phoneLabel = re('(?:Phone|Cell|Mobile|Tel|Telephone|Fax|Pager)\\s*(?:#|No\\.?|Number)?\\s*[:#]?\\s*(\\+?[\\d][\\d\\s().\\-]{8,18}\\d)', 'gi');
  P.ssn = re('(?<!\\d)\\d{3}-\\d{2}-\\d{4}(?!\\d)', 'g');
  P.idLabel = re('(?:ResidencyCAS|CAS|Liaison|AAMC|NRMP|ERAS|USMLE|NBME|NBOME|COMLEX|ECFMG|NPI|MRN|SSN|Social Security|Student|Applicant|License|Licence|Medical License|DEA|Passport|Driver\'?s License)(?:\\s+(?:ID|Identifier|Number|No\\.?|#|Num))+\\s*[:#]?\\s*([A-Z0-9][A-Z0-9\\-]{3,20})', 'g');
  P.idLabel2 = re('(?:AAMC|NRMP|ECFMG|NPI|MRN|SSN|CAS)\\s*[:#]{1,2}\\s*([A-Z0-9][A-Z0-9\\-]{3,20})', 'g');
  P.idDash = re('(?<![\\d\\-])\\d-\\d{3}-\\d{3}-\\d(?![\\d\\-])', 'g');
  P.casFile = re('CAS(\\d{6,8})', 'g');
  P.id8 = re('(?<![\\d\\-/.])\\d{8}(?![\\d\\-/])', 'g');
  P.dob = re(`(?:Date of Birth|DOB|D\\.O\\.B\\.|Birth ?date|Birthday|Born(?: on)?)\\s*[:\\-]?\\s*(${DATE})`, 'giu');
  P.street = re(`(?<![\\d\\-])\\d{1,6}(?:-?[A-Z])?[ \\t]+(?:[NSEW]\\.?[ \\t]+)?(?:[\\p{Lu}\\d][\\p{L}\\d.'\\-]*[ \\t]+){0,4}(?:Pike|Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Lane|Ln|Way|Court|Ct|Place|Pl|Terrace|Ter|Parkway|Pkwy|Highway|Hwy|Circle|Cir|Square|Sq|Turnpike|Tpke|Plaza|Route|Rte)(?![\\p{L}])\\.?(?:\\s*,?\\s*(?:Apt|Apartment|Suite|Ste|Unit|Floor|Fl|#)\\.?\\s*[\\w\\-]+)?`, 'gu');
  P.pobox = re('P\\.?\\s?O\\.?\\s?Box\\s+\\d+', 'gi');
  const STATE_ANY = altList([...L.STATE_ABBR_ALL, ...L.STATES]);
  P.cityStateZip = re(`(?:\\p{Lu}[\\p{L}.'\\-]+(?:[ \\t]+\\p{Lu}[\\p{L}.'\\-]+){0,3}),?[ \\t]+(?:${STATE_ANY})\\.?,?[ \\t]*\\n?[ \\t]*(?:US[ \\t]+)?\\d{5}(?:-\\d{4})?(?!\\d)`, 'gu');
  P.addrLabel = re('^[ \\t]*(?:Mailing |Permanent |Current |Home |Present |Local )?[Aa]ddress\\s*(?:\\d)?\\s*:?[ \\t]+(.{4,120})$', 'gm');
  P.spanishStreet = re('(?:Calle|Carrera|Cra\\.|Avenida|Av\\.|Camino|Paseo|Urbanización|Urb\\.|Diagonal|Transversal|Rua|Rue)\\s+[^,\\n]{1,40}', 'gu');
  P.nameTitle = re(`${LB}(?:Dra|Dr|Mr|Mrs|Ms|Miss|Mx|Prof|Profa|Sra|Sr|Srta)\\.?[ \\t]+(${NAMESEQ})`, 'gu');
  P.nameTitle2 = re(`${LB}(?:Professor|Doctor)[ \\t]+(${NP}(?:[ \\t]+${NP})?)`, 'gu');
  P.nameCred = re(`(${NP}(?:[ \\t]+(?:\\p{Lu}\\.|${NP})){1,3})[ \\t]*,[ \\t]*${CREDS}(?:\\s*,\\s*${CREDS})*${RB}`, 'gu');
  P.nameLabel = re('^[ \\t]*(?:Name|Full Name|Legal Name|Preferred Name|Applicant(?: Name)?|Student(?: Name)?|Candidate(?: Name)?|Letter (?:Author|Writer)|Author|Evaluator|Reviewer|Signed|Signature|Prepared by|Submitted by|Recommender|Supervisor|Mentor|Faculty Mentor|Research Mentor|Preceptor|Principal Investigator|PI|Contact|Contact Person|Emergency Contact|Reference|First Name|Last Name|Middle Name|Surname|Given Name)\\s*:\\s*([^\\n]{2,80})$', 'gmi');
  P.closing = re('(?:Sincerely|Respectfully|Regards|Best regards|Kind regards|Warm regards|Warmest regards|Yours truly|Very truly yours|Cordially|With best wishes|Best wishes)[,.]?\\s*\\n(?:[ \\t]*\\n){0,3}[ \\t]*([^\\n]{3,60})', 'gi');
  P.firstLast = re(`${LB}(${altList(L.FIRST_NAMES)})(?:[ \\t]+\\p{Lu}\\.)?[ \\t]+(${NP})${RB}`, 'gu');
  P.age = re('(?<!\\d)(\\d{1,3})[\\s\\-]?(?:year|yr)s?[\\s\\-]?old\\b|\\bage(?:d)?\\s*(?:of\\s*)?:?\\s*(\\d{1,3})\\b|\\bAge\\s*:\\s*(\\d{1,3})\\b|(?<=\\b(?:is|was|am|are|turned|now)\\s)([1-8]\\d)(?=\\s+(?:and|years|yrs)\\b|[.,;])', 'gi');
  P.date = re(`${LB}${DATE}`, 'gu');
  P.year = re('(?<![\\d\\-/.$])(?:19[5-9]\\d|20[0-4]\\d)(?![\\d\\-/]|\\s*(?:hours|hrs|mg|mL|patients))', 'g');
  P.classOf = re('Class of\\s+(?:19|20)\\d{2}', 'g');
  P.training = re('\\bPGY-?\\s?[1-8]\\b|\\bMS-?[1-4]\\b|\\bM[1-4]\\b|\\bOMS-?\\s?(?:IV|I{1,3}|[1-4])\\b|\\b(?:first|second|third|fourth|fifth|1st|2nd|3rd|4th)[\\s\\-]year\\s+(?:medical\\s+|osteopathic\\s+)?(?:student|resident)s?\\b|\\b(?:chief resident|sub-?intern(?:ship)?|acting intern(?:ship)?)\\b', 'gi');
  P.scores = re('(?:(?:USMLE|COMLEX(?:-USA)?)\\s*)?(?:Step\\s*(?:2\\s*CK|2\\s*CS|1|2|3)|Level\\s*(?:2\\s*-?\\s*CE|2\\s*-?\\s*PE|1|2|3)|Shelf|NBME|COMAT|CBSE|CBSSA|COMSAE|Score)[^\\n\\d]{0,25}?(?<![\\d\\/.\\-])(\\d{2,3}(?:\\.\\d)?)(?![\\d%\\/\\-])', 'gi');
  P.percentile = re('\\b\\d{1,2}(?:st|nd|rd|th)\\s+percentile\\b|\\bpercentile\\s*(?:rank)?\\s*:?\\s*\\d{1,2}\\b|\\b(?:top|bottom|first|second|third|fourth|lowest|highest|upper|lower)\\s+(?:quartile|quintile|tertile|third|half|decile)\\b|\\btop\\s+\\d{1,2}\\s?%', 'gi');
  P.honors = re('\\b(?:Alpha Omega Alpha|AOA|Gold Humanism Honor Society|GHHS|Gold Humanism|Sigma Sigma Phi|Phi Beta Kappa|summa cum laude|magna cum laude|cum laude|Dean\'?s List|High Pass|Near Honors|Pass with Distinction|Honors)\\b', 'g');
  P.visa = re('\\b(?:H-?1B|J-?1(?:\\s+visa)?|F-?1(?:\\s+visa)?|O-?1|EAD|green card|permanent resident(?:\\s+status)?|lawful permanent resident|U\\.?S\\.? citizen(?:ship)?|citizenship|naturalized(?: citizen)?|DACA|visa(?: status| sponsorship)?|ECFMG(?: certified| certification)?|couples? match(?:ing)?)\\b', 'gi');
  P.genderPron = re("\\b(?:she|he)(?:['’](?:s|ll|d))?(?:\\s+(?:also|then|always|often|never|really|truly|consistently|quickly|clearly|continually|routinely|frequently|readily|subsequently|eventually|now|still))?(?:\\s+(?:[a-z]+n['’]t|[a-z]+))?(?![\\w'’])|\\b(?:her|him|his|hers|herself|himself)\\b", 'gi');
  P.genderNoun = re('\\b(?:Mr\\.|Mrs\\.|Ms\\.|Miss)(?=\\W|$)|\\b(?:[Mm]an|[Mm]en|[Ff]emale|[Mm]ale|[Gg]irls?|[Bb]oys?|[Ll]ady|[Ll]adies|[Gg]entlem[ae]n|[Mm]other|[Ff]ather|[Ww]ife|[Hh]usband|[Dd]aughter|[Ss]on|[Ss]ister|[Bb]rother|[Nn]on-?binary|[Tt]ransgender)(?=\\W|$)', 'g');
  P.cityST = re(`(\\p{Lu}[\\p{L}'\\-]+(?:[ \\t]+\\p{Lu}[\\p{L}'\\-]+){0,2}),[ \\t]*\\n?[ \\t]*(?:${L.STATE_ABBR_ALL.join('|')}|${altList(L.STATES)})(?![\\p{L}])`, 'gu');
  P.cityCountry = re(`(\\p{Lu}[\\p{L}'\\-]+(?:[ \\t]+(?:del?[ \\t]+)?\\p{Lu}[\\p{L}'\\-]+){0,2}),[ \\t]*\\n?[ \\t]*(?:${altList(L.COUNTRIES)})(?![\\p{L}])`, 'gu');
  P.citation = re(`(?:${NP}(?:-${NP})?[ \\t]+\\p{Lu}{1,3},[ \\t]*){1,}${NP}(?:-${NP})?[ \\t]+\\p{Lu}{1,3}(?=[.,;])`, 'gu');
  P.citeOne = re(`${NP}(?:-${NP})?(?=[ \\t]+\\p{Lu}{1,3}(?:[.,;]|$))`, 'gu');
  P.landmark = re(`${LB}\\p{Lu}[\\p{L}'\\-]+(?:[ \\t]+\\p{Lu}[\\p{L}'\\-]+)?[ \\t]+(?:Park|Beach|County|Township|Borough|Parish|Valley|Heights)${RB}`, 'gu');
  P.hometown = re(`(?:grew up in|raised in|born in|hometown of|native of|moved (?:here )?(?:to|from)|immigrated (?:to|from)|emigrated from|from the (?:city|town|island) of|lived in|returned to|home in|family in)\\s+(?:the\\s+)?(${NP}(?:\\s+(?:of\\s+)?${NP}){0,3})`, 'gu');
  const TITLE_W = '(?:(?:Senior |Associate |Assistant |Vice |Interim |Executive |Founding |Medical |Clinical |Program |Clerkship |Division |Section |Residency )?(?:Professor|Chair(?:man|woman|person)?|Dean|Director|Chief|President|Coordinator)(?:\\s+of\\s+(?:Medical Education|Residency|Clerkships?|Student Affairs|Academic Affairs|Graduate Medical Education|Undergraduate Medical Education|Admissions|Medicine|Surgery))?)';
  const CAPS = `\\p{Lu}[\\p{L}'’\\-]*(?:[ \\t]+(?:(?:of|and|&|the|for)[ \\t]+)?\\p{Lu}[\\p{L}'’\\-]*){0,7}`;
  P.writerTitle = re(`${LB}${TITLE_W}(?:[ \\t]+(?:and|&)[ \\t]+${TITLE_W})?(?:[ \\t]*,?[ \\t]*(?:(?:Department|Division|Section|School|College)[ \\t]+of|of|for|in)[ \\t]+(?:the[ \\t]+)?${CAPS})?`, 'gu');
  P.capSeq = re(`(?:\\p{Lu}[\\p{L}\\p{N}'’.&\\-]*|of|the|and|&|for|in|de|del|la|y|du|da)(?:[ \\t]+(?:\\p{Lu}[\\p{L}\\p{N}'’.&\\-]*|of|the|and|&|for|in|de|del|la|y|du|da)){0,12}`, 'gu');
  const SCHOOL_KW = /^(University|Universidad|Università|Université|Universität|College|School|Institute|Academy|SOM|COM)$/;
  const INST_KW = /^(Hospital|Hospitals|Health|Healthcare|HealthCare|Clinic|Clinics|Infirmary|Center|Centre|Medical Center|Health System)$/;
  const GENERIC = new Set('University College School Institute Academy Medical Medicine Osteopathic Health Healthcare Sciences Science Center Centre State Community Regional General Memorial Hospital Hospitals Clinic Clinics System Systems Graduate Undergraduate Allopathic Public Of The And For Department Division The Our My This Her His Their Your A An Faculty Program Residency Students Student Clinical Main Local Teaching Academic Affiliated Children’s Children\'s Women’s Women\'s University’s Performance Evaluation Letter Dean\'s Dean’s'.split(/\s+/));
  const LEAD_STOP = new Set('The A An My Our His Her Their Your During At In On While As From To This That After Before When I We Of And For Through Throughout With Within At Org Name Award Recommender Presenting Location Organization Employer Sponsor Evaluator'.split(/\s+/));
  P.schools = re(`${LB}(?:${altList(L.SCHOOLS)})${RB}`, 'gu');
  P.insts = re(`${LB}(?:${altList(L.INSTITUTIONS)})${RB}`, 'gu');
  P.states = re(`${LB}(?:${altList(L.STATES)})${RB}`, 'gu');
  P.stateComma = re(`,\\s*(${L.STATE_ABBR_COMMA.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  P.stateStand = re(`(?<![\\p{L}\\p{N}\\-])(?:${L.STATE_ABBR_STANDALONE.join('|')})(?![\\p{L}\\p{N}\\-])`, 'gu');
  P.countries = re(`${LB}(?:${altList(L.COUNTRIES)})${RB}`, 'gu');
  P.cities = re(`${LB}(?:${altList(L.CITIES)})${RB}`, 'gu');
  P.demo = re(`${LB}(?:${altList(L.DEMOGRAPHIC)})${RB}`, 'gu');
  P.identityAcr = re(`${LB}(?:${L.IDENTITY_ACRONYMS.map(esc).join('|')})${RB}`, 'gu');
  const ORG_KW = /\b(Association|Society|Alliance|Club|Network|Coalition|Organization|Council|Union|Collective|Committee|Group|Caucus)\b/;
  const IDENT_RE = re(`${LB}(?:${altList(L.IDENTITY_WORDS)})${RB}`, 'u');

  // split a capitalized word sequence into segments at punctuation and at the pronoun "I"
  function segments(words) {
    const segs = []; let cur = [];
    for (const w of words) {
      if (w === 'I') { if (cur.length) segs.push(cur); cur = []; continue; }
      cur.push(w);
      if (/[.!?:;,]$/.test(w) && !/^(?:St|Mt|Ft|Jr|Sr|Inc|Co|[A-Z])\.$/.test(w)) { segs.push(cur); cur = []; }
    }
    if (cur.length) segs.push(cur);
    return segs;
  }
  const trimSeg = seg => { seg = seg.slice(); while (seg.length && (LEAD_STOP.has(seg[0]) || /^[a-z&]/.test(seg[0]))) seg.shift(); while (seg.length && /^[a-z&]/.test(seg[seg.length - 1])) seg.pop(); return seg; };
  function locate(text, words, from) { let st = -1, end = from; for (const w of words) { const p = text.indexOf(w, end); if (p < 0) return null; if (st < 0) st = p; end = p + w.length; } return [st, end]; }

  // ---------- main ----------
  function applicantPatterns(app) {
    if (!app) return [];
    const toks = [], phrases = [];
    const clean = s => (s || '').trim().replace(/\s+/g, ' ');
    const first = clean(app.first), last = clean(app.last), middle = clean(app.middle);
    if (first && last) {
      phrases.push(`${first} ${last}`, `${last}, ${first}`, `${first} ${middle ? middle + ' ' : ''}${last}`);
      if (middle) phrases.push(`${first} ${middle[0]}. ${last}`);
      phrases.push(`${first[0]}. ${last}`);
    }
    for (const t of [first, last, middle, ...last.split(/[\s\-]/), ...first.split(/[\s\-]/)]) if (t && t.length >= 2 && !L.NOT_NAMES.has(t)) toks.push(t);
    for (const a of (app.aliases || [])) { const c = clean(a); if (c.length >= 2) (c.includes(' ') ? phrases : toks).push(c); }
    const strip = x => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (const arr of [phrases, toks]) for (const x of arr.slice()) { const y = strip(x); if (y !== x) arr.push(y); }
    return { phrases: [...new Set(phrases.filter(Boolean))], toks: [...new Set(toks)] };
  }

  function looksLikeName(str) {
    const parts = str.trim().split(/\s+/);
    if (!parts.length || parts.length > 5) return false;
    let good = 0;
    for (const p of parts) {
      const bare = p.replace(/[.,]$/, '');
      if (/^\p{Lu}\.$/u.test(p)) continue;
      if (!/^\p{Lu}[\p{L}'’\-]+$/u.test(bare)) return false;
      if (L.NOT_NAMES.has(bare)) return false;
      good++;
    }
    return good >= 1;
  }

  function detect(text, ctx = {}) {
    const spans = [];
    const add = (s, e, cat, conf = 'high', extra = {}) => {
      if (e <= s) return;
      // trim whitespace / trailing punctuation
      while (s < e && /\s/.test(text[s])) s++;
      while (e > s && /[\s,;:.)]/.test(text[e - 1]) && !(cat === 'gender' || /\.$/.test(extra.keepDot || ''))) {
        if (text[e - 1] === '.' && /\b(?:[A-Z]|Jr|Sr|St|Dr|Mr|Ms|Mrs|Ave|Blvd|Rd|Ln|Ct|Pl|Ste|Apt)\.$/.test(text.slice(Math.max(0, e - 5), e))) break;
        e--;
      }
      if (e <= s) return;
      if (cat === 'applicant') { let mm; while ((mm = text.slice(e).match(/^-\p{Lu}[\p{L}'’]+/u))) e += mm[0].length; while ((mm = text.slice(0, s).match(/\p{Lu}[\p{L}'’]+-$/u))) s -= mm[0].length; }
      spans.push({ s, e, cat, conf, text: text.slice(s, e), ...extra });
    };

    // --- custom always-redact list
    for (const term of (ctx.customRedact || [])) {
      const t = term.trim(); if (t.length < 2) continue;
      for (const m of matches(re(`${LB}${esc(t)}${RB}`, 'giu'), text)) add(m.index, m.index + m[0].length, 'custom');
    }

    for (const r of (ctx.manual || [])) add(r.s, r.e, 'custom');
    // terms confirmed by the coordinator from the De-identification engine's suggestions (every occurrence)
    for (const it of (ctx.engineTerms || [])) { if (!it.t || it.t.length < 2) continue; for (const m of matches(re(`${LB}${esc(it.t).replace(/\s+/g, '[ \\t\\n]+')}(?:['’]s)?${RB}`, 'gu'), text)) add(m.index, m.index + m[0].length, it.cat, 'high', { src: 'engine' }); }

    // --- applicant name
    const ap = applicantPatterns(ctx.applicant);
    const nameKeys = new Map(); // token -> person key
    if (ap.phrases || ap.toks) {
      for (const ph of ap.phrases) for (const m of matches(re(`${LB}(?:(?:Dr|Mr|Mrs|Ms|Miss|Mx)\\.?\\s+)?${esc(ph).replace(/\\ /g, '\\s+').replace(/ /g, '\\s+')}(?:['’]s)?${RB}`, 'giu'), text)) add(m.index, m.index + m[0].length, 'applicant');
      for (const tk of ap.toks) {
        const tre = tk.length <= 3 ? `${esc(tk)}` : `(?:${esc(tk)}|${esc(tk.toUpperCase())})`;
        for (const m of matches(re(`${LB}(?:(?:Dr|Mr|Mrs|Ms|Miss|Mx|Student|Doctor)\\.?\\s+)?${tre}(?:['’]s)?${RB}`, 'gu'), text)) add(m.index, m.index + m[0].length, 'applicant');
      }
    }

    // --- name pronunciation guides spell out the name ("MAY-a / CHA-udhry")
    for (const m of matches(/^[ \t]*(?:Name[ \t]+)?(?:Pronunciation|Pronounced|Phonetic(?:[ \t]+spelling)?|How to (?:say|pronounce)(?: my name)?)[ \t]*[:\-]?[ \t]*([^\n]{2,80})$/gmi, text)) { const g = m[1], st0 = m.index + m[0].length - g.length; add(st0, st0 + g.length, 'applicant'); }
    // --- ResidencyCAS structured fields: the field label says what the value is, whatever it looks like
    {
      const lines = []; { let p0 = 0; for (const ln of text.split('\n')) { lines.push([p0, ln]); p0 += ln.length + 1; } }
      const GEN = /^[ \t]*(?:(?:Is|Has|Org|Start|End|Most|Avg|Total|Job|Experience|Recognition|Publication|Presentation|Journal|Article|Authors|Recommender|Recommendation|Applicant|Current|Permanent|Mailing|Email|Phone|Date|Degree|Second|Third|First|Last|Program|Document|Student|Exam|Clerkship|Grading|Events|Meetings|Country|City|State|Postal|County|Waive|Will|Committee|Evaluation|Award|Brief|Status|Tuition|IPEDS|FICE|MDB|CEEB|Abstract|Page)\b[^\n]{0,60}$|^[ \t]*[A-Z][A-Z &/\-]{3,}[ \t]*$)/;
      const RULES = [
        [/(?:Postal|Zip) Code|Address 2|Address Line 2/, 'address', 1], [/(?:Org|Organization|Mailing|Permanent|Home|Current Address -)? ?Address(?! 2)/, 'address', 3],
        [/(?:School |Medical School |Org |College )?Location|City|State\/Region|State\/Province|County|(?:Applicant )?Birth Location(?: - County)?|Place of Birth|Hometown/, 'geo', 1],
        [/Student ID|Document ID|IPEDS Code|FICE Code|MDB Code|CEEB(?: Code)?(?: \(Not CEEB\))?|\(Not CEEB\)|NBOME ID|NRMP ID|AACOMAS ID|Liaison ID|Record of/, 'id', 1],
        [/Recommender (?:First|Last|Middle) Name|Recommender Name|Evaluator(?: Name)?|Letter (?:Writer|Author)(?: Name)?|Contact Person/, 'person', 1],
        [/Recommender Organization|Evaluator Organization|Recommender Institution/, 'institution', 1],
        [/Authors? List|Authors?|Co-?authors?|Presenters?/, 'authors', 6], [/(?:Journal Article or Abstract|Abstract|Article|Publication|Presentation|Poster|Paper|Research) Title|Title of (?:Publication|Presentation|Abstract)/, 'pubs', 3],
        [/Review Phase|Application Stage|Program Decision/, 'progdata', 1],
      ].map(([r, cat, n]) => [new RegExp(`^[ \\t]*(?:${r.source})[ \\t]*[:\\-]?[ \\t]*(.*)$`, 'i'), cat, n]);
      const AUTH = /\p{Lu}[\p{L}'’\-]+,[ \t]*(?:\p{Lu}\.[ \t]?){1,3}|\p{Lu}[\p{L}'’]+(?:-\p{Lu}[\p{L}'’]+)?[ \t]+(?:\p{Lu}\.?){1,3}(?=[.,;]|$)|\p{Lu}[\p{L}'’\-]+[ \t]+\p{Lu}[\p{L}'’\-]+(?=,|$)/gu;
      const empty = v => !v || /^[\-–—]+$|^(?:N\/A|None|-)$/i.test(v.trim());
      for (let i = 0; i < lines.length; i++) {
        const [p0, ln] = lines[i];
        for (const [rx, cat, n] of RULES) {
          const m = ln.match(rx); if (!m) continue;
          const inline = m[1] || '', vStart = p0 + ln.length - inline.length;
          const extra = cat === 'person' ? { key: inline.trim().toLowerCase() } : {};
          const put = (a0, v) => { if (cat === 'authors') { for (const am of v.matchAll(AUTH)) add(a0 + am.index, a0 + am.index + am[0].length, 'person', 'high', { key: am[0].replace(/[.,\s]+$/, '').toLowerCase() }); } else if (cat === 'person') { // "Dr. Jane Roe, OB/GYN attending, Some Hospital" → the name only; title/organization separately
              const cut = v.search(/\s*(?:,|;|\(|\s[-–—]\s|\.\s+(?=\p{Lu}))/u); const nm = cut > 0 ? v.slice(0, cut) : v;
              add(a0, a0 + nm.length, 'person', 'high', { key: nm.trim().toLowerCase() });
              if (cut > 0) { const rest = v.slice(cut).replace(/^[\s,;(\-–—.]+/, ''), r0 = a0 + v.indexOf(rest, cut); const r2 = rest.replace(/\.?\s*Relationship\b.*$/i, ''); if (r2.trim()) add(r0, r0 + r2.length, 'writerTitle', 'high'); }
            } else add(a0, a0 + v.length, cat, 'high'); };
          if (!empty(inline)) { if (!/^(?:Yes|No|Unknown)$/i.test(inline.trim())) put(vStart, inline); break; }
          let k = i + 1, took = 0;
          while (k < lines.length && took < n) { const [q0, l2] = lines[k]; if (!l2.trim()) { if (took) break; k++; continue; } if (RULES.some(([r2]) => r2.test(l2)) || /:\s*$/.test(l2) || /^[ \t]*[A-Z][A-Z &/\-]{3,}[ \t]*$/.test(l2) || (took && GEN.test(l2))) break; if (!empty(l2)) put(q0, l2); took++; k++; }
          break;
        }
      }
      // ResidencyCAS holistic sub-scores and program codes
      // ResidencyCAS holistic and component scores are evaluation data, not identifiers: they are kept (see CASMET in resolve)
      for (const m of matches(/\bCASID[ \t]*\(?\d{4,}\)?|\b\d{6,8}[A-Z]\d\b/g, text)) add(m.index, m.index + m[0].length, 'id');
      // stand-alone 9-digit numbers (student IDs, SSN-like), UUIDs, document/attachment IDs
      for (const m of matches(/(?<![\d.\-\/])\d{9}(?![\d.\-\/])/g, text)) add(m.index, m.index + m[0].length, 'id');
      for (const m of matches(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\.pdf)?\b/gi, text)) add(m.index, m.index + m[0].length, 'id');
      // DOIs and journal item codes ("S0006-3223(21)00821-0", ".13046")
      for (const m of matches(/\b10\.\d{4,9}\/[^\s,;]+|\bS\d{4}-\d{3}[\dX]\(\d{2}\)\d{5}-[\dX]\b/g, text)) add(m.index, m.index + m[0].length, 'url');
      // suite / unit / apartment numbers on their own
      for (const m of matches(/\b(?:Unit|Suite|Ste\.?|Apt\.?|Apartment)[ \t]*#?[ \t]*[A-Z]?\d+[A-Z]?\b/g, text)) add(m.index, m.index + m[0].length, 'address');
      // "City ST US 12345" style address tails, also split across a line break
      const ABBR = 'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|PR|GU|VI';
      const CW = `(?!(?:Location|Address|Birth|City|State|Region|County|Country|Name|Code|Postal|Org|Current|Permanent|Applicant)\\b)\\p{Lu}[\\p{L}'\\-]+`;
      for (const m of matches(new RegExp(`(?:${CW}(?:[ \\t]+${CW}){0,2},?[ \\t]*\\n?[ \\t]*)?\\b(?:${ABBR})[ \\t]*\\n?[ \\t]*US\\b(?:[ \\t]*\\n?[ \\t]*\\d{5}(?:-\\d{4})?)?|(?<![\\d\\-])\\b\\d{5}-\\d{4}\\b|^[ \\t]*(?:US[ \\t]+)?\\d{5}(?:-\\d{4})?[ \\t]*$`, 'gmu'), text)) add(m.index, m.index + m[0].length, 'address');
      // state abbreviations on a field line of their own
      for (const m of matches(new RegExp(`^[ \\t]*(?:${ABBR})[ \\t]*$`, 'gm'), text)) add(m.index, m.index + m[0].length, 'geo');
      // pronouns
      for (const m of matches(/\b(?:she\/her(?:\/hers)?|he\/him(?:\/his)?|they\/them(?:\/theirs)?|she\/they|he\/they|ze\/\w+|xe\/\w+|ey\/em(?:\/eirs)?)\b/gi, text)) add(m.index, m.index + m[0].length, 'gender', 'high', { repl: '[PRONOUNS]' });
      // APA / AMA citation author lists: "Powell, J. E., Smith, M. S." · "Maldonado-Martínez J., Rodríguez-Colón R."
      for (const m of matches(/(?:\p{Lu}[\p{L}'’\-]+,[ \t]*(?:\p{Lu}\.[ \t]?){1,3},?[ \t]*(?:&[ \t]*)?){2,}|(?:\p{Lu}[\p{L}'’\-]+(?:-\p{Lu}[\p{L}'’\-]+)?[ \t]+(?:\p{Lu}\.?){1,3}[.,][ \t]*){2,}/gu, text)) if (!/^(?:Step|Level|Part|Phase)\b/.test(m[0])) for (const am of m[0].matchAll(AUTH)) add(m.index + am.index, m.index + am.index + am[0].length, 'person', 'high', { key: am[0].replace(/[.,\s]+$/, '').toLowerCase() });
      for (const m of matches(/\b(?:The[ \t]+)?Trevor Project\b|\bGLMA\b|\bOut in Medicine\b|\bLambda Legal\b/g, text)) add(m.index, m.index + m[0].length, 'identityOrg', 'high');
      // university campuses
      for (const m of matches(/\b\p{Lu}[\p{L}'\-]+(?:[ \t]+\p{Lu}[\p{L}'\-]+){0,2}[ \t]+Campus\b/gu, text)) add(m.index, m.index + m[0].length, 'school', 'review', { key: m[0].toLowerCase() });
      // institutions written in capitals ("PHILADELPHIA COLLEGE OF OSTEOPATHIC MEDICINE", "RECINTO UNIVERSITARIO DE MAYAGUEZ")
      for (const m of matches(/\b(?:UNIVERSITY|UNIVERSIDAD|COLLEGE|SCHOOL|INSTITUTE)[ \t]+OF[ \t]+[A-Z][A-Z'.\-]+(?:[ \t]+(?:OF|AND|THE|DE|DEL|[A-Z][A-Z'.\-]+)){0,5}|\b[A-Z][A-Z'.\-]{2,}(?:[ \t]+(?:OF|AND|THE|DE|DEL|[A-Z][A-Z'.\-]{2,})){0,5}[ \t]+(?:COLLEGE|UNIVERSITY|SCHOOL OF MEDICINE|MEDICAL SCHOOL|HOSPITAL|INSTITUTE|CAMPUS|MEDICAL CENTER|HEALTH SYSTEM|UNIVERSITARIO|RECINTO)(?:[ \t]+OF[ \t]+[A-Z][A-Z'.\-]+(?:[ \t]+[A-Z][A-Z'.\-]+){0,4})?\b|\bRECINTO[ \t]+UNIVERSITARIO[^\n]{0,40}/g, text)) if (!/^(?:MEDICAL SCHOOL|COLLEGES ATTENDED|SCHOOL)$/.test(m[0].trim()) && !/^(?:MEDICAL SCHOOL (?:ATTENDED|INFORMATION|TYPE|TRANSCRIPTS|PERFORMANCE)|COLLEGES ATTENDED)/.test(m[0])) add(m.index, m.index + m[0].length, /HOSPITAL|MEDICAL CENTER|HEALTH SYSTEM/.test(m[0]) ? 'institution' : 'school', 'high', { key: m[0].toLowerCase() });
      // a person's name in capitals under an evaluator heading
      for (const m of matches(/(?:EVALUATOR INFORMATION|EVALUATOR|PREPARED BY|SIGNED)[ \t]*\n[ \t]*([A-Z][A-Z'’\-]+(?:[ \t]+[A-Z]\.?)?(?:[ \t]+[A-Z][A-Z'’\-]+){1,2})[ \t]*$/gm, text)) { const g = groupSpan(m, 1); add(g[0], g[1], 'person', 'high', { key: m[1].toLowerCase() }); }
      // transcript dates like 20-AUG-2026
      for (const m of matches(/\b\d{1,2}-(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)-\d{2,4}\b/gi, text)) add(m.index, m.index + m[0].length, 'dates');
    }
    // --- contact & IDs
    for (const m of matches(P.email, text)) add(m.index, m.index + m[0].length, 'email');
    for (const m of matches(P.url, text)) add(m.index, m.index + m[0].length, 'url');
    for (const m of matches(P.handle, text)) add(m.index, m.index + m[0].length, 'url');
    for (const m of matches(P.phone, text)) add(m.index, m.index + m[0].length, 'phone');
    for (const m of matches(P.phoneLabel, text)) { const g = groupSpan(m, 1); if (g) add(g[0], g[1], 'phone'); }
    for (const m of matches(P.ssn, text)) add(m.index, m.index + m[0].length, 'id');
    for (const rx of [P.idLabel, P.idLabel2]) for (const m of matches(rx, text)) { if (/\d/.test(m[1])) { const g = groupSpan(m, 1); add(g[0], g[1], 'id'); } }
    // application IDs on their own, e.g. "RCAS-27-93001" in headers, file names and "Application ID: …" lines
    for (const m of matches(/\b(?:RCAS|CAS|ERAS|AAMC|APPL?)-?\d{2,4}-\d{4,8}\b|\b(?:Application|Applicant)\s+ID\s*[:#]?\s*([A-Z0-9][A-Z0-9\-]{4,20})/g, text)) { if (/^APP-\d{4}$/.test(m[0])) continue; const g = m[1] ? groupSpan(m, 1) : [m.index, m.index + m[0].length]; if (/\d/.test(text.slice(g[0], g[1]))) add(g[0], g[1], 'id'); }
    for (const m of matches(P.id8, text)) add(m.index, m.index + m[0].length, 'id');
    for (const m of matches(P.idDash, text)) add(m.index, m.index + m[0].length, 'id');
    for (const m of matches(P.casFile, text)) add(m.index, m.index + m[0].length, 'id');
    for (const m of matches(P.dob, text)) { const g = groupSpan(m, 1); add(g[0], g[1], 'dob'); }
    for (const m of matches(P.street, text)) add(m.index, m.index + m[0].length, 'address', 'high', { keepDot: '.' });
    for (const m of matches(P.pobox, text)) add(m.index, m.index + m[0].length, 'address');
    for (const m of matches(P.cityStateZip, text)) add(m.index, m.index + m[0].length, 'address');
    for (const m of matches(P.addrLabel, text)) { if (/\d/.test(m[1])) { const g = groupSpan(m, 1); add(g[0], g[1], 'address'); } }
    for (const m of matches(P.spanishStreet, text)) add(m.index, m.index + m[0].length, 'address');

    // --- names of other people
    const personKey = full => {
      const parts = full.replace(/['’]s$/, '').split(/\s+/).filter(p => !/^\p{Lu}\.$/u.test(p));
      return (parts[parts.length - 1] || full).toLowerCase();
    };
    const addPerson = (s, e, conf) => {
      const t = text.slice(s, e).replace(/^(?:Dr|Mr|Mrs|Ms|Miss|Mx|Prof|Professor|Doctor)\.?\s+/, '');
      const k = personKey(t);
      add(s, e, 'person', conf, { key: k });
      for (const p of t.split(/\s+/)) {
        const b = p.replace(/['’]s$/, '').replace(/[.,]$/, '');
        if (b.length >= 3 && /^\p{Lu}/u.test(b) && !L.NOT_NAMES.has(b) && !nameKeys.has(b)) nameKeys.set(b, k);
      }
    };
    for (const m of matches(P.nameTitle, text)) {
      const nm = m[1].split(/\s+/); while (nm.length && L.NOT_NAMES.has(nm[nm.length - 1].replace(/['’]s$/, ''))) nm.pop();
      if (!nm.length || L.NOT_NAMES.has(nm[0])) continue;
      const end = m.index + m[0].indexOf(m[1]) + nm.join(' ').length;
      if (text.slice(m.index, end).split(/\s+/).length > 1 || nm.length) addPerson(m.index, end, 'high');
    }
    for (const m of matches(P.nameTitle2, text)) if (looksLikeName(m[1])) addPerson(m.index, m.index + m[0].length, 'high');
    for (const m of matches(P.nameCred, text)) {
      let nm = m[1]; const parts = nm.split(/\s+/);
      while (parts.length && L.NOT_NAMES.has(parts[0])) parts.shift();
      if (parts.length < 2 || !looksLikeName(parts.join(' '))) continue;
      const s = m.index + m[0].indexOf(parts.join(' ').split(' ')[0], m[0].indexOf(m[1]));
      addPerson(s, m.index + m[0].indexOf(m[1]) + m[1].length, 'high');
    }
    for (const rx of [P.nameLabel, P.closing]) for (const m of matches(rx, text)) {
      let v = m[1].replace(/\s*,\s*(?:M\.?D|D\.?O|Ph\.?D|MPH|MS|FACOG|FACS).*$/i, '').trim();
      v = v.replace(/\s{2,}.*$/, '');
      if (looksLikeName(v) && v.split(/\s+/).length <= 5) { const g = groupSpan(m, 1); addPerson(g[0], g[0] + m[1].indexOf(v) + v.length, 'high'); }
    }
    const ROLE_CUE = /\b(?:M\.?D\.?|D\.?O\.?|Ph\.?D|MPH|MSc?|MBBS|FACOG|FACOOG|FACS|FACP|FAAP|FAAFP|CNM|NP|PA-C|RN|DNP|Dr\.?|Prof\.?|Professor|Chair|Chairman|Chairwoman|Director|Dean|Attending|Preceptor|Supervisor|Mentor|Evaluator|Recommender|Reviewer|Letter writer|Signed|Signature|Sincerely|Respectfully|Regards|Program Director|Clerkship Director)\b/;
    const lineAround = (s0, e0) => { const a0 = text.lastIndexOf('\n', s0 - 1) + 1, b0 = text.indexOf('\n', e0); return text.slice(a0, b0 < 0 ? text.length : b0); };
    const prevLines = (s0, n) => { let i0 = s0; for (let k = 0; k <= n && i0 > 0; k++) i0 = text.lastIndexOf('\n', i0 - 2); return text.slice(Math.max(0, i0), s0); };
    for (const m of matches(P.firstLast, text)) {
      if (L.AMBIGUOUS_FIRST.has(m[1]) || L.NOT_NAMES.has(m[2].replace(/['’]s$/, ''))) continue;
      const e0 = m.index + m[0].length, ln = lineAround(m.index, e0);
      const sure = ROLE_CUE.test(ln) || /^(?:Sincerely|Respectfully(?: submitted)?|Best regards|Kind regards|Warm regards|Regards|Yours truly|Cordially)[,.]?\s*$/im.test(prevLines(m.index, 3)) || /^[ \t]*[\p{Lu}][\p{L}'’.-]+(?:[ \t]+[\p{Lu}][\p{L}'’.-]+){1,3}[ \t]*,?[ \t]*$/u.test(ln) && /(?:Sincerely|Respectfully|regards)/i.test(prevLines(m.index, 4));
      addPerson(m.index, e0, sure ? 'high' : 'review');
    }
    for (const m of matches(P.citation, text)) {
      for (const n of matches(P.citeOne, m[0])) { const w = n[0]; if (L.NOT_NAMES.has(w) || w.length < 2) continue; addPerson(m.index + n.index, m.index + n.index + w.length, 'high'); }
    }
    // learned terms from other files of the same applicant
    for (const [cat, list] of Object.entries(ctx.learned || {})) for (const it of list) {
      const t = typeof it === 'string' ? it : it.t; if (!t || t.length < 3) continue;
      // a learned name may wrap onto the next line in another document ("Pinegate\nRegional Hospital")
      for (const m of matches(re(`${LB}${esc(t).replace(/\s+/g, '(?:[ \\t]+|[ \\t]*\\n[ \\t]*)')}(?:['’]s)?${RB}`, 'gu'), text)) add(m.index, m.index + m[0].length, cat, 'high', it.key ? { key: it.key } : {});
    }
    // propagate discovered person names (e.g., "Smith" alone after "Dr. Jane Smith")
    for (const [tok, k] of nameKeys) {
      for (const m of matches(re(`${LB}${esc(tok)}(?:['’]s)?${RB}`, 'gu'), text)) add(m.index, m.index + m[0].length, 'person', 'high', { key: k });
    }

    // --- schools & institutions (capitalized sequences with keywords)
    for (const m of matches(P.capSeq, text)) {
      let cursor = m.index;
      for (const raw of segments(m[0].split(/[ \t]+/))) {
        const words = trimSeg(raw);
        const segLoc = locate(text, raw, cursor); if (segLoc) cursor = segLoc[1];
        if (words.length < 2 || !segLoc) continue;
        // split "X University and Y Hospital"
        const chunks = []; let cur = [];
        for (let i = 0; i < words.length; i++) {
          const w = words[i];
          if ((w === 'and' || w === '&') && cur.some(x => SCHOOL_KW.test(x.replace(/[’'].*$/, '')) || INST_KW.test(x)) && words.slice(i + 1).some(x => SCHOOL_KW.test(x) || INST_KW.test(x))) { chunks.push(cur); cur = []; continue; }
          cur.push(w);
        }
        chunks.push(cur);
        let from = segLoc[0];
        for (const ch of chunks) {
          if (!ch.length) continue;
          const loc = locate(text, ch, from); if (!loc) continue; from = loc[1];
          const clean = ch.map(w => w.replace(/[.,;:!?]$/, '').replace(/[’']s$/, ''));
          const hasSchool = clean.some(w => SCHOOL_KW.test(w));
          const hasInst = clean.some(w => INST_KW.test(w));
          if (!hasSchool && !hasInst) continue;
          const specific = clean.filter(w => /^\p{Lu}/u.test(w) && !GENERIC.has(w) && !SCHOOL_KW.test(w) && !INST_KW.test(w));
          if (!specific.length) continue;
          const phrase = clean.join(' ');
          if (/^(Department|Division|Section)\b/.test(phrase)) continue;
          add(loc[0], loc[1], hasSchool ? 'school' : 'institution', 'high', { key: phrase.toLowerCase().replace(/^the\s+/, '') });
        }
      }
    }
    for (const m of matches(P.schools, text)) if (!/(?:District of|British|Universidad de)\s*$/.test(text.slice(Math.max(0, m.index - 16), m.index))) add(m.index, m.index + m[0].length, 'school', L.AMBIGUOUS_SCHOOLS.has(m[0]) ? 'review' : 'high', { key: m[0].toLowerCase() });
    for (const m of matches(P.insts, text)) add(m.index, m.index + m[0].length, 'institution', L.AMBIGUOUS_INSTITUTIONS.has(m[0]) ? 'review' : 'high', { key: m[0].toLowerCase() });

    // --- Tier 2 others
    for (const m of matches(P.writerTitle, text)) add(m.index, m.index + m[0].length, 'writerTitle');
    for (const m of matches(P.states, text)) add(m.index, m.index + m[0].length, 'geo', L.AMBIGUOUS_STATES.has(m[0]) ? 'review' : 'high');
    for (const m of matches(P.stateComma, text)) { const g = groupSpan(m, 1); add(g[0], g[1], 'geo'); }
    for (const m of matches(P.stateStand, text)) add(m.index, m.index + m[0].length, 'geo');
    for (const m of matches(P.countries, text)) add(m.index, m.index + m[0].length, 'geo', L.AMBIGUOUS_COUNTRIES.has(m[0]) ? 'review' : 'high');
    for (const m of matches(P.cities, text)) add(m.index, m.index + m[0].length, 'geo', L.AMBIGUOUS_CITIES.has(m[0]) ? 'review' : 'high');
    for (const m of matches(P.cityST, text)) { const c = m[1].split(/[ \t]+/); while (c.length && L.NOT_NAMES.has(c[0])) c.shift(); if (c.length && !c.every(w => L.NOT_NAMES.has(w))) { const st = m.index + m[0].indexOf(c.join(' ')); add(st, st + c.join(' ').length, 'geo', 'high', { learn: true }); add(m.index + m[0].lastIndexOf(',') + 1, m.index + m[0].length, 'geo'); } }
    for (const m of matches(P.cityCountry, text)) { const c = m[1].split(/[ \t]+/); while (c.length && L.NOT_NAMES.has(c[0])) c.shift(); if (c.length && !c.every(w => L.NOT_NAMES.has(w))) { const st = m.index + m[0].indexOf(c.join(' ')); add(st, st + c.join(' ').length, 'geo', 'high', { learn: true }); } }
    for (const m of matches(P.landmark, text)) if (!L.NOT_NAMES.has(m[0].split(/\s+/)[0])) add(m.index, m.index + m[0].length, 'geo', 'review');
    for (const m of matches(P.hometown, text)) { if (!L.NOT_NAMES.has(m[1].split(' ')[0])) { const g = groupSpan(m, 1); add(g[0], g[1], 'geo', 'review'); } }
    const LANGS = /^(?:Spanish|English|French|Portuguese|Mandarin|Cantonese|Chinese|Hindi|Urdu|Arabic|Haitian Creole|Creole|Korean|Vietnamese|Tagalog|Filipino|Russian|Ukrainian|Polish|Italian|German|Japanese|Bengali|Punjabi|Gujarati|Farsi|Persian|Hebrew|Yiddish|Greek|Turkish|Amharic|Swahili|Yoruba|Igbo|Somali|Albanian|Armenian|Romanian|Hungarian|Tamil|Telugu|Malayalam|Nepali|Thai|Khmer|Hmong|Dutch|Swedish|Sign Language|ASL)$/i;
    const LANG_CUE = /speak|speaking|language|fluen|proficien|native|conversational|bilingual|multilingual|interpret|translat|patients|literacy|spoken/i;
    for (const m of matches(P.demo, text)) { if (LANGS.test(m[0]) && (text[m.index + m[0].length] === '-' || LANG_CUE.test(text.slice(Math.max(0, m.index - 45), m.index + m[0].length + 45)))) continue; add(m.index, m.index + m[0].length, 'demographic', L.AMBIGUOUS_DEMOGRAPHIC.has(m[0]) ? 'review' : 'high'); }
    for (const m of matches(P.identityAcr, text)) add(m.index, m.index + m[0].length, 'identityOrg', 'review');
    for (const m of matches(P.capSeq, text)) {
      if (!(ORG_KW.test(m[0]) && IDENT_RE.test(m[0]))) continue;
      let cursor = m.index;
      for (const raw of segments(m[0].split(/[ \t]+/))) {
        const segLoc = locate(text, raw, cursor); if (!segLoc) continue; cursor = segLoc[1];
        // split on "and (the)" between two organization names
        const parts = []; let cur = [];
        const words = trimSeg(raw);
        for (let i = 0; i < words.length; i++) {
          if ((words[i] === 'and' || words[i] === '&') && ORG_KW.test(cur.join(' ')) && ORG_KW.test(words.slice(i + 1).join(' '))) { parts.push(cur); cur = []; continue; }
          cur.push(words[i]);
        }
        parts.push(cur);
        let from = segLoc[0];
        for (let pw of parts) {
          pw = trimSeg(pw); if (!pw.length) continue;
          const loc = locate(text, pw, from); if (!loc) continue; from = loc[1];
          const ph = pw.join(' ');
          if (ORG_KW.test(ph) && IDENT_RE.test(ph)) add(loc[0], loc[1], 'identityOrg', 'review');
        }
      }
    }
    for (const m of matches(P.age, text)) {
      const n = parseInt(m[1] || m[2] || m[3] || m[4], 10);
      add(m.index, m.index + m[0].length, 'age', 'high', { age: n });
    }
    for (const m of matches(P.date, text)) add(m.index, m.index + m[0].length, 'dates');
    for (const m of matches(P.classOf, text)) add(m.index, m.index + m[0].length, 'dates');
    for (const m of matches(P.year, text)) add(m.index, m.index + m[0].length, 'dates');
    for (const m of matches(P.training, text)) add(m.index, m.index + m[0].length, 'training');
    for (const m of matches(P.scores, text)) { const g = groupSpan(m, 1); if (g) add(g[0], g[1], 'scores'); }
    for (const m of matches(P.percentile, text)) add(m.index, m.index + m[0].length, 'scores');
    for (const m of matches(P.honors, text)) add(m.index, m.index + m[0].length, 'honors');
    for (const m of matches(P.visa, text)) add(m.index, m.index + m[0].length, 'visa');
    for (const m of matches(P.genderPron, text)) add(m.index, m.index + m[0].length, 'gender', 'high', { repl: pronounRepl(m[0], text, m.index + m[0].length) });
    for (const m of matches(P.genderNoun, text)) add(m.index, m.index + m[0].length, 'gender', 'high', { repl: /\b(?:gender|sex)(?:\s+identity)?\b[^\n]{0,30}$/i.test(text.slice(Math.max(0, m.index - 45), m.index)) ? '[GENDER]' : nounRepl(m[0]) });

    // LetterSteward: extra detectors supplied by the caller (health / patient details, custom rules)
    if (typeof ctx.extra === 'function') for (const x of ctx.extra(text) || []) add(x.s, x.e, x.cat, x.conf || 'high', x.more || {});

    return resolve(text, spans, ctx);
  }

  function caseLike(src, out) { return /^\p{Lu}/u.test(src) ? out[0].toUpperCase() + out.slice(1) : out; }
  const VERB_MAP = { is: 'are', was: 'were', has: 'have', does: 'do', "isn't": "aren't", "wasn't": "weren't", "hasn't": "haven't", "doesn't": "don't", 'isn’t': 'aren’t', 'wasn’t': 'weren’t', 'hasn’t': 'haven’t', 'doesn’t': 'don’t' };
  const NOT_VERB = /^(?:and|or|but|as|is|was|this|that|his|its|us|thus|plus|always|perhaps|towards|across|less|unless|bus|gas|yes|nevertheless|regardless|has|does)$/;
  function verbAgree(v) {
    if (VERB_MAP[v]) return VERB_MAP[v];
    if (NOT_VERB.test(v) || !/^[a-z]{3,}s$/.test(v) || /(?:ss|us|is|ous|ys)$/.test(v)) return v;
    if (/(?:ches|shes|sses|xes|zzes|oes)$/.test(v)) return v.slice(0, -2);
    if (/[^aeiou]ies$/.test(v)) return v.slice(0, -3) + 'y';
    return v.slice(0, -1);
  }
  function pronounRepl(w, text, after) {
    const sv = w.match(/^(she|he)(['’](?:s|ll|d))?(?:(\s+)([a-z]+n['’]t|[a-z]+))?(?:(\s+)([a-z]+n['’]t|[a-z]+))?$/i);
    if (sv) {
      const subj = caseLike(sv[1], 'they');
      let contr = sv[2] ? ({ "'s": "'re", '’s': '’re' }[sv[2].toLowerCase()] || sv[2]) : '';
      let rest = '';
      const words = [[sv[3], sv[4]], [sv[5], sv[6]]].filter(x => x[1]);
      // adverb (if any) passes through; the first real verb is conjugated
      let done = !!sv[2];
      for (const [sp, wd] of words) {
        const isAdv = /^(?:also|then|always|often|never|really|truly|consistently|quickly|clearly|continually|routinely|frequently|readily|subsequently|eventually|now|still)$/i.test(wd);
        if (!done && !isAdv) { rest += sp + verbAgree(wd); done = true; } else rest += sp + wd;
      }
      return subj + contr + rest;
    }
    const lw = w.toLowerCase();
    const map = { she: 'they', he: 'they', him: 'them', his: 'their', hers: 'theirs', herself: 'themself', himself: 'themself' };
    let out = map[lw];
    if (lw === 'her') {
      const next = (text.slice(after).match(/^\s*([\p{L}']+|[.,;:!?)]|$)/u) || [])[1] || '';
      const prev = (text.slice(Math.max(0, after - w.length - 30), after - w.length).match(/([A-Za-z]+)\s*$/) || [])[1] || '';
      const objectish = /^(?:[.,;:!?)]|a|an|the|to|and|or|but|nor|yet|so|in|on|at|for|with|without|as|from|by|that|this|these|those|was|is|be|during|throughout|well|again|very|more|most|about|into|onto|over|off|up|out|before|after|since|because|when|while|if|until|despite|like|than|here|there|today|now|immediately|highly|enough|personally|directly|closely|daily|regularly|myself|ourselves|through|across|among|between|toward|towards|against|beyond|within|via|whom|who|which|whose|whenever|wherever|unconditionally|enthusiastically|strongly|wholeheartedly|)$/i.test(next);
      const objVerb = /^(?:recommend|recommended|support|supported|endorse|endorsed|encourage|encouraged|consider|considered|rank|ranked|know|knew|known|met|meet|saw|see|seen|watched|observed|supervised|mentored|taught|teach|asked|told|tell|gave|give|found|find|trust|trusted|thank|thanked|invite|invited|hire|hired|chose|choose|selected|select|named|call|called|made|make|let|helped|help|joined|join|precepted|evaluated|rated|describe|described|place|placed|put|show|showed|offer|offered|assigned|assign|allow|allowed|expect|expected|with|for|to|about|of|by|from|toward|beside|behind|like)$/i.test(prev);
      out = (objectish || (objVerb && !/^(?:own|work|performance|skills?|ability|abilities|patients?|team|knowledge|clinical|communication|presentation|research|role|time|year|rotation|career|interest|passion|dedication|commitment|husband|family|application|letter|progress|growth|potential|maturity|professionalism|kindness|compassion|leadership|enthusiasm|curiosity|attention|approach|notes?|care|thoughtfulness)$/i.test(next))) ? 'them' : 'their';
    }
    if (lw === 'his') {
      const next = (text.slice(after).match(/^\s*([\p{L}']+|[.,;:!?)]|$)/u) || [])[1] || '';
      if (/^(?:[.,;:!?)]|)$/.test(next)) out = 'theirs';
    }
    return caseLike(w, out);
  }
  function nounRepl(w) {
    const lw = w.toLowerCase().replace(/\.$/, '');
    const map = { woman: 'person', man: 'person', women: 'people', men: 'people', female: '[gender]', male: '[gender]', nonbinary: '[gender]', 'non-binary': '[gender]', transgender: '[gender]', girl: 'child', boy: 'child', girls: 'children', boys: 'children', lady: 'person', ladies: 'people', gentleman: 'person', gentlemen: 'people', mother: 'parent', father: 'parent', wife: 'spouse', husband: 'spouse', daughter: 'child', son: 'child', sister: 'sibling', brother: 'sibling', mr: 'Mx.', mrs: 'Mx.', ms: 'Mx.', miss: 'Mx.' };
    return caseLike(w, map[lw] || '[gender]');
  }

  const CASMET = new RegExp(String.raw`(?:^|\n)[ \t]*(?:Holistic\s*Score|Academic\s*Metrics|Work\s*Experience|Community\s*Service\s*\/\s*Advocacy|Community\s*Service|Research\s*Experience|Teaching\s*Experience|Background\s*and\s*Lived\s*Experience|Lived\s*Experience|Values\s*and\s*Competencies|Leadership\s*Experience|Clinical\s*Experience)(?:\s+Score)?[ \t]*[:\-]?\s*\d{1,3}(?:\.\d{1,2})?[ \t]*(?=\n|$)`, 'g');
  function resolve(text, spans, ctx) {
    // keep ranges
    const keepRanges = [];
    for (const k of (ctx.keep || [])) {
      const t = k.trim(); if (t.length < 2) continue;
      for (const m of matches(re(`${LB}${esc(t).replace(/\s+/g, '\\s+')}${RB}`, 'giu'), text)) keepRanges.push([m.index, m.index + m[0].length]);
    }
    // ResidencyCAS holistic / component scores: label and value are always kept exactly (decimals included)
    for (const m of matches(CASMET, text)) keepRanges.push([m.index, m.index + m[0].length]);
    const inKeep = sp => sp.cat !== 'custom' && sp.cat !== 'applicant' && keepRanges.some(([a, b]) => sp.s < b && sp.e > a && (sp.s >= a && sp.e <= b || sp.cat !== 'person'));
    // A "maybe" inside a labelled identity field of the application is not a maybe: the label says what it is
    // (Self-identification / Race / Ethnicity / Religion / Citizenship / Place of Birth / Hometown / Permanent Address / Org Name / Recommender …)
    {
      const FIELD = /^[ \t]*(?:Self[- ]identification(?:\s*\(optional\))?|Race(?:\s+and\s+Ethnicity)?|Ethnicity|Religion|Religious affiliation|Citizenship|Country of citizenship|Place of Birth|Birth(?:place| Location)|Hometown|Permanent Address|Current Address(?: County)?|Mailing Address|Gender(?: identity)?|Pronouns|Sexual orientation|Org(?:anization)? Name|Recommender(?: [A-Za-z]+)*|Evaluator|Letter writer|Reviewer|Signed by|Medical School|School|College|Undergraduate)\b[^\n]{0,4}/i;
      const lineStart = i0 => text.lastIndexOf('\n', i0 - 1) + 1;
      for (const sp of spans) {
        if (sp.conf !== 'review' || !['demographic', 'geo', 'identityOrg', 'person', 'school', 'institution'].includes(sp.cat)) continue;
        const ln = text.slice(lineStart(sp.s), sp.s);
        if (FIELD.test(ln) && ln.length < 90) sp.conf = 'high';
      }
    }
    const cand = spans.filter(sp => !inKeep(sp));
    cand.sort((a, b) => (CATS[b.cat].prio - CATS[a.cat].prio) || ((b.e - b.s) - (a.e - a.s)) || (a.conf === 'high' ? -1 : 1));
    const taken = [];
    const overlaps = sp => taken.some(t => sp.s < t.e && sp.e > t.s);
    for (const sp of cand) if (!overlaps(sp)) taken.push(sp);
    taken.sort((a, b) => a.s - b.s);
    return taken;
  }

  // ---------- document type ----------
  const DOC_TYPES = [
    ['eras', 'ResidencyCAS Application'], ['cv', 'CV / Experiences'], ['ps', 'Personal Statement'], ['mspe', 'MSPE'],
    ['lor', 'Letter of Recommendation'], ['transcript', 'Transcript'], ['scores', 'Board Scores'], ['ecfmg', 'ECFMG Status'], ['other', 'Other'],
  ];
  function classify(name, text) {
    const n = (name || '').toLowerCase(), t = (text || '').slice(0, 4000).toLowerCase(), all = (text || '').toLowerCase();
    const has = (...w) => w.some(x => n.includes(x));
    if (has('mspe', 'dean', 'performance eval')) return 'mspe';
    if (has('lor', 'letter', 'recommend', 'reference', 'slor')) return 'lor';
    if (has('personal statement', 'personal_statement', 'personalstatement', 'ps_', '_ps', 'statement')) return 'ps';
    if (has('usmle', 'comlex', 'step1', 'step2', 'step 1', 'step 2', 'score', 'nbme', 'nbome')) return 'scores';
    if (has('transcript')) return 'transcript';
    if (has('cv', 'curriculum', 'resume', 'experience')) return 'cv';
    if (has('eras', 'application', 'myeras', 'pdws')) return 'eras';
    // v2.63.1: a long document that is the ResidencyCAS application itself is the application, even if page 1 lists COMLEX/USMLE results
    if (all.length > 12000 && /residencycas|residency ?cas/.test(t) && /(?:medical education|licensing exam|personal statement|experiences?)/.test(all.slice(0, 60000))) return 'eras';
    if (/medical (?:student|school) performance evaluation|dean'?s letter|\bmspe\b/.test(t)) return 'mspe';
    if (/(?:united states medical licensing|comlex-usa|usmle transcript|score report|nbome)/.test(t)) return 'scores';
    if (/personal statement/.test(t)) return 'ps';
    if (/(?:letter of recommendation|dear (?:program director|selection committee|residency|colleague|members)|to whom it may concern|pleasure to (?:recommend|write)|(?:writing|write) (?:this letter )?(?:to|in) (?:recommend|support)|recommend .{0,40} (?:for|to) your (?:program|residency))/.test(all)) return 'lor';
    if (/(?:academic transcript|official transcript|course\s+(?:title|name).{0,40}grade|cumulative gpa)/.test(t)) return 'transcript';
    if (/^\s*(?:eras|myeras|electronic residency application)/.test(t) || (/aamc id/.test(t) && /applicant name|self identification|medical education/.test(t))) return 'eras';
    if (/(?:curriculum vitae|work experience|education\s*\n|experiences?\s*\n|publications?\s*\n)/.test(t)) return 'cv';
    if (/(?:aamc id|electronic residency application|eras|applicant id)/.test(t)) return 'eras';
    return 'other';
  }

  // ---------- applicant identity from a document ----------
  function guessApplicant(fileName, text) {
    const out = {};
    const head = (text || '').slice(0, 6000);
    const aamc = head.match(/AAMC\s*(?:ID|Number|No\.?|#)?\s*[:#]?\s*(\d{8})/i) || (fileName || '').match(/(?<!\d)(\d{8})(?!\d)/);
    if (aamc) out.aamc = aamc[1];
    const cas = head.match(/(?:ResidencyCAS|CAS)\s*(?:ID|Number|No\.?|#)?\s*[:#]?\s*(\d{6,12})(?!\d)/) || head.match(/(?:ResidencyCAS|CAS)\b[^\n]{0,40}?\b(?:ID|Number)\s*[:#]?\s*([A-Z]{2,6}-\d{2}-\d{4,8}|[A-Z]{2,6}-?\d{6,10})/) || (fileName || '').match(/^((?:RCAS|CAS)-?\d{2}-\d{4,8})[_\- ]/i) || (fileName || '').match(/CAS[_\- ]?(?:ID[_\- ]?)?(\d{6,12})(?!\d)/i);
    if (cas) out.cas = cas[1].toUpperCase();
    const pref = head.match(/(?:[Pp]referred [Nn]ame|[Nn]ickname|Goes by|Also known as)\s*[:\-]?\s*([\p{Lu}][\p{L}'’\-]+(?:[ \t]+[\p{Lu}][\p{L}'’\-]+)?)/u);
    if (pref) out.aliases = [pref[1]];
    // first labelled line whose value actually looks like a name (skips headings such as "Applicant identification / personal information")
    let nm = '';
    for (const lab of head.matchAll(/^[ \t]*(?:Applicant(?: Name)?|Legal [Nn]ame|Full [Nn]ame|Name|Student(?: Name)?|Candidate|Examinee)\s*:?[ \t]+([^\n]{3,80})$/gm)) {
      const v = lab[1].split(/\s*[·|•–—]\s*|\s{2,}|\s+(?:CAS|AAMC|NRMP)\b|\s+-\s+/)[0].trim();
      if (/^[\p{Lu}][\p{L}'’.\-]*(?:,?[ \t]+[\p{Lu}][\p{L}'’.\-]*){1,4}$/u.test(v)) { nm = v; break; }
    }
    if (!nm) {
      const top = head.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 4).find(x => /^[\p{Lu}][\p{L}'’\-]+(?:[ \t]+[\p{Lu}][\p{L}'’\-]+)?,[ \t]+[\p{Lu}][\p{L}'’\-]+(?:[ \t]+[\p{Lu}][\p{L}'’\-]+)?$/u.test(x));
      if (top) nm = top;
    }
    if (!nm) {
      const f = head.match(/^[ \t]*First Name\s*:\s*([^\n]{2,40})$/im), l = head.match(/^[ \t]*Last Name\s*:\s*([^\n]{2,40})$/im);
      if (f && l) nm = `${f[1].trim()} ${l[1].trim()}`;
    }
    if (nm) {
      if (/,/.test(nm)) { const [last, first] = nm.split(',').map(s => s.trim()); const fp = (first || '').split(/\s+/); out.first = fp[0]; out.middle = fp.slice(1).join(' '); out.last = last; }
      else { const p = nm.split(/\s+/).filter(x => !/^\p{Lu}\.$/u.test(x)); out.first = p[0]; if (p.length >= 3) { out.middle = p[1]; out.last = p.slice(2).join(' '); } else out.last = p.slice(1).join(' '); }
      if (L.NOT_NAMES.has(out.first) || L.NOT_NAMES.has(out.last)) { delete out.first; delete out.last; delete out.middle; }
    }
    if (!out.last) {
      // filename like Last_First_... or Last, First - LoR.pdf
      let base = (fileName || '').replace(/\.[^.]+$/, '');
      const idFirst = /^[A-Z]{0,6}-?[\d][\d-]{4,}[_ ]/.test(base); base = base.replace(/^[A-Z]{0,6}-?[\d][\d-]{4,}[_ ]+/, '');
      const m = base.match(/^([A-Z][a-zA-Z'\-]+)[_, ]+\s*([A-Z][a-zA-Z'\-]+)/);
      if (m && idFirst) [m[1], m[2]] = [m[2], m[1]]; // "ID_First_Last_…" exports
      if (m && !L.NOT_NAMES.has(m[1]) && !L.NOT_NAMES.has(m[2]) && !/^(LoR|MSPE|CV|PS|ERAS|Letter|Personal|Transcript|USMLE|COMLEX|Step|Application)$/i.test(m[1])) { out.last = m[1]; out.first = m[2]; out.fromFile = true; }
    }
    return out;
  }

  // ---------- learn terms to propagate across an applicant's files ----------
  const TRAIL_GENERIC = /^(?:University|College|School|Institute|Academy|Hospital|Hospitals|Medical|Medicine|Center|Centre|Health|Healthcare|System|Clinic|of|the|and|for|Osteopathic|Sciences|Science)$/;
  function learnTerms(spans) {
    const out = { geo: [], person: [], school: [], institution: [] }, seen = new Set();
    const push = (cat, t, key) => { t = t.replace(/['’]s$/, '').trim(); const k = cat + '|' + t; if (t.length < 3 || seen.has(k) || L.NOT_NAMES.has(t)) return; seen.add(k); out[cat].push(key ? { t, key } : { t }); };
    for (const sp of spans) {
      if (sp.cat === 'geo' && sp.learn) push('geo', sp.text);
      // a field value such as "Place of Birth  Pune, India" also teaches its city ("Pune") for the applicant's other documents
      if (sp.cat === 'geo' && !sp.learn && sp.conf === 'high' && /,/.test(sp.text)) { const c = sp.text.split(',')[0].trim(); if (c.length >= 4 && /^\p{Lu}[\p{L}'’\-]+(?:[ \t]+\p{Lu}[\p{L}'’\-]+){0,2}$/u.test(c) && !L.NOT_NAMES.has(c) && !(L.COUNTRIES || []).includes(c) && !L.STATES.includes(c)) push('geo', c); }
      if (sp.cat === 'person' && sp.conf === 'high') {
        const t = sp.text.replace(/^(?:Dra|Dr|Mr|Mrs|Ms|Miss|Mx|Prof|Profa|Sra|Sr|Srta|Professor|Doctor)\.?\s+/, '');
        push('person', t, sp.key);
        if (t.split(/\s+/).length <= 4) for (const w of t.split(/\s+/)) if (w.length >= 4 && /^\p{Lu}\p{Ll}+(?:[-'’]\p{Lu}?\p{Ll}+)*$/u.test(w) && !L.NOT_NAMES.has(w.replace(/['’]s$/, ''))) push('person', w, sp.key);
      }
      if ((sp.cat === 'school' || sp.cat === 'institution') && sp.conf === 'high') {
        push(sp.cat, sp.text, sp.key);
        const w = sp.text.split(/\s+/); while (w.length && TRAIL_GENERIC.test(w[w.length - 1])) w.pop(); while (w.length && /^(?:the|The|of)$/.test(w[0])) w.shift();
        const core = w.join(' ');
        if (core && core !== sp.text && !w.every(x => TRAIL_GENERIC.test(x) || L.NOT_NAMES.has(x)) && (w.length >= 2 || core.length >= 6)) push(sp.cat, core, sp.key);
      }
    }
    return out;
  }

  // ---------- split a combined application export into sections ----------
  const SECTION_RE = /^[ \t]*(?:(?:Section\s+)?(?:\d+|[IVX]+)[.)]?\s*[—–:\-.|]?\s*)?(Recommendation\s+\d+\b|(?:OB\s*\/?\s*GYN\s+)?Standardi[sz]ed Letter of Evaluation|SLOE\b|Personal Statement|Medical Student Performance Evaluation|Medical School Performance Evaluation|MSPE\b|Dean'?s Letter|Letters? of Recommendation|Letter\s+\d+\s+of\s+\d+|ECFMG Certification Status Report|ECFMG Status Report|Official (?:Academic )?Transcript|Academic Transcript|(?:Simulated |Unofficial )?Medical School Transcript|(?:USMLE|COMLEX)[^\n]{0,40}(?:Transcript|Score Report)|Licensing Examination Score Report)[^\n]{0,90}$/gim;
  function headingType(h) {
    h = h.toLowerCase();
    if (/personal statement/.test(h)) return 'ps';
    if (/performance evaluation|mspe|dean/.test(h)) return 'mspe';
    if (/letter|recommendation|sloe/.test(h)) return 'lor';
    if (/ecfmg/.test(h)) return 'ecfmg';
    if (/transcript/.test(h) && !/usmle|comlex/.test(h)) return 'transcript';
    return 'scores';
  }
  function splitSections(text) {
    const hits = [];
    // skip checklist rows such as "USMLE Step 2 CK transcript  Included as simulated scores"
    for (const m of matches(SECTION_RE, text)) { if (/\b(?:included|following section|availability|attached|pending|submitted|present in|on file|not received|received)\b/i.test(m[0])) continue;
      // v2.54: a heading is a short title line, not a wrapped sentence ("personal statement and curriculum vitae in preparing this letter.")
      { const le = text.indexOf('\n', m.index), line = text.slice(m.index, le < 0 ? undefined : le).trim(); if (/^[a-z]/.test(line) || line.length > 90 || (/[.,;]\s*$/.test(line) && line.split(/\s+/).length > 5) || /^[A-Za-z][^\n]*\b(?:and|in|of|the|for|to|with)\s*$/.test(line) && line.split(/\s+/).length > 6) continue; } hits.push({ i: m.index, title: m[0].trim(), type: headingType(m[1]) }); }
    if (new Set(hits.map(h => h.type)).size < 2) return null;
    const parts = []; let prev = { i: 0, title: 'Application', type: 'eras' };
    for (const h of hits) { parts.push({ ...prev, text: text.slice(prev.i, h.i) }); prev = h; }
    parts.push({ ...prev, text: text.slice(prev.i) });
    // merge tiny parts (e.g., a bare "Letters of Recommendation" heading) into the next
    const out = [];
    for (let k = 0; k < parts.length; k++) {
      const p = parts[k];
      if (p.text.replace(/\s/g, '').length < 120 && k < parts.length - 1) { parts[k + 1] = { ...parts[k + 1], i: p.i, text: p.text + parts[k + 1].text }; continue; }
      if (p.text.trim()) out.push(p);
    }
    return out.length > 1 ? out : null;
  }

  const API = { CASMET, CATS, DOC_TYPES, detect, resolve, classify, guessApplicant, applicantPatterns, learnTerms, splitSections };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.RAO_DETECT = API;
})(typeof self !== 'undefined' ? self : this);
