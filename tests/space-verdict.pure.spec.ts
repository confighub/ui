// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// The Space page header's verdict line (`spaceVerdict`) and the words above it (`spaceFacts`):
// no page, no server. The verdict must agree with the View explorer's Variant verdict: the same
// order (a gate, then unreleased changes, then Stale), the rule that a Space with no release Target
// has nothing to release, and the same buttons.
import { expect, test } from '@playwright/test';

import {
  headerLabels,
  headerTitle,
  liveWords,
  readmeDescription,
} from '../src/pages/space-detail/header/spaceFacts';
import {
  type SpaceVerdictCounts,
  type SpaceVerdictInput,
  spaceVerdict,
  verdictCounts,
  verdictSentence,
} from '../src/pages/space-detail/model/spaceVerdict';

const SPACE_ID = '7c1f0000-0000-0000-0000-000000000001';
const API_ID = '7c1f0000-0000-0000-0000-0000000000a1';
const REQUIRE_LIMITS = 'platform-policies/require-limits/vet-celexpr';

const counts = (c: Partial<SpaceVerdictCounts>): SpaceVerdictCounts => ({
  units: 12,
  gated: 0,
  unreleased: 0,
  stale: 0,
  ...c,
});

const input = (over: Partial<SpaceVerdictInput>): SpaceVerdictInput => ({
  spaceId: SPACE_ID,
  counts: counts({}),
  base: false,
  componentSlug: 'checkout',
  upstreamName: 'checkout-prod',
  ...over,
});

const componentsHref = `/components?app=checkout&space=${SPACE_ID}`;

test.describe('the counts', () => {
  test('are read from the summary read', () => {
    expect(
      verdictCounts({
        TotalUnitCount: 12,
        GatedUnitCount: 1,
        UnreleasedUnitCount: 4,
        UpgradableUnitCount: 2,
      }),
    ).toEqual({ units: 12, gated: 1, unreleased: 4, stale: 2 });
  });

  test('are not known when the read gave no summary, and the line then waits', () => {
    expect(verdictCounts({})).toBeNull();
    const v = spaceVerdict(input({ counts: null }));
    expect(v).toEqual({ state: 'reading', word: '', parts: [], action: null });
  });
});

test.describe('the verdict', () => {
  test('rest: one gated Unit is named with its Trigger, and the button opens that Unit on its gate', () => {
    const v = spaceVerdict(
      input({
        counts: counts({ gated: 1, unreleased: 4, stale: 2 }),
        gatedUnit: { unitId: API_ID, slug: 'api', gates: [REQUIRE_LIMITS] },
      }),
    );
    expect(v.state).toBe('gated');
    expect(v.word).toBe('Gated');
    expect(verdictSentence(v)).toBe(
      'api fails require-limits · 4 Units have unreleased changes · 2 are behind checkout-prod',
    );
    expect(v.parts[0]).toEqual([
      { text: 'api', code: true },
      { text: ' fails ' },
      { text: 'require-limits', code: true },
    ]);
    expect(v.action).toEqual({
      kind: 'link',
      label: 'See gates',
      href: `/units/${SPACE_ID}/${API_ID}?tab=0&gate=${encodeURIComponent(REQUIRE_LIMITS)}`,
      color: 'primary',
    });
  });

  test("a gate's Trigger is named by its DisplayName when it is known, in text, not mono", () => {
    const v = spaceVerdict(
      input({
        counts: counts({ gated: 1 }),
        gatedUnit: { unitId: API_ID, slug: 'api', gates: [REQUIRE_LIMITS] },
        triggerNameOf: (gate) =>
          gate === REQUIRE_LIMITS ? 'Require resource limits' : undefined,
      }),
    );
    expect(v.parts[0]).toEqual([
      { text: 'api', code: true },
      { text: ' fails ' },
      { text: 'Require resource limits' },
    ]);
  });

  test('a Unit with two gates names both; with three or more it counts them; one Trigger is named once', () => {
    const two = spaceVerdict(
      input({
        counts: counts({ gated: 1 }),
        gatedUnit: {
          unitId: API_ID,
          slug: 'api',
          gates: [
            REQUIRE_LIMITS,
            'platform-policies/no-latest-tag/vet-celexpr',
            'platform-policies/require-limits/vet-celexpr:2',
          ],
        },
      }),
    );
    expect(verdictSentence(two)).toBe('api fails require-limits and no-latest-tag');
    const three = spaceVerdict(
      input({
        counts: counts({ gated: 1 }),
        gatedUnit: { unitId: API_ID, slug: 'api', gates: ['p/a/f', 'p/b/f', 'p/c/f'] },
      }),
    );
    expect(verdictSentence(three)).toBe('api fails 3 gates');
    // Several gates: the button opens the Unit's Overview, not one gate's card.
    expect(three.action).toMatchObject({
      kind: 'link',
      href: `/units/${SPACE_ID}/${API_ID}?tab=0`,
    });
  });

  test('a Unit held only while its Triggers run waits; it does not fail', () => {
    const v = spaceVerdict(
      input({
        counts: counts({ gated: 1 }),
        gatedUnit: { unitId: API_ID, slug: 'api', gates: ['awaiting/triggers'] },
      }),
    );
    expect(verdictSentence(v)).toBe('api waits for its Triggers to run');
    expect(v.word).toBe('Gated');
  });

  test('several gated Units are counted, and the button filters the Units tab to Gated', () => {
    const v = spaceVerdict(input({ counts: counts({ gated: 3, unreleased: 4, stale: 1 }) }));
    expect(verdictSentence(v)).toBe(
      '3 Units fail a gate · 4 have unreleased changes · 1 is behind checkout-prod',
    );
    expect(v.action).toEqual({
      kind: 'show-need',
      label: 'See gates',
      need: 'gated',
      color: 'primary',
    });
  });

  test('one gated Unit that is not read yet (or failed to read) is counted, and the button filters', () => {
    const v = spaceVerdict(input({ counts: counts({ gated: 1 }) }));
    expect(verdictSentence(v)).toBe('1 Unit fails a gate');
    expect(v.action).toMatchObject({ kind: 'show-need', need: 'gated' });
  });

  test('no gate but unreleased changes: Release, in purple, on the Components page of this Variant', () => {
    const v = spaceVerdict(input({ counts: counts({ unreleased: 1, stale: 2 }) }));
    expect(v.state).toBe('unreleased');
    expect(v.word).toBe('Unreleased changes');
    expect(verdictSentence(v)).toBe(
      '1 Unit has unreleased changes · 2 are behind checkout-prod',
    );
    expect(v.action).toEqual({
      kind: 'link',
      label: 'Release',
      href: componentsHref,
      color: 'promote',
    });
  });

  test('only Stale: Preview upgrade, in purple, on the Components page of this Variant', () => {
    const v = spaceVerdict(input({ counts: counts({ stale: 2 }) }));
    expect(v.state).toBe('stale');
    expect(v.word).toBe('Stale');
    expect(verdictSentence(v)).toBe('2 Units are behind checkout-prod');
    expect(v.parts[0]).toEqual([
      { text: '2 Units are behind ' },
      { text: 'checkout-prod', code: true },
    ]);
    expect(v.action).toEqual({
      kind: 'link',
      label: 'Preview upgrade',
      href: componentsHref,
      color: 'promote',
    });
  });

  test('a Space with no Component has no Release or upgrade flow, so the button shows the Units', () => {
    const unreleased = spaceVerdict(
      input({ componentSlug: undefined, counts: counts({ unreleased: 2 }) }),
    );
    expect(unreleased.action).toEqual({
      kind: 'show-need',
      label: 'See unreleased Units',
      need: 'unreleased',
      color: 'primary',
    });
    const stale = spaceVerdict(
      input({
        componentSlug: undefined,
        upstreamName: undefined,
        counts: counts({ stale: 1 }),
      }),
    );
    expect(verdictSentence(stale)).toBe('1 Unit is behind its upstream');
    expect(stale.action).toEqual({
      kind: 'show-need',
      label: 'See Stale Units',
      need: 'stale',
      color: 'primary',
    });
  });

  test('a Base is never released: its unreleased changes are no need, as in the View explorer', () => {
    const v = spaceVerdict(
      input({
        base: true,
        upstreamName: 'checkout-base',
        counts: counts({ unreleased: 12, stale: 2 }),
      }),
    );
    expect(v.state).toBe('stale');
    expect(verdictSentence(v)).toBe('2 Units are behind checkout-base');
    const calm = spaceVerdict(
      input({ base: true, upstreamName: 'checkout-base', counts: counts({ unreleased: 12 }) }),
    );
    expect(calm.state).toBe('ok');
    expect(verdictSentence(calm)).toBe('Every Unit is current with its upstream.');
  });

  test('calm: Up to date and no button; the sentence says only what is true', () => {
    const v = spaceVerdict(input({}));
    expect(v).toMatchObject({ state: 'ok', word: 'Up to date', action: null });
    expect(verdictSentence(v)).toBe('Every Unit is released and current with its upstream.');
    expect(verdictSentence(spaceVerdict(input({ upstreamName: undefined })))).toBe(
      'Every Unit is released.',
    );
    expect(verdictSentence(spaceVerdict(input({ base: true, upstreamName: undefined })))).toBe(
      'No Unit fails a gate.',
    );
  });

  test('empty: no Units yet and no button (Add Unit is in the Units tab)', () => {
    const v = spaceVerdict(input({ counts: counts({ units: 0 }) }));
    expect(v.state).toBe('empty');
    expect(v.word).toBe('Empty');
    expect(verdictSentence(v)).toBe(
      'No Units yet. A new Space holds nothing until you add a Unit.',
    );
    expect(v.action).toBeNull();
  });

  test("the order is the View explorer's: a gate, then unreleased changes (not on a Base), then Stale", () => {
    for (const gated of [0, 2])
      for (const unreleased of [0, 3])
        for (const stale of [0, 1])
          for (const base of [false, true]) {
            const expected =
              gated > 0
                ? 'gated'
                : unreleased > 0 && !base
                  ? 'unreleased'
                  : stale > 0
                    ? 'stale'
                    : 'ok';
            const v = spaceVerdict(
              input({ base, counts: counts({ gated, unreleased, stale }) }),
            );
            expect(v.state, JSON.stringify({ gated, unreleased, stale, base })).toBe(expected);
          }
  });
});

test.describe('the words above the verdict', () => {
  test('the description is the first paragraph of prose in the Readme annotation', () => {
    expect(readmeDescription(undefined)).toBeUndefined();
    expect(readmeDescription('   ')).toBeUndefined();
    expect(
      readmeDescription(
        'Checkout for the EU Central retail storefront,\nproduction cluster 1.\n\nMore detail.',
      ),
    ).toBe('Checkout for the EU Central retail storefront, production cluster 1.');
    expect(
      readmeDescription(
        '---\ntitle: x\n---\n# Checkout\n\n![logo](logo.png)\n\nThe **prod** Base of [checkout](https://x.example/c). Its `Units` feed the _prod_ Variants.\n',
      ),
    ).toBe('The prod Base of checkout. Its Units feed the prod Variants.');
    expect(readmeDescription('# Title\nFirst line under the heading.')).toBe(
      'First line under the heading.',
    );
  });

  test('a Readme that is only a link, a list or a code block gives no description', () => {
    expect(readmeDescription('https://docs.example.com/checkout')).toBeUndefined();
    expect(readmeDescription('- one\n- two')).toBeUndefined();
    expect(readmeDescription('```\ncode\n```')).toBeUndefined();
  });

  test('snake_case names keep their underscores', () => {
    expect(readmeDescription('Sets PRICING_RULES and TAX_ROUNDING for the EU.')).toBe(
      'Sets PRICING_RULES and TAX_ROUNDING for the EU.',
    );
  });

  test('the live words: synced and healthy each on its own; nothing when nothing is reported', () => {
    expect(liveWords(null)).toBeNull();
    expect(liveWords({})).toBeNull();
    expect(liveWords({ Sync: 'Synced', Health: 'Healthy' })).toEqual([
      { word: 'Synced', tone: 'ok' },
      { word: 'Healthy', tone: 'ok' },
    ]);
    expect(liveWords({ Sync: 'OutOfSync', Health: 'Degraded' })).toEqual([
      { word: 'Out of sync', tone: 'attention' },
      { word: 'Degraded', tone: 'danger' },
    ]);
  });

  test('the title is Component › Variant, or the slug when there is no Component', () => {
    const space = {
      Slug: 'checkout-eu-central-retail-prod1',
      Labels: { Variant: 'eu-central-retail-prod1' },
    };
    expect(headerTitle(space, 'checkout')).toEqual({
      component: 'checkout',
      name: 'eu-central-retail-prod1',
    });
    expect(headerTitle({ Slug: 'checkout-prod' }, 'checkout')).toEqual({
      component: 'checkout',
      name: 'checkout-prod',
    });
    expect(headerTitle(space, undefined)).toEqual({
      name: 'checkout-eu-central-retail-prod1',
    });
  });

  test('the labels leave out Variant only when the title says it', () => {
    const labels = { Stage: 'prod', Variant: 'eu-1', tier: 'critical' };
    expect(headerLabels(labels, true)).toEqual([
      ['Stage', 'prod'],
      ['tier', 'critical'],
    ]);
    expect(headerLabels(labels, false)).toHaveLength(3);
    expect(headerLabels(undefined, true)).toEqual([]);
  });
});
