// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/** The label keys a set of things has, and how many of them carry each. */
export function labelKeysOf(labelSets: readonly (Record<string, string> | undefined)[]): {
  keys: string[];
  counts: Record<string, number>;
} {
  const counts: Record<string, number> = {};
  for (const labels of labelSets) {
    for (const key of Object.keys(labels ?? {})) counts[key] = (counts[key] ?? 0) + 1;
  }
  return { keys: Object.keys(counts).sort((a, b) => a.localeCompare(b)), counts };
}
