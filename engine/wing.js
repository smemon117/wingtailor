// A straight tapered wing with one aerofoil: lifting line for the load and the induced drag,
// NeuralFoil for the drag, stall and pitching moment of each section. SI units, angles in degrees.
import { getAero } from './neuralfoil.js';
import { maxCamber, maxThickness, solve } from './shape.js';

export const G = 9.80665;
const SLOPE = 5.9; // Lift slope of a section per radian, for the load only. The same for all of them.
const TERMS = 14;

/** Standard atmosphere up to 11 km */
export function air(h) {
  const T = 288.15 - 0.0065 * h, p = 101325 * (T / 288.15) ** 5.25588;
  return { rho: p / (287.053 * T), mu: (1.458e-6 * T ** 1.5) / (T + 110.4), a: Math.sqrt(1.4 * 287.053 * T) };
}

/** Load of the wing. `at(CL)` gives cl along the span and the induced drag. */
export function lifting({ span, root, tip, twist }) {
  const area = (span * (root + tip)) / 2, ar = span ** 2 / area;
  const chord = (e) => root + (tip - root) * e; // e: 0 at the middle, 1 at the tip
  const ns = Array.from({ length: TERMS }, (_, i) => 2 * i + 1);
  const A = [], B = [];
  for (let j = 1; j <= TERMS; j++) {
    const th = (j * Math.PI) / (2 * TERMS), e = Math.cos(th);
    A.push(ns.map((n) => Math.sin(n * th) * ((4 * span) / (chord(e) * SLOPE) + n / Math.sin(th))));
    B.push([1, (-twist * e * Math.PI) / 180]); // Unit angle, and the twist: `twist` degrees less at the tip
  }
  const X = solve(A, B), unit = X.map((v) => v[0] / (Math.PI * ar * X[0][0])); // Load at CL = 1
  const basic = X.map((v) => v[1] - (X[0][1] / X[0][0]) * v[0]); // Load at CL = 0, from the twist
  const cl = (f, e) => { const th = Math.acos(Math.min(e, 0.9999)); return ((4 * span) / chord(e)) * f.reduce((s, a, i) => s + a * Math.sin(ns[i] * th), 0); };
  return {
    area, ar, chord, mean: (2 / 3) * root * (1 + tip / root + (tip / root) ** 2) / (1 + tip / root),
    add: (e) => cl(unit, e), base: (e) => cl(basic, e),
    induced: (CL) => Math.PI * ar * unit.reduce((s, a, i) => s + ns[i] * (CL * a + basic[i]) ** 2, 0),
  };
}

export const FINISH = {
  smooth: { name: 'Smooth, moulded', o: { nCrit: 9 } },
  normal: { name: 'Typical build', o: { nCrit: 6 } },
  rough: { name: 'Rough or dirty', o: { nCrit: 5, xtrUpper: 0.05, xtrLower: 0.05 } },
};

/** What each mission rewards: drag at several speeds (v, as a part of cruise) and load factors (n), and maximum lift */
export const MISSIONS = {
  surveillance: {
    name: 'Surveillance', aim: 'Least drag around loiter speed, for the longest flight',
    at: [{ v: 0.85, n: 1, w: 0.3 }, { v: 1, n: 1, w: 0.5 }, { v: 1.15, n: 1, w: 0.2 }], lift: 0,
    start: { mass: 2.5, speed: 15, stall: 10, span: 1800, root: 240, tip: 160 },
  },
  mapping: {
    name: 'Mapping', aim: 'Low drag over a wide range of speeds, for legs with and against the wind',
    at: [{ v: 0.8, n: 1, w: 0.3 }, { v: 1, n: 1, w: 0.4 }, { v: 1.25, n: 1, w: 0.3 }], lift: 0,
    start: { mass: 3, speed: 16, stall: 10, span: 2000, root: 250, tip: 180 },
  },
  cargo: {
    name: 'Cargo', aim: 'High maximum lift first, then low cruise drag',
    at: [{ v: 0.8, n: 1, w: 0.25 }, { v: 0.9, n: 1, w: 0.2 }, { v: 1, n: 1, w: 0.35 }, { v: 1.1, n: 1, w: 0.2 }], lift: 0.6,
    start: { mass: 6, speed: 17, stall: 10.5, span: 2400, root: 340, tip: 260 },
  },
  racing: {
    name: 'Racing', aim: 'Least drag at high speed and in 3 g turns',
    at: [{ v: 1, n: 1, w: 0.45 }, { v: 1.15, n: 1, w: 0.25 }, { v: 1, n: 3, w: 0.3 }], lift: 0,
    start: { mass: 1.5, speed: 30, stall: 14, span: 1000, root: 180, tip: 110 },
  },
  general: {
    name: 'General use', aim: 'A balance of low drag and gentle flying',
    at: [{ v: 0.8, n: 1, w: 0.3 }, { v: 1, n: 1, w: 0.5 }, { v: 1.2, n: 1, w: 0.2 }], lift: 0.2,
    start: { mass: 2.5, speed: 15, stall: 10, span: 1700, root: 240, tip: 180 },
  },
};

/** Turn the user's needs (mm, kg, m/s, %) into one problem that every section is judged by */
export function problem(u) {
  const wing = { span: u.span / 1000, root: u.root / 1000, tip: u.tip / 1000, twist: u.twist };
  const L = lifting(wing), sky = air(u.altitude), m = MISSIONS[u.mission];
  // Gauss points over the half span: four sections give the profile drag
  const gauss = [[0.0694318442, 0.1739274226], [0.3300094782, 0.3260725774], [0.6699905218, 0.3260725774], [0.9305681558, 0.1739274226]];
  const stations = gauss.map(([e, w]) => ({ e, chord: L.chord(e), w: (w * L.chord(e) * wing.span) / L.area, add: L.add(e), base: L.base(e) }));
  const span = Array.from({ length: 25 }, (_, i) => i / 25).map((e) => ({ e, chord: L.chord(e), add: L.add(e), base: L.base(e) }));
  const weight = u.mass * G;
  const CLat = (V, n = 1) => (2 * n * weight) / (sky.rho * V * V * L.area);
  return { u, m, wing, L, sky, stations, span, weight, CLat, finish: FINISH[u.finish].o, te: u.te / 1000 / L.mean };
}

/** Every section gets at least the trailing edge that the user can build */
export const buildable = (P, k) => [...k.slice(0, 17), Math.max(k[17], P.te)];

/** The section at a wanted lift: secant steps on the angle */
export function atLift(model, k, cl, Re, o, guess) {
  let a = guess ?? (cl - 0.3) / 0.105, s = getAero(model, k, a, Re, o), slope = 0.105;
  for (let i = 0; i < 7 && Math.abs(s.CL - cl) > 2e-4; i++) {
    const next = Math.min(Math.max(a + Math.min(Math.max((cl - s.CL) / slope, -4), 4), -12), 17);
    if (next === a) break;
    const t = getAero(model, k, next, Re, o);
    slope = Math.min(Math.max((t.CL - s.CL) / (next - a), 0.05), 0.2);
    a = next; s = t;
  }
  s.alpha = a; s.miss = Math.abs(s.CL - cl);
  return s;
}

/** Highest lift of a section: a parabola through the best of a sweep */
export function clMax(model, k, Re, o) {
  const c = [];
  let best = 0;
  for (let i = 0; i < 9; i++) {
    c.push(getAero(model, k, 4 + 2 * i, Re, o).CL);
    if (c[i] > c[best]) best = i;
    if (i > best + 2) break;
  }
  if (best === 0 || best === c.length - 1) return { cl: c[best], alpha: 4 + 2 * best };
  const [a, b, d] = [c[best - 1], c[best], c[best + 1]], q = a - 2 * b + d, x = q < 0 ? (a - d) / (2 * q) : 0;
  return { cl: b - ((a - d) * x) / 4, alpha: 4 + 2 * (best + x) };
}

/** Where along the span the wing stalls first, its maximum lift, and the stall speed */
export function stall(model, k, P) {
  const { L, sky, finish, u, wing } = P, V0 = u.stall;
  const Re = (c, V) => (sky.rho * V * c) / sky.mu;
  const o = { ...finish, mach: V0 / sky.a };
  const root = clMax(model, k, Re(wing.root, V0), o);
  const other = clMax(model, k, Re(wing.root, V0) * 0.6, o).cl; // Second Reynolds number, for the trend
  const power = Math.log(root.cl / other) / Math.log(1 / 0.6);
  const limit = (chord, V) => root.cl * ((chord * V) / (wing.root * V0)) ** power;
  let V = V0, CL = 1, where = 0;
  for (let i = 0; i < 12; i++) {
    CL = Infinity;
    for (const s of P.span) { const c = (limit(s.chord, V) - s.base) / s.add; if (c < CL) { CL = c; where = s.e; } }
    V = Math.sqrt((2 * P.weight) / (sky.rho * L.area * Math.max(CL, 0.05)));
  }
  return { V, CL, where, limit, alpha: root.alpha };
}

/** The wing in level flight at speed V, or in a turn with load factor n */
export function fly(model, k, P, V, n = 1, guesses = []) {
  const { sky, L, finish } = P, CL = P.CLat(V, n), o = { ...finish, mach: V / sky.a };
  let cdp = 0, cm = 0, confidence = 1, miss = 0;
  P.stations.forEach((s, i) => {
    const a = atLift(model, k, s.base + s.add * CL, (sky.rho * V * s.chord) / sky.mu, o, guesses[i]);
    guesses[i] = a.alpha;
    cdp += s.w * a.CD; cm += s.w * a.CM;
    confidence = Math.min(confidence, a.confidence); miss = Math.max(miss, a.miss);
  });
  const cdi = L.induced(CL), q = 0.5 * sky.rho * V * V * L.area;
  return { V, n, CL, cdp, cdi, cm, confidence, miss, D: q * (cdp + cdi), P: q * (cdp + cdi) * V, LD: CL / (cdp + cdi), alpha: guesses[1] };
}

/** Everything the app shows about one section on this wing. Lower `score` is better. */
export function analyse(model, k0, P, memory = {}) {
  const k = buildable(P, k0), { u, m } = P;
  const points = m.at.map((c, i) => ({ ...fly(model, k, P, c.v * u.speed, c.n, (memory[i] ??= [])), w: c.w }));
  const st = stall(model, k, P), { t, x } = maxThickness(k);
  const cruise = points[m.at.findIndex((c) => c.v === 1 && c.n === 1)];
  const score = points.reduce((s, p) => s + p.w * Math.log(p.D), 0) - m.lift * Math.log(Math.max(st.CL, 0.05));
  const confidence = Math.min(...points.map((p) => p.confidence)), miss = Math.max(...points.map((p) => p.miss));
  const fails = [];
  if (st.V > u.stall * 1.0005) fails.push('stall');
  if (t * 100 < u.thick - 0.02) fails.push('thickness');
  if (-cruise.cm > u.moment + 0.0005) fails.push('moment');
  if (miss > 0.02) fails.push('lift');
  if (confidence < 0.7) fails.push('confidence');
  return { k, score, cruise, points, stall: { V: st.V, CL: st.CL, where: st.where }, t, tx: x, camber: maxCamber(k).c, confidence, miss, fails };
}
