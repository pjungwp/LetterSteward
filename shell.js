/* LetterSteward — the header: downloads, share (QR code made on this device), install, and the avatar menu.
   Same pattern as Dr. Lin's other apps. */
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const app = () => window.LS_APP || { toast: m => alert(m), has: () => ({}) };

  // popovers
  const pops = $$('[data-pop]');
  const closeAll = except => pops.forEach(b => { if (b === except) return; $('#' + b.dataset.pop).hidden = true; b.setAttribute('aria-expanded', 'false'); });
  pops.forEach(b => b.addEventListener('click', e => { e.stopPropagation(); const p = $('#' + b.dataset.pop), open = p.hidden; closeAll(b); p.hidden = !open; b.setAttribute('aria-expanded', String(open)); }));
  document.addEventListener('click', e => { if (!e.target.closest('.hdr-pop')) closeAll(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAll(); });

  // the avatar falls back to initials if the photo is missing
  $$('.avatar').forEach(img => { const f = () => img.parentElement.classList.add('noimg'); img.addEventListener('error', f); if (img.complete && !img.naturalWidth) f(); });

  // downloads reuse the buttons in each view, so the same privacy checks apply
  $('#dlPop').addEventListener('click', e => {
    const b = e.target.closest('[data-dl]'); if (!b) return; closeAll();
    const k = b.dataset.dl, has = app().has();
    if (k === 'install') return installNow();
    if (k === 'letter') return has.letter ? $('#btnDlLetter').click() : app().toast('Nothing written yet. Open Start writing from the brief.');
    if (!has.brief) return app().toast('Add documents or notes and prepare the writing brief first.');
    $(k === 'brief' ? '#btnDlBrief' : '#btnDlScrubbed').click();
  });
  $('#mePop').addEventListener('click', e => {
    const b = e.target.closest('[data-me]'); if (!b) return; closeAll();
    ({ help: () => $('#dlgHelp').showModal(), install: () => installNow(), share: () => openShare(), new: () => $('#btnNew').click(), lock: () => window.LS_LOCK && window.LS_LOCK.lock() })[b.dataset.me]();
  });

  // share: a QR code drawn on this device, the link, and the system share sheet
  const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');
  function openShare() {
    const url = appUrl();
    try { const q = qrcode(0, 'M'); q.addData(url); q.make(); $('#qrBox').innerHTML = q.createSvgTag(8, 2); } catch (e) { $('#qrBox').textContent = 'QR code unavailable.'; }
    $('#qrUrl').textContent = url.replace(/^https?:\/\//, '');
    $('#sysShare').hidden = !navigator.share;
    $('#dlgShare').showModal();
  }
  $('#shareBtn').addEventListener('click', openShare);
  $('#copyUrl').addEventListener('click', async () => { try { await navigator.clipboard.writeText(appUrl()); app().toast('Link copied.'); } catch (e) { app().toast(appUrl()); } });
  $('#sysShare').addEventListener('click', () => navigator.share({ title: 'LetterSteward', text: 'LetterSteward: a private writing brief for reference letters', url: appUrl() }).catch(() => {}));
  $('#dlQr').addEventListener('click', () => {
    const svg = $('#qrBox svg'); if (!svg) return;
    const url = appUrl().replace(/^https?:\/\//, ''), img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'), n = 900, pad = 60; c.width = n; c.height = n + 90;
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, pad, pad, n - 2 * pad, n - 2 * pad);
      x.fillStyle = '#203653'; x.font = 'bold 34px system-ui, sans-serif'; x.textAlign = 'center'; x.fillText(url, n / 2, n + 30);
      c.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'LetterSteward_QR.png'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); });
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  });
  $('#toInstall').addEventListener('click', () => { $('#dlgShare').close(); openInstall(); });

  // install: one tap where the browser allows it, otherwise steps for this device
  let installEvt = null;
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
  window.addEventListener('appinstalled', () => { installEvt = null; app().toast('Installed.'); });
  async function installNow() {
    if (standalone()) return app().toast('Already installed. You are using the app.');
    if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice.catch(() => null); installEvt = null; if (r && r.outcome === 'accepted') return app().toast('Installed. Find it with your other apps.'); }
    openInstall();
  }
  const pick = k => { $$('#instTabs [data-pl]').forEach(b => b.classList.toggle('on', b.dataset.pl === k)); $$('#dlgInstall [data-pp]').forEach(o => o.hidden = o.dataset.pp !== k); };
  function openInstall() {
    const ua = navigator.userAgent, plat = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(ua) ? 'android' : 'pc';
    pick(plat); $('#instNow').hidden = !installEvt;
    $('#dlgInstall').showModal();
  }
  $('#instTabs').addEventListener('click', e => { const b = e.target.closest('[data-pl]'); if (b) pick(b.dataset.pl); });
  $('#doInstall').addEventListener('click', () => { $('#dlgInstall').close(); installNow(); });

  if (window.LS_LOCK && window.LS_LOCK.local) { const b = $('[data-me="lock"]'); if (b) b.hidden = true; }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
