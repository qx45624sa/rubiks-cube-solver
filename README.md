[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/qx45624sa/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/qx45624sa/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

# rubiks-cube-solver

Entry for make.fun's ["Build the best Rubik's Cube solver, 6 December 2026"](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) bounty. One program, `main.ts`, answers all 10 scrambled cubes of a set in a single run (Node 22, no dependencies, no network).

## What it does

`main.ts` reads `/input/<id>/cube.txt` (a 54-letter facelet string, Kociemba order) for each instance and writes `/output/<id>/solution.txt`, a move string in the half-turn metric (U, U2, U' each count one move).

The solver is Herbert Kociemba's two-phase algorithm, driven much harder than the house baseline (two-phase 1.0.0, which stops at its first solution of at most 22 moves). Every cube in this competition is a random 16–18 move scramble, so a solution of 18–20 moves is worth far more than the baseline's 21–22. This entry therefore:

1. takes the baseline's first solution (≤ 22 moves) as a fallback;
2. re-searches for shorter solutions at total lengths T = best−1, best−2, … down to 18, one complete targeted search per T, each under a fixed node budget;
3. repeats the search from the other two cube axes — conjugating the cube by a whole-cube rotation, solving, and mapping the moves back — because a short two-phase solution is often easy to find from one axis and hard from another;
4. spends a single deterministic node budget across the whole set (12M nodes per targeted search, 450M nodes for the run). No wall clock is read anywhere, so two executions write byte-identical outputs.

The cubie model and the two-phase coordinate and pruning tables follow Kociemba's algorithm as the kit's house baseline implements it (cubejs 1.3.2, MIT; see NOTICE). The multi-axis conjugation, the targeted total-length search and the budget-driven multi-pass driver are this entry's own work.

## Practice-set result

On the kit's practice set (10 cubes, scrambles of 16–18 moves, par 14–16):

| instance | scramble | par | this entry | house baseline |
|----------|----------|-----|------------|----------------|
| i001 | 18 | 16 | 19 | 22 |
| i002 | 16 | 14 | 20 | 22 |
| i003 | 17 | 15 | 19 | 22 |
| i004 | 16 | 14 | 20 | 22 |
| i005 | 18 | 16 | 19 | 20 |
| i006 | 16 | 14 | 19 | 22 |
| i007 | 18 | 16 | 20 | 22 |
| i008 | 17 | 15 | 18 | 22 |
| i009 | 17 | 15 | 19 | 22 |
| i010 | 17 | 15 | 18 | 21 |
| **mean** | | | **19.1** | **21.7** |

Scored with the kit's own scorer (`program/scorer/score.ts`): **this entry 697,332**, house baseline **585,405** — every instance solved and answered. One run over the set takes about 23 seconds on one CPU, inside the 60-second budget; two runs write byte-identical outputs.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Files

- `main.ts` — the whole solver, self-contained.
- `LICENSE` — MIT.
- `NOTICE` — attribution for the Kociemba/cubejs code the solver builds on.
