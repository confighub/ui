// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// The Links box under a stage's outcome boxes: the Links its promotion would copy into its
// Spaces, update or archive there, one row per Link and what happens to it, with the Spaces it
// happens in, so a Link copied into many Spaces is one row and not one per Space.
import { expect, test } from '@playwright/test';

import { stageLinkRows } from '../src/pages/change-orders/stage/stageLinkRows';

const names: Record<string, string> = { s1: 'prod-us', s2: 'prod-eu', s3: 'prod-ap' };
const nameOf = (spaceId: string) => names[spaceId] ?? spaceId;

test('one row per Link and what happens to it, with the Spaces it happens in', () => {
  const rows = stageLinkRows(
    new Map([
      [
        's1',
        [
          { slug: 'api-to-db', action: 'Archive' as const, reason: 'UpstreamLinkArchived' },
          { slug: 'api-to-cache', action: 'Create' as const },
        ],
      ],
      [
        's2',
        [
          { slug: 'api-to-db', action: 'Archive' as const, reason: 'UpstreamLinkArchived' },
          { slug: 'api-to-cache', action: 'Create' as const },
          { slug: 'api-to-log', action: 'Archive' as const, message: 'some other reason' },
        ],
      ],
      ['s3', [{ slug: 'api-to-cache', action: 'Create' as const }]],
    ]),
    nameOf,
  );
  expect(rows).toEqual([
    {
      slug: 'api-to-cache',
      action: 'Create',
      text: 'Copied from upstream.',
      spaces: [
        { spaceId: 's3', name: 'prod-ap' },
        { spaceId: 's2', name: 'prod-eu' },
        { spaceId: 's1', name: 'prod-us' },
      ],
    },
    {
      slug: 'api-to-db',
      action: 'Archive',
      text: 'The Link it was copied from is archived.',
      spaces: [
        { spaceId: 's2', name: 'prod-eu' },
        { spaceId: 's1', name: 'prod-us' },
      ],
    },
    {
      slug: 'api-to-log',
      action: 'Archive',
      text: 'some other reason',
      spaces: [{ spaceId: 's2', name: 'prod-eu' }],
    },
  ]);
});

test('the same Link archived for different reasons is two rows', () => {
  const rows = stageLinkRows(
    new Map([
      [
        's1',
        [{ slug: 'api-to-db', action: 'Archive' as const, reason: 'UpstreamLinkArchived' }],
      ],
      [
        's2',
        [{ slug: 'api-to-db', action: 'Archive' as const, reason: 'UpstreamLinkDeleted' }],
      ],
    ]),
    nameOf,
  );
  expect(rows.map((row) => row.text)).toEqual([
    'The Link it was copied from is archived.',
    'The Link it was copied from no longer exists.',
  ]);
});

test('an update says what it changes and what is kept on merge, and a copy that differs what it keeps', () => {
  const taken =
    'another link in the space has the slug api-to-db, so this copy is named api-to-db-2; rename or delete one of the two';
  const rows = stageLinkRows(
    new Map([
      [
        's1',
        [
          {
            slug: 'api-to-cache',
            action: 'Update' as const,
            paths: ['Labels', 'ManualBindings'],
            withheld: ['AutoUpdate'],
          },
          { slug: 'api-to-db-2', action: 'Update' as const, paths: ['Labels'], reason: 'SlugTaken', message: taken },
          { slug: 'api-to-trace', action: 'Diverged' as const, paths: ['ToUnit'] },
          { slug: 'api-to-log-2', action: 'Create' as const, reason: 'SlugTaken', message: 'named api-to-log-2' },
        ],
      ],
    ]),
    nameOf,
  );
  expect(rows.map((row) => [row.slug, row.action, row.text])).toEqual([
    ['api-to-cache', 'Update', 'Takes upstream changes to Labels, ManualBindings. Kept on merge: AutoUpdate.'],
    ['api-to-db-2', 'Update', `Takes upstream changes to Labels. ${taken}`],
    ['api-to-log-2', 'Create', 'Copied from upstream. named api-to-log-2'],
    ['api-to-trace', 'Diverged', 'Differs from the Link it was copied from, and keeps its own ToUnit.'],
  ]);
});

test('no Link changes, no rows', () => {
  expect(stageLinkRows(new Map(), nameOf)).toEqual([]);
});
