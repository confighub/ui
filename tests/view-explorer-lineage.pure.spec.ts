// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type { ExtendedSpaceRead } from '@confighub/rtk-query';
import { expect, test } from '@playwright/test';

import {
  buildLineage,
  chainOf,
  markOf,
  nodesOf,
  placeOf,
} from '../src/pages/x/view-explorer/variant-panel/lineage';

/** A Space of the Component; counts are left out unless given, as a read without the summary has none. */
function space(
  id: string,
  upstream: string | null,
  opts: {
    target?: boolean;
    variant?: string;
    gated?: number;
    unreleased?: number;
    stale?: number;
  } = {},
): ExtendedSpaceRead {
  const counted =
    opts.gated !== undefined || opts.unreleased !== undefined || opts.stale !== undefined;
  return {
    Space: {
      SpaceID: id,
      Slug: `checkout-${id}`,
      Labels: opts.variant ? { Variant: opts.variant } : {},
      UpstreamSpaceID: upstream ?? undefined,
      ReleaseTargetID: opts.target ? `t-${id}` : undefined,
    },
    ...(counted
      ? {
          GatedUnitCount: opts.gated ?? 0,
          UnreleasedUnitCount: opts.unreleased ?? 0,
          UpgradableUnitCount: opts.stale ?? 0,
        }
      : {}),
  } as ExtendedSpaceRead;
}

const component = [
  space('base', null, { variant: 'base', gated: 0, unreleased: 0, stale: 0 }),
  space('prod', 'base', { variant: 'prod', gated: 0, unreleased: 0, stale: 0 }),
  space('us1', 'prod', { target: true, variant: 'us-east-retail-prod1', unreleased: 2 }),
  space('eu1', 'prod', {
    target: true,
    variant: 'eu-west-retail-prod1',
    gated: 1,
    unreleased: 3,
  }),
  space('eu2', 'prod', { target: true, variant: 'eu-west-retail-prod2', stale: 0 }),
  space('dev', 'base', { target: true, variant: 'dev', stale: 4 }),
  // Its upstream is in another Component: it is a root of this one.
  space('lone', 'elsewhere', { target: true, variant: 'lone' }),
];

test.describe('lineage map', () => {
  test('a row per Variant others take from, its takers worst first; direct takers share the root row', () => {
    const map = buildLineage(nodesOf(component));
    expect(map.roots.map((r) => r.name)).toEqual(['base', 'lone']);
    expect(map.rows.map((r) => [r.head.name, r.members.map((m) => m.name)])).toEqual([
      ['base', ['dev']],
      ['prod', ['eu-west-retail-prod1', 'us-east-retail-prod1', 'eu-west-retail-prod2']],
    ]);
    // Map order for ← and →: the root, its own takers, then each row's head and its members.
    expect(map.order.map((n) => n.name)).toEqual([
      'base',
      'dev',
      'prod',
      'eu-west-retail-prod1',
      'us-east-retail-prod1',
      'eu-west-retail-prod2',
      'lone',
    ]);
  });

  test('a Variant is named by its Variant label, falling back to its slug; a Space with no release Target is a Base', () => {
    const [node] = nodesOf([space('x', null)]);
    expect(node.name).toBe('checkout-x');
    expect(node.base).toBe(true);
    expect(nodesOf(component).find((n) => n.id === 'us1')?.base).toBe(false);
  });

  test('the mark is the worst condition the counts show, and none when the Space was read without counts', () => {
    expect(markOf(component[3])).toBe('gated');
    expect(markOf(component[2])).toBe('unreleased');
    expect(markOf(component[5])).toBe('stale');
    expect(markOf(component[4])).toBe('quiet');
    expect(markOf(component[6])).toBeNull();
  });

  test('the folded line: the chain down to the Variant, and where it sits in its row', () => {
    const map = buildLineage(nodesOf(component));
    expect(chainOf(map, 'us1').map((n) => n.name)).toEqual([
      'base',
      'prod',
      'us-east-retail-prod1',
    ]);
    expect(placeOf(map, 'us1')).toEqual({ index: 2, count: 3, under: 'prod' });
    expect(placeOf(map, 'base')).toBeNull();
  });

  test('the rows come in promotion order, dev before test before prod, then by name', () => {
    const map = buildLineage(
      nodesOf([
        space('b', null, { variant: 'base' }),
        ...['prod', 'uat', 'dev', 'test', 'zeta'].flatMap((env) => [
          space(env, 'b', { variant: env }),
          space(`${env}-1`, env, { target: true, variant: `${env}-1` }),
        ]),
      ]),
    );
    expect(map.rows.map((r) => r.head.name)).toEqual(['dev', 'test', 'uat', 'prod', 'zeta']);
  });

  test('a cycle does not hang the map: it is broken and every Space is placed once', () => {
    const map = buildLineage(
      nodesOf([space('a', 'b', { variant: 'a' }), space('b', 'a', { variant: 'b' })]),
    );
    expect(new Set(map.order.map((n) => n.id))).toEqual(new Set(['a', 'b']));
    expect(map.order).toHaveLength(2);
  });
});
