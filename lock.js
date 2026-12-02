/* LetterSteward — password lock. The app opens only for people Dr. Lin has given a password to.
   The password is checked by the server (/api/ai, a Netlify Edge Function); it is kept in this tab only
   (sessionStorage), so closing the tab locks the app again. The same password lets AI requests use Dr. Lin's key,
   which stays on the server. Runs in <head> so nothing shows before the check. */
(function () {
  'use strict';
  const K = 'ls.pw', root = document.documentElement;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !/[?&]lock\b/.test(location.search);
  const get = () => { try { return sessionStorage.getItem(K) || ''; } catch (_) { return ''; } };
  const set = v => { try { v ? sessionStorage.setItem(K, v) : sessionStorage.removeItem(K); } catch (_) { } };
  let pw = get();

  async function check(p) {
    try {
      const r = await fetch('/api/ai', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ls-password': p }, body: '{"check":true}' });
      if (r.ok) return { ok: true };
      const j = await r.json().catch(() => ({}));
      return { ok: false, msg: (j.error && j.error.message) || (r.status === 404 ? 'The password check is not available right now.' : `Server error ${r.status}.`) };
    } catch (_) { return { ok: false, msg: 'Can’t reach the server. Check your connection and try again.' }; }
  }

  let el = null;
  function show(msg) {
    root.classList.add('ls-locked');
    document.querySelectorAll('dialog[open]').forEach(d => { try { d.close(); } catch (_) { } });
    if (!el) {
      el = document.createElement('div'); el.id = 'lsLock'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'lsLockH');
      el.innerHTML = `<form class="lk-card" autocomplete="on">
        <img src="icons/icon-192.png" alt="" width="96" height="96">
        <h1 id="lsLockH">LetterSteward</h1>
        <p class="muted">Enter the password Dr. Lin gave you.</p>
        <input type="text" name="username" value="LetterSteward" autocomplete="username" hidden>
        <input type="password" id="lkPw" autocomplete="current-password" placeholder="Password" required>
        <p class="lk-msg" id="lkMsg" role="alert"></p>
        <button class="primary big" id="lkGo">Unlock</button>
        <p class="muted small">Your documents stay in this browser. The password is kept only until you close this tab.</p>
      </form>`;
      document.body.appendChild(el);
      el.querySelector('form').addEventListener('submit', async e => {
        e.preventDefault();
        const p = el.querySelector('#lkPw').value, btn = el.querySelector('#lkGo'), m = el.querySelector('#lkMsg');
        if (!p) return;
        btn.disabled = true; btn.textContent = 'Checking…'; m.textContent = '';
        const r = await check(p);
        btn.disabled = false; btn.textContent = 'Unlock';
        if (r.ok) { pw = p; set(p); hide(); } else { m.textContent = r.msg; el.querySelector('#lkPw').select(); }
      });
    }
    el.hidden = false; el.querySelector('#lkMsg').textContent = msg || '';
    setTimeout(() => el.querySelector('#lkPw').focus(), 0);
  }
  function hide() { root.classList.remove('ls-locked'); if (el) el.hidden = true; }

  window.LS_LOCK = {
    local,
    password: () => pw,
    // the server refused the password (changed or revoked): ask again
    reprompt: msg => { pw = ''; set(''); show(msg || 'Please enter the password again.'); },
    lock: () => { pw = ''; set(''); location.reload(); },
  };

  if (local) return;
  root.classList.add('ls-locked');
  const start = () => { if (pw) { hide(); return; } show(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
