/**
 * model.mjs — minimal, transparent retention estimator.
 *
 * ONE shared formula for all modalities. A modality differs ONLY through its
 * sourced parameters (eta0, b, switch_rate_per_hr) — never through a different
 * code path. This is the property the original engine lacked.
 *
 * Estimand:  retained_stock(t) = idea-units from a daily habit (h hours/day),
 *            still retrievable after the habit has run for `durationDays`.
 *            Reported alongside the kept fraction = retained / presented.
 *
 * Formula (per cohort/day, summed by accumulate()):
 *   f_interference = 1 / (1 + kappa * switch_rate_per_hr / switch_ref_per_hr)
 *   dailyEncoded   = hours_per_day * ideas_per_hour * clamp(eta0*f_interference, 0, 1)
 *   iotaLoad       = interference_decay * switch_rate_per_hr * hours_per_day / switch_ref_per_hr
 *   cohort(age)    = max( (1+beta*age)^(-b/beta) * exp(-iotaLoad*age), floor )   // flat asymptotic permastore (monotone)
 *
 * Sources for each constant live in parameters.json (with empirical/derived/
 * prior status). This file contains NO magic numbers.
 */

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/** Pull `.value` from a `{value,...}` ledger field (or accept a raw number). */
export const val = (f) => (f && typeof f === "object" ? f.value : f);

/**
 * Within-session interference penalty in (0,1].
 * @param {number} switchRate   topic switches per hour for this modality
 * @param {number} kappa        shared interference sensitivity
 * @param {number} switchRef    normalisation (switches/hr that equals "1 unit")
 */
export function interferencePenalty(switchRate, kappa, switchRef) {
  return 1 / (1 + kappa * (switchRate / switchRef));
}

/**
 * Initial encoded fraction = eta0 * interference penalty, clamped to [0,1].
 */
export function encodedFraction(eta0, switchRate, kappa, switchRef) {
  return clamp(eta0 * interferencePenalty(switchRate, kappa, switchRef), 0, 1);
}

// ── Daily-habit accumulation model ───────────────────────────────────────────

/**
 * Power-law retention of a single cohort, floored by the Bahrick permastore.
 *
 * The floor is a FLAT asymptote (`max(decay, floor)`), so retention is monotone
 * non-increasing: a trace decays toward the permastore floor and stays there. An
 * earlier version ramped the floor in via a smoothstep over ~4 yr (Bahrick's
 * consolidation onset); but combined with the retroactive-interference term that
 * can drive a trace BELOW the floor, the rising ramp made already-forgotten traces
 * spontaneously "recover" (non-monotone, psychologically indefensible). A permastore
 * is a floor traces don't fall below — not a mechanism that resurrects dead traces —
 * so the asymptotic-floor form is used. (`t_consolidate_years` is retained in
 * parameters.json as the documented consolidation horizon but no longer ramps.)
 *
 * @param {number} ageDays   age of the cohort (days)
 * @param {number} b         decay exponent
 * @param {number} beta      time-scale
 * @param {number} floor     asymptotic permastore fraction in [0,1]
 * @param {number} iotaLoad  retroactive-interference rate (per day); 0 disables it
 * @returns {number} retained fraction in [0,1]
 */
export function retentionWithFloor(ageDays, b, beta, floor, iotaLoad = 0) {
  const pl0 = ageDays <= 0 ? 1 : Math.pow(1 + beta * ageDays, -(b / beta));
  // retroactive interference: ongoing daily switching erodes older traces
  const pl = iotaLoad > 0 ? pl0 * Math.exp(-iotaLoad * ageDays) : pl0;
  if (!floor || floor <= 0) return pl;
  return Math.max(pl, floor);                // flat asymptotic permastore (monotone)
}

/**
 * Simulate a daily habit and return the retained-knowledge stock over time.
 *
 * Each step deposits `dailyEncoded * dt` idea-units (intake is linear in volume —
 * there is NO capacity cap; the earlier absolute capacity term was removed because
 * it artefactually compressed modality differences, and its job is now done by the
 * retroactive-interference term inside retentionWithFloor()). Every past deposit then
 * decays by retentionWithFloor() (power-law forgetting + retroactive interference,
 * floored by the Bahrick permastore). The returned `retained[i]` is the stock held at
 * `times[i]`, `presented[i]` is cumulative idea-units ever shown.
 *
 * @param {object} m              modality params
 * @param {object} g              global params (beta, kappa, switch_ref, interference_decay, permastore)
 * @param {number} hoursPerDay
 * @param {number} durationDays
 * @param {object} [age]          {kappa_mult, eta0_mult, b_mult}
 * @param {number} [nSteps=1000]  resolution (front-loaded for early detail). The
 *   accumulation is a first-order quadrature, so quoted figures are converged at
 *   n=1000 (kept-fractions change <1% vs n=8000). Centralise via parameters.json
 *   `global.n_steps` so run/test/sweep agree. NOTE: cost is O(nSteps^2).
 * @returns {{times:number[], presented:number[], retained:number[], dailyEncoded:number}}
 */
export function accumulate(m, g, hoursPerDay, durationDays, age = {}, nSteps = 1000) {
  const km = age.kappa_mult ?? 1, em = age.eta0_mult ?? 1, bm = age.b_mult ?? 1;
  const beta = val(g.beta);
  const b = val(m.b) * bm;
  const floor = val(m.permastore_floor);
  const enc = encodedFraction(val(m.eta0) * em, val(m.switch_rate_per_hr), val(g.kappa) * km, val(g.switch_ref_per_hr));
  const ideasPerDay = hoursPerDay * val(m.ideas_per_hour);
  const dailyEncoded = ideasPerDay * enc;
  // retroactive-interference load: grows with TOTAL daily switches (switch_rate x hours),
  // so heavier / higher-switching habits erode their own older traces faster.
  const iotaLoad = val(g.interference_decay) * (val(m.switch_rate_per_hr) * hoursPerDay) / val(g.switch_ref_per_hr);

  const times = [];
  for (let i = 0; i < nSteps; i++) times.push(durationDays * Math.pow(i / (nSteps - 1), 1.4));
  const deposits = new Array(nSteps).fill(0);
  const retained = new Array(nSteps).fill(0);
  const presented = times.map((t) => ideasPerDay * t);

  for (let i = 0; i < nSteps; i++) {
    let stock = 0;
    for (let j = 0; j < i; j++) {
      stock += deposits[j] * retentionWithFloor(times[i] - times[j], b, beta, floor, iotaLoad);
    }
    const dt = i === 0 ? times[0] : times[i] - times[i - 1];  // days this step represents
    deposits[i] = dailyEncoded * dt;
    retained[i] = stock + deposits[i];                        // include freshly-encoded
  }
  return { times, presented, retained, dailyEncoded };
}
