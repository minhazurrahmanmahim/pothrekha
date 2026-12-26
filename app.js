(() => {
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const toast = m => { const e = $('#toast'); e.textContent = m; e.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => e.classList.remove('show'), 2600); };
const KEY = 'tripvideo-v1';
const BN_DIST = Object.fromEntries(PLACE_DATA.district.map(d => [d[0], d[1]]));
const BN_TYPE = { district: 'জেলা', spot: 'দর্শনীয় স্থান', upazila: 'উপজেলা/থানা' };
const ALL = Object.entries(PLACE_DATA).flatMap(([type, list]) => list.map(([name, bn, lat, lon, district, wiki]) => ({ type, name, bn, lat, lon, district, wiki: wiki || '' })));
const place = p => ({ name: p.name, bn: p.bn, lat: p.lat, lon: p.lon, district: p.district, wiki: p.wiki || '' });
const keyOf = p => `${p.lat},${p.lon}`;

/* which district is a point in (for custom pins) */
function districtOf(lat, lon) {
  for (const [name, rings] of Object.entries(GEO.districts)) for (const r of rings) {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > lat) !== (r[j][1] > lat) && lon < (r[j][0] - r[i][0]) * (lat - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) inside = !inside;
    if (inside) return name;
  }
  return '';
}

/* ---------- state ---------- */
const defaults = { trips: [], introOn: true, introSec: 3.5, line1: 'I thought 2026 was boring for me', line2: 'until I mapped', line3: 'every kilometer', ratio: '9:16', quality: '1080', style: 'satellite', legSec: 1.2, lang: 'en', year: '2026', districtLines: false, author: '', nameStyle: 'gold', nameAlways: true, showPhotos: true, photoSec: 1.5 };
const okStop = s => s && typeof s.name === 'string' && Number.isFinite(s.lat) && Number.isFinite(s.lon) && s.lat > 5 && s.lat < 45 && s.lon > 60 && s.lon < 120;
function clean(data) { /* validates anything coming from storage, a file or a link */
  const out = { ...defaults };
  if (!data || typeof data !== 'object') return { ...out, trips: [] };
  for (const k of Object.keys(defaults)) if (k !== 'trips' && typeof data[k] === typeof defaults[k]) out[k] = data[k];
  out.legSec = out.legSec >= 0.4 && out.legSec <= 4 ? out.legSec : 1.2;
  if (![1, 1.5, 2.5].includes(out.photoSec)) out.photoSec = 1.5;
  if (!['9:16', '16:9'].includes(out.ratio)) out.ratio = '9:16';
  if (!['720', '1080', '1440'].includes(out.quality)) out.quality = '1080';
  out.introSec = 3.5;
  out.author = out.author.slice(0, 30);
  if (!['gold', 'badge', 'neon'].includes(out.nameStyle)) out.nameStyle = 'gold';
  out.trips = (Array.isArray(data.trips) ? data.trips : []).slice(0, 200).map(t => ({ mode: ['one', 'return', 'loop'].includes(t?.mode) ? t.mode : 'one', stops: (Array.isArray(t?.stops) ? t.stops : []).filter(okStop).slice(0, 50).map(s => ({ name: s.name.slice(0, 60), bn: String(s.bn || s.name).slice(0, 60), lat: s.lat, lon: s.lon, district: String(s.district || ''), wiki: String(s.wiki || '').slice(0, 90) })) })).filter(t => t.stops.length > 1);
  return out;
}
let state, draft = [], editing = -1;
try { state = clean(JSON.parse(localStorage.getItem(KEY))); } catch { state = clean(null); }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };
let photo = null, music = null;
const ownPhotos = new Map(), webPhotos = new Map(), pending = new Map();
const allPhotos = () => new Map([...webPhotos].filter(([, v]) => v).concat([...ownPhotos]));
const project = () => ({ ...state, photo, photos: allPhotos() });

/* ---------- place photos: free-licensed images from Wikipedia / Wikimedia Commons ---------- */
const wikiApi = async q => { const r = await fetch('https://en.wikipedia.org/w/api.php?format=json&formatversion=2&origin=*&action=query&' + new URLSearchParams(q), { signal: AbortSignal.timeout?.(9000) }); if (!r.ok) throw new Error(r.status); return r.json(); };
const plain = html => (new DOMParser().parseFromString(String(html || ''), 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim();
const loadImage = src => new Promise((ok, no) => { const img = new Image(); img.crossOrigin = 'anonymous'; img.onload = () => ok(img); img.onerror = no; img.src = src; });
async function fetchPhoto(p) {
  const base = { prop: 'pageimages|coordinates', piprop: 'thumbnail|name', pithumbsize: 500, redirects: 1 };
  /* a page is only accepted if its picture is a photo and, when it has a location, that location is near the place */
  const good = (page, needCoords, radius) => {
    if (!page?.thumbnail || /\.(svg|gif)$|map|locator|flag|logo|seal/i.test(page.pageimage || '')) return false;
    const c = page.coordinates?.[0]; return c ? Video.km(p, { lat: c.lat, lon: c.lon }) < radius : !needCoords;
  };
  let page = (await wikiApi({ ...base, titles: p.wiki })).query?.pages?.[0];
  if (!good(page, false, 60)) page = (await wikiApi({ ...base, generator: 'search', gsrsearch: `${p.name} Bangladesh`, gsrlimit: 5 })).query?.pages?.sort((x, y) => x.index - y.index).find(x => good(x, true, 8));
  if (!page) return null;
  let credit = 'Wikimedia Commons';
  try {
    const info = (await wikiApi({ prop: 'imageinfo', iiprop: 'extmetadata', titles: 'File:' + page.pageimage })).query.pages[0].imageinfo[0].extmetadata;
    if (info.NonFree?.value) return null;
    credit = [plain(info.Artist?.value).slice(0, 40), plain(info.LicenseShortName?.value), 'Wikimedia'].filter(Boolean).join(' · ');
  } catch {}
  return { img: await loadImage(page.thumbnail.source), credit };
}
function loadPhotos() {
  if (!state.showPhotos) return Promise.resolve();
  const wanted = [...state.trips.flatMap(t => t.stops), ...draft].filter(s => s.wiki && !ownPhotos.has(keyOf(s)));
  return Promise.all(wanted.map(s => {
    const k = keyOf(s);
    if (webPhotos.has(k)) return null;
    if (!pending.has(k)) pending.set(k, fetchPhoto(s).then(v => { webPhotos.set(k, v); if (v) { setup(); renderTrips(); renderDraft(); if (!playing) frame(); } }).catch(() => {}).finally(() => pending.delete(k)));
    return pending.get(k);
  }));
}

/* ---------- picker map ---------- */
const picker = $('#picker'), pc = picker.getContext('2d');
let view = null, dpr = 1;
const home = () => ({ x: Video.mx(90.35), y: Video.my(23.7), s: Math.min(picker.width * 0.92 / (Video.mx(92.7) - Video.mx(88)), picker.height * 0.92 / (Video.my(20.7) - Video.my(26.65))) });
const screen = p => [picker.width / 2 + (Video.mx(p.lon) - view.x) * view.s, picker.height / 2 + (Video.my(p.lat) - view.y) * view.s];
function visiblePlaces() {
  const zoom = view.s / home().s;
  return ALL.filter(p => p.type === 'district' || (zoom > 2.2 && p.type === 'spot') || (zoom > 5 && p.type === 'upazila'));
}
let queued = false;
function paintPicker() {
  if (queued) return; queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if (!view || !picker.width) return;
    pc.setTransform(1, 0, 0, 1, 0, 0);
    Video.drawMap(pc, picker.width, picker.height, view, state.style, dpr, true);
    const boxes = [];
    pc.font = `600 ${11 * dpr}px "Hind Siliguri", Poppins, sans-serif`; pc.textBaseline = 'middle'; pc.lineJoin = 'round';
    const picked = new Set(draft.map(d => d.name));
    for (const p of visiblePlaces()) {
      const [x, y] = screen(p);
      if (x < 0 || y < 0 || x > picker.width || y > picker.height) continue;
      pc.beginPath(); pc.arc(x, y, (picked.has(p.name) ? 6 : 3.5) * dpr, 0, 7); pc.fillStyle = picked.has(p.name) ? '#ffce45' : p.type === 'spot' ? '#ff9d5c' : '#fff'; pc.fill();
      const w = pc.measureText(p.bn).width, box = [x + 7 * dpr, y - 7 * dpr, w, 14 * dpr];
      if (boxes.some(b => box[0] < b[0] + b[2] && box[0] + w > b[0] && box[1] < b[1] + b[3] && box[1] + box[3] > b[1])) continue;
      boxes.push(box); pc.strokeStyle = 'rgba(0,0,0,.8)'; pc.lineWidth = 3 * dpr; pc.strokeText(p.bn, box[0], y); pc.fillStyle = '#fff'; pc.fillText(p.bn, box[0], y);
    }
    if (draft.length > 1) { pc.beginPath(); draft.forEach((p, i) => i ? pc.lineTo(...screen(p)) : pc.moveTo(...screen(p))); pc.strokeStyle = '#ffce45'; pc.lineWidth = 2.5 * dpr; pc.stroke(); }
  });
  $('#pickAttrib').textContent = state.style === 'satellite' ? 'Sentinel-2 cloudless - s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)' : '';
}
function sizePicker() {
  const r = picker.getBoundingClientRect(); if (!r.width) return;
  const old = picker.width; dpr = Math.min(2, window.devicePixelRatio || 1);
  picker.width = Math.round(r.width * dpr); picker.height = Math.round(r.height * dpr);
  if (!view) view = home(); else if (old) view.s *= picker.width / old;
  paintPicker();
}
function zoom(f, px = picker.width / 2, py = picker.height / 2) {
  const s = Math.max(home().s * 0.8, Math.min(home().s * 40, view.s * f));
  const wx = view.x + (px - picker.width / 2) / view.s, wy = view.y + (py - picker.height / 2) / view.s;
  view = { s, x: wx - (px - picker.width / 2) / s, y: wy - (py - picker.height / 2) / s };
  paintPicker();
}
$('#zin').onclick = () => zoom(1.8); $('#zout').onclick = () => zoom(1 / 1.8); $('#zreset').onclick = () => { view = home(); $('#pop').hidden = true; paintPicker(); };
const touches = new Map(); let moved = 0;
const local = e => { const r = picker.getBoundingClientRect(); return [(e.clientX - r.left) * picker.width / r.width, (e.clientY - r.top) * picker.height / r.height]; };
picker.addEventListener('pointerdown', e => { if (!touches.size) moved = 0; touches.set(e.pointerId, local(e)); picker.setPointerCapture(e.pointerId); });
picker.addEventListener('pointermove', e => {
  if (!touches.has(e.pointerId)) return;
  const a = touches.get(e.pointerId), b = local(e);
  if (touches.size === 1) { moved += Math.hypot(b[0] - a[0], b[1] - a[1]); view.x -= (b[0] - a[0]) / view.s; view.y -= (b[1] - a[1]) / view.s; paintPicker(); }
  else { const o = [...touches].find(([id]) => id !== e.pointerId)[1], d0 = Math.hypot(a[0] - o[0], a[1] - o[1]); moved = 1e4; if (d0) zoom(Math.hypot(b[0] - o[0], b[1] - o[1]) / d0, (b[0] + o[0]) / 2, (b[1] + o[1]) / 2); }
  touches.set(e.pointerId, b);
});
picker.addEventListener('pointerup', e => {
  if (!touches.delete(e.pointerId) || touches.size || moved > 8 * dpr) return;
  const [x, y] = local(e);
  let best = null, dist = 12 * dpr;
  for (const p of visiblePlaces()) { const [sx, sy] = screen(p), d = Math.hypot(sx - x, sy - y); if (d < dist) { best = p; dist = d; } }
  if (best) { $('#pop').hidden = true; addStop(best); return; }
  const lon = (view.x + (x - picker.width / 2) / view.s) * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (view.y + (y - picker.height / 2) / view.s)))) * 180 / Math.PI;
  customPin(lat, lon);
});
picker.addEventListener('pointercancel', e => touches.delete(e.pointerId));
picker.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(e.deltaY < 0 ? 1.25 : 0.8, ...local(e)); }, { passive: false });
function customPin(lat, lon) {
  const pop = $('#pop');
  const near = ALL.reduce((a, b) => Video.km({ lat, lon }, b) < Video.km({ lat, lon }, a) ? b : a);
  pop.innerHTML = `<p>নতুন পিন <small class="hint">(কাছে: ${esc(near.bn)})</small></p><input id="pinName" maxlength="40" placeholder="জায়গার নাম লিখুন" aria-label="জায়গার নাম"><div class="row"><button class="primary" id="pinAdd">যোগ করুন</button><button id="pinNo">বাতিল</button></div>`;
  pop.hidden = false;
  $('#pinNo').onclick = () => pop.hidden = true;
  $('#pinAdd').onclick = () => { const name = $('#pinName').value.trim(); if (!name) return toast('আগে নাম লিখুন'); addStop({ name, bn: name, lat: +lat.toFixed(5), lon: +lon.toFixed(5), district: districtOf(lat, lon) }); pop.hidden = true; };
}

/* ---------- search ---------- */
const results = $('#results');
let found = [];
const norm = s => s.toLowerCase().normalize('NFC').replace(/[\s'’\-.()]/g, '');
function search() {
  const q = norm($('#search').value);
  if (!q) { results.hidden = true; return; }
  const rank = { district: 0, spot: 1, upazila: 2 };
  found = ALL.filter(p => norm(p.name).includes(q) || norm(p.bn).includes(q) || (p.type === 'spot' && (norm(p.district) === q || norm(BN_DIST[p.district] || '') === q))).sort((a, b) => (norm(b.name).startsWith(q) || norm(b.bn).startsWith(q)) - (norm(a.name).startsWith(q) || norm(a.bn).startsWith(q)) || rank[a.type] - rank[b.type]).slice(0, 30);
  renderResults(true);
}
function renderResults(offerOnline) {
  results.innerHTML = found.map((p, i) => `<button data-i="${i}">${esc(p.bn)} · ${esc(p.name)}<small>${esc(BN_TYPE[p.type] || p.detail || '')}${p.district && p.type !== 'district' ? ' · ' + esc(BN_DIST[p.district] || p.district) : ''}</small></button>`).join('') + (offerOnline ? '<button data-online="1">🌐 অনলাইনে আরও খুঁজুন</button>' : found.length ? '<button disabled><small>Search: © OpenStreetMap contributors</small></button>' : '<button disabled>কিছু পাওয়া যায়নি — ম্যাপে ট্যাপ করে পিন দিন</button>');
  results.hidden = false;
}
async function online() {
  const q = $('#search').value.trim();
  results.innerHTML = '<button disabled>খোঁজা হচ্ছে…</button>';
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=bd&limit=8&accept-language=en&q=${encodeURIComponent(q)}`);
    if (!r.ok) throw new Error();
    found = (await r.json()).map(x => { const lat = +x.lat, lon = +x.lon, name = (x.name || x.display_name.split(',')[0]).slice(0, 60); return { name, bn: name, lat, lon, district: districtOf(lat, lon), detail: x.display_name }; });
    renderResults(false);
  } catch { results.hidden = true; toast('অনলাইন সার্চ হলো না। ম্যাপে ট্যাপ করে পিন দিন।'); }
}
$('#search').oninput = search;
$('#search').onkeydown = e => { if (e.key === 'Enter' && found.length && !results.hidden) pick(0); if (e.key === 'Escape') results.hidden = true; };
function pick(i) {
  const p = found[i]; addStop(p); results.hidden = true; $('#search').value = '';
  view = { x: Video.mx(p.lon), y: Video.my(p.lat), s: Math.max(view.s, home().s * 3) }; paintPicker();
}
results.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.online) online(); else if (b.dataset.i) pick(+b.dataset.i); };
document.addEventListener('click', e => { if (!e.target.closest('.searchbox')) results.hidden = true; });

/* ---------- famous places by district ---------- */
const sel = $('#district');
sel.innerHTML = '<option value="">জেলা বাছুন…</option>' + PLACE_DATA.district.slice().sort((x, y) => x[1].localeCompare(y[1], 'bn')).map(d => `<option value="${esc(d[0])}">${esc(d[1])}</option>`).join('');
sel.onchange = () => {
  const list = ALL.filter(p => p.type === 'spot' && p.district === sel.value);
  $('#famous').innerHTML = list.map(p => `<button data-name="${esc(p.name)}">＋ ${esc(p.bn)}</button>`).join('');
};
$('#famous').onclick = e => { const b = e.target.closest('button'); if (!b) return; const p = ALL.find(x => x.type === 'spot' && x.name === b.dataset.name); addStop(p); view = { x: Video.mx(p.lon), y: Video.my(p.lat), s: Math.max(view.s, home().s * 3) }; paintPicker(); };

/* ---------- trips ---------- */
const mode = () => document.querySelector('[name=mode]:checked').value;
const setMode = m => document.querySelector(`[name=mode][value=${m}]`).checked = true;
function addStop(p) {
  const last = draft[draft.length - 1];
  if (last && last.lat === p.lat && last.lon === p.lon) return toast('একই জায়গা পরপর দুবার হবে না');
  draft.push(place(p)); renderDraft(); loadPhotos(); toast(`${p.bn} যোগ হলো`);
}
const path = t => { let s = t.stops.map(x => x.bn); if (t.mode === 'return') s = s.concat(s.slice(0, -1).reverse()); if (t.mode === 'loop' && s.length > 2) s.push(s[0]); return s.join(' → '); };
const rowButtons = (i, n) => `<button data-a="up" data-i="${i}" aria-label="উপরে" ${i ? '' : 'disabled'}>↑</button><button data-a="down" data-i="${i}" aria-label="নিচে" ${i < n - 1 ? '' : 'disabled'}>↓</button>`;
const thumb = p => { const v = allPhotos().get(keyOf(p)); return v ? `<img class="thumb" alt="" src="${v.img.src}">` : ''; };
$('#draft').onchange = e => {
  const i = e.target.dataset.photo, file = e.target.files?.[0]; if (i === undefined || !file) return;
  const stop = draft[+i];
  loadImage(URL.createObjectURL(file)).then(img => { ownPhotos.set(keyOf(stop), { img, credit: '' }); renderDraft(); setup(); renderTrips(); frame(); toast('ছবি যোগ হলো'); }, () => toast('ছবিটা খোলা গেল না। JPG বা PNG দিন।'));
};
function renderDraft() {
  $('#draft').innerHTML = draft.map((p, i) => `<li>${thumb(p)}<span>${i + 1}. ${esc(p.bn)}</span><label class="file mini" title="নিজের ছবি দিন">📷<input type="file" accept="image/*" data-photo="${i}" aria-label="${esc(p.bn)} এর ছবি"></label>${rowButtons(i, draft.length)}<button data-a="del" data-i="${i}" aria-label="মুছুন">✕</button></li>`).join('') || '<li><span class="hint">উপরে সার্চ করুন বা ম্যাপ থেকে বাছুন। প্রথমে যেখান থেকে শুরু, তারপর যেখানে গেছেন।</span></li>';
  $('#preview_path').textContent = draft.length > 1 ? 'অ্যানিমেশন: ' + path({ stops: draft, mode: mode() }) : '';
  $('#addTrip').textContent = editing >= 0 ? '✔ পরিবর্তন সেভ করুন' : '✔ ট্রিপ যোগ করুন';
  paintPicker();
}
function listAction(list, e) {
  const b = e.target.closest('button'); if (!b) return null;
  const i = +b.dataset.i, a = b.dataset.a;
  if (a === 'del') list.splice(i, 1);
  if (a === 'up' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
  if (a === 'down' && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
  return { i, a };
}
$('#draft').onclick = e => { if (listAction(draft, e)) renderDraft(); };
$('#mode').onchange = renderDraft;
$('#clearDraft').onclick = () => { draft = []; editing = -1; setMode('one'); renderDraft(); };
$('#addTrip').onclick = () => {
  if (draft.length < 2) return toast('অন্তত দুটো জায়গা যোগ করুন');
  const trip = { stops: draft, mode: mode() };
  if (editing >= 0) state.trips[editing] = trip; else state.trips.push(trip);
  draft = []; editing = -1; setMode('one'); renderDraft(); changed(); toast('ট্রিপ যোগ হয়েছে');
};
function renderTrips() {
  const tl = Video.build(project());
  $('#trips').innerHTML = state.trips.map((t, i) => `<li><span>${esc(path(t))}</span>${rowButtons(i, state.trips.length)}<button data-a="edit" data-i="${i}" aria-label="বদলান">✎</button><button data-a="del" data-i="${i}" aria-label="মুছুন">✕</button></li>`).join('');
  $('#summary').textContent = state.trips.length ? `${tl.places.length}টি জায়গা · ${tl.legs.length}টি রুট · ${Math.round(tl.total).toLocaleString('en-US')} কিমি (সরলরেখায়) · ভিডিও প্রায় ${Math.round(tl.duration)} সেকেন্ড` : 'এখনো কোনো ট্রিপ নেই।';
}
$('#trips').onclick = e => {
  const act = listAction(state.trips, e); if (!act) return;
  if (act.a === 'edit') { const t = state.trips[act.i]; draft = t.stops.slice(); editing = act.i; setMode(t.mode); renderDraft(); $('#draft').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (editing >= 0) { editing = -1; draft = []; renderDraft(); }
  changed();
};
$('#clearAll').onclick = () => { const b = $('#clearAll'); if (b.dataset.sure) { state.trips = []; editing = -1; draft = []; delete b.dataset.sure; b.textContent = 'সব মুছুন'; renderDraft(); changed(); } else { b.dataset.sure = 1; b.textContent = 'নিশ্চিত? আবার চাপুন'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'সব মুছুন'; }, 3000); } };
$('#sample').onclick = () => {
  if (state.trips.length) return toast('উদাহরণ দেখতে আগে "সব মুছুন" চাপুন');
  const f = n => place(ALL.find(p => p.name === n && p.type === 'spot') || ALL.find(p => p.name === n));
  const trip = (m, ...n) => ({ mode: m, stops: n.map(f) });
  state.trips = [trip('return', 'Mymensingh', 'Dhaka'), trip('loop', 'Mymensingh', 'Jamalpur', 'Sherpur'), trip('loop', 'Mymensingh', 'Shahjalal Mazar', 'Ratargul', 'Sada Pathor'), trip('one', 'Mymensingh', 'Sajek Valley', "Cox's Bazar Sea Beach", 'Mymensingh')];
  changed();
};

/* ---------- save / share ---------- */
const download = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
$('#backup').onclick = () => download(new Blob([JSON.stringify(state)], { type: 'application/json' }), 'my-trips.json');
$('#restore').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try { const next = clean(JSON.parse(await file.text())); if (!next.trips.length) throw new Error(); state = next; fillSettings(); changed(); toast('ফাইল খোলা হয়েছে'); } catch { toast('এই ফাইলে কোনো ট্রিপ পাওয়া যায়নি'); }
};
const encode = o => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decode = s => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
$('#shareLink').onclick = async () => {
  if (!state.trips.length) return toast('আগে ট্রিপ যোগ করুন');
  const url = `${location.origin}${location.pathname}#t=${encode(state)}`;
  try { if (navigator.share) await navigator.share({ url }); else { await navigator.clipboard.writeText(url); toast('লিংক কপি হয়েছে'); } } catch {}
};
function fromLink() {
  if (!location.hash.startsWith('#t=')) return;
  try {
    const next = clean(decode(location.hash.slice(3)));
    if (next.trips.length) { if (state.trips.length) try { localStorage.setItem(KEY + '-before-link', JSON.stringify(state)); } catch {} state = next; save(); toast('লিংকের ট্রিপগুলো খোলা হয়েছে'); }
  } catch { toast('লিংকটা ঠিক নেই'); }
  history.replaceState(null, '', location.pathname);
}

/* ---------- settings ---------- */
const FIELDS = ['line1', 'line2', 'line3', 'ratio', 'quality', 'style', 'photoSec', 'lang', 'year', 'author', 'nameStyle'];
function fillSettings() { FIELDS.forEach(id => $('#' + id).value = state[id]); $('#introOn').checked = state.introOn; $('#districtLines').checked = state.districtLines; $('#nameAlways').checked = state.nameAlways; $('#showPhotos').checked = state.showPhotos; }
$('#speed').oninput = e => { state.legSec = Math.round(120 / +e.target.value) / 100; changed(); };
FIELDS.forEach(id => $('#' + id).addEventListener('input', e => { state[id] = id === 'photoSec' ? +e.target.value : e.target.value; changed(); if (/^line/.test(id) || /^(author|nameStyle)$/.test(id)) { if (/^(author|nameStyle)$/.test(id)) document.fonts?.load('40px Galada', state.author || 'a').then(frame, () => {}); seekTo(2); } }));
['introOn', 'districtLines', 'nameAlways', 'showPhotos'].forEach(id => $('#' + id).onchange = e => { state[id] = e.target.checked; changed(); });
$('#photo').onchange = e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => { photo = img; $('#photoName').textContent = `${img.naturalWidth}×${img.naturalHeight}`; $('#noPhoto').hidden = false; $('#introOn').checked = state.introOn = true; changed(); seekTo(1); };
  img.onerror = () => toast('ছবিটা খোলা গেল না। JPG বা PNG দিন।');
  img.src = url;
};
$('#noPhoto').onclick = () => { photo = null; $('#photoName').textContent = ''; $('#noPhoto').hidden = true; changed(); };
$('#music').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try { const ctx = new AudioContext(); music = await ctx.decodeAudioData(await file.arrayBuffer()); ctx.close(); $('#musicName').textContent = file.name; $('#noMusic').hidden = false; toast('গান ডাউনলোড করা ভিডিওতে শোনা যাবে'); }
  catch { toast('গানটা খোলা গেল না। MP3 বা M4A দিন।'); }
};
$('#noMusic').onclick = () => { music = null; $('#musicName').textContent = ''; $('#noMusic').hidden = true; };

/* ---------- preview player ---------- */
const player = $('#player'), ctx = player.getContext('2d');
let tl, cams, time = 0, playing = false, raf = 0, last = 0;
function setup() {
  $('#speedText').textContent = `${(1.2 / state.legSec).toFixed(1)}× · প্রতি রুটে ${state.legSec.toFixed(1)} সেকেন্ড`;
  $('#speed').value = 1.2 / state.legSec;
  const [w, h] = Video.sizeOf(state.ratio, 720);
  player.width = w; player.height = h;
  player.style.aspectRatio = `${w} / ${h}`;
  tl = Video.build(project()); cams = Video.cameras(tl, w, h); time = Math.min(time, tl.duration);
}
function frame() {
  if (!tl.legs.length) {
    Video.draw(ctx, player.width, player.height, tl.intro ? 1 : 0, tl, cams, project());
  } else Video.draw(ctx, player.width, player.height, time, tl, cams, project());
  $('#seek').value = time / tl.duration * 1000;
  const f = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  $('#time').textContent = `${f(time)} / ${f(tl.duration)}`;
  $('#play').textContent = playing ? '⏸' : '▶';
}
function pause() { playing = false; cancelAnimationFrame(raf); frame(); }
function tick(now) { if (!playing) return; time += Math.max(0, Math.min(0.1, (now - last) / 1000)); last = now; if (time >= tl.duration) { time = tl.duration; return pause(); } frame(); raf = requestAnimationFrame(tick); }
function seekTo(t) { playing = false; cancelAnimationFrame(raf); time = Math.max(0, Math.min(tl.duration, t)); frame(); }
$('#play').onclick = () => {
  if (!tl.legs.length) return toast('আগে অন্তত একটা ট্রিপ যোগ করুন');
  if (playing) return pause();
  if (time >= tl.duration - 0.05) time = 0;
  playing = true; last = performance.now(); frame(); raf = requestAnimationFrame(tick);
};
$('#seek').oninput = e => seekTo(e.target.value / 1000 * tl.duration);
document.addEventListener('visibilitychange', () => { if (document.hidden && playing) pause(); });
function changed() { save(); loadPhotos(); setup(); renderTrips(); frame(); paintPicker(); }
let tileTimer = 0;
Video.setOnTile(() => { if (tileTimer) return; tileTimer = setTimeout(() => { tileTimer = 0; paintPicker(); if (!playing) frame(); }, 150); });

/* ---------- export ---------- */
let abort = null, result = null;
$('#export').onclick = async () => {
  if (!Video.build(project()).legs.length) return toast('আগে অন্তত একটা ট্রিপ যোগ করুন');
  pause(); abort = new AbortController(); const mine = abort;
  $('#export').disabled = true; $('#busy').hidden = false; $('#result').hidden = true;
  let lock; try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  try {
    $('#status').textContent = 'জায়গার ছবি লোড হচ্ছে…'; await loadPhotos();
    if (mine.signal.aborted) throw new DOMException('cancelled', 'AbortError');
    const out = await Video.exportVideo(project(), state.ratio, +state.quality, music, (text, p) => { $('#status').textContent = `${text}… ${Math.round(p * 100)}% — এই পেজ খোলা রাখুন`; $('#bar').value = p; }, mine.signal);
    if (result) URL.revokeObjectURL(result.url);
    const name = `travel-map-${out.width}x${out.height}.${out.ext}`;
    result = { ...out, name, url: URL.createObjectURL(out.blob) };
    $('#video').src = result.url; $('#download').href = result.url; $('#download').download = name;
    $('#info').textContent = `${out.width}×${out.height} · ${out.ext.toUpperCase()} · ${Math.round(out.duration)} সেকেন্ড · ${(out.blob.size / 1048576).toFixed(1)} MB${out.silent ? ' · এই browser গান যোগ করতে পারেনি' : ''}${out.opus ? ' · গান Opus format-এ আছে, Instagram-এ আওয়াজ না এলে Instagram থেকেই গান যোগ করুন' : ''}`;
    const credits = state.showPhotos ? [...new Map(state.trips.flatMap(t => t.stops).filter(s => !ownPhotos.has(keyOf(s)) && webPhotos.get(keyOf(s))).map(s => [keyOf(s), `${s.name}: ${webPhotos.get(keyOf(s)).credit}`])).values()] : [];
    $('#credits').hidden = !credits.length; $('#creditText').textContent = credits.join('\n');
    $('#result').hidden = false; toast('ভিডিও তৈরি!');
  } catch (e) {
    console.warn(e);
    toast(e.name === 'AbortError' ? 'বাতিল হয়েছে' : /[ঀ-৿]/.test(e.message) ? e.message : 'ভিডিও তৈরি হলো না। কম কোয়ালিটি (720p) দিয়ে চেষ্টা করুন।');
  } finally { $('#export').disabled = false; $('#busy').hidden = true; lock?.release?.(); }
};
$('#cancel').onclick = () => abort?.abort();
$('#shareVideo').onclick = async () => {
  if (!result) return;
  const file = new File([result.blob], result.name, { type: result.blob.type.split(';')[0] });
  try { if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }); else toast('এখানে সরাসরি শেয়ার হয় না, ডাউনলোড করুন'); } catch {}
};

/* ---------- guide ---------- */
const guide = $('#guide'), guideVideo = $('#guideVideo');
$('#guideBtn').onclick = () => { pause(); guide.showModal ? guide.showModal() : guide.setAttribute('open', ''); guideVideo.currentTime = 0; guideVideo.play().catch(() => {}); };
const closeGuide = () => { guideVideo.pause(); guide.close ? guide.close() : guide.removeAttribute('open'); };
$('#guideClose').onclick = closeGuide;
guide.addEventListener('close', () => guideVideo.pause());
guide.onclick = e => { if (e.target === guide) closeGuide(); };
$('#guideTry').onclick = () => { closeGuide(); if (!state.trips.length) $('#sample').click(); time = 0; $('#out').scrollIntoView({ behavior: 'smooth' }); $('#play').click(); };

/* ---------- start ---------- */
fromLink(); fillSettings(); setup(); renderDraft(); renderTrips(); frame(); sizePicker(); loadPhotos();
new ResizeObserver(sizePicker).observe(picker);
addEventListener('hashchange', () => { fromLink(); fillSettings(); changed(); });
document.fonts?.ready.then(() => { frame(); paintPicker(); });
window.appReady = true;
})();
