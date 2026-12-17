// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/** One step of a line diff: a line both texts have, one only the old has, or one only the new has. */
export type DiffOp =
  | { kind: 'same'; oldIndex: number; newIndex: number }
  | { kind: 'removed'; oldIndex: number }
  | { kind: 'added'; newIndex: number };

/**
 * The shortest edit script from `oldLines` to `newLines` (Myers), in document order. Past
 * `maxEdits` differing lines it gives up and returns undefined, so a caller shows no diff rather
 * than stalls on two unrelated texts.
 */
export function diffLines(
  oldLines: readonly string[],
  newLines: readonly string[],
  maxEdits = 4000,
): DiffOp[] | undefined {
  const n = oldLines.length;
  const m = newLines.length;
  const max = Math.min(n + m, maxEdits);
  const offset = max;
  let v = new Int32Array(2 * max + 2);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])
          ? v[offset + k + 1]
          : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && oldLines[x] === newLines[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
    if (found < 0) v = v.slice();
  }
  if (found < 0) return undefined;

  const ops: DiffOp[] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const prev = trace[d];
    const k = x - y;
    const prevK =
      k === -d || (k !== d && prev[offset + k - 1] < prev[offset + k + 1]) ? k + 1 : k - 1;
    const prevX = prev[offset + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      ops.push({ kind: 'same', oldIndex: x, newIndex: y });
    }
    if (x === prevX) {
      y--;
      ops.push({ kind: 'added', newIndex: y });
    } else {
      x--;
      ops.push({ kind: 'removed', oldIndex: x });
    }
  }
  while (x > 0 && y > 0) {
    x--;
    y--;
    ops.push({ kind: 'same', oldIndex: x, newIndex: y });
  }
  return ops.reverse();
}
