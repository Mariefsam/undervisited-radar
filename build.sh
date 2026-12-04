#!/bin/sh
# build.sh — one-command build/test for the Undervisited Radar entry.
# Runs main.ts over the kit's 13 public examples, scores with the kit's
# sealed scorer, and checks determinism (two runs, byte-identical outputs).
# Exit non-zero if any step fails.
set -eu
NODE=~/workspace/makefun/node22/node-v22.23.4-linux-x64/bin/node
KIT=~/workspace/makefun/undervisited-radar/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4-kit
cd "$(dirname "$0")"
rm -rf out out2 scores && mkdir -p out out2 scores
MAKEFUN_INPUT_DIR="$KIT/examples/input" MAKEFUN_OUTPUT_DIR=out "$NODE" main.ts
MAKEFUN_INPUT_DIR="$KIT/examples/input" MAKEFUN_OUTPUT_DIR=out2 "$NODE" main.ts
diff -r out out2
MAKEFUN_OUTPUT_DIR=out MAKEFUN_REFERENCE_DIR="$KIT/examples/reference" \
  MAKEFUN_SCORES_DIR=scores "$NODE" "$KIT/program/scorer/main.ts"
cat scores/scores.json
