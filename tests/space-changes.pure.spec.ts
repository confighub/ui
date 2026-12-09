// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// The Space page's Changes tab model (`model/spaceChanges.ts`), exercised directly: the merge of
// four paged lists newest first, the horizon that holds back what a list with more pages may
// still change, what "Show older" reads, the filter, and each kind's row. No page, no browser.
import type {
  ChangeOrderRead,
  ExtendedChangeSetRead,
  ExtendedReleaseRead,
  ExtendedRevisionRead,
} from '@confighub/rtk-query';
import { expect, test } from '@playwright/test';

import type { HistoryUser } from '../src/pages/change-orders/changeOrderHistory';
import {
  CHANGES_PAGE_SIZE,
  type ChangeList,
  type ChangesFilter,
  NO_DESCRIPTION,
  type SpaceChangesInput,
  changeOrderIdsOf,
  changeSetUserIdsOf,
  changesHorizon,
  listsToReadMore,
  noChangesText,
  parseChangesFilter,
  sourcesOf,
  spaceChanges,
} from '../src/pages/space-detail/model/spaceChanges';
import { AUTOMATED_USER_ID } from '../src/pages/x/apps/appTypes';

const SPACE = { SpaceID: 'space-prod', Slug: 'eu-prod', ReleaseTargetID: 'target-prod' };
const RELEASES_HREF = '/releases?space=eu-prod';

const SAM = { UserID: 'user-sam', Slug: 'sam-k', Username: 'sam.k', DisplayName: 'Sam K' };
const DANA = { UserID: 'user-dana', Slug: 'dana-o', Username: 'dana.o' };

const at = (day: number, hour = 12) =>
  `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.123456Z`;

function revision(o: {
  id: string;
  at: string;
  unit: string;
  num: number;
  user?: typeof SAM | typeof DANA | 'automation';
  description?: string;
  changeOrders?: ChangeOrderRead[];
  changeSet?: { ChangeSetID: string; Slug: string; DisplayName?: string };
}): ExtendedRevisionRead {
  const user = o.user === 'automation' ? undefined : o.user;
  return {
    Revision: {
      RevisionID: o.id,
      CreatedAt: o.at,
      SpaceID: SPACE.SpaceID,
      UnitID: `unit-${o.unit}`,
      UnitSlug: o.unit,
      RevisionNum: o.num,
      UserID: o.user === 'automation' ? AUTOMATED_USER_ID : user?.UserID,
      Description: o.description,
      ChangeOrders: Object.fromEntries(
        (o.changeOrders ?? []).map((co) => [co.ChangeOrderID, '']),
      ),
      ChangeSetID: o.changeSet?.ChangeSetID,
    },
    User: user,
    ChangeOrders: o.changeOrders,
    ChangeSet: o.changeSet,
  };
}

function changeOrder(
  o: Partial<ChangeOrderRead> & { ChangeOrderID: string; Slug: string },
): ChangeOrderRead {
  return {
    SpaceID: 'space-base',
    SpaceSlug: 'checkout-base',
    UpdateType: 'UpgradeUnit',
    ...o,
  };
}

function release(o: {
  id: string;
  at: string;
  num: number;
  units?: number;
  published?: boolean;
  targetId?: string;
  targetSlug?: string;
  changeOrder?: { ChangeOrderID: string; Slug: string; DisplayName?: string };
  user?: typeof SAM;
}): ExtendedReleaseRead {
  return {
    Release: {
      ReleaseID: o.id,
      CreatedAt: o.at,
      SpaceID: SPACE.SpaceID,
      ReleaseNum: o.num,
      UnitCount: o.units,
      Published: o.published ?? true,
      TargetID: o.targetId ?? SPACE.ReleaseTargetID,
      UserID: o.user?.UserID,
    },
    Target: {
      TargetID: o.targetId ?? SPACE.ReleaseTargetID,
      Slug: o.targetSlug ?? 'eu-prod-cluster',
    },
    ChangeOrder: o.changeOrder,
    User: o.user,
  };
}

function changeSet(o: {
  id: string;
  at: string;
  slug: string;
  state?: string;
  userId?: string;
  description?: string;
}): ExtendedChangeSetRead {
  return {
    ChangeSet: {
      ChangeSetID: o.id,
      CreatedAt: o.at,
      Slug: o.slug,
      SpaceID: SPACE.SpaceID,
      SpaceSlug: SPACE.Slug,
      State: o.state ?? 'Closed',
      UserID: o.userId,
      Description: o.description,
    },
  };
}

const done = <T>(rows: T[]): ChangeList<T> => ({ rows, more: false });
const paged = <T>(rows: T[]): ChangeList<T> => ({ rows, more: true });

function input(over: Partial<SpaceChangesInput> = {}): SpaceChangesInput {
  return {
    space: SPACE,
    releasesHref: RELEASES_HREF,
    promotions: done([]),
    revisions: done([]),
    releases: done([]),
    changeSets: done([]),
    changeOrders: { byId: new Map(), pending: false, failed: false },
    changeSetUsers: { byId: new Map(), pending: false, failed: false },
    filter: 'all',
    ...over,
  };
}

const keys = (i: SpaceChangesInput) => spaceChanges(i).changes.map((c) => c.key);

test.describe('the merge', () => {
  test('lists read to their end merge newest first, across kinds', () => {
    const result = spaceChanges(
      input({
        revisions: done([
          revision({ id: 'r-hpa-12', at: at(5, 16), unit: 'hpa', num: 12 }),
          revision({ id: 'r-ingress-15', at: at(1), unit: 'ingress', num: 15 }),
        ]),
        releases: done([release({ id: 'rel-41', at: at(3), num: 41 })]),
        changeSets: done([changeSet({ id: 'cs-hpa', at: at(5, 15), slug: 'hpa-headroom' })]),
      }),
    );
    expect(result.changes.map((c) => c.key)).toEqual([
      'Revision:r-hpa-12',
      'ChangeSet:cs-hpa',
      'Release:rel-41',
      'Revision:r-ingress-15',
    ]);
    expect(result.hasOlder).toBe(false);
    expect(result.readMore).toEqual([]);
  });

  test('fractional seconds of different lengths still order by time, not by text', () => {
    const result = keys(
      input({
        revisions: done([
          revision({ id: 'short', at: '2026-12-05T10:00:00.5Z', unit: 'a', num: 1 }),
          revision({ id: 'long', at: '2026-12-05T10:00:00.45Z', unit: 'b', num: 1 }),
        ]),
      }),
    );
    expect(result).toEqual(['Revision:short', 'Revision:long']);
  });

  test('a tie in time keeps one order: ChangeOrder, Release, ChangeSet, Revision', () => {
    const co = changeOrder({ ChangeOrderID: 'co-1', Slug: 'image-bump' });
    const same = at(4);
    const result = keys(
      input({
        promotions: done([
          revision({ id: 'p1', at: same, unit: 'api', num: 3, changeOrders: [co] }),
        ]),
        revisions: done([revision({ id: 'r1', at: same, unit: 'hpa', num: 2 })]),
        releases: done([release({ id: 'rel-1', at: same, num: 1 })]),
        changeSets: done([changeSet({ id: 'cs-1', at: same, slug: 'x' })]),
      }),
    );
    expect(result).toEqual([
      'ChangeOrder:co-1',
      'Release:rel-1',
      'ChangeSet:cs-1',
      'Revision:r1',
    ]);
  });
});

test.describe('the horizon', () => {
  test('a list with more pages holds back every row at or older than its oldest row read', () => {
    const result = spaceChanges(
      input({
        // Revisions read down to Dec 4; the server has more.
        revisions: paged([
          revision({ id: 'r-6', at: at(6), unit: 'a', num: 6 }),
          revision({ id: 'r-4', at: at(4), unit: 'a', num: 4 }),
        ]),
        // Releases read to their end, older than the horizon too.
        releases: done([
          release({ id: 'rel-5', at: at(5), num: 5 }),
          release({ id: 'rel-4', at: at(4), num: 4 }),
          release({ id: 'rel-2', at: at(2), num: 2 }),
        ]),
      }),
    );
    // Rev 4 is the horizon itself: the next page can hold more at the same time, so it waits.
    expect(result.changes.map((c) => c.key)).toEqual(['Revision:r-6', 'Release:rel-5']);
    expect(result.hasOlder).toBe(true);
    expect(result.readMore).toEqual(['revisions']);
  });

  test('a list read to its end does not cut the history', () => {
    expect(
      changesHorizon([
        { times: [5, 3], more: false },
        { times: [9, 8], more: false },
      ]),
    ).toBe(-Infinity);
  });

  test('the horizon is the newest of the oldest rows of the lists with more', () => {
    expect(
      changesHorizon([
        { times: [10, 7], more: true },
        { times: [9, 4], more: true },
        { times: [12, 1], more: false },
      ]),
    ).toBe(7);
  });

  test('a list with more and no row read holds back everything', () => {
    expect(changesHorizon([{ times: [], more: true }])).toBe(Infinity);
    const result = spaceChanges(
      input({
        revisions: paged([]),
        releases: done([release({ id: 'rel-5', at: at(5), num: 5 })]),
      }),
    );
    expect(result.changes).toEqual([]);
    expect(result.hasOlder).toBe(true);
    expect(result.readMore).toEqual(['revisions']);
  });

  test('a filter cuts at its own list only', () => {
    const lists = {
      revisions: paged([revision({ id: 'r-6', at: at(6), unit: 'a', num: 6 })]),
      releases: done([
        release({ id: 'rel-5', at: at(5), num: 5 }),
        release({ id: 'rel-2', at: at(2), num: 2 }),
      ]),
    };
    expect(keys(input({ ...lists, filter: 'all' }))).toEqual([]);
    const releasesOnly = spaceChanges(input({ ...lists, filter: 'releases' }));
    expect(releasesOnly.changes.map((c) => c.key)).toEqual(['Release:rel-5', 'Release:rel-2']);
    expect(releasesOnly.hasOlder).toBe(false);
    expect(releasesOnly.readMore).toEqual([]);
  });
});

test.describe('Show older', () => {
  const times = (n: number, from: number) => Array.from({ length: n }, (_, i) => from - i);

  test('reads the list that holds the horizon, and lists that hold back less than a page', () => {
    const read = listsToReadMore(
      {
        // Oldest read 100: the horizon.
        promotions: { times: [200, 100], more: true },
        // Holds back a full page under the horizon: it has enough to show.
        revisions: { times: [150, ...times(CHANGES_PAGE_SIZE, 99)], more: true },
        // Holds back 1 under the horizon.
        releases: { times: [180, 90], more: true },
        // Read to its end.
        changeSets: { times: [50], more: false },
      },
      ['promotions', 'revisions', 'releases', 'changeSets'],
    );
    expect(read).toEqual(['promotions', 'releases']);
  });

  test('a list whose whole page shares the horizon time is still read further', () => {
    const tied = Array.from({ length: CHANGES_PAGE_SIZE }, () => 100);
    const read = listsToReadMore(
      {
        promotions: { times: [], more: false },
        revisions: { times: tied, more: true },
        releases: { times: [], more: false },
        changeSets: { times: [], more: false },
      },
      ['promotions', 'revisions', 'releases', 'changeSets'],
    );
    expect(read).toEqual(['revisions']);
  });

  test('reads only the lists of the filter', () => {
    const read = listsToReadMore(
      {
        promotions: { times: [5], more: true },
        revisions: { times: [6], more: true },
        releases: { times: [7], more: true },
        changeSets: { times: [8], more: true },
      },
      ['changeSets'],
    );
    expect(read).toEqual(['changeSets']);
  });
});

test.describe('ChangeOrders', () => {
  const image = changeOrder({
    ChangeOrderID: 'co-image',
    Slug: 'image-2026-12-04',
    DisplayName: 'checkout image 2026.12.04',
    Description: 'image tag 2026.11.28-4f1a2c9 → 2026.12.04-a81c3d0',
  });

  test('the Revisions one ChangeOrder names here are one row, at the newest, with its Units', () => {
    const [row] = spaceChanges(
      input({
        promotions: done([
          revision({
            id: 'p-worker',
            at: at(7, 9),
            unit: 'worker',
            num: 8,
            user: SAM,
            changeOrders: [image],
          }),
          revision({
            id: 'p-api',
            at: at(7, 8),
            unit: 'api',
            num: 21,
            user: DANA,
            changeOrders: [image],
          }),
        ]),
      }),
    ).changes;
    expect(row.key).toBe('ChangeOrder:co-image');
    expect(row.kind).toBe('ChangeOrder');
    expect(row.at).toBe(at(7, 9));
    expect(row.name).toBe('checkout image 2026.12.04');
    expect(row.verb).toBe('promoted here');
    expect(row.href).toBe('/change-orders/checkout-base/image-2026-12-04');
    expect(row.units).toEqual(['api', 'worker']);
    expect(row.detail).toBe('image tag 2026.11.28-4f1a2c9 → 2026.12.04-a81c3d0');
    // Who made the newest Revision here.
    expect(row.by.name).toBe('Sam K');
  });

  test('a Revision two ChangeOrders name is in both rows', () => {
    const other = changeOrder({ ChangeOrderID: 'co-other', Slug: 'other' });
    const result = keys(
      input({
        promotions: done([
          revision({ id: 'p1', at: at(6), unit: 'api', num: 4, changeOrders: [image, other] }),
        ]),
      }),
    );
    expect(result).toEqual(['ChangeOrder:co-image', 'ChangeOrder:co-other']);
  });

  test('the verb says whether the change started here, was promoted here or ran here', () => {
    const verbOf = (order: ChangeOrderRead) =>
      spaceChanges(
        input({
          promotions: done([
            revision({ id: 'p', at: at(6), unit: 'api', num: 4, changeOrders: [order] }),
          ]),
        }),
      ).changes[0].verb;
    expect(
      verbOf(changeOrder({ ChangeOrderID: 'a', Slug: 'a', OriginSpaceIDs: [SPACE.SpaceID] })),
    ).toBe('started here');
    expect(
      verbOf(changeOrder({ ChangeOrderID: 'b', Slug: 'b', OriginSpaceIDs: ['space-base'] })),
    ).toBe('promoted here');
    expect(verbOf(changeOrder({ ChangeOrderID: 'c', Slug: 'c', UpdateType: 'Invoke' }))).toBe(
      'ran here',
    );
  });

  test('State comes from the ChangeOrder read: In progress until it is done', () => {
    const statusFor = (
      state: string | undefined,
      read: Partial<SpaceChangesInput['changeOrders']> = {},
    ) =>
      spaceChanges(
        input({
          promotions: done([
            revision({ id: 'p', at: at(6), unit: 'api', num: 4, changeOrders: [image] }),
          ]),
          changeOrders: {
            byId:
              state === undefined
                ? new Map()
                : new Map([[image.ChangeOrderID!, { ...image, State: state }]]),
            pending: false,
            failed: false,
            ...read,
          },
        }),
      ).changes[0].status;
    expect(statusFor('InProgress')).toEqual({
      kind: 'word',
      word: 'In progress',
      tone: 'progress',
    });
    expect(statusFor('New')).toEqual({ kind: 'word', word: 'In progress', tone: 'progress' });
    expect(statusFor('Released')).toBeUndefined();
    expect(statusFor('Resolved')).toBeUndefined();
    expect(statusFor('Aborted')).toBeUndefined();
    // Not read yet, or the read failed: neither is "done".
    expect(statusFor(undefined, { pending: true })).toEqual({ kind: 'reading' });
    expect(statusFor(undefined, { failed: true })).toEqual({ kind: 'unknown' });
  });

  test('the ChangeOrder read names it when the Revision carries no copy', () => {
    const [row] = spaceChanges(
      input({
        promotions: done([
          {
            ...revision({ id: 'p', at: at(6), unit: 'api', num: 4, changeOrders: [image] }),
            ChangeOrders: undefined,
          },
        ]),
        changeOrders: {
          byId: new Map([[image.ChangeOrderID!, image]]),
          pending: false,
          failed: false,
        },
      }),
    ).changes;
    expect(row.name).toBe('checkout image 2026.12.04');
  });

  test('a ChangeOrder nobody can read has no link and no id on screen', () => {
    const [row] = spaceChanges(
      input({
        promotions: done([
          {
            ...revision({ id: 'p', at: at(6), unit: 'api', num: 4, changeOrders: [image] }),
            ChangeOrders: undefined,
          },
        ]),
      }),
    ).changes;
    expect(row.name).toBe('A ChangeOrder you cannot read');
    expect(row.name).not.toContain('co-image');
    expect(row.href).toBeUndefined();
  });

  test('without a ChangeOrder description, the newest Revision says what changed', () => {
    const plain = changeOrder({ ChangeOrderID: 'co-plain', Slug: 'plain' });
    const [row] = spaceChanges(
      input({
        promotions: done([
          revision({
            id: 'p',
            at: at(6),
            unit: 'api',
            num: 4,
            description: 'replicas 2 → 3',
            changeOrders: [plain],
          }),
        ]),
      }),
    ).changes;
    expect(row.detail).toBe('replicas 2 → 3');
  });

  test('changeOrderIdsOf: each ChangeOrder the promotions name, once, sorted', () => {
    const other = changeOrder({ ChangeOrderID: 'co-a', Slug: 'a' });
    expect(
      changeOrderIdsOf([
        revision({ id: 'p1', at: at(6), unit: 'api', num: 4, changeOrders: [image] }),
        revision({
          id: 'p2',
          at: at(5),
          unit: 'worker',
          num: 2,
          changeOrders: [image, other],
        }),
      ]),
    ).toEqual(['co-a', 'co-image']);
  });
});

test.describe('Revisions', () => {
  test('a Revision row names its Unit and number, and links to that Revision', () => {
    const [row] = spaceChanges(
      input({
        revisions: done([
          revision({
            id: 'r',
            at: at(5),
            unit: 'hpa',
            num: 12,
            user: DANA,
            description: 'maxReplicas 10 → 14',
            changeSet: {
              ChangeSetID: 'cs-1',
              Slug: 'hpa-headroom',
              DisplayName: 'hpa holiday headroom',
            },
          }),
        ]),
      }),
    ).changes;
    expect(row).toMatchObject({
      kind: 'Revision',
      name: 'hpa',
      nameIsSlug: true,
      verb: 'revision 12',
      detail: 'maxReplicas 10 → 14',
      note: 'in ChangeSet hpa holiday headroom',
    });
    expect(row.href).toContain('/units/space-prod/unit-hpa?');
    expect(row.href).toContain('revision=12');
    expect(row.by.name).toBe('dana.o');
  });

  test('no description leaves the detail empty, for the row to say so', () => {
    const [row] = spaceChanges(
      input({ revisions: done([revision({ id: 'r', at: at(5), unit: 'service', num: 9 })]) }),
    ).changes;
    expect(row.detail).toBe('');
    expect(NO_DESCRIPTION).toBe('No change description');
  });

  test('an automated Revision is by Automation; one with no user is Not recorded', () => {
    const result = spaceChanges(
      input({
        revisions: done([
          revision({ id: 'auto', at: at(5), unit: 'a', num: 2, user: 'automation' }),
          revision({ id: 'none', at: at(4), unit: 'a', num: 1 }),
        ]),
      }),
    ).changes;
    expect(result.map((c) => c.by.name)).toEqual(['Automation', 'Not recorded']);
  });
});

test.describe('Releases', () => {
  test("the newest published Release for the Space's Target is Live, and says its Target", () => {
    const result = spaceChanges(
      input({
        releases: done([
          release({ id: 'rel-42', at: at(6), num: 42, published: false }),
          release({
            id: 'rel-41',
            at: at(3),
            num: 41,
            units: 12,
            user: SAM,
            changeOrder: {
              ChangeOrderID: 'co-1',
              Slug: 'image',
              DisplayName: 'checkout image 2026.11.28',
            },
          }),
          release({ id: 'rel-40', at: at(1), num: 40, units: 1 }),
        ]),
      }),
    ).changes;
    expect(result.map((c) => [c.name, c.verb, c.status])).toEqual([
      ['Release 42', 'withdrawn', undefined],
      ['Release 41', 'to eu-prod-cluster', { kind: 'word', word: 'Live', tone: 'ok' }],
      ['Release 40', '', undefined],
    ]);
    expect(result[1].detail).toBe('12 Units, from ChangeOrder checkout image 2026.11.28');
    expect(result[1].by.name).toBe('Sam K');
    expect(result[1].href).toBe(RELEASES_HREF);
    expect(result[2].detail).toBe('1 Unit');
  });

  test('a Release for another Target says which, and is not Live', () => {
    const [row] = spaceChanges(
      input({
        releases: done([
          release({
            id: 'rel-9',
            at: at(3),
            num: 9,
            targetId: 'target-old',
            targetSlug: 'old-cluster',
          }),
        ]),
      }),
    ).changes;
    expect(row.verb).toBe('to old-cluster');
    expect(row.status).toBeUndefined();
  });

  test('a Space with no Target has no Live Release', () => {
    const [row] = spaceChanges(
      input({
        space: { SpaceID: SPACE.SpaceID, Slug: SPACE.Slug },
        releases: done([release({ id: 'rel-1', at: at(3), num: 1 })]),
      }),
    ).changes;
    expect(row.status).toBeUndefined();
  });

  test('a newer withdrawn Release is not Live, while the Live one waits under the horizon', () => {
    const result = spaceChanges(
      input({
        releases: paged([
          release({ id: 'rel-2', at: at(5), num: 2, published: false }),
          release({ id: 'rel-1', at: at(4), num: 1 }),
        ]),
      }),
    ).changes;
    // Release 1 is the horizon, so it waits; Release 2 is not Live.
    expect(result.map((c) => [c.name, c.status])).toEqual([['Release 2', undefined]]);
  });
});

test.describe('ChangeSets', () => {
  test('an Open ChangeSet says Open; a Closed one says nothing', () => {
    const result = spaceChanges(
      input({
        changeSets: done([
          changeSet({
            id: 'cs-open',
            at: at(5),
            slug: 'hpa-headroom',
            state: 'Open',
            userId: DANA.UserID,
          }),
          changeSet({
            id: 'cs-closed',
            at: at(2),
            slug: 'vat-rates',
            state: 'Closed',
            description: 'new rates',
          }),
        ]),
        changeSetUsers: {
          byId: new Map<string, HistoryUser>([[DANA.UserID, DANA]]),
          pending: false,
          failed: false,
        },
      }),
    ).changes;
    expect(result.map((c) => [c.name, c.verb, c.status])).toEqual([
      ['hpa-headroom', 'created', { kind: 'word', word: 'Open', tone: 'progress' }],
      ['vat-rates', 'created', undefined],
    ]);
    expect(result[0].href).toBe('/change-sets/eu-prod/hpa-headroom');
    expect(result[0].by.name).toBe('dana.o');
    expect(result[1].detail).toBe('new rates');
  });

  test("a ChangeSet's person is Loading while the Users are read", () => {
    const [row] = spaceChanges(
      input({
        changeSets: done([
          changeSet({ id: 'cs', at: at(5), slug: 'x', userId: 'user-later' }),
        ]),
        changeSetUsers: { byId: new Map(), pending: true, failed: false },
      }),
    ).changes;
    expect(row.by.kind).toBe('loading');
  });

  test('changeSetUserIdsOf leaves out Automation and repeats', () => {
    expect(
      changeSetUserIdsOf([
        changeSet({ id: '1', at: at(5), slug: 'a', userId: 'user-b' }),
        changeSet({ id: '2', at: at(4), slug: 'b', userId: AUTOMATED_USER_ID }),
        changeSet({ id: '3', at: at(3), slug: 'c', userId: 'user-b' }),
        changeSet({ id: '4', at: at(2), slug: 'd', userId: 'user-a' }),
        changeSet({ id: '5', at: at(1), slug: 'e' }),
      ]),
    ).toEqual(['user-a', 'user-b']);
  });
});

test.describe('the filter', () => {
  const co = changeOrder({ ChangeOrderID: 'co-1', Slug: 'image' });
  const all = input({
    promotions: done([
      revision({ id: 'p', at: at(7), unit: 'api', num: 3, changeOrders: [co] }),
    ]),
    revisions: done([revision({ id: 'r', at: at(6), unit: 'hpa', num: 2 })]),
    releases: done([release({ id: 'rel', at: at(5), num: 1 })]),
    changeSets: done([changeSet({ id: 'cs', at: at(4), slug: 'x' })]),
  });
  const kindsFor = (filter: ChangesFilter) =>
    spaceChanges({ ...all, filter }).changes.map((c) => c.kind);

  test('each filter shows its kind only', () => {
    expect(kindsFor('all')).toEqual(['ChangeOrder', 'Revision', 'Release', 'ChangeSet']);
    expect(kindsFor('changeorders')).toEqual(['ChangeOrder']);
    expect(kindsFor('revisions')).toEqual(['Revision']);
    expect(kindsFor('releases')).toEqual(['Release']);
    expect(kindsFor('changesets')).toEqual(['ChangeSet']);
  });

  test('the URL value names the filter; anything else is All', () => {
    expect(parseChangesFilter('releases')).toBe('releases');
    expect(parseChangesFilter('ChangeOrders')).toBe('changeorders');
    expect(parseChangesFilter('nonsense')).toBe('all');
    expect(parseChangesFilter(null)).toBe('all');
  });

  test('the empty text says whether older changes may still come', () => {
    expect(noChangesText('all', false)).toBe('No changes yet');
    expect(noChangesText('releases', false)).toBe('No Releases yet');
    expect(noChangesText('changeorders', true)).toBe('No ChangeOrders to show yet');
  });
});

test('the lists a set of offered filters reads', () => {
  expect(
    [...sourcesOf(['all', 'changeorders', 'releases', 'changesets', 'revisions'])].sort(),
  ).toEqual(['changeSets', 'promotions', 'releases', 'revisions']);
  expect([...sourcesOf(['all'])].sort()).toEqual([
    'changeSets',
    'promotions',
    'releases',
    'revisions',
  ]);
  expect([...sourcesOf(['all', 'changeorders', 'releases'])].sort()).toEqual([
    'promotions',
    'releases',
  ]);
  expect([...sourcesOf(['changesets'])]).toEqual(['changeSets']);
});
