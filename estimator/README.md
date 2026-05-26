# Retention Estimator (daily-habit model)

A small, transparent estimator of how much **knowledge a daily media habit leaves you
with over time**, for three modalities — short-form video, single-genre (normal-length)
video, and reading — grounded in the forgetting-curve, encoding, and interference
literature.

Decoupled from the legacy p5/Chart.js engine: one shared formula for all modalities,
no per-modality code paths, every constant sourced in `parameters.json`.

## Estimand & basis

- **Estimand:** `retained_stock(t)` = idea-units from a **daily habit** (h hours/day) still
  retrievable after the habit has run for a chosen duration. Reported alongside the
  **kept fraction** = retained / consumed.
- **Inputs:** duration (1 month / 6 months / 1 year / 5 years), daily use (0.5–3 h/day),
  age group (adult / teen / child).
- **One shared formula** for all modalities; they differ only through sourced parameters.

```
f_interference = 1 / (1 + kappa * switch_rate / switch_ref)        # encoding loss from switching
dailyEncoded   = hours_per_day * ideas_per_hour * clamp(eta0 * f_interference, 0, 1)
iotaLoad       = interference_decay * switch_rate * hours_per_day / switch_ref
cohort_retention(age) = max( (1+beta*age)^(-b/beta) * exp(-iotaLoad*age),   # power-law + retroactive interference
                             floor )                                        # flat Bahrick permastore (monotone)
retained_stock(t) = sum_over_days  dailyEncoded*dt * cohort_retention(t - day)
```

Each day deposits new idea-units; every past day's deposit decays by power-law forgetting
**plus retroactive interference** that grows with the habit's daily switching load. This
makes two honest things happen:
1. high-volume short video **cannot "volume-compensate"** its way to a high stock, and
2. **heavier daily use lowers the kept fraction** (Underwood 1957; Uncapher & Wagner 2018).

## What the literature established (and the corrections it forced)

1. **"95% video vs 10% reading" is a debunked myth** (Treichler / Dale's Cone). Not used.
2. **Modality is ~neutral** (video ≈ reading for matched content; e.g. MIT MITILI reported
   near-identical scores — the exact percentages were not independently verified and are not
   used as a calibration target; Mayer 2009). Reading and single-genre video are modelled as
   roughly equal.
3. **Short-video harm = fragmentation / rapid switching**, calibrated to a direct experiment:
   **Wei et al. (2026, *npj Science of Learning*, N=57)** — continuous 10-min video vs seven
   short clips of the *same content/duration* → **66% vs 43%** recall (~35% loss from
   fragmentation alone) → fixes `kappa ≈ 0.8`.
4. **Children** (`age=child`): weaker interference control before ~12 (Hamilton 2022) +
   smaller WM / slower processing (Cowan 2016) → short video disproportionately worse, but
   the magnitude is a **labelled prior**.

## Results (`node estimator/run.mjs`, adult, 1 h/day)

| Horizon | short video | single-genre | reading |
|---|---|---|---|
| 1 month | 9.5% kept | 42.7% | 46.6% |
| 1 year  | **2.0%** | 35.4% | 41.4% |
| 5 years | **0.7%** | 22.1% | 31.7% |

(Figures at the converged resolution `n_steps = 1000`; see `parameters.json`.) Heavier use is
worse (short video 1 yr: 3.4% → 2.0% → 1.2% → 0.9% kept from 0.5→3 h/day). Children worse
(1 yr @ 2 h/day short video: adult 1.2% → teen 1.0% → child 0.8%) — but the age effect is a
**labelled prior** (no study directly measures it); read it as a conditional.

## Robustness (`node estimator/sweep.mjs`, 1 yr @ 1 h/day, 4000 draws)

> **"Ordering stable in"** = share of draws that keep the ordering — insensitivity to the
> *magnitudes* of the assumptions, **not** evidence the assumptions are true. This estimator
> encodes the hypothesis as parameters; it does not test it.

| Claim | Ordering stable in (95% CI) |
|---|---|
| **short video keeps the smallest fraction** | **100%** [99.9–100] — but structurally near-inevitable: short video's switch-rate prior (40–130/hr) doesn't overlap the others' (≤12/hr) |
| short video has the lowest retained stock | 94% [93–95] — despite its highest modelled throughput (conservative direction) |
| reading > single-genre (stock) | 81% [80–82] — throughput-driven, **not** claimed |

CIs are binomial sampling uncertainty at the fixed seed; they do **not** capture prior-choice
(range/shape) uncertainty. The 100% is *by construction* (disjoint switch-rate supports), not a
discovery — `node estimator/boundary.mjs` reports the switch-rate contrast and κ at which the
ordering actually breaks, and `node estimator/sensitivity.mjs` gives Sobol variance attribution.

The **shape** half of that caveat is probed by `node estimator/priorshape.mjs`: re-running the
same draws under triangular and truncated-normal priors (peaked at each range's midpoint) leaves
the ordering claims intact, and the uniform prior turns out to be the **most conservative** choice
(e.g. P(short lowest stock) 94% → 99%, P(reading > single-genre) 81% → 90% as the priors peak).
Numerical convergence of the quoted figures is checked by `node estimator/convergence.mjs`.

## Run

```bash
npm run dev                      # serves the repo; open http://localhost:3000/
npm test                         # regression: re-derives the README headline numbers
node estimator/run.mjs           # accumulation table (durations, hours, age)
node estimator/sweep.mjs         # joint worst-case + Monte-Carlo robustness (with 95% CIs)
node estimator/boundary.mjs      # where does the ordering BREAK? (overlapping switch ranges)
node estimator/sensitivity.mjs   # Sobol first-order/total variance attribution
node estimator/convergence.mjs   # numerical convergence: canonical n=1000 vs n=8000 (mixed rel/abs tol)
node estimator/priorshape.mjs    # robustness to prior SHAPE: uniform vs triangular vs truncated-normal
```

The app animates the habit: press ▶ to watch each tank fill with **retained** idea-units
while the faint outline tracks **consumed** (a ↑ means consumption ran off the top — you
saw far more than you kept). Controls: play/pause, reset, **duration**, **daily use**,
**age**, speed, interference `κ`, and a 5–95% uncertainty band.

## Honest limitations

- "Idea-units" are treated as **fungible**, so absolute *stock* across modalities conflates
  quality with quantity — the robust, hypothesis-relevant signal is the **kept fraction**
  and the **ordering**, not the absolute count.
- `interference_decay`, the per-modality `permastore_floor` (except deep-reading ~0.32 from
  Bahrick 1984), `eta0`, and the age multipliers are **priors** (swept).
- The short-video anchor (Wei et al. 2026) is a single study; long-term decay is extrapolated.
- Within-session fatigue for long daily sessions is not modelled (linear in hours).
- Every parameter is tagged `empirical` / `derived` / `prior` in `parameters.json`.
