# Undervisited Radar

[![competition](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Mariefsam/undervisited-radar/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Mariefsam/undervisited-radar/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

Entry for the make.fun bounty [Undervisited Radar: Rank the Next Roblox Breakout](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4) — $500, 15 places, 1st $151. Deadline 6 Dec 2026 20:00 UTC / 7 Dec 2026 03:00 WIB; blind Round 1 closes 5 Dec 2026 00:25 UTC / 07:25 WIB.

## What it does

`main.ts` (Node.js 22, standard library only) reads one snapshot per run
from `<input>/<id>.in` and writes `<output>/<id>.out` as
`{"ranked": ["g123", ...]}` — at most 10 eligible games (under 25,000
visits), likeliest breakout first. Input/output dirs default to `/input` and
`/output` and can be overridden with `MAKEFUN_INPUT_DIR` /
`MAKEFUN_OUTPUT_DIR`. It scans the input dir for `*.in` files and processes
each (an optional `process.argv[2]` selects one case id). It never prints
the answer to stdout, uses no randomness and no clock, so two runs write
byte-identical outputs. Runtime is ~0.02 s per case (cap 2 s).

## Method

A logistic-regression ranker fitted offline on the 12 public practice
snapshots (2,325 eligible games, 68 breakouts), Newton/IRLS with L2
lambda 1.0 on standardized features. Each game is scored from its 14-day
visit curve, computed over its **active days only** (leading zeros are
pre-release days, so a 3-day-old launch is judged on its 3 real days):

- **slope** — winsorised Theil–Sen slope of log daily visits (growth, robust to a one-day spike)
- **proj** — log(30 × recent median / visits still needed to reach 100,000)
- **fav** — favorites share (favorites / visits); **sess** — average session length
- **r2, resid** — smoothness of the log-growth curve (OLS fit R², residual spread)
- **up** — share of day-to-day increases; **last_vs_med** — log(last day / recent median)
- **spike** — 1 when the max day exceeds 8× the recent median; **accel** — recent-7-day slope minus overall slope
- **lvl** — log recent median level; **trend** — log(mean of last 3 active days / mean of first 3 active days)

Games with fitted probability ≥ 0.25 are picked, likeliest first, at most
10. A week gate answers `[]` when the platform as a whole is flat/falling
(platform last-7/first-7 visits < 1.07) **and** the median game is falling
(median last-7/first-7 ratio < 0.92) — in practice that fires exactly on the
nothing-broke-out weeks and on no breakout week.

## Local test results

`grade-local --kit . --bot . --driver process` (Node v22.23.4), two
executions, L1 regrade reproduced byte for byte:

| case | score | bar | result |
| ---- | ----- | --- | ------ |
| ex1  | 1.0000 | 1.0 | pass |
| p01  | 0.2346 | 0.4 | **fail** |
| p02  | 0.4693 | 0.4 | pass |
| p03  | 0.7654 | 0.4 | pass |
| p04  | 0.5531 | 0.4 | pass |
| p05  | 0.5531 | 0.4 | pass |
| p06  | 0.4847 | 0.4 | pass |
| p07  | 0.7066 | 0.4 | pass |
| p08  | 0.8701 | 0.4 | pass |
| p09  | 0.8580 | 0.4 | pass |
| p10  | 1.0000 | 0.4 | pass (empty list) |
| p11  | 1.0000 | 0.4 | pass (empty list) |
| p12  | 1.0000 | 0.4 | pass (empty list) |

**Total: 92 / 100, 12 of 13 cases passed.** Leave-one-case-out validation
of the same model also passes 11 of 12 practice cases (88/96), so the
score is not an in-sample artefact.

## Known limitations

- **Quiet weeks are the weak spot.** p01 (2 breakouts) scores 0.235: one
  breakout is a 3-day-old launch whose daily visits were already declining
  (1195 → 954 → 810) and is indistinguishable from a dozen similar
  young high-level games that did not break out. A few games are flat at
  the snapshot and only start rising inside the 30 days after it — nothing
  in the snapshot can show those.
- The week gate is tuned on 3 empty weeks; a hidden nothing-broke-out week
  with a slightly rising platform (ratio just above 1.07) would not trigger
  it and would score 0 instead of 1.
- The model was fitted on simulated snapshots; hidden weeks are different
  simulated weeks, so exact per-case scores will vary.

## Files

- `main.ts` — the entry (Node.js 22, stdlib only)
- `README.md` — this file
- `LICENSE` — MIT License
- `.makefun/owner.json` — payout wallet
