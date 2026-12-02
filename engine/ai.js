/* LetterSteward — AI drafting (optional). Builds the prompt from scrubbed material only and calls Claude or
   ChatGPT directly from this browser with the user's own key. Nothing passes through any LetterSteward server. */
(function (root) {
  'use strict';
  const SUM = (typeof module !== 'undefined' && module.exports) ? require('./summarize.js') : root.LS_SUM;

  const PROVIDERS = {
    anthropic: { label: 'Claude (Anthropic)', model: 'claude-opus-5-5', keyHint: 'sk-ant-…', policy: 'https://privacy.claude.com/en/collections/10672567-claude-api-for-business' },
    openai: { label: 'ChatGPT (OpenAI)', model: 'gpt-5', keyHint: 'sk-…', policy: 'https://platform.openai.com/docs/guides/your-data' },
  };

  const PRIVACY_RULES = [
    'PRIVACY RULES (follow strictly):',
    '- The material below has been de-identified. [name] always stands for the learner. Other bracketed placeholders such as [PERSON 2], [SCHOOL 1], [INSTITUTION 1], [DATE] and [LOCATION] stand for real details the writer will fill in.',
    '- Refer to the learner as [name] (and they/them unless the writer says otherwise). Keep every placeholder exactly as written. Never guess, infer, reconstruct or invent the names, places, dates, identities or demographics behind them.',
    '- Treat everything here as confidential. Use it only to produce this draft. Do not retain, store, memorize, log or reuse it, and do not use it for training or for any other purpose.',
    '- Do not process or repeat sensitive information. If you notice anything that still looks like a personal identifier, protected health information (HIPAA), a patient detail, or education-record detail the writer should not share (FERPA), do not repeat it. Write [REMOVED] in its place and mention it in the notes.',
    '- Do not include health conditions, disabilities, or demographic characteristics in the letter even if they appear in the material, unless they are already a placeholder the writer chose to keep.',
  ].join('\n');

  const BASE = (task) => [
    `You help a faculty member write a reference letter about a learner. ${task}`,
    '',
    PRIVACY_RULES,
  ].join('\n');

  // step 1: questions that draw out what only this writer knows
  function questionsSystem() {
    return [
      BASE('Your job now is to ask the writer questions, not to write the letter.'),
      '',
      'Ask 5 to 7 short, specific questions that will make the letter stronger. Prioritize:',
      '1. a unique anecdote the writer personally witnessed (a specific moment, what happened, what the learner did, the result);',
      '2. distinctive strengths that set this learner apart from peers, with evidence;',
      '3. concrete comparisons the writer can stand behind;',
      '4. gaps or vague claims in the material that a specific example would fix.',
      'Tie each question to something in the material where possible. Never ask for names, dates, places, health or other identifying details.',
      'OUTPUT FORMAT: one question per line, each starting with "Q: ". Nothing else.',
    ].join('\n');
  }
  function parseQuestions(text) {
    const qs = String(text || '').split('\n').map(l => l.trim()).filter(l => /^Q:\s*/i.test(l)).map(l => l.replace(/^Q:\s*/i, '').trim()).filter(Boolean);
    return qs.length ? qs : String(text || '').split('\n').map(l => l.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim()).filter(l => l.endsWith('?'));
  }

  // step 2: drafts
  function system(toneKey) {
    const tone = SUM.TONES[toneKey] || SUM.TONES.balanced;
    return [
      BASE('You write a first draft the writer will edit and verify.'),
      '',
      'WRITING RULES:',
      `- Tone: ${tone.guide}`,
      "- First person, as the writer. Build the letter around the writer's own anecdotes and the learner's most distinctive strengths, not a list of CV items.",
      "- Use only facts in the material and the writer's answers. Do not invent experiences, numbers, rankings or quotes. Where a detail is missing, insert a bracketed prompt such as [ADD A SPECIFIC EXAMPLE OF …].",
      '- Prefer specific observed behavior to adjectives.',
      '',
      'OUTPUT FORMAT: the letter text only (no title, no markdown). Then a line with three hyphens (---), then "Notes for the writer:" with up to 4 short bullets on what to fill in or verify.',
    ].join('\n');
  }

  // material: { summaryText, docs: [{name, text}], purpose, length, qa: [{q, a}] }
  function userMessage(m, forQuestions) {
    const parts = [];
    parts.push(`Letter is for: ${m.purpose || '[not specified]'}`);
    if (!forQuestions) parts.push(`Target length: about ${m.length || 450} words.`);
    const qa = (m.qa || []).filter(x => x.a && x.a.trim());
    if (qa.length && !forQuestions) { parts.push('', "WRITER'S ANSWERS (scrubbed; the most important input):"); for (const x of qa) parts.push(`Q: ${x.q}`, `A: ${x.a}`); }
    parts.push('', "SUMMARY OF THE LEARNER'S MATERIALS (scrubbed):", m.summaryText || '[none]');
    for (const d of m.docs || []) parts.push('', `DOCUMENT: ${d.name} (scrubbed)`, d.text);
    return parts.join('\n');
  }

  function build(m, toneKey) { return { system: system(toneKey), user: userMessage(m, false) }; }
  function buildQuestions(m) { return { system: questionsSystem(), user: userMessage(m, true) }; }

  function split(text) {
    const t = String(text || '').trim(), i = t.search(/\n-{3,}\s*\n/);
    return i < 0 ? { letter: t, notes: '' } : { letter: t.slice(0, i).trim(), notes: t.slice(i).replace(/^\s*-{3,}\s*/, '').replace(/^Notes for the writer:\s*/i, '').trim() };
  }

  // server-side fallback on a safety decline (supported on the newest Claude models)
  const FALLBACK_OK = /^claude-(?:opus-5|fable-5|sonnet-5-5)/;
  async function callAnthropic({ key, model, system: sys, user, signal }) {
    model = model || PROVIDERS.anthropic.model;
    const fb = FALLBACK_OK.test(model);
    const body = { model, max_tokens: 16000, system: sys, messages: [{ role: 'user', content: user }] };
    if (fb) body.fallbacks = 'default';
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-dangerous-direct-browser-access': 'true',
        ...(fb ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
      },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || `Anthropic API error ${r.status}`);
    if (j.stop_reason === 'refusal') throw new Error('The model declined this request. Review the material and try again, or try the other provider.');
    const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    if (!text) throw new Error('The response contained no text.');
    return { text, model: j.model, truncated: j.stop_reason === 'max_tokens' };
  }

  async function callOpenAI({ key, model, system: sys, user, signal }) {
    const r = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      // store:false asks OpenAI not to keep the response for later retrieval
      body: JSON.stringify({ model: model || PROVIDERS.openai.model, instructions: sys, input: user, store: false }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || `OpenAI API error ${r.status}`);
    let text = typeof j.output_text === 'string' ? j.output_text : '';
    if (!text) for (const o of j.output || []) if (o.type === 'message') for (const c of o.content || []) if (c.type === 'output_text') text += c.text;
    if (!text) throw new Error('The response contained no text.');
    return { text, model: j.model, truncated: j.status === 'incomplete' };
  }

  async function draft(provider, opts) { return provider === 'openai' ? callOpenAI(opts) : callAnthropic(opts); }

  const API = { PROVIDERS, PRIVACY_RULES, system, questionsSystem, parseQuestions, userMessage, build, buildQuestions, split, draft };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.LS_AI = API;
})(typeof self !== 'undefined' ? self : this);
