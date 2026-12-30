// Rank all sections and run the search for each mission: node tests/missions.mjs [mission]
import { MISSIONS, analyse, problem } from '../engine/wing.js';
import { optimise } from '../engine/optimise.js';
import { large, needs, sections, small } from './load.mjs';

let failed = 0;
for (const id of process.argv[2] ? [process.argv[2]] : Object.keys(MISSIONS)) {
  const P = problem(needs(id, MISSIONS[id].start));
  let t = performance.now();
  const all = sections.map((s) => ({ ...s, r: analyse(large, s.k, P) }));
  const ok = all.filter((s) => !s.r.fails.length).sort((a, b) => a.r.score - b.r.score);
  console.log(`\n${id}: ${ok.length} of ${all.length} meet the needs, ${Math.round(performance.now() - t)} ms`);
  const show = (n, r) => console.log(`  ${n.padEnd(20)} score ${r.score.toFixed(4)} drag ${r.cruise.D.toFixed(3)} N L/D ${r.cruise.LD.toFixed(1)} stall ${r.stall.V.toFixed(2)} CLmax ${r.stall.CL.toFixed(2)} t ${(r.t * 100).toFixed(1)} cm ${r.cruise.cm.toFixed(3)} conf ${r.confidence.toFixed(2)} ${r.fails}`);
  ok.slice(0, 5).forEach((s) => show(s.name, s.r));
  if (!ok.length) { const c = {}; all.forEach((s) => s.r.fails.forEach((f) => (c[f] = (c[f] ?? 0) + 1))); console.log(c); failed++; continue; }
  for (const s of ok.slice(0, 2)) {
    t = performance.now();
    const run = optimise(small, large, s.r.k, P);
    let v, steps = 0;
    while (!(v = run.next()).done) if (v.value) steps = v.value.step;
    show(`from ${s.name}`, v.value.r);
    console.log(`  ${steps} steps, ${Math.round(performance.now() - t)} ms, k = ${v.value.r.k.map((x) => +x.toFixed(4))}`);
    if (v.value.r.fails.length || v.value.r.score > s.r.score) failed++;
  }
}
process.exit(failed ? 1 : 0);
