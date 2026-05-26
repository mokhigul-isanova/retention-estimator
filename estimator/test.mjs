/**
 * test.mjs — regression test for the retention estimator.
 *   node estimator/test.mjs   (or: npm test)
 *
 * Re-derives the README's headline kept-fractions straight from parameters.json
 * so that any drift between the docs, the parameters, and model.mjs is caught
 * automatically. No assertions about the *truth* of the model — only that the
 * code keeps producing the numbers the documentation quotes.
 */
import { readFile } from "node:fs/promises";
import { accumulate, val } from "./model.mjs";

const params = JSON.parse(await readFile(new URL("./parameters.json", import.meta.url), "utf8"));
const g = params.global;
const adult = { kappa_mult: 1, eta0_mult: 1, b_mult: 1 };

/** End-of-habit kept fraction (%) for one modality, adult, given hours/day & duration. */
const keptPct = (key, hours, days) => {
  const a = accumulate(params.modalities[key], g, hours, days, adult, val(g.n_steps)); // centralised resolution (matches run.mjs)
  const L = a.retained.length - 1;
  return (100 * a.retained[L]) / a.presented[L];
};

// Expected values are the figures quoted in README.md / estimator/README.md
// (adult, 1 h/day). Tolerance covers 1-decimal rounding.
const EXPECT = {
  30:   { short_video: 9.5, single_genre_video: 42.7, reading: 46.6 },
  365:  { short_video: 2.0, single_genre_video: 35.4, reading: 41.4 },
  1825: { short_video: 0.7, single_genre_video: 22.1, reading: 31.7 },
};
const TOL = 0.15;

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "  ok  " : "FAIL  "}${msg}`); if (!ok) failures++; };

console.log("Regression: README headline kept-fractions (adult, 1 h/day)");
for (const [days, exp] of Object.entries(EXPECT)) {
  for (const [key, want] of Object.entries(exp)) {
    const got = keptPct(key, 1, Number(days));
    check(Math.abs(got - want) <= TOL,
      `${key.padEnd(20)} @ ${String(days).padStart(4)}d: ${got.toFixed(1)}%  (expect ${want}% ±${TOL})`);
  }
}

console.log("\nOrdering: short < single-genre < reading (kept %)");
for (const days of [30, 365, 1825]) {
  const s = keptPct("short_video", 1, days);
  const m = keptPct("single_genre_video", 1, days);
  const r = keptPct("reading", 1, days);
  check(s < m && m < r, `@ ${String(days).padStart(4)}d: short ${s.toFixed(1)} < single ${m.toFixed(1)} < reading ${r.toFixed(1)}`);
}

console.log("\nMonotonicity: heavier daily use lowers short-video kept % (1 yr)");
const heavy = [0.5, 1, 2, 3].map((h) => keptPct("short_video", h, 365));
check(heavy.every((v, i) => i === 0 || v < heavy[i - 1]),
  `kept% at 0.5/1/2/3 h/day = ${heavy.map((v) => v.toFixed(1)).join(" > ")}`);

console.log(failures ? `\n${failures} check(s) FAILED.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
