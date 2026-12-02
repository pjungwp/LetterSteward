/* LetterSteward — AI drafting (optional). Builds the prompt from scrubbed material only. By default it goes through
   the app's relay (/api/ai) to Claude on Dr. Lin's account, with the LetterSteward password; the key stays on the
   server. People can instead call Claude or ChatGPT directly from this browser with their own key. */
(function (root) {
  'use strict';
  const SUM = (typeof module !== 'undefined' && module.exports) ? require('./summarize.js') : root.LS_SUM;

  const PROVIDERS = {
    // default: Dr. Lin's Claude account through the app's own relay (/api/ai); needs the LetterSteward password, no key
    relay: { label: "Lin's Claude (password)", model: 'claude-opus-5-5', relay: true, policy: 'https://privacy.claude.com/en/collections/10672567-claude-api-for-business' },
    anthropic: { label: 'Claude, my own API key', model: 'claude-opus-5-5', keyHint: 'sk-ant-…', policy: 'https://privacy.claude.com/en/collections/10672567-claude-api-for-business' },
    openai: { label: 'ChatGPT, my own API key', model: 'gpt-5', keyHint: 'sk-…', policy: 'https://platform.openai.com/docs/guides/your-data' },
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

  const HONESTY = [
    'HONESTY RULES:',
    '- Never invent anecdotes, rankings, comparisons, quotes, numbers, or research contributions.',
    "- Each point is labelled with its source. Only points labelled \"Your observation\" may be written as something the writer saw. Write \"Learner's account\" points as the learner's own report (for example, \"[name] describes…\", \"In their personal statement…\") and \"Third-party feedback\" as what others reported. Never turn a learner's claim into \"I observed\".",
    '- Where the letter needs a detail that is missing, insert a bracketed prompt such as [ADD A SPECIFIC EXAMPLE OF …].',
  ].join('\n');

  // coaching: 2-4 questions that draw out what only this writer knows
  function questionsSystem() {
    return [
      BASE('Your job now is to coach the writer with questions, not to write the letter.'),
      '',
      'Ask 2 to 4 short, specific questions, most important first. Each must be answerable on its own in a few sentences. Prioritize:',
      '1. a unique anecdote the writer personally witnessed;',
      '2. a strength the writer observed, and what it looked like in practice;',
      "3. the writer's relationship to the learner (role, setting, how long);",
      '4. the reason for the endorsement.',
      'Build on what the writer already said (for example: "You said [name] learns quickly. What was one task they handled better by the end of your time together?"). The writer may not remember; never pressure them to invent an example. Never ask for names, dates, places, health or other identifying details.',
      'OUTPUT FORMAT: one question per line, each starting with "Q: ". Nothing else.',
    ].join('\n');
  }
  function parseQuestions(text) {
    const qs = String(text || '').split('\n').map(l => l.trim()).filter(l => /^Q:\s*/i.test(l)).map(l => l.replace(/^Q:\s*/i, '').trim()).filter(Boolean);
    return (qs.length ? qs : String(text || '').split('\n').map(l => l.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim()).filter(l => l.endsWith('?'))).slice(0, 4);
  }

  const CHECK_FORMAT = 'OUTPUT FORMAT: the letter text only (no title, no markdown). Then a line with three hyphens (---), then "Check these claims:" with up to 5 short bullets naming statements the writer must verify, especially any that rest only on the learner\'s own account.';

  function system(toneKey, length) {
    const tone = SUM.TONES[toneKey] || SUM.TONES.balanced;
    return [
      BASE('You write a first draft the writer will edit and verify.'),
      '',
      HONESTY,
      '',
      'WRITING RULES:',
      `- Tone: ${tone.guide}`,
      `- About ${length || 400} words. First person, as the writer.`,
      "- Build the letter around the writer's own observations and the learner's most distinctive strengths, not a list of CV items. Prefer specific behavior to adjectives.",
      '',
      CHECK_FORMAT,
    ].join('\n');
  }
  const REVISIONS = {
    warmer: 'Make the letter warmer and more personal, without adding any new facts or superlatives that are not supported.',
    concise: 'Make the letter more concise: cut repetition and generic phrases, keep every specific example.',
    opening: 'Strengthen the opening: lead with the writer\'s clearest endorsement and the most distinctive specific point. Keep the rest unless it needs to change to fit.',
  };
  function reviseSystem(action) {
    return [BASE('You revise the writer\'s current draft.'), '', HONESTY, '', `TASK: ${REVISIONS[action] || REVISIONS.concise}`, 'Keep all placeholders and bracketed prompts.', '', CHECK_FORMAT].join('\n');
  }

  // material: { purpose, points: [{label, text, sourceLabel}], answers: [{q, a}], docs?: [{name, text}] }
  function userMessage(m) {
    const P = [`Letter purpose: ${m.purpose || '[not specified]'}`, '', 'APPROVED POINTS (scrubbed):'];
    for (const p of m.points || []) P.push(`- [${p.sourceLabel}] ${p.label}: ${p.text}`);
    if (!(m.points || []).length) P.push('- (none yet)');
    const ans = (m.answers || []).filter(x => x.a && x.a.trim());
    if (ans.length) { P.push('', "WRITER'S ANSWERS (these are the writer's own observations):"); for (const x of ans) P.push(`Q: ${x.q}`, `A: ${x.a}`); }
    for (const d of m.docs || []) P.push('', `FULL SCRUBBED DOCUMENT: ${d.name}`, d.text);
    return P.join('\n');
  }

  // one self-contained prompt to paste into any AI chat: questions first, then a draft after the writer answers
  function buildPortable(m, toneKey) {
    const tone = SUM.TONES[toneKey] || SUM.TONES.balanced;
    return [
      BASE('Work with me in two steps.'),
      '',
      HONESTY,
      '',
      'STEP 1: Before writing anything, ask me 2 to 4 short, specific questions, most important first, one per line. Prioritize: (1) a unique anecdote I personally witnessed; (2) a strength I observed and what it looked like in practice; (3) my relationship to the learner (role, setting, how long); (4) the reason for my endorsement. Build on what I already said. I may not remember; never pressure me to invent an example. Never ask for names, dates, places, health or other identifying details. Then wait for my answers.',
      '',
      'STEP 2: After I answer (or say I don\'t remember), write the letter:',
      `- Tone: ${tone.guide}`,
      `- About ${m.length || 400} words. First person, as me.`,
      "- Build it around my own observations and the learner's most distinctive strengths, not a list of CV items. Prefer specific behavior to adjectives.",
      '- ' + CHECK_FORMAT.replace(/^OUTPUT FORMAT: /, 'Format: '),
      '',
      '=== MATERIAL (de-identified) ===',
      userMessage(m),
    ].join('\n');
  }

  function build(m, toneKey) { return { system: system(toneKey, m.length), user: userMessage(m) }; }
  function buildQuestions(m) { return { system: questionsSystem(), user: userMessage(m) }; }
  function buildRevision(m, draft, action) { return { system: reviseSystem(action), user: userMessage(m) + '\n\nCURRENT DRAFT (scrubbed):\n' + draft }; }

  function split(text) {
    const t = String(text || '').trim(), i = t.search(/\n-{3,}\s*\n/);
    return i < 0 ? { letter: t, notes: '' } : { letter: t.slice(0, i).trim(), notes: t.slice(i).replace(/^\s*-{3,}\s*/, '').replace(/^(?:Notes for the writer|Check these claims):\s*/i, '').trim() };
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

  // Server-sent events from the Messages API (streamed through the relay): text, stop reason and model
  function parseSSE(raw) {
    let text = '', stop = null, model = '', err = '';
    for (const block of String(raw).split(/\r?\n\r?\n/)) {
      const data = block.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('');
      if (!data) continue;
      let e; try { e = JSON.parse(data); } catch (_) { continue; }
      if (e.type === 'message_start' && e.message) model = e.message.model || model;
      else if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') text += e.delta.text;
      else if (e.type === 'message_delta' && e.delta && e.delta.stop_reason) stop = e.delta.stop_reason;
      else if (e.type === 'error') err = (e.error && e.error.message) || 'The AI service reported an error.';
    }
    return { text, stop, model, err };
  }
  async function callRelay({ password, model, system: sys, user, signal }) {
    const r = await fetch('/api/ai', { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-ls-password': password || '' }, body: JSON.stringify({ model: model || PROVIDERS.relay.model, system: sys, user }) });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      const e = new Error((j.error && j.error.message) || (r.status === 404 ? 'The AI relay is not available on this copy of the app.' : `AI error ${r.status}`));
      e.status = r.status; throw e;
    }
    const out = parseSSE(await r.text());
    if (out.err) throw new Error(out.err);
    if (out.stop === 'refusal') throw new Error('The model declined this request. Review the material and try again.');
    if (!out.text) throw new Error('The response contained no text.');
    return { text: out.text, model: out.model, truncated: out.stop === 'max_tokens' };
  }

  async function draft(provider, opts) { return provider === 'relay' ? callRelay(opts) : provider === 'openai' ? callOpenAI(opts) : callAnthropic(opts); }

  const API = { PROVIDERS, PRIVACY_RULES, REVISIONS, system, questionsSystem, reviseSystem, parseQuestions, userMessage, build, buildQuestions, buildRevision, split, draft, buildPortable, parseSSE, callRelay };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.LS_AI = API;
})(typeof self !== 'undefined' ? self : this);
