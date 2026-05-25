# Retention Estimator

> A literature-grounded, animated estimate of how much **knowledge a daily media habit
> leaves you with over time** — for short-form video, single-genre (normal-length) video,
> and reading — across durations of 1 month to 5 years and 0.5–3 hours/day.

This project replaces an earlier "Neuro Tank Simulator." That earlier app was found,
on audit, to be calibrated to a predetermined conclusion, to compare its scenarios
through structurally different (unfair) code paths, and to contain correctness bugs and
a prompt-injection block in its README. See the local audit reports (kept local — see
[Audits](#audits)) for the full findings. The legacy app is preserved, unmodified, under
[`legacy/`](legacy/) (entry point [`legacy/index.legacy.html`](legacy/index.legacy.html)) and
is clearly labelled **illustrative / unvalidated**. The current app is the estimator described
here.

---

## What it estimates

- **Estimand:** `retained_stock(t)` = idea-units from a **daily habit** (h hours/day) still
  retrievable after the habit has run for a chosen duration — reported alongside the
  **kept fraction** (retained / consumed).
- **Inputs:** duration (1 month / 6 months / 1 year / 5 years), daily use (0.5–3 h/day),
  age group (adult / teen / child).
- **One shared formula** for all three modalities — they differ only through sourced
  parameters, never through different code paths:

```
f_interference = 1 / (1 + kappa * switch_rate / switch_ref)
dailyEncoded   = hours_per_day * ideas_per_hour * clamp(eta0 * f_interference, 0, 1)
iotaLoad       = interference_decay * switch_rate * hours_per_day / switch_ref
cohort_retention(age) = max( (1+beta*age)^(-b/beta) * exp(-iotaLoad*age),
                             floor * smoothstep(age / t_consolidate) )   # Bahrick permastore
retained_stock(t) = sum_over_days  dailyEncoded*dt * cohort_retention(t - day)
```

Each day adds new idea-units; every past day's intake decays by power-law forgetting **plus
retroactive interference** that grows with the habit's daily switching. So high-volume short
video can't "volume-compensate," and heavier daily use lowers the kept fraction.

## What this estimates — and what it can and cannot show

> **This tool encodes the hypothesis as parameters; it does not test it.** Short-form video
> is *defined* here as the highest-switching modality, and switching is *defined* to cost
> memory. So the ordering below is largely a consequence of those (sourced, but partly
> assumed) inputs — not an independent confirmation. Read every number as *"**if** the
> fragmentation/interference literature holds at these magnitudes, **then** …"*, never as
> proof.

Monte-Carlo over all parameter ranges (1 year @ 1 h/day, 4000 draws). **"Ordering stable in"**
is the share of random parameter draws that preserve the ordering — i.e. how insensitive it
is to the *magnitudes* of the assumptions, **not** evidence the assumptions are true:

| Claim | Ordering stable in (95% CI) | Caveat |
|---|---|---|
| Short-form video keeps the smallest fraction of what's consumed | **100%** [99.9–100] of draws | structurally near-inevitable: short video's switch-rate prior (40–130/hr) does not overlap the others' (≤12/hr), and the penalty scales with switching. `boundary.mjs` reports where this breaks once the ranges overlap |
| short video retains the lowest stock | 94% [93–95] | holds *despite* short video having the highest modelled throughput — so this is the conservative direction |
| reading > single-genre video (stock) | 81% [80–82] | throughput-driven, **not** a quality claim (modality ~neutral) |
| "especially harmful for children" | — | an unmeasured **prior** (see below), not a finding — report only as a conditional |

Kept fraction (adult, 1 h/day): short video **9.5% → 2.0% → 0.7%** (1 mo / 1 yr / 5 yr) vs
reading 46.7% → 41.4% → 31.7% (converged resolution `n_steps = 1000`). Heavier use is worse;
children worse still *if* the (unmeasured) age prior holds. The 6-month-and-beyond collapse is
driven mostly by the `interference_decay` *and* `permastore_floor` priors, not by the measured
(Wei 2026) effect — the app's sensitivity panel and `estimator/sensitivity.mjs` quantify how much.

**Key calibration anchor:** Wei, Liu, Wang, Li & Dong (2026), *npj Science of Learning*
(N=57; DOI 10.1038/s41539-025-00399-y): a continuous 10-min video vs. seven short clips
of the *same content and duration* yielded **66% vs 43%** recall — a ~35% loss from
**fragmentation alone**. This pins the interference coefficient `kappa ≈ 0.8`.

**Rejected myth:** the "people retain 10% of what they read vs 95% of what they watch"
figures are fabricated (Treichler percentages on Dale's Cone) and are **not** used.

**Children:** weaker interference control before ~age 12 (Hamilton 2022, *WIREs*) plus
smaller WM capacity / slower processing (Cowan 2016) are encoded as age multipliers.
Because the penalty grows with switching, this makes short video disproportionately worse
for children — but no study directly measures a larger short-video *content-retention*
deficit in children, so the magnitude is a **prior**, swept for sensitivity.

> This tool **estimates** retention from prior empirical work; it is not itself an
> experiment and is not proof. Every parameter is tagged `empirical` / `derived` /
> `prior` in [`estimator/parameters.json`](estimator/parameters.json).

---

## Run it

```bash
npm install        # first time only (live-server)
npm run dev        # serves on http://localhost:3000
```

- **App (animated):** open <http://localhost:3000/>
  Press ▶ to watch the daily habit run: each tank fills with **retained** idea-units while
  the faint outline tracks **consumed** (a ↑ means consumption ran off the top — you saw far
  more than you kept). Controls: play/pause, reset, **duration**, **daily use**, **age
  group**, speed, interference `κ` slider, and a 5–95% uncertainty band.
- **Legacy app (illustrative only):** <http://localhost:3000/legacy/index.legacy.html>

> The page `fetch()`es `parameters.json`, so it must be served over HTTP, not `file://`.

### Headless / numbers only

```bash
node estimator/run.mjs          # accumulation table across durations, hours/day, age
node estimator/sweep.mjs        # joint worst-case + Monte-Carlo robustness (with 95% CIs)
node estimator/boundary.mjs     # where the ordering BREAKS once switch-rate ranges overlap
node estimator/sensitivity.mjs  # Sobol first-order / total-order variance attribution
```

---

## Project layout

```
index.html                 ← the estimator app (animated; loads estimator/view.mjs)
estimator/
  parameters.json          ← sourced parameter ledger (empirical / derived / prior)
  model.mjs                ← pure retention model (no magic numbers)
  run.mjs, sweep.mjs       ← CLI: point estimate + robustness (with 95% CIs)
  boundary.mjs             ← CLI: where the ordering breaks once switch ranges overlap
  sensitivity.mjs          ← CLI: Sobol first-order / total-order variance attribution
  test.mjs                 ← regression test: re-derives the headline numbers (npm test)
  view.mjs                 ← animation engine (Chart.js + canvas tanks)
  README.md                ← estimator details, calibration, caveats
legacy/                    ← preserved legacy "Neuro Tank Simulator" (unvalidated, kept local):
  index.legacy.html        ← legacy entry point
  src/, styles/, data/     ← legacy engine/UI. Self-contained; safe to delete if unneeded.
```

## Audits

This project has been through repeated independent audits — the legacy app was retired for
confirmation-bias and structural (unfair) code paths, and the current estimator has been
re-audited for framing, load-bearing priors, numerics, and publication-readiness. The audit
reports (`AUDIT_REPORT*.md`, `AUDIT_SCIENTIFIC_PUBLICATION_*.md`) are **kept local by choice**
to avoid shipping bulky internal critique with the tool, but **their existence is stated here
openly and they are available on request** — they are not silently withheld. The honesty
mechanisms they recommended (provenance tags, the "encodes-not-tests" banner, the sensitivity
panel, the boundary/Sobol analyses) are all live in the published app.

## Honest limitations

- "Idea-units" are treated as **fungible**, so absolute *stock* conflates quality with
  quantity. The robust, hypothesis-relevant signal is the **kept fraction** and the
  **ordering** — not the absolute count.
- The short-video anchor (Wei et al. 2026) is a **single study**, one lab, university
  students, ~10-min session with near-immediate recall; long-term decay is extrapolated.
- `interference_decay`, the per-modality `permastore_floor` (except deep-reading ~0.32,
  Bahrick 1984), `eta0`, and the age multipliers are **priors** (swept), not measured.
- Within-session fatigue for long daily sessions is not modelled (linear in hours).


