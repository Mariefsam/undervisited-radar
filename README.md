# Undervisited Radar: Rank the Next Roblox Breakout

![Competition](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)
![Rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Mariefsam/undervisited-radar/rank.svg)
![Reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Mariefsam/undervisited-radar/reward.svg)

Entry for the make.fun bounty
[Undervisited Radar: Rank the Next Roblox Breakout](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
($500, 15 places, 1st $151). Deadline **6 Dec 2026 20:00 UTC / 7 Dec 2026
03:00 WIB**; Round 1 blind closes **5 Dec 2026 00:25 UTC / 07:25 WIB**.

## What it does

`main.ts` (Node 22, standard library only, no network) reads one snapshot
per run — `MAKEFUN_INPUT_DIR/<id>.in` (default `/input`) — and writes
`MAKEFUN_OUTPUT_DIR/<id>.out` (default `/output`) as
`{"ranked": ["g123", ...]}`, at most 10 eligible game ids
(< 25,000 total visits), likeliest breakout first. An empty list is a valid
answer and is used for weeks where nothing breaks out.

## Method

A logistic-regression ranker fitted offline on the kit's 12 public practice
snapshots (2,325 eligible games, 68 breakouts). Per game it measures:

- winsorised Theil–Sen slope of log daily visits (growth, robust to a
  one-day spike);
- recent level (median of last 7 days) vs the visits still needed to reach
  100,000;
- staying power: favorites share and average session length;
- smoothness of the growth curve (log-fit R², share of up-days, residual
  spread) and whether the last day sits far above the recent median;
- penalties for an isolated one-day spike (max > 8× median), for sudden
  recent acceleration (a spike signature: 0 breakouts in 144 such games in
  the practice set), and for very short history (≤ 4 days since release).

Games with fitted breakout probability ≥ 0.20 are picked, top 10.
Week gate: when the platform as a whole is flat/falling (last-7/first-7
visits < 1.07 **and** the median game's last-7/first-7 ratio < 0.92) the
answer is the empty list — in the practice set that fires exactly on the
three nothing-broke-out weeks and on no breakout week.

## Local test results (Node v22.23.4, kit scorer)

`./build.sh` — dev grade **76 / 100, 10 / 13 cases passed**:

| case | score | bar | result |
|------|-------|-----|--------|
| ex1  | 1.000 | 1.0 | pass |
| p01  | 0.235 | 0.4 | fail (quiet, 1/2 breakouts found) |
| p02  | 0.292 | 0.4 | fail (quiet, 2/2 found but ranked low) |
| p03  | 0.765 | 0.4 | pass |
| p04  | 0.470 | 0.4 | pass |
| p05  | 0.353 | 0.4 | fail (normal, 2/4 found) |
| p06  | 0.565 | 0.4 | pass |
| p07  | 0.711 | 0.4 | pass |
| p08  | 0.858 | 0.4 | pass |
| p09  | 0.751 | 0.4 | pass |
| p10  | 1.000 | 0.4 | pass (empty list, nothing broke out) |
| p11  | 1.000 | 0.4 | pass (empty list) |
| p12  | 1.000 | 0.4 | pass (empty list) |

Leave-one-case-out cross-validation of the same model: 72/96 on the
practice cases (9/12 passed). Determinism: two runs write byte-identical
outputs (`diff -r` clean). Single-case runtime ≈ 0.17 s, far under the
2 s per-case cap. `grade-local --driver process` confirms the same
76 points and `valid: true`.

## Known limitations

- Quiet weeks are the weak spot (p01/p02/p05 below the 0.4 bar): with only
  2–4 breakouts, one missed or low-ranked breakout costs the case. A few
  breakouts are flat at the snapshot and only start rising afterwards —
  nothing in the snapshot predicts those.
- The empty-list week gate is tuned on 3 practice nothing-weeks; a hidden
  quiet week with an unusually weak platform drift could in principle trip
  it (both conditions must hold, which never happened on a breakout week
  in practice).
- No house baseline bot is shipped in this kit, so no baseline comparison
  was possible.

## Run

```sh
./build.sh   # entry over the kit's 13 examples + kit scorer + determinism check
```

## Files

- `main.ts` — the whole entry (single file, no dependencies).
- `README.md` — this file.
- `LICENSE` — MIT.
- `build.sh` — one-command local test.
