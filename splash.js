/* entry animation: the country draws itself, then routes, then the name */
(() => {
const box = document.getElementById('splash'); if (!box) return;
let seen = false; try { seen = sessionStorage.getItem('pr-splash') === '1'; sessionStorage.setItem('pr-splash', '1'); } catch {}
if (seen || location.hash || matchMedia('(prefers-reduced-motion: reduce)').matches) { box.remove(); return; }
const P = (lat, lon) => [(lon - 87.9) * 80, (26.75 - lat) * 80];
const main = GEO.country.reduce((a, b) => b.length > a.length ? b : a);
const land = document.getElementById('spLand');
land.setAttribute('d', GEO.country.filter(r => r === main || r.length > 25).map(r => 'M' + r.map(([lon, lat]) => P(lat, lon).map(n => n.toFixed(1))).join('L') + 'Z').join(''));
land.setAttribute('pathLength', 1);
const svg = 'http://www.w3.org/2000/svg', hub = P(24.75, 90.42), g = document.getElementById('spRoutes');
[[25.75, 89.25, '#ffc21f'], [24.9, 91.87, '#2fc8ee'], [23.38, 92.29, '#4ee58a'], [21.43, 91.98, '#ff4f8b'], [22.82, 89.55, '#b07cff']].forEach(([lat, lon, color], i) => {
  const b = P(lat, lon), c = [(hub[0] + b[0]) / 2 - (b[1] - hub[1]) * 0.18, (hub[1] + b[1]) / 2 + (b[0] - hub[0]) * 0.18];
  const path = document.createElementNS(svg, 'path'), dot = document.createElementNS(svg, 'circle');
  path.setAttribute('d', `M${hub}Q${c} ${b}`); path.setAttribute('pathLength', 1); path.setAttribute('stroke', color); path.style.animationDelay = 0.7 + i * 0.22 + 's';
  dot.setAttribute('cx', b[0]); dot.setAttribute('cy', b[1]); dot.setAttribute('r', 6); dot.setAttribute('fill', '#fff'); dot.style.animationDelay = 1.3 + i * 0.22 + 's';
  g.append(path, dot);
});
const close = () => { box.classList.add('gone'); setTimeout(() => box.remove(), 700); };
box.onclick = close; setTimeout(close, 4200);
})();
