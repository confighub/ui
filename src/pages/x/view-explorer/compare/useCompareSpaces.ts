// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useMemo } from 'react';

import { useListAllUnitsChunkedQuery } from '@/hooks/chunkedQueriesApi';
import { useUnitDataMap } from '@/hooks/useUnitData';
import type { CompareUnit } from '@/pages/x/apps/compare/ComponentCompareSection';
import { letterFor } from '@/pages/x/apps/compare/slotLetter';
import type { ExtendedSpaceRead } from '@confighub/rtk-query';

import { useResults } from '../state/results-context';
import { variantName } from '../variant-panel/lineage';
import type { SlotFace } from './columns';
import {
  type ListedUnit,
  type SpaceColumnSource,
  spaceCompareUnits,
  spaceCrumb,
  spaceFace,
  spaceIdOf,
  spacesDiffer,
} from './space-columns';

/**
 * The compared Spaces as the grid reads them: a column per Space, a row per
 * Unit slug. The Spaces' counterpart of `useCompareUnits`.
 *
 * A SpaceID is looked up in every Space the page has loaded (the universe),
 * not only the rows the filters show, so a filter never takes a Space out of
 * a slot. A SpaceID the universe does not hold is `unresolved` once it has
 * loaded; while it loads, or when it failed, nothing is.
 *
 * The Units of the compared Spaces are one list (chunked by SpaceID), and
 * their configuration one bulk read. Both are keyed by the sorted ids, so a
 * swap or a drag of the slots reads nothing. While a new set is read (a Space
 * added), the last answer stands in for the Spaces it holds: those keep their
 * columns, and the new Space's cells say "loading".
 *
 * A Space whose Units could not be listed, or whose configuration could not
 * be read, is left out of the grid (`unread`) rather than shown as empty; the
 * columns left keep the letters of their slots.
 */

export interface CompareSpacesResult {
  /** The Spaces found, in slot order. */
  rows: readonly ExtendedSpaceRead[];
  /** Their SpaceIDs, in slot order. */
  resolvedIds: readonly string[];
  /** What each found Space's slot card says, by SpaceID. */
  faces: ReadonlyMap<string, SlotFace>;
  /** "3 Variants of checkout"; empty with no Space found. */
  crumb: string;
  /** The grid's input: a unit per slug, a column per Space that could be read. */
  units: readonly CompareUnit[];
  /** What each compared Space is called, by SpaceID: the grid's columns and the drag layer's words. */
  labels: ReadonlyMap<string, string>;
  /** The Spaces are not Variants of one Component. */
  mismatch: boolean;
  /** SpaceIDs no longer in the universe, once it has loaded. */
  unresolved: readonly string[];
  /** The Spaces, or the first list of their Units, have not loaded yet. */
  loading: boolean;
  /** The Spaces could not be loaded. */
  failed: boolean;
  /** Spaces whose Units or configuration could not be read, in slot order. */
  unread: readonly ExtendedSpaceRead[];
  retryUnread: () => void;
  /** How many Spaces the grid shows. */
  readable: number;
  /** Every Space the grid shows has been listed, and none holds a Unit. */
  empty: boolean;
}

const UNIT_SELECT = 'UnitID,SpaceID,Slug';

export function useCompareSpaces(ids: readonly string[]): CompareSpacesResult {
  const { universe } = useResults();
  const isSpaces = universe.entity === 'Space';
  const byId = useMemo(() => {
    const map = new Map<string, ExtendedSpaceRead>();
    if (isSpaces)
      for (const row of universe.rows as ExtendedSpaceRead[]) map.set(spaceIdOf(row), row);
    return map;
  }, [isSpaces, universe.rows]);

  const rows = useMemo(() => ids.flatMap((id) => byId.get(id) ?? []), [ids, byId]);
  const resolvedIds = useMemo(() => rows.map(spaceIdOf), [rows]);
  // A Retry after a failed load has no rows while it reads again: still loading, so no slot is dropped as gone.
  const spacesLoading =
    !isSpaces || universe.isLoading || (universe.rows.length === 0 && universe.isFetching);
  const failed = isSpaces && universe.isError;
  const unresolved = useMemo(
    () => (spacesLoading || failed ? [] : ids.filter((id) => !byId.has(id))),
    [spacesLoading, failed, ids, byId],
  );

  const spaceIds = useMemo(() => [...resolvedIds].sort(), [resolvedIds]);
  const list = useListAllUnitsChunkedQuery(
    { spaceIds, select: UNIT_SELECT },
    { skip: spaceIds.length === 0 },
  );
  // The list of these Spaces, or the last list while it is read.
  const listed = list.currentData ?? list.data;
  const settled = list.currentData !== undefined;
  const bySpace = useMemo(() => {
    const map = new Map<string, ListedUnit[]>();
    for (const row of listed ?? []) {
      const spaceId = row.Unit?.SpaceID;
      const unitId = row.Unit?.UnitID;
      if (!spaceId || !unitId) continue;
      const of = map.get(spaceId) ?? [];
      of.push({ unitId, slug: row.Unit?.Slug ?? '' });
      map.set(spaceId, of);
    }
    return map;
  }, [listed]);
  // A Space the list held no Unit of holds none, once this set's list has come; before, it is not known yet.
  const unitsOf = useMemo(
    () => (spaceId: string) => (settled ? (bySpace.get(spaceId) ?? []) : bySpace.get(spaceId)),
    [settled, bySpace],
  );

  const unitIds = useMemo(
    () => spaceIds.flatMap((id) => (bySpace.get(id) ?? []).map((u) => u.unitId)).sort(),
    [spaceIds, bySpace],
  );
  const reads = useUnitDataMap(unitIds);
  const { answered, dataFor } = reads;
  const listFailed = list.isError;
  const readFailed = reads.isError;

  const result = useMemo(() => {
    const readOf = (unitId: string) => (answered(unitId) ? dataFor(unitId) : undefined);
    const sources: SpaceColumnSource[] = rows.map((space) => ({
      space,
      letter: letterFor(ids.indexOf(spaceIdOf(space))),
      units: unitsOf(spaceIdOf(space)),
    }));
    const isUnread = ({ units }: SpaceColumnSource) =>
      units === undefined ? listFailed : readFailed && units.some((u) => !answered(u.unitId));
    const shown = sources.filter((s) => !isUnread(s));
    return {
      units: spaceCompareUnits(shown, readOf),
      unread: sources.filter(isUnread).map((s) => s.space),
      readable: shown.length,
      empty: shown.length > 0 && shown.every((s) => s.units?.length === 0),
      labels: new Map(sources.map((s) => [spaceIdOf(s.space), variantName(s.space)])),
      faces: new Map(
        sources.map((s) => [spaceIdOf(s.space), spaceFace(s.space, s.units?.length)]),
      ),
    };
  }, [ids, rows, unitsOf, answered, dataFor, listFailed, readFailed]);

  const crumb = useMemo(() => spaceCrumb(rows), [rows]);
  const mismatch = spacesDiffer(rows);
  // The first list of Units: until it comes there is nothing to draw a column of.
  const loading = spacesLoading || (spaceIds.length > 0 && !listed && !listFailed);

  const retryUnread = () => {
    if (listFailed) list.refetch();
    if (readFailed) reads.refetch();
  };

  return {
    rows,
    resolvedIds,
    crumb,
    mismatch,
    unresolved,
    loading,
    failed,
    retryUnread,
    ...result,
  };
}
