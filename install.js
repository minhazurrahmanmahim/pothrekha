/* install as an app (PWA) */
(() => {
'use strict';
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
const btn = document.getElementById('installBtn'), help = document.getElementById('installHelp');
const KEY = 'pothrekha-installed';
const flag = v => { try { if (v === undefined) return localStorage.getItem(KEY) === '1'; v ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch {} return false; };
const inApp = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches || navigator.standalone === true;
let prompt = null;
const refresh = () => { btn.hidden = inApp() || flag(); };
const installed = () => { flag(true); prompt = null; refresh(); };

addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; flag(false); refresh(); }); /* fires only when not installed */
addEventListener('appinstalled', installed);
matchMedia('(display-mode: standalone)').addEventListener?.('change', refresh);

/* no automatic prompt (iPhone, Safari, Firefox, in-app browsers): show the steps for this device */
function steps() {
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (/FBAN|FBAV|Instagram|Messenger/.test(ua)) return ['উপরের ⋮ বা ••• মেনু চাপুন', '“Open in browser” বেছে নিন (Chrome বা Safari)', 'তারপর আবার “অ্যাপ ইনস্টল করুন” চাপুন'];
  if (ios) return ['Safari-তে এই পেজ খুলুন', 'শেয়ার বাটন (⬆️ চিহ্নের বাক্স) চাপুন', '“Add to Home Screen” বেছে নিন', '“Add” চাপুন'];
  if (/Android/.test(ua)) return ['ব্রাউজারের ⋮ মেনু চাপুন', '“Install app” বা “Add to Home screen” বেছে নিন', '“Install” চাপুন'];
  if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Edg/.test(ua)) return ['উপরের মেনুতে File চাপুন', '“Add to Dock” বেছে নিন', '“Add” চাপুন'];
  return ['Chrome বা Edge-এ এই পেজ খুলুন', 'অ্যাড্রেস বারের ডান পাশে ইনস্টল আইকন চাপুন (অথবা ⋮ মেনু থেকে “Install”)', '“Install” চাপুন'];
}
btn.onclick = async () => {
  if (prompt) {
    const event = prompt; prompt = null;
    try { event.prompt(); if ((await event.userChoice).outcome === 'accepted') installed(); } catch {}
    return;
  }
  document.getElementById('installSteps').innerHTML = steps().map(s => `<li>${s}</li>`).join('');
  help.showModal ? help.showModal() : help.setAttribute('open', '');
};
const close = () => help.close ? help.close() : help.removeAttribute('open');
document.getElementById('installOk').onclick = close;
document.getElementById('installDone').onclick = () => { close(); installed(); };
refresh();
})();
