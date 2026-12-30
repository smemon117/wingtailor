// The air around the section: a source and vortex panel method (Hess and Smith), and particles that
// ride on it. Ideal flow, solved again for every shape that is shown. It is a picture, and gives no results.
import { coordinates } from './engine/shape.js';

const N = 72, SHADES = ['#c3ced6', '#abbfce', '#8fb0cb', '#6d9dc9', '#4888c8', '#2572c6', '#0d5bbd', '#0548a0'];
const still = matchMedia('(prefers-reduced-motion: reduce)');

function solveFlow(k, alpha) {
  const c = Math.cos((alpha * Math.PI) / 180), s = Math.sin((alpha * Math.PI) / 180);
  const p = coordinates([...k.slice(0, 17), 0], N / 2).map(([x, y]) => [(x - 0.4) * c + y * s, -(x - 0.4) * s + y * c]);
  const X = new Float64Array(N), Y = new Float64Array(N), tx = new Float64Array(N), ty = new Float64Array(N), len = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const dx = p[i + 1][0] - p[i][0], dy = p[i + 1][1] - p[i][1];
    len[i] = Math.hypot(dx, dy); X[i] = p[i][0]; Y[i] = p[i][1]; tx[i] = dx / len[i]; ty[i] = dy / len[i];
  }
  const M = N + 1, A = Array.from({ length: M }, () => new Float64Array(M + 1)), last = A[N];
  for (let i = 0; i < N; i++) {
    const mx = X[i] + (tx[i] * len[i]) / 2, my = Y[i] + (ty[i] * len[i]) / 2, ends = i === 0 || i === N - 1;
    for (let j = 0; j < N; j++) {
      let a = 0, b = -0.5;
      if (i !== j) {
        const rx = mx - X[j], ry = my - Y[j], u = rx * tx[j] + ry * ty[j], v = -rx * ty[j] + ry * tx[j], w = u - len[j];
        a = Math.log((u * u + v * v) / (w * w + v * v)) / (4 * Math.PI);
        b = Math.atan2(v * len[j], u * w + v * v) / (2 * Math.PI);
      }
      const U = a * tx[j] - b * ty[j], V = a * ty[j] + b * tx[j]; // Of a unit source. The vortex is this turned by 90 degrees.
      A[i][j] = U * ty[i] - V * tx[i];
      A[i][N] += -V * ty[i] - U * tx[i];
      if (ends) { last[j] += U * tx[i] + V * ty[i]; last[N] += -V * tx[i] + U * ty[i]; }
    }
    A[i][M] = -ty[i];
    if (ends) last[M] -= tx[i];
  }
  for (let q = 0; q < M; q++) {
    let r = q;
    for (let i = q + 1; i < M; i++) if (Math.abs(A[i][q]) > Math.abs(A[r][q])) r = i;
    [A[q], A[r]] = [A[r], A[q]];
    for (let i = q + 1; i < M; i++) { const f = A[i][q] / A[q][q]; if (f) for (let j = q; j <= M; j++) A[i][j] -= f * A[q][j]; }
  }
  const z = new Float64Array(M);
  for (let i = N; i >= 0; i--) { let v = A[i][M]; for (let j = i + 1; j < M; j++) v -= A[i][j] * z[j]; z[i] = v / A[i][i]; }
  return { X, Y, tx, ty, len, z, g: z[N], p };
}
const out = [0, 0];
function velocity(F, x, y) {
  let U = 1, V = 0;
  const { X, Y, tx, ty, len, z, g } = F;
  for (let j = 0; j < N; j++) {
    const rx = x - X[j], ry = y - Y[j], u = rx * tx[j] + ry * ty[j], v = -rx * ty[j] + ry * tx[j], w = u - len[j];
    const a = Math.log((u * u + v * v + 1e-9) / (w * w + v * v + 1e-9)) / (4 * Math.PI), b = Math.atan2(v * len[j], u * w + v * v) / (2 * Math.PI);
    const p = a * tx[j] - b * ty[j], q = a * ty[j] + b * tx[j];
    U += z[j] * p - g * q; V += z[j] * q + g * p;
  }
  out[0] = U; out[1] = V;
}
export const speedAt = (k, alpha, x, y) => { velocity(solveFlow(k, alpha), x, y); return [...out]; };

const TRAIL = 22, EVERY = 0.5; // Seconds between two puffs of a lane
export class Flow {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.k = null; this.alpha = 0; this.ref = null; this.ghosts = []; this.mine = false; this.seen = true; this.parts = [];
    new ResizeObserver(() => this.size()).observe(canvas);
    new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; this.wake(); }).observe(canvas);
    still.addEventListener('change', () => this.wake());
    this.size();
  }
  size() {
    const d = Math.min(devicePixelRatio || 1, 2), w = this.c.clientWidth, h = this.c.clientHeight;
    if (!w) return;
    this.c.width = w * d; this.c.height = h * d; this.d = d; this.w = w; this.h = h;
    this.S = Math.min(w * (w < 700 ? 0.74 : 0.56), h * 2.1, 960);
    this.lanes = Math.max(20, Math.round(h / 13)); this.parts = [];
    this.clock = Array.from({ length: this.lanes }, (_, i) => ((i * 0.618) % 1) * EVERY); // Lanes puff in turn, like a smoke rake
    if (this.F) { this.settle(); this.draw(); }
  }
  puff(lane) {
    const x = -this.w / 2 / this.S - 0.05, y = ((lane + 0.5) / this.lanes - 0.5) * (this.h / this.S) * 1.1;
    this.parts.push({ x, y, tx: new Float32Array(TRAIL).fill(x), ty: new Float32Array(TRAIL).fill(y), ts: new Float32Array(TRAIL).fill(1), i: 0 });
  }
  /** Show a shape. It morphs from the one before in `ms`. */
  show(k, alpha, { mine = false, ms = 450 } = {}) {
    if (!this.k || still.matches || !ms) { const first = !this.k; this.k = [...k]; this.alpha = alpha; this.from = null; this.F = solveFlow(this.k, alpha); if (first) this.settle(); }
    else this.from = { k: this.k, a: this.alpha, to: k, b: alpha, t: performance.now(), ms };
    this.mine = mine;
    if (still.matches) { this.size(); return; }
    this.wake();
  }
  wake() { if (!this.raf && this.F && this.seen && !still.matches) { this.then = 0; this.raf = requestAnimationFrame((t) => this.tick(t)); } }
  tick(t) {
    this.raf = 0;
    if (!this.seen) return;
    if (this.from) {
      const f = this.from, q = Math.min((t - f.t) / f.ms, 1), e = q < 0 ? 0 : 1 - (1 - q) ** 4;
      this.k = f.k.map((v, i) => v + e * (f.to[i] - v)); this.alpha = f.a + e * (f.b - f.a);
      if (q >= 1) this.from = null;
      this.F = solveFlow(this.k, this.alpha);
    }
    this.move(Math.min((t - (this.then || t - 16)) / 1000, 0.04)); this.then = t;
    this.draw();
    this.raf = requestAnimationFrame((n) => this.tick(n));
  }
  move(dt) {
    const right = this.w / 2 / this.S + 0.2;
    for (let i = 0; i < this.lanes; i++) if ((this.clock[i] += dt) >= EVERY) { this.clock[i] -= EVERY; this.puff(i); }
    this.parts = this.parts.filter((q) => {
      velocity(this.F, q.x, q.y);
      const [u, v] = out, s = Math.hypot(u, v), cap = s > 2.2 ? 2.2 / s : 1;
      q.x += u * cap * dt * 0.42; q.y += v * cap * dt * 0.42;
      q.i = (q.i + 1) % TRAIL; q.tx[q.i] = q.x; q.ty[q.i] = q.y; q.ts[q.i] = s;
      return q.x < right && !this.inside(q.x, q.y);
    });
  }
  settle() { const n = Math.ceil((this.w / this.S + 0.3) / 0.42 / 0.02); for (let i = 0; i < n; i++) this.move(0.02); }
  inside(x, y) {
    const { p } = this.F; let hit = false;
    if (x < p[N / 2][0] - 0.03 || x > 0.62 || Math.abs(y) > 0.3) return false;
    for (let i = 0, j = N; i <= N; j = i++) if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) hit = !hit;
    return hit;
  }
  outline(k) {
    const { g, S, w, h } = this, c = Math.cos((this.alpha * Math.PI) / 180), s = Math.sin((this.alpha * Math.PI) / 180);
    g.beginPath();
    for (const [x, y] of coordinates(k, 56)) g.lineTo(w / 2 + ((x - 0.4) * c + y * s) * S, h / 2 - (-(x - 0.4) * s + y * c) * S);
    g.closePath();
  }
  draw() {
    const { g, w, h, S, d } = this, X = w / 2, Y = h / 2;
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const bins = SHADES.map(() => new Path2D());
    for (const q of this.parts) {
      const s = q.ts[q.i], b = bins[Math.max(0, Math.min(7, Math.round((s - 0.72) / 0.09)))];
      b.moveTo(X + q.x * S, Y - q.y * S);
      for (let n = 3; n < TRAIL; n += 3) { const i = (q.i - n + TRAIL) % TRAIL; b.lineTo(X + q.tx[i] * S, Y - q.ty[i] * S); }
    }
    g.lineWidth = 1.7; bins.forEach((b, i) => { g.strokeStyle = SHADES[i]; g.stroke(b); });
    g.lineWidth = 1;
    this.outline(this.k); g.fillStyle = this.mine ? '#e4511f' : '#171c20'; g.fill();
    this.ghosts.forEach((k, i) => { this.outline(k); g.strokeStyle = `rgba(150,42,8,${0.1 + (0.4 * (i + 1)) / this.ghosts.length})`; g.stroke(); });
    if (this.ref) { this.outline(this.ref); g.strokeStyle = '#171c20'; g.lineWidth = 1.6; g.setLineDash([6, 5]); g.stroke(); g.setLineDash([]); }
  }
}
