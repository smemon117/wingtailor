// Aerofoil shapes. A shape `k` is NeuralFoil's 18 Kulfan numbers: 8 weights of the upper side,
// 8 of the lower side, the leading-edge weight and the trailing-edge thickness (in chords).

const BINOMIAL = [1, 7, 21, 35, 35, 21, 7, 1];
const bern = (i, x) => BINOMIAL[i] * x ** i * (1 - x) ** (7 - i);
const cls = (x) => Math.sqrt(x) * (1 - x);

/** Height of one side at x. Side 0 is the upper one. */
export function surfaceY(k, side, x) {
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += k[8 * side + i] * bern(i, x);
  return cls(x) * sum + k[16] * x * (1 - x) ** 8.5 + ((side ? -1 : 1) * k[17] * x) / 2;
}
export const thicknessAt = (k, x) => surfaceY(k, 0, x) - surfaceY(k, 1, x);

const XS = Array.from({ length: 41 }, (_, i) => 0.1 + i * 0.0125); // Where the thickest point can be
/** Largest thickness and where it is */
export function maxThickness(k) {
  let t = 0, x = 0;
  for (const s of XS) { const h = thicknessAt(k, s); if (h > t) { t = h; x = s; } }
  return { t, x };
}
export function maxCamber(k) {
  let c = 0, x = 0;
  for (let i = 1; i < 40; i++) { const s = i / 40, m = (surfaceY(k, 0, s) + surfaceY(k, 1, s)) / 2; if (Math.abs(m) > Math.abs(c)) { c = m; x = s; } }
  return { c, x };
}

/** Points from the upper trailing edge around the nose to the lower one, closer together at both ends */
export function coordinates(k, n = 80) {
  const x = Array.from({ length: n + 1 }, (_, i) => (1 - Math.cos((Math.PI * i) / n)) / 2);
  return [...x.map((v) => [v, surfaceY(k, 0, v)]).reverse(), ...x.slice(1).map((v) => [v, surfaceY(k, 1, v)])];
}
export const datFile = (name, k) =>
  `${name}\n${coordinates(k).map(([x, y]) => `${x.toFixed(6).padStart(9)} ${y.toFixed(6).padStart(10)}`).join('\n')}\n`;

/** NACA 4-digit section as points */
export function naca4(code) {
  const m = +code[0] / 100, p = +code[1] / 10, t = +code.slice(2) / 100, up = [], low = [];
  for (let i = 0; i <= 80; i++) {
    const x = (1 - Math.cos((Math.PI * i) / 80)) / 2;
    const h = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x ** 2 + 0.2843 * x ** 3 - 0.1015 * x ** 4);
    const front = x < p;
    const y = m && p ? (front ? (m / p ** 2) * (2 * p * x - x * x) : (m / (1 - p) ** 2) * (1 - 2 * p + 2 * p * x - x * x)) : 0;
    const a = Math.atan(m && p ? ((front ? 2 * m / p ** 2 : 2 * m / (1 - p) ** 2) * (p - x)) : 0);
    up.push([x - h * Math.sin(a), y + h * Math.cos(a)]);
    low.push([x + h * Math.sin(a), y - h * Math.cos(a)]);
  }
  return [...up.reverse(), ...low.slice(1)];
}

/** Read a .dat file, Selig order (around the section) or Lednicer order (upper side, then lower side) */
export function parseDat(text) {
  const rows = [];
  let title = '';
  for (const line of text.split(/\r?\n/)) {
    const v = line.trim().split(/[\s,;]+/).map(Number);
    if (v.length === 2 && v.every(Number.isFinite)) rows.push(v);
    else if (!rows.length && line.trim() && !title) title = line.trim();
  }
  let points = rows;
  const [a, b] = rows[0] ?? [];
  if (a > 1.5 && b > 1.5 && Math.round(a) + Math.round(b) === rows.length - 1) { // Lednicer: first the two counts
    const n = Math.round(a);
    points = [...rows.slice(1, n + 1).reverse(), ...rows.slice(n + 2)];
  }
  if (points.length < 15) throw new Error('This file has fewer than 15 coordinate points.');
  return { title, points };
}

/** Solve a dense linear system in place (partial pivoting). `B` holds one or more right-hand sides per row. */
export function solve(A, B) {
  const n = A.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (!f) continue;
      for (let j = c; j < n; j++) A[r][j] -= f * A[c][j];
      B[r] = B[r].map((v, j) => v - f * B[c][j]);
    }
  }
  for (let c = n - 1; c >= 0; c--) {
    B[c] = B[c].map((v, j) => { for (let i = c + 1; i < n; i++) v -= A[c][i] * B[i][j]; return v / A[c][c]; });
  }
  return B;
}

/** The 18 numbers nearest to a section given as points. Returns the largest miss too, in chords. */
export function fit(points) {
  let p = points.map(([x, y]) => [x, y]);
  if (p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * y; }, 0) < 0) p.reverse();
  const e = p.at(-1), tx = (p[0][0] + e[0]) / 2, ty = (p[0][1] + e[1]) / 2;
  let nose = 0, far = 0;
  p.forEach(([x, y], i) => { const d = Math.hypot(x - tx, y - ty); if (d > far) { far = d; nose = i; } });
  if (!(far > 0) || nose < 4 || nose > p.length - 5) throw new Error('The points must run around the aerofoil, from trailing edge to trailing edge.');
  if (Math.hypot(p[0][0] - e[0], p[0][1] - e[1]) > 0.06 * far) throw new Error('The first and last points are far apart, so the outline is not complete.');
  // The leading edge mostly lies between two points. As NeuralFoil does, follow parabolas through the
  // farthest point and its neighbours, and go back towards that point only if the errors say so.
  const raw = p, far2 = ([x, y]) => (x - tx) ** 2 + (y - ty) ** 2, B0 = raw[nose];
  const [A1, B1, C1] = [raw[nose - 1], B0, raw[nose + 1]].map((q) => [...q, far2(q)]);
  const s1 = B1.map((v, i) => v - A1[i]), s2 = C1.map((v, i) => v - B1[i]);
  const a1 = Math.sqrt(s1[0] ** 2 + s1[1] ** 2 + 1e-12 * B1[2]), b1 = Math.sqrt(s2[0] ** 2 + s2[1] ** 2 + 1e-12 * B1[2]);
  const before = s1.map((v) => v / a1), after = s2.map((v) => v / b1), bend = before.map((v, i) => v - after[i]);
  let slide = (before[2] * b1 + after[2] * a1) / (2 * (bend[2] + 1e-30));
  slide *= Math.min(Math.max(2 + 2 * (before[0] * after[0] + before[1] * after[1]), 0), 1) ** 2;
  const match = (d) => {
    const [lx, ly] = [0, 1].map((i) => B0[i] + (d * (before[i] * b1 + after[i] * a1 - d * bend[i])) / (a1 + b1));
    const chord = Math.hypot(tx - lx, ty - ly), c = (tx - lx) / chord, s = (ty - ly) / chord;
    const rows = raw.map(([x, y], i) => {
      const u = ((x - lx) * c + (y - ly) * s) / chord, v = ((y - ly) * c - (x - lx) * s) / chord;
      const X = Math.min(Math.max(u, 0), 1), side = i > (d < 0 ? nose - 1 : nose) ? 1 : 0, r = new Array(18).fill(0);
      for (let j = 0; j < 8; j++) r[8 * side + j] = cls(X) * bern(j, X);
      r[16] = X * (1 - X) ** 8.5; r[17] = ((side ? -1 : 1) * X) / 2;
      return [r, v];
    });
    const least = (n) => {
      const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => rows.reduce((q, [r]) => q + r[i] * r[j], i === j ? 1e-7 : 0)));
      return solve(A, Array.from({ length: n }, (_, i) => [rows.reduce((q, [r, y]) => q + r[i] * y, 0)])).map((v) => v[0]);
    };
    let k = least(18);
    if (k[17] < 0) k = [...least(17), 0];
    const e = rows.map(([r, y]) => r.reduce((q, v, i) => q + v * k[i], 0) - y);
    return { k, e, miss: Math.max(...e.map(Math.abs)) };
  };
  const near = match(0), best = match(slide), sum = (f) => raw.reduce((q, _, i) => q + f(i), 0);
  const change = best.e.map((v, i) => v - near.e[i]), slope = sum((i) => best.e[i] * change[i]), curve = sum((i) => change[i] ** 2) + 1e-20;
  const least2 = sum((i) => best.e[i] ** 2) - slope ** 2 / curve, spare = Math.max(raw.length - 21, 0);
  const cut = Math.min(Math.max((slope * spare) / (curve * spare + least2 / 0.02 ** 2 + 1e-20), 0), 1);
  best.k = best.k.map((v, i) => v + cut * (near.k[i] - v));
  if (!best.k.every(Number.isFinite) || best.miss > 0.02) throw new Error('This outline could not be matched. Check that it is a single aerofoil.');
  return { k: best.k, miss: best.miss };
}

/* The shapes the search may visit, from NeuralFoil's website/live/design.js (MIT, Peter Sharpe): the
   weights stay within the training data, and the thickness is cls(x) T(x) with T between two limits. */
const MIN = [0.05, -0.27, -0.29, -0.6, -0.51, -0.8, -0.35, -0.59, -0.38, -0.56, -0.68, -0.85, -1.04, -0.92, -0.75, -0.7];
const MAX = [0.46, 0.67, 0.8, 0.95, 1.1, 1.08, 0.87, 0.9, -0.05, 0.34, 0.55, 0.77, 0.78, 0.99, 0.56, 0.82];
const ROWS = Array.from({ length: 21 }, (_, q) => BINOMIAL.map((_, i) => bern(i, q / 20)));
const NORM = ROWS.map((r) => 2 * r.reduce((s, v) => s + v * v, 0));
const T = (k, row) => row.reduce((s, b, i) => s + b * (k[i] - k[i + 8]), 0);

/** The nearest allowed shape, with the limits widened to include `around` (Hildreth's method) */
export function constrain(k, around) {
  const out = [...k];
  const lo = MIN.map((v, i) => Math.min(v, around[i])), hi = MAX.map((v, i) => Math.max(v, around[i]));
  const tLo = ROWS.map((r) => Math.min(0.06, T(around, r))), tHi = ROWS.map((r) => Math.max(0.9, T(around, r)));
  const mw = new Array(16).fill(0), mt = new Array(21).fill(0);
  for (let sweep = 0; sweep < 200; sweep++) {
    let moved = 0;
    ROWS.forEach((r, q) => {
      const free = T(out, r) - mt[q] * NORM[q];
      const next = (Math.min(Math.max(free, tLo[q]), tHi[q]) - free) / NORM[q], step = next - mt[q];
      mt[q] = next; moved = Math.max(moved, Math.abs(step));
      for (let i = 0; i < 8; i++) { out[i] += step * r[i]; out[i + 8] -= step * r[i]; }
    });
    for (let i = 0; i < 16; i++) {
      const free = out[i] - mw[i], next = Math.min(Math.max(free, lo[i]), hi[i]);
      moved = Math.max(moved, Math.abs(next - out[i]));
      out[i] = next; mw[i] = next - free;
    }
    if (moved < 1e-8) break;
  }
  return out;
}
