// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * Cutting a document down to the rows that matter, with enough around them to say where they
 * are: a few rows either side, and the keys each row sits under.
 */

export type Excerpted<T> =
  | { kind: 'row'; row: T }
  /** A run of rows left out, named by the index of its first. */
  | { kind: 'gap'; key: number; count: number };

export interface ExcerptOptions<T> {
  /** How many rows either side of a kept row stay with it. */
  context: number;
  /** A row's text, for finding the keys it sits under by their indentation. */
  textOf: (row: T) => string;
  /** The gaps the person opened, by key, which are shown in full. */
  opened: ReadonlySet<number>;
}

const indentOf = (text: string): number | undefined =>
  text.trim() === '' ? undefined : text.length - text.trimStart().length;

export function excerpt<T>(
  rows: readonly T[],
  keep: (row: T) => boolean,
  { context, textOf, opened }: ExcerptOptions<T>,
): Excerpted<T>[] {
  const shown = new Array<boolean>(rows.length).fill(false);
  for (let i = 0; i < rows.length; i++) {
    if (!keep(rows[i])) continue;
    for (let j = Math.max(0, i - context); j <= Math.min(rows.length - 1, i + context); j++) {
      shown[j] = true;
    }
    // The keys above it, each less indented than the last, up to the start of its document. A
    // list item written level with its key is under that key all the same.
    let indent = indentOf(textOf(rows[i]));
    let isItem = textOf(rows[i]).trimStart().startsWith('- ');
    let j = i - 1;
    for (; j >= 0 && !textOf(rows[j]).startsWith('---'); j--) {
      if (indent === undefined || indent === 0) continue;
      const text = textOf(rows[j]);
      const above = indentOf(text);
      const aboveIsItem = text.trimStart().startsWith('- ');
      if (above === undefined) continue;
      if (above < indent || (above === indent && isItem && !aboveIsItem)) {
        shown[j] = true;
        indent = above;
        isItem = aboveIsItem;
      }
    }
    // And what says which resource it is in: the document's kind and name.
    let inMetadata = false;
    for (let k = j + 1; k < i; k++) {
      const text = textOf(rows[k]);
      if (/^kind:/.test(text)) shown[k] = true;
      else if (/^metadata:/.test(text)) inMetadata = shown[k] = true;
      else if (inMetadata && /^ {2}name:/.test(text)) shown[k] = true;
      else if (/^\S/.test(text)) inMetadata = false;
    }
  }
  const out: Excerpted<T>[] = [];
  for (let i = 0; i < rows.length; ) {
    if (shown[i]) {
      out.push({ kind: 'row', row: rows[i] });
      i++;
      continue;
    }
    let end = i;
    while (end < rows.length && !shown[end]) end++;
    if (opened.has(i)) {
      for (let j = i; j < end; j++) out.push({ kind: 'row', row: rows[j] });
    } else {
      out.push({ kind: 'gap', key: i, count: end - i });
    }
    i = end;
  }
  return out;
}
