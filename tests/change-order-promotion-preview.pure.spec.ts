// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// What a promote dry run says each Unit would hold — `readPromotionPreview`. Pure
// derivation, no page, no browser.
//
// The stage tree reads "no configuration back" in two ways that must not be confused: a
// Unit the promotion does not write keeps what it holds, and a Unit it would write but
// gave nothing for is undetermined. The first renders as unchanged; the second must never.

import { expect, test } from '@playwright/test';

import type { PromoteResult } from '@confighub/rtk-query';
import { readPromotionPreview } from '../src/pages/x/apps/change-order/changeOrderChanges';

const SPACE = 'space-1';

function result(units: NonNullable<PromoteResult['Spaces']>[number]['Units'], action = 'Promote'): PromoteResult {
  return { DryRun: true, Spaces: [{ SpaceID: SPACE, Action: action, Units: units }] };
}

const DIFF = {
  Resources: [
    {
      ChangeType: 'Update' as const,
      Changes: [{ ChangeType: 'Update', Path: 'image', FromValue: 'nginx:v1.0.0', ToValue: 'nginx:v1.1.0' }],
    },
  ],
};

test('a Unit the promotion writes carries what it would hold, and what changes in it', () => {
  const preview = readPromotionPreview(
    result([{ UnitID: 'web', Action: 'Resolve', ConfigData: 'image: nginx:v1.1.0\n', Diff: DIFF }]),
  );
  expect(preview.dataByUnitId.get('web')).toBe('image: nginx:v1.1.0\n');
  expect(preview.diffByUnitId.get('web')).toEqual(DIFF);
  expect(preview.unchangedUnitIds.size).toBe(0);
  expect(preview.undeterminedUnitIds.size).toBe(0);
});

test('a Unit the promotion writes with no diff of what changes is undetermined', () => {
  const preview = readPromotionPreview(
    result([{ UnitID: 'web', Action: 'Resolve', ConfigData: 'image: nginx:v1.1.0\n' }]),
  );
  expect(preview.undeterminedUnitIds.has('web')).toBe(true);
  expect(preview.dataByUnitId.has('web')).toBe(false);
});

/* The server leaves an empty string out of its response, so an emptied Unit has a Diff alone. */
test('a Unit the promotion empties holds nothing, and its diff says what goes', () => {
  const deleted = { Resources: [{ ChangeType: 'Delete' as const, FromValue: 'kind: VPA\n' }] };
  const preview = readPromotionPreview(result([{ UnitID: 'vpa', Action: 'Upgrade', Diff: deleted }]));
  expect(preview.dataByUnitId.get('vpa')).toBe('');
  expect(preview.diffByUnitId.get('vpa')).toEqual(deleted);
  expect(preview.undeterminedUnitIds.size).toBe(0);
});

test('a Unit the promotion marks, skips or leaves alone is unchanged', () => {
  const preview = readPromotionPreview(
    result([
      { UnitID: 'marked', Action: 'Mark' },
      { UnitID: 'skipped', Action: 'Skip', Reason: 'NotCovered' },
      { UnitID: 'level', Action: 'Unchanged' },
    ]),
  );
  expect([...preview.unchangedUnitIds].sort()).toEqual(['level', 'marked', 'skipped']);
  expect(preview.undeterminedUnitIds.size).toBe(0);
});

test('a Unit the promotion would write and gave nothing for is undetermined', () => {
  const preview = readPromotionPreview(result([{ UnitID: 'web', Action: 'Upgrade' }]));
  expect(preview.undeterminedUnitIds.has('web')).toBe(true);
  expect(preview.unchangedUnitIds.has('web')).toBe(false);
});

test('a Unit with an error is undetermined, whatever its action', () => {
  const preview = readPromotionPreview(
    result([{ UnitID: 'web', Action: 'Skip', Error: { Message: 'merge conflict' } }]),
  );
  expect(preview.undeterminedUnitIds.has('web')).toBe(true);
  expect(preview.unchangedUnitIds.has('web')).toBe(false);
});

test('what the promotion would withhold is kept per Unit', () => {
  const preview = readPromotionPreview(
    result([
      {
        UnitID: 'web',
        Action: 'Resolve',
        ConfigData: 'image: nginx:v1.1.0\n',
        Diff: DIFF,
        Conflicts: [{ Reason: 'Guarded', Path: 'spec.replicas' }],
      },
    ]),
  );
  expect(preview.conflictsByUnitId.get('web')).toEqual([
    expect.objectContaining({ reason: 'Guarded', path: 'spec.replicas', blocks: true }),
  ]);
});

/*
 * A dry run cannot plan a Space that takes from another Space of the same promotion, and
 * returns it Blocked with no Units. Its Units have no answer, which is not "no change".
 */
test('a Space the dry run could not plan leaves its Units undetermined', () => {
  const preview = readPromotionPreview(result(undefined, 'Blocked'));
  expect(preview.undeterminedSpaceIds.has(SPACE)).toBe(true);
  expect(readPromotionPreview(result(undefined, 'Failed')).undeterminedSpaceIds.has(SPACE)).toBe(true);
  expect(readPromotionPreview(result(undefined, 'Promote')).undeterminedSpaceIds.size).toBe(0);
});

test('a clone the dry run would make has no Unit to stand beside, and is left out', () => {
  const preview = readPromotionPreview(result([{ Slug: 'cache', Action: 'Clone', ConfigData: 'x: 1\n' }]));
  expect(preview.dataByUnitId.size).toBe(0);
});

/*
 * WHY A SPACE WENT UNPLANNED DECIDES WHETHER THE READER IS WARNED. A Space
 * that takes from another Space of the same promotion is Blocked on every dry
 * run of a chained ChangeOrder, which is ordinary; one that failed to plan is not.
 * The reason is carried per Space so the two can be told apart.
 */
test('each Space the dry run did not plan carries why', () => {
  const preview = readPromotionPreview({
    DryRun: true,
    Spaces: [
      { SpaceID: 'chained', Action: 'Blocked', Reason: 'UpstreamPromotedFirst' },
      { SpaceID: 'behind', Action: 'Blocked', Reason: 'UpstreamFailed' },
      { SpaceID: 'broken', Action: 'Failed', Error: { Message: 'merge refused' } },
      { SpaceID: 'fine', Action: 'Promote', Units: [{ UnitID: 'web', Action: 'Mark' }] },
      { SpaceID: 'level', Action: 'Unchanged' },
    ],
  });
  expect(Object.fromEntries(preview.unplannedReasonBySpaceId)).toEqual({
    chained: 'UpstreamPromotedFirst',
    behind: 'UpstreamFailed',
    broken: 'Failed',
  });
  // The same Spaces as `undeterminedSpaceIds`, never more and never fewer.
  expect([...preview.undeterminedSpaceIds].sort()).toEqual([...preview.unplannedReasonBySpaceId.keys()].sort());
});

test('a Space blocked with no reason code is named by its action', () => {
  expect(readPromotionPreview(result(undefined, 'Blocked')).unplannedReasonBySpaceId.get(SPACE)).toBe('Blocked');
  expect(readPromotionPreview(result(undefined, 'Promote')).unplannedReasonBySpaceId.size).toBe(0);
});

test('the Links a promotion would copy, update or archive are kept per Space, and not those it leaves or fails on', () => {
  const preview = readPromotionPreview({
    DryRun: true,
    Spaces: [
      {
        SpaceID: 'prod-eu',
        Action: 'Promote',
        Links: [
          { Slug: 'api-to-db', Action: 'Archive', Reason: 'UpstreamLinkArchived', Message: 'the link it was copied from is archived' },
          { Slug: 'api-to-cache', Action: 'Create' },
          { Slug: 'api-to-queue', Action: 'Unchanged', Reason: 'Adopted' },
          { Slug: 'api-to-far', Action: 'Skip', Reason: 'TargetUnitMissing' },
          { Slug: 'api-to-log', Action: 'Create', Error: { Message: 'refused' } },
          { Slug: 'api-to-metrics', Action: 'Update', Paths: ['Labels'], Withheld: ['AutoUpdate'] },
          { Slug: 'api-to-trace', Action: 'Diverged', Paths: ['ToUnit'] },
          { Slug: 'api-to-mail', Action: 'Blocked', Error: { Message: 'holds a change the link has not taken' } },
        ],
      },
      { SpaceID: 'prod-us', Action: 'Promote', Links: [{ Slug: 'api-to-queue', Action: 'Unchanged' }] },
    ],
  });
  expect(Object.fromEntries(preview.linkChangesBySpaceId)).toEqual({
    'prod-eu': [
      { slug: 'api-to-db', action: 'Archive', reason: 'UpstreamLinkArchived', message: 'the link it was copied from is archived' },
      { slug: 'api-to-cache', action: 'Create' },
      { slug: 'api-to-metrics', action: 'Update', paths: ['Labels'], withheld: ['AutoUpdate'] },
      { slug: 'api-to-trace', action: 'Diverged', paths: ['ToUnit'] },
    ],
  });
});
