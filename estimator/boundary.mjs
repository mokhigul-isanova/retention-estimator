/**
 * boundary.mjs — WHERE DOES THE ORDERING BREAK?
 *   node estimator/boundary.mjs
 *
 * The headline "P(short video keeps the least) = 100%" is largely STRUCTURAL: the
 * default parameters place short video at a disadvantage on three separate, non-
 * overlapping axes at once. This script makes that explicit and finds the point at
 * which the ordering actually flips — the honest, falsifiable version of the claim.
 *
 *   (1) which default parameter SUPPORTS are disjoint (so the ordering is baked in);
 *   (2) the short-video switch-rate threshold at which it stops being worst;
 *   (3) a decomposition: equalise switch / +decay-exponent / +encoding, in turn;
 *   (4) an OVERLAPPING-support Monte-Carlo (short shares the others' switch range)
 *       to show how far below 100% P(short worst) falls once the supports overlap.
 *
 * 1 year @ 1 h/day, adult, kept-fraction metric (throughput-invariant).
 */
import { readFile } from "node:fs/promises";
import { accumulate, val } from "./model.mjs";

const params = JSON.parse(await readFile(new URL("./parameters.json", import.meta.url), "utf8"));
const G = params.global, MK = ["short_video", "single_genre_video", "reading"];
const N_POINT = val(G.n_steps);     // converged resolution for quoted point figures
const N_MC = 240;                    // coarser MC resolution (orderings are resolution-invariant)
const DAYS = 365, HOURS = 1, AGE = { kappa_mult: 1, eta0_mult: 1, b_mult: 1 };
const def = (k) => params.modalities[k];
const m = (o) => ({ eta0: { value: o.eta0 }, b: { value: o.b }, switch_rate_per_hr: { value: o.switch }, ideas_per_hour: { value: o.ideas }, permastore_floor: { value: o.floor } });
const base = (k) => ({ eta0: val(def(k).eta0), b: val(def(k).b), switch: val(def(k).switch_rate_per_hr), ideas: val(def(k).ideas_per_hour), floor: val(def(k).permastore_floor) });
const keptOf = (o, g = G, n = N_POINT) => { const a = accumulate(m(o), g, HOURS, DAYS, AGE, n); const L = a.retained.length - 1; return 100 * a.retained[L] / a.presented[L]; };

// ── (1) which default supports are disjoint? ─────────────────────────────────
console.log("=== (1) Are the parameter SUPPORTS disjoint? (disjoint => ordering is baked in) ===");
for (const f of ["switch_rate_per_hr", "b", "eta0"]) {
  const r = MK.map((k) => ({ k, lo: def(k)[f].range ? def(k)[f].range[0] : val(def(k)[f]), hi: def(k)[f].range ? def(k)[f].range[1] : val(def(k)[f]) }));
  const sv = r[0]; const othersMax = Math.max(r[1].hi, r[2].hi), othersMin = Math.min(r[1].lo, r[2].lo);
  const disjoint = f === "switch_rate_per_hr" ? sv.lo > othersMax : sv.lo > othersMax; // short is "worse" = higher switch & higher b; lower eta0
  const note = f === "eta0"
    ? (sv.lo < Math.min(r[1].lo, r[2].lo) && sv.hi >= othersMin ? "OVERLAPS (by design)" : "check")
    : (sv.lo > othersMax ? "DISJOINT — short strictly worst on this axis by construction" : "overlaps");
  console.log(`  ${f.padEnd(20)} short [${sv.lo}, ${sv.hi}]  vs others [${othersMin}, ${othersMax}]  -> ${note}`);
}
console.log("  => switch_rate AND decay-exponent b are both disjoint against short video;");
console.log("     only eta0 overlaps. So the ordering rides on TWO baked-in axes, not one.\n");

// ── (2) short-video switch-rate threshold (hold its other defaults) ──────────
console.log("=== (2) Vary ONLY short-video switch_rate (other short defaults held): when does it stop being worst? ===");
const single = keptOf(base("single_genre_video")), reading = keptOf(base("reading"));
console.log(`  single-genre kept = ${single.toFixed(2)}% ; reading kept = ${reading.toFixed(2)}%  (fixed)`);
let flip = null;
for (const s of [0, 1, 2, 4, 8, 12, 20, 40, 60, 90, 130]) {
  const k = keptOf({ ...base("short_video"), switch: s });
  const worst = k < single && k < reading;
  if (!worst && flip === null) flip = s;
  console.log(`  switch=${String(s).padStart(3)}/hr -> short kept ${k.toFixed(2)}%  ${worst ? "(still worst)" : "(NOT worst — ordering broken)"}`);
}
console.log(flip === null
  ? "  => short video stays worst even at switch=0 — its DECAY EXPONENT and ENCODING defaults (not switching) keep it last.\n"
  : `  => ordering breaks once short-video switch_rate falls below ~${flip}/hr (with other defaults held).\n`);

// ── (3) decomposition: equalise short -> single-genre one axis at a time ──────
console.log("=== (3) Decompose: make short video equal to single-genre on each axis in turn ===");
const sgl = base("single_genre_video");
const steps = [
  ["short defaults", base("short_video")],
  ["+ switch := single (4/hr)", { ...base("short_video"), switch: sgl.switch }],
  ["+ b := single (0.05)", { ...base("short_video"), switch: sgl.switch, b: sgl.b }],
  ["+ eta0 := single (0.50)", { ...base("short_video"), switch: sgl.switch, b: sgl.b, eta0: sgl.eta0 }],
  ["+ floor := single (0.12)", { ...base("short_video"), switch: sgl.switch, b: sgl.b, eta0: sgl.eta0, floor: sgl.floor }],
];
for (const [lab, o] of steps) console.log(`  ${lab.padEnd(28)} short kept ${keptOf(o).toFixed(2)}%   (single-genre ${single.toFixed(2)}%)`);
console.log("  => the gap closes only as each baked-in difference is removed; switching alone does not explain it.\n");

// ── (4) overlapping-support Monte-Carlo ──────────────────────────────────────
console.log("=== (4) Overlapping-support Monte-Carlo: short shares the others' switch range [1,12]/hr ===");
function mul32(a){return function(){a|=0;a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}
function mcWorst(shortSwitchRange, equalizeB = false, draws = 4000, seed = 12345) {
  const rnd = mul32(seed), U = (lo, hi) => lo + (hi - lo) * rnd();
  const samp = (f) => (f && f.range ? U(f.range[0], f.range[1]) : val(f));
  let worst = 0;
  for (let d = 0; d < draws; d++) {
    const g = { beta: G.beta, switch_ref_per_hr: G.switch_ref_per_hr, kappa: { value: samp(G.kappa) }, interference_decay: { value: samp(G.interference_decay) } };
    const r = {};
    for (const k of MK) {
      const s = def(k);
      const bRange = equalizeB && k === "short_video" ? def("single_genre_video").b.range : s.b.range;
      const swRange = k === "short_video" ? shortSwitchRange : s.switch_rate_per_hr.range;
      const o = { eta0: U(...s.eta0.range), b: U(...bRange), switch: U(...swRange), ideas: U(...s.ideas_per_hour.range), floor: U(...s.permastore_floor.range) };
      r[k] = keptOf(o, g, N_MC);
    }
    if (r.short_video < r.single_genre_video && r.short_video < r.reading) worst++;
  }
  return 100 * worst / draws;
}
console.log(`  default disjoint ranges  : P(short worst) = ${mcWorst(def("short_video").switch_rate_per_hr.range).toFixed(1)}%  (the headline 100%)`);
console.log(`  short switch -> [1,12]   : P(short worst) = ${mcWorst([1, 12]).toFixed(1)}%  (switch overlaps; b & eta0 still set against short)`);
console.log(`  + short b -> single range : P(short worst) = ${mcWorst([1, 12], true).toFixed(1)}%  (switch AND decay overlap)`);
console.log("\n  INTERPRETATION: the 100% is produced by disjoint parameter SUPPORTS, not discovered.");
console.log("  The honest, falsifiable claim is conditional: 'IF short-form switching greatly exceeds");
console.log("  that of long-form media AND fragmented content has a steeper decay exponent, THEN it");
console.log("  keeps the least.' Report the boundary, not the structurally-pinned 100%.");
