// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
/**
 * READING A PROMOTE RESPONSE, WHICH A RESOLVED PROMISE DOES NOT DO FOR YOU.
 *
 * `POST /api/promote` answers 207 Multi-Status when some of what it wrote
 * failed, and 207 is a 2xx: `.unwrap()` resolves on it, the promise looks like
 * a success, and every `Error` field is inside the body. So the difference
 * between "your change shipped" and "half your change shipped" is a walk over
 * that body, and nothing else in the stack will do it.
 *
 * ⚠️ THE DANGEROUS OUTCOME IS NOT FAILURE, IT IS PARTIAL SUCCESS. A promote
 * that wrote two Spaces and failed on a third has moved production. Reporting
 * that as "nothing was changed" is not a worse error message, it is a false
 * statement about production, and it is the one a reader acts on by retrying
 * blind. `summarisePromote` is what tells the two apart, so it is asserted
 * directly.
 *
 * THREE LEVELS CARRY AN ERROR, AND ALL THREE ARE WALKED. The Space, each
 * resource, and each LINK. The link level is the one with no precedent: the
 * client-side promotion never inspected links at all, so a relationship that
 * failed to land was invisible however carefully the resources were checked.
 *
 * ⚠️ AND A SPACE THAT WAS PASSED OVER CARRIES NO ERROR AT ALL. `Skipped` and
 * `Blocked` set a `Reason` and nothing else, so the levels above are not
 * enough: a promotion can report 200, every error field empty, and still have
 * left variants without the change. Those cases are asserted hardest here,
 * because they are the ones where the response looks clean.
 */
import { expect, test } from '@playwright/test';

import type { PromoteResult } from '@confighub/rtk-query';
import {
  promoteAnnouncement,
  promoteGatesHolding,
  promoteAndReleaseResult,
  promoteFailureResult,
  promotePrecheck,
  releaseGatesHolding,
  summarisePromote,
  whereSpaceOf,
} from '../src/pages/x/apps/change-order/useChangeOrderActions';
import { changeOrderCopy } from '../src/pages/x/apps/change-order/changeOrderCopy';

/**
 * The ChangeOrder's own Space.
 *
 * Every promotion skips it — the change was authored there — and it is the one
 * skip that means nothing is wrong. It is recognised by its id rather than by
 * its sentence, so the caller has to say which id it is.
 */
const BASE_SPACE_ID = 'base-1';

/** A Space that took the change cleanly. */
const PROMOTED_DEV: PromoteResult = {
  Spaces: [
    {
      SpaceID: 'dev-1',
      SpaceSlug: 'dev',
      Action: 'Promote',
      Units: [
        { Action: 'Upgrade', Slug: 'app' },
        { Action: 'Clone', Slug: 'worker' },
      ],
      Links: [{ Action: 'Create', Slug: 'app-to-config' }],
    },
  ],
};

test('a clean promote reports no failure and names what it wrote', () => {
  const summary = summarisePromote(PROMOTED_DEV);
  expect(summary.failures).toEqual([]);
  expect(summary.writtenSpaceCount).toBe(1);
  expect(summary.reachedSpaceCount).toBe(1);
});

test('a Space whose only change archives Links counts as written', () => {
  const summary = summarisePromote({
    Spaces: [
      {
        SpaceID: 'dev-1',
        SpaceSlug: 'dev',
        Action: 'Promote',
        Units: [{ Action: 'Unchanged', Slug: 'app' }],
        Links: [{ Action: 'Archive', Slug: 'app-to-config', Reason: 'UpstreamLinkDeleted' }],
      },
    ],
  });
  expect(summary.failures).toEqual([]);
  expect(summary.writtenSpaceCount).toBe(1);
  expect(summary.linkChanges).toEqual({ copied: 0, updated: 0, archived: 1 });
});

test('the Links a promotion copied, updated and archived are counted, and not one that failed, stayed or kept its values', () => {
  const summary = summarisePromote({
    Spaces: [
      {
        SpaceID: 'dev-1',
        SpaceSlug: 'dev',
        Action: 'Promote',
        Links: [
          { Action: 'Archive', Slug: 'app-to-config', Reason: 'UpstreamLinkArchived' },
          { Action: 'Create', Slug: 'app-to-db' },
          { Action: 'Create', Slug: 'app-to-cache' },
          { Action: 'Create', Slug: 'app-to-queue', Error: { Message: 'refused' } },
          { Action: 'Unchanged', Slug: 'app-to-log' },
          { Action: 'Update', Slug: 'app-to-metrics', Paths: ['Labels'] },
          { Action: 'Diverged', Slug: 'app-to-trace', Paths: ['ToUnit'] },
          { Action: 'Blocked', Slug: 'app-to-mail', Error: { Message: 'holds a change the link has not taken' } },
        ],
      },
    ],
  });
  expect(summary.linkChanges).toEqual({ copied: 2, updated: 1, archived: 1 });
});

test('a 207 is told apart from a failure: what landed is named as landed', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        PROMOTED_DEV.Spaces![0],
        {
          SpaceID: 'dev-2',
          SpaceSlug: 'dev-eu',
          Action: 'Promote',
          Units: [
            { Action: 'Upgrade', Slug: 'app' },
            { Action: 'Clone', Slug: 'config', Error: { Message: 'already exists' } },
          ],
        },
      ],
    },
  );

  expect(summary.failures).toHaveLength(1);
  expect(summary.failures[0]).toContain('config');
  expect(summary.failures[0]).toContain('already exists');
  // The half that DID land. Losing this is what turns a partial promote into a
  // report of "nothing was changed".
  expect(summary.writtenSpaceCount).toBe(2);
  // A write that failed IS finished by running it again, so this shape may
  // offer the retry the other one must not.
  expect(summary.outOfScopeSpace).toBe(false);
});

/*
 * THE CASE THAT HAD NO COVERAGE AT ALL BEFORE.
 *
 * The client-side promotion copied links on a best-effort basis and read none
 * of the answers — its own comment conceded that a variant more than one hop
 * down silently arrived without its intra-Space links. A resource that lands
 * without the relationships it has upstream is intact to look at and wrong in
 * what it is connected to, which is the failure mode hardest to see from a
 * screenshot and easiest to ship.
 */
test('a link that failed to land is a failure, not a detail', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        {
          SpaceID: 'prod-1',
          SpaceSlug: 'prod',
          Action: 'Promote',
          Units: [{ Action: 'Upgrade', Slug: 'app' }],
          Links: [
            { Action: 'Create', Slug: 'app-to-config' },
            {
              Action: 'Create',
              Slug: 'app-to-secret',
              Error: { Message: 'the target resource does not exist here' },
            },
          ],
        },
      ],
    },
  );

  expect(summary.failures).toHaveLength(1);
  expect(summary.failures[0]).toContain('app-to-secret');
  expect(summary.failures[0]).toContain('does not exist here');
  // The resources all arrived, so nothing else in the response says anything
  // is wrong. That is exactly why the link level has to be read.
  expect(summary.writtenSpaceCount).toBe(1);
});

test('a link named only by the resource it comes from is still named', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        {
          SpaceSlug: 'prod',
          Action: 'Promote',
          Links: [{ Action: 'Create', FromUnitSlug: 'app', Error: { Message: 'refused' } }],
        },
      ],
    },
  );
  expect(summary.failures[0]).toContain('app');
});

test('a Space that could not be planned at all is a failure, reason and all', () => {
  // `Failed` carries its cause in `Reason`, not in `Error` — a Space that is
  // not a variant of anything never got far enough to produce one. Reading only
  // `Error` would drop the whole Space silently.
  const summary = summarisePromote(
    {
      Spaces: [
        {
          SpaceID: 'orphan-1',
          SpaceSlug: 'orphan',
          Action: 'Failed',
          Reason: 'the Space has no upstream to take from',
        },
      ],
    },
  );

  expect(summary.failures).toHaveLength(1);
  expect(summary.failures[0]).toContain('orphan');
  expect(summary.failures[0]).toContain('no upstream');
  expect(summary.writtenSpaceCount).toBe(0);
});

test('a failed item with no name is still reported rather than dropped', () => {
  const summary = summarisePromote(
    { Spaces: [{ Action: 'Promote', Units: [{ Action: 'Clone', Error: { Message: 'refused' } }] }] },
  );
  expect(summary.failures).toHaveLength(1);
  expect(summary.failures[0]).toContain(changeOrderCopy.unnamedResource);
});

// ── Spaces the promotion passed over ────────────────────────────────────────

/*
 * ⚠️ THE WORST ANSWER THIS FEATURE CAN GIVE, AND IT ARRIVES AS A CLEAN 200.
 *
 * A stage's Spaces come from the ChangeWorkflow's stage selector; the Spaces a
 * ChangeOrder is headed for come from its own `InScopeSpaceIDs`. The two are
 * set in different places and can legitimately diverge — and where they do, the
 * server promotes the Spaces in both and reports the rest as `Skipped`, with a
 * reason and NO error field anywhere in the response.
 *
 * So every error channel is empty, one Space really was promoted, and a reader
 * checking only those is told "Promoted to staging" while two of three variants
 * never got the change. Failing loudly is not the cautious option here, it is
 * the only honest one.
 */
test('variants the change order does not cover are reported, not silently dropped', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        PROMOTED_DEV.Spaces![0],
        {
          SpaceID: 'dev-2',
          SpaceSlug: 'dev-eu',
          Action: 'Skipped',
          Reason:
            "change order 'r-1' is not headed for this space, so there is nothing to promote into it; add the space to its InScopeSpaceIDs first",
        },
        {
          SpaceID: 'dev-3',
          SpaceSlug: 'dev-ap',
          Action: 'Skipped',
          Reason:
            "change order 'r-1' is not headed for this space, so there is nothing to promote into it; add the space to its InScopeSpaceIDs first",
        },
      ],
    },
  );

  expect(summary.failures).toHaveLength(2);
  expect(summary.failures[0]).toContain('dev-eu');
  expect(summary.failures[1]).toContain('dev-ap');
  // The server's own sentence, which names the remedy. Paraphrasing it would
  // leave a reader knowing something is wrong and not what to do about it.
  expect(summary.failures[0]).toContain('add the space to its InScopeSpaceIDs first');
  // One really was written, so this is a PARTIAL promotion — not a failure that
  // changed nothing, and not a success.
  expect(summary.writtenSpaceCount).toBe(1);
  // And nothing here is finished by trying again.
  expect(summary.outOfScopeSpace).toBe(true);
});

/*
 * THE ONE SKIP THAT IS CORRECT, AND IT MUST STAY QUIET. An Origin is skipped
 * because the change comes from it. Reporting it would make every ordinary
 * promotion complain about itself, which is how a warning that matters stops
 * being read.
 */
test('an Origin is skipped without complaint', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        PROMOTED_DEV.Spaces![0],
        {
          SpaceID: BASE_SPACE_ID,
          SpaceSlug: 'base',
          Action: 'Skipped',
          Reason: 'Origin',
          Message: 'a space the change comes from',
        },
      ],
    },
  );

  expect(summary.failures).toEqual([]);
  expect(summary.writtenSpaceCount).toBe(1);
});

test('a skip is quiet only when the server says the change comes from that Space', () => {
  // By the server's Reason, not by which Space it is: the Space a ChangeOrder resides in is
  // promoted like any other unless it is an Origin, and a skip of it then missed the change.
  const summary = summarisePromote({
    Spaces: [
      {
        SpaceID: BASE_SPACE_ID,
        SpaceSlug: 'base',
        Action: 'Skipped',
        Reason: 'NotInScope',
        Message: 'add the space to its InScopeSpaceIDs first',
      },
    ],
  });
  expect(summary.failures).toHaveLength(1);
  expect(summary.outOfScopeSpace).toBe(true);
});

test('a failure recorded before the Origin reason was named is quiet too', () => {
  const summary = summarisePromote({
    Spaces: [{ SpaceID: BASE_SPACE_ID, SpaceSlug: 'base', Action: 'Skipped', Reason: 'ChangeOrderSpace' }],
  });
  expect(summary.failures).toEqual([]);
});

/*
 * ⚠️ THE COUNT THE CONFIRMATION STATES, AND THE CASE IT WAS WRITTEN FOR.
 *
 * A dry run blocks every Space that takes from another Space of the same
 * promotion — the shape of every chained ChangeOrder. Counting those as reached
 * made `previewedCount === targetCount`, so the dialog's coverage sentence
 * stayed silent in exactly the topology it exists to describe, and the
 * confirmation claimed to have previewed variants nothing had looked at.
 */
test('a Space a dry run could not plan was not previewed', () => {
  const summary = summarisePromote(
    {
      DryRun: true,
      Spaces: [
        PROMOTED_DEV.Spaces![0],
        {
          SpaceID: 'staging-1',
          SpaceSlug: 'staging',
          Action: 'Blocked',
          Reason: 'takes from space dev, which this promotion promotes first',
        },
      ],
    },
  );

  // Two Spaces answered for, one previewed. Nothing is wrong — and the
  // confirmation must still not claim it saw both.
  expect(summary.failures).toEqual([]);
  expect(summary.reachedSpaceCount).toBe(1);
});

test('a Space that was skipped still counts as answered for', () => {
  // Skipped is a decided outcome, not an absent one: the server says what
  // happens to it. Only a Space with no plan at all is unpreviewed.
  const summary = summarisePromote(
    {
      DryRun: true,
      Spaces: [
        PROMOTED_DEV.Spaces![0],
        {
          SpaceID: BASE_SPACE_ID,
          SpaceSlug: 'base',
          Action: 'Skipped',
          Reason: 'Origin',
          Message: 'a space the change comes from',
        },
      ],
    },
  );
  expect(summary.reachedSpaceCount).toBe(2);
});

/*
 * ⚠️ "REPORT THIS" AND "RETRYING WILL NOT HELP" ARE DIFFERENT QUESTIONS.
 *
 * A Failed Space and a Space blocked behind one both need reporting — the
 * reader has to know the variant did not get the change. Neither is beyond a
 * retry: a failure is a write that stopped, and a block on an apply is a
 * variant waiting on an upstream that failed THIS run. Fix the cause, run it
 * again, and both proceed.
 *
 * Only a Space the change order is not headed for is immune to a retry, and
 * telling the other two otherwise denies them the remedy that works. One
 * boolean answering both questions is how they came to be conflated.
 */
test('a Space that failed is reported, and is not beyond a retry', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        PROMOTED_DEV.Spaces![0],
        {
          SpaceID: 'dev-2',
          SpaceSlug: 'dev-eu',
          Action: 'Failed',
          Error: { Message: 'merge conflict on app' },
        },
      ],
    },
  );

  expect(summary.failures).toHaveLength(1);
  expect(summary.failures[0]).toContain('merge conflict');
  expect(summary.writtenSpaceCount).toBe(1);
  // Reported, yes. Hopeless, no.
  expect(summary.outOfScopeSpace).toBe(false);
});

test('a Space blocked behind a failed upstream is reported, and is not beyond a retry', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        PROMOTED_DEV.Spaces![0],
        {
          SpaceID: 'staging-1',
          SpaceSlug: 'staging',
          Action: 'Blocked',
          Reason: 'takes from space dev-eu, whose promotion did not complete',
        },
      ],
    },
  );

  expect(summary.failures).toHaveLength(1);
  expect(summary.failures[0]).toContain('did not complete');
  expect(summary.writtenSpaceCount).toBe(1);
  // The ordinary cascade. Fix the upstream, run again, and it proceeds.
  expect(summary.outOfScopeSpace).toBe(false);
});

/*
 * ⚠️ A SPACE'S `Action` IS WHAT WAS PLANNED, NOT WHAT LANDED.
 *
 * The server decides each Space's action before anything runs and fills the
 * per-resource errors into the already-rendered result afterwards. So a Space
 * whose every write failed still reads `Promote` — and counting that as written
 * puts "This Space took the change" in front of somebody whose Space took none
 * of it.
 */
test('a Space whose every write failed did not take the change', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        {
          SpaceID: 'dev-1',
          SpaceSlug: 'dev',
          Action: 'Promote',
          Units: [
            { Action: 'Upgrade', Slug: 'app', Error: { Message: 'merge conflict' } },
            { Action: 'Clone', Slug: 'worker', Error: { Message: 'already exists' } },
          ],
        },
      ],
    },
  );

  expect(summary.failures).toHaveLength(2);
  // Planned, not landed. This is the number that decides which sentence the
  // reader gets, and "nothing was changed" is the true one here.
  expect(summary.writtenSpaceCount).toBe(0);
});

test('one surviving write is enough to have written', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        {
          SpaceID: 'dev-1',
          SpaceSlug: 'dev',
          Action: 'Promote',
          Units: [
            { Action: 'Upgrade', Slug: 'app' },
            { Action: 'Clone', Slug: 'worker', Error: { Message: 'already exists' } },
          ],
        },
      ],
    },
  );
  expect(summary.writtenSpaceCount).toBe(1);
});

test('a Space whose only surviving entries change nothing has not written', () => {
  // `Unchanged` and `Skip` are not writes, so a Space left holding only those
  // took nothing however its action reads.
  const summary = summarisePromote(
    {
      Spaces: [
        {
          SpaceID: 'dev-1',
          SpaceSlug: 'dev',
          Action: 'Promote',
          Units: [
            { Action: 'Unchanged', Slug: 'app', Reason: 'AlreadyTaken' },
            { Action: 'Skip', Slug: 'late', Reason: 'CreatedAfterChangeOrder' },
            { Action: 'Upgrade', Slug: 'worker', Error: { Message: 'merge conflict' } },
          ],
          Links: [{ Action: 'Unchanged', Slug: 'app-to-config' }],
        },
      ],
    },
  );
  expect(summary.writtenSpaceCount).toBe(0);
});

/*
 * ⚠️ A PROMOTE THAT WROTE NOTHING IS NOT A PROMOTION.
 *
 * Every variant already holding the change is a SUCCESS — nothing failed — and
 * it is also a promotion that did not happen. `writtenSpaceCount` is what the
 * hook reads to decide which of those two sentences the reader gets; a
 * summariser that counted reported Spaces instead would call this one promoted.
 */
test('Spaces that were already level are reached but not written', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        {
          SpaceID: 'dev-1',
          SpaceSlug: 'dev',
          Action: 'Unchanged',
          Units: [{ Action: 'Unchanged', Slug: 'app', Reason: 'AlreadyTaken' }],
        },
      ],
    },
  );

  expect(summary.failures).toEqual([]);
  expect(summary.writtenSpaceCount).toBe(0);
  expect(summary.reachedSpaceCount).toBe(1);
});

test('an empty response is nothing reached, not a silent success', () => {
  expect(summarisePromote(undefined).reachedSpaceCount).toBe(0);
  expect(summarisePromote({}).writtenSpaceCount).toBe(0);
});

// ── The refusal, which arrives as a 409 body rather than as a status ────────

/*
 * EVERY GATE, NOT THE FIRST. A stage held by three things is held by three
 * things; naming one sends a reader off to fix a third of the problem. The
 * server evaluates them all for precisely this reason, so dropping the rest on
 * the way to the screen would throw away the thing that was asked for.
 */
test('a refusal names every gate that does not hold', () => {
  const holding = promoteGatesHolding({
    Stages: [
      {
        Name: 'prod',
        PreviousStage: 'staging',
        Gates: [
          { Prerequisite: 'Promoted', SpaceSlug: 'staging-us', Satisfied: true },
          {
            Prerequisite: 'Released',
            SpaceSlug: 'staging-us',
            Satisfied: false,
            Message: "Variant 'staging-us' has taken change order 'r-1' but has not released it",
          },
          {
            Prerequisite: 'Healthy',
            SpaceSlug: 'staging-eu',
            Satisfied: false,
            Message: "Variant 'staging-eu' is not healthy",
          },
        ],
      },
    ],
  });

  expect(holding).not.toBeNull();
  expect(holding).toContain('has not released it');
  expect(holding).toContain('is not healthy');
});

test('gates that all hold are not a refusal', () => {
  expect(
    promoteGatesHolding({
      Stages: [{ Name: 'prod', Gates: [{ Prerequisite: 'Promoted', Satisfied: true }] }],
    }),
  ).toBeNull();
  expect(promoteGatesHolding(undefined)).toBeNull();
  // A first stage has nothing ahead of it and so no gates at all. An empty gate
  // list must read as "nothing holds this", never as "nothing was checked".
  expect(promoteGatesHolding({ Stages: [{ Name: 'dev', Gates: [] }] })).toBeNull();
});

// ── Nothing to do is not the same as done ───────────────────────────────────

const READY = { failedGateCount: 0 };

/*
 * ⚠️ THE WIRING, NOT JUST THE PREDICATE.
 *
 * `promoteHasNothingToDo` was tested on its own while the thing it feeds — the
 * result the promote actually returns — was not, so returning a plain `ok` from
 * the branch it guards changed nothing any test could see. A promote that wrote
 * nothing then announced itself as a completed promotion: the exact sentence
 * `didNothing` exists to prevent.
 */
test('a promote with no Space to act on stops, and says it did nothing', () => {
  const result = promotePrecheck('co-1', 'base-1', [], READY);
  expect(result).not.toBeNull();
  // Succeeded, because nothing failed. Acted, no.
  expect(result?.ok).toBe(true);
  expect(result?.didNothing).toBe(true);
});

/*
 * A held gate and an empty target list both stop the promote and must never be
 * reported the same way: one is a refusal with a reason, the other a success
 * that wrote nothing.
 */
test('a held gate stops the promote as a failure, not as a no-op', () => {
  const result = promotePrecheck('co-1', 'base-1', ['s1'], { failedGateCount: 2 });
  expect(result?.ok).toBe(false);
  expect(result?.didNothing).toBeUndefined();
  expect(result?.message).toBe(changeOrderCopy.promoteHeld.refused);
});

test('a promote that did nothing is never announced as a promotion', () => {
  expect(promoteAnnouncement('prod', { ok: true, message: '', didNothing: true })).toBe(
    changeOrderCopy.nothingToPromote('prod'),
  );
  // And it is NOT the sentence a real promotion gets.
  expect(promoteAnnouncement('prod', { ok: true, message: '', didNothing: true })).not.toBe(
    changeOrderCopy.promotedTo('prod'),
  );
});

/*
 * THE SAME FAILURES, STRUCTURED. A surface that lists failed Spaces and links
 * their Units reads `failuresBySpace`; it must hold exactly what `failures`
 * says, item for item, or the list and the sentence disagree about what broke.
 */
test('failuresBySpace holds one entry per failure, with its Space and Unit', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        PROMOTED_DEV.Spaces![0],
        {
          SpaceID: 'prod-1',
          SpaceSlug: 'prod',
          Action: 'Promote',
          Units: [
            { Action: 'Upgrade', Slug: 'app' },
            { Action: 'Clone', Slug: 'config', Error: { Message: 'already exists' } },
          ],
          Links: [{ Action: 'Create', Slug: 'app-to-secret', FromUnitSlug: 'app', Error: { Message: 'no target' } }],
        },
        { SpaceID: 'prod-2', SpaceSlug: 'prod-eu', Action: 'Failed', Error: { Message: 'merge refused' } },
      ],
    },
  );
  expect(summary.failures).toHaveLength(3);
  expect(summary.failuresBySpace).toEqual([
    { spaceId: 'prod-1', spaceSlug: 'prod', unitSlug: 'config', message: 'already exists' },
    { spaceId: 'prod-1', spaceSlug: 'prod', unitSlug: 'app', linkSlug: 'app-to-secret', message: 'no target' },
    { spaceId: 'prod-2', spaceSlug: 'prod-eu', message: 'merge refused' },
  ]);
});

test('a Space passed over is in failuresBySpace in the server words, and the benign skip is not', () => {
  const summary = summarisePromote(
    {
      Spaces: [
        { SpaceID: BASE_SPACE_ID, SpaceSlug: 'base', Action: 'Skipped', Reason: 'Origin' },
        {
          SpaceID: 'qa-1',
          SpaceSlug: 'qa',
          Action: 'Skipped',
          Reason: 'NotInScope',
          Message: 'add the space to its InScopeSpaceIDs first',
        },
      ],
    },
  );
  expect(summary.failuresBySpace).toEqual([
    { spaceId: 'qa-1', spaceSlug: 'qa', message: 'add the space to its InScopeSpaceIDs first' },
  ]);
});

test('a clean promote has no failuresBySpace', () => {
  expect(summarisePromote(PROMOTED_DEV).failuresBySpace).toEqual([]);
});

/*
 * One selector per set of Spaces, whatever order they arrive in: a plan made
 * by a dry run outside the actions hook is adopted only when its selector is
 * the one the promote sends.
 */
test('whereSpaceOf names the same Spaces the same way in any order', () => {
  expect(whereSpaceOf(['b', 'a', 'c'])).toBe("SpaceID IN ('a', 'b', 'c')");
  expect(whereSpaceOf(['c', 'a', 'b'])).toBe(whereSpaceOf(['a', 'b', 'c']));
});

/*
 * WHETHER A RETRY CAN WORK IS A FIELD, NOT A SENTENCE TO MATCH. A Space outside
 * the change order's scope is passed over by every run, so the result says so
 * in `outOfScope`; a write that failed can be finished by running again, and
 * says nothing of the kind.
 */
test('a passed-over promote is marked outOfScope; a partial one is not', () => {
  const landedDev = PROMOTED_DEV.Spaces![0];
  const passedOver = promoteFailureResult(
    summarisePromote(
      {
        Spaces: [
          landedDev,
          { SpaceID: 'qa-1', SpaceSlug: 'qa', Action: 'Skipped', Reason: 'NotInScope', Message: 'add the space to its InScopeSpaceIDs first' },
        ],
      },
    ),
    2,
  );
  expect(passedOver?.outOfScope).toBe(true);
  expect(passedOver?.message).toBe(
    changeOrderCopy.promotePassedOver(changeOrderCopy.spaceCount(1), 'qa: add the space to its InScopeSpaceIDs first'),
  );

  const partial = promoteFailureResult(
    summarisePromote(
      {
        Spaces: [
          landedDev,
          { SpaceID: 'dev-2', SpaceSlug: 'dev-eu', Action: 'Promote', Units: [{ Action: 'Clone', Slug: 'config', Error: { Message: 'already exists' } }] },
        ],
      },
    ),
    2,
  );
  expect(partial?.ok).toBe(false);
  expect(partial?.outOfScope).toBeUndefined();

  expect(promoteFailureResult(summarisePromote(PROMOTED_DEV), 1)).toBeNull();
});

/*
 * "PROMOTE AND RELEASE" IS TWO RESULTS, AND THE PROMOTE'S MUST SURVIVE THE
 * RELEASE'S. A promote that wrote nothing followed by a release that succeeded
 * is still "nothing to promote": announced from the release's plain success it
 * would read as a completed promotion.
 */
test('promoteAndRelease keeps "did nothing" through a release that succeeded', () => {
  const nothing = { ok: true, message: '', didNothing: true };
  const result = promoteAndReleaseResult(nothing, { ok: true, message: '' });
  expect(result.didNothing).toBe(true);
  expect(result.promoteLeg).toEqual(nothing);
  expect(promoteAnnouncement('dev', result)).toBe(changeOrderCopy.nothingToPromote('dev'));
});

test('promoteAndRelease reports a failed release as failed, even after a promote that did nothing', () => {
  const failedRelease = { ok: false, message: changeOrderCopy.releaseFailed('1 of 2 Spaces'), action: 'release' as const };
  const result = promoteAndReleaseResult({ ok: true, message: '', didNothing: true }, failedRelease);
  expect(result.ok).toBe(false);
  expect(result.didNothing).toBeUndefined();
  expect(result.promoteLeg?.didNothing).toBe(true);
  expect(promoteAnnouncement('dev', result)).toBe(failedRelease.message);
});

test('a promotion that copied, updated or archived Links says so after it says it promoted', () => {
  expect(promoteAnnouncement('prod', { ok: true, message: '', linkChanges: { copied: 0, updated: 0, archived: 2 } })).toBe(
    'Promoted to prod. Archived 2 Links.',
  );
  expect(promoteAnnouncement('prod', { ok: true, message: '', linkChanges: { copied: 1, updated: 0, archived: 1 } })).toBe(
    'Promoted to prod. Copied 1 Link and archived 1 Link.',
  );
  expect(promoteAnnouncement('prod', { ok: true, message: '', linkChanges: { copied: 1, updated: 3, archived: 1 } })).toBe(
    'Promoted to prod. Copied 1 Link, updated 3 Links and archived 1 Link.',
  );
  const released = promoteAndReleaseResult(
    { ok: true, message: '', linkChanges: { copied: 1, updated: 0, archived: 0 } },
    { ok: true, message: '' },
  );
  expect(promoteAnnouncement('prod', released)).toBe('Promoted to prod. Copied 1 Link.');
});

test('promoteAndRelease after a promote that wrote is the release result', () => {
  const result = promoteAndReleaseResult({ ok: true, message: '' }, { ok: true, message: '' });
  expect(result.ok).toBe(true);
  expect(result.didNothing).toBeUndefined();
  expect(promoteAnnouncement('dev', result)).toBe(changeOrderCopy.promotedTo('dev'));
});

test('a promote refused at its gates says so in gatesHolding', () => {
  const result = promotePrecheck('co-1', 'base-1', ['s1'], { failedGateCount: 1 });
  expect(result?.gatesHolding).toBe(changeOrderCopy.promoteHeld.refused);
  expect(promotePrecheck('co-1', 'base-1', [], { failedGateCount: 1 })?.gatesHolding).toBeUndefined();
});

test('a Release refused by a release prerequisite (422 with an unmet Gate) is a hold; other refusals are not (#6154)', () => {
  const held = { status: 422, data: { Message: 'unable to publish', Gates: [{ Prerequisite: 'release-ok', Satisfied: false, Message: 'release-ok needs 1 approval' }] } };
  expect(releaseGatesHolding(held)).toBe('release-ok needs 1 approval');
  // A 422 whose gates all hold is not a prerequisite refusal.
  expect(releaseGatesHolding({ status: 422, data: { Gates: [{ Prerequisite: 'release-ok', Satisfied: true }] } })).toBeNull();
  // A 422 with no Gates, a 500 and a 409 stay failures.
  expect(releaseGatesHolding({ status: 422, data: { message: 'bad request' } })).toBeNull();
  expect(releaseGatesHolding({ status: 500, data: { Gates: [{ Satisfied: false, Message: 'x' }] } })).toBeNull();
  expect(releaseGatesHolding({ status: 409, data: 'conflict' })).toBeNull();
  // An unmet gate with no message is still named as a hold.
  expect(releaseGatesHolding({ status: 422, data: { Gates: [{ Satisfied: false }] } })).toBe(changeOrderCopy.promoteHeld.generic);
});
