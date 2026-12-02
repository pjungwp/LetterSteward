/* LetterSteward — password for "Lin's Claude". The app itself is open to everyone; the password is asked for only
   when someone uses AI on Dr. Lin's account. The server (/api/ai, a Netlify Edge Function) checks it on every
   request. It is kept in this tab only (sessionStorage), so closing the tab forgets it. */
(function () {
  'use strict';
  const K = 'ls.pw';
  const get = () => { try { return sessionStorage.getItem(K) || ''; } catch (_) { return ''; } };
  const set = v => { try { v ? sessionStorage.setItem(K, v) : sessionStorage.removeItem(K); } catch (_) { } };
  let pw = get(), waiting = null, el = null;

  async function check(p) {
    try {
      const r = await fetch('/api/ai', { method: 'POST', headers: { 'content-type': 'application/json', 'x-ls-password': p }, body: '{"check":true}' });
      if (r.ok) return { ok: true };
      const j = await r.json().catch(() => ({}));
      return { ok: false, msg: (j.error && j.error.message) || (r.status === 404 ? 'Lin’s Claude isn’t available on this copy of the app. Use your own key or copy a prompt instead.' : `Server error ${r.status}.`) };
    } catch (_) { return { ok: false, msg: 'Can’t reach the server. Check your connection and try again.' }; }
  }
  const done = ok => { if (el && el.open) el.close(); const w = waiting; waiting = null; if (w) w(ok); };

  function build() {
    el = document.createElement('dialog'); el.id = 'lsLock'; el.setAttribute('aria-labelledby', 'lsLockH');
    el.innerHTML = `<form class="lk-card" method="dialog" autocomplete="on">
      <img src="icons/icon-192.png" alt="" width="80" height="80">
      <h2 id="lsLockH">Use Lin’s Claude</h2>
      <p class="muted" id="lkSub">Enter the password Dr. Lin gave you.</p>
      <input type="text" name="username" value="Lin's Claude" autocomplete="username" hidden>
      <input type="password" id="lkPw" autocomplete="current-password" placeholder="Password">
      <p class="lk-msg" id="lkMsg" role="alert"></p>
      <button type="submit" class="primary big" id="lkGo">Continue</button>
      <button type="button" class="link" id="lkCancel">Cancel</button>
      <p class="muted small">No password? Use your own API key under More options, or “Copy a prompt for your own AI”.</p>
    </form>`;
    document.body.appendChild(el);
    el.querySelector('#lkCancel').addEventListener('click', () => done(false));
    el.addEventListener('cancel', e => { e.preventDefault(); done(false); });
    el.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      const p = el.querySelector('#lkPw').value, btn = el.querySelector('#lkGo'), m = el.querySelector('#lkMsg');
      if (!p) { m.textContent = 'Enter the password first.'; return; }
      btn.disabled = true; btn.textContent = 'Checking…'; m.textContent = '';
      const r = await check(p);
      btn.disabled = false; btn.textContent = 'Continue';
      if (r.ok) { pw = p; set(p); done(true); } else { m.textContent = r.msg; el.querySelector('#lkPw').select(); }
    });
  }
  // ask for the password; resolves true once the server accepts it, false if the person cancels
  function ask(msg) {
    if (!el) build();
    if (waiting) return new Promise(res => { const prev = waiting; waiting = ok => { prev(ok); res(ok); }; });
    el.querySelector('#lkMsg').textContent = msg || ''; el.querySelector('#lkPw').value = '';
    if (!el.open) el.showModal();
    setTimeout(() => el.querySelector('#lkPw').focus(), 0);
    return new Promise(res => { waiting = res; });
  }

  window.LS_LOCK = {
    password: () => pw,
    ask,
    // the server refused the password (changed or revoked): forget it and ask again
    reprompt: msg => { pw = ''; set(''); return ask(msg || 'Please enter the password again.'); },
    forget: () => { pw = ''; set(''); },
  };
})();
