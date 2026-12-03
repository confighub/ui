// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// A ChangeOrder whose own Space does not hold the change from the
// start: a fan-out ChangeOrder (TransformPaths, Upsert, Insert), whose change is
// made in Spaces outside its scope and reaches each in-scope Space over that
// Space's own Links, and an Invoke one. The server promotes such a Space like
// any other and counts it as resolved only once it has been. Pure derivation, no
// page, no browser.
//
// Two things the UpgradeUnit shape takes for granted are untrue here:
//
//  - PROGRESS. Before the first promotion `ResolvedSpaceIDs` is genuinely empty,
//    which the UpgradeUnit reading takes as the server having failed to answer.
//  - THE WRITE SET. The ChangeOrder's own Space is a promotion target, and a
//    promote that leaves it out leaves it behind.

import { expect, test } from '@playwright/test';

import type { ChangeWorkflowSpec, ComponentRead, ExtendedSpaceRead } from '@confighub/rtk-query';
import { stageWhereSpace } from '../src/pages/x/apps/change-order/changeOrderWorkflow';
import {
  buildConsoleRow,
  orderComponent,
  promotionFor,
  type ConsoleChangeOrder,
  type ConsoleSpace,
} from '../src/pages/x/apps/change-order/changeOrdersConsoleModel';
import { deriveProgress, hasTakenChange } from '../src/pages/x/apps/change-order/changeOrderState';
import {
  changeOrderOrigins,
  changeOrderOriginsReached,
  promotionSkippedSpaceIds,
} from '../src/pages/x/apps/change-order/changeOrderStages';
import { carryingReleases } from './fixtures/running-release';

const COMPONENT: ComponentRead = { ComponentID: '11111111-1111-1111-1111-111111111111', Slug: 'app' };
const BASE = 'base-1';
const TEST = 'test-1';
const FACTS = 'facts-1';

/** A base stage selecting the ChangeOrder's own Space, then a test stage. */
const WORKFLOW: ChangeWorkflowSpec = {
  Stages: [
    { Name: 'Base', WhereSpace: "Labels.Stage = 'Base'" },
    { Name: 'Test', WhereSpace: "Labels.Stage = 'Test'" },
  ],
};

function row(
  updateType: string,
  fields: Pick<ConsoleChangeOrder, 'resolvedSpaceIds' | 'state' | 'stage' | 'spaceId' | 'originSpaceIds'>,
) {
  const stageSpaces: Record<string, ExtendedSpaceRead[]> = {
    [stageWhereSpace(WORKFLOW.Stages[0])]: [{ Space: { SpaceID: BASE } } as ExtendedSpaceRead],
    [stageWhereSpace(WORKFLOW.Stages[1])]: [{ Space: { SpaceID: TEST } } as ExtendedSpaceRead],
  };
  const spaces: ConsoleSpace[] = [
    {
      spaceId: BASE,
      slug: 'app-base',
      component: COMPONENT,
      labels: { Stage: 'Base' },
      releaseTargetId: `target-${BASE}`,
    },
    {
      spaceId: TEST,
      slug: 'app-test',
      component: COMPONENT,
      labels: { Stage: 'Test' },
      releaseTargetId: `target-${TEST}`,
    },
  ];
  return buildConsoleRow(
    {
      changeOrderId: 'co-1',
      slug: 'release-v1',
      spaceId: BASE,
      spaceSlug: 'app-base',
      updateType,
      releasedSpaceIds: [],
      releases: carryingReleases([]),
      inScopeSpaceIds: [BASE, TEST],
      governing: { state: 'governed', workflow: WORKFLOW, changeWorkflowId: 'wf-1' },
      ...fields,
    },
    spaces,
    stageSpaces,
  );
}

// ── Which UpdateTypes count their Origins as resolved ────────────────

test('only the Link-following upgrade types count their Origins as having the change', () => {
  expect(changeOrderOriginsReached('UpgradeUnit')).toBe(true);
  expect(changeOrderOriginsReached('MergeUnits')).toBe(true);
  // Absent is the server's default, UpgradeUnit.
  expect(changeOrderOriginsReached(undefined)).toBe(true);
  expect(changeOrderOriginsReached(null)).toBe(true);

  expect(changeOrderOriginsReached('TransformPaths')).toBe(false);
  expect(changeOrderOriginsReached('Upsert')).toBe(false);
  expect(changeOrderOriginsReached('Insert')).toBe(false);
  expect(changeOrderOriginsReached('Invoke')).toBe(false);
});

// ── Origins ──────────────────────────────────────────────────────────

const ELSEWHERE = 'elsewhere-1';

test('the Origins are the recorded ones, wherever the ChangeOrder resides', () => {
  expect(changeOrderOrigins({ spaceId: ELSEWHERE, originSpaceIds: [BASE, TEST], updateType: 'MergeUnits' })).toEqual([BASE, TEST]);
  expect(changeOrderOrigins({ spaceId: BASE, originSpaceIds: [FACTS], updateType: 'TransformPaths' })).toEqual([FACTS]);
});

test('a Link-following ChangeOrder read without Origins has the Space it resides in as its Origin', () => {
  expect(changeOrderOrigins({ spaceId: BASE, originSpaceIds: undefined, updateType: 'UpgradeUnit' })).toEqual([BASE]);
  // A fan-out or Invoke ChangeOrder does not fall back: its own Space takes the change like any other.
  expect(changeOrderOrigins({ spaceId: BASE, originSpaceIds: undefined, updateType: 'TransformPaths' })).toEqual([]);
  expect(changeOrderOrigins({ spaceId: BASE, originSpaceIds: undefined, updateType: 'Invoke' })).toEqual([]);
});

test('a promotion passes over the Origins, and only them', () => {
  expect(promotionSkippedSpaceIds({ spaceId: BASE, updateType: 'UpgradeUnit' })).toEqual([BASE]);
  expect(promotionSkippedSpaceIds({ spaceId: BASE, updateType: 'TransformPaths' })).toEqual([]);
  expect(promotionSkippedSpaceIds({ spaceId: ELSEWHERE, originSpaceIds: [BASE], updateType: 'UpgradeUnit' })).toEqual([BASE]);
  expect(promotionSkippedSpaceIds({ spaceId: BASE, originSpaceIds: [FACTS], updateType: 'TransformPaths' })).toEqual([FACTS]);
});

// ── Progress ─────────────────────────────────────────────────────────

const NO_RESTORES = {
  releasedSpaceIds: undefined,
  restoredSpaceIds: undefined,
  releasedRestoredSpaceIds: undefined,
  releases: undefined,
};

test('a fan-out ChangeOrder nothing has been promoted into has progress, and none of it', () => {
  const progress = deriveProgress({
    originSpaceIds: [FACTS],
    originsReached: false,
    state: 'New',
    resolvedSpaceIds: undefined,
    ...NO_RESTORES,
  });
  expect(progress.availability).toBe('available');
  expect(hasTakenChange(progress, BASE)).toBe(false);
});

/*
 * `State` is set in the same pass that derives the progress fields, so its
 * absence is the server not having answered — for these UpdateTypes the one
 * signal left, since an empty resolved list is a real answer.
 */
test('a fan-out ChangeOrder with no State has no progress to show', () => {
  const progress = deriveProgress({
    originSpaceIds: [FACTS],
    originsReached: false,
    state: undefined,
    resolvedSpaceIds: undefined,
    ...NO_RESTORES,
  });
  expect(progress.availability).toBe('unavailable');
});

/*
 * The server records Aborted before deriving anything, so an aborted fan-out
 * ChangeOrder with nothing resolved could be either answer.
 */
test('an aborted fan-out ChangeOrder with nothing resolved does not claim nothing was promoted', () => {
  const progress = deriveProgress({
    originSpaceIds: [FACTS],
    originsReached: false,
    state: 'Aborted',
    resolvedSpaceIds: undefined,
    ...NO_RESTORES,
  });
  expect(progress.availability).toBe('unavailable');
});

test('an UpgradeUnit ChangeOrder still requires its Origins in the answer', () => {
  const progress = deriveProgress({
    originSpaceIds: [BASE],
    originsReached: true,
    state: 'New',
    resolvedSpaceIds: undefined,
    ...NO_RESTORES,
  });
  expect(progress.availability).toBe('unavailable');
});

// ── The ChangeOrder row ──────────────────────────────────────────────────

test('a fresh TransformPaths ChangeOrder is ready to promote into its own Space', () => {
  const fresh = row('TransformPaths', { resolvedSpaceIds: undefined, state: 'New' });
  expect(fresh.progressUnavailable).toBe(false);

  const promotion = promotionFor(fresh);
  expect(promotion?.stageId).toBe('Base');
  expect(promotion?.spaceIds).toEqual([BASE]);
  // The base has a release Target and is written into, so it can be released.
  expect(promotion?.canRelease).toBe(true);

  const base = fresh.stages.find((stage) => stage.stageId === 'Base');
  expect(base?.state.verdict).toBe('waiting');
  expect(base?.state.promotedCount).toBe(0);
});

test('once its own Space has taken the change, the ChangeOrder moves to the next stage', () => {
  const promoted = row('TransformPaths', {
    resolvedSpaceIds: [BASE],
    state: 'InProgress',
    stage: 'Base',
  });
  const base = promoted.stages.find((stage) => stage.stageId === 'Base');
  expect(base?.state.verdict).toBe('promoted');

  const promotion = promotionFor(promoted);
  expect(promotion?.stageId).toBe('Test');
  expect(promotion?.spaceIds).toEqual([TEST]);
});

test('an UpgradeUnit ChangeOrder still passes over its Origin', () => {
  const fresh = row('UpgradeUnit', { resolvedSpaceIds: [BASE], state: 'New' });
  // Its Origin has the change from the start, so the Base stage is done and
  // nothing in it is promoted into.
  const promotion = promotionFor(fresh);
  expect(promotion?.stageId).toBe('Test');
  expect(promotion?.spaceIds).toEqual([TEST]);
});

test('where an UpgradeUnit ChangeOrder resides changes nothing about its row', () => {
  const resolvedSpaceIds = [BASE];
  const here = row('UpgradeUnit', { resolvedSpaceIds, state: 'New', originSpaceIds: [BASE] });
  const elsewhere = row('UpgradeUnit', { resolvedSpaceIds, state: 'New', spaceId: ELSEWHERE, originSpaceIds: [BASE] });
  expect(elsewhere.stages.map((stage) => [stage.stageId, stage.spaceIds, stage.state.verdict])).toEqual(
    here.stages.map((stage) => [stage.stageId, stage.spaceIds, stage.state.verdict]),
  );
  expect(promotionFor(elsewhere)).toEqual(promotionFor(here));
  expect(elsewhere.skippedSpaceIds).toEqual([BASE]);
  expect(elsewhere.appName).toBe('app');
});

// ── The source row ───────────────────────────────────────────────────


/*
 * A fan-out ChangeOrder's change is made in its Origins, the Spaces its Links take from,
 * so those are the source; its own Space is an ordinary target in its stage.
 */
test('a fan-out ChangeOrder’s source row is the Spaces its change was made in', () => {
  const fresh = buildConsoleRow(
    {
      changeOrderId: 'co-1',
      slug: 'release-v1',
      spaceId: BASE,
      updateType: 'TransformPaths',
      originSpaceIds: [FACTS],
      state: 'New',
      inScopeSpaceIds: [BASE, TEST],
      governing: { state: 'governed', workflow: WORKFLOW, changeWorkflowId: 'wf-1' },
    },
    [],
    {
      [stageWhereSpace(WORKFLOW.Stages[0])]: [{ Space: { SpaceID: BASE } } as ExtendedSpaceRead],
      [stageWhereSpace(WORKFLOW.Stages[1])]: [{ Space: { SpaceID: TEST } } as ExtendedSpaceRead],
    },
  );
  const source = fresh.stages.find((stage) => stage.isSource);
  expect(source?.spaceIds).toEqual([FACTS]);
  expect(fresh.stages.find((stage) => stage.stageId === 'Base')?.spaceIds).toEqual([BASE]);
});

test('with no Origins recorded, a fan-out source row holds no Space rather than its own', () => {
  const fresh = row('TransformPaths', { resolvedSpaceIds: undefined, state: 'New' });
  expect(fresh.stages.find((stage) => stage.isSource)?.spaceIds).toEqual([]);
});

test('an UpgradeUnit ChangeOrder’s source row is its Origins', () => {
  const fresh = row('UpgradeUnit', { resolvedSpaceIds: [BASE], state: 'New' });
  expect(fresh.stages.find((stage) => stage.isSource)?.spaceIds).toEqual([BASE]);
  const multi = row('MergeUnits', { resolvedSpaceIds: [BASE, FACTS], state: 'New', spaceId: ELSEWHERE, originSpaceIds: [BASE, FACTS] });
  expect(multi.stages.find((stage) => stage.isSource)?.spaceIds).toEqual([BASE, FACTS]);
});

// ── An Invoke ChangeOrder's source ───────────────────────────────────

/*
 * An Invoke ChangeOrder has made no change anywhere until its Invocation runs in a stage,
 * so its source is the Invocation it runs: there is no Space where the change landed.
 */
test('an Invoke ChangeOrder’s source holds no Space, because the change has landed nowhere yet', () => {
  const fresh = row('Invoke', { resolvedSpaceIds: undefined, state: 'New' });
  const source = fresh.stages.find((stage) => stage.isSource);
  expect(source?.spaceIds).toEqual([]);
});

// ── The Component ────────────────────────────────────────────────────

const OTHER: ComponentRead = { ComponentID: '22222222-2222-2222-2222-222222222222', Slug: 'registry' };

test('the Component is the one the Spaces in scope name, before the Origins’', () => {
  const bySpaceId = new Map<string, ConsoleSpace>([
    [BASE, { spaceId: BASE, slug: 'app-base', component: COMPONENT }],
    [TEST, { spaceId: TEST, slug: 'app-test', component: COMPONENT }],
    [FACTS, { spaceId: FACTS, slug: 'facts', component: OTHER }],
  ]);
  // A fan-out ChangeOrder whose Origin is another Component's facts belongs to what it rolls out.
  expect(
    orderComponent({ spaceId: BASE, originSpaceIds: [FACTS], updateType: 'TransformPaths', inScopeSpaceIds: [BASE, TEST] }, bySpaceId),
  ).toBe(COMPONENT);
  // With a scope that names no Component, the Origins decide.
  expect(
    orderComponent({ spaceId: ELSEWHERE, originSpaceIds: [FACTS], updateType: 'MergeUnits', inScopeSpaceIds: [ELSEWHERE] }, bySpaceId),
  ).toBe(OTHER);
});

test('Spaces in scope that name two Components give no Component, rather than the Origins’', () => {
  const bySpaceId = new Map<string, ConsoleSpace>([
    [BASE, { spaceId: BASE, slug: 'app-base', component: COMPONENT }],
    [TEST, { spaceId: TEST, slug: 'other-test', component: OTHER }],
    [FACTS, { spaceId: FACTS, slug: 'facts', component: OTHER }],
  ]);
  expect(
    orderComponent({ spaceId: BASE, originSpaceIds: [FACTS], updateType: 'UpgradeUnit', inScopeSpaceIds: [BASE, TEST] }, bySpaceId),
  ).toBeUndefined();
});

