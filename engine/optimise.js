// The search for a better section. A small, fast network steers it. A larger network judges every
// step and picks the winner, so a shape that only exploits an error of the first one is not kept.
import { analyse } from './wing.js';
import { constrain, thicknessAt } from './shape.js';

const N = 17, STEP = 1e-4;
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const wiggle = (k) => { let s = 0; for (const i of [1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14]) s += (k[i - 1] - 2 * k[i] + k[i + 1]) ** 2; return s; };
const REAR = [[0.75, 0.033], [0.9, 0.0125]]; // [x, thickness]: enough depth for a real trailing edge
const over = (x) => Math.max(0, x);

/** The score plus a price for each need that is not met */
export function cost(r, P, start) {
  const { u } = P;
  let f = r.score;
  f += 2500 * over(r.stall.V / (u.stall * 0.996) - 1) ** 2;
  f += 400 * over(((u.thick + 0.05) / 100 / r.t) - 1) ** 2;
  f += 1.2e4 * over(-r.cruise.cm - u.moment + 0.0015) ** 2;
  f += 200 * r.miss ** 2;
  for (const p of r.points) f += 12 * over(0.92 - p.confidence) ** 2;
  for (const [x, t] of REAR) f += 120 * over(1 - thicknessAt(r.k, x) / Math.min(t, thicknessAt(start, x))) ** 2;
  return f + 0.4 * over(wiggle(r.k) / (wiggle(start) + 0.05) - 1);
}

/**
 * Yields {steps, now, best} after each step and null in between, so that the caller can stop it.
 * `now` is the shape of the search, `best` the best one so far by the large network.
 */
export function* optimise(small, large, start, P, maxSteps = 45) {
  const memory = {};
  const evaluate = (x) => { const r = analyse(small, [...x, start[17]], P, memory); return cost(r, P, start); };
  const judge = (k) => { const r = analyse(large, k, P); return { r, f: cost(r, P, start) }; };
  let best = judge(start), x = start.slice(0, N), f = evaluate(x), H = null, g = null, idle = 0;
  const gradient = function* () {
    f = evaluate(x);
    const out = [];
    for (let i = 0; i < N; i++) { const y = [...x]; y[i] += STEP; out.push((evaluate(y) - f) / STEP); yield null; }
    return out;
  };
  yield { step: 0, now: best.r, best: best.r, f: best.f };
  for (let step = 1; step <= maxSteps; step++) {
    g ??= yield* gradient();
    H ??= Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => (i === j ? 0.004 : 0)));
    let d = H.map((row) => -dot(row, g));
    if (dot(d, g) >= 0) { H = null; d = g.map((v) => -0.004 * v); }
    let s = Math.min(1, 0.03 / Math.max(...d.map(Math.abs))), y = null, fy = 0;
    for (let j = 0; j < 9; j++, s *= 0.45) {
      const t = constrain([...x.map((v, i) => v + s * d[i]), start[17]], start).slice(0, N);
      fy = evaluate(t);
      yield null;
      if (fy < f + 1e-4 * s * dot(d, g)) { y = t; break; }
    }
    if (!y) { if (!H || ++idle > 1) break; H = null; continue; }
    const dx = y.map((v, i) => v - x[i]), fall = f - fy, old = g;
    x = y; f = fy;
    const j = judge([...x, start[17]]);
    if (j.f < best.f) best = j;
    yield { step, now: j.r, best: best.r, f: best.f };
    idle = fall < 1e-4 ? idle + 1 : 0;
    if (idle > 4) break;
    g = yield* gradient();
    const dg = g.map((v, i) => v - old[i]), sy = dot(dx, dg);
    if (H && sy > 1e-10) {
      const Hy = H.map((row) => dot(row, dg)), yHy = dot(dg, Hy);
      for (let i = 0; i < N; i++) for (let q = 0; q < N; q++) H[i][q] += ((1 + yHy / sy) * dx[i] * dx[q] - dx[i] * Hy[q] - Hy[i] * dx[q]) / sy;
    }
  }
  return best;
}
