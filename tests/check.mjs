// The engine against NeuralFoil's Python package, XFOIL and theory: node tests/check.mjs
import { getAero } from '../engine/neuralfoil.js';
import { fit, surfaceY, naca4 } from '../engine/shape.js';
import { lifting } from '../engine/wing.js';
import { atLift } from '../engine/wing.js';
import { large, read, sections, small } from './load.mjs';

let failed = 0;
const test = (name, value, limit) => { const ok = value <= limit; failed += !ok; console.log(`${ok ? 'ok    ' : 'FAILED'} ${name}: ${value.toPrecision(3)} (allowed ${limit})`); };
const ref = read('tests/reference.json');

for (const [size, model] of [['medium', small], ['large', large]]) {
  const worst = { CL: 0, CD: 0, CM: 0, confidence: 0 }, a = ref.answers[size];
  ref.k.forEach((k, i) => {
    const c = ref.c, r = getAero(model, k, c.alpha[i], c.Re[i], { mach: c.mach[i], nCrit: c.n_crit[i], xtrUpper: c.xtr_upper[i], xtrLower: c.xtr_lower[i] });
    for (const q in worst) worst[q] = Math.max(worst[q], Math.abs(r[q] - a[q][i]) / (q === 'CD' ? a[q][i] : 1));
  });
  test(`${size} network, CL against Python`, worst.CL, 0.001);
  test(`${size} network, CD against Python (relative)`, worst.CD, 0.002);
  test(`${size} network, CM against Python`, worst.CM, 0.0005);
  test(`${size} network, confidence against Python`, worst.confidence, 0.005);
}

for (const [name, { xy, k }] of Object.entries(ref.fits)) {
  const mine = fit(xy).k;
  let gap = 0;
  for (let i = 1; i < 50; i++) for (const s of [0, 1]) gap = Math.max(gap, Math.abs(surfaceY(mine, s, i / 50) - surfaceY(k, s, i / 50)));
  test(`Shape fit of ${name} against Python (chords)`, gap, 0.001);
}

// Elliptic load theory: a wing of taper 0.4 comes close to CDi = CL^2 / (pi AR), and CL = 0 with twist still costs
const L = lifting({ span: 8, root: 1.4286, tip: 0.5714, twist: 0 }), ideal = 0.25 / (Math.PI * L.ar);
test('Induced drag above the elliptic ideal (taper 0.4)', L.induced(0.5) / ideal - 1, 0.03);
test('Induced drag never below the ideal', ideal / L.induced(0.5) - 1, 0);
let lift = 0;
for (let i = 0; i < 2000; i++) { const e = (i + 0.5) / 2000; lift += (L.add(e) * L.chord(e) * 8) / 2000 / L.area; }
test('Section lift adds up to the wing lift', Math.abs(lift - 1), 0.002);

// MissionFoil's XFOIL polars: 73 sections, Reynolds 200k to 600k
const lib = read('tests/xfoil-library.json'), dCL = [], dCD = [], dMax = [];
for (const [code, byRe] of Object.entries(lib)) {
  const k = fit(naca4(code)).k;
  for (const [re, p] of Object.entries(byRe)) {
    if (!p?.a) continue;
    p.a.forEach((a, i) => {
      if (a < -2 || a > 8) return;
      const r = getAero(large, k, a, re * 1000);
      dCL.push(Math.abs(r.CL - p.cl[i])); dCD.push(Math.abs(r.CD / p.cd[i] - 1));
    });
  }
}
const mid = (v) => v.sort((a, b) => a - b)[v.length >> 1];
console.log(`XFOIL library: ${dCL.length} points from -2 to 8 degrees`);
test('CL against XFOIL, median', mid(dCL), 0.02);
test('CD against XFOIL, median (relative)', mid(dCD), 0.05);
process.exit(failed ? 1 : 0);
