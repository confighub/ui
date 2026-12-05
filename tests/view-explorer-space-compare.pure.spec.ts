// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * Compared Spaces as the grid reads them, without a browser: a column per
 * Space, named by its Variant, a row per Unit slug, and each cell's reason
 * when it cannot answer (still listed or read, no Unit of the slug, no
 * configuration). The words of the slots and the crumb.
 */
import type { ExtendedSpaceRead } from '@confighub/rtk-query';
import { expect, test } from '@playwright/test';

import {
  type SpaceColumnSource,
  spaceCompareUnits,
  spaceCrumb,
  spaceFace,
  spaceHeading,
  spacesDiffer,
} from '../src/pages/x/view-explorer/compare/space-columns';

function space(
  id: string,
  slug: string,
  options: { variant?: string; component?: string } = {},
): ExtendedSpaceRead {
  return {
    Space: {
      SpaceID: id,
      Slug: slug,
      Labels: options.variant ? { Variant: options.variant } : {},
      ComponentID: options.component ? `c-${options.component}` : undefined,
    },
    Component: options.component ? { Slug: options.component } : undefined,
  };
}

const dev = space('s-dev', 'checkout-dev', { variant: 'dev', component: 'checkout' });
const prod = space('s-prod', 'checkout-prod', { variant: 'prod', component: 'checkout' });
const plain = space('s-plain', 'scratch');

const reads: Record<string, string | undefined> = {
  'u-dev-web': 'replicas: 1\n',
  'u-prod-web': 'replicas: 3\n',
  'u-prod-api': '',
  'u-dev-api': undefined,
};
const readOf = (id: string) => reads[id];

test.describe('the grid of compared Spaces', () => {
  test('a row per slug, in the order the slots first hold them, and a column per Space in slot order', () => {
    const sources: SpaceColumnSource[] = [
      {
        space: prod,
        letter: 'A',
        units: [
          { unitId: 'u-prod-web', slug: 'web' },
          { unitId: 'u-prod-api', slug: 'api' },
        ],
      },
      {
        space: dev,
        letter: 'B',
        units: [
          { unitId: 'u-dev-web', slug: 'web' },
          { unitId: 'u-dev-worker', slug: 'worker' },
        ],
      },
    ];
    const units = spaceCompareUnits(sources, readOf);
    // Slot A's slugs by name, then those only B holds.
    expect(units.map((u) => u.slug)).toEqual(['api', 'web', 'worker']);
    const web = units.find((u) => u.slug === 'web')!;
    expect(web.columns.map((c) => [c.deploymentId, c.letter, c.label, c.data])).toEqual([
      ['s-prod', 'A', 'prod', 'replicas: 3\n'],
      ['s-dev', 'B', 'dev', 'replicas: 1\n'],
    ]);
    expect(web.columns[0].unitId).toBe('u-prod-web');
    // A Variant label names the column; the slug rides along for the title.
    expect(web.columns[0].displayName).toBe('checkout-prod');
    expect(web.columns[0].heading).toEqual({ primary: 'prod', secondary: 'checkout-prod' });
  });

  test('each cell that cannot answer says why, and never that a value is absent', () => {
    const sources: SpaceColumnSource[] = [
      { space: prod, letter: 'A', units: [{ unitId: 'u-prod-api', slug: 'api' }] },
      { space: dev, letter: 'B', units: [{ unitId: 'u-dev-api', slug: 'api' }] },
      { space: plain, letter: 'C', units: [] },
      // Its Units are still being listed.
      {
        space: space('s-new', 'checkout-uat', { variant: 'uat', component: 'checkout' }),
        letter: 'D',
        units: undefined,
      },
    ];
    const [api] = spaceCompareUnits(sources, readOf);
    expect(api.columns.map((c) => c.unavailable)).toEqual([
      'empty-unit',
      'loading',
      'no-such-unit',
      'loading',
    ]);
    expect(api.columns.every((c) => c.data === undefined)).toBe(true);
  });

  test('a Space left out keeps the letters of the others', () => {
    const units = spaceCompareUnits(
      [{ space: dev, letter: 'B', units: [{ unitId: 'u-dev-web', slug: 'web' }] }],
      readOf,
    );
    expect(units[0].columns[0].letter).toBe('B');
  });

  test('Spaces that hold no Units give no rows', () => {
    expect(spaceCompareUnits([{ space: plain, letter: 'A', units: [] }], readOf)).toEqual([]);
  });
});

test.describe('the words for compared Spaces', () => {
  test('a slot names the Variant, then the slug and the Component, then the count of Units', () => {
    expect(spaceFace(prod, 3)).toEqual({
      label: 'prod',
      place: 'checkout-prod · checkout',
      tail: '3 Units',
      name: 'prod',
    });
    expect(spaceFace(prod, 1).tail).toBe('1 Unit');
    // Not listed yet: no count, rather than 0.
    expect(spaceFace(prod, undefined).tail).toBe('');
    // No Variant label: the slug is the name, and not said twice.
    expect(spaceFace(plain, 0)).toEqual({
      label: 'scratch',
      place: '',
      tail: '0 Units',
      name: 'scratch',
    });
  });

  test('a column head has a second line only when there is something more to say', () => {
    expect(spaceHeading(space('x', 'web-a', { component: 'web' }))).toEqual({
      primary: 'web-a',
      secondary: 'web',
    });
    expect(spaceHeading(plain)).toBeUndefined();
  });

  test('the crumb says what the Spaces have in common', () => {
    expect(spaceCrumb([prod])).toBe('prod of checkout');
    expect(spaceCrumb([plain])).toBe('scratch');
    expect(spaceCrumb([prod, dev])).toBe('2 Variants of checkout');
    expect(spaceCrumb([prod, space('y', 'web-a', { component: 'web' })])).toBe(
      '2 Spaces in 2 Components',
    );
    expect(spaceCrumb([prod, plain])).toBe('2 Spaces');
    expect(spaceCrumb([])).toBe('');
  });

  test('Spaces of different Components, or of none beside one, may not line up', () => {
    expect(spacesDiffer([prod, dev])).toBe(false);
    expect(spacesDiffer([plain, space('z', 'other')])).toBe(false);
    expect(spacesDiffer([prod, plain])).toBe(true);
  });
});
