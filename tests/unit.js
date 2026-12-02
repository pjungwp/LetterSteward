// Unit tests that run with plain Node (no browser, no dependencies): node tests/unit.js
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const S = require(path.join(root, 'public/engine/scrub.js'));
const SUM = require(path.join(root, 'public/engine/summarize.js'));
const AI = require(path.join(root, 'public/engine/ai.js'));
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
const br = SUM.brief(std.docs.map((d, i) => ({ name: 'd' + i, kind: docs[i].kind, text: d.text })), 'I supervised [name] for four weeks. [name] calmly ran our hemorrhage drill and taught two interns.');
t('brief puts the writer observation first', br.points[0].source === 'writer' && br.points[0].sourceLabel === 'Your observation');
t('brief labels learner materials as the learner\'s account', br.points.filter(p => p.source === 'learner').length >= 3);
t('brief never surfaces removed health or patient passages', !br.points.some(p => /\[(?:HEALTH|PATIENT) DETAIL\]/.test(p.text)));
{ const ev = SUM.brief([{ name: 'e', kind: 'eval', text: 'The student was an outstanding team member who communicated clearly with nurses and patients every day.' }], '');
  t('evaluations are labelled third-party feedback', ev.points.length && ev.points[0].source === 'third'); }
const qs = SUM.questions(br, ''); t('rule-based questions (2-3) work without AI', qs.length >= 2 && qs.length <= 3, qs);
const qs2 = SUM.questions(br, 'I supervised [name] for 4 weeks on the inpatient service.'); t('questions skip what the writer already covered', !qs2.some(q => /How do you know/.test(q)), qs2);
const pk = SUM.briefText(br, {});
t('brief text contains no learner identifiers', !/Jordan|Whitfield|@example|Brennan/.test(pk));

// ---- strict default ----
const strict = S.scrubAll(docs, {}).docs.map(d => d.text).join('\n');
t('strict default removes schools, places and countries', !/Ridgeline|Ohio|Millbrook|Brookhaven/.test(strict), strict.match(/.{0,20}(?:Ridgeline|Ohio|Millbrook|Brookhaven).{0,20}/g));
t('strict default uses [name] for the learner', strict.includes('[name]') && !strict.includes('[LEARNER]'));
t('strict default neutralizes gendered pronouns', !/\b(?:she|her|he|his)\b/i.test(strict), strict.match(/.{0,20}\b(?:she|her|he|his)\b.{0,20}/gi));

// ---- learner name guess and Saint-named institutions ----
{ const g = S.guessLearner(docs.map(d => ({ name: 'x.txt', text: d.text })));
  t('learner name is found from bare name lines at the top', g && g.first === 'Jordan' && g.last === 'Whitfield', g); }
t('no learner guessed from a heading-only document', S.guessLearner([{ name: 'a', text: 'Personal Statement\n\nI grew up near the sea.' }]) === null);
{ const d = [{ id: 1, text: 'I watched [name] calm a family at Saint Brigid.', overrides: {} }]; S.detectAll(d, {});
  t('"Saint X" names are removed even without document context', !/Brigid/.test(S.scrubAll(d, {}).docs[0].text)); }
{ const d = [{ id: 1, text: 'The patients were kind and the team worked hard every single day on the ward.', overrides: {} }]; S.detectAll(d, {});
  t('ordinary text is not over-flagged', S.scrubAll(d, {}).docs[0].text === d[0].text, S.scrubAll(d, {}).docs[0].text); }

// ---- document type: content decides, the file name is only a hint ----
t('a personal statement named like a letter is still the learner\'s own account', S.docKind('GC_Letter_request_packet.pdf', read('sample-personal-statement.txt')) === 'ps');
t('first-person statement without a heading is the learner\'s account', S.docKind('reference-materials.docx', 'Many patients came in with little understanding of their conditions, something I observed across patients. I am especially interested in AI research and I want to stay involved in research throughout my career. My time in clinic taught me to listen.') === 'ps');
t('an evaluation is third-party feedback', S.docKind('notes.txt', read('sample-evaluation-patient-details.txt')) === 'eval');
t('a prior letter is third-party feedback', S.docKind('doc1.pdf', 'Dear Selection Committee,\nIt is my pleasure to recommend Jordan. I supervised her for a month. She was the strongest student on the team and her patients trusted her.') === 'eval');
t('a CV is the learner\'s account', S.docKind('letter.pdf', read('sample-cv.txt')) === 'cv');

// ---- AI prompts ----
const m = { purpose: 'OB/GYN residency', length: 400, points: br.points.slice(0, 4).map(p => ({ label: p.label, text: p.text, sourceLabel: p.sourceLabel })), docs: [] };
const msg = AI.build(m, 'neutral');
t('draft prompt carries privacy and no-retention rules', /do not retain/i.test(msg.system) && /Keep every placeholder exactly/.test(msg.system) && /HIPAA/.test(msg.system) && /FERPA/.test(msg.system));
t('draft prompt forbids invented anecdotes, rankings, quotes, research', /Never invent anecdotes, rankings, comparisons, quotes, numbers, or research contributions/.test(msg.system));
t("draft prompt keeps learner claims attributed", /Never turn a learner's claim into "I observed"/.test(msg.system));
t('draft prompt asks for claims to check', /Check these claims/.test(msg.system));
t('payload labels each point with its source', /\[Your observation\]/.test(msg.user) && /\[Learner’s account\]/.test(msg.user));
t('payload holds no full documents by default', !/FULL SCRUBBED DOCUMENT/.test(msg.user));
t('payload holds scrubbed text only', !/Jordan|Whitfield|Brennan|Larkspur/.test(msg.user));
const q = AI.buildQuestions(m);
t('coaching asks 2-4 questions about anecdotes, strengths, relationship, reason', /2 to 4/.test(q.system) && /unique anecdote/.test(q.system) && /relationship/.test(q.system) && /reason for the endorsement/.test(q.system) && /never pressure/.test(q.system));
t('questions are parsed and capped at 4', AI.parseQuestions('Q: 1?\nQ: 2?\nQ: 3?\nQ: 4?\nQ: 5?').length === 4);
const rv = AI.buildRevision(m, 'Dear committee, [name] is great.', 'warmer');
t('revision sends the current draft with the action', /warmer/.test(rv.system) && rv.user.includes('CURRENT DRAFT'));
t('split separates letter and claims', (r => r.letter === 'Dear committee.' && r.notes === '- verify dates')(AI.split('Dear committee.\n---\nCheck these claims:\n- verify dates')));

{ const sse = 'event: message_start\ndata: {"type":"message_start","message":{"model":"claude-opus-5-5"}}\n\nevent: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Dear "}}\n\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"committee"}}\n\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n';
  const o = AI.parseSSE(sse); t('relay stream is parsed into text, model and stop reason', o.text === 'Dear committee' && o.model === 'claude-opus-5-5' && o.stop === 'end_turn', o); }
t('relay is the default provider and needs no key', AI.PROVIDERS.relay && AI.PROVIDERS.relay.relay === true && Object.keys(AI.PROVIDERS)[0] === 'relay');

{ const pp = AI.buildPortable(m, 'balanced');
  t('portable prompt asks questions first, then drafts, with honesty and privacy rules', /STEP 1/.test(pp) && /unique anecdote/.test(pp) && /STEP 2/.test(pp) && /Never invent anecdotes/.test(pp) && /Keep every placeholder exactly/.test(pp) && /Check these claims/.test(pp));
  t('portable prompt holds scrubbed material only', !/Jordan|Whitfield|Brennan|Larkspur/.test(pp) && /APPROVED POINTS/.test(pp)); }

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
