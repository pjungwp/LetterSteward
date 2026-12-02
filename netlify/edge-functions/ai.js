/* LetterSteward — AI relay (Netlify Edge Function at /api/ai).
   Holds Dr. Lin's Anthropic key on the server so people with a LetterSteward password can use AI without a key of
   their own. The key never reaches the browser. Every request must carry a valid password.
   Set in Netlify (Project configuration → Environment variables):
     ANTHROPIC_API_KEY         the Claude API key
     LETTERSTEWARD_PASSWORDS   one or more passwords, separated by commas (remove one to revoke it)
   The relay stores nothing and logs no request content. It streams the answer back so long drafts don't time out. */

const API = 'https://api.anthropic.com/v1/messages';
const DEFAULT_MODEL = 'claude-opus-5-5';
const MODEL_OK = /^claude-(?:opus|sonnet|haiku|fable)-[0-9][0-9-]*$/;
const FALLBACK_OK = /^claude-(?:opus-5|fable-5|sonnet-5-5)/;
const MAX_SYSTEM = 20000, MAX_USER = 300000;

const enc = new TextEncoder();
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function same(a, b) { // compares hashes so the time taken doesn't reveal the password
  const h = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: { message: 'Method not allowed.' } }, 405);
  const env = k => (globalThis.Netlify ? Netlify.env.get(k) : undefined) || '';
  const passwords = env('LETTERSTEWARD_PASSWORDS').split(',').map(s => s.trim()).filter(Boolean), key = env('ANTHROPIC_API_KEY').trim();
  if (!passwords.length || !key) return json({ error: { type: 'not_configured', message: 'AI is not set up yet. Dr. Lin needs to add ANTHROPIC_API_KEY and LETTERSTEWARD_PASSWORDS in Netlify.' } }, 503);

  const pw = req.headers.get('x-ls-password') || '';
  let ok = false; for (const p of passwords) if (await same(pw, p)) ok = true;
  if (!ok) { await sleep(500); return json({ error: { type: 'bad_password', message: 'Wrong password.' } }, 401); }

  let b; try { b = await req.json(); } catch (_) { return json({ error: { message: 'Bad request.' } }, 400); }
  if (b && b.check) return json({ ok: true });
  if (!b || typeof b.system !== 'string' || typeof b.user !== 'string' || !b.user.trim() || b.system.length > MAX_SYSTEM || b.user.length > MAX_USER) return json({ error: { message: 'Bad request.' } }, 400);
  const model = typeof b.model === 'string' && MODEL_OK.test(b.model) ? b.model : DEFAULT_MODEL, fb = FALLBACK_OK.test(model);

  const body = { model, max_tokens: 16000, stream: true, system: b.system, messages: [{ role: 'user', content: b.user }] };
  if (fb) body.fallbacks = 'default';
  const r = await fetch(API, {
    method: 'POST', signal: req.signal,
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21', ...(fb ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}) },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    return json({ error: { message: (j.error && j.error.message) || `Anthropic API error ${r.status}` } }, r.status === 401 ? 502 : r.status);
  }
  return new Response(r.body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
};

export const config = { path: '/api/ai' };
