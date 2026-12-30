/* LetterSteward — what the standard header (app-header.js) hands to the app: downloads, install, and forgetting the password. */
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const app = () => window.LS_APP || { toast: m => alert(m), has: () => ({}) };

  // downloads reuse the buttons in each view, so the same privacy checks apply
  document.addEventListener('app-download', e => { e.preventDefault(); $('#dlgDownload').showModal(); });
  $('#dlList').addEventListener('click', e => {
    const b = e.target.closest('[data-dl]'); if (!b) return; $('#dlgDownload').close();
    const k = b.dataset.dl, has = app().has();
    if (k === 'install') return installNow();
    if (k === 'letter') return has.letter ? $('#btnDlLetter').click() : app().toast('Nothing written yet. Open Start writing from the brief.');
    if (!has.brief) return app().toast('Add documents or notes and prepare the writing brief first.');
    $(k === 'brief' ? '#btnDlBrief' : '#btnDlScrubbed').click();
  });
  $('#forgetPw').addEventListener('click', () => { if (window.LS_LOCK) window.LS_LOCK.forget(); $('app-header').dlg.close(); app().toast('Password forgotten on this device.'); });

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

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
