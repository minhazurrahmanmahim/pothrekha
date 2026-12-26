/* Map renderer, animation timeline and video export */
const Video = (() => {
'use strict';
const COLORS = ['#ffc21f','#ff4f8b','#2fc8ee','#ff8a3d','#b07cff','#4ee58a','#ffe45c','#ff6464'];
const ATTRIB = 'Sentinel-2 cloudless - s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)';
const FONT = 'Poppins, "Hind Siliguri", system-ui, sans-serif';

/* ---- Web Mercator: world is 0..1 ---- */
const mx = lon => (lon + 180) / 360;
const my = lat => { const s = Math.sin(lat * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const km = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };

const toPath = rings => { const p = new Path2D(); for (const r of rings) { r.forEach(([lon, lat], i) => i ? p.lineTo(mx(lon) * 1000 - 750, my(lat) * 1000 - 430) : p.moveTo(mx(lon) * 1000 - 750, my(lat) * 1000 - 430)); p.closePath(); } return p; };
let shapes;
const getShapes = () => shapes || (shapes = { country: toPath(GEO.country), around: toPath(GEO.around), districts: Object.values(GEO.districts).map(d => toPath(d)) });

/* ---- satellite tiles ---- */
const tiles = new Map();
let onTile = () => {};
function tile(z, x, y) {
  const key = `${z}/${y}/${x}`;
  let t = tiles.get(key);
  if (!t) {
    const img = new Image(); img.crossOrigin = 'anonymous';
    t = { img, ok: false };
    t.done = new Promise(res => {
      const timer = setTimeout(res, 12000);
      img.onload = () => { t.ok = true; clearTimeout(timer); res(); onTile(); };
      img.onerror = () => { clearTimeout(timer); res(); setTimeout(() => tiles.delete(key), 15000); };
    });
    img.src = `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${key}.jpg`;
    tiles.set(key, t);
  }
  return t;
}
/* cam = {x, y, s}: centre in world units, s = canvas pixels per world unit */
function visibleTiles(cam, W, H, u) {
  const z = Math.max(3, Math.min(13, Math.ceil(Math.log2(cam.s / 256 / Math.max(1, u * 0.9)) - 0.2))), n = 2 ** z;
  const x0 = Math.floor((cam.x - W / 2 / cam.s) * n), x1 = Math.floor((cam.x + W / 2 / cam.s) * n);
  const y0 = Math.floor((cam.y - H / 2 / cam.s) * n), y1 = Math.floor((cam.y + H / 2 / cam.s) * n);
  const out = [];
  for (let x = x0; x <= x1; x++) for (let y = Math.max(0, y0); y <= Math.min(n - 1, y1); y++) out.push([z, x, y]);
  return out;
}
function drawMap(c, W, H, cam, style, u, districtLines) {
  const S = getShapes(), sat = style === 'satellite';
  c.fillStyle = sat ? '#12304f' : '#0b2030'; c.fillRect(0, 0, W, H);
  const k = cam.s / 1000;
  c.save();
  c.setTransform(k, 0, 0, k, W / 2 + (750 / 1000 - cam.x) * cam.s, H / 2 + (430 / 1000 - cam.y) * cam.s);
  c.fillStyle = sat ? '#243a26' : '#152a20'; c.fill(S.around);
  c.fillStyle = sat ? '#2c4a2a' : '#1f4a31'; c.fill(S.country);
  c.restore();
  if (sat) for (const [z, x, y] of visibleTiles(cam, W, H, u)) {
    const n = 2 ** z, left = W / 2 + (x / n - cam.x) * cam.s, top = H / 2 + (y / n - cam.y) * cam.s, size = cam.s / n;
    if (tile(z, x, y).ok) c.drawImage(tiles.get(`${z}/${y}/${x}`).img, left, top, size + 0.7, size + 0.7);
    else for (let up = 1; up <= 5 && z - up >= 0; up++) { /* lower-zoom stand-in while loading */
      const f = 2 ** up, p = tiles.get(`${z - up}/${Math.floor(y / f)}/${Math.floor(x / f)}`);
      if (p && p.ok) { c.drawImage(p.img, (x % f) * 256 / f, (y % f) * 256 / f, 256 / f, 256 / f, left, top, size + 0.7, size + 0.7); break; }
    }
  }
  if (sat) { c.fillStyle = 'rgba(0,14,6,.18)'; c.fillRect(0, 0, W, H); }
  c.save();
  c.setTransform(k, 0, 0, k, W / 2 + (750 / 1000 - cam.x) * cam.s, H / 2 + (430 / 1000 - cam.y) * cam.s);
  c.lineJoin = 'round';
  if (districtLines) { c.strokeStyle = 'rgba(255,255,255,.22)'; c.lineWidth = 0.8 * u / k; for (const d of S.districts) c.stroke(d); }
  c.strokeStyle = 'rgba(235,240,225,.75)'; c.lineWidth = 1.6 * u / k; c.stroke(S.country);
  c.restore();
}

/* ---- timeline ---- */
function expand(trips) {
  const legs = [];
  trips.forEach(t => {
    let s = t.stops.slice();
    if (t.mode === 'return') s = s.concat(t.stops.slice(0, -1).reverse());
    if (t.mode === 'loop' && s.length > 2) s.push(t.stops[0]);
    for (let i = 1; i < s.length; i++) if (s[i - 1].lat !== s[i].lat || s[i - 1].lon !== s[i].lon) legs.push({ a: s[i - 1], b: s[i] });
  });
  const seen = {}; let total = 0;
  legs.forEach(l => {
    const key = `${l.a.lat},${l.a.lon}>${l.b.lat},${l.b.lon}`, n = seen[key] = (seen[key] || 0) + 1;
    l.km = km(l.a, l.b); l.from = total; total += l.km;
    const p0 = [mx(l.a.lon), my(l.a.lat)], p1 = [mx(l.b.lon), my(l.b.lat)], bend = 0.11 + (n - 1) * 0.06;
    l.p0 = p0; l.p1 = p1; l.c = [(p0[0] + p1[0]) / 2 - (p1[1] - p0[1]) * bend, (p0[1] + p1[1]) / 2 + (p1[0] - p0[0]) * bend];
  });
  return legs;
}
function fit(points, W, H, minSpan) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const w = Math.max(minSpan, Math.max(...xs) - Math.min(...xs)), h = Math.max(minSpan, Math.max(...ys) - Math.min(...ys));
  return { x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2, s: Math.min(W * 0.62 / w, H * 0.56 / h) };
}
const ease = p => p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
const clamp = p => Math.max(0, Math.min(1, p));
const mix = (a, b, p) => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, s: a.s * (b.s / a.s) ** p });

function build(project) {
  const legs = expand(project.trips);
  const intro = project.introOn ? project.introSec : 0, zoom = 2.2, leg = project.legSec, out = 1.8, card = 3.5;
  const legsAt = intro + zoom;
  let at = legsAt;
  legs.forEach(l => { l.photo = project.showPhotos && project.photos ? project.photos.get(`${l.b.lat},${l.b.lon}`) : null; l.start = at; at += leg + (l.photo ? project.photoSec : 0); });
  const outAt = at;
  const places = new Map();
  legs.forEach(l => [l.a, l.b].forEach(p => places.set(`${p.lat},${p.lon}`, p)));
  return { legs, intro, zoom, leg, legsAt, outAt, out, card, duration: outAt + out + card, places: [...places.values()], total: legs.reduce((s, l) => s + l.km, 0), districts: new Set([...places.values()].map(p => p.district).filter(Boolean)).size };
}
function cameras(tl, W, H) {
  const bd = fit([[mx(88), my(26.65)], [mx(92.7), my(20.7)]], W, H, 0);
  bd.s *= 1.15;
  const legCam = tl.legs.map(l => { const f = fit([l.p0, l.p1, l.c], W, H, 0.0016); f.y -= H * 0.05 / f.s; return f; }); /* keep clear of the km counter */
  const all = tl.legs.length ? fit(tl.legs.flatMap(l => [l.p0, l.p1, l.c]), W, H * 0.75, 0.004) : bd;
  all.y += H * 0.17 / all.s; /* leave room for the summary card */
  return { bd, legCam, all };
}
function cameraAt(tl, cams, t) {
  if (!tl.legs.length) return cams.bd;
  if (t < tl.legsAt) return mix(cams.bd, cams.legCam[0], ease(clamp((t - tl.intro - 0.6) / (tl.zoom - 0.6))));
  if (t < tl.outAt) {
    const i = legAt(tl, t), p = (t - tl.legs[i].start) / tl.leg;
    return mix(cams.legCam[Math.max(0, i - 1)], cams.legCam[i], ease(clamp(p / 0.55)));
  }
  return mix(cams.legCam[tl.legs.length - 1], cams.all, ease(clamp((t - tl.outAt) / tl.out)));
}

const legAt = (tl, t) => { let i = 0; while (i < tl.legs.length - 1 && t >= tl.legs[i + 1].start) i++; return i; };

/* ---- drawing ---- */
const lerp = (a, b, p) => [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p];
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function fitText(c, text, weight, size, max) { c.font = `${weight} ${size}px ${FONT}`; const w = c.measureText(text).width; if (w > max) c.font = `${weight} ${size * max / w}px ${FONT}`; }

function draw(c, W, H, t, tl, cams, project) {
  const u = Math.min(W, H) / 720, bn = project.lang === 'bn';
  const num = n => Math.round(n).toLocaleString(bn ? 'bn-BD' : 'en-US');
  const unit = bn ? 'কিমি' : 'km', label = p => (bn ? p.bn : p.name) || p.name;
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.textBaseline = 'middle'; c.textAlign = 'center';
  const cam = cameraAt(tl, cams, t);
  drawMap(c, W, H, cam, project.style, u, project.districtLines);
  const scr = p => [W / 2 + (p[0] - cam.x) * cam.s, H / 2 + (p[1] - cam.y) * cam.s];
  const ended = t >= tl.outAt;
  const idx = tl.legs.length ? legAt(tl, t) : -1;
  const frac = ended || idx < 0 ? 1 : clamp((t - tl.legs[idx].start) / tl.leg);
  const prog = ease(clamp(frac / 0.8));
  let head = null;
  c.lineCap = 'round';
  tl.legs.forEach((l, i) => {
    if (t < tl.legsAt || i > idx) return;
    const p = i < idx ? 1 : prog, a = scr(l.p0), q = scr(l.c), b = scr(l.p1);
    const q1 = lerp(a, q, p), end = lerp(q1, lerp(q, b, p), p);
    c.beginPath(); c.moveTo(...a); c.quadraticCurveTo(...q1, ...end);
    c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 6.5 * u; c.stroke();
    c.strokeStyle = COLORS[i % COLORS.length]; c.lineWidth = 3.6 * u; c.stroke();
    if (i === idx && !ended) head = end;
  });
  const dot = (p, r, fill) => { c.beginPath(); c.arc(p[0], p[1], r, 0, 7); c.fillStyle = fill; c.fill(); };
  const reached = new Set();
  tl.legs.forEach((l, i) => { if (t < tl.legsAt || i > idx) return; reached.add(`${l.a.lat},${l.a.lon}`); if (i < idx || frac >= 0.8) reached.add(`${l.b.lat},${l.b.lon}`); });
  for (const p of tl.places) if (reached.has(`${p.lat},${p.lon}`)) dot(scr([mx(p.lon), my(p.lat)]), 4 * u, '#fff');

  const tag = (p, text, placed) => {
    const [x, y] = scr([mx(p.lon), my(p.lat)]);
    c.font = `600 ${19 * u}px ${FONT}`;
    const w = c.measureText(text).width + 34 * u, h = 33 * u, left = Math.max(8 * u, Math.min(W - w - 8 * u, x - w / 2)), top = y - h - 14 * u;
    if (placed) { if (placed.some(o => left < o[0] + o[2] && left + w > o[0] && top < o[1] + o[3] && top + h > o[1])) return; placed.push([left, top, w, h]); }
    c.fillStyle = 'rgba(20,92,160,.93)'; roundRect(c, left, top, w, h, 7 * u); c.fill();
    dot([left + 13 * u, top + h / 2], 4 * u, '#ff7a45');
    c.fillStyle = '#fff'; c.textAlign = 'left'; c.fillText(text, left + 24 * u, top + h / 2 + u); c.textAlign = 'center';
  };
  if (!ended && idx >= 0 && t >= tl.legsAt) {
    const l = tl.legs[idx];
    if (head) { dot(head, 11 * u, COLORS[idx % COLORS.length]); dot(head, 4.5 * u, '#fff'); }
    tag(l.b, label(l.b));
    c.font = `700 ${18 * u}px ${FONT}`; c.lineWidth = 4 * u; c.strokeStyle = 'rgba(0,0,0,.7)';
    const h = head || scr(l.p1), s = `+${num(l.km)} ${unit}`;
    c.strokeText(s, h[0], h[1] + 28 * u); c.fillStyle = '#fff'; c.fillText(s, h[0], h[1] + 28 * u);
    if (l.photo && frac >= 0.75) drawPhoto(c, W, H, u, scr(l.p1), l.photo, label(l.b), clamp((t - l.start - tl.leg * 0.75) / 0.3));
  } else if (tl.legs.length && t < tl.legsAt) tag(tl.legs[0].a, label(tl.legs[0].a));
  if (t >= tl.intro && t < tl.legsAt - 0.8) {
    c.globalAlpha = clamp((tl.legsAt - 0.8 - t) * 2);
    c.font = `800 ${46 * u}px ${FONT}`; c.fillStyle = '#fff'; c.shadowColor = '#000'; c.shadowBlur = 12 * u;
    c.fillText(bn ? 'বাংলাদেশ' : 'BANGLADESH', W / 2, H * 0.72); c.shadowBlur = 0; c.globalAlpha = 1;
  }
  const running = tl.legs.length && t >= tl.legsAt && !ended;
  if (running) {
    const l = tl.legs[idx], text = `${num(l.from + l.km * prog)} ${unit}`;
    c.font = `700 ${34 * u}px ${FONT}`;
    const w = c.measureText(text).width + 56 * u, top = H * (H > W ? 0.1 : 0.05);
    c.fillStyle = 'rgba(8,13,20,.9)'; roundRect(c, W / 2 - w / 2, top, w, 62 * u, 16 * u); c.fill();
    c.fillStyle = '#fff'; c.fillText(text, W / 2, top + 33 * u);
    c.font = `500 ${17 * u}px ${FONT}`; c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 3 * u; c.strokeText(project.year, W / 2, top + 82 * u); c.fillText(project.year, W / 2, top + 82 * u);
  }
  if (ended && tl.legs.length) {
    const a = ease(clamp((t - tl.outAt - tl.out * 0.6) / 0.7)), placed = [];
    c.globalAlpha = a;
    for (const p of tl.places.slice(0, 14)) tag(p, label(p), placed);
    const w = Math.min(W - 80 * u, 540 * u), top = (project.author || '').trim() ? 66 * u : 0, h = 220 * u + top, x = (W - w) / 2, y = H - h - H * (H > W ? 0.12 : 0.04) + (1 - a) * 40 * u;
    c.fillStyle = 'rgba(10,20,34,.93)'; roundRect(c, x, y, w, h, 22 * u); c.fill();
    if (top) { drawName(c, W, y + 48 * u, u, project, 36); c.textAlign = 'center'; }
    c.fillStyle = '#fff'; fitText(c, `${num(tl.total)} ${unit}`, 800, 58 * u, w - 40 * u); c.fillText(`${num(tl.total)} ${unit}`, W / 2, y + top + 55 * u);
    c.fillStyle = '#9fb2c8'; c.font = `500 ${16 * u}px ${FONT}`; c.fillText(bn ? 'সরলরেখায় দূরত্ব' : 'straight-line distance', W / 2, y + top + 102 * u);
    c.fillStyle = 'rgba(255,255,255,.15)'; c.fillRect(x + 30 * u, y + top + 125 * u, w - 60 * u, 1.5 * u);
    const stats = [[tl.places.length, bn ? 'জায়গা' : 'PLACES'], [tl.legs.length, bn ? 'রুট' : 'ROUTES'], [tl.districts, bn ? 'জেলা' : 'DISTRICTS']];
    stats.forEach(([n, s], i) => { const cx = x + w * (i + 0.5) / 3; c.fillStyle = '#fff'; c.font = `700 ${32 * u}px ${FONT}`; c.fillText(num(n), cx, y + top + 160 * u); c.fillStyle = '#9fb2c8'; c.font = `500 ${15 * u}px ${FONT}`; c.fillText(s, cx, y + top + 195 * u); });
    c.globalAlpha = 1;
  }
  if (project.nameAlways && t >= tl.intro && !ended) drawName(c, W, H * (H > W ? 0.86 : 0.91), u, project, 30);
  if (project.style === 'satellite') {
    c.fillStyle = 'rgba(255,255,255,.75)'; fitText(c, ATTRIB, 400, 11 * u, W - 16 * u); c.shadowColor = '#000'; c.shadowBlur = 3 * u; c.fillText(ATTRIB, W / 2, H - 12 * u); c.shadowBlur = 0;
  }
  if (tl.intro && t < tl.intro + 0.6) drawIntro(c, W, H, t, tl, project, u);
}
function drawPhoto(c, W, H, u, at, photo, title, a) {
  const img = photo.img, w = 250 * u, ih = 165 * u, pad = 8 * u, cw = w + pad * 2, ch = ih + pad + 48 * u;
  const x = Math.max(10 * u, Math.min(W - cw - 10 * u, at[0] - cw / 2));
  let y = at[1] - ch - 62 * u;
  if (y < H * (H > W ? 0.19 : 0.21)) y = at[1] + 48 * u;
  y = Math.min(y, H - ch - 24 * u);
  const s = 0.7 + 0.3 * (1 - (1 - a) ** 3);
  c.save(); c.globalAlpha = a; c.translate(x + cw / 2, y + ch / 2); c.scale(s, s); c.translate(-cw / 2, -ch / 2);
  c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 18 * u; c.fillStyle = '#fff'; roundRect(c, 0, 0, cw, ch, 12 * u); c.fill(); c.shadowBlur = 0;
  const iw = img.naturalWidth || img.width, hh = img.naturalHeight || img.height, k = Math.max(w / iw, ih / hh), sw = w / k, sh = ih / k;
  c.drawImage(img, (iw - sw) / 2, (hh - sh) / 2, sw, sh, pad, pad, w, ih);
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#0d2016'; fitText(c, title, 700, 18 * u, w); c.fillText(title, cw / 2, ih + pad + 17 * u);
  if (photo.credit) { c.fillStyle = '#66756c'; fitText(c, photo.credit, 400, 10 * u, w); c.fillText(photo.credit, cw / 2, ih + pad + 37 * u); }
  c.restore();
}
function drawIntro(c, W, H, t, tl, project, u) {
  c.globalAlpha = t < tl.intro ? 1 : clamp(1 - (t - tl.intro) / 0.6);
  c.fillStyle = '#07140f'; c.fillRect(0, 0, W, H);
  const img = project.photo;
  if (img) {
    const zoomIn = 1 + 0.06 * clamp(t / (tl.intro + 0.6)), s = Math.max(W / img.width, H / img.height) * zoomIn;
    /* a portrait photo in a landscape frame: show it whole over a dimmed cover copy */
    if (img.height / img.width > H / W * 1.35) {
      c.save(); c.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s); c.fillStyle = 'rgba(0,0,0,.65)'; c.fillRect(0, 0, W, H); c.restore();
      const f = H / img.height * zoomIn; c.drawImage(img, (W - img.width * f) / 2, (H - img.height * f) / 2, img.width * f, img.height * f);
    } else c.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
  }
  const g = c.createLinearGradient(0, 0, 0, H * 0.45); g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, W, H * 0.45);
  c.shadowColor = 'rgba(0,0,0,.85)'; c.shadowBlur = 10 * u;
  const y = H * 0.16, max = W - 48 * u;
  [[project.line1, 600, 36, '#fff', 0], [project.line2, 600, 30, '#fff', 58], [project.line3, 800, 40, '#ffd34d', 108]].forEach(([text, w, size, color, dy]) => { if (!text) return; c.fillStyle = color; fitText(c, text, w, size * u, max); c.fillText(text, W / 2, y + dy * u); });
  c.shadowBlur = 0;
  drawName(c, W, H * (H > W ? 0.83 : 0.87) + (1 - ease(clamp((t - 0.4) / 0.8))) * 30 * u, u, project, 48);
  c.globalAlpha = 1;
}

/* ---- the maker's name ---- */
const NAME_FONT = 'Galada, "Hind Siliguri", cursive';
function drawName(c, W, cy, u, project, size) {
  const name = (project.author || '').trim(); if (!name) return;
  const style = project.nameStyle || 'gold', max = W - 90 * u;
  let px = size * u; c.font = `400 ${px}px ${NAME_FONT}`;
  let w = c.measureText(name).width; if (w > max) { px *= max / w; c.font = `400 ${px}px ${NAME_FONT}`; w = max; }
  c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
  if (style === 'badge') {
    const g = c.createLinearGradient(W / 2 - w / 2, 0, W / 2 + w / 2, 0); g.addColorStop(0, '#ff4f8b'); g.addColorStop(1, '#ff8a3d');
    c.fillStyle = g; c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 12 * u; roundRect(c, W / 2 - w / 2 - px * 0.6, cy - px * 0.82, w + px * 1.2, px * 1.64, px * 0.82); c.fill();
    c.shadowBlur = 0; c.fillStyle = '#fff'; c.fillText(name, W / 2, cy);
  } else if (style === 'neon') {
    c.shadowColor = '#2fc8ee'; c.shadowBlur = 20 * u; c.fillStyle = '#eaffff'; c.fillText(name, W / 2, cy); c.fillText(name, W / 2, cy);
  } else {
    c.shadowColor = 'rgba(0,0,0,.9)'; c.shadowBlur = 8 * u;
    const g = c.createLinearGradient(0, cy - px / 2, 0, cy + px / 2); g.addColorStop(0, '#fff3b0'); g.addColorStop(1, '#ffb300');
    c.fillStyle = g; c.fillText(name, W / 2, cy);
    c.shadowBlur = 0; c.strokeStyle = '#ffc21f'; c.lineWidth = 2.5 * u; c.lineCap = 'round'; c.beginPath(); c.moveTo(W / 2 - w * 0.42, cy + px * 0.72); c.quadraticCurveTo(W / 2, cy + px * 0.95, W / 2 + w * 0.42, cy + px * 0.62); c.stroke();
  }
  c.restore();
}

/* ---- export ---- */
const SIZES = { 720: [1280, 720], 1080: [1920, 1080], 1440: [2560, 1440] };
const sizeOf = (ratio, q) => ratio === '9:16' ? [SIZES[q][1], SIZES[q][0]] : SIZES[q].slice();
const BITRATE = { 720: 6e6, 1080: 11e6, 1440: 20e6 };
const FPS = 30;

async function preload(tl, cams, W, H, project, progress, signal) {
  await Promise.all([600, 700, 800].map(w => document.fonts?.load(`${w} 20px Poppins`).catch(() => {})).concat([document.fonts?.load('600 20px "Hind Siliguri"', 'বাংলা').catch(() => {}), document.fonts?.load('40px Galada', project.author || 'a').catch(() => {})]));
  if (project.style !== 'satellite') return 0;
  const need = new Map(), u = Math.min(W, H) / 720;
  for (let t = 0; t <= tl.duration; t += 1 / 10) for (const k of visibleTiles(cameraAt(tl, cams, t), W, H, u)) need.set(k.join('/'), k);
  const list = [...need.values()]; let done = 0, next = 0, failed = 0;
  const worker = async () => {
    while (next < list.length) {
      if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
      const item = tile(...list[next++]); await item.done;
      if (!item.ok) failed++;
      progress(++done / list.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return failed / Math.max(1, list.length);
}
async function pickVideoCodec(W, H, bitrate) {
  if (!window.VideoEncoder || !window.VideoFrame) return null;
  const options = [['avc1.640033', 'avc'], ['avc1.640032', 'avc'], ['avc1.4d0032', 'avc'], ['avc1.42e033', 'avc'], ['vp09.00.50.08', 'vp9']];
  for (const [codec, muxer] of options) {
    const config = { codec, width: W, height: H, bitrate, framerate: FPS };
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return { config, muxer }; } catch {}
  }
  return null;
}
async function renderAudio(buffer, seconds) {
  const rate = 48000, ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const src = ctx.createBufferSource(), gain = ctx.createGain();
  src.buffer = buffer; src.loop = true; src.connect(gain); gain.connect(ctx.destination);
  gain.gain.setValueAtTime(1, Math.max(0, seconds - 2)); gain.gain.linearRampToValueAtTime(0, seconds);
  src.start(); return ctx.startRendering();
}
async function exportMp4(canvas, frames, render, codec, music, progress, signal) {
  const c = canvas.getContext('2d');
  let audioCfg = null;
  if (music && window.AudioEncoder) for (const [cc, mc] of [['mp4a.40.2', 'aac'], ['opus', 'opus']]) {
    const config = { codec: cc, sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 };
    try { if ((await AudioEncoder.isConfigSupported(config)).supported) { audioCfg = { config, muxer: mc }; break; } } catch {}
  }
  const target = new Mp4Muxer.ArrayBufferTarget();
  const muxer = new Mp4Muxer.Muxer({ target, fastStart: 'in-memory', video: { codec: codec.muxer, width: canvas.width, height: canvas.height, frameRate: FPS }, ...(audioCfg ? { audio: { codec: audioCfg.muxer, sampleRate: 48000, numberOfChannels: 2 } } : {}) });
  let error = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => error = e });
  enc.configure(codec.config);
  let aenc = null;
  try {
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
      if (error) throw error;
      render(c, i / FPS);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(frame, { keyFrame: i % (FPS * 2) === 0 }); frame.close();
      while (enc.encodeQueueSize > 4 && !error) await new Promise(r => setTimeout(r, 4));
      if (i % 5 === 0) { progress(i / frames); await new Promise(r => setTimeout(r)); }
    }
    await enc.flush(); if (error) throw error;
    if (audioCfg) {
      const pcm = await renderAudio(music, frames / FPS);
      aenc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: e => error = e });
      aenc.configure(audioCfg.config);
      for (let at = 0; at < pcm.length; at += 4800) {
        const n = Math.min(4800, pcm.length - at), data = new Float32Array(n * 2);
        data.set(pcm.getChannelData(0).subarray(at, at + n), 0); data.set(pcm.getChannelData(1).subarray(at, at + n), n);
        const chunk = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(at / 48000 * 1e6), data });
        aenc.encode(chunk); chunk.close();
      }
      await aenc.flush(); if (error) throw error;
    }
    muxer.finalize();
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), ext: 'mp4', silent: !!music && !audioCfg, opus: audioCfg?.muxer === 'opus' };
  } finally {
    if (enc.state !== 'closed') enc.close();
    if (aenc && aenc.state !== 'closed') aenc.close();
  }
}
/* fallback for browsers without WebCodecs: records in real time */
async function record(canvas, seconds, render, music, progress, signal) {
  if (!window.MediaRecorder || !canvas.captureStream) throw new Error('এই browser-এ video export হয় না। নতুন Chrome বা Safari ব্যবহার করুন।');
  const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  const c = canvas.getContext('2d'); render(c, 0);
  const stream = canvas.captureStream(FPS);
  let actx, src;
  if (music) {
    actx = new AudioContext(); await actx.resume(); const dest = actx.createMediaStreamDestination(); src = actx.createBufferSource(); src.buffer = music; src.loop = true; src.connect(dest);
    stream.addTrack(dest.stream.getAudioTracks()[0]);
  }
  const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: canvas.width * canvas.height * 5 }), parts = [];
  rec.ondataavailable = e => e.data.size && parts.push(e.data);
  const stopped = new Promise(r => rec.onstop = r);
  rec.start(500); src?.start();
  const start = performance.now();
  await new Promise(res => { const step = () => { const t = (performance.now() - start) / 1000; render(c, Math.min(t, seconds)); progress(Math.min(1, t / seconds)); if (t < seconds && !signal.aborted) requestAnimationFrame(step); else res(); }; step(); });
  rec.stop(); await stopped; actx?.close(); stream.getTracks().forEach(t => t.stop());
  if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
  const mime = rec.mimeType || type || 'video/webm';
  return { blob: new Blob(parts, { type: mime }), ext: mime.includes('mp4') ? 'mp4' : 'webm', silent: false };
}
async function exportVideo(project, ratio, quality, music, status, signal) {
  const [W, H] = sizeOf(ratio, quality), tl = build(project), cams = cameras(tl, W, H);
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const failed = await preload(tl, cams, W, H, project, p => status('ম্যাপ লোড হচ্ছে', p), signal);
  if (failed > 0.05) throw new Error('Satellite ছবি পুরো লোড হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন, অথবা "সাধারণ ম্যাপ" বেছে নিন।');
  const render = (c, t) => draw(c, W, H, t, tl, cams, project);
  const codec = await pickVideoCodec(W, H, BITRATE[quality]);
  const progress = p => status('ভিডিও তৈরি হচ্ছে', p);
  const result = codec ? await exportMp4(canvas, Math.ceil(tl.duration * FPS), render, codec, music, progress, signal) : await record(canvas, tl.duration, render, music, progress, signal);
  return { ...result, width: W, height: H, duration: tl.duration };
}
return { build, cameras, draw, drawMap, preload, exportVideo, sizeOf, mx, my, km, setOnTile: f => onTile = f };
})();
