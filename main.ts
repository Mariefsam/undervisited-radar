// Undervisited Radar — rank the eligible Roblox games most likely to pass
// 100,000 visits within 30 days of the snapshot.
//
// Method: a logistic-regression ranker fitted offline on the 12 public
// practice snapshots (2,325 eligible games, 68 breakouts), Newton/IRLS with
// L2 lambda 1.0 on standardized features. Each game is scored from its
// 14-day visit curve, computed over its ACTIVE days only (leading zeros are
// pre-release days, so a 3-day-old launch is judged on its 3 real days):
//   slope       winsorised Theil-Sen slope of log daily visits (growth)
//   proj        log(30 * recent median / visits still needed to reach 100k)
//   fav         favorites share (favorites / visits)
//   sess        average session length, minutes
//   r2, resid   smoothness of the log-growth curve (OLS fit, residual spread)
//   up          share of day-to-day increases
//   last_vs_med log(last day / recent median) — a last-day jump
//   spike       1 when the max day exceeds 6x the recent median
//   accel       recent-7-day slope minus overall slope
//   lvl         log recent median level
//   trend       log(mean of last 3 active days / mean of first 3 active days)
// Games with fitted probability >= 0.25 are picked, likeliest first, at
// most 10. In a week where the platform as a whole is flat/falling AND the
// median game is falling, we answer [] — in practice that fires exactly on
// the nothing-broke-out weeks and on no breakout week.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, basename } from "node:path";

const IN = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const THRESH = 0.25;

// Fitted offline (see header). Order: intercept, then one weight per
// feature in the order listed above.
const W: number[] = [
  -6.258706600836606,
  0.5174821374101748, 0.9816283532309307, 0.4686299415149536,
  0.29014481176964413, -0.12995181773536782, -0.7767577834707192,
  -0.26170444799063347, 0.32383022516930243, -1.2452595867507124,
  -0.03498640514484647, 0.9237330915599296, 1.622778399439649,
];
const MU: number[] = [
  0.007850246391377429, -3.500217003522074, 0.052467210006016916,
  13.898709677419369, 0.3847713037230718, 0.2130354647761334,
  0.4556823487146062, 0.15132858192775306, 0.09204301075268817,
  -0.007049061877722349, 4.576187485413601, 0.19190933380787498,
];
const SD: number[] = [
  0.0898411413193206, 1.5409284292090912, 0.029846974926636672,
  7.748135707201991, 0.3352302541336889, 0.21197789317881746,
  0.193914969723175, 0.6543498733474639, 0.28908665642721443,
  0.10973243683590561, 1.4690936425816468, 0.8208057791468376,
];

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Linear-interpolation percentile (0..100) of an already-sorted array.
function percentile(sorted: number[], p: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  if (n === 1) return sorted[0];
  const rank = (p / 100) * (n - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

function theilSen(xs: number[]): number {
  const n = xs.length;
  if (n < 2) return 0;
  const slopes: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      slopes.push((xs[j] - xs[i]) / (j - i));
    }
  }
  return median(slopes);
}

// OLS of y on x (with intercept); returns [R^2, residual sd].
function olsR2(xs: number[], ys: number[]): [number, number] {
  const n = xs.length;
  if (n < 3) return [0, 0];
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) * (xs[i] - mx);
    sxy += (xs[i] - mx) * (ys[i] - my);
  }
  if (sxx === 0) return [0, 0];
  const b = sxy / sxx;
  const a = my - b * mx;
  let ssTot = 0, ssRes = 0;
  for (let i = 0; i < n; i++) {
    ssTot += (ys[i] - my) * (ys[i] - my);
    const r = ys[i] - (a + b * xs[i]);
    ssRes += r * r;
  }
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;
  return [r2, Math.sqrt(ssRes / n)];
}

interface Game {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
}

// Feature vector, in the same order as W/MU/SD.
function features(g: Game): number[] {
  const d = g.daily_visits.map((x) => Number(x) || 0);
  const n = d.length;
  const age = Math.max(1, g.days_since_release | 0);
  const na = Math.max(1, Math.min(n, age));
  const act = d.slice(n - na); // active days only
  const lv = act.map((x) => Math.log(x + 1));
  let lvW = lv;
  if (lv.length >= 4) {
    const s = [...lv].sort((a, b) => a - b);
    const lo = percentile(s, 2.5);
    const hi = percentile(s, 97.5);
    lvW = lv.map((v) => Math.min(Math.max(v, lo), hi));
  }
  const slope = theilSen(lvW);
  const medAct = median(act);
  const need = Math.max(1, 100000 - g.visits);
  const proj = Math.log((30 * medAct + 1) / need);
  const fav = g.visits > 0 ? g.favorites / g.visits : 0;
  const sess = g.avg_session_min;
  const idx: number[] = [];
  for (let i = 0; i < act.length; i++) idx.push(i);
  const [r2, resid] = olsR2(idx, lv);
  let ups = 0, tot = 0;
  for (let i = 0; i + 1 < act.length; i++) {
    if (act[i] > 0 || act[i + 1] > 0) {
      tot++;
      if (act[i + 1] > act[i]) ups++;
    }
  }
  const up = tot > 0 ? ups / tot : 0;
  const last = d[d.length - 1];
  const lastVsMed = Math.log((last + 1) / (medAct + 1));
  const mx = act.length ? Math.max(...act) : 0;
  const spike = medAct > 0 && mx > 6 * medAct ? 1 : 0;
  const slope7 = theilSen(act.slice(-7).map((x) => Math.log(x + 1)));
  const accel = slope7 - slope;
  const lvl = Math.log(medAct + 1);
  const last3mean =
    act.slice(-3).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(3, act.length));
  const first3mean =
    act.slice(0, 3).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(3, act.length));
  const trend = Math.log((last3mean + 1) / (first3mean + 1));
  return [
    slope, proj, fav, sess, r2, resid, up,
    lastVsMed, spike, accel, lvl, trend,
  ];
}

function probability(g: Game): number {
  const f = features(g);
  let z = W[0];
  for (let j = 0; j < f.length; j++) {
    z += W[j + 1] * ((f[j] - MU[j]) / SD[j]);
  }
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

function rankSnapshot(snap: { games: Game[] }): string[] {
  const games = snap.games;
  // Week gate: platform flat/falling AND the median game falling -> nothing
  // breaks out this week; answer [].
  let totFirst = 0, totLast = 0;
  const ratios: number[] = [];
  for (const g of games) {
    const d = g.daily_visits;
    const f7 = d.slice(0, 7).reduce((a, b) => a + b, 0);
    const l7 = d.slice(-7).reduce((a, b) => a + b, 0);
    totFirst += f7;
    totLast += l7;
    if (f7 > 0) ratios.push(l7 / f7);
  }
  const plat = totFirst > 0 ? totLast / totFirst : 1;
  const med = median(ratios);
  if (plat < 1.07 && med < 0.92) return [];

  const scored: { p: number; id: string }[] = [];
  for (const g of games) {
    if (!(g.visits < 25000)) continue;
    const p = probability(g);
    if (p >= THRESH) scored.push({ p, id: String(g.id) });
  }
  scored.sort((a, b) => (b.p - a.p) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return scored.slice(0, 10).map((s) => s.id);
}

function main(): void {
  mkdirSync(OUT, { recursive: true });
  const only = process.argv[2];
  let files = readdirSync(IN).filter((f) => f.endsWith(".in")).sort();
  if (only) {
    const name = only.endsWith(".in") ? only : `${only}.in`;
    files = files.filter((f) => f === name);
    if (files.length === 0) files = [name];
  }
  for (const file of files) {
    const id = basename(file, ".in");
    let snap: { games: Game[] };
    try {
      snap = JSON.parse(readFileSync(join(IN, file), "utf8"));
    } catch {
      writeFileSync(join(OUT, `${id}.out`), JSON.stringify({ ranked: [] }));
      continue;
    }
    if (!snap || !Array.isArray(snap.games)) {
      writeFileSync(join(OUT, `${id}.out`), JSON.stringify({ ranked: [] }));
      continue;
    }
    const ranked = rankSnapshot(snap);
    writeFileSync(join(OUT, `${id}.out`), JSON.stringify({ ranked }));
  }
}

main();
