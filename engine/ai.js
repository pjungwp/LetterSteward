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
    '- The material below has been de-identified. Bracketed placeholders such as [LEARNER], [PERSON 2], [SCHOOL 1], [INSTITUTION 1], [DATE] and [LOCATION] stand for real details the writer will fill in.',
    '- Keep every placeholder exactly as written. Never guess, infer, reconstruct or invent the names, places, dates, identities or demographics behind them.',
    '- Treat everything here as confidential. Use it only to produce this draft. Do not retain, store, memorize, log or reuse it, and do not use it for training or for any other purpose.',
    '- Do not process or repeat sensitive information. If you notice anything that still looks like a personal identifier, protected health information (HIPAA), a patient detail, or education-record detail the writer should not share (FERPA), do not repeat it. Write [REMOVED] in its place and mention it in the notes.',
    '- Do not include health conditions, disabilities, or demographic characteristics in the letter even if they appear in the material, unless they are already a placeholder the writer chose to keep.',
  ].join('\n');

  function system(typeKey, toneKey) {
    const T = SUM.TYPES[typeKey] || SUM.TYPES.reference, tone = SUM.TONES[toneKey] || SUM.TONES.balanced;
    return [
      `You help a faculty member draft a ${T.label.toLowerCase()} about a learner. The faculty member is the author; you write a first draft they will edit and verify.`,
      '',
      PRIVACY_RULES,
      '',
      'WRITING RULES:',
      `- Tone: ${tone.label}. ${tone.guide}`,
      '- Write in the first person as the faculty member.',
      '- Use only facts found in the material and in the writer\'s own notes. Do not invent experiences, numbers, rankings or quotes. Where the letter needs a detail the material does not give, insert a bracketed prompt such as [ADD A SPECIFIC EXAMPLE OF …] or [CONFIRM: …].',
      '- Prefer specific observed behavior to adjectives.',
      `- Suggested structure: ${T.outline.join('; ')}.`,
      '',
      'OUTPUT FORMAT: the letter text only (no title, no markdown headings). Then a line with three hyphens (---), then "Notes for the writer:" with up to 5 short bullets on gaps to fill and claims to verify.',
    ].join('\n');
  }

  // material: { summaryText, docs: [{name, text}], notes, purpose, relationship, length, includeDocs }
  function userMessage(m) {
    const parts = [];
    parts.push(`Purpose / recipient: ${m.purpose || '[not specified]'}`);
    parts.push(`How the writer knows [LEARNER]: ${m.relationship || '[not specified]'}`);
    parts.push(`Target length: about ${m.length || 450} words.`);
    if (m.notes) parts.push('', "WRITER'S OWN NOTES AND OBSERVATIONS (scrubbed):", m.notes);
    parts.push('', 'SUMMARY OF THE LEARNER\'S MATERIALS (scrubbed):', m.summaryText || '[none]');
    if (m.includeDocs) for (const d of m.docs || []) parts.push('', `DOCUMENT: ${d.name} (scrubbed)`, d.text);
    return parts.join('\n');
  }

  function build(m, typeKey, toneKey) { return { system: system(typeKey, toneKey), user: userMessage(m) }; }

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

  const API = { PROVIDERS, PRIVACY_RULES, system, userMessage, build, split, draft };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.LS_AI = API;
})(typeof self !== 'undefined' ? self : this);
