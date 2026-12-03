// Nonogram solver for make.fun's nonogram-solver-01-run-20261202.
//
// Method: exact line solving (every placement of a line's blocks consistent with its clue is
// weighed by a forward/backward feasibility DP, so a cell is set only when every placement
// agrees on it), iterated over rows and columns to a fixed point; then probing (each unknown
// cell tried both ways under line solving — a value that contradicts is ruled out, and cells
// both trials agree on are set); then depth-first search branching on a cell of the line with
// the fewest unknowns left, with line solving at every node.
//
// The search is budgeted by work (DP cells weighed), never by the clock, so two executions
// answer byte for byte alike. When a puzzle's work budget runs out, the best partial grid is
// written (unknown cells empty): a format-valid answer that simply earns nothing for that
// puzzle, instead of a timed-out run that earns nothing at all.
//
// Input:  /input/<id>/puzzle.txt  ("<width> <height>", then a line of block lengths a row,
//         then a line a column; an empty line's clue is "0").
// Output: /output/<id>/solution.txt (one line a row, '#' filled, '.' empty).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Work budgets, in DP cells weighed (see solveLine). Calibrated on the practice set so the
// whole set finishes in a small fraction of the 60 s wall on this machine, leaving room for
// a harder final set and a slower grader: the global cap is the binding one, the per-puzzle
// cap stops one hard puzzle from starving the rest.
const GLOBAL_WORK = 900_000_000;
const PUZZLE_WORK = 400_000_000;

/** The puzzle puzzle.txt's text holds: {width, height, rows, cols} (clue arrays; [] = empty line). */
function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

/**
 * One line solved exactly against its clue: writes into `out` every cell all consistent
 * placements agree on (UNKNOWN where they differ) and returns true, or false when no
 * placement fits (a contradiction). Charges the DP's size to budget.used.
 */
function solveLine(line, clue, out, budget) {
  const L = line.length;
  const k = clue.length;
  budget.used += 4 * (k + 1) * (L + 1);
  // Prefix counts: emptyBefore[i] = EMPTY cells in [0, i); filledBefore likewise.
  const emptyBefore = new Int32Array(L + 1);
  const filledBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a, b) => filledBefore[b] - filledBefore[a] === 0;
  // fwd[j*(L+1)+i]: blocks 0..j-1 fit in [0, i). bwd[j*(L+2)+i]: blocks j..k-1 fit in [i, L).
  const W1 = L + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  // canEmpty[c]: some split of the blocks leaves c empty. canFilled via a difference array
  // over every feasible placement of every block.
  const canEmpty = new Uint8Array(L);
  const fillMark = new Int32Array(L + 1);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

/**
 * Line solving to a fixed point on `grid` (in place), starting from the dirty lines given
 * (all lines by default). Returns 'solved' | 'stuck' | 'contradiction' | 'budget'.
 */
function propagate(P, grid, budget, rowDirty = null, colDirty = null) {
  const { width: W, height: H, rows, cols } = P;
  const rd = rowDirty ?? new Uint8Array(H).fill(1);
  const cd = colDirty ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rd[y]) continue;
      rd[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (budget.used > budget.cap) return 'budget';
      if (!solveLine(rowBuf, rows[y], rowOut, budget)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          cd[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!cd[x]) continue;
      cd[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (budget.used > budget.cap) return 'budget';
      if (!solveLine(colBuf, cols[x], colOut, budget)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rd[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(P, grid) ? 'solved' : 'contradiction';
}

/** One propagation trial with a single cell set, on a copy of the grid. */
function trial(P, grid, cell, value, budget) {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = P;
  const rd = new Uint8Array(H);
  const cd = new Uint8Array(W);
  rd[(cell / W) | 0] = 1;
  cd[cell % W] = 1;
  return { grid: g, status: propagate(P, g, budget, rd, cd) };
}

/**
 * Probing on `grid` (in place): line solving, then every unknown cell tried filled and
 * empty; a value that contradicts is ruled out, cells both trials agree on are set, and the
 * pass repeats until nothing moves. Returns the propagate status vocabulary.
 */
function probe(P, grid, budget) {
  let status = propagate(P, grid, budget);
  if (status !== 'stuck') return status;
  for (let moved = true; moved; ) {
    moved = false;
    // Probe the most constrained lines' cells first: order unknowns by the smaller of
    // their row/column unknown counts (ties by cell index) — deterministic.
    const { width: W, height: H } = P;
    const rowU = new Int32Array(H);
    const colU = new Int32Array(W);
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === UNKNOWN) {
        rowU[(i / W) | 0]++;
        colU[i % W]++;
      }
    }
    const cells = [];
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) cells.push(i);
    cells.sort((a, b) => Math.min(rowU[(a / W) | 0], colU[a % W]) - Math.min(rowU[(b / W) | 0], colU[b % W]) || a - b);
    for (const cell of cells) {
      if (grid[cell] !== UNKNOWN) continue;
      if (budget.used > budget.cap) return 'budget';
      const a = trial(P, grid, cell, FILLED, budget);
      if (a.status === 'solved') {
        grid.set(a.grid);
        return 'solved';
      }
      if (a.status === 'budget') return 'budget';
      const b = trial(P, grid, cell, EMPTY, budget);
      if (b.status === 'budget') return 'budget';
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      let changed = false;
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return 'solved';
      }
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            changed = true;
          }
        }
        if (changed) {
          status = propagate(P, grid, budget);
          if (status !== 'stuck') return status;
        }
      }
      if (changed) moved = true;
    }
  }
  return 'stuck';
}

/** The cell to branch on: an unknown cell of the line with the fewest unknowns, and the
 *  value to try first (the one the line still needs more of). */
function branchChoice(P, grid) {
  const { width: W, height: H, rows, cols } = P;
  let best = -1;
  let bestCount = Infinity;
  let bestFirst = FILLED;
  const consider = (cells, clue) => {
    let n = 0;
    let first = -1;
    let filled = 0;
    for (const i of cells) {
      if (grid[i] === UNKNOWN) {
        n++;
        if (first < 0) first = i;
      } else if (grid[i] === FILLED) filled++;
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
      const need = clue.reduce((s, v) => s + v, 0) - filled;
      bestFirst = need * 2 >= n ? FILLED : EMPTY;
    }
  };
  for (let y = 0; y < H; y++) consider(Array.from({ length: W }, (_, x) => y * W + x), rows[y]);
  for (let x = 0; x < W; x++) consider(Array.from({ length: H }, (_, y) => y * W + x), cols[x]);
  return { cell: best, first: bestFirst };
}

/** Depth-first search with propagation at every node (and probing near the root). */
function search(P, grid, budget, depth) {
  if (depth > 1000) return null;
  const status = depth <= 1 ? probe(P, grid, budget) : propagate(P, grid, budget);
  if (status === 'solved') return grid;
  if (status !== 'stuck') return null; // contradiction, or budget spent
  const { cell, first } = branchChoice(P, grid);
  if (cell < 0) return null;
  for (const v of [first, first === FILLED ? EMPTY : FILLED]) {
    const g = grid.slice();
    g[cell] = v;
    const r = search(P, g, budget, depth + 1);
    if (r) return r;
    if (budget.used > budget.cap) return null;
  }
  return null;
}

/** Whether a fully decided grid satisfies every clue. */
function verify(P, grid) {
  const { width: W, height: H, rows, cols } = P;
  const lineOk = (cells, clue) => {
    let run = 0;
    let j = 0;
    for (const c of cells) {
      if (c === FILLED) run++;
      else if (run > 0) {
        if (clue[j++] !== run) return false;
        run = 0;
      }
    }
    if (run > 0 && clue[j++] !== run) return false;
    return j === clue.length;
  };
  for (let y = 0; y < H; y++) if (!lineOk(grid.subarray(y * W, (y + 1) * W), rows[y])) return false;
  for (let x = 0; x < W; x++) if (!lineOk(Array.from({ length: H }, (_, y) => grid[y * W + x]), cols[x])) return false;
  return true;
}

/** Solve one puzzle within its work budget; always returns a grid (partial if unsolved). */
function solvePuzzle(P, globalBudget) {
  const budget = { used: 0, cap: Math.min(PUZZLE_WORK, globalBudget.cap - globalBudget.used) };
  const grid = new Int8Array(P.width * P.height);
  const found = search(P, grid, budget, 0);
  globalBudget.used += budget.used;
  const answer = found ?? grid;
  // Belt and braces: a grid the search calls solved must satisfy every clue; if anything
  // disagrees, fall back to the propagated partial grid rather than a wrong "solution".
  if (found && !verify(P, found)) return grid;
  return answer;
}

/** solution.txt's text for a grid: '#' filled, '.' anything else. */
function gridText(P, grid) {
  const out = [];
  for (let y = 0; y < P.height; y++) {
    let row = '';
    for (let x = 0; x < P.width; x++) row += grid[y * P.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

const globalBudget = { used: 0, cap: GLOBAL_WORK };
for (const id of readdirSync(I).sort()) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const grid = solvePuzzle(puzzle, globalBudget);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
