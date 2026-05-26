/**
 * view.mjs — ANIMATED daily-habit retention estimator.
 *
 * Press Play to run a daily habit (chosen hours/day) over a chosen duration:
 * each step adds that period's intake while power-law forgetting + retroactive
 * interference erode prior intake. Tanks show retained idea-units (fill) vs
 * consumed (outline); the chart draws the retained-knowledge curves over time.
 *
 * Reuses Chart.js (same library as the legacy ChartView) but is driven entirely
 * by the clean estimator core (model.mjs + parameters.json). No MemoryEngine.
 */
import { accumulate, val } from "./model.mjs";

// Colour-blind-safe palette (Okabe & Ito 2008) — must stay in sync with the CSS vars
// --short / --single / --reading in index.html.
const COLORS = { short_video: "#e8590c", single_genre_video: "#56b4e9", reading: "#009e73" };
const ORDER = ["short_video", "single_genre_video", "reading"];
const N = 160;                                   // display resolution
const SPEED = { slow: 22, normal: 11, fast: 4.5 }; // seconds to sweep the whole habit
const DROP_BASE = 14;          // raindrops/sec for the highest-volume modality
const DROP_GRAY = "#64748b";   // "will be forgotten" drops (gray)

let PARAMS, AGE = "adult", lineChart = null;
let TANK_MODE = "stock";   // 'stock' = retained idea-units (shared scale) | 'kept' = % of consumed retained
let SERIES = {};   // SERIES[key] = {times, retained, presented}
let TIMES = [], SCALE = 1, CHART_MAX = 1, BANDS = null;
let drops = [], maxIPH = 1;            // raindrop particles + busiest ideas/hr (for spawn scaling)
const spawnAcc = [0, 0, 0];
const sim = { running: false, pos: 0, k: 0, lastTs: 0, done: false };
// Honour the OS "reduce motion" preference: render the final, fully-run state statically
// instead of auto-animating. The animation is decorative — every value it shows is also in
// the chart, the tanks, and the text readouts — so nothing is lost for these users.
const REDUCED = typeof window !== "undefined" && window.matchMedia
  && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ── helpers ─────────────────────────────────────────────────────────────────
const el = (id) => document.getElementById(id);
const num = (id) => parseFloat(el(id).value);
const ageMults = () => {
  const a = PARAMS.age_groups[AGE];
  return { kappa_mult: val(a.kappa_mult), eta0_mult: val(a.eta0_mult), b_mult: val(a.b_mult) };
};
const gWithKappa = () => ({ ...PARAMS.global, kappa: { value: num("kappa") } });

function fmtDays(d) {
  if (d < 1) return "< 1 d";
  if (d < 30) return `${Math.round(d)} d`;
  if (d < 365) return `${(d / 30).toFixed(d < 60 ? 1 : 0)} mo`;
  return `${(d / 365).toFixed(1)} y`;
}
function fmtNum(n) {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n)}`;
}
function setCaption() {
  el("tankCaption").textContent = TANK_MODE === "kept"
    ? "Each tank = % of consumed idea-units still retained (0–100%) — directly comparable across modalities."
    : "Heights share one scale (max retained). A ↑ over a tank means consumption ran off the top — you saw far more than you kept.";
}

// ── reproducible PRNG ────────────────────────────────────────────────────────
function mulberry32(a){return function(){a|=0;a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}

// ── recompute the three habit curves for current settings ──────────────────--
function recompute() {
  const g = gWithKappa(), age = ageMults();
  const dur = num("duration"), hrs = num("hours");
  SERIES = {};
  for (const key of ORDER) SERIES[key] = accumulate(PARAMS.modalities[key], g, hrs, dur, age, N);
  TIMES = SERIES[ORDER[0]].times;
  CHART_MAX = Math.max(...ORDER.map((k) => SERIES[k].retained[N - 1])) * 1.15 || 1;
  SCALE = CHART_MAX;   // tanks share the retained scale
  maxIPH = Math.max(...ORDER.map((k) => val(PARAMS.modalities[k].ideas_per_hour)));
}

// ── Monte-Carlo robustness at end of habit ───────────────────────────────────
function monteCarlo(draws = 2000) {
  const rnd = mulberry32(12345), U = (lo, hi) => lo + (hi - lo) * rnd();
  const samp = (f) => (f && f.range ? U(f.range[0], f.range[1]) : val(f));
  const age = ageMults(), dur = num("duration"), hrs = num("hours");
  let worstStock = 0, worstKept = 0, readGtSingle = 0;
  for (let d = 0; d < draws; d++) {
    const g = {
      beta: PARAMS.global.beta, switch_ref_per_hr: PARAMS.global.switch_ref_per_hr,
      permastore: PARAMS.global.permastore,
      kappa: { value: samp(PARAMS.global.kappa) },
      interference_decay: { value: samp(PARAMS.global.interference_decay) },
    };
    const r = {};
    for (const k of ORDER) {
      const s = PARAMS.modalities[k];
      const m = {
        eta0: { value: samp(s.eta0) }, b: { value: samp(s.b) },
        switch_rate_per_hr: { value: samp(s.switch_rate_per_hr) },
        ideas_per_hour: { value: samp(s.ideas_per_hour) },
        permastore_floor: { value: samp(s.permastore_floor) },
      };
      const a = accumulate(m, g, hrs, dur, age, 48);
      const L = a.retained.length - 1;
      r[k] = { stock: a.retained[L], kept: a.retained[L] / a.presented[L] };
    }
    const wS = ORDER.reduce((w, k) => (r[k].stock < r[w].stock ? k : w), ORDER[0]);
    const wK = ORDER.reduce((w, k) => (r[k].kept < r[w].kept ? k : w), ORDER[0]);
    if (wS === "short_video") worstStock++;
    if (wK === "short_video") worstKept++;
    if (r.reading.stock > r.single_genre_video.stock) readGtSingle++;
  }
  return { worstStock: worstStock / draws, worstKept: worstKept / draws, readGtSingle: readGtSingle / draws, N: draws };
}

// ── optional uncertainty band (retained), computed on demand ─────────────────
function computeBands(draws = 400) {
  const rnd = mulberry32(777), U = (lo, hi) => lo + (hi - lo) * rnd();
  const samp = (f) => (f && f.range ? U(f.range[0], f.range[1]) : val(f));
  const age = ageMults(), dur = num("duration"), hrs = num("hours");
  const acc = Object.fromEntries(ORDER.map((k) => [k, Array.from({ length: N }, () => [])]));
  for (let d = 0; d < draws; d++) {
    const g = {
      beta: PARAMS.global.beta, switch_ref_per_hr: PARAMS.global.switch_ref_per_hr,
      permastore: PARAMS.global.permastore,
      kappa: { value: samp(PARAMS.global.kappa) },
      interference_decay: { value: samp(PARAMS.global.interference_decay) },
    };
    for (const k of ORDER) {
      const s = PARAMS.modalities[k];
      const m = {
        eta0: { value: samp(s.eta0) }, b: { value: samp(s.b) },
        switch_rate_per_hr: { value: samp(s.switch_rate_per_hr) },
        ideas_per_hour: { value: samp(s.ideas_per_hour) },
        permastore_floor: { value: samp(s.permastore_floor) },
      };
      const a = accumulate(m, g, hrs, dur, age, N);
      for (let i = 0; i < N; i++) acc[k][i].push(a.retained[i]);
    }
  }
  const pctl = (arr, p) => { const s = [...arr].sort((x, y) => x - y); return s[Math.floor(p * s.length)]; };
  BANDS = Object.fromEntries(ORDER.map((k) => [k, acc[k].map((a) => ({ p05: pctl(a, 0.05), p95: pctl(a, 0.95) }))]));
}

// ── tanks (canvas 2D) ────────────────────────────────────────────────────────
const cv = () => el("tanksCanvas");
function sizeCanvas() {
  const c = cv(), dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth || 700, h = 250;
  c.width = w * dpr; c.height = h * dpr;
  c.getContext("2d").setTransform(dpr, 0, 0, dpr, 0, 0);
}
function geom() {
  const c = cv(), dpr = window.devicePixelRatio || 1;
  const w = c.width / dpr, h = c.height / dpr;
  const pad = 26, gap = 30, vw = (w - pad * 2 - gap * 2) / 3, top = 44, vh = h - top - 30;
  return { w, h, vw, top, vh, xs: ORDER.map((_, i) => pad + i * (vw + gap)) };
}
/** water-surface y for tank i at the current step, honouring TANK_MODE */
function surfaceY(key, G) {
  const r = SERIES[key].retained[sim.k], p = SERIES[key].presented[sim.k];
  const frac = TANK_MODE === "kept" ? (p > 0 ? r / p : 0) : Math.min(1, r / SCALE);
  return G.top + G.vh * (1 - frac);
}
/** Spawn + advance raindrops; colour = retained (tank colour) vs forgotten (gray). */
function updateDrops(dt) {
  if (!SERIES[ORDER[0]]) return;
  const G = geom(), k = sim.k;
  if (sim.running && !sim.done) {
    ORDER.forEach((key, i) => {
      const rate = DROP_BASE * (val(PARAMS.modalities[key].ideas_per_hour) / maxIPH);
      const p = SERIES[key].presented[k], r = SERIES[key].retained[k];
      const keptFrac = p > 0 ? r / p : 0;
      spawnAcc[i] += dt * rate;
      while (spawnAcc[i] >= 1 && drops.length < 340) {
        spawnAcc[i] -= 1;
        const keep = Math.random() < keptFrac;
        drops.push({
          i, x: G.xs[i] + 6 + Math.random() * (G.vw - 12),
          y: G.top - 4 - Math.random() * 10, vy: 95 + Math.random() * 75,
          color: keep ? COLORS[key] : DROP_GRAY,
        });
      }
    });
  }
  for (const d of drops) d.y += d.vy * dt;
  const surf = ORDER.map((key) => surfaceY(key, G));
  drops = drops.filter((d) => d.y < surf[d.i] - 1 && d.y < G.top + G.vh);
}
function drawDrops(ctx) {
  ctx.save(); ctx.lineWidth = 2; ctx.lineCap = "round";
  for (const d of drops) {
    ctx.strokeStyle = d.color;
    ctx.globalAlpha = d.color === DROP_GRAY ? 0.5 : 0.9;
    ctx.beginPath(); ctx.moveTo(d.x, d.y - 6); ctx.lineTo(d.x, d.y); ctx.stroke();
  }
  ctx.restore();
}

function drawTanks() {
  const c = cv(); if (!c || !TIMES.length) return;
  const G = geom(), { vw, top, vh, h } = G;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, G.w, h);
  const k = sim.k;
  ORDER.forEach((key, i) => {
    const x = G.xs[i];
    const retained = SERIES[key].retained[k], presented = SERIES[key].presented[k];
    const keptFrac = presented > 0 ? retained / presented : 0;
    let fillFrac, overflow = false;
    if (TANK_MODE === "kept") { fillFrac = keptFrac; }            // 0–100% gauge, self-contained
    else { fillFrac = Math.min(1, retained / SCALE); overflow = presented > SCALE; }
    const waterTop = top + vh * (1 - fillFrac);
    // vessel
    ctx.strokeStyle = "#334155"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + vh); ctx.lineTo(x + vw, top + vh); ctx.lineTo(x + vw, top); ctx.stroke();
    // retained water
    if (fillFrac > 0.002) {
      ctx.save(); ctx.beginPath(); ctx.rect(x + 1, top, vw - 2, vh); ctx.clip();
      ctx.fillStyle = COLORS[key] + "cc";
      ctx.beginPath(); ctx.moveTo(x, waterTop);
      for (let px = 0; px <= vw; px += 4) ctx.lineTo(x + px, waterTop + Math.sin((px * 0.7) / 8 + sim.pos * 6 + i) * 2.2);
      ctx.lineTo(x + vw, top + vh); ctx.lineTo(x, top + vh); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    // overflow arrow (stock mode only — consumption ran off the top)
    if (overflow) {
      ctx.fillStyle = "#94a3b8"; ctx.font = "12px JetBrains Mono, monospace"; ctx.textAlign = "center";
      ctx.fillText("↑", x + vw / 2, top - 30);
    }
    // labels
    ctx.textAlign = "center";
    const kept = (100 * keptFrac).toFixed(1);
    ctx.fillStyle = COLORS[key]; ctx.font = "700 16px JetBrains Mono, monospace";
    ctx.fillText(TANK_MODE === "kept" ? `${kept}%` : `${fmtNum(retained)}`, x + vw / 2, top - 16);
    ctx.fillStyle = "#94a3b8"; ctx.font = "10px JetBrains Mono, monospace";
    ctx.fillText(TANK_MODE === "kept"
      ? `${fmtNum(retained)} of ${fmtNum(presented)} kept`
      : `kept ${kept}% of ${fmtNum(presented)}`, x + vw / 2, top - 3);
    ctx.font = "11px JetBrains Mono, monospace";
    ctx.fillText(PARAMS.modalities[key].label.split("(")[0].trim(), x + vw / 2, h - 9);
  });
  drawDrops(ctx);
}

// ── chart ─────────────────────────────────────────────────────────────────--
function buildChart() {
  const labels = TIMES.map(fmtDays);
  const datasets = [];
  const showBands = el("bands").checked && BANDS;
  for (const key of ORDER) {
    if (showBands) {
      datasets.push({ label: key + "_hi", data: BANDS[key].map((b) => +b.p95.toFixed(1)), borderColor: "transparent", backgroundColor: COLORS[key] + "1f", pointRadius: 0, fill: "+1", order: 3 });
      datasets.push({ label: key + "_lo", data: BANDS[key].map((b) => +b.p05.toFixed(1)), borderColor: "transparent", backgroundColor: COLORS[key] + "1f", pointRadius: 0, fill: false, order: 3 });
    }
    datasets.push({
      label: PARAMS.modalities[key].label.split("(")[0].trim(),
      data: TIMES.map(() => null), borderColor: COLORS[key], backgroundColor: COLORS[key],
      borderWidth: 2.5, tension: 0.2, pointRadius: TIMES.map(() => 0), order: 1, _key: key,
    });
  }
  if (lineChart) lineChart.destroy();
  lineChart = new Chart(el("lineChart"), {
    type: "line", data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { labels: { color: "#94a3b8", filter: (i) => !i.text.includes("_") } }, tooltip: { enabled: false } },
      scales: {
        y: { min: 0, suggestedMax: CHART_MAX, title: { display: true, text: "retained idea-units", color: "#64748b" },
             grid: { color: "rgba(51,65,85,.5)" }, ticks: { color: "#64748b" } },
        x: { grid: { color: "rgba(51,65,85,.25)" }, ticks: { color: "#64748b", maxTicksLimit: 9, autoSkip: true } },
      },
    },
  });
}
function revealChart(k) {
  if (!lineChart) return;
  for (const ds of lineChart.data.datasets) {
    if (!ds._key) continue;
    const arr = SERIES[ds._key].retained;
    ds.data = arr.map((v, i) => (i <= k ? +v.toFixed(1) : null));
    ds.pointRadius = arr.map((_, i) => (i === k ? 4 : 0));
  }
  lineChart.update("none");
}

// ── readouts ─────────────────────────────────────────────────────────────────
function updateLive() {
  el("clock").textContent = TIMES.length ? fmtDays(TIMES[sim.k]) : "—";
  el("phase").textContent = sim.done ? "done" : sim.running ? "running" : "ready";
  el("progressBar").style.width = `${(100 * sim.k / (N - 1)).toFixed(1)}%`;
  el("live").innerHTML = ORDER.map((key) => {
    const r = SERIES[key].retained[sim.k], p = SERIES[key].presented[sim.k];
    const kept = p > 0 ? (100 * r / p).toFixed(1) : "0";
    return `<div><span style="color:${COLORS[key]}">${fmtNum(r)}</span> retained · ${kept}% kept — ${PARAMS.modalities[key].label.split("(")[0].trim()}</div>`;
  }).join("");
}

// ── robustness + ledger ──────────────────────────────────────────────────────
function buildRobust(mc) {
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  const ok = (b) => (b ? "verdict-ok" : "verdict-warn");
  el("robust").innerHTML = `
    <tr><th>Claim</th><th>Ordering stable in</th></tr>
    <tr><td><b>short video retains least (by fraction kept)</b></td><td class="${ok(mc.worstKept > 0.95)}">${pct(mc.worstKept)}</td></tr>
    <tr><td>short video retains least (by stock)</td><td class="${ok(mc.worstStock > 0.9)}">${pct(mc.worstStock)}</td></tr>
    <tr><td>reading &gt; single-genre (stock)</td><td>${pct(mc.readGtSingle)} <span class="sub">(throughput-driven)</span></td></tr>`;
  const dur = num("duration"), hrs = num("hours"), L = N - 1;
  const pe = ORDER.map((k) => {
    const r = SERIES[k].retained[L], p = SERIES[k].presented[L];
    return `${k.replace(/_/g, " ")}: ${fmtNum(r)} kept (${(100 * r / p).toFixed(1)}%)`;
  }).join(" · ");
  el("pointEst").innerHTML = `End of ${fmtDays(dur)} @ ${hrs} h/day, <b>${PARAMS.age_groups[AGE].label}</b> — ${pe}. <span class="sub">(${mc.N.toLocaleString()} draws; interactive estimate at coarse resolution — canonical converged figures (n=${val(PARAMS.global.n_steps)}) are from <code>node estimator/run.mjs</code>)</span>`;
}
function ledgerRow(label, f) {
  const rng = f.range ? ` <span class="sub">[${f.range[0]}–${f.range[1]}]</span>` : "";
  return `<tr><td>${label}</td><td><code>${val(f)}</code>${rng}</td>
    <td><span class="badge ${f.status ?? ""}">${f.status ?? ""}</span> <span class="sub">${(f.source ?? "").slice(0, 82)}…</span></td></tr>`;
}
function buildLedger() {
  const rows = [ledgerRow("β forgetting scale", PARAMS.global.beta), ledgerRow("κ interference (encoding)", PARAMS.global.kappa), ledgerRow("interference decay (retroactive)", PARAMS.global.interference_decay)];
  for (const key of ORDER) {
    const m = PARAMS.modalities[key];
    rows.push(`<tr><td colspan="3" style="color:${COLORS[key]};padding-top:8px"><b>${m.label}</b></td></tr>`);
    rows.push(ledgerRow("η₀ encoding", m.eta0), ledgerRow("b decay", m.b), ledgerRow("switches/hr", m.switch_rate_per_hr), ledgerRow("ideas/hr", m.ideas_per_hour), ledgerRow("permastore floor", m.permastore_floor));
  }
  const ag = PARAMS.age_groups[AGE];
  if (AGE !== "adult") {
    rows.push(`<tr><td colspan="3" style="color:var(--accent);padding-top:8px"><b>Age modifiers — ${ag.label}</b></td></tr>`);
    rows.push(ledgerRow("κ ×", ag.kappa_mult), ledgerRow("η₀ ×", ag.eta0_mult), ledgerRow("b ×", ag.b_mult));
  }
  el("ledger").innerHTML = `<tr><th>parameter</th><th>value</th><th>basis</th></tr>` + rows.join("");
  const notes = [...PARAMS._meta.literature_notes];
  if (AGE !== "adult") notes.push("AGE: " + PARAMS.age_groups._note);
  el("litNotes").innerHTML = notes.map((n) => `• ${n}`).join("<br>");
}

// ── age caveat (kids/teens) — the age effect is a labelled prior, not a finding ──
function setAgeCaveat() {
  const c = el("ageCaveat");
  if (!c) return;
  if (AGE === "adult") { c.style.display = "none"; return; }
  const who = AGE === "child" ? "children" : "teens";
  c.style.display = "";
  c.innerHTML = `⚠ The age effect is a <b>labelled prior</b>: no study directly measures a larger ` +
    `short-video <i>content-retention</i> deficit in ${who}. These curves show what the model does ` +
    `<i>if</i> younger users have weaker interference control (Hamilton 2022) and smaller working ` +
    `memory (Cowan 2016) — direction only, magnitude assumed. Read it as a conditional, not a result.`;
}

// ── interference-prior sensitivity: how much of the gap is the unmeasured prior? ──
// Recomputes end-of-habit kept% with interference_decay at its current value vs 0.
// The gap between the two columns is the share of short video's collapse that is the
// retroactive-interference PRIOR rather than the measured (Wei 2026) encoding effect.
function buildSensitivity() {
  const age = ageMults(), dur = num("duration"), hrs = num("hours");
  const base = gWithKappa();
  const noInterf = { ...base, interference_decay: { value: 0 } };
  const keptEnd = (m, g) => { const a = accumulate(m, g, hrs, dur, age, 80); const L = a.retained.length - 1; return 100 * a.retained[L] / a.presented[L]; };
  const rows = ORDER.map((k) => {
    const m = PARAMS.modalities[k];
    const mNoFloor = { ...m, permastore_floor: { value: 0 } };   // floor prior OFF
    return {
      k, label: m.label.split("(")[0].trim(),
      full:      keptEnd(m, base),
      noInterf:  keptEnd(m, noInterf),
      noFloor:   keptEnd(mNoFloor, base),
      noBoth:    keptEnd(mNoFloor, noInterf),
    };
  });
  el("sens").innerHTML =
    `<tr><th>modality</th><th>full model</th><th>interference prior OFF</th><th>permastore-floor prior OFF</th><th>both priors OFF</th></tr>` +
    rows.map((r) => `<tr><td style="color:${COLORS[r.k]}">${r.label}</td>` +
      `<td>${r.full.toFixed(1)}%</td><td>${r.noInterf.toFixed(1)}%</td>` +
      `<td>${r.noFloor.toFixed(1)}%</td><td>${r.noBoth.toFixed(1)}%</td></tr>`).join("");
}

// ── animation loop ────────────────────────────────────────────────────────--
function loop(ts) {
  const dt = sim.lastTs ? Math.min((ts - sim.lastTs) / 1000, 0.1) : 0;
  sim.lastTs = ts; sim.pos += sim.running ? 0 : 0;   // keep wave alive subtly
  if (sim.running && !sim.done) {
    sim.pos += dt / SPEED[el("speed").value];
    if (sim.pos >= 1) { sim.pos = 1; sim.done = true; sim.running = false; el("play").textContent = "▶ Replay"; }
    const nk = Math.min(N - 1, Math.floor(sim.pos * (N - 1)));
    if (nk !== sim.k) { sim.k = nk; revealChart(sim.k); updateLive(); }
  } else if (!REDUCED) {
    sim.pos += dt * 0.05;   // gentle idle wave motion (suppressed under reduced-motion)
  }
  updateDrops(dt);
  drawTanks();
  requestAnimationFrame(loop);
}

// ── controls ─────────────────────────────────────────────────────────────────
function reset() {
  sim.running = false; sim.done = false; sim.pos = 0; sim.k = 0;
  drops = []; spawnAcc.fill(0);
  el("play").textContent = "▶ Play";
  revealChart(0); updateLive();
}
// Jump straight to the fully-run end state without animating (reduced-motion path).
// CRITICAL: revealChart()/drawTanks() only render up to sim.k, so sim.k MUST be the last
// frame here — otherwise the chart and tanks would render empty for reduced-motion users.
function revealFull() {
  sim.running = false; sim.done = true; sim.pos = 1; sim.k = N - 1;
  drops = []; spawnAcc.fill(0);
  el("play").textContent = "▶ Replay";
  revealChart(sim.k); updateLive();
}
function playPause() {
  if (sim.done) { reset(); }
  sim.running = !sim.running;
  el("play").textContent = sim.running ? "⏸ Pause" : (sim.done ? "▶ Replay" : "▶ Play");
}
function refreshModel({ bands = false } = {}) {
  recompute();
  if (bands && el("bands").checked) computeBands();
  buildChart();
  revealChart(sim.k);
  buildRobust(monteCarlo());
  buildSensitivity();
  buildLedger();
  setAgeCaveat();
  updateLive();
}

// ── boot ─────────────────────────────────────────────────────────────────────
async function boot() {
  PARAMS = await (await fetch(new URL("./parameters.json", import.meta.url))).json();
  const H = PARAMS.habit;
  el("duration").innerHTML = H.duration_days_options.map((d, i) => `<option value="${d}" ${d === H.default_duration_days ? "selected" : ""}>${H.duration_labels[i]}</option>`).join("");
  el("hours").innerHTML = H.hours_per_day_options.map((h) => `<option value="${h}" ${h === H.default_hours_per_day ? "selected" : ""}>${h} h/day</option>`).join("");
  el("duration").value = String(H.default_duration_days);   // ensure a value even if no auto-select
  el("hours").value = String(H.default_hours_per_day);

  sizeCanvas();
  recompute();
  buildChart();
  buildRobust(monteCarlo());
  buildSensitivity();
  buildLedger();
  reset();
  if (REDUCED) revealFull();   // reduced-motion: show the finished state, don't auto-animate
  setCaption();
  setAgeCaveat();

  const reModel = (withBands) => () => refreshModel({ bands: withBands });
  el("play").addEventListener("click", playPause);
  el("reset").addEventListener("click", reset);
  el("gaugeToggle").addEventListener("click", () => {
    TANK_MODE = TANK_MODE === "stock" ? "kept" : "stock";
    el("gaugeToggle").textContent = TANK_MODE === "stock" ? "Show % kept" : "Show retained stock";
    setCaption();
  });
  el("speed").addEventListener("change", () => {});
  el("duration").addEventListener("change", reModel(true));
  el("hours").addEventListener("change", reModel(true));
  el("age").addEventListener("change", () => { AGE = el("age").value; refreshModel({ bands: true }); });
  el("kappa").addEventListener("input", () => { el("kappaVal").textContent = num("kappa").toFixed(2); refreshModel({ bands: true }); });
  el("bands").addEventListener("change", () => { if (el("bands").checked) computeBands(); buildChart(); revealChart(sim.k); });
  window.addEventListener("resize", sizeCanvas);

  requestAnimationFrame(loop);
}

boot().catch((e) => {
  document.body.insertAdjacentHTML("afterbegin",
    `<div style="background:#7f1d1d;color:#fff;padding:10px">Load error: ${e.message}. Serve over HTTP (e.g. <code>npm run dev</code>).</div>`);
  console.error(e);
});
