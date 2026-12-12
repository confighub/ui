// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { createContext, useContext, useMemo } from 'react';

/**
 * Which parts of a page's diffs the reader folded away: a Unit, or one resource of a Unit.
 * The page holds the set, so it can open everything again at once (to show a comment's row)
 * or fold everything (to see the list of what changed).
 *
 * Without a provider nothing folds, and the diffs draw as they always did.
 */
export interface DiffFolds {
  folded: (key: string) => boolean;
  toggle: (key: string) => void;
}

export const DiffFoldsContext = createContext<DiffFolds | undefined>(undefined);

/** The key of one resource inside the Unit `unitKey`. */
export function resourceFoldKey(unitKey: string, resourceKey: string): string {
  return `${unitKey}/${resourceKey}`;
}

/** `[folded, toggle]` for `key`, or `undefined` where the page does not fold diffs. */
export function useDiffFold(key: string | undefined): readonly [boolean, () => void] | undefined {
  const folds = useContext(DiffFoldsContext);
  return useMemo(
    () => (folds === undefined || key === undefined ? undefined : ([folds.folded(key), () => folds.toggle(key)] as const)),
    [folds, key],
  );
}
