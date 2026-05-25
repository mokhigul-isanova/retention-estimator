# Full Technical & Scientific Audit — Retention Estimator

**Date:** 2026-05-25
**Auditor:** independent re-audit (Claude)
**Subject:** `neuro-tank-simulator` repo → *Retention Estimator* (daily-habit knowledge-retention model)
**Commit audited:** working tree at `4a0f4d5` + uncommitted changes (see [§9](#9-repository-hygiene--release-readiness))
**Scope:** model, parameters, scientific basis, CLI tooling, tests, visualization, documentation, repo hygiene.

> **Filename note:** despite the project's intent to keep audits local, this file is **not** ignored by
> `git` — `.gitignore` lists the prior reports by **exact filename**, not the `AUDIT_REPORT*.md` glob the
> README implies, so any *new* audit (including this one) shows up as untracked and would be committed
> unless added explicitly. See finding **F-10**.

---

## 1. Executive summary & verdict

The Retention Estimator is a small, **unusually honest** quantitative model. It estimates how much
knowledge a daily media habit (short-form video / single-genre video / reading) leaves you with over
1 month–5 years. I evaluated every layer and **re-ran every script**; the engineering is clean, the
numbers reproduce exactly, the literature is real and accurately cited, and — critically — the project
**openly states that it encodes its hypothesis rather than testing it**, backing that admission with
its own boundary and Sobol analyses.

**Verdict — the tool may be certified only as:**

> *A transparent, reproducible quantitative **illustration** of a memory-retention hypothesis under
> stated, partly-assumed parameters, plus an honest robustness/boundary analysis of an ordering.*

It must **not** be certified as *evidence for* the hypothesis "short-form video harms memory,
especially in children." Its central result is **true by construction** (see [§3](#3-the-central-scientific-finding-the-headline-is-structural)),
and the model's authors say so themselves. The audit confirms that framing is honest and held
consistently across all surfaces.

**Quality scores (1–5):**

| Dimension | Score | One-line basis |
|---|---|---|
| Engineering / reproducibility | 4.5 | Clean, seeded, no magic numbers; all 15 tests pass; one release-hygiene gap |
| Scientific transparency / honesty | 5 | Best-in-class: discloses the structural inevitability of its own result |
| Literature grounding | 4 | Citations real & accurate; but headline rides on unmeasured priors, not the anchor |
| Numerical correctness | 4 | Converged; Sobol self-check passes; one formula/code doc mismatch |
| Claim discipline | 4.5 | Strong "encodes-not-tests" framing; minor overstatement of what's "calibrated" |

**No correctness bug** that changes a published number was found. The defects are **one documentation/code
mismatch**, **release-hygiene gaps**, and **several places where the framing could still over-credit the
empirical anchor**. Details below.

---

## 2. What I did (method)

- Read all source: `model.mjs`, `parameters.json`, `run.mjs`, `sweep.mjs`, `boundary.mjs`,
  `sensitivity.mjs`, `test.mjs`, `view.mjs`, `index.html`, both `README.md` files, `package.json`, `.gitignore`.
- **Ran every script** (`run`, `test`, `sweep`, `boundary`, `sensitivity`) — outputs in [§8](#8-reproduction-log).
- **Independently re-derived** load-bearing numerical claims with throwaway scripts (since deleted):
  - convergence of the headline kept-fractions vs `n_steps` (100 → 16 000);
  - the κ = 0.8 calibration arithmetic from Wei et al.'s 43%/66%;
  - the per-modality encoded fraction, `iotaLoad`, and trace half-lives;
  - the **age × modality interaction** (child/adult kept-fraction ratios, and which age multiplier carries it).
- Static-reviewed the view layer (every DOM id referenced by `view.mjs` exists in `index.html`).
- Checked the literature against my own knowledge for fabrication/misattribution.

---

## 3. The central scientific finding: the headline is *structural*

The headline — *"short-form video keeps the smallest fraction of what's consumed: 100% of parameter
draws"* — is **true by construction**, not discovered. The project's own `boundary.mjs` proves it, and I reproduced it:

- **Disjoint supports.** Short video's `switch_rate_per_hr` prior is **[40, 130]/hr**; the others' are **≤12/hr** —
  *no overlap*. Its decay exponent `b` prior is **[0.10, 0.20]** vs others' **[0.02, 0.08]** — *no overlap*.
  So short video is *defined* to be worst on **two independent axes** simultaneously.
- **Decomposition** (`boundary.mjs §3`, reproduced): forcing short video's parameters to single-genre's,
  one axis at a time, the 1-yr kept-fraction climbs `1.98% → 16.95%` (switch) `→ 24.77%` (+b) `→ 35.39%`
  (+η₀) — i.e. it equals single-genre *only* once every baked-in difference is removed. **Switching alone
  does not produce the result.**
- **Once supports overlap** the "100%" collapses: sharing the switch range [1,12] drops P(short worst) to
  **91.2%**; also sharing the `b` range drops it to **67.7%**.

This is the single most important fact about the tool, and **it is disclosed prominently** (README banner,
`index.html` robustness note, `boundary.mjs`, `parameters.json` literature notes). That disclosure is what
makes the project defensible. **The audit's job is to ensure no downstream use silently drops it.**

---

## 4. Model (`estimator/model.mjs`)

**Design (strong).** One shared formula for all three modalities; modalities differ *only* through sourced
parameters, never code paths — this directly fixes the structural unfairness for which the legacy app was
retired. No magic numbers (all constants come from `parameters.json`). Pure functions, easy to test.

**Mechanics, verified:**
- `interferencePenalty = 1/(1+κ·switch/ref)` — encoding loss. Clamp on `eta0·f` is correct (never binds in
  practice; max η₀·f ≈ 0.68).
- `retentionWithFloor`: power-law `(1+βt)^(−b/β)` × retroactive interference `exp(−iotaLoad·t)`, **floored**
  by a flat `max(decay, floor)`. The flat-floor choice (vs an earlier rising smoothstep) is **correct and
  well-justified** in the docstring [model.mjs:50-57](estimator/model.mjs#L50-L57): a rising ramp combined with
  interference let dead traces "recover" (non-monotone). Flat floor → monotone non-increasing. Good call.
- `accumulate`: front-loaded grid `times[i] = D·(i/(n−1))^1.4` concentrates resolution early where decay is
  fastest — sound numerical design. Total deposited intake telescopes to `dailyEncoded·D` **independent of n**,
  so `kept = retained/presented` is internally consistent at every resolution.

**What the model actually does at long horizons (I derived this; it matters):** for short video at 1 h/day,
`iotaLoad ≈ 0.015/day` → an interference half-life of **~46 days**. Beyond ~3 months a short-video trace is
**entirely at the permastore floor (0.02)**. So the 5-year short-video number is `floor × recent intake`,
governed by **two priors** (the floor and the interference rate) — **not** by the Wei-measured encoding
effect, which governs only the *immediate* penalty. This is exactly what the app's sensitivity panel says;
the model behaves as advertised.

**Issues:**

- **(Minor, documentation/code mismatch — see [§10 F-1](#f-1-formula-shown--formula-implemented-smoothstep)):** the
  canonical formula line still prints `floor·smoothstep(age/t_consolidate)` while the code uses a flat floor.
- **(Minor, modelling assumption):** `iotaLoad ∝ hours_per_day` means a 3 h/day **reader** suffers 3× the
  retroactive-interference erosion of a 1 h/day reader *on all prior traces*. For coherent, low-switch
  material this sign is debatable (massed exposure to a coherent topic tends to consolidate, not interfere).
  The effect is numerically tiny for reading (low switch rate), so it does not distort results — but the
  *mechanism's generality* is an unstated assumption. Worth a one-line caveat.

---

## 5. Parameters & provenance (`estimator/parameters.json`)

**Strong:** every constant carries `status ∈ {empirical, derived, prior}`, a source, and (for priors) a
swept range. The `_meta` block is an honest mini-methods section. The fabricated "95% video / 10% reading"
myth is **explicitly rejected and not used** — a genuine integrity highlight.

**Provenance accuracy (spot-checked against my knowledge):**

| Citation | Use | Assessment |
|---|---|---|
| Murre & Dros (2015) PLoS ONE 10:e0120644 | power-law β, decay exponents | Real; DOI correct; appropriate |
| Wixted & Ebbesen (1991) | power-law form | Real; correct |
| Bahrick (1984) JEP:General | permastore floor (reading ~0.32) | Real; ~32% deep-material plateau is faithful |
| Brysbaert (2019) JML 109 | 238 wpm → reading ideas/hr | Real; **238 wpm is the actual figure** — accurate |
| Craik & Lockhart (1972), Underwood (1957), Ophir 2009, Uncapher & Wagner 2018, Mayer 2009, Cowan 2016 | direction-setting | All real, correctly directional |
| **Wei et al. (2026) npj Sci. Learn., N=57** | κ calibration anchor | Single study; see caveat below |

**Calibration check (reproduced):** solving `0.65 = 1/(1+κ·40/60)` gives **κ = 0.808 ≈ 0.8** ✓.
`f_interference(40/hr) = 0.652`, matching Wei's 43/66 = 0.652 ✓.

**Caveat the docs under-state — calibration is extrapolated.** κ is fit at **40 switches/hr** (the
experiment: 7 clips/10 min ≈ 42/hr) but the model **applies it at the default 90/hr**, where
`f_interference = 0.45` — i.e. the encoding penalty is **extrapolated ~2× beyond the only measured point**,
through a nonlinear function. The single-study limitation is disclosed; the *extrapolation past the
calibration point* is not. (Low-severity, but it sharpens "what's measured.")

**Prior inventory (all swept, correctly labelled `prior`):** `interference_decay`, per-modality
`permastore_floor` (except reading), `eta0` for short video, switch rates for the long-form modalities,
and **all age multipliers**. The labelling is honest and complete.

---

## 6. CLI tooling (`run` / `sweep` / `boundary` / `sensitivity`)

All four run clean. Highlights:

- **`run.mjs`** — point estimates at the converged `n_steps`. Reproduces the README table exactly.
- **`sweep.mjs`** — joint worst-case + 4000-draw Monte-Carlo with **Wilson 95% CIs** and a rule-of-three
  edge bound. Seeded (`mul32`, seed 12345) → reproducible. Honestly states CIs are *binomial sampling*
  uncertainty only, not prior-choice uncertainty.
- **`boundary.mjs`** — the scientific conscience of the project: demonstrates the 100% is structural and finds
  the conditional/falsifiable claim. Excellent, and rare.
- **`sensitivity.mjs`** — Saltelli/Jansen Sobol indices with a **built-in correctness check**: `ideas_per_hour`
  must have S≈ST≈0 because kept-fraction is throughput-invariant. **It does** (S=0.000, ST=0.000) — this
  simultaneously validates the model *and* the estimator. Sum of first-order Sᵢ ≈ 0.97 (mostly additive).

**Sobol result (reproduced) — important for claim discipline:**

| Factor | Sᵢ | STᵢ | status |
|---|---|---|---|
| **switch_rate_per_hr** | **0.485** | 0.571 | empirical (behavioural) |
| **interference_decay** | **0.262** | 0.299 | **prior (unmeasured)** |
| eta0 | 0.167 | 0.182 | prior/empirical |
| kappa *(the Wei anchor)* | **0.044** | 0.053 | empirical |
| b, permastore_floor, ideas_per_hour | ≤0.006 | ≤0.022 | — |

**Reading:** the headline magnitude rides on one behavioural input (switch rate) and one **unmeasured prior**
(interference_decay). The Wei-calibrated κ — the thing the docs foreground as the empirical anchor — is
**nearly inert** (Sᵢ=0.044). The README *does* acknowledge the collapse is "driven mostly by the
interference_decay and permastore_floor priors, not the measured (Wei) effect," so this is disclosed —
but it means **"calibrated to Wei 2026" oversells how much the empirical anchor carries.** (See [§10 F-3](#f-3-the-anchor-carries-little-of-the-headline).)

**Minor:** Sobol uses pseudo-random sampling (mulberry32), not a low-discrepancy Sobol sequence (noted as a
refinement in the script), and runs at the coarse `N_MC=240` while point figures use n=1000 (noted as
resolution-invariant for orderings). Both acceptable and disclosed.

---

## 7. Tests (`estimator/test.mjs`) & numerical convergence

**Tests pass (15/15).** The suite is a **regression** harness (re-derives the README's headline numbers
from `parameters.json`), the ordering check, and a monotonicity check (heavier use → lower kept%). It is
honestly scoped: *"No assertions about the truth of the model — only that the code keeps producing the
numbers the docs quote."* Good discipline.

**Convergence (independently verified):**

| n_steps | short (1 yr) | single | reading | short (5 yr) |
|---|---|---|---|---|
| 100 | 2.084% | 35.50% | 41.52% | 0.785% |
| 1000 *(quoted)* | 1.977% | 35.39% | 41.44% | 0.659% |
| 8000 | 1.968% | 35.38% | 41.43% | ~0.649% |
| 16000 | 1.967% | 35.38% | 41.43% | — |

- **1-year figures are well converged** (<0.5% relative, n=1000→16000). ✓
- The README's claim *"kept-fractions change <1% from n=1000 to n=8000"* holds in **absolute
  percentage-points everywhere**; in **relative** terms the **5-year short-video** series moves ~1.5%
  (0.659%→~0.649%) — marginally above 1% relative, but the **quoted 0.7% is rounding-robust** at the stated
  1-decimal precision. No published number changes. (Recommend stating "absolute pp" to be unambiguous.)

**Test gaps (minor):** the harness does not pin the `sweep`/`boundary`/`sensitivity` outputs (e.g. the
"100%", "91.2%", "S=0 for ideas_per_hour"), so drift in those scripts would be silent. Adding a couple of
seeded assertions there would close the loop.

**Cosmetic drift:** reading @ 1 month computes **46.6%** but both READMEs quote **46.7%** (within the
test's ±0.15 tolerance, so green). Trivial — update the doc to 46.6%.

---

## 8. Reproduction log

| Script | Result | Match to docs |
|---|---|---|
| `node estimator/run.mjs` | short 9.5/2.0/0.7% kept (1mo/1yr/5yr); reading 46.6/41.4/31.7%; child<teen<adult | ✓ (reading-1mo 46.6 vs doc 46.7) |
| `node estimator/test.mjs` | **All 15 checks passed** | ✓ |
| `node estimator/sweep.mjs` | P(short keeps least)=**100%** [99.92–100]; lowest stock=94.2%; reading>single=81.0% | ✓ exact |
| `node estimator/boundary.mjs` | supports disjoint on switch & b; overlap drops 100→91.2→67.7% | ✓ exact |
| `node estimator/sensitivity.mjs` | switch_rate Sᵢ=0.485, interference_decay 0.262, **ideas_per_hour 0.000** | ✓ self-check passes |

Everything the documentation quotes reproduces. No discrepancy beyond the 46.6/46.7 rounding.

---

## 9. Visualization layer (`index.html` + `estimator/view.mjs`)

**Static review (no defects that break the app):** every DOM id referenced by `view.mjs` (`duration`,
`hours`, `age`, `speed`, `kappa`, `bands`, `play`, `reset`, `gaugeToggle`, `tanksCanvas`, `lineChart`,
`robust`, `pointEst`, `sens`, `ledger`, `litNotes`, `ageCaveat`, …) exists in `index.html`. Boot path,
event wiring, and graceful HTTP-only error banner are all present and coherent.

**Strengths:**
- The **κ slider, age caveat, robustness table, sensitivity panel, and full parameter ledger** are all live
  in the UI — the honesty mechanisms are shipped, not just documented.
- The **"% kept" vs "retained stock"** toggle correctly separates the throughput-invariant signal (kept
  fraction) from the quality-conflating one (stock). The overflow ↑ arrow is a nice honest cue that
  consumption "ran off the top."
- The in-app sensitivity panel (interference-prior OFF / floor-prior OFF / both OFF) directly shows users
  how prior-dependent the long-horizon numbers are. Genuinely good science communication.
- The robustness note in `index.html` repeats the **"encodes the hypothesis; does not test it"** banner and
  explains the disjoint switch-rate supports. Consistent with the READMEs.

**Caveats (minor):**
- The interactive figures use **coarse resolution** (`N=160` display, `N=48` for in-app MC, `N=80` for the
  sensitivity panel) for speed, vs the canonical `n=1000`. This is disclosed in the point-estimate caption
  ("canonical converged figures are from `node estimator/run.mjs`"). Acceptable, but users comparing the
  animated numbers to the README may see ~0.1pp differences.
- Chart.js is loaded from a **CDN** with no SRI hash / no offline fallback. For a tool that pitches
  reproducibility, pinning + integrity hash (or vendoring) would be more robust. Low severity.

---

## 9. Repository hygiene & release readiness

**Resolved since prior audits (good):** `.gitignore` now **explicitly un-ignores `README.md`** with a comment
explaining the honest top-level narrative must ship with the calculator. The earlier "hidden README" concern
is addressed.

**Open gaps:**

- **(Major, release-readiness) The honesty tooling is not committed.** `git ls-files` shows the committed tree
  contains **neither `README.md`, nor `estimator/boundary.mjs`, nor `estimator/sensitivity.mjs`** — they are
  untracked working-tree files (`??` in `git status`). The published README's "Run it" section *instructs
  users to run* `boundary.mjs` and `sensitivity.mjs`, and the whole honesty case leans on them. **A fresh
  clone of the committed tree would have a broken README and be missing the two scripts that prove the
  result is structural.** These must be committed before any release/push. (The model/sweep/test changes are
  also uncommitted but those are modifications to tracked files.)
- **(Info) Audits + `legacy/` remain gitignored.** This is now a *defensible, documented* choice: the README
  states the audit reports exist and are available on request, and `legacy/` (548 K, ~21 files, ~10× the live
  line count, unvalidated) is excluded with a comment. No longer a transparency problem — just confirm the
  README's "available on request" promise is honoured operationally.
- **(Info, benign) `estimator/index.html`** is a 0-second meta-refresh redirect to the site root — harmless,
  not an orphan.
- **(Info) `package.json`** `version` is `2.0.0` but the only commit is "Initial commit"; `lint` is a stub.
  Cosmetic.

---

## 10. Findings, severity-ranked

### Critical
*None.* No defect changes a published number or misrepresents the science in a way the docs don't already flag.

### Major

**F-1. Formula shown ≠ formula implemented (`smoothstep`).**
The canonical equation printed in **four** places —
[README.md:33](README.md#L33), [estimator/README.md:25](estimator/README.md#L25),
[parameters.json:5](estimator/parameters.json#L5), [model.mjs:16](estimator/model.mjs#L16) — shows
`cohort(age) = max(power-law·exp(−iota·age), floor·smoothstep(age/t_consolidate))`. The **code uses a flat
floor**: `Math.max(pl, floor)` ([model.mjs:71](estimator/model.mjs#L71)) — **no smoothstep**. The prose 20
lines below each formula *explains* the smoothstep was deliberately removed, so this is a stale headline
equation, not a logic bug — but anyone transcribing the displayed formula gets a different (non-monotone)
model. **Fix:** change the four formula lines to `max(power-law·exp(−iota·age), floor)` and keep `t_consolidate`
only in the prose note. *Reproducibility/correctness-of-documentation; cheap to fix.*

**F-2. Release-readiness: honesty scripts + top README are uncommitted** (see [§9](#9-repository-hygiene--release-readiness)).
Commit `README.md`, `estimator/boundary.mjs`, `estimator/sensitivity.mjs` (and the model/sweep/test edits)
before publishing, or the shipped tree contradicts its own instructions.

### Minor

**F-3. The anchor carries little of the headline.** Sobol Sᵢ(κ)=0.044 vs Sᵢ(interference_decay)=0.262 (a
prior). The long-horizon collapse is prior-driven; "calibrated to Wei 2026" should be phrased so readers
don't infer the *magnitude* is measured. (Partially disclosed already.)

**F-4. κ extrapolated beyond its calibration point** (fit at 40/hr, applied at 90/hr through a nonlinear
penalty). Add one caveat line.

**F-5. Age effect is one-sided in the model.** I verified the "disproportionately worse for kids" interaction
**is real** in the output (child/adult kept-ratio **0.66 for short video vs 0.82 for reading**), and it is
carried by `kappa_mult` acting on the encoding penalty — a genuine emergent interaction, as claimed. **But**
the dominant **long-horizon** term, `iotaLoad`, takes **no age multiplier** ([model.mjs:106](estimator/model.mjs#L106)).
So by the model's *own* rationale (children have weaker interference control, Hamilton 2022), the long-run
child harm is arguably **under-modelled**, since the age penalty never enters the term that dominates the
5-year result. Note this asymmetry; it's the opposite of an over-claim, but it's an internal inconsistency
between rationale and implementation.

**F-6. `iotaLoad ∝ hours/day` applies to all modalities,** implying more daily reading erodes old memories
faster. Numerically negligible for reading, but the mechanism's sign is debatable for coherent material —
add a caveat.

**F-7. Convergence claim wording.** State "<1% in **absolute percentage points**"; the 5-yr short series
moves ~1.5% *relative* (rounding-robust, but the current wording is ambiguous).

**F-8. Doc drift:** reading @ 1 month is **46.6%** (computed), quoted **46.7%** in both READMEs.

**F-9. CDN dependency** (Chart.js) without SRI/offline fallback; **test suite** does not pin
sweep/boundary/sensitivity outputs; `package.json` `lint` is a stub. (Engineering polish.)

**F-10. `.gitignore` uses literal filenames, not globs.** It lists `AUDIT_REPORT.md`,
`AUDIT_REPORT_ESTIMATOR.md`, `AUDIT_REPORT_REVIEW_2026-05-24.md`, `AUDIT_SCIENTIFIC_PUBLICATION_2026-05-24.md`
— exact names — whereas the README's *Audits* section describes them as `AUDIT_REPORT*.md` /
`AUDIT_SCIENTIFIC_PUBLICATION_*.md` (globs). Verified with `git check-ignore`: a new report such as this one
is **not** ignored and appears as untracked, so it would be committed/pushed unless added by hand. If "keep
audits local" is the intended policy, switch `.gitignore` to globs (`AUDIT_REPORT*.md`,
`AUDIT_SCIENTIFIC_PUBLICATION_*.md`). Low severity, but it directly affects the "kept local by choice"
guarantee the README makes.

---

## 11. What the tool can and cannot claim (certification)

**Can support, honestly:**
- *"**If** the fragmentation/interference literature holds at these magnitudes, **then** a high-switching
  short-video habit retains a far smaller fraction of consumed material than coherent long-form video or
  reading — robustly across the assumed ranges, and even in a joint worst case."*
- *"The ordering is **structurally driven** by the assumption that short-form video switches topics far more
  often, and that switching costs memory."* (The tool quantifies and bounds this — see `boundary.mjs`.)
- *A transparent, reproducible **illustration** and **robustness/boundary analysis** of that hypothesis.*

**Cannot claim:**
- ❌ *"This is evidence that short video harms memory."* The result is **true by construction** (disjoint
  parameter supports on two axes); a model calibrated to a conclusion cannot be evidence *for* it.
- ❌ *"Reading beats single-genre video"* as a quality claim — it's throughput-driven and not robust (81%),
  as the docs already say.
- ❌ *"Especially harmful for children"* as a finding — the age effect is a **labelled prior** (direction
  only); the app says so, and F-5 shows the model even under-weights it in the dominant term.
- ❌ Any **absolute** "idea-units retained" as a real quantity — idea-units are fungible by assumption; only
  the **kept fraction** and **ordering** are the intended signals (disclosed).

**This matches the project's own published stance** ("encodes the hypothesis; does not test it"). The audit's
core recommendation is simply: **never let that banner be dropped downstream**, and **fix F-1/F-2** so the
shipped artifact lives up to it.

---

## 12. Recommendations (prioritised)

1. **Fix F-1**: correct the four `smoothstep` formula lines to the flat-floor `max(…, floor)` actually used.
2. **Fix F-2**: commit `README.md`, `boundary.mjs`, `sensitivity.mjs` (+ tracked-file edits) before release.
3. **Sharpen claim language** (F-3/F-4): say the *immediate* penalty is Wei-calibrated while the *long-horizon*
   magnitude is prior-driven and κ is extrapolated past 40/hr.
4. **Add caveats** for F-5 (age effect absent from `iotaLoad`) and F-6 (`iotaLoad ∝ hours` for coherent material).
5. **Harden tests**: pin the headline `sweep`/`boundary`/`sensitivity` outputs with seeded assertions.
6. **Polish** (F-7/F-8/F-9/F-10): convergence wording, 46.6% doc fix, SRI/vendoring for Chart.js, and switch
   `.gitignore` to globs so the "audits kept local" policy actually covers new reports.

---

## 13. Bottom line

This is a **well-engineered, scientifically literate, and refreshingly self-critical** model. Its
distinguishing virtue — rare in advocacy-adjacent tools — is that it **builds the case against its own
headline** (`boundary.mjs`, the Sobol panel, the "encodes-not-tests" banners) and labels every unmeasured
prior. The audit found **no number-changing bug**; the substantive issues are a **stale displayed formula**,
a **release-hygiene gap** (the honesty tooling isn't committed yet), and a few places where the framing could
still **over-credit the empirical anchor** relative to what the variance attribution shows.

Certify it as a **transparent quantitative illustration and robustness analysis under stated assumptions** —
**not** as evidence for the hypothesis. With F-1 and F-2 fixed, it is publication-ready in that capacity.
