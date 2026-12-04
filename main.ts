// Undervisited Radar: Rank the Next Roblox Breakout — make.fun bounty
// u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4
//
// Input : MAKEFUN_INPUT_DIR/<id>.in (default /input) — one JSON snapshot
//         {"snapshot_date": "YYYY-MM-DD", "games": [...]} per file.
// Output: MAKEFUN_OUTPUT_DIR/<id>.out (default /output) — {"ranked": [ids]},
//         at most 10 eligible game ids (< 25,000 visits), likeliest first.
//         An empty list is a valid answer (used for weeks where nothing breaks out).
//
// Method: a logistic-regression ranker fitted offline on the kit's 12 public
// practice snapshots (2,325 eligible games, 68 breakouts; leave-one-case-out
// dev score 72/96 at the 0.4 bar, 9/12 cases passed). Per game it measures:
//   - winsorised Theil-Sen slope of log daily visits (growth, spike-robust),
//   - recent level vs the visits still needed to reach 100,000,
//   - staying power: favorites share and average session length,
//   - smoothness of the growth curve (log-fit R^2, share of up-days, residual
//     spread) and whether the last day sits far above the recent median,
//   - penalties for an isolated one-day spike (max > 8x median), for sudden
//     recent acceleration (a spike signature: 0 breakouts in 144 such games),
//     and for very short history (<= 4 days since release).
// Picks are the games whose fitted breakout probability is >= 0.20, top 10.
// Week gate: when the whole platform is flat/falling (platform last-7/first-7
// visits < 1.07 AND the median game's last-7/first-7 ratio < 0.92) the answer
// is the empty list — in the practice set that combination fires exactly on
// the three nothing-broke-out weeks and on no breakout week.
//
// Determinism: no clock, no randomness, no network, no dependencies — two
// runs write identical bytes. Runtime is far under the 2 s per-case cap
// (a few ms per snapshot on 1 CPU). Node 22, standard library only.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Logistic weights, fitted offline on the 12 public practice snapshots
// (Newton logistic regression, L2 lambda 2.0). Feature order is the order
// built in scoreGame below.
const WEIGHTS = [
  -2.119998, 1.463217, 1.14788, 0.825267, 0.412993, 0.064401, -1.362815,
  0.147233, -0.886219, -0.444408, -0.558086, 1.433953, -0.038523, -0.708351,
  0.550192,
];
const TAU = 0.2; // minimum fitted breakout probability to be picked
const MAX_PICKS = 10;
const ELIGIBLE_VISITS = 25000;
const BREAKOUT_VISITS = 100000;

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return 0;
  const m = Math.floor(n / 2);
  return n % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function clip(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

// Median of all pairwise slopes — robust to a single spike day.
function theilSen(ys) {
  const slopes = [];
  for (let i = 0; i < ys.length; i++) {
    for (let j = i + 1; j < ys.length; j++) slopes.push((ys[j] - ys[i]) / (j - i));
  }
  return slopes.length === 0 ? 0 : median(slopes);
}

// Ordinary least squares on y over x = 0..n-1; returns [slope, r2, residSd].
function olsFit(ys) {
  const n = ys.length;
  if (n < 2) return [0, 0, 0];
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += i;
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let den = 0;
  let num = 0;
  for (let i = 0; i < n; i++) {
    den += (i - mx) * (i - mx);
    num += (i - mx) * (ys[i] - my);
  }
  const b = den === 0 ? 0 : num / den;
  const a = my - b * mx;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    ssTot += (ys[i] - my) * (ys[i] - my);
    const r = ys[i] - (a + b * i);
    ssRes += r * r;
  }
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;
  const residSd = Math.sqrt(ssRes / Math.max(1, n - 2));
  return [b, r2, residSd];
}

function scoreGame(g) {
  const d = Array.isArray(g.daily_visits) ? g.daily_visits : [];
  const n = d.length;
  if (n === 0) return -Infinity;
  const days = typeof g.days_since_release === 'number' && g.days_since_release >= 1
    ? g.days_since_release
    : n;
  const start = Math.max(0, n - days);
  const vals = d.slice(start);
  const m = vals.length;
  if (m === 0) return -Infinity;
  const med = median(vals) || 1;
  // Winsorise: cap each day at 4x the median so one spike day cannot
  // manufacture a slope or a level.
  const yw = vals.map((v) => Math.log(Math.min(v, 4 * med) + 1));
  const slope = clip(theilSen(yw), -0.05, 0.35);
  const [, r2, residSd] = olsFit(yw);
  const tsRecent = m >= 3 ? theilSen(yw.slice(-7)) : 0;
  const tsEarly = m >= 3 ? theilSen(yw.slice(0, 7)) : 0;
  const accel = tsRecent - tsEarly;
  let up = 0;
  for (let i = 1; i < m; i++) if (vals[i] > vals[i - 1]) up++;
  const upFrac = up / Math.max(1, m - 1);
  const med7 = median(vals.slice(-7)) || 1;
  const lastMed7 = vals[m - 1] / Math.max(1, med7);
  const visits = typeof g.visits === 'number' ? g.visits : 0;
  const needPerDay = (BREAKOUT_VISITS - visits) / 30;
  const lvlNeed = med7 / Math.max(1, needPerDay);
  const fav = clip(g.favorites / Math.max(1, visits), 0, 0.15);
  const sess = clip(typeof g.avg_session_min === 'number' ? g.avg_session_min : 0, 0, 35);
  const spike = Math.max(...vals) / Math.max(1, med);
  const short = m <= 3 ? 1 : m === 4 ? 0.5 : 0;

  const x = [
    1,
    slope * 10,
    Math.log(Math.max(lvlNeed, 0.005)),
    fav * 10,
    sess / 10,
    Math.log(Math.max(days, 1)) / Math.log(10),
    spike > 8 ? 1 : 0,
    slope * 10 * fav * 10,
    Math.max(0, slope * 10 - 1.5),
    r2,
    upFrac,
    Math.log(clip(lastMed7, 0.2, 4)),
    Math.min(accel, 0) * 10,
    Math.min(residSd, 0.8),
    -short,
  ];
  let z = 0;
  for (let i = 0; i < WEIGHTS.length; i++) z += WEIGHTS[i] * x[i];
  z = clip(z, -30, 30);
  return 1 / (1 + Math.exp(-z));
}

// True when the week looks like a nothing-broke-out week: the platform as a
// whole is flat/falling and the median game is shrinking. Only evaluated on
// full 14-day snapshots (the hidden format); shorter examples skip the gate.
function isQuietWeek(games) {
  if (!games.every((g) => Array.isArray(g.daily_visits) && g.daily_visits.length >= 14)) {
    return false;
  }
  let first7 = 0;
  let last7 = 0;
  const ratios = [];
  for (const g of games) {
    const d = g.daily_visits;
    const f = d.slice(0, 7).reduce((a, b) => a + b, 0);
    const l = d.slice(7, 14).reduce((a, b) => a + b, 0);
    first7 += f;
    last7 += l;
    if (f > 200) ratios.push(l / f);
  }
  const plat = last7 / Math.max(1, first7);
  const medRatio = ratios.length === 0 ? 1 : median(ratios);
  return plat < 1.07 && medRatio < 0.92;
}

function rankSnapshot(snapshot) {
  const games = Array.isArray(snapshot.games) ? snapshot.games : [];
  if (isQuietWeek(games)) return [];
  const scored = [];
  for (const g of games) {
    if (typeof g.visits !== 'number' || g.visits >= ELIGIBLE_VISITS) continue;
    if (typeof g.id !== 'string') continue;
    const p = scoreGame(g);
    if (p >= TAU) scored.push([p, g.id]);
  }
  scored.sort((a, b) => (b[0] - a[0]) || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return scored.slice(0, MAX_PICKS).map(([, id]) => id);
}

function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outputDir, { recursive: true });
  const files = readdirSync(inputDir).filter((f) => f.endsWith('.in')).sort();
  for (const file of files) {
    const id = file.slice(0, -3);
    let ranked = [];
    try {
      const snapshot = JSON.parse(readFileSync(join(inputDir, file), 'utf8'));
      ranked = rankSnapshot(snapshot);
    } catch {
      ranked = [];
    }
    writeFileSync(join(outputDir, `${id}.out`), `${JSON.stringify({ ranked })}\n`);
  }
}

main();
