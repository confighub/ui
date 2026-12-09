// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// The Space page's Units tab: a Unit's states, read from the fields the server's counts read; the
// order (worst state first, then the newest change; up to date by name); the two groups; the find;
// the state filter of `?need=`; and the cap on Up to date rows that never holds back a Unit that
// needs someone.
import type { ExtendedUnitRead } from '@confighub/rtk-query';
import { expect, test } from '@playwright/test';

import { UP_TO_DATE } from '../src/pages/space-detail/model/statusWords';
import {
  NEED_YOU,
  UP_TO_DATE_PAGE,
  type UnitLine,
  behindUpstream,
  compareUnitLines,
  matchesFind,
  noneWithNeedText,
  parseUnitNeed,
  releaseView,
  releasedNote,
  searchWithoutNeed,
  shownCountText,
  toUnitLine,
  unitNeedsOf,
  unitsTableRows,
  unitsView,
} from '../src/pages/space-detail/model/unitNeeds';

const SPACE_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_ID = '22222222-2222-4222-8222-222222222222';
const UPSTREAM_SPACE_ID = '33333333-3333-4333-8333-333333333333';

let next = 0;
const id = () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;

interface Spec {
  slug: string;
  head?: number;
  released?: number;
  target?: boolean;
  gates?: string[];
  warnings?: string[];
  upstream?: { took: number; head?: number; slug?: string; space?: string };
  at?: string;
  change?: string;
  displayName?: string;
}

/** A listed Unit as `GET /space/{id}/unit?include=UpstreamUnitID,UpstreamSpaceID` answers it. */
const item = (spec: Spec): ExtendedUnitRead => {
  const upstreamUnitId = spec.upstream ? id() : undefined;
  return {
    Unit: {
      UnitID: id(),
      SpaceID: SPACE_ID,
      Slug: spec.slug,
      DisplayName: spec.displayName,
      ToolchainType: 'Kubernetes/YAML',
      TargetID: spec.target === false ? undefined : TARGET_ID,
      HeadRevisionNum: spec.head ?? 5,
      LastReleasedRevisionNum: spec.released ?? spec.head ?? 5,
      ValidationErrors: Object.fromEntries((spec.gates ?? []).map((g) => [g, true])),
      ValidationWarnings: Object.fromEntries((spec.warnings ?? []).map((w) => [w, true])),
      UpstreamUnitID: upstreamUnitId,
      UpstreamSpaceID: spec.upstream ? UPSTREAM_SPACE_ID : undefined,
      UpstreamRevisionNum: spec.upstream?.took,
      LastChangeDescription: spec.change,
      UpdatedAt: spec.at ?? '2026-12-01T10:00:00Z',
    },
    UpstreamUnit:
      spec.upstream && spec.upstream.head !== undefined
        ? {
            UnitID: upstreamUnitId,
            Slug: spec.upstream.slug ?? spec.slug,
            ToolchainType: 'Kubernetes/YAML',
            HeadRevisionNum: spec.upstream.head,
          }
        : undefined,
    UpstreamSpace: spec.upstream
      ? { SpaceID: UPSTREAM_SPACE_ID, Slug: spec.upstream.space ?? 'checkout-prod' }
      : undefined,
  };
};

const line = (spec: Spec): UnitLine => {
  const l = toUnitLine(item(spec));
  if (!l) throw new Error(`no line for ${spec.slug}`);
  return l;
};

// The B3 mock's #rest Space: 6 Units that need you, 6 up to date.
const REST: Spec[] = [
  { slug: 'serviceaccount', at: '2026-03-01T10:00:00Z' },
  { slug: 'service', upstream: { took: 9, head: 10 }, at: '2026-11-12T10:00:00Z' },
  { slug: 'pricing-sync', at: '2026-11-07T10:00:00Z' },
  { slug: 'pdb', at: '2026-10-07T10:00:00Z' },
  { slug: 'networkpolicy', at: '2026-09-07T10:00:00Z' },
  { slug: 'migrations', upstream: { took: 21, head: 21 }, at: '2026-11-28T10:00:00Z' },
  { slug: 'ingress', upstream: { took: 15, head: 17 }, at: '2026-11-20T10:00:00Z' },
  { slug: 'hpa', head: 12, released: 11, at: '2026-12-05T10:00:00Z' },
  { slug: 'eu-vat-overrides', at: '2026-10-07T10:00:00Z' },
  { slug: 'config', head: 73, released: 72, at: '2026-12-01T10:00:00Z' },
  {
    slug: 'worker',
    head: 40,
    released: 39,
    warnings: ['checkout-prod/replicas-advice/cel-validate'],
    at: '2026-12-07T09:41:00Z',
  },
  {
    slug: 'api',
    head: 58,
    released: 55,
    gates: ['checkout-prod/require-limits/vet-celexpr'],
    at: '2026-12-07T09:41:00Z',
  },
];

test("a Unit's states come out worst first, from the fields the Space's counts read", () => {
  expect(
    unitNeedsOf(
      item({
        slug: 'all',
        head: 9,
        released: 8,
        gates: ['a/b/c'],
        warnings: ['a/d/e'],
        upstream: { took: 1, head: 3 },
      }),
    ),
  ).toEqual(['gated', 'unreleased', 'stale', 'warning']);
  expect(unitNeedsOf(item({ slug: 'quiet', upstream: { took: 3, head: 3 } }))).toEqual([]);
});

test('a Unit with no Target has no unreleased changes, as UnreleasedUnitCount counts it', () => {
  expect(unitNeedsOf(item({ slug: 'base', head: 9, released: 0, target: false }))).toEqual([]);
});

test('Stale needs an upstream head past the Revision the Unit took; an unread upstream is not Stale', () => {
  expect(behindUpstream(item({ slug: 's', upstream: { took: 15, head: 17 } }))).toBe(2);
  expect(behindUpstream(item({ slug: 's', upstream: { took: 17, head: 17 } }))).toBe(0);
  expect(behindUpstream(item({ slug: 's', upstream: { took: 15 } }))).toBe(0);
  expect(behindUpstream(item({ slug: 's' }))).toBe(0);
});

test('a line keeps the upstream as Space and Unit, and says when it could not be read', () => {
  expect(line({ slug: 'ingress', upstream: { took: 15, head: 17 } }).upstream).toEqual({
    spaceSlug: 'checkout-prod',
    unitSlug: 'ingress',
    behind: 2,
  });
  expect(line({ slug: 'x', upstream: { took: 1 } }).upstream).toEqual({
    spaceSlug: 'checkout-prod',
    unitSlug: undefined,
    behind: 0,
  });
  expect(line({ slug: 'eu-vat-overrides' }).upstream).toBeUndefined();
  expect(toUnitLine({ Unit: undefined })).toBeUndefined();
});

test('the B3 rest Space: Need you in order of need then newest change, Up to date by name', () => {
  const view = unitsView(REST.map(line));
  expect(view.needYou.map((l) => l.slug)).toEqual([
    'api',
    'worker',
    'hpa',
    'config',
    'ingress',
    'service',
  ]);
  expect(view.upToDate.map((l) => l.slug)).toEqual([
    'eu-vat-overrides',
    'migrations',
    'networkpolicy',
    'pdb',
    'pricing-sync',
    'serviceaccount',
  ]);
  expect(view.grouped).toBe(true);
  expect(view.showStatus).toBe(true);
  expect([view.shown, view.total]).toEqual([12, 12]);
});

test('a Unit with only a Warning needs you, after the Stale ones', () => {
  const sorted = [
    line({ slug: 'warned', warnings: ['a/b/c'], at: '2026-12-07T00:00:00Z' }),
    line({ slug: 'stale', upstream: { took: 1, head: 2 }, at: '2026-01-01T00:00:00Z' }),
  ].sort(compareUnitLines);
  expect(sorted.map((l) => l.slug)).toEqual(['stale', 'warned']);
});

test('names with numbers sort as numbers, and a Unit with no change time sorts last in its state', () => {
  const quiet = ['web-10', 'web-2', 'web-1'].map((slug) => line({ slug }));
  expect(quiet.sort(compareUnitLines).map((l) => l.slug)).toEqual([
    'web-1',
    'web-2',
    'web-10',
  ]);
  const unreleased = [
    line({ slug: 'b', head: 2, released: 1, at: '' }),
    line({ slug: 'a', head: 2, released: 1, at: '2026-12-01T00:00:00Z' }),
  ];
  expect(unreleased.sort(compareUnitLines).map((l) => l.slug)).toEqual(['a', 'b']);
});

test('a calm Space has one group with no head and no Status column', () => {
  const view = unitsView(['a', 'b', 'c'].map((slug) => line({ slug })));
  expect(view.grouped).toBe(false);
  expect(view.showStatus).toBe(false);
  expect(unitsTableRows(view, UP_TO_DATE_PAGE).map((r) => r.kind)).toEqual([
    'unit',
    'unit',
    'unit',
  ]);
});

test('a Space where every Unit needs you has no group heads', () => {
  const view = unitsView([
    line({ slug: 'a', gates: ['x/y/z'] }),
    line({ slug: 'b', head: 3, released: 2 }),
  ]);
  expect(view.grouped).toBe(false);
  expect(view.showStatus).toBe(true);
  expect(unitsTableRows(view, UP_TO_DATE_PAGE).map((r) => r.kind)).toEqual(['unit', 'unit']);
});

test('the table heads each group with its whole count', () => {
  const rows = unitsTableRows(unitsView(REST.map(line)), UP_TO_DATE_PAGE);
  expect(rows[0]).toEqual({ kind: 'group', id: 'group:need', label: NEED_YOU, count: 6 });
  expect(rows[7]).toEqual({ kind: 'group', id: 'group:quiet', label: UP_TO_DATE, count: 6 });
  expect(rows).toHaveLength(14);
});

test('the find matches the name or the display name, ignoring case; the count says how many of all', () => {
  const lines = [
    ...['loki', 'loki-config', 'loki-monitor', 'loki-rules', 'loki-svc', 'tempo'].map((slug) =>
      line({ slug }),
    ),
    line({ slug: 'gw', displayName: 'Loki Gateway' }),
  ];
  expect(matchesFind(lines[0], '')).toBe(true);
  expect(matchesFind(lines[0], '  LOKI ')).toBe(true);
  expect(matchesFind(lines[5], 'loki')).toBe(false);
  const view = unitsView(lines, { query: 'loki' });
  expect(view.shown).toBe(6);
  expect(shownCountText(view.shown, view.total)).toBe('6 of 7 Units');
  expect(shownCountText(1, 1)).toBe('1 of 1 Unit');
  expect(shownCountText(5, 1340)).toBe('5 of 1,340 Units');
});

test('the find keeps the groups and the order, and the Status column of the Space', () => {
  const view = unitsView(REST.map(line), { query: 'pdb' });
  expect(view.needYou).toEqual([]);
  expect(view.upToDate.map((l) => l.slug)).toEqual(['pdb']);
  expect(view.grouped).toBe(false);
  expect(view.showStatus).toBe(true);
});

test('?need= narrows the table to the Units in that state, worst first', () => {
  const view = unitsView(REST.map(line), { need: 'unreleased' });
  expect(view.needYou.map((l) => l.slug)).toEqual(['api', 'worker', 'hpa', 'config']);
  expect(view.upToDate).toEqual([]);
  expect(view.grouped).toBe(false);
  expect(unitsView(REST.map(line), { need: 'gated' }).needYou.map((l) => l.slug)).toEqual([
    'api',
  ]);
  expect(unitsView(REST.map(line), { need: 'warning' }).needYou.map((l) => l.slug)).toEqual([
    'worker',
  ]);
  expect(unitsView(REST.map(line), { need: 'stale' }).needYou.map((l) => l.slug)).toEqual([
    'ingress',
    'service',
  ]);
});

test('a state filter keeps the Status column even in a calm Space, and says when nothing matches', () => {
  const view = unitsView([line({ slug: 'a' })], { need: 'gated' });
  expect(view.shown).toBe(0);
  expect(view.showStatus).toBe(true);
  expect(noneWithNeedText('gated')).toBe('No Unit is Gated now.');
  expect(noneWithNeedText('unreleased')).toBe('No Unit has unreleased changes now.');
  expect(noneWithNeedText('stale')).toBe('No Unit is Stale now.');
  expect(noneWithNeedText('warning')).toBe('No Unit has a warning now.');
});

test('a big Space draws every Unit that needs you, and the Up to date ones a page at a time', () => {
  const lines = [
    ...Array.from({ length: 300 }, (_, i) =>
      line({ slug: `need-${i}`, head: 2, released: 1 }),
    ),
    ...Array.from({ length: 600 }, (_, i) => line({ slug: `quiet-${i}` })),
  ];
  const view = unitsView(lines);
  const first = unitsTableRows(view, UP_TO_DATE_PAGE);
  expect(first.filter((r) => r.kind === 'unit' && r.line.needs.length > 0)).toHaveLength(300);
  expect(first.filter((r) => r.kind === 'unit' && r.line.needs.length === 0)).toHaveLength(
    UP_TO_DATE_PAGE,
  );
  expect(first.at(-1)).toEqual({
    kind: 'more',
    id: 'more:quiet',
    shown: UP_TO_DATE_PAGE,
    total: 600,
  });
  const all = unitsTableRows(view, 3 * UP_TO_DATE_PAGE);
  expect(all.filter((r) => r.kind === 'unit')).toHaveLength(900);
  expect(all.some((r) => r.kind === 'more')).toBe(false);
});

test('the B3 big Space (140 Units) fits in the first page, with no "more" row', () => {
  const lines = Array.from({ length: 140 }, (_, i) => line({ slug: `u-${i}` }));
  const rows = unitsTableRows(unitsView(lines), UP_TO_DATE_PAGE);
  expect(rows).toHaveLength(140);
});

test('the Revision cell says what is released only for a Unit with unreleased changes', () => {
  expect(releasedNote(line({ slug: 'api', head: 58, released: 55 }))).toBe('released 55');
  expect(releasedNote(line({ slug: 'new', head: 3, released: 0 }))).toBe('never released');
  expect(releasedNote(line({ slug: 'pdb', head: 4, released: 4 }))).toBeUndefined();
  expect(
    releasedNote(line({ slug: 'base', head: 9, released: 0, target: false })),
  ).toBeUndefined();
});

test('?need= reads only the four states, and the link to all Units keeps the rest of the address', () => {
  expect(parseUnitNeed('gated')).toBe('gated');
  expect(parseUnitNeed('warning')).toBe('warning');
  expect(parseUnitNeed('Gated')).toBeUndefined();
  expect(parseUnitNeed('upgradable')).toBeUndefined();
  expect(parseUnitNeed(null)).toBeUndefined();
  expect(searchWithoutNeed('?tab=units&need=gated')).toBe('?tab=units');
  expect(searchWithoutNeed('?need=stale')).toBe('');
  expect(searchWithoutNeed('')).toBe('');
});

test.describe('the Release tab', () => {
  const lines = REST.map(line);
  const slugsOf = (rows: ReturnType<typeof releaseView>['rows']) =>
    rows.map((r) =>
      r.kind === 'group'
        ? `[${r.label} ${r.count}]`
        : r.kind === 'unit'
          ? r.line.slug
          : r.kind,
    );

  test('groups the Units a Release or an upgrade would change, by what holds them', () => {
    const view = releaseView(lines);
    // Ready: newest change first. api is held by its gate. ingress and service are behind.
    expect(slugsOf(view.rows)).toEqual([
      '[Ready to release 3]',
      'worker',
      'hpa',
      'config',
      '[Held back by a gate 1]',
      'api',
      '[Behind its upstream 2]',
      'ingress',
      'service',
    ]);
    expect(view.total).toBe(6);
    expect(view.shown).toBe(6);
    expect(view.ready).toBe(3);
  });

  test('a Unit that is up to date, or only warns or fails a gate, is not listed', () => {
    const view = releaseView([
      line({ slug: 'quiet', at: '2026-12-01T10:00:00Z' }),
      line({
        slug: 'gated-only',
        gates: ['checkout-prod/require-limits/vet-celexpr'],
        at: '2026-12-01T10:00:00Z',
      }),
      line({
        slug: 'warn-only',
        warnings: ['checkout-prod/replicas-advice/cel-validate'],
        at: '2026-12-01T10:00:00Z',
      }),
    ]);
    expect(view.rows).toEqual([]);
    expect(view.total).toBe(0);
  });

  test('a Unit with unreleased changes that is also behind is said once, where it is held', () => {
    const view = releaseView([
      line({
        slug: 'both',
        head: 5,
        released: 4,
        upstream: { took: 3, head: 4 },
        at: '2026-12-01T10:00:00Z',
      }),
    ]);
    expect(slugsOf(view.rows)).toEqual(['[Ready to release 1]', 'both']);
  });

  test('the find narrows each group and drops the empty ones; the total stays', () => {
    const view = releaseView(lines, 'ing');
    expect(slugsOf(view.rows)).toEqual(['[Behind its upstream 1]', 'ingress']);
    expect(view.shown).toBe(1);
    expect(view.total).toBe(6);
  });
});
