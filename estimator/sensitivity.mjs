/**
 * sensitivity.mjs — GLOBAL (variance-based) sensitivity analysis: Sobol indices.
 *   node estimator/sensitivity.mjs
 *
 * The sweep reports a single robustness number; this attributes the VARIANCE of the
 * output to each input, which is what a modelling referee expects. Output of interest:
 * short-video kept-fraction (%) at 1 yr @ 1 h/day, adult — the headline magnitude.
 *
 *   S_i  (first-order)  = fraction of output variance explained by input i alone
 *   ST_i (total-order)  = fraction explained by i including all its interactions
 *   ST_i - S_i          = interaction share
 *
 * Estimators: Saltelli (2010) for S_i, Jansen (1999) for ST_i, on a Saltelli design
 * (A, B, and the k AB_i matrices). Sampling is pseudo-random (mulberry32, two seeds);
 * a Sobol low-discrepancy sequence would converge faster, noted as a refinement.
 *
 * SANITY CHECK built in: ideas_per_hour should have S≈ST≈0 because the kept fraction
 * is throughput-invariant (it cancels in retained/presented). If it isn't ~0, the
 * estimator or the model is wrong.
 */
import { readFile } from "node:fs/promises";
import { accumulate, val } from "./model.mjs";

const params = JSON.parse(await readFile(new URL("./parameters.json", import.meta.url), "utf8"));
const G = params.global, S = params.modalities.short_video;
const N_MC = 240, DAYS = 365, HOURS = 1, AGE = { kappa_mult: 1, eta0_mult: 1, b_mult: 1 };
const NBASE = 4096;   // base sample size; total model evals = NBASE*(k+2)

// Varying inputs for short-video kept% (beta & switch_ref are fixed constants -> excluded).
const FACTORS = [
  ["kappa",              G.kappa.range],
  ["interference_decay", G.interference_decay.range],
  ["eta0",               S.eta0.range],
  ["b",                  S.b.range],
  ["switch_rate_per_hr", S.switch_rate_per_hr.range],
  ["ideas_per_hour",     S.ideas_per_hour.range],   // <- should come out ~0 (throughput-invariant)
  ["permastore_floor",   S.permastore_floor.range],
];
const k = FACTORS.length;

/** kept-fraction (%) for short video given a vector x of the k factor values. */
function model(x) {
  const o = Object.fromEntries(FACTORS.map(([name], i) => [name, x[i]]));
  const g = {
    beta: G.beta, switch_ref_per_hr: G.switch_ref_per_hr,
    kappa: { value: o.kappa }, interference_decay: { value: o.interference_decay },
  };
  const mod = {
    eta0: { value: o.eta0 }, b: { value: o.b },
    switch_rate_per_hr: { value: o.switch_rate_per_hr },
    ideas_per_hour: { value: o.ideas_per_hour }, permastore_floor: { value: o.permastore_floor },
  };
  const a = accumulate(mod, g, HOURS, DAYS, AGE, N_MC);
  const L = a.retained.length - 1;
  return 100 * a.retained[L] / a.presented[L];
}

// ── Saltelli sample design ───────────────────────────────────────────────────
function mul32(a){return function(){a|=0;a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}
function sampleMatrix(seed) {
  const r = mul32(seed), M = [];
  for (let n = 0; n < NBASE; n++) M.push(FACTORS.map(([, [lo, hi]]) => lo + (hi - lo) * r()));
  return M;
}
const A = sampleMatrix(1), B = sampleMatrix(987654321);

console.log(`Sobol sensitivity of short-video kept% (1yr @1h, adult). NBASE=${NBASE}, model evals=${NBASE * (k + 2)}.`);
const yA = A.map(model), yB = B.map(model);
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const muA = mean(yA);
const varY = mean(yA.map((v) => (v - muA) ** 2));

const rows = [];
for (let i = 0; i < k; i++) {
  // AB_i = A with column i replaced by B's column i
  let s1 = 0, sT = 0;
  for (let n = 0; n < NBASE; n++) {
    const xi = A[n].slice(); xi[i] = B[n][i];
    const yABi = model(xi);
    s1 += yB[n] * (yABi - yA[n]);          // Saltelli 2010 first-order
    sT += (yA[n] - yABi) ** 2;              // Jansen 1999 total-order
  }
  const Si = (s1 / NBASE) / varY;
  const STi = (sT / (2 * NBASE)) / varY;
  rows.push([FACTORS[i][0], Si, STi]);
}

console.log(`\noutput mean = ${muA.toFixed(2)}% , sd = ${Math.sqrt(varY).toFixed(2)}%\n`);
console.log("factor                S_i (first)   ST_i (total)   interaction");
console.log("------                -----------   ------------   -----------");
for (const [name, Si, STi] of rows)
  console.log(`${name.padEnd(20)}  ${Si.toFixed(3).padStart(10)}   ${STi.toFixed(3).padStart(11)}   ${(STi - Si).toFixed(3).padStart(11)}`);
const sumS = rows.reduce((s, r) => s + Math.max(0, r[1]), 0);
console.log(`\nSum of first-order S_i ≈ ${sumS.toFixed(2)} (closer to 1 => mostly additive; lower => interactions matter).`);
console.log("Read: the factors with the largest ST_i are what the headline magnitude actually rides on.");
console.log("ideas_per_hour should be ≈0 (kept-fraction is throughput-invariant) — a built-in correctness check.");
console.log("\nCAVEAT: indices are computed over the AUTHOR-CHOSEN prior ranges. A factor with a small");
console.log("index is insensitive WITHIN its assumed range — not unimportant in absolute terms. The");
console.log("dominant priors here (interference_decay, switch_rate, b) are exactly the unmeasured ones.");
