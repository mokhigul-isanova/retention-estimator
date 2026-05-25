/**
 * sweep.mjs — robustness of the daily-habit result.
 *   node estimator/sweep.mjs
 *
 * Joint worst-case for "short video retains the smallest fraction" + a
 * Monte-Carlo over all ranged parameters (default habit: 1 year, 1 h/day, adult).
 */
import { readFile } from "node:fs/promises";
import { accumulate, val } from "./model.mjs";

const params = JSON.parse(await readFile(new URL("./parameters.json", import.meta.url), "utf8"));
const MK = ["short_video", "single_genre_video", "reading"];
const DAYS = 365, HOURS = 1;
const AGE = { kappa_mult: 1, eta0_mult: 1, b_mult: 1 };
const N_POINT = val(params.global.n_steps);  // converged resolution for quoted point figures
const N_SWEEP = 240;                          // coarser MC resolution: orderings are resolution-invariant, keeps 4000 draws fast (O(n^2))

function kept(mPar, gPar, n = N_SWEEP) {
  const a = accumulate(mPar, gPar, HOURS, DAYS, AGE, n);
  const L = a.retained.length - 1;
  return { stock: a.retained[L], kept: a.retained[L] / a.presented[L] };
}
const worstBy = (r, field) => MK.reduce((w, k) => (r[k][field] < r[w][field] ? k : w), MK[0]);

// ── Test 1: joint worst-case for "short video keeps the smallest fraction" ──
// short video maximally favoured (low switch, slow decay, high eta0/floor),
// others maximally disfavoured.
function pick(f, which) { return f.range ? f.range[which === "hi" ? 1 : 0] : val(f); }
const gAdv = {
  ...params.global,
  kappa: { value: params.global.kappa.range[1] },                 // high kappa hurts high-switch others
  interference_decay: { value: params.global.interference_decay.range[1] },
};
function mFav(s) { return { eta0:{value:pick(s.eta0,"hi")}, b:{value:pick(s.b,"lo")}, switch_rate_per_hr:{value:pick(s.switch_rate_per_hr,"lo")}, ideas_per_hour:{value:pick(s.ideas_per_hour,"hi")}, permastore_floor:{value:pick(s.permastore_floor,"hi")} }; }
function mDis(s) { return { eta0:{value:pick(s.eta0,"lo")}, b:{value:pick(s.b,"hi")}, switch_rate_per_hr:{value:pick(s.switch_rate_per_hr,"hi")}, ideas_per_hour:{value:pick(s.ideas_per_hour,"lo")}, permastore_floor:{value:pick(s.permastore_floor,"lo")} }; }
const advR = {};
for (const k of MK) advR[k] = kept(k === "short_video" ? mFav(params.modalities[k]) : mDis(params.modalities[k]), gAdv, N_POINT);
console.log(`=== Test 1: joint worst-case for "short video keeps the smallest fraction" (1yr, 1h/day) ===`);
for (const k of MK) console.log(`  ${k.padEnd(20)} kept ${(advR[k].kept * 100).toFixed(1)}%`);
console.log(worstBy(advR, "kept") === "short_video"
  ? "  => short video STILL keeps the smallest fraction. Robust to joint worst-case.\n"
  : `  => BREAKS: smallest is '${worstBy(advR, "kept")}'.\n`);

// ── Test 2: Monte-Carlo over all ranges ──
const N = 4000;
function mul32(a){return function(){a|=0;a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}
const rnd = mul32(12345), U = (lo, hi) => lo + (hi - lo) * rnd();
const samp = (f) => (f && f.range ? U(f.range[0], f.range[1]) : val(f));
let worstKept = 0, worstStock = 0, readGtSingle = 0;
const acc = { short_video: [], single_genre_video: [], reading: [] };
for (let d = 0; d < N; d++) {
  const g = { beta: params.global.beta, switch_ref_per_hr: params.global.switch_ref_per_hr, permastore: params.global.permastore,
    kappa: { value: samp(params.global.kappa) }, interference_decay: { value: samp(params.global.interference_decay) } };
  const r = {};
  for (const k of MK) {
    const s = params.modalities[k];
    const m = { eta0:{value:samp(s.eta0)}, b:{value:samp(s.b)}, switch_rate_per_hr:{value:samp(s.switch_rate_per_hr)}, ideas_per_hour:{value:samp(s.ideas_per_hour)}, permastore_floor:{value:samp(s.permastore_floor)} };
    r[k] = kept(m, g); acc[k].push(r[k].kept * 100);
  }
  if (worstBy(r, "kept") === "short_video") worstKept++;
  if (worstBy(r, "stock") === "short_video") worstStock++;
  if (r.reading.stock > r.single_genre_video.stock) readGtSingle++;
}
// Wilson 95% interval for a binomial proportion; rule-of-three bound at the 0/N or N/N edge.
function ci95(c, n) {
  const z = 1.96, p = c / n;
  if (c === 0) return `[0.0, ${(100 * 3 / n).toFixed(2)}]`;
  if (c === n) return `[${(100 * (1 - 3 / n)).toFixed(2)}, 100.0]`;
  const d = 1 + z * z / n;
  const centre = (p + z * z / (2 * n)) / d;
  const half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return `[${(100 * (centre - half)).toFixed(2)}, ${(100 * (centre + half)).toFixed(2)}]`;
}
const P = (c) => `${(100 * c / N).toFixed(1)}% (95% CI ${ci95(c, N)})`;
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
console.log(`=== Test 2: Monte-Carlo (${N} draws, 1yr @ 1h/day, adult; seed=12345) ===`);
console.log("Independent uniform draws over each ranged parameter. CIs are binomial sampling");
console.log("uncertainty at this seed; they do NOT capture prior-choice (range/shape) uncertainty.");
console.log("kept% per modality (mean):", MK.map((k) => `${k.split("_")[0]}=${mean(acc[k]).toFixed(1)}%`).join("  "));
console.log(`  P(short video keeps least fraction) = ${P(worstKept)}   <- hypothesis-relevant`);
console.log(`  P(short video lowest stock)         = ${P(worstStock)}`);
console.log(`  P(reading > single-genre, stock)    = ${P(readGtSingle)}   <- throughput-driven, expected non-robust`);
console.log("\nNOTE: short video's switch-rate prior [40,130]/hr does not overlap the others' (<=12/hr),");
console.log("so P(short keeps least) is structurally near-1 by construction (see boundary.mjs for where it breaks).");
