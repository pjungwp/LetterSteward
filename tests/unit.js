// Unit tests that run with plain Node (no browser, no dependencies): node tests/unit.js
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const S = require(path.join(root, 'engine/scrub.js'));
const SUM = require(path.join(root, 'engine/summarize.js'));
const AI = require(path.join(root, 'engine/ai.js'));
let pass = 0, fail = 0;
const t = (name, ok, info) => { ok ? pass++ : fail++; console.log(`${ok ? '✓' : '✗'} ${name}${!ok && info !== undefined ? '\n    ' + JSON.stringify(info).slice(0, 400) : ''}`); };

const read = f => fs.readFileSync(path.join(root, 'samples', f), 'utf8');
const learner = { first: 'Jordan', middle: 'Ellery', last: 'Whitfield', aliases: [] };
const docs = [{ id: 1, kind: 'ps', text: read('sample-personal-statement.txt'), overrides: {} }, { id: 2, kind: 'cv', text: read('sample-cv.txt'), overrides: {} }];
S.detectAll(docs, { learner });

// ---- standard level ----
const std = S.scrubAll(docs, { level: 'standard' });
const all = std.docs.map(d => d.text).join('\n\n');
const has = s => all.includes(s);
t('learner full and short name removed', !/Jordan|Whitfield/.test(all), all.match(/.{0,30}(?:Jordan|Whitfield).{0,30}/g));
t('email removed', !has('@example.com'));
t('phone removed', !/555[-) ]/.test(all));
t('street address removed', !has('Larkspur'));
t('date of birth removed', !has('March 3, 1999'));
t('AAMC ID removed', !has('14872305'));
t('mentor name removed and numbered', !has('Brennan') && /\[PERSON \d\]/.test(all));
t('same person gets the same number in both documents', (() => { const ps = std.docs[0].text, cv = std.docs[1].text; const m = ps.match(/founded a student-run free clinic with (\[PERSON \d\])/); return m && cv.includes(m[1]); })(), std.docs[0].text.match(/free clinic with .{0,20}/));
t('school removed at standard', !has('Ridgeline University'));
t('hospital removed at standard', !has('Saint Brigid'));
t('patient initials removed', !has('Mrs. K.'));
t('patient room number removed', !has('Room 512'));
t("father's diagnosis removed", !/colon cancer/.test(all), all.match(/my father.{0,60}/));
t("learner's own diagnosis removed", !/dyslexia/.test(all), all.match(/I .{0,30}in college/));
t('measurable accomplishments survive', has('14 volunteers') && has('300 uninsured patients') && has('18%'));
t('clinical content survives', has('preterm labor'));
t('independent leak check passes on standard output', S.validate(all, learner).filter(i => i.severity === 'block').length === 0, S.validate(all, learner));

// ---- essential level keeps institutions ----
const ess = S.scrubAll(docs, { level: 'essential' }).docs.map(d => d.text).join('\n');
t('essential keeps school names', ess.includes('Ridgeline University'));
t('essential still removes patient details and names', !ess.includes('Mrs. K.') && !/Whitfield/.test(ess));

// ---- maximum level ----
const max = S.scrubAll(docs, { level: 'maximum' }).docs.map(d => d.text).join('\n');
t('maximum neutralizes gendered words', !/\bWomen's Rowing\b/.test(max) || !/\bher\b/.test(max));

// ---- overrides ----
{
  const d = docs[0], sp = d.spans.find(x => x.cat === 'institution');
  d.overrides[S.spKey(sp)] = false;
  const r = S.scrubAll(docs, { level: 'standard' });
  t('a per-span "keep" override is honored', r.docs[0].text.includes(sp.text));
  delete d.overrides[S.spKey(sp)];
}

// ---- restore ----
{
  const key = std.key; key.set('[name]', { orig: 'Jordan Whitfield' });
  const p = [...key.keys()].find(k => k.startsWith('[PERSON'));
  const back = S.restore(`I recommend [name]. ${p} agrees. [DATE] stays.`, key);
  t('restore fills names locally and leaves generic placeholders', back.startsWith('I recommend Jordan Whitfield.') && !back.includes('[PERSON') && back.includes('[DATE]'), back);
}

// ---- health detector does not flag clinical teaching ----
t('clinical discussion is not a personal disclosure', S.healthSpans('Patients with diabetes taught me patience.').length === 0);
t('family disclosure is flagged', S.healthSpans('My mother was diagnosed with breast cancer.').length === 1);

// ---- validator catches leaks independently ----
{
  const v = S.validate('Contact Jordan at jordan@x.org or 555-201-3344. MRN: 4492011.', learner);
  const kinds = v.map(i => i.kind);
  t('validator flags name, email, phone, record number', ['Learner\'s name', 'Email address', 'Phone / fax number', 'Record / account number'].every(k => kinds.includes(k)), kinds);
}

// ---- summary ----
const sum = SUM.summarize(std.docs.map((d, i) => ({ name: 'd' + i, kind: docs[i].kind, text: d.text })));
t('summary finds CV sections', ['education', 'leadership', 'research', 'publications', 'teaching', 'service', 'awards'].every(k => sum.sections.some(s => s.key === k)), sum.sections.map(s => s.key));
t('summary finds themes', sum.themes.length >= 4 && sum.themes.some(x => x.key === 'leadership'), sum.themes.map(x => x.key));
t('summary finds measurable accomplishments', sum.quantified.some(q => /300 uninsured/.test(q.s)));
t('summary finds leadership roles', sum.leaderRoles.some(r => /Founder/.test(r)));
const pts = SUM.points(sum);
t('writing points are produced (max 6)', pts.length >= 3 && pts.length <= 6, pts);
const pk = SUM.packet(sum);
t('summary packet contains no learner identifiers', !/Jordan|Whitfield|@example|Brennan/.test(pk));
t('general letter prompts exist', SUM.TIPS.length >= 5 && pk.includes(SUM.TIPS[0]));

// ---- strict default ----
const strict = S.scrubAll(docs, {}).docs.map(d => d.text).join('\n');
t('strict default removes schools, places and countries', !/Ridgeline|Ohio|Millbrook|Brookhaven/.test(strict), strict.match(/.{0,20}(?:Ridgeline|Ohio|Millbrook|Brookhaven).{0,20}/g));
t('strict default uses [name] for the learner', strict.includes('[name]') && !strict.includes('[LEARNER]'));
t('strict default neutralizes gendered pronouns', !/\b(?:she|her|he|his)\b/i.test(strict), strict.match(/.{0,20}\b(?:she|her|he|his)\b.{0,20}/gi));

// ---- AI prompts ----
const m = { summaryText: pk, docs: [{ name: 'Personal statement 1', text: std.docs[0].text }], purpose: 'OB/GYN residency', length: 400, qa: [{ q: 'What moment stood out?', a: 'She ran the hemorrhage drill.' }] };
const msg = AI.build(m, 'neutral');
t('draft prompt carries privacy and no-retention rules', /do not retain/i.test(msg.system) && /Keep every placeholder exactly/.test(msg.system) && /HIPAA/.test(msg.system) && /FERPA/.test(msg.system));
t('draft prompt refers to the learner as [name]', /Refer to the learner as \[name\]/.test(msg.system));
t('draft prompt carries the chosen tone', /Cautiously neutral/.test(msg.system));
t("draft prompt includes the writer's answers", msg.user.includes('A: She ran the hemorrhage drill.'));
t('user message holds scrubbed text only', !/Jordan|Whitfield|Brennan|Larkspur/.test(msg.user));
const q = AI.buildQuestions(m);
t('question prompt prioritizes unique anecdotes and strengths', /unique anecdote/.test(q.system) && /distinctive strengths/.test(q.system) && !q.user.includes('A: '));
t('questions are parsed', AI.parseQuestions('Q: One?\nQ: Two?\nnoise').length === 2);
t('split separates letter and notes', (r => r.letter === 'Dear committee.' && r.notes === '- verify dates')(AI.split('Dear committee.\n---\nNotes for the writer:\n- verify dates')));

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
