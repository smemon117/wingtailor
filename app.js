import { FINISH, MISSIONS, problem } from './engine/wing.js';
import { coordinates, datFile, fit, naca4, parseDat, surfaceY } from './engine/shape.js';

const $ = (id) => document.getElementById(id), KEY = 'wingtailor1';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const REASON = { stall: 'stalls too early', thickness: 'too thin', moment: 'pitches down too much', lift: 'cannot lift enough', confidence: 'prediction unsure' };

/* ---- Needs ---- */
const FIELDS = { // name: [group, label, unit, least, most, step]
  mass: ['flight', 'Total mass', 'kg', 0.1, 150, 0.1], speed: ['flight', 'Cruise speed', 'm/s', 4, 80, 0.5],
  stall: ['flight', 'Stall speed, at most', 'm/s', 2, 60, 0.5], altitude: ['flight', 'Altitude', 'm', 0, 6000, 50],
  span: ['wing', 'Span', 'mm', 300, 15000, 10], root: ['wing', 'Chord at the middle', 'mm', 40, 2000, 5],
  tip: ['wing', 'Chord at the tip', 'mm', 30, 2000, 5], twist: ['wing', 'Washout at the tip', '°', 0, 6, 0.5],
  thick: ['build', 'Thickness, at least', '%', 6, 18, 0.5], te: ['build', 'Trailing edge, at least', 'mm', 0, 5, 0.1],
  moment: ['build', 'Nose-down moment, at most', 'Cm', 0, 0.25, 0.01],
};
const COMMON = { altitude: 100, twist: 1, thick: 9, te: 0.6, moment: 0.1, finish: 'normal' };
const starting = (mission) => ({ mission, ...COMMON, ...MISSIONS[mission].start });
let u = starting('surveillance'), own = [], showAll = false, rows = 12;
try {
  const s = JSON.parse(localStorage.getItem(KEY));
  if (s && MISSIONS[s.u?.mission] && FINISH[s.u.finish] && Object.keys(FIELDS).every((f) => Number.isFinite(s.u[f]))) u = s.u;
  if (Array.isArray(s?.own)) own = s.own.filter((x) => x.k?.length === 18 && x.k.every(Number.isFinite));
} catch { /* No saved needs, or private browsing */ }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify({ u, own })); } catch { /* Not saved */ } };

for (const [f, [group, label, unit, lo, hi, step]] of Object.entries(FIELDS)) {
  document.querySelector(`[data-group=${group}]`).insertAdjacentHTML('beforeend',
    `<label class="field"><span>${label}</span><span class="box"><input type="number" name="${f}" min="${lo}" max="${hi}" step="${step}" inputmode="decimal"><i>${unit}</i></span></label>`);
}
$('missions').innerHTML = Object.entries(MISSIONS).map(([id, m]) => `<label><input type="radio" name="mission" value="${id}"><span>${m.name}</span></label>`).join('');
const form = $('needs');
form.elements.finish.innerHTML = Object.entries(FINISH).map(([id, f]) => `<option value="${id}">${f.name}</option>`).join('');
function fill() {
  for (const f in FIELDS) { form.elements[f].value = u[f]; form.elements[f].closest('.box').classList.remove('off'); }
  form.elements.finish.value = u.finish; form.elements.mission.value = u.mission;
  $('aim').textContent = MISSIONS[u.mission].aim + '.';
}
form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('input', ({ target }) => {
  const f = target.name;
  if (f === 'mission') { u = { ...starting(target.value), finish: u.finish }; fill(); changed(); return; }
  if (f === 'finish') { u.finish = target.value; changed(); return; }
  const [, , , lo, hi] = FIELDS[f] ?? [], v = target.valueAsNumber, ok = v >= lo && v <= hi;
  target.closest('.box')?.classList.toggle('off', !ok);
  target.setAttribute('aria-invalid', !ok);
  if (ok) { u[f] = v; changed(); }
});
form.addEventListener('focusout', ({ target }) => { // An impossible number goes to the nearest possible one
  const d = FIELDS[target.name];
  if (!d) return;
  const v = target.valueAsNumber, next = Number.isFinite(v) ? Math.min(Math.max(v, d[3]), d[4]) : u[target.name];
  if (next !== v) { target.value = next; target.closest('.box').classList.remove('off'); target.removeAttribute('aria-invalid'); if (u[target.name] !== next) { u[target.name] = next; changed(); } }
});
$('reset').onclick = () => { u = starting(u.mission); fill(); changed(); };

/* ---- Engine ---- */
let sections = [], results = new Map(), lines = new Map(), pick = null, made = null, ids = 0, running = null, P = problem(u);
const cores = Math.min(Math.max((navigator.hardwareConcurrency || 4) - 1, 2), 4);
const pool = Array.from({ length: cores }, () => new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' }));
const painter = new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' }); // Charts only, so they never wait
const everyone = () => [...sections, ...own];
const work = (w, m, on) => { const id = ++ids; w.onmessage = ({ data }) => { if (data.id === id) on(data); }; w.postMessage({ id, u, ...m }); };
const best = () => everyone().map((s) => ({ s, r: results.get(s.id) })).filter((x) => x.r).sort((a, b) => a.r.fails.length - b.r.fails.length || (a.r.fails.includes('stall') && b.r.fails.includes('stall') ? a.r.stall.V - b.r.stall.V : a.r.score - b.r.score));
const chosen = () => pick ?? best()[0]?.s.id;
const nameOf = (id) => everyone().find((s) => s.id === id)?.name ?? '';

let timer = 0, ranked = false;
function changed() { store(); P = problem(u); plan(); stop(); $('go').disabled = true; clearTimeout(timer); timer = setTimeout(rank, 250); }
function rank() {
  ranked = false; results = new Map(); lines = new Map();
  let left = pool.length, drawn = 0;
  const jobs = [...everyone(), ...(made ? [{ id: 'made', k: made.k }] : [])];
  jobs.sort((a, b) => (b.id === 'made') - (a.id === 'made'));
  pool.forEach((w, i) => work(w, { kind: 'rank', items: jobs.filter((_, j) => j % pool.length === i).map(({ id, k }) => ({ id, k })) }, (d) => {
    if (d.error) return failed(d.error);
    if (d.r) results.set(d.key, d.r);
    if (d.done && --left === 0) { ranked = true; draw(); charts(); }
    else if (performance.now() - drawn > 200) { drawn = performance.now(); $('count').textContent = `Checked ${results.size} of ${jobs.length}`; if (!made) $('headline').textContent = 'Flying every aerofoil on your wing'; }
  }));
}
function charts() {
  const want = [chosen(), made && 'made'].filter((id) => id && !lines.has(id));
  if (!want.length) return paint();
  work(painter, { kind: 'curves', items: want.map((id) => ({ id, k: id === 'made' ? made.k : everyone().find((s) => s.id === id).k })) }, (d) => {
    if (d.c) lines.set(d.key, d.c);
    if (d.done) paint();
  });
}
const failed = (e) => { $('headline').textContent = 'Something went wrong'; $('sub').textContent = e; };

/* ---- Search ---- */
function stop() { if (!running) return; running = null; $('go').textContent = 'Tailor an aerofoil'; $('note').textContent = ''; }
$('go').onclick = () => {
  if (running) { running = null; $('go').textContent = 'Tailor an aerofoil'; pool.forEach((w) => work(w, { kind: 'none' }, () => {})); settle(); return; }
  const order = best(), first = order.find((x) => x.s.id === chosen());
  const from = [...new Set([first, ...order])].slice(0, Math.min(3, pool.length)), me = (running = {});
  let left = from.length, top = null, steps = 0;
  made = null; results.delete('made'); lines.delete('made');
  $('go').textContent = 'Stop here and keep the best'; $('save').disabled = true;
  $('headline').textContent = 'Reshaping'; $('sub').textContent = `Starting from ${from.map((x) => x.s.name).join(', ')}.`;
  from.forEach(({ s, r }, i) => work(pool[i], { kind: 'tailor', k: r.k }, (d) => {
    if (running !== me) return;
    if (d.error) return failed(d.error);
    const r2 = d.result ?? d.best;
    if (r2 && (!top || d.f < top.f)) { top = { f: d.f, k: r2.k, from: s.name, mission: u.mission }; made = top; results.set('made', r2); }
    if (d.step) { steps++; $('note').textContent = `${steps} shapes tried`; rib(d.now && i === 0 ? d.now.k : null); table(); }
    if (d.done && --left === 0) { running = null; $('go').textContent = 'Tailor again'; settle(); }
  }));
};
function settle() { $('note').textContent = ''; draw(); charts(); }

/* ---- Words ---- */
const f1 = (v, n = 1) => v.toFixed(n);
function draw() {
  const order = best(), good = order.filter((x) => !x.r.fails.length), a = results.get(chosen()), b = made && results.get('made');
  if (!a) return;
  $('go').disabled = !ranked; $('save').disabled = !ranked;
  if (!running) $('go').textContent = made ? 'Tailor again' : 'Tailor an aerofoil';
  $('save').textContent = b ? 'Download the new .dat' : `Download ${nameOf(chosen())} .dat`;
  const name = nameOf(chosen()), H = $('headline'), S = $('sub'), lift = MISSIONS[u.mission].lift;
  if (b) {
    const drag = 1 - Math.exp(b.points.reduce((s, p, i) => s + p.w * Math.log(p.D / a.points[i].D), 0)), gain = 1 - Math.exp(b.score - a.score), high = b.stall.CL / a.stall.CL - 1;
    if (b.fails.length) { H.textContent = 'No shape meets every need'; S.textContent = `The closest one still ${missing(b)}. ${advice(b)}`; }
    else if (gain < 0.003 && !a.fails.length) { H.textContent = `${name} already fits`; S.textContent = 'The search found no real improvement for these needs, so use the existing aerofoil.'; }
    else {
      H.textContent = a.fails.length ? 'A new shape meets every need' : lift && high > 0.005 ? `${f1(high * 100)}% more maximum lift than ${name}` : `${f1(drag * 100)}% less wing drag than ${name}`;
      S.textContent = `${lift && !a.fails.length ? (drag >= 0 ? `Wing drag is ${f1(drag * 100)}% lower too, weighed over the mission. ` : `Wing drag is ${f1(-drag * 100)}% higher, weighed over the mission. `) : a.fails.length ? `${name} ${missing(a)}. ` : `Weighed over the ${MISSIONS[u.mission].at.length} conditions of this mission. `}Reshaped from ${made.from}. ${b.stall.V > a.stall.V * 1.02 ? `It stalls ${f1(b.stall.V - a.stall.V)} m/s faster; lower your stall limit to prevent that. ` : ''}${!a.fails.length && Math.abs(a.score - b.score) < 0.02 ? 'A gain under 2% is about the size of the engine’s own error, so the existing aerofoil is just as sensible.' : 'Check it in XFOIL before you build.'}`;
    }
  } else if (good.length) {
    H.textContent = pick ? `${name} on your wing` : `${name} suits this wing best`;
    S.textContent = a.fails.length ? `It ${missing(a)}. ${advice(a)}` : `It meets every need${pick ? '' : `, as do ${good.length - 1} others`}. Tailor an aerofoil to look for a better shape.`;
  } else { H.textContent = 'No existing aerofoil meets every need'; S.textContent = `The closest, ${order[0].s.name}, ${missing(order[0].r)}. ${advice(order[0].r)} You can still try to tailor one.`; }
  rib(); table(); list(good.length);
}
const missing = (r) => r.fails.map((f) => REASON[f]).join(' and ');
function advice(r) {
  if (r.fails.includes('stall') || r.fails.includes('lift')) {
    const more = (r.stall.V / u.stall) ** 2 - 1;
    return more > 0 ? `About ${Math.ceil(more * 100 + 1)}% more wing area would bring its stall down to ${u.stall} m/s, or allow a stall speed of ${f1(Math.ceil(r.stall.V * 10) / 10)} m/s.` : 'Fly faster or use a larger wing.';
  }
  if (r.fails.includes('moment')) return 'Allow a larger nose-down moment if your tail can balance it.';
  if (r.fails.includes('thickness')) return 'Allow a thinner section if your spar fits.';
  return '';
}
function table() {
  const a = results.get(chosen()), b = made && results.get('made');
  if (!a) return;
  const F = [ // name, value, unit, digits, better when: -1 lower, 1 higher
    ['Wing drag at cruise', (r) => r.cruise.D, 'N', 2, -1], ['Power to push the wing at cruise', (r) => r.cruise.P, 'W', 1, -1], ['Wing lift / drag at cruise', (r) => r.cruise.LD, '', 1, 1],
    ['Stall speed', (r) => r.stall.V, 'm/s', 1, -1], ['Maximum lift, CL', (r) => r.stall.CL, '', 2, 1], ['Pitching moment, Cm', (r) => r.cruise.cm, '', 3, 0], ['Thickness', (r) => r.t * 100, '%', 1, 0], ['Confidence of the prediction', (r) => r.confidence * 100, '%', 0, 0],
  ];
  $('figures').innerHTML = `<thead><tr><th></th><th><i class="key ${b ? 'a' : ''}"></i>${esc(nameOf(chosen()))}</th>${b ? '<th><i class="key"></i>Tailored</th><th>Change</th>' : ''}</tr></thead><tbody>${F.map(([n, get, unit, d, dir]) => {
    const x = get(a), cell = (v) => `<td>${v.toFixed(d).replace('-', '−')}${unit === '%' ? '%' : unit && ' ' + unit}</td>`;
    if (!b) return `<tr><th scope="row">${n}</th>${cell(x)}</tr>`;
    const y = get(b), c = (y / x - 1) * 100, good = dir * c > 0.05, bad = dir * c < -0.05;
    return `<tr><th scope="row">${n}</th>${cell(x)}${cell(y)}<td class="${good ? 'up' : bad ? 'down' : ''}">${dir ? `${c > 0.05 ? '+' : c < -0.05 ? '−' : ''}${Math.abs(c).toFixed(1)}%` : ''}</td></tr>`;
  }).join('')}</tbody>`;
}

/* ---- Drawings ---- */
const outline = (k, X, Y, S, n = 60) => 'M' + coordinates(k, n).map(([x, y]) => `${(X + x * S).toFixed(1)} ${(Y - y * S).toFixed(1)}`).join('L') + 'Z';
function rib(trial) {
  const a = results.get(chosen()), b = made && results.get('made'), main = b ?? a;
  if (!a) return;
  const X = 20, S = 960, k = main.k, hi = Math.max(...[a, main].map((r) => surfaceY(r.k, 0, r.tx))), lo = Math.min(...[a, main].flatMap((r) => [0.1, 0.2, 0.3, 0.5].map((x) => surfaceY(r.k, 1, x))));
  const Y = 34 + hi * S, base = Y - lo * S + 34, tx = main.tx, top = Y - surfaceY(k, 0, tx) * S, bottom = Y - surfaceY(k, 1, tx) * S, chord = u.root;
  const svg = $('ribSvg');
  svg.setAttribute('viewBox', `0 0 1000 ${(base + 26).toFixed(0)}`);
  svg.setAttribute('aria-label', `Outline of ${b ? 'the tailored aerofoil over ' : ''}${nameOf(chosen())}`);
  svg.innerHTML = `<path d="${outline(k, X, Y, S)}" fill="#1f3767" stroke="#ffb84d" stroke-width="2.500" stroke-linejoin="round"/>
    ${b ? `<path d="${outline(a.k, X, Y, S)}" fill="none" stroke="#9fc0ff" stroke-width="1.500" stroke-dasharray="7 5"/>` : ''}
    ${trial ? `<path d="${outline(trial, X, Y, S)}" fill="none" stroke="#fff" stroke-opacity=".6"/>` : ''}
    <path d="M${X + tx * S} ${top}V${bottom}" stroke="#b3c1dd" stroke-dasharray="3 3"/><text x="${X + tx * S + 10}" y="${(top + bottom) / 2 + 5}">${f1(main.t * chord)} mm thick at the middle of the wing</text>
    <path d="M${X} ${base - 8}v8H${X + S}v-8" fill="none" stroke="#5f77a8"/><text x="${X}" y="${base + 20}">0</text><text x="${X + S}" y="${base + 20}" text-anchor="end">${chord} mm chord</text>`;
}
function plan() {
  const { L, sky } = P, W = 288, s = W / u.span, r = u.root * s, t = u.tip * s, h = Math.max(r, t), y = (c) => 4 + h / 4 - c / 4;
  $('plan').innerHTML = `<svg viewBox="0 0 ${W} ${(h + 10).toFixed(1)}" role="img" aria-label="Wing from above"><path d="M0 ${y(t)}L${W / 2} ${y(r)}L${W} ${y(t)}V${y(t) + t}L${W / 2} ${y(r) + r}L0 ${y(t) + t}Z" fill="#dbe5f8" stroke="#0f1d38"/></svg>
    <p>Area ${f1(L.area, L.area < 1 ? 3 : 2)} m², aspect ratio ${f1(L.ar)}, Reynolds number ${Math.round((sky.rho * u.speed * L.mean) / sky.mu / 1000).toLocaleString('en-GB')}k</p>${L.ar < 4.5 ? '<p class="miss">This wing is short for its chord, so the results are less accurate.</p>' : ''}`;
}
function list(good) {
  const all = best(), top = all.find((x) => !x.r.fails.length)?.r.score ?? all[0].r.score, order = showAll ? all : good ? all.filter((x) => !x.r.fails.length) : all, now = chosen();
  $('count').textContent = `${good} of ${all.length} meet every need`;
  const cut = order.slice(0, rows);
  cut.push(...all.filter((x) => !cut.includes(x) && (x.s.id === now || x.s.id.startsWith('own')))); // Always in view
  $('list').tBodies[0].innerHTML = cut.map(({ s, r }) => `<tr data-id="${esc(s.id)}" aria-selected="${s.id === now}"><td><button type="button">${esc(s.name)}</button>${s.id.startsWith('own') ? `<button type="button" class="drop" aria-label="Remove ${esc(s.name)}">Remove</button>` : ''}</td><td><svg viewBox="-2 -14 104 26" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path d="${outline(r.k, 0, 0, 100, 24)}"/></svg></td><td>${(100 * Math.exp(top - r.score)).toFixed(1)}</td><td>${r.cruise.D.toFixed(2)} N</td><td>${f1(r.cruise.LD)}</td><td>${f1(r.stall.V)} m/s</td><td>${f1(r.t * 100)}%</td><td class="${r.fails.length ? 'miss' : 'met'}">${r.fails.length ? esc(missing(r)) : 'Met'}</td></tr>`).join('');
  $('more').hidden = order.length <= rows; $('more').textContent = `Show all ${order.length}`;
}
$('list').tBodies[0].onclick = (e) => { const id = e.target.closest('tr')?.dataset.id; if (!id || running) return; if (e.target.closest('.drop')) { own = own.filter((s) => s.id !== id); results.delete(id); if (pick === id) pick = null; store(); draw(); charts(); return; } pick = id; draw(); charts(); $('list').querySelector('[aria-selected=true] button')?.focus({ preventScroll: true }); };
$('more').onclick = () => { rows = 999; draw(); };
$('all').onchange = (e) => { showAll = e.target.checked; draw(); };

/* ---- Charts ---- */
function chart(host, { series, x, y, marks = [], zero }) {
  const W = host.clientWidth || 320, H = 270, m = { l: 46, r: 14, t: 28, b: 38 }, pts = series.flatMap((s) => s.p);
  if (!pts.length) { host.innerHTML = ''; return; }
  const range = (v, z) => { let a = Math.min(...v), b = Math.max(...v); if (z) a = Math.min(a, 0); const d = (b - a || 1) * 0.06; return [z && a === 0 ? 0 : a - d, b + d]; };
  const [x0, x1] = x.range ?? range(pts.map((p) => p[0])), [y0, y1] = y.range ?? range(pts.map((p) => p[1]), zero);
  const X = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r), Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  const ticks = (a, b, n) => { const q = (b - a) / n, e = 10 ** Math.floor(Math.log10(q)), s = [1, 2, 5, 10].find((v) => v * e >= q) * e, out = []; for (let v = Math.ceil(a / s) * s; v <= b + 1e-9; v += s) out.push([v, Math.max(0, -Math.floor(Math.log10(s) + 1e-9))]); return out; };
  const line = (p) => 'M' + p.map(([a, b]) => `${X(a).toFixed(1)} ${Y(b).toFixed(1)}`).join('L');
  let lx = m.l;
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map((s) => s.n).join(' and '))}">
    ${ticks(y0, y1, 4).map(([v, d]) => `<path d="M${m.l} ${Y(v)}H${W - m.r}" stroke="#e3e8f1"/><text x="${m.l - 7}" y="${Y(v) + 4}" text-anchor="end">${v.toFixed(d).replace('-', '−')}</text>`).join('')}
    ${ticks(x0, x1, W < 340 ? 4 : 5).map(([v, d]) => `<text x="${X(v)}" y="${H - m.b + 16}" text-anchor="middle">${v.toFixed(d)}</text>`).join('')}
    <text x="${W - m.r}" y="${H - 5}" text-anchor="end">${x.n}</text>
    ${marks.filter((k) => k.x > x0 && k.x < x1).map((k) => `<path d="M${X(k.x)} ${m.t}V${H - m.b}" stroke="#8493ad" stroke-dasharray="4 4"/><text x="${X(k.x) + 5}" y="${H - m.b - 7}">${k.n}</text>`).join('')}
    ${series.map((s) => `<path d="${line(s.p)}" fill="none" stroke="${s.c}" stroke-width="${s.dash ? 1.8 : 2.4}" ${s.dash ? 'stroke-dasharray="6 4"' : ''} stroke-linejoin="round"/>`).join('')}
    ${series.map((s) => { const t = `<path d="M${lx} 15h18" stroke="${s.c}" stroke-width="2.400" ${s.dash ? 'stroke-dasharray="6 4"' : ''}/><text x="${lx + 23}" y="19">${esc(s.n)}</text>`; lx += 40 + s.n.length * 7.4; return t; }).join('')}
    <path class="cross" stroke="#0f1d38" stroke-width="1" visibility="hidden"/></svg>`;
  const svg = host.firstChild, cross = svg.querySelector('.cross');
  const key = x.along ?? 0; // The coordinate that the pointer reads
  svg.onpointermove = (e) => {
    const b = svg.getBoundingClientRect(), px = ((e.clientX - b.left) / b.width) * W, py = ((e.clientY - b.top) / b.height) * H;
    const v = key ? y0 + ((H - m.b - py) / (H - m.t - m.b)) * (y1 - y0) : x0 + ((px - m.l) / (W - m.l - m.r)) * (x1 - x0);
    const near = series.map((s) => s.p.reduce((q, p) => (Math.abs(p[key] - v) < Math.abs(q[key] - v) ? p : q)));
    cross.setAttribute('visibility', 'visible'); cross.setAttribute('d', key ? `M${m.l} ${Y(near[0][1])}H${W - m.r}` : `M${X(near[0][0])} ${m.t}V${H - m.b}`);
    let tip = host.querySelector('.tip');
    if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; host.append(tip); }
    tip.textContent = [key ? `${y.n} ${near[0][1].toFixed(2)}` : `${x.n} ${near[0][0].toFixed(x.d ?? 1)}`, ...series.map((s, i) => `${s.n}  ${near[i][1 - key].toFixed(key ? x.d : y.d)}`)].join('\n');
    tip.style.left = px > W / 2 ? '8px' : ''; tip.style.right = px > W / 2 ? '' : '8px'; tip.style.top = '34px';
  };
  svg.onpointerleave = () => { cross.setAttribute('visibility', 'hidden'); host.querySelector('.tip')?.remove(); };
}
function paint() {
  const id = chosen(), a = lines.get(id), b = made && lines.get('made');
  if (!a) return;
  const two = (get) => [{ n: nameOf(id), c: b ? '#4a5a76' : '#1d5fe0', dash: !!b, p: get(a) }, ...(b ? [{ n: 'Tailored', c: '#1d5fe0', p: get(b) }] : [])];
  chart($('c1'), { series: two((c) => c.speed.map((p) => [p.V, p.D])), x: { n: 'Speed, m/s', d: 1 }, y: { n: 'Drag', d: 2 }, marks: [{ x: u.speed, n: 'cruise' }], zero: true });
  $('c2s').textContent = `Cl over Cd at Reynolds number ${Math.round(a.Re / 1000).toLocaleString('en-GB')}k`;
  const low = (c) => c.polar.filter((p) => p.cl > -0.4);
  const cap = Math.min(...[a, b].filter(Boolean).map((c) => Math.min(...c.polar.map((p) => p.cd)))) * 5;
  chart($('c2'), { series: two((c) => low(c).filter((p) => p.cd < cap).map((p) => [p.cd, p.cl])), x: { n: 'Cd', d: 4, along: 1 }, y: { n: 'Cl', d: 2 } });
  const s = b ?? a, who = b ? 'Tailored' : nameOf(id);
  chart($('c3'), { series: [{ n: `Limit, ${who}`, c: '#4a5a76', dash: true, p: s.span.map((p) => [p.e * 100, p.max]) }, { n: 'Lift carried', c: '#1d5fe0', p: s.span.map((p) => [p.e * 100, p.cl]) }], x: { n: 'Half span, %', d: 0, range: [0, 100] }, y: { n: 'Cl', d: 2 }, marks: [{ x: Math.max(s.r.stall.where * 100, 0.5), n: 'stalls here' }], zero: true });
}
let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; paint(); } });

/* ---- Own aerofoils and files ---- */
function add(name, points) {
  try {
    const { k } = fit(points), same = everyone().find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (same) { pick = same.id; $('addNote').textContent = `${same.name} is already in the list, and is now selected.`; draw(); charts(); return; }
    const s = { id: 'own' + Date.now(), name: name.slice(0, 40), k: k.map((v) => +v.toFixed(5)) };
    own.push(s); pick = s.id; store(); stop(); $('addNote').textContent = `Added ${s.name}.`; rank();
  } catch (e) { $('addNote').textContent = e.message; }
}
$('addNaca').onclick = () => { const v = $('naca').value.trim(); if (/^\d{4}$/.test(v) && +v.slice(2) >= 4 && +v.slice(2) <= 30 && (v[0] === '0') === (v[1] === '0')) add(`NACA ${v}`, naca4(v)); else $('addNote').textContent = 'Type four digits, such as 2412 or 0012, with a thickness from 04 to 30.'; };
$('naca').onkeydown = (e) => { if (e.key === 'Enter') $('addNaca').click(); };
$('file').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (f.size > 1e6) { $('addNote').textContent = 'This file is too large for an aerofoil.'; return; }
  try { const { title, points } = parseDat(await f.text()); add(title || f.name.replace(/\.\w+$/, ''), points); } catch (x) { $('addNote').textContent = x.message; }
};
$('save').onclick = () => {
  const b = made && results.get('made'), name = b ? `WingTailor ${MISSIONS[made.mission].name} from ${made.from}` : nameOf(chosen());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([datFile(name, (b ?? results.get(chosen())).k)], { type: 'text/plain' }));
  a.download = name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.dat'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/* ---- Start ---- */
fill(); plan();
try {
  const get = async (n) => { const r = await fetch(n); if (!r.ok) throw new Error(`Could not load ${n}. Reload the page to try again.`); return r.json(); };
  const [s, small, large] = await Promise.all(['data/sections.json', 'data/net-medium.json', 'data/net-large.json'].map(get));
  sections = s;
  await Promise.all([...pool, painter].map((w) => new Promise((ok, no) => { w.onmessage = ok; w.onerror = () => no(new Error('This browser could not start the engine. Try a current version of Chrome, Edge, Firefox or Safari.')); w.postMessage({ nets: [small, large] }); })));
  $('sub').textContent = ''; rank();
} catch (e) { failed(e.message); }
