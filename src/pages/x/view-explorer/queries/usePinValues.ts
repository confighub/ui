// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useMemo } from 'react';

import { useListAllUnitsChunkedQuery } from '@/hooks/chunkedQueriesApi';
import { useUnitDataMap } from '@/hooks/useUnitData';
import { fieldValueInSheet, unitSheet } from '@/pages/x/apps/spec-sheet/variantValues';
import type { ExtendedSpaceRead } from '@confighub/rtk-query';

import type { EntityRow } from '../model/fields';
import { type Pin, type PinValue, pinState } from '../model/pins';
import type { ViewDef } from '../model/types';
import { variantName } from '../variant-panel/lineage';

export interface PinValues {
  /** Pin id, then Space id: the field's value in that Variant and how it stands against its upstream. */
  byPin: ReadonlyMap<string, ReadonlyMap<string, PinValue>>;
  /** The Units or their configuration are still being read: a value not there yet is not "absent". */
  loading: boolean;
  /**
   * The Variants whose values are still being read while the others are known: a Space that joined the
   * list, or a Unit whose configuration has not come. They have no value in `byPin` until it comes.
   */
  pending: ReadonlySet<string>;
  error: boolean;
}

const NO_IDS: ReadonlySet<string> = new Set();
const NONE: PinValues = { byPin: new Map(), loading: false, pending: NO_IDS, error: false };
const NO_PINS: Pin[] = [];
const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * The values of a Spaces view's pinned fields, in every Variant of each pin's Component: the Units
 * with the pinned slug in those Spaces (one chunked list), their configuration (one bulk read), and
 * the field found in each by resource kind and name and path, as the field sheet's Inspect finds it.
 * Each value is compared with the same field in the Variant's upstream Space.
 */
export function usePinValues(def: ViewDef, rows: readonly EntityRow[]): PinValues {
  const pins = def.entity === 'Space' ? (def.fieldPins ?? NO_PINS) : NO_PINS;
  const spaces = useMemo(
    () => (def.entity === 'Space' ? (rows as readonly ExtendedSpaceRead[]) : []),
    [def.entity, rows],
  );
  const components = useMemo(() => new Set(pins.map((p) => p.componentId)), [pins]);
  const spaceIds = useMemo(
    () =>
      spaces
        .flatMap((s) =>
          s.Space?.SpaceID && s.Space.ComponentID && components.has(s.Space.ComponentID)
            ? [s.Space.SpaceID]
            : [],
        )
        .sort(),
    [spaces, components],
  );
  const slugs = useMemo(() => [...new Set(pins.map((p) => p.unit))].sort(), [pins]);
  const where =
    slugs.length === 1
      ? `Slug = ${quote(slugs[0])}`
      : `Slug IN (${slugs.map(quote).join(', ')})`;
  const units = useListAllUnitsChunkedQuery(
    { spaceIds, where, select: 'UnitID,SpaceID,Slug,ToolchainType' },
    { skip: pins.length === 0 || spaceIds.length === 0 },
  );
  const unitIds = useMemo(() => (units.data ?? []).map((u) => u.Unit?.UnitID), [units.data]);
  const { dataFor, answered, isError: readFailed } = useUnitDataMap(unitIds);

  return useMemo(() => {
    if (pins.length === 0) return NONE;
    if (units.isError || readFailed) return { byPin: new Map(), loading: false, pending: NO_IDS, error: true };
    // Until the Units are listed and their configuration has come, a missing value is not an answer.
    // A refetch keeps the values on screen: only a read with nothing yet is pending.
    const dataPending = unitIds.some(Boolean) && !unitIds.some((id) => answered(id));
    const loading = units.isLoading || (units.isFetching && !units.data) || dataPending;
    if (loading) return { byPin: new Map(), loading: true, pending: NO_IDS, error: false };
    // A list read for other Spaces (one joined since) does not say which Units a new Space has.
    const listIsOld = units.currentData === undefined;
    const unitOf = new Map<string, { id: string; toolchain?: string }>();
    for (const u of units.data ?? []) {
      if (u.Unit?.UnitID && u.Unit.SpaceID)
        unitOf.set(`${u.Unit.SpaceID}|${u.Unit.Slug}`, {
          id: u.Unit.UnitID,
          toolchain: u.Unit.ToolchainType,
        });
    }
    // Each Unit's sheet is built once, for all the pins that read it.
    const sheets = new Map<string, ReturnType<typeof unitSheet>>();
    const sheetFor = (unit: { id: string; toolchain?: string }) => {
      let sheet = sheets.get(unit.id);
      if (!sheet) {
        sheet = unitSheet(dataFor(unit.id), unit.toolchain);
        sheets.set(unit.id, sheet);
      }
      return sheet;
    };
    const spaceById = new Map(spaces.map((s) => [s.Space?.SpaceID ?? '', s]));
    const pending = new Set<string>();
    const byPin = new Map<string, Map<string, PinValue>>();
    for (const pin of pins) {
      const raw = new Map<string, string | undefined>();
      for (const id of spaceIds) {
        if (spaceById.get(id)?.Space?.ComponentID !== pin.componentId) continue;
        const unit = unitOf.get(`${id}|${pin.unit}`);
        if (unit ? !answered(unit.id) : listIsOld) {
          pending.add(id);
          continue;
        }
        raw.set(id, unit ? fieldValueInSheet(sheetFor(unit), pin) : undefined);
      }
      const values = new Map<string, PinValue>();
      for (const [id, value] of raw) {
        const up = spaceById.get(id)?.Space?.UpstreamSpaceID;
        // An upstream that is not read (not in the list, or still pending) is not "the same": the
        // Variant's own value shows, compared with nothing.
        const upstream = up && raw.has(up) ? { value: raw.get(up), name: variantName(spaceById.get(up)!) } : null;
        values.set(id, pinState(value, upstream, !!up && !raw.has(up)));
      }
      byPin.set(pin.id, values);
    }
    return { byPin, loading, pending: pending.size ? pending : NO_IDS, error: false };
  }, [
    pins,
    spaces,
    spaceIds,
    units.data,
    units.currentData,
    units.isLoading,
    units.isFetching,
    units.isError,
    unitIds,
    dataFor,
    answered,
    readFailed,
  ]);
}
