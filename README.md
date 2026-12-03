# Nonogram Solver — exact line solving, probing, and search

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/turirer/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/turirer/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

Bounty: https://make.fun/bounty/nonogram-solver-01-run-20261202

An exact nonogram solver in a single `main.ts` (Node 22, built-ins only, no
dependencies). It reads `/input/<id>/puzzle.txt` for ids `i001`–`i010` and writes
`/output/<id>/solution.txt` (`#` filled, `.` empty).

## How it works

1. **Exact line solving.** Each line is solved with a forward/backward feasibility
   DP over its block structure: a cell is forced filled (or empty) only when every
   placement consistent with the clue and the known cells agrees. Propagation
   iterates rows and columns to a fixpoint with dirty flags.
2. **Probing.** Near the root of the search, each unknown cell is tried both ways
   with full propagation; contradictions force the opposite value, and cells where
   both trials agree are settled.
3. **Search.** Depth-first branching on the most constrained line (fewest
   unknowns), with the value order chosen from the line's remaining fill need.
   Propagation runs at every node.

Every finished grid is verified against all row and column clues before it is
written. Work is budgeted in DP operations, never by clock, so two runs produce
byte-identical output; on budget exhaustion the best partial grid is written
instead of nothing.

## Practice result

On the kit's practice set the solver solves 6 of 10 puzzles (score 600,000 vs the
house baseline line-guess 1.0.0 at 200,000) in about 8.5 s, well under the 60 s
wall limit for the set. The four 60–70-side puzzles are left as partial grids
within the work budget.
