// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The change at the source, per base Unit, from what was read of it.
 *
 * Pure: no React, no RTK, so the browser-free specs can import it.
 */
import type { UnitDiff } from '@confighub/rtk-query';

import {
  resourceIdentityJoinKeysOf,
  resourceIdentityKeyOf,
  serverDiffGroupParts,
} from '../../x/apps/change-order/changeOrderChanges';
import type { ChangeOrderChangeGroup } from '../../x/apps/change-order/changeOrderTypes';
import { type DraftUnitRange, FIRST_REVISION_NUM } from './draftChangeCards';

/**
 * One group per carrying base Unit, and the resources the change creates. `failed` when a Unit's
 * diff or the configuration it ends at could not be read.
 *
 * `dataByRevisionId` holds `''` for a Revision that holds no configuration, as the last one of a
 * Unit the change empties does, and nothing for one that was not read.
 */
export function draftSourceGroupsOf(input: {
  carrying: readonly DraftUnitRange[];
  unitDiffs: readonly UnitDiff[];
  dataByRevisionId: ReadonlyMap<string, string>;
}): { groups: ChangeOrderChangeGroup[]; created: Set<string>; failed: boolean } {
  const { carrying, unitDiffs, dataByRevisionId } = input;
  const diffByUnitId = new Map(unitDiffs.map((unitDiff) => [unitDiff.UnitID, unitDiff]));
  const dataOf = (revisionId: string | undefined) =>
    revisionId === undefined ? undefined : dataByRevisionId.get(revisionId);
  const groups: ChangeOrderChangeGroup[] = [];
  const created = new Set<string>();
  let failed = false;
  for (const range of carrying) {
    const unitDiff = diffByUnitId.get(range.unitId);
    const before = dataOf(range.startRevisionId);
    const after = dataOf(range.endRevisionId);
    if (
      unitDiff?.Diff === undefined ||
      unitDiff.Error !== undefined ||
      after === undefined
    ) {
      failed = true;
      continue;
    }
    // A Unit no variant holds starts at its empty first Revision: the change creates its resources.
    if (range.start === FIRST_REVISION_NUM)
      for (const key of resourceIdentityJoinKeysOf(after)) created.add(key);
    groups.push({
      unitId: range.unitId,
      resourceName: range.slug,
      resourceIdentity: resourceIdentityKeyOf(before) ?? resourceIdentityKeyOf(after),
      resourceIdentityJoinKeys: resourceIdentityJoinKeysOf(before, after),
      ...serverDiffGroupParts(unitDiff.Diff, before, after),
      written: true,
      determinable: true,
    });
  }
  return { groups, created, failed };
}
