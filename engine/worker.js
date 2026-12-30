// Runs the engine off the page. Every message starts a new job and ends the one before it.
import { getAero, loadModel } from './neuralfoil.js';
import { analyse, clMax, fly, problem } from './wing.js';
import { optimise } from './optimise.js';

let small, large, job = 0;
const channel = new MessageChannel();
let resume = null;
channel.port1.onmessage = () => { const r = resume; resume = null; r?.(); };
const breathe = () => new Promise((r) => { const before = resume; resume = () => { before?.(); r(); }; channel.port2.postMessage(0); });

/** Lines for the charts of one section */
function curves(P, k) {
  const { u, sky, L, finish } = P, r = analyse(large, k, P), speed = [], polar = [];
  const memory = [], from = Math.max(r.stall.V * 1.04, 1), to = Math.max(u.speed * 1.45, from * 1.3);
  for (let i = 0; i <= 18; i++) { const V = from + ((to - from) * i) / 18, f = fly(large, r.k, P, V, 1, memory); if (f.miss < 0.02) speed.push({ V, D: f.D, P: f.P, LD: f.LD }); }
  const Re = (sky.rho * u.speed * L.mean) / sky.mu, o = { ...finish, mach: u.speed / sky.a }, top = clMax(large, r.k, Re, o).alpha;
  for (let a = -5; a <= Math.min(top + 1, 18); a += 0.5) { const s = getAero(large, r.k, a, Re, o); polar.push({ a, cl: s.CL, cd: s.CD, cm: s.CM }); }
  const Vs = r.stall.V, root = clMax(large, r.k, (sky.rho * Vs * P.wing.root) / sky.mu, o).cl, tip = clMax(large, r.k, (sky.rho * Vs * P.wing.tip) / sky.mu, o).cl;
  const span = P.span.map((s) => ({ e: s.e, cl: s.base + s.add * r.stall.CL, max: root + ((tip - root) * Math.log(s.chord / P.wing.root)) / (Math.log(P.wing.tip / P.wing.root) || 1) }));
  return { r, speed, polar, span, Re };
}

onmessage = async ({ data }) => {
  if (data.nets) { [small, large] = data.nets.map(loadModel); postMessage({ ready: true }); return; }
  const id = (job = data.id), P = problem(data.u);
  const send = (m) => postMessage({ id, ...m });
  try {
    if (data.kind === 'rank') {
      for (const s of data.items) {
        await breathe();
        if (job !== id) return;
        send({ key: s.id, r: analyse(large, s.k, P) });
      }
    } else if (data.kind === 'curves') {
      for (const s of data.items) { await breathe(); if (job !== id) return; send({ key: s.id, c: curves(P, s.k) }); }
    } else if (data.kind === 'tailor') {
      const run = optimise(small, large, data.k, P);
      let v, last = 0;
      while (!(v = run.next()).done) {
        if (v.value) send({ step: v.value.step, now: v.value.now, best: v.value.best, f: v.value.f });
        if (performance.now() - last > 30) { await breathe(); last = performance.now(); if (job !== id) return; }
      }
      send({ result: v.value.r, f: v.value.f });
    }
    send({ done: true });
  } catch (e) { send({ error: String(e?.message ?? e) }); }
};
