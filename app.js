import { FINISH, MISSIONS, problem } from './engine/wing.js';
import { coordinates, datFile, fit, naca4, parseDat } from './engine/shape.js';
import { Flow } from './flow.js';

const $ = (id) => document.getElementById(id), KEY = 'wingtailor1';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const REASON = { stall: 'stalls too early', thickness: 'is too thin', moment: 'pitches down too much', lift: 'cannot lift enough', confidence: 'is hard to predict' };
const f1 = (v, n = 1) => v.toFixed(n).replace('-', '−');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/* ---- Needs ---- */
const FIELDS = { // name: [group, label, unit, least, most, step]
  mass: ['brief', 'Total mass', 'kg', 0.1, 150, 0.1], speed: ['brief', 'Cruise speed', 'm/s', 4, 80, 0.5],
  stall: ['brief', 'Stall speed limit', 'm/s', 2, 60, 0.5], span: ['brief', 'Span', 'mm', 300, 15000, 10],
  root: ['wing', 'Chord at the middle', 'mm', 40, 2000, 5], tip: ['wing', 'Chord at the tip', 'mm', 30, 2000, 5],
  twist: ['wing', 'Washout at the tip', '°', 0, 6, 0.5], altitude: ['wing', 'Altitude', 'm', 0, 6000, 50],
  thick: ['build', 'Thickness, at least', '%', 6, 18, 0.5], te: ['build', 'Trailing edge, at least', 'mm', 0, 5, 0.1],
  moment: ['build', 'Nose-down moment, at most', 'Cm', 0, 0.25, 0.01],
};
const COMMON = { altitude: 100, twist: 1, thick: 9, te: 0.6, moment: 0.1, finish: 'normal' };
const starting = (mission) => ({ mission, ...COMMON, ...MISSIONS[mission].start });
let u = starting('surveillance'), own = [];
try {
  const s = JSON.parse(localStorage.getItem(KEY));
  if (s && MISSIONS[s.u?.mission] && FINISH[s.u.finish] && Object.keys(FIELDS).every((f) => Number.isFinite(s.u[f]))) u = s.u;
  if (Array.isArray(s?.own)) own = s.own.filter((x) => x.k?.length === 18 && x.k.every(Number.isFinite));
} catch { /* No saved needs, or private browsing */ }
const store = () => { try { localStorage.setItem(KEY, JSON.stringify({ u, own })); } catch { /* Not saved */ } };

/** A slider covers what is likely for this mission. Any allowed number can still be typed. */
const soft = (f) => { const [, , , lo, hi] = FIELDS[f], d = MISSIONS[u.mission].start[f]; return d ? [Math.max(lo, d * 0.4), Math.min(hi, d * 2.2)] : [lo, f === 'altitude' ? 3000 : f === 'te' ? 3 : hi]; };
const snap = (f, v) => { const [, , , lo, hi, st] = FIELDS[f]; return +Math.min(Math.max(Math.round(v / st) * st, lo), hi).toFixed(2); };
const number = (f) => `<label class="num"><input name="${f}" type="text" inputmode="decimal" aria-label="${FIELDS[f][1]}, ${FIELDS[f][2]}">${FIELDS[f][2]}</label>`;
document.querySelectorAll('[data-n]').forEach((e) => { e.outerHTML = number(e.dataset.n); });
for (const [f, [group, label]] of Object.entries(FIELDS)) if (group !== 'brief') document.querySelector(`[data-group=${group}]`).insertAdjacentHTML('beforeend', `<div class="set"><span>${label}</span>${number(f)}<input type="range" data-f="${f}" aria-label="${label}"></div>`);
$('brief').elements.mission.innerHTML = Object.entries(MISSIONS).map(([id, m]) => `<option value="${id}">${m.name.toLowerCase().replace(' use', '-use')}</option>`).join('');
$('finish').innerHTML = Object.entries({ smooth: 'Moulded', normal: 'Typical', rough: 'Rough' }).map(([id, n]) => `<label><input type="radio" name="finish" value="${id}"><span>${n}</span></label>`).join('');
const box = (f) => document.querySelector(`.num input[name=${f}]`), range = (e, f) => { const [a, b] = soft(f); e.min = a; e.max = b; e.step = FIELDS[f][5]; e.value = u[f]; e.style.setProperty('--p', `${Math.min(Math.max((u[f] - a) / (b - a), 0), 1) * 100}%`); };
const grows = CSS.supports('field-sizing', 'content'), fitBox = (e) => { if (!grows) e.style.width = `${Math.max(e.value.length, 1) + 0.2}ch`; };
function fill(skip) {
  for (const f in FIELDS) { const e = box(f); if (e !== skip) { e.value = u[f]; e.closest('.num').classList.remove('off'); e.removeAttribute('aria-invalid'); } fitBox(e); }
  document.querySelectorAll('[data-f]').forEach((e) => range(e, e.dataset.f));
  $('brief').elements.mission.value = u.mission; $('more').elements.finish.value = u.finish;
}
const set = (f, v, from) => { if (u[f] === v) return; u[f] = v; fill(from); changed(); };
for (const form of [$('brief'), $('more')]) {
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', ({ target: t }) => {
    if (t.name === 'mission') { u = { ...starting(t.value), finish: u.finish }; fill(); changed(); return; }
    if (t.name === 'finish') { u.finish = t.value; changed(); return; }
    if (t.dataset.f) { set(t.dataset.f, snap(t.dataset.f, t.valueAsNumber)); return; }
    const [, , , lo, hi] = FIELDS[t.name], v = t.value.trim() ? Number(t.value.replace(',', '.')) : NaN, ok = v >= lo && v <= hi;
    fitBox(t); t.closest('.num').classList.toggle('off', !ok); t.setAttribute('aria-invalid', !ok);
    if (ok) set(t.name, v, t);
  });
  form.addEventListener('keydown', (e) => {
    const f = e.target.name, up = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (e.target.type === 'text' && up) { e.preventDefault(); set(f, snap(f, u[f] + up * FIELDS[f][5] * (e.shiftKey ? 10 : 1))); }
    if (e.key === 'Enter' && e.target.type === 'text') e.target.blur();
  });
}
/* One slider that opens under the number in the sentence */
const slide = $('slide'), slider = slide.firstElementChild; let held = null;
const hideSlide = () => { if (slide.matches(':popover-open')) slide.hidePopover(); held = null; };
document.addEventListener('focusin', ({ target: t }) => {
  if (t === slider) return;
  if (!t.closest?.('.sentence .num')) return hideSlide();
  held = t.name; range(slider, held); slider.setAttribute('aria-label', FIELDS[held][1]);
  const r = t.closest('.num').getBoundingClientRect();
  slide.style.left = `${Math.min(Math.max(r.left + r.width / 2 - 132, 8), innerWidth - 272)}px`; slide.style.top = `${r.bottom + 10}px`;
  if (!slide.matches(':popover-open')) slide.showPopover(); t.select();
});
document.addEventListener('focusout', ({ target: t }) => { if (FIELDS[t.name]) { const e = t; e.value = u[e.name]; e.closest('.num').classList.remove('off'); e.removeAttribute('aria-invalid'); fitBox(e); } });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#slide, .sentence .num')) hideSlide(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideSlide(); });
addEventListener('wheel', hideSlide, { passive: true }); addEventListener('touchmove', (e) => { if (!e.target.closest?.('#slide')) hideSlide(); }, { passive: true });
slider.oninput = () => { if (held) { set(held, snap(held, slider.valueAsNumber)); range(slider, held); } };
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

const listed = (id) => (id === 'made' ? made : everyone().find((s) => s.id === id));
const air = new Flow($('air'));
let timer = 0, ranked = false, lanes = [], history = null;
function changed() { store(); P = problem(u); plan(); stop(); halt(); made = null; history = null; $('run').hidden = true; $('go').disabled = true; clearTimeout(timer); timer = setTimeout(rank, 220); }
function rank() {
  ranked = false; results = new Map(); lines = new Map(); mapStart();
  let left = pool.length, drawn = 0;
  const jobs = [...(made ? [{ id: 'made', k: made.k }] : []), ...everyone()];
  pool.forEach((w, i) => work(w, { kind: 'rank', items: jobs.filter((_, j) => j % pool.length === i).map(({ id, k }) => ({ id, k })) }, (d) => {
    if (d.error) return failed(d.error);
    if (d.r) { results.set(d.key, d.r); mapDot(d.key); }
    if (d.done && --left === 0) { ranked = true; draw(); charts(); }
    else if (performance.now() - drawn > 120) {
      drawn = performance.now(); $('count').textContent = `Flying ${results.size} of ${jobs.length}`;
      const t = best()[0]; // The leader so far flies in the air above
      if (t && !made && !pick) { air.ref = null; air.show(t.r.k, t.r.cruise.alpha); $('say').textContent = 'Flying every aerofoil on your wing'; $('sub').textContent = `${results.size} of ${jobs.length}. ${t.s.name} leads`; $('keyA').lastElementChild.textContent = t.s.name; }
    }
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
const failed = (e) => { $('say').textContent = 'Something went wrong'; $('sub').textContent = e; };

/* ---- Search ---- */
const gainOf = (f, base) => 100 * (1 - Math.exp(f - base));
function stop() { if (!running) return; running = null; $('live').hidden = true; air.ghosts = []; }
$('go').onclick = () => {
  if (running) { running = null; pool.forEach((w) => work(w, { kind: 'none' }, () => {})); finish(); return; }
  hideSlide();
  const order = best(), first = order.find((x) => x.s.id === chosen()), a = first.r;
  const from = [...new Set([first, ...order])].slice(0, Math.min(3, pool.length)), me = (running = { base: null, met: !a.fails.length });
  let left = from.length, lead = -1, queued = 0;
  made = null; results.delete('made'); lines.delete('made'); history = null; air.ghosts = [];
  lanes = from.map(({ s, r }) => ({ name: s.name, k: r.k, hist: [], all: [], f: Infinity, done: false }));
  $('run').hidden = false; $('replay').hidden = true; $('live').hidden = false; $('save').disabled = true; $('go').textContent = 'Stop and keep the best';
  $('gain').textContent = '0.0%'; $('gainNote').textContent = 'starting';
  $('say').textContent = 'Reshaping in the wind'; $('sub').textContent = `Three starting points race towards the same goal: ${MISSIONS[u.mission].aim.toLowerCase()}`.replace('Three', from.length === 3 ? 'Three' : String(from.length));
  $('lanes').innerHTML = lanes.map((l) => `<div class="lane"><svg viewBox="-2 -13 104 28"><path/></svg><div><b>From ${esc(l.name)}</b><span></span></div><strong></strong></div>`).join('');
  const redraw = () => { queued = 0; if (running === me) { raceRows(me.base, lead); race(me.base, lead); } };
  from.forEach(({ s, r }, i) => work(pool[i], { kind: 'tailor', k: r.k }, (d) => {
    if (running !== me) return;
    if (d.error) return failed(d.error);
    const l = lanes[i];
    if (i === 0 && d.step === 0) me.base = d.f;
    if (d.step !== undefined) {
      if (d.f < l.f) l.hist.push({ step: d.step, r: d.best, f: d.f });
      l.f = d.f; l.k = d.now.k; l.all.push([d.step, d.f]);
    }
    const now = lanes.reduce((q, x, j) => (x.f < (lanes[q]?.f ?? Infinity) ? j : q), -1);
    if (now >= 0 && lanes[now].hist.length) {
      const h = lanes[now].hist.at(-1), top = { f: h.f, k: h.r.k, from: lanes[now].name, mission: u.mission };
      if (!made || h.f < made.f) {
        if (made && lead === now) air.ghosts = [...air.ghosts.slice(-13), made.k];
        if (lead !== now) { lead = now; air.ghosts = []; }
        made = top; results.set('made', h.r); air.ref = a.k; air.show(h.r.k, h.r.cruise.alpha, { mine: true, ms: 600 }); legend(true); figures(); mapMade();
        if (me.base !== null) { const g = gainOf(h.f, me.base); if (me.met) tween($('gain'), g, (v) => `${f1(Math.max(v, 0))}%`); else $('gain').textContent = h.r.fails.length ? 'Not yet' : 'Fits'; $('gainNote').textContent = me.met ? `better than ${nameOf(chosen())} for this mission` : h.r.fails.length ? `still ${missing(h.r)}` : 'meets every need'; }
      }
    }
    if (d.done) { l.done = true; if (--left === 0) { running = null; return finish(); } }
    queued ||= requestAnimationFrame(redraw);
  }));
  $('stage').scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
};
function finish() {
  $('live').hidden = true; air.ghosts = [];
  const win = lanes.reduce((q, x, j) => (x.f < lanes[q].f ? j : q), 0), base = lanes[0].all[0]?.[1] ?? 0;
  if (!lanes[win].hist.length) { $('run').hidden = true; draw(); return; }
  lanes.forEach((l) => { l.done = true; l.k = l.hist.at(-1)?.r.k ?? l.k; });
  history = { hist: lanes[win].hist, base, win };
  raceRows(base, win); race(base, win);
  const s = $('scrub'); s.max = history.hist.length - 1; s.value = s.max; $('replay').hidden = history.hist.length < 2; step(false);
  draw(); charts();
}
function raceRows(base, lead) {
  const met = !results.get(chosen())?.fails.length;
  [...$('lanes').children].forEach((e, i) => {
    const l = lanes[i], h = l.hist.at(-1);
    e.classList.toggle('lead', i === lead); e.querySelector('path').setAttribute('d', outline(l.k, 0, 0, 100, 28));
    e.querySelector('span').textContent = l.all.length ? `${l.done ? 'Finished' : 'Searching'}, step ${l.all.at(-1)[0]}` : 'Waiting';
    if (h && base !== null) e.querySelector('strong').textContent = met ? `${f1(gainOf(h.f, base)).replace(/^−0\.0$/, '0.0')}%` : h.r.fails.length ? 'Misses' : 'Fits';
  });
}
function race(base, lead, mark) {
  if (base === null) return;
  const met = !results.get(chosen())?.fails.length, val = (f) => (met ? gainOf(f, base) : -Math.log10(1 + Math.max(f - lanes[lead].f, 0)));
  $('raceCap').textContent = met ? `Improvement on ${nameOf(chosen())}, % by step` : 'Closer to meeting your needs, by step';
  const s = lanes.map((l, i) => ({ n: l.name, c: i === lead ? '#e4511f' : '#9aa6ae', w: i === lead ? 3 : 2, p: l.all.map(([n, f]) => [n, val(f)]), top: i === lead })).filter((x) => x.p.length).sort((a, b) => a.top - b.top);
  const most = Math.max(10, ...s.flatMap((x) => x.p.map((p) => p[0]))), ys = s.flatMap((x) => x.p.map((p) => p[1]));
  chart($('race'), { series: s, x: { n: 'Step', d: 0, range: [0, most] }, y: { n: '', d: 1, range: [Math.min(0, ...ys) - 0.05, Math.max(met ? 1 : 0.05, ...ys) * 1.12], hide: !met }, ends: true, marks: mark ? [{ x: mark, n: '' }] : [], bare: true });
}
/* Replay: every better shape of the winner, on one slider */
let playing = 0;
function step(show = true) {
  if (!history) return halt();
  const s = $('scrub'), i = +s.value, h = history.hist[i];
  s.style.setProperty('--p', `${(i / Math.max(s.max, 1)) * 100}%`); $('at').textContent = `Step ${h.step} of ${history.hist.at(-1).step}`;
  if (!show) return;
  air.ref = results.get(chosen()).k; air.show(h.r.k, h.r.cruise.alpha, { mine: true, ms: 260 }); figures(h.r); race(history.base, history.win, h.step);
}
const halt = () => { clearInterval(playing); playing = 0; };
$('scrub').oninput = () => { halt(); step(); };
$('play').onclick = () => { if (playing) return halt(); const s = $('scrub'); if (s.value === s.max) s.value = 0; step(); playing = setInterval(() => { if (!history || +s.value >= +s.max) return halt(); s.value = +s.value + 1; step(); }, 300); };

/* ---- Words and figures ---- */
function tween(e, to, say) {
  const from = e.v ?? to; e.v = to; cancelAnimationFrame(e.raf);
  if (calm.matches || from === to || !Number.isFinite(from)) { e.textContent = say(to); return; }
  const t0 = performance.now(), go = (t) => { const q = Math.min(Math.max((t - t0) / 420, 0), 1), v = from + (to - from) * (1 - (1 - q) ** 3); e.textContent = say(v); if (q < 1) e.raf = requestAnimationFrame(go); };
  e.raf = requestAnimationFrame(go);
}
function legend(two) { $('keyB').hidden = !two; $('keyA').classList.toggle('old', two); $('keyA').lastElementChild.textContent = nameOf(chosen()); }
function draw() {
  const order = best(), good = order.filter((x) => !x.r.fails.length), a = results.get(chosen()), b = made && results.get('made');
  if (!a || running) return;
  $('go').disabled = !ranked; $('save').disabled = !ranked;
  $('go').textContent = made ? 'Tailor again' : 'Tailor this aerofoil';
  $('save').lastElementChild.textContent = b ? 'Download the new shape' : `Download ${nameOf(chosen())}`;
  const name = nameOf(chosen()), H = $('say'), S = $('sub'), lift = MISSIONS[u.mission].lift;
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
    S.textContent = a.fails.length ? `It ${missing(a)}. ${advice(a)}` : `It meets every need${pick ? '' : `, as do ${good.length - 1} others`}. Now see if a new shape can beat it.`;
  } else { H.textContent = 'No existing aerofoil meets every need'; S.textContent = `The closest, ${order[0].s.name}, ${missing(order[0].r)}. ${advice(order[0].r)} You can still try to tailor one.`; }
  const main = b || a; air.ref = b ? a.k : null; air.show(main.k, main.cruise.alpha, { mine: !!b }); legend(!!b); figures(); list(good.length); map();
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
let figs = null;
function figures(trial) {
  const a = results.get(chosen()), b = trial ?? (made && results.get('made'));
  if (!a) return;
  const F = [['Wing drag', (r) => r.cruise.D, 'N', 2, -1], ['Lift / drag', (r) => r.cruise.LD, '', 1, 1], ['Power at cruise', (r) => r.cruise.P, 'W', 1, -1], ['Stall speed', (r) => r.stall.V, 'm/s', 1, -1], ['Maximum lift', (r) => r.stall.CL, 'CL', 2, 1]];
  if (!figs) { $('figures').innerHTML = F.map(([n, , unit]) => `<div><dt>${n}</dt><dd><span></span>${unit && `<small>${unit}</small>`}</dd><dd class="was" style="display:contents"><p></p></dd></div>`).join(''); figs = [...$('figures').children].map((d) => [d.querySelector('span'), d.querySelector('p')]); }
  F.forEach(([, get, , n, dir], i) => {
    const x = get(a), y = b ? get(b) : x, c = (y / x - 1) * 100, [v, p] = figs[i];
    tween(v, y, (q) => q.toFixed(n));
    p.className = !b || Math.abs(c) < 0.05 ? '' : dir * c > 0 ? 'up' : 'down';
    p.textContent = !b ? '' : Math.abs(c) < 0.05 ? `Same as ${nameOf(chosen())}` : `${f1(Math.abs(c))}% ${c > 0 ? 'more' : 'less'} than ${x.toFixed(n)}`;
  });
  const m = b || a;
  $('small').textContent = `${f1(m.t * 100)}% thick, ${f1(m.t * u.root)} mm at the middle of the wing. Pitching moment Cm ${f1(m.cruise.cm, 3)}. The engine is ${f1(m.confidence * 100, 0)}% confident in this shape.`;
}

/* ---- Drawings ---- */
const outline = (k, X, Y, S, n = 60) => 'M' + coordinates(k, n).map(([x, y]) => `${(X + x * S).toFixed(1)} ${(Y - y * S).toFixed(1)}`).join('L') + 'Z';
function plan() {
  const { L, sky } = P, W = 320, s = W / u.span, r = u.root * s, t = u.tip * s, h = Math.max(r, t), y = (c) => h / 4 - c / 4;
  $('plan').innerHTML = `<svg viewBox="0 0 ${W} ${h.toFixed(1)}" role="img" aria-label="Wing from above"><path d="M0 ${y(t)}L${W / 2} ${y(r)}L${W} ${y(t)}V${y(t) + t}L${W / 2} ${y(r) + r}L0 ${y(t) + t}Z"/></svg><p>Area ${f1(L.area, L.area < 1 ? 3 : 2)} m², aspect ratio ${f1(L.ar)}, Reynolds number ${Math.round((sky.rho * u.speed * L.mean) / sky.mu / 1000).toLocaleString('en-GB')}k</p>${L.ar < 4.5 ? '<p class="miss">This wing is short for its chord, so the results are less accurate.</p>' : ''}`;
}
function list(good) {
  const all = best(), now = chosen(), met = all.filter((x) => !x.r.fails.length), top = (met[0] ?? all[0]).r.score;
  $('count').textContent = `${good} of ${all.length} meet every need`;
  const cut = (met.length ? met : all).slice(0, 6);
  cut.push(...all.filter((x) => !cut.includes(x) && (x.s.id === now || x.s.id.startsWith('own'))).slice(0, 3)); // Always in view
  $('top').innerHTML = cut.map(({ s, r }) => `<li><button type="button" data-id="${esc(s.id)}" aria-pressed="${s.id === now}"><svg viewBox="-1 -13 102 26" aria-hidden="true"><path d="${outline(r.k, 0, 0, 100, 24)}"/></svg><b>${esc(s.name)}</b><span>${r.fails.length ? 'Misses' : (100 * Math.exp(top - r.score)).toFixed(1)}</span></button></li>`).join('');
  $('list').tBodies[0].innerHTML = all.map(({ s, r }) => `<tr data-id="${esc(s.id)}" aria-selected="${s.id === now}"><td><button type="button">${esc(s.name)}</button>${s.id.startsWith('own') ? `<button type="button" class="drop" aria-label="Remove ${esc(s.name)}">Remove</button>` : ''}</td><td>${(100 * Math.exp(top - r.score)).toFixed(1)}</td><td>${r.cruise.D.toFixed(2)} N</td><td>${f1(r.cruise.LD)}</td><td>${f1(r.stall.V)} m/s</td><td>${f1(r.t * 100)}%</td><td class="${r.fails.length ? 'miss' : 'met'}">${r.fails.length ? esc(missing(r)) : 'Met'}</td></tr>`).join('');
}
function choose(id) { if (!id || running) return; halt(); pick = id; if (made) { made = null; results.delete('made'); lines.delete('made'); history = null; $('run').hidden = true; } draw(); charts(); }
$('top').onclick = (e) => { const id = e.target.closest('button')?.dataset.id; choose(id); $('top').querySelector('[aria-pressed=true]')?.focus({ preventScroll: true }); };
$('list').tBodies[0].onclick = (e) => {
  const id = e.target.closest('tr')?.dataset.id;
  if (!e.target.closest('button') || running) return;
  if (!e.target.closest('.drop')) return choose(id);
  own = own.filter((s) => s.id !== id); results.delete(id); if (pick === id) pick = null; store(); draw(); charts();
};

/* ---- Map: every aerofoil as a dot ---- */
let M = null;
function mapStart() { M = null; $('map').innerHTML = ''; }
const mapY = (r) => 100 * Math.exp(M.top - r.points.reduce((s, p) => s + p.w * Math.log(p.D), 0)); // Drag alone, so that lift is not counted twice
function mapScale() {
  const all = [...results].map(([, r]) => r), drag = (r) => r.points.reduce((s, p) => s + p.w * Math.log(p.D), 0), v = all.map((r) => r.stall.V).sort((a, b) => a - b), q = (p) => v[Math.floor(p * (v.length - 1))];
  M = { top: Math.min(...all.filter((r) => r.miss < 0.02).map(drag)), W: $('map').clientWidth, H: $('map').clientHeight, x0: Math.min(q(0.01), u.stall) * 0.97, x1: Math.max(q(0.94), u.stall * 1.08) * 1.02 };
  const ys = all.map(mapY).sort((a, b) => a - b); M.y1 = 102.5; M.y0 = Math.min(ys[Math.floor(ys.length * 0.12)], 88) - 2;
  M.X = (x) => 40 + ((Math.min(Math.max(x, M.x0), M.x1) - M.x0) / (M.x1 - M.x0)) * (M.W - 56); M.Y = (y) => 12 + ((M.y1 - Math.min(Math.max(y, M.y0), M.y1)) / (M.y1 - M.y0)) * (M.H - 52);
}
const onMap = (r) => mapY(r) >= M.y0 && r.stall.V <= M.x1; // The rest are far worse, and stay in the table
const dot = (id, r, cls = '') => { const bad = r.fails.length, on = id === chosen(); return `<circle class="${cls}" data-id="${esc(id)}" cx="${M.X(r.stall.V).toFixed(1)}" cy="${M.Y(mapY(r)).toFixed(1)}" r="${on ? 8 : bad ? 4.5 : 6}" fill="${on ? '#171c20' : bad ? '#f6f7f7' : '#6f7f8a'}" stroke="${bad && !on ? '#a3aeb5' : '#f6f7f7'}" stroke-width="${bad && !on ? 1.5 : 2}"/>`; };
function map(partial) {
  if (!results.size) return;
  mapScale(); const { X, Y, W, H } = M, ids = [...results.keys()].filter((id) => id !== 'made' && onMap(results.get(id))).sort((a, b) => results.get(b).fails.length - results.get(a).fails.length || (a === chosen()) - (b === chosen()));
  const step = M.x1 - M.x0 > 12 ? 5 : M.x1 - M.x0 > 5 ? 2 : 1, xs = [], a = results.get(chosen());
  for (let v = Math.ceil(M.x0 / step) * step; v < M.x1; v += step) xs.push(v);
  $('map').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Aerofoils by stall speed and drag"><rect x="40" y="12" width="${X(u.stall) - 40}" height="${H - 52}" fill="#e8eef2" stroke="none" rx="6"/>
    <text x="${X(u.stall) - 8}" y="${H - 50}" text-anchor="end">Within your stall limit</text>
    ${(M.y0 < 70 ? [20, 40, 60, 80, 100] : [70, 75, 80, 85, 90, 95, 100]).filter((v) => v > M.y0).map((v) => `<path d="M40 ${Y(v)}H${W - 16}" stroke="#171c2014"/><text x="32" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    ${xs.map((v) => `<text x="${X(v)}" y="${H - 20}" text-anchor="middle">${v}</text>`).join('')}<text x="${W - 16}" y="${H - 2}" text-anchor="end">Stall speed, m/s</text>
    ${ids.map((id) => dot(id, results.get(id), partial ? 'in' : '')).join('')}<g id="mk"></g>${a && !partial ? tag(a, nameOf(chosen()), made ? 1 : 0) : ''}</svg>`;
  mapMade();
}
const side = (x) => x < M.W * 0.75 && !(x < M.X(u.stall) && x > M.X(u.stall) - 76); // Which way a name reads, clear of the limit
const tag = (r, n, low) => { const x = M.X(r.stall.V), right = side(x); return `<text class="on" x="${x + (right ? 14 : -14)}" y="${M.Y(mapY(r)) + (low ? 18 : 4)}" text-anchor="${right ? 'start' : 'end'}" style="paint-order:stroke;stroke:#f6f7f7;stroke-width:4px;pointer-events:none">${esc(n)}</text>`; };
function mapMade() { const g = $('mk'), r = made && results.get('made'); if (!g || !M) return; if (!r) { g.innerHTML = ''; return; } const right = side(M.X(r.stall.V)); g.innerHTML = `<circle cx="${M.X(r.stall.V)}" cy="${M.Y(mapY(r))}" r="9" fill="#e4511f" stroke="#f6f7f7" stroke-width="2"/><text class="on" x="${M.X(r.stall.V) + (right ? 14 : -14)}" y="${M.Y(mapY(r)) - 8}" text-anchor="${right ? 'start' : 'end'}" style="paint-order:stroke;stroke:#f6f7f7;stroke-width:4px;pointer-events:none">Tailored</text>`; }
let mapped = 0;
function mapDot() { const t = performance.now(); if (results.size > 12 && t - mapped > 260) { mapped = t; map(true); } }
$('map').onclick = (e) => { const id = nearest(e); if (id) choose(id); };
function nearest(e) {
  if (!M) return null;
  const b = $('map').getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; let id = null, d = 18;
  for (const [i, r] of results) if (i !== 'made' && onMap(r)) { const q = Math.hypot(M.X(r.stall.V) - x, M.Y(mapY(r)) - y); if (q < d) { d = q; id = i; } }
  return id;
}
$('map').onpointermove = (e) => {
  const id = nearest(e), host = $('map'); let tip = host.querySelector('.tip');
  if (!id) { tip?.remove(); return; }
  const r = results.get(id), x = M.X(r.stall.V);
  if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; host.append(tip); }
  tip.textContent = `${nameOf(id)}\n${r.cruise.D.toFixed(2)} N drag, stalls at ${f1(r.stall.V)} m/s\n${r.fails.length ? missing(r)[0].toUpperCase() + missing(r).slice(1) : 'Meets every need'}`;
  tip.style.top = `${Math.max(M.Y(mapY(r)) - 86, 0)}px`; tip.style.left = `${Math.min(Math.max(x - 90, 0), M.W - 230)}px`;
};
$('map').onpointerleave = () => $('map').querySelector('.tip')?.remove();

/* ---- Charts ---- */
function chart(host, { series, x, y, marks = [], zero, ends, bare }) {
  const W = host.clientWidth || 320, H = host.clientHeight || 280, m = { l: y.hide ? 8 : 40, r: ends ? 104 : 12, t: bare ? 12 : 30, b: 40 }, pts = series.flatMap((s) => s.p);
  if (!pts.length) { host.innerHTML = ''; return; }
  const range = (v, z) => { let a = Math.min(...v), b = Math.max(...v); if (z) a = Math.min(a, 0); const d = (b - a || 1) * 0.06; return [z && a === 0 ? 0 : a - d, b + d]; };
  const [x0, x1] = x.range ?? range(pts.map((p) => p[0])), [y0, y1] = y.range ?? range(pts.map((p) => p[1]), zero);
  const X = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r), Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  const ticks = (a, b, n) => { const q = (b - a) / n, e = 10 ** Math.floor(Math.log10(q)), s = [1, 2, 5, 10].find((v) => v * e >= q) * e, out = []; for (let v = Math.ceil(a / s) * s; v <= b + 1e-9; v += s) out.push([v, Math.max(0, -Math.floor(Math.log10(s) + 1e-9))]); return out; };
  const line = (p) => 'M' + p.map(([a, b]) => `${X(a).toFixed(1)} ${Y(b).toFixed(1)}`).join('L');
  let lx = m.l; const at = series.map((s) => Y(s.p.at(-1)[1])), order = at.map((_, i) => i).sort((a, b) => at[a] - at[b]);
  order.forEach((i, n) => { if (n) at[i] = Math.max(at[i], at[order[n - 1]] + 17); });
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(series.map((s) => s.n).join(' and '))}">
    ${y.hide ? '' : ticks(y0, y1, bare ? 3 : 4).map(([v, d]) => `<path d="M${m.l} ${Y(v)}H${W - m.r}" stroke="#171c2014"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">${v.toFixed(d).replace('-', '−')}</text>`).join('')}
    ${ticks(x0, x1, W < 360 ? 3 : 5).map(([v, d]) => `<text x="${X(v)}" y="${H - m.b + 18}" text-anchor="middle">${v.toFixed(d)}</text>`).join('')}
    <text x="${W - m.r}" y="${H - 3}" text-anchor="end">${x.n}</text>
    ${marks.filter((k) => k.x > x0 && k.x < x1).map((k) => `<path d="M${X(k.x)} ${m.t}V${H - m.b}" stroke="#667078" stroke-dasharray="3 4"/><text x="${X(k.x) + 6}" y="${H - m.b - 8}">${k.n}</text>`).join('')}
    ${series.map((s) => `<path d="${line(s.p)}" stroke="${s.c}" stroke-width="${s.w ?? (s.dash ? 1.8 : 2.5)}" ${s.dash ? 'stroke-dasharray="6 5"' : ''}/>${ends ? `<circle cx="${X(s.p.at(-1)[0])}" cy="${Y(s.p.at(-1)[1])}" r="4.5" fill="${s.c}" stroke="#fff" stroke-width="2"/>` : ''}`).join('')}
    ${series.map((s, i) => { if (ends) return `<text class="${s.top ? 'on' : ''}" x="${W - m.r + 12}" y="${at[i] + 4}">${esc(s.n.length > 13 ? s.n.slice(0, 12) + '…' : s.n)}</text>`; const t = `<path d="M${lx} 12h18" stroke="${s.c}" stroke-width="2.500" ${s.dash ? 'stroke-dasharray="6 5"' : ''}/><text x="${lx + 25}" y="16">${esc(s.n)}</text>`; lx += 44 + s.n.length * 7.2; return t; }).join('')}
    <path class="cross" stroke="#171c20" stroke-width="1" visibility="hidden"/></svg>`;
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
  const two = (get) => [{ n: nameOf(id), c: '#171c20', dash: !!b, p: get(a) }, ...(b ? [{ n: 'Tailored', c: '#e4511f', p: get(b) }] : [])];
  chart($('c1'), { series: two((c) => c.speed.map((p) => [p.V, p.D])), x: { n: 'Speed, m/s', d: 1 }, y: { n: 'Drag', d: 2 }, marks: [{ x: u.speed, n: 'cruise' }], zero: true });
  $('c2s').textContent = `Section Cl over Cd at Reynolds number ${Math.round(a.Re / 1000).toLocaleString('en-GB')}k`;
  const low = (c) => c.polar.filter((p) => p.cl > -0.4);
  const cap = Math.min(...[a, b].filter(Boolean).map((c) => Math.min(...c.polar.map((p) => p.cd)))) * 5;
  chart($('c2'), { series: two((c) => low(c).filter((p) => p.cd < cap).map((p) => [p.cd, p.cl])), x: { n: 'Cd', d: 4, along: 1 }, y: { n: 'Cl', d: 2 } });
  const s = b ?? a, who = b ? 'Tailored' : nameOf(id);
  chart($('c3'), { series: [{ n: 'Limit', c: '#667078', dash: true, p: s.span.map((p) => [p.e * 100, p.max]) }, { n: who, c: b ? '#e4511f' : '#171c20', p: s.span.map((p) => [p.e * 100, p.cl]) }], x: { n: 'Half span, %', d: 0, range: [0, 100] }, y: { n: 'Cl', d: 2 }, marks: [{ x: Math.max(s.r.stall.where * 100, 0.5), n: 'stalls here' }], zero: true });
}
let width = innerWidth, late = 0;
addEventListener('resize', () => { if (innerWidth === width) return; width = innerWidth; hideSlide(); clearTimeout(late); late = setTimeout(() => { paint(); if (ranked) map(); if (history) race(history.base, history.win); }, 120); });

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
