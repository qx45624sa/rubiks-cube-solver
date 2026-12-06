// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206.
//
// Strategy: Herbert Kociemba's two-phase algorithm, driven much harder than the house
// baseline (two-phase 1.0.0, which stops at its first solution of at most 22 moves).
// Every cube here is a random 16-18 move scramble, so a solution of 18-20 moves is worth
// far more than the baseline's 21-22. This entry therefore:
//   1. takes the baseline's first solution (<= 22 moves) as a fallback,
//   2. re-searches for shorter solutions at total lengths T = best-1, best-2, ... down to
//      18, one complete targeted search per T, each under a fixed node budget,
//   3. repeats the search from the other two cube axes (conjugating the cube by a whole-
//      cube rotation, solving, and mapping the moves back), because a short two-phase
//      solution is often easy to find from one axis and hard from another,
//   4. spends a single deterministic node budget across the whole set (no wall clock is
//      read anywhere, so two executions write identical bytes).
// The search counts nodes, never the clock. The cubie model and the two-phase coordinate
// and pruning tables follow Kociemba's algorithm as the kit's house baseline implements
// it (cubejs 1.3.2, MIT; see NOTICE). The multi-axis conjugation, the targeted total-
// length search and the budget-driven multi-pass driver are this entry's own work.
//
// Node 22 runs this file directly (plain JavaScript, no dependencies, no network).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- the cube (cubie model)
//
// The facelet string is Kociemba's: 54 letters, faces U, R, F, D, L, B, nine facelets
// each. A move is a face letter, with 2 for a half turn or ' for a counter-clockwise
// quarter turn; the half-turn metric counts each as one move.

export const FACES = 'URFDLB';

const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The six face turns as cubie permutations and orientation changes. */
const BASIC = Object.freeze([
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
]);

/** A cube in cubie form: cp, co (8 corners), ep, eo (12 edges). */
class Cube {
  constructor(o) {
    this.cp = o ? o.cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = o ? o.co.slice() : [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = o ? o.ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = o ? o.eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  cornerMultiply(m) {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp;
    this.co = co;
    return this;
  }

  edgeMultiply(m) {
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.ep = ep;
    this.eo = eo;
    return this;
  }

  /** Applies move number `m` (face x 3 + power: 0 a quarter turn, 1 a half, 2 a counter-quarter). */
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }

  /** Applies a list of move numbers. */
  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  /** The facelet string of this cube. */
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }

  /** The cube a facelet string names, or null when it names none a cube can be in. */
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

/** The name of move number m: U, U2, U', R, ... */
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- two-phase coordinates and tables

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

/** Permutation index {get(cube), set(cube, index)} for the cubies start..end of the corners or the edges. */
function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotateRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[maxOur - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip % 2;
        flip = (flip / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const N_PARITY = 2;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** The moves allowed after a move of face f (no face twice running, opposite faces only in the order U D, R L, F B). */
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T = {};

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) {
          table[j] = depth + 1;
          done++;
        }
      }
    }
  }
  return table;
}

/** Builds every table once (about a second). */
function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1;
    const twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1;
    const flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
}

// ---------------------------------------------------------------- the search
//
// searchFirst(cube, maxLength, nodeCap): the first solution of at most maxLength
// moves the two-phase search finds, in a fixed enumeration order, or null when the
// node budget runs out first. Deterministic: it counts nodes, never the clock.
// Phase 1 searches by iterative deepening to the subgroup <U, D, R2, F2, L2, B2>; for
// each phase-1 solution it tries phase 2 inside the moves left.

function searchFirst(cube, maxLength, nodeCap) {
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let best = null;
  const bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) => Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity], T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodeCap) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        // First solution wins: stop at once, instead of enumerating the rest
        // of this phase-1 depth (which would overwrite best with later, longer
        // solutions and burn the node budget for nothing).
        stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeCap) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    phase1(0, d1, flip0, twist0, slice0, 6);
    if (best !== null) break;
  }
  return { moves: best, nodes: Math.min(spent, nodeCap) };
}

// ---------------------------------------------------------------- whole-cube rotations (other axes)
//
// The two-phase subgroup is defined by the U/D axis, so a short solution can be easy
// to find from one axis and hard from another. Conjugating the cube by a whole-cube
// rotation turns a different axis into the U/D axis: solve the conjugated cube, then
// map each solution move's face back through the inverse rotation. The conjugation is
// built from the 3D geometry of the net, so it keeps the centres in place and the
// conjugated string a cube a solver can read: for a rotation R, the conjugated
// facelet string is C'[pi[i]] = sigma[C[i]], where pi moves each facelet to where R
// takes it and sigma renames each face the way R turns it; a solution S' of C' maps
// back to a solution of C by renaming each move's face through sigma's inverse.

const FACE_POS = [];
const FACE_NOR = [];
for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
  const i = f * 9 + r * 3 + c;
  if (f === 0) { FACE_POS[i] = [c - 1, 1, r - 1]; FACE_NOR[i] = [0, 1, 0]; }
  if (f === 1) { FACE_POS[i] = [1, 1 - r, 1 - c]; FACE_NOR[i] = [1, 0, 0]; }
  if (f === 2) { FACE_POS[i] = [c - 1, 1 - r, 1]; FACE_NOR[i] = [0, 0, 1]; }
  if (f === 3) { FACE_POS[i] = [c - 1, -1, 1 - r]; FACE_NOR[i] = [0, -1, 0]; }
  if (f === 4) { FACE_POS[i] = [-1, 1 - r, c - 1]; FACE_NOR[i] = [-1, 0, 0]; }
  if (f === 5) { FACE_POS[i] = [1 - c, 1 - r, -1]; FACE_NOR[i] = [0, 0, -1]; }
}

function buildRotation(R) {
  const key = (p) => p.join(',');
  const byPosNor = new Map();
  for (let i = 0; i < 54; i++) byPosNor.set(key(FACE_POS[i]) + '|' + key(FACE_NOR[i]), i);
  const normToFace = new Map();
  for (let i = 0; i < 54; i++) normToFace.set(key(FACE_NOR[i]), FACES[(i / 9) | 0]);
  const pi = new Array(54);
  const sigma = {};
  for (let i = 0; i < 54; i++) pi[i] = byPosNor.get(key(R(FACE_POS[i])) + '|' + key(R(FACE_NOR[i])));
  for (const [nk, face] of normToFace) sigma[face] = normToFace.get(key(R(nk.split(',').map(Number))));
  const invSigma = {};
  for (const k in sigma) invSigma[sigma[k]] = k;
  return { pi, sigma, invSigma };
}

// Axis 0 is the identity (U/D axis); axis 1 turns the F/B axis into U/D, axis 2 the R/L axis.
const ROTATIONS = [
  null,
  buildRotation((p) => [p[0], -p[2], p[1]]),
  buildRotation((p) => [-p[1], p[0], p[2]]),
];

/** The cube conjugated by rotation `axis`, plus the map that turns its solutions back. */
function conjugate(facelets, axis) {
  if (axis === 0) return { facelets, back: (moves) => moves };
  const { pi, sigma, invSigma } = ROTATIONS[axis];
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[pi[i]] = sigma[facelets[i]];
  return {
    facelets: out.join(''),
    back: (moves) => moves.map((m) => FACES.indexOf(invSigma[FACES[(m / 3) | 0]]) * 3 + (m % 3)),
  };
}

// ---------------------------------------------------------------- the multi-pass driver
//
// Budgets are node counts, fixed for the whole run, so the output never depends on
// the wall clock. ATTEMPT_CAP bounds one targeted search; GLOBAL_CAP bounds all the
// improvement searches of the run together (the first solution of every cube is
// always taken, so every instance is answered even if the budget runs out).
// The passes run globally, worst cube first, so the budget goes to the cubes with
// the most to gain instead of to whichever id comes first.

const ATTEMPT_CAP = 16000000;
const GLOBAL_CAP = 500000000;
const FLOOR = 18;

let spentTotal = 0;
const budgetLeft = () => GLOBAL_CAP - spentTotal;
/** One targeted search, charged to the global budget; null when the budget is out or the search finds nothing. */
function attempt(cube, maxLength) {
  if (budgetLeft() < ATTEMPT_CAP) return null;
  const r = searchFirst(cube, maxLength, ATTEMPT_CAP);
  spentTotal += r.nodes;
  return r.moves;
}

/** The targeted total-length loop on one (already conjugated) cube: T = start down to FLOOR. */
function improveLoop(cube, start) {
  let best = null;
  for (let t = start; t >= FLOOR; t--) {
    const moves = attempt(cube, t);
    if (moves === null) break;
    best = moves;
  }
  return best;
}

/** One cube's state through the passes. */
function newEntry(id, facelets) {
  return { id, facelets, best: null, triedAxes: new Set() };
}

/** Pass 1 for one cube: axis 0 first solution (<= 22), then shorter ones. */
function pass1(e) {
  const cube = Cube.fromFacelets(e.facelets);
  e.triedAxes.add(0);
  const r = searchFirst(cube, 22, ATTEMPT_CAP);
  spentTotal += r.nodes;
  e.best = r.moves;
  if (e.best !== null) {
    const shorter = improveLoop(cube, e.best.length - 1);
    if (shorter !== null) e.best = shorter;
  }
  e.cube0 = cube;
}

/** Pass 2 for one cube: the other two axes, their first solutions shortest first. */
function pass2(e) {
  if (e.best === null || e.best.length < 20) return;
  const axisFirst = [];
  for (const ax of [1, 2]) {
    const { facelets: cf, back } = conjugate(e.facelets, ax);
    const cube = Cube.fromFacelets(cf);
    if (cube === null) continue;
    e.triedAxes.add(ax);
    const r = searchFirst(cube, 22, ATTEMPT_CAP);
    spentTotal += r.nodes;
    if (r.moves !== null) axisFirst.push({ ax, cube, back, len: r.moves.length, moves: r.moves });
  }
  axisFirst.sort((a, b) => a.len - b.len);
  for (const a of axisFirst) {
    if (a.len < e.best.length) e.best = a.back(a.moves);
    const shorter = improveLoop(a.cube, Math.min(a.len, e.best.length) - 1);
    if (shorter !== null && shorter.length < e.best.length) e.best = a.back(shorter);
  }
}

/** Pass 3/4 for one cube: one probe at T = best-1 on each axis not yet tried. */
function passProbe(e) {
  if (e.best === null || e.best.length < 18) return;
  for (const ax of [1, 2]) {
    if (e.triedAxes.has(ax)) continue;
    if (budgetLeft() < ATTEMPT_CAP) break;
    e.triedAxes.add(ax);
    const { facelets: cf, back } = conjugate(e.facelets, ax);
    const cube = Cube.fromFacelets(cf);
    if (cube === null) continue;
    const moves = attempt(cube, e.best.length - 1);
    if (moves !== null && moves.length < e.best.length) e.best = back(moves);
  }
}

// ---------------------------------------------------------------- main

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
const entries = [];
for (const id of readdirSync(I).sort()) {
  try {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    if (Cube.fromFacelets(facelets) !== null) entries.push(newEntry(id, facelets));
  } catch {
    // unreadable instances are still answered below, with an empty move string
    entries.push(newEntry(id, null));
  }
}
// Pass 1: every cube gets its axis-0 answer first, so the set is always complete.
for (const e of entries) if (e.facelets !== null) pass1(e);
// Pass 2: the cubes still at 20+ moves get the other axes, worst first.
const worst = entries.filter((e) => e.best !== null && e.best.length >= 20)
  .sort((a, b) => b.best.length - a.best.length || (a.id < b.id ? -1 : 1));
for (const e of worst) pass2(e);
// Passes 3/4: cubes at 19-20 (then 18) get one probe per untried axis.
for (const e of entries.filter((e) => e.best !== null && e.best.length >= 19 && e.best.length <= 20)) passProbe(e);
for (const e of entries.filter((e) => e.best !== null && e.best.length === 18)) passProbe(e);
// Write every answer (an empty move string is still a well-formed answer).
for (const e of entries) {
  mkdirSync(join(O, e.id), { recursive: true });
  writeFileSync(join(O, e.id, 'solution.txt'), (e.best ?? []).map(moveName).join(' ') + '\n');
}
