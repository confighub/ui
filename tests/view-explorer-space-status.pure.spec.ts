// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type { ExtendedSpaceRead } from '@confighub/rtk-query';
import { expect, test } from '@playwright/test';

import { defaultViewDef, fieldById, spaceStatusLabel } from '../src/pages/x/view-explorer/model/fields';
import { sortRows } from '../src/pages/x/view-explorer/model/sort';
import { spaceQueryFields } from '../src/pages/x/view-explorer/queries/space-query';

const space = (slug: string, counts: Partial<ExtendedSpaceRead> = {}): ExtendedSpaceRead => ({
  Space: { Slug: slug, SpaceID: slug },
  ...counts,
});

test.describe('a Space\'s status', () => {
  test('is its worst condition from its Units\' counts, or Up to date; unknown without the counts', () => {
    expect(spaceStatusLabel(space('a', { GatedUnitCount: 1, UnreleasedUnitCount: 3, UpgradableUnitCount: 2 }))).toBe('Gated');
    expect(spaceStatusLabel(space('a', { GatedUnitCount: 0, UnreleasedUnitCount: 3, UpgradableUnitCount: 2 }))).toBe('Unreleased changes');
    expect(spaceStatusLabel(space('a', { GatedUnitCount: 0, UnreleasedUnitCount: 0, UpgradableUnitCount: 2 }))).toBe('Stale');
    expect(spaceStatusLabel(space('a', { GatedUnitCount: 0, UnreleasedUnitCount: 0, UpgradableUnitCount: 0 }))).toBe('Up to date');
    // A query that did not ask for the counts: not known, never "Up to date".
    expect(spaceStatusLabel(space('a'))).toBeNull();
    expect(fieldById('Space', 'Status')?.value(space('a'))).toBeNull();
  });

  test('sorts worst first, ascending', () => {
    const rows = [
      space('quiet', { GatedUnitCount: 0, UnreleasedUnitCount: 0, UpgradableUnitCount: 0 }),
      space('stale', { GatedUnitCount: 0, UnreleasedUnitCount: 0, UpgradableUnitCount: 1 }),
      space('gated', { GatedUnitCount: 2, UnreleasedUnitCount: 0, UpgradableUnitCount: 0 }),
      space('unreleased', { GatedUnitCount: 0, UnreleasedUnitCount: 1, UpgradableUnitCount: 0 }),
    ];
    const order = (dir: 'ASC' | 'DESC') =>
      sortRows('Space', rows, { column: 'Status', dir }).map((r) => (r as ExtendedSpaceRead).Space?.Slug);
    expect(order('ASC')).toEqual(['gated', 'unreleased', 'stale', 'quiet']);
    expect(order('DESC')).toEqual(['quiet', 'stale', 'unreleased', 'gated']);
  });

  test('asks the server for the Units\' counts, and the default Spaces view shows it second', () => {
    expect(spaceQueryFields(['Slug', 'Status']).summary).toBe(true);
    expect(spaceQueryFields(['Slug']).summary).toBeUndefined();
    expect(defaultViewDef('Space').columns.map((c) => c.name).slice(0, 2)).toEqual(['Slug', 'Status']);
  });
});
