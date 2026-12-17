// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// The Links box under a stage's outcome boxes: the Links its promotion would copy into its
// Spaces or archive there, one row per Link and what happens to it, with the Spaces it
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

test('no Link changes, no rows', () => {
  expect(stageLinkRows(new Map(), nameOf)).toEqual([]);
});
