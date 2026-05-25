/**
 * run.mjs — prints the daily-habit accumulation result.
 *   node estimator/run.mjs
 */
import { readFile } from "node:fs/promises";
import { accumulate, val } from "./model.mjs";

const params = JSON.parse(await readFile(new URL("./parameters.json", import.meta.url), "utf8"));
const g = params.global;
const MK = ["short_video", "single_genre_video", "reading"];
const ageOf = (k) => ({ kappa_mult: val(params.age_groups[k].kappa_mult), eta0_mult: val(params.age_groups[k].eta0_mult), b_mult: val(params.age_groups[k].b_mult) });
const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + "k" : Math.round(n).toString());

console.log("ESTIMAND:", params._meta.estimand.slice(0, 120) + "…\n");

function row(key, hours, days, age) {
  const a = accumulate(params.modalities[key], g, hours, days, age, val(g.n_steps));
  const L = a.retained.length - 1;
  return { stock: a.retained[L], pres: a.presented[L], kept: 100 * a.retained[L] / a.presented[L] };
}

for (const [days, lab] of [[30, "1 month"], [180, "6 months"], [365, "1 year"], [1825, "5 years"]]) {
  console.log(`── ${lab} @ 1 h/day (adult) ──`);
  for (const k of MK) {
    const r = row(k, 1, days, ageOf("adult"));
    console.log(`  ${k.padEnd(20)} retained ${fmt(r.stock).padStart(6)}  of ${fmt(r.pres).padStart(6)} seen  (kept ${r.kept.toFixed(1)}%)`);
  }
}

console.log("\n── 1 year, short video, by daily use (adult) — heavier use, lower kept% ──");
for (const h of [0.5, 1, 2, 3]) {
  const r = row("short_video", h, 365, ageOf("adult"));
  console.log(`  ${h} h/day:  retained ${fmt(r.stock).padStart(5)}  (kept ${r.kept.toFixed(1)}%)`);
}

console.log("\n── 1 year @ 2 h/day, short video, by age ──");
for (const ag of ["adult", "teen", "child"]) {
  const r = row("short_video", 2, 365, ageOf(ag));
  console.log(`  ${ag.padEnd(6)} retained ${fmt(r.stock).padStart(5)}  (kept ${r.kept.toFixed(1)}%)`);
}
