/**
 * priorshape.mjs — is the robustness result an artefact of UNIFORM priors?
 *   node estimator/priorshape.mjs   (or: npm run priorshape)
 *
 * sweep.mjs draws every ranged parameter from a UNIFORM distribution over its range,
 * and its CIs explicitly capture only binomial sampling noise — NOT the choice of prior
 * shape. A modelling referee will ask: "would your headline probabilities change if the
 * priors were peaked instead of flat?" This script answers that directly by re-running
 * the same three headline claims under three prior SHAPES on the identical ranges:
 *
 *   uniform        — flat over [lo,hi]                          (matches sweep.mjs)
 *   triangular     — peaked at the range midpoint (mode=mid)    (mild central mass)
 *   truncnormal    — N(mid, ((hi-lo)/4)^2) truncated to [lo,hi] (stronger central mass)
 *
 * Same seed, draws, horizon and resolution as sweep.mjs Test-2, so the uniform column
 * reproduces sweep.mjs. If the conclusions move materially across shapes, the result was
 * prior-shape-dependent and must be reported as such; if they don't, the ordering claims
 * are robust to this degree of freedom too. (This is additive — sweep.mjs is unchanged and
 * remains the canonical uniform-prior result.)
 */
import { readFile } from "node:fs/promises";
import { accumulate, val } from "./model.mjs";

const params = JSON.parse(await readFile(new URL("./parameters.json", import.meta.url), "utf8"));
const MK = ["short_video", "single_genre_video", "reading"];
const DAYS = 365, HOURS = 1, AGE = { kappa_mult: 1, eta0_mult: 1, b_mult: 1 };
const N = 4000;          // draws (matches sweep.mjs Test-2)
const N_SWEEP = 240;     // MC resolution (matches sweep.mjs; orderings are resolution-invariant)
const SEED = 12345;      // same seed as sweep.mjs

function mul32(a){return function(){a|=0;a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}

// ── samplers over [lo,hi] given a uniform deviate source `u()` ────────────────
function drawUniform(lo, hi, u) { return lo + (hi - lo) * u(); }
function drawTriangular(lo, hi, u) {            // mode at midpoint
  const c = (lo + hi) / 2, Fc = (c - lo) / (hi - lo), x = u();
  return x < Fc ? lo + Math.sqrt(x * (hi - lo) * (c - lo))
                : hi - Math.sqrt((1 - x) * (hi - lo) * (hi - c));
}
function drawTruncNormal(lo, hi, u) {           // N(mid, ((hi-lo)/4)^2), rejection-truncated
  const mean = (lo + hi) / 2, sd = (hi - lo) / 4;
  for (let i = 0; i < 50; i++) {
    const u1 = Math.max(u(), 1e-12), u2 = u();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);   // Box-Muller
    const x = mean + sd * z;
    if (x >= lo && x <= hi) return x;
  }
  return mean;                                   // fallback (rare)
}
const SHAPES = { uniform: drawUniform, triangular: drawTriangular, truncnormal: drawTruncNormal };

function kept(mPar, gPar) {
  const a = accumulate(mPar, gPar, HOURS, DAYS, AGE, N_SWEEP);
  const L = a.retained.length - 1;
  return { stock: a.retained[L], kept: a.retained[L] / a.presented[L] };
}
const worstBy = (r, field) => MK.reduce((w, k) => (r[k][field] < r[w][field] ? k : w), MK[0]);

// Wilson 95% interval + rule-of-three at the edges (identical to sweep.mjs).
function ci95(c, n) {
  const z = 1.96, p = c / n;
  if (c === 0) return `[0.0, ${(100 * 3 / n).toFixed(2)}]`;
  if (c === n) return `[${(100 * (1 - 3 / n)).toFixed(2)}, 100.0]`;
  const d = 1 + z * z / n, centre = (p + z * z / (2 * n)) / d;
  const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return `[${(100 * (centre - half)).toFixed(2)}, ${(100 * (centre + half)).toFixed(2)}]`;
}

function runShape(drawFn) {
  const rnd = mul32(SEED), u = () => rnd();
  const samp = (f) => (f && f.range ? drawFn(f.range[0], f.range[1], u) : val(f));
  let worstKept = 0, worstStock = 0, readGtSingle = 0;
  for (let d = 0; d < N; d++) {
    const g = { beta: params.global.beta, switch_ref_per_hr: params.global.switch_ref_per_hr, permastore: params.global.permastore,
      kappa: { value: samp(params.global.kappa) }, interference_decay: { value: samp(params.global.interference_decay) } };
    const r = {};
    for (const k of MK) {
      const s = params.modalities[k];
      const m = { eta0:{value:samp(s.eta0)}, b:{value:samp(s.b)}, switch_rate_per_hr:{value:samp(s.switch_rate_per_hr)}, ideas_per_hour:{value:samp(s.ideas_per_hour)}, permastore_floor:{value:samp(s.permastore_floor)} };
      r[k] = kept(m, g);
    }
    if (worstBy(r, "kept") === "short_video") worstKept++;
    if (worstBy(r, "stock") === "short_video") worstStock++;
    if (r.reading.stock > r.single_genre_video.stock) readGtSingle++;
  }
  return { worstKept, worstStock, readGtSingle };
}

console.log(`=== Prior-shape robustness (1yr @ 1h/day, adult; ${N} draws; seed=${SEED}) ===`);
console.log("Same ranges as sweep.mjs, three prior SHAPES. 'uniform' reproduces sweep.mjs Test-2.\n");
const claims = [
  ["P(short keeps least fraction)", "worstKept"],
  ["P(short lowest stock)",         "worstStock"],
  ["P(reading > single-genre)",     "readGtSingle"],
];
const res = Object.fromEntries(Object.entries(SHAPES).map(([name, fn]) => [name, runShape(fn)]));
const header = "claim".padEnd(32) + Object.keys(SHAPES).map((s) => s.padStart(22)).join("");
console.log(header);
console.log("-".repeat(header.length));
for (const [label, key] of claims) {
  const cells = Object.keys(SHAPES).map((s) => {
    const c = res[s][key];
    return `${(100 * c / N).toFixed(1)}% ${ci95(c, N)}`.padStart(22);
  });
  console.log(label.padEnd(32) + cells.join(""));
}
console.log("\nINTERPRETATION: if a row is stable across the three columns, that claim is robust to");
console.log("prior SHAPE (not just to magnitudes within a uniform range). Peaked priors pull draws");
console.log("toward range midpoints, so structural claims (disjoint supports) stay ~unchanged while");
console.log("throughput-driven claims may shift slightly. This complements sweep.mjs (magnitude) and");
console.log("boundary.mjs (which axes are load-bearing); none of the three is, by itself, evidence the");
console.log("priors are TRUE — only that the ordering survives this additional degree of freedom.");
