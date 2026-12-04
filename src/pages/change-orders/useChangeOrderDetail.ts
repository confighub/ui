// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * One ChangeOrder, addressed by Space slug and slug (`changeOrderAddress.ts`),
 * reduced to everything the detail screen draws.
 *
 * DERIVES, NEVER FETCHES, THE CHANGEORDER DOMAIN. Stage sequence, gates, per-stage
 * state and progress all come from `x/apps/change-order/`, which is the same logic
 * the per-component view runs. Duplicating any of it here would mean two
 * implementations that can disagree about whether a promotion is allowed.
 *
 * ⚠️ TWO READS ON ENTRY, AND THE SECOND ONE IS THE EXPENSIVE ONE.
 * `/change_order` derives `InScopeSpaceIDs`, `ResolvedSpaceIDs`,
 * `ReleasedSpaceIDs` and `State` per row at read time by walking a Links+Units
 * graph, and the route carries no `limit` or `order_by`, so the read is
 * unbounded. Two rules follow and both are load-bearing:
 *
 *  1. NO `select`. Those four fields are computed rather than stored, so
 *     narrowing strips exactly what this screen is built on — and it saves the
 *     server nothing, because a `select` omitting `EndTagID` makes it issue an
 *     EXTRA full row fetch per ChangeOrder.
 *  2. NO POLLING ON THE LIST. The list read resolves an address to its ids ONCE, on
 *     entry. Anything that needs to stay live must poll the single-order read
 *     instead, which is bounded to one row.
 *
 * ⚠️ THE ADDRESS CANNOT REACH THE SINGLE-ORDER READ DIRECTLY, AND THAT IS WHY THE
 * LIST READ IS HERE AT ALL. `useGetChangeOrderQuery` is
 * `/space/{spaceId}/change_order/{changeOrderId}` — it needs BOTH ids, and a
 * URL of slugs carries neither. So the route cannot open a ChangeOrder without
 * one list read to resolve it. Routing by id instead would remove that read, at
 * the cost of URLs nobody can read or type. The same read resolves a slug-only
 * link made before the Space was part of the address.
 *
 * ⚠️ LIVENESS POLLS THE SINGLE ORDER, NEVER THE LIST, AND THE DIFFERENCE IS NOT
 * STYLISTIC. `useListAllChangeOrdersQuery({})` is keyed on `{}`, which is a
 * SHARED RTK cache entry — the fleet console subscribes to the identical key.
 * RTK polls a cache entry at the minimum interval across all its subscribers,
 * so a `pollingInterval` added to the list read here would silently start
 * polling the org-wide walk for every screen sharing that key, including ones
 * that deliberately do not poll. This file's own "NO POLLING ON THE LIST"
 * heading cannot enforce that from inside the file, so the shape does it
 * instead: the list read below takes NO second argument at all, and the only
 * polled read is the by-id one, which is bounded to a single row.
 *
 * The poll is driven by `usePolling` rather than RTK's own `pollingInterval`
 * because RTK's polls a hidden tab as happily as a visible one, and nobody is
 * reading a backgrounded ChangeOrder.
 */

import { skipToken } from '@reduxjs/toolkit/query';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import { useComponentSlugs } from '@/hooks/useComponentSlugs';
import { usePolling } from '@/hooks/usePolling';
import {
  useGetChangeOrderQuery,
  useListAllChangeOrdersQuery,
  useListSpacesQuery,
  type ChangeOrderPromotion,
  type ChangeOrderPromotionFailure,
  type ChangeOrderPromotionOverride,
  type ChangeOrderRelease,
  type ChangeOrderReviewRequestRead,
  type ChangeWorkflowSpec,
  type ComponentRead,
  type ExtendedSpaceRead,
  type InvocationRead,
} from '@confighub/rtk-query';

import type { RunningRelease } from '../x/apps/liveStatus';
import { resolveChangeOrderAddress, type ChangeOrderAddress, type ChangeOrderRef } from './changeOrderAddress';
import { usePromoteFinalQuery } from './reviews/reviewServerApi';
import { createRowsAskedAt, finalRowsAskedAt, type RowsAskedAt, useSettledStart } from './reviews/rowsAskedAt';
import { useChangeOrderInvocation } from './useChangeOrderInvocation';
import { promoteFinalOf, type PromoteFinalAnswer } from './reviews/stageReviewInputs';
import {
  applyPromotionRecord,
  applyServerGates,
  buildGatesForStage,
  onlyTheServerEvaluates,
} from '../x/apps/change-order/changeOrderGates';
import {
  SERVER_GATES_POLL_INTERVAL_MS,
  useServerStageGateReads,
  type ServerGateRefusals,
  type ServerGatesByStage,
} from '../x/apps/change-order/useServerStageGates';
import {
  buildConsoleRow,
  consoleSpaceLoaded,
  orderComponent,
} from '../x/apps/change-order/changeOrdersConsoleModel';
import type { ConsoleRow, ConsoleSpace } from '../x/apps/change-order/changeOrdersConsoleModel';
import type { ChangeOrderGateSpaceInput } from '../x/apps/change-order/changeOrderGates';
import {
  buildChangeOrderSequence,
  changeOrderOrigins,
  changeOrderOriginsReached,
  isFanOutUpdateType,
  previousStageOf,
  promotionSkippedSpaceIds,
} from '../x/apps/change-order/changeOrderStages';
import { changeOrderWorkflow, stageWhereSpace } from '../x/apps/change-order/changeOrderWorkflow';
import { CHANGE_ORDER_POLL_INTERVAL_MS } from '../x/apps/change-order/useChangeOrderData';
import { useFanOutSource, type FanOutSource } from '../x/apps/change-order/useFanOutSource';
import { useInvocationSource, type InvocationSource } from '../x/apps/change-order/useInvocationSource';
import { useWorkflowStageSpaces } from '../x/apps/change-order/useWorkflowStageSpaces';
import { useRunningReleases } from '../x/apps/useRunningReleases';
import {
  deriveProgress,
  deriveStageState,
  finalStageGates,
} from '../x/apps/change-order/changeOrderState';
import type {
  ChangeOrderGate,
  ChangeOrderProgress,
  ChangeOrderSequence,
  ChangeOrderStageState,
} from '../x/apps/change-order/changeOrderTypes';

/**
 * `Stage=None` is a real value some external process writes on Spaces that sit
 * outside any ChangeOrder sequence, rather than leaving the label unset. It names
 * the ABSENCE of a stage, so a Space carrying it is dropped rather than being
 * given a lane of its own — a lane headed `None` asserts a step in the
 * promotion sequence that the workflow never declared.
 */
const STAGE_NONE = 'None';

export interface ChangeOrderSpace {
  spaceId: string;
  slug: string;
  displayName?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  releaseTargetId?: string;
  /**
   * The Release the Space is running, with its live status: `null` when it
   * runs none, `undefined` while its Releases have not been read.
   */
  release?: RunningRelease | null;
  /** The Component the Space's ComponentID names. */
  component?: ComponentRead;
}

export interface ChangeOrderDetail {
  /**
   * What the route's segments name (`resolveChangeOrderAddress`): `undefined`
   * while the list read that resolves them is outstanding.
   */
  address?: ChangeOrderAddress;
  /** False while loading, and when the address names no single ChangeOrder. */
  found: boolean;
  slug: string;
  changeOrderId?: string;
  displayName?: string;
  /** `ChangeOrder.SpaceID`: the Space it resides in, which is part of its address and nothing more. */
  spaceId?: string;
  /** `ChangeOrder.SpaceSlug`: the Space it resides in, by name. */
  spaceSlug?: string;
  /**
   * The ChangeOrder's Origins (`changeOrderOrigins`): the Spaces its change comes from.
   * Empty for an Invoke ChangeOrder, which has none.
   */
  originSpaceIds: string[];
  /** The Origins with their names, by name; `slug` is absent while the Spaces are read. */
  originSpaces: { spaceId: string; slug?: string }[];
  /** The Spaces a promotion of this ChangeOrder passes over: its Origins — see `promotionSkippedSpaceIds`. */
  skippedSpaceIds: string[];
  /** `ChangeOrder.UpdateType`: how the change reaches each Space. */
  updateType?: string;
  /** `ChangeOrder.Description`, as its author wrote it. */
  description?: string;
  /** `ChangeOrder.InScopeSpaceIDs`, exactly as it arrived. */
  inScopeSpaceIds?: string[];
  /**
   * The Units of a fan-out ChangeOrder's Origins that its Links read (`useFanOutSource`).
   * Absent for every other type.
   */
  fanOutSource?: FanOutSource;
  /** What an Invoke ChangeOrder runs (`useInvocationSource`). Absent for every other type. */
  invocationSource?: InvocationSource;
  /**
   * The Invocation an Invoke ChangeOrder runs, as stored: its Clearance and Guards, and the
   * Version an update sends. Absent for every other type, and until it is read.
   */
  invocation?: InvocationRead;
  createdAt?: string;
  /** `ChangeOrder.UserID`: who created the ChangeOrder. Absent for ChangeOrders created before it was recorded. */
  creatorUserId?: string;
  abortedReason: string;
  /**
   * The row this ChangeOrder shows on the console — the SAME derivation, so the
   * detail head and the console row cannot disagree about one ChangeOrder.
   *
   * The row reads the server's `State` and `Stage` for the two things they
   * are authoritative on: whether the ChangeOrder is finished (`Stage` Completed,
   * or `State` Released / RestoreReleased) and whether it is waiting on a
   * Release (`State` Resolved). Everything else on the row is derived.
   */
  consoleRow?: ConsoleRow;
  /** The server's own field, shown as itself and never as the headline verdict. */
  serverState?: string;
  componentName?: string;
  startTagId?: string;
  endTagId?: string;
  /** `ChangeOrder.ReleaseTagID`: the Tag a Release of the change is published at. */
  releaseTagId?: string;
  /**
   * `ChangeOrder.AdoptedEndTagID`: the Tag whose marks the end boundary was taken from, when it
   * was created with one -- a ChangeSet's end Tag, or one cut by hand.
   */
  adoptedEndTagId?: string;
  /** `ChangeOrder.Stage`, verbatim (`Completed` once Final holds). */
  orderStage?: string;
  /** The Origins count as having the change from the start (`changeOrderOriginsReached`). */
  originsReached: boolean;
  /**
   * The workflow is complete: `ChangeOrder.Stage` is `Completed`, or the server refuses a
   * promote dry run because every last-stage Space satisfies Final (it can say so first).
   */
  workflowCompleted: boolean;
  /**
   * The promote dry run with no TargetStage, once the last stage is reached: `open` with
   * the Final rows (#5788), `notOpen`, `completed`, `noPermission` or `error`.
   */
  finalAnswer?: PromoteFinalAnswer;
  /** `ChangeOrder.ReviewRequests`, as read. */
  reviewRequests: ChangeOrderReviewRequestRead[];
  /** `ChangeOrder.Version`, sent with a ReviewRequests PATCH. */
  version?: number;
  /**
   * Units the ChangeOrder passed over, keyed by unit id, with the reason.
   *
   * A skip is NOT an error and must never be worded as one: a ChangeOrder over
   * one changed Unit skips every other Unit in its Space, which is the ordinary
   * case rather than the exception.
   */
  skippedUnits: Record<string, string>;

  /** The ChangeOrder's own records of who promoted, forced and failed, for the History card. */
  promotions: ChangeOrderPromotion[];
  promotionOverrides: ChangeOrderPromotionOverride[];
  promotionFailures: ChangeOrderPromotionFailure[];
  /** `ChangeOrder.Releases`: one Release for each Space that carries the change. No publisher or time. */
  changeOrderReleases: ChangeOrderRelease[];

  sequence: ChangeOrderSequence;
  progress: ChangeOrderProgress;
  stageStates: ChangeOrderStageState[];
  gatesByStageId: Record<string, ChangeOrderGate[]>;
  /**
   * The ChangeWorkflow's `Final.Prerequisites`, evaluated over the LAST stage's
   * own Spaces — the completion checklist the Complete step draws.
   *
   * ⚠️ A DIFFERENT QUESTION FROM ANY ENTRY IN `gatesByStageId`. Those are entry
   * gates, each evaluated over the stage BEFORE it, and they answer "may the
   * change move on". This answers "has the whole ChangeOrder landed", and the last
   * stage is its own subject. Read from the shared `finalStageGates`, the same
   * evaluation the console row reads its last stage's health from. The
   * completion verdict beside it is `ChangeOrder.Stage`, which the server
   * records.
   *
   * NEVER EMPTY BECAUSE `Final` IS. `buildGatesForStage` always injects the
   * mandatory landed check, so a workflow declaring no final prerequisites
   * still produces a list — and the ChangeOrder reads unverified rather than
   * silently finished. Empty here means only that nothing governs this ChangeOrder,
   * or that the workflow declares no last stage.
   */
  finalGates: ChangeOrderGate[];
  /**
   * The Spaces in this ChangeOrder's scope and its Origins, or `null` when scope cannot be
   * known. The Origins are kept so their names, labels and Releases can be looked up here.
   */
  scopedSpaces: ChangeOrderSpace[] | null;
  /**
   * A Space's release Target, from every listed Space: the same answer the rail's
   * `ConsoleStage.hasReleaseTargets` is built from, so the card's Release and the
   * rail agree, also for a Space the scoped list leaves out (`Stage=None`).
   */
  releaseTargetOf: (spaceId: string) => string | undefined;
  /** A Space's labels, from the Space list this hook already reads. A list of Spaces groups by them. */
  spaceLabelsOf: (spaceId: string) => Readonly<Record<string, string>> | undefined;
  /** `ConsoleRow.stagesDone`: the steps of the promotion path the ChangeOrder has passed. */
  stagesDone: number;
  /** `ConsoleRow.stagesTotal`: every step of the promotion path, as the rail draws it. */
  stagesTotal: number;
  nextStageId: string | null;

  /** The governing workflow (the ChangeOrder's frozen copy), or undefined when none governs. */
  workflow?: ChangeWorkflowSpec;
  /** The promote dry run's gate results, keyed by stage name. The authority on server-only gates. */
  serverGatesByStage: ServerGatesByStage;
  /** Stages the dry run was refused for, by status (403: no permission to promote). */
  serverGateRefusals: ServerGateRefusals;
  /**
   * When a stage's gates were last checked, as epoch ms: when the page last had
   * the server's answer for the stage (`serverGatesByStage` /
   * `serverGateRefusals`), else when the ChangeOrder was last read, which is
   * when every gate the page evaluates itself was last derived. The time the
   * page asked, not a time the server evaluated at: the server reports none.
   * Undefined before either.
   *
   * A stable function, read when the caller renders, rather than two values in
   * this object: both times move on every poll, and as fields they would give
   * the whole detail a new identity, and re-derive everything built on it,
   * when nothing else changed.
   */
  gateCheckedAt: (stageName: string) => number | undefined;
  /**
   * When the server's gate rows (the stage dry runs and the Final probe) were last asked for, so
   * the reviews can tell a record the rows have not seen yet from one they do not list. A stable
   * object a reader subscribes to, so polls keep `detail`'s identity.
   */
  rowsAskedAt?: RowsAskedAt;
  /** When the ChangeOrder was last read (epoch ms), or undefined before any read; a stable getter, so polls keep `detail`'s identity. */
  readAt: () => number | undefined;
  /**
   * Asks the server for fresh gate verdicts now, for example after an Attestation is
   * recorded, and resolves once they have arrived.
   */
  refreshServerGates: () => Promise<void>;

  isLoading: boolean;
  error: unknown;
  refetch: () => void;
}

const EMPTY_SEQUENCE: ChangeOrderSequence = { stages: [], problems: [] };
const EMPTY_PROMOTIONS: ChangeOrderPromotion[] = [];
const EMPTY_OVERRIDES: ChangeOrderPromotionOverride[] = [];
const EMPTY_FAILURES: ChangeOrderPromotionFailure[] = [];
const EMPTY_RELEASES: ChangeOrderRelease[] = [];
const EMPTY_REVIEW_REQUESTS: ChangeOrderReviewRequestRead[] = [];

/**
 * Which Spaces count for this ChangeOrder, or `null` when that cannot be known.
 *
 * `InScopeSpaceIDs` is trusted ONLY when it arrives as a genuinely non-empty
 * array. Go's `omitempty` makes "the server predates this field", "the
 * derivation failed" and "the filter matched nothing" serialise identically, so
 * an absent field cannot be read as an empty scope.
 *
 * ⚠️ AND WHEN IT IS ABSENT THIS RETURNS `null` RATHER THAN EVERY SPACE. The
 * Space list this hook reads is org-wide, so the unfiltered set is the whole
 * organisation rather than one component's Spaces — falling back to it pulls every
 * Space labelled `Stage=base` anywhere in the org into this ChangeOrder's base
 * stage, so unrelated ChangeOrders gate against each other. Saying "scope unknown"
 * is the honest answer; inventing a cross-contaminated sequence is not.
 *
 * The Origins are always kept when scope IS known: a ChangeOrder's scope need not
 * name them, and the source row and the diff tree read them from here.
 */
function scopedSpacesFor(
  originSpaceIds: readonly string[],
  inScopeSpaceIds: string[] | undefined,
  spaces: ChangeOrderSpace[],
): ChangeOrderSpace[] | null {
  if (!Array.isArray(inScopeSpaceIds) || inScopeSpaceIds.length === 0) return null;
  const inScope = new Set(inScopeSpaceIds);

  return spaces.filter((space) => {
    // An Origin is kept whatever its labels: the source row and the diff tree read it here.
    if (originSpaceIds.includes(space.spaceId)) return true;
    if (space.labels?.Stage === STAGE_NONE) return false;
    return inScope.has(space.spaceId);
  });
}

/**
 * What the gates need to know about one Space of the previous stage.
 *
 * Takes the Space ID and, separately, whatever the display index holds for it —
 * which may be nothing. Stage membership comes from the workflow's own
 * server-side `WhereSpace` query, so it can name a Space this page's list does
 * not cover. Dropping such a Space would shrink the previous stage and let the
 * gates report green over a smaller stage than the workflow declares.
 * `loaded: false` is the state `changeOrderGates.ts` provides for exactly this:
 * judged as unread, not as absent.
 *
 * The same shape `changeOrdersConsoleModel.ts` uses, deliberately: one answer to
 * one question, so the two surfaces cannot come to judge a partially-read
 * stage differently.
 */
/**
 * The gate inputs for one previous stage — ONE ENTRY PER SPACE THE STAGE NAMES.
 *
 * Never fewer. Stage membership comes from the workflow's own server-side
 * `WhereSpace` query, so it can name a Space this page's index does not hold;
 * skipping those shrinks the previous stage, and the gates then report a
 * verdict over a smaller stage than the workflow declares while saying nothing
 * about the difference. An id the index cannot answer for is carried as unread
 * instead, which `changeOrderGates.ts` already refuses to treat as a pass.
 *
 * A function rather than a `map` at the call site so the rule is the tested
 * thing, not a line inside a `useMemo` nothing can reach.
 */
export function previousStageGateSpaces(
  spaceIds: readonly string[] | undefined,
  allSpaceById: ReadonlyMap<string, ChangeOrderSpace>,
): ChangeOrderGateSpaceInput[] {
  return (spaceIds ?? []).map((spaceId) => gateSpaceInput(spaceId, allSpaceById.get(spaceId)));
}

export function gateSpaceInput(
  spaceId: string,
  space: ChangeOrderSpace | undefined,
): ChangeOrderGateSpaceInput {
  return {
    spaceId,
    loaded: consoleSpaceLoaded(space),
    variantName: space?.displayName ?? space?.slug ?? spaceId,
    release: space?.release ?? null,
    releaseTargetId: space?.releaseTargetId,
  };
}

/** The route's segments, named for the full address; `changeOrderAddress.ts` reads the older forms. */
export interface ChangeOrderRouteSegments {
  space?: string;
  slug?: string;
  stage?: string;
}

export function useChangeOrderDetail(segments: ChangeOrderRouteSegments): ChangeOrderDetail {
  // No second argument, deliberately — see the header. One shot, on entry.
  const orders = useListAllChangeOrdersQuery({});
  const spaces = useListSpacesQuery({});

  const { space: spaceSegment, slug: slugSegment, stage: stageSegment } = segments;
  const address = useMemo<ChangeOrderAddress | undefined>(() => {
    if (spaceSegment === undefined || spaceSegment === '') return { kind: 'none' };
    if (orders.data === undefined) return undefined;
    const refs: ChangeOrderRef[] = orders.data.flatMap((candidate) => {
      const order = candidate.ChangeOrder;
      const spaceSlug = order?.SpaceSlug ?? candidate.Space?.Slug;
      if (order?.SpaceID === undefined || order.ChangeOrderID === undefined || spaceSlug === undefined) return [];
      return [{ spaceId: order.SpaceID, spaceSlug, changeOrderId: order.ChangeOrderID, slug: order.Slug }];
    });
    return resolveChangeOrderAddress({ space: spaceSegment, slug: slugSegment, stage: stageSegment }, refs);
  }, [orders.data, spaceSegment, slugSegment, stageSegment]);

  const listEntry = useMemo(() => {
    if (address?.kind !== 'found') return undefined;
    const { changeOrderId } = address.order;
    return (orders.data ?? []).find((candidate) => candidate.ChangeOrder?.ChangeOrderID === changeOrderId);
  }, [orders.data, address]);

  const identity = useMemo(() => {
    const spaceId = listEntry?.ChangeOrder?.SpaceID;
    const changeOrderId = listEntry?.ChangeOrder?.ChangeOrderID;
    return spaceId !== undefined && changeOrderId !== undefined
      ? { spaceId, changeOrderId }
      : undefined;
  }, [listEntry]);

  /*
   * The bounded read: one ChangeOrder, by id. This is what stays live.
   *
   * No `pollingInterval` here either — `usePolling` below drives the refetch so
   * a backgrounded tab stops paying for a propagation-graph walk nobody is
   * looking at.
   */
  const one = useGetChangeOrderQuery(identity ?? { spaceId: '', changeOrderId: '' }, {
    skip: identity === undefined,
  });

  const refetchOne = useCallback(() => {
    if (identity === undefined) return;
    void one.refetch();
  }, [identity, one]);

  usePolling(refetchOne, CHANGE_ORDER_POLL_INTERVAL_MS);

  const { componentById } = useComponentSlugs();
  const listedSpaces: ChangeOrderSpace[] = useMemo(
    () =>
      (spaces.data ?? []).flatMap((entry) => {
        const space = entry.Space;
        if (space?.SpaceID === undefined || space.Slug === undefined) return [];
        return [
          {
            spaceId: space.SpaceID,
            slug: space.Slug,
            displayName: space.DisplayName,
            labels: space.Labels,
            annotations: space.Annotations,
            releaseTargetId: space.ReleaseTargetID,
            component: space.ComponentID ? componentById.get(space.ComponentID) : undefined,
          },
        ];
      }),
    [spaces.data, componentById],
  );
  const listedSpaceById = useMemo(
    () => new Map(listedSpaces.map((space) => [space.spaceId, space])),
    [listedSpaces],
  );

  /*
   * Prefer the polled single-order read once it lands, and fall back to the
   * list entry until it does — so the screen renders immediately on entry
   * rather than waiting a second round-trip, and then stays live off the
   * bounded read rather than the org-wide one.
   *
   * `currentData`, not `data`: `data` keeps the last ChangeOrder read while
   * another is fetched, which would show one ChangeOrder under another's address
   * when a reader moves between two that share a slug.
   */
  const entry = one.currentData ?? listEntry;
  const order = entry?.ChangeOrder;
  const spaceId = order?.SpaceID;

  // Where the change comes from: the Origins, whose Units hold it -- for a fan-out ChangeOrder,
  // the Units its Links read -- or, for an Invoke ChangeOrder, the Invocation it runs, since it
  // has made no change anywhere yet.
  const originSpaceIds = useMemo(
    () => changeOrderOrigins({ spaceId, originSpaceIds: order?.OriginSpaceIDs, updateType: order?.UpdateType }),
    [spaceId, order?.OriginSpaceIDs, order?.UpdateType],
  );
  const originsReached = changeOrderOriginsReached(order?.UpdateType);
  const invokes = order?.UpdateType === 'Invoke';
  const fansOut = order !== undefined && isFanOutUpdateType(order.UpdateType);
  const fanOutSource = useFanOutSource({
    startTagId: order?.StartTagID,
    endTagId: order?.EndTagID,
    originSpaceIds,
    inScopeSpaceIds: order?.InScopeSpaceIDs,
    updateType: order?.UpdateType,
    skip: !fansOut,
  });
  const invocationSource = useInvocationSource({
    invocationId: order?.InvocationID,
    parameters: order?.Parameters,
    whereUnit: order?.WhereUnit,
    unitFilterId: order?.UnitFilterID,
    skip: !invokes,
  });
  const invocation = useChangeOrderInvocation(order?.InvocationID, !invokes);

  // The component this ChangeOrder is named by — the same `orderComponent` the fleet
  // console uses. Display only: stage membership is the stage's selector and the
  // ChangeOrder's scope.
  const component = useMemo(
    () =>
      orderComponent(
        { spaceId, originSpaceIds, updateType: order?.UpdateType, inScopeSpaceIds: order?.InScopeSpaceIDs },
        listedSpaceById as ReadonlyMap<string, ConsoleSpace>,
      ),
    [spaceId, originSpaceIds, order?.UpdateType, order?.InScopeSpaceIDs, listedSpaceById],
  );
  const componentName = component?.Slug;

  /**
   * The governing ChangeWorkflow, read off the ChangeOrder's own frozen copy —
   * the same `changeOrderWorkflow` read the console makes, so a reader moving
   * between the list and this page can never be told two different things about
   * which stages govern one ChangeOrder. The copy arrives with the order, so
   * only the stage selectors are still resolved from the server.
   */
  const governing = useMemo(() => changeOrderWorkflow(order), [order]);
  const workflow = governing.state === 'governed' ? governing.workflow : undefined;
  const inScopeSpaceIds = order?.InScopeSpaceIDs;
  const { stageSpaces, isLoading: stageSpacesLoading } = useWorkflowStageSpaces(workflow?.Stages, inScopeSpaceIds);

  // Re-keyed from stage NAME (what `buildChangeOrderSequence` wants) to the clause
  // (what `buildConsoleRow` wants) — done here instead of a second fetch, since
  // this hook already resolved every stage's Spaces above. They are already
  // narrowed to `InScopeSpaceIDs`, which `buildConsoleRow` narrows to again
  // without changing them.
  const stageSpacesByClause: Record<string, ExtendedSpaceRead[]> = useMemo(() => {
    if (workflow === undefined) return {};
    const byClause: Record<string, ExtendedSpaceRead[]> = {};
    for (const stage of workflow.Stages ?? []) {
      byClause[stageWhereSpace(stage)] = stageSpaces[stage.Name] ?? [];
    }
    return byClause;
  }, [workflow, stageSpaces]);

  // The Release each staged Space is running, for its live status, which the
  // Healthy gate reads. Polled with the ChangeOrder, since a deploying tool
  // reports onto the Release on its own schedule.
  const stagedSpaces = useMemo(() => {
    const staged = new Map<string, ChangeOrderSpace>();
    for (const members of Object.values(stageSpaces)) {
      for (const member of members) {
        const space = member.Space?.SpaceID ? listedSpaceById.get(member.Space.SpaceID) : undefined;
        if (space) staged.set(space.spaceId, space);
      }
    }
    return [...staged.values()];
  }, [stageSpaces, listedSpaceById]);
  const releases = useRunningReleases(stagedSpaces, { pollIntervalMs: CHANGE_ORDER_POLL_INTERVAL_MS });

  const allSpaces: ChangeOrderSpace[] = useMemo(() => {
    if (!releases.loaded) return listedSpaces;
    return listedSpaces.map((space) =>
      space.releaseTargetId === undefined
        ? space
        : { ...space, release: releases.bySpaceId.get(space.spaceId) ?? null },
    );
  }, [listedSpaces, releases.loaded, releases.bySpaceId]);
  const allSpaceById = useMemo(
    () => new Map(allSpaces.map((space) => [space.spaceId, space])),
    [allSpaces],
  );
  const releaseTargetOf = useCallback((spaceId: string) => allSpaceById.get(spaceId)?.releaseTargetId, [allSpaceById]);
  const spaceLabelsOf = useCallback((spaceId: string) => allSpaceById.get(spaceId)?.labels, [allSpaceById]);

  const isLoading = orders.isLoading || spaces.isLoading || stageSpacesLoading;
  const error = orders.error ?? spaces.error ?? one.error ?? releases.error;

  const refetchReleases = releases.refetch;
  // The refetch functions, not the result objects: those change on every fetch, and this
  // callback is part of `detail`, whose identity must not.
  const { refetch: refetchOrders } = orders;
  const { refetch: refetchSpaces } = spaces;
  const { refetch: refetchOrder } = one;
  const refetch = useCallback(() => {
    void refetchOrders();
    void refetchSpaces();
    if (identity !== undefined) void refetchOrder();
    refetchReleases();
  }, [refetchOrders, refetchSpaces, refetchOrder, identity, refetchReleases]);

  /*
   * The stages whose gates include one only the server evaluates, and that it
   * will plan a promotion into: not the first, which has no gates, and not one
   * that selects no Space, which it passes over. A
   * completed ChangeOrder is refused outright, so nothing is asked.
   */

  /*
   * Whether the workflow is complete. `ChangeOrder.Stage` says `Completed` only when
   * the server advances it, which can lag: the promote dry run refuses a complete
   * ChangeOrder (400, `refuseCompletedWorkflow`, internal/views/promote_gates.go:381)
   * while the Stage still names the last stage. So that refusal is asked for, once the
   * last stage has been promoted into and until the Stage says it.
   */
  // The last stage that selects a Space: one after it is passed over, as the server's `lastStage` does.
  const lastStage = [...(workflow?.Stages ?? [])].reverse().find((stage) => (stageSpaces[stage.Name]?.length ?? 0) > 0);
  const resolvedIds = order?.ResolvedSpaceIDs;
  const lastStageReached =
    lastStage !== undefined &&
    (stageSpaces[lastStage.Name] ?? []).some((member) => !!member.Space?.SpaceID && (resolvedIds ?? []).includes(member.Space.SpaceID));
  const probeCompletion =
    order?.ChangeOrderID !== undefined && workflow !== undefined && order.Stage !== 'Completed' && lastStageReached;
  // The same dry run with no TargetStage answers `Complete` with the Final rows (#5788) once
  // every stage has the change, and the completed refusal once Final holds.
  const finalProbe = usePromoteFinalQuery(
    probeCompletion && order?.ChangeOrderID !== undefined
      ? { changeOrderId: order.ChangeOrderID, refreshKey: JSON.stringify([order.UpdatedAt]) }
      : skipToken,
  );
  const finalAnswer = useMemo(
    () => (probeCompletion && finalProbe.data !== undefined ? promoteFinalOf(finalProbe.data) : undefined),
    [probeCompletion, finalProbe.data],
  );
  const refetchFinal = finalProbe.refetch;
  const pollFinal = useCallback(() => {
    if (probeCompletion && finalAnswer?.kind !== 'completed' && !finalProbe.isUninitialized) void refetchFinal();
  }, [probeCompletion, finalAnswer?.kind, finalProbe.isUninitialized, refetchFinal]);
  usePolling(pollFinal, SERVER_GATES_POLL_INTERVAL_MS);
  const workflowCompleted = order?.Stage === 'Completed' || finalAnswer?.kind === 'completed';

  const serverGateStageNames = useMemo(() => {
    // A completed workflow is refused outright (400), so nothing is asked.
    if (workflow === undefined || workflowCompleted) return [];
    // The first stage too, when the Origins hold the change: the server evaluates its
    // prerequisites over them (`evaluateStageGates`).
    return (workflow.Stages ?? []).filter((_, index) => index > 0 || originsReached)
      .filter(
        (stage) =>
          (stageSpaces[stage.Name]?.length ?? 0) > 0 &&
          (stage.Prerequisites ?? []).some((name) =>
            onlyTheServerEvaluates(name, workflow.CustomPrerequisites, workflow.AttestationPrerequisites),
          ),
      )
      .map((stage) => stage.Name);
  }, [workflow, stageSpaces, workflowCompleted, originsReached]);
  const rowsAskedAt = useMemo(createRowsAskedAt, []);
  const finalAskedAt = useSettledStart(finalProbe);
  useEffect(() => {
    rowsAskedAt.set('final', finalRowsAskedAt(probeCompletion, finalAnswer?.kind === 'completed', finalAskedAt));
  }, [rowsAskedAt, probeCompletion, finalAnswer?.kind, finalAskedAt]);
  const serverGateReads = useServerStageGateReads({
    askedAt: rowsAskedAt,
    changeOrderId: order?.ChangeOrderID,
    stageNames: serverGateStageNames,
    refreshKey: JSON.stringify([
      order?.UpdatedAt,
      order?.ResolvedSpaceIDs,
      order?.ReleasedSpaceIDs,
      order?.Stage,
    ]),
  });
  const serverGates = serverGateReads.byStage;
  const serverGateRefusals = serverGateReads.refusedByStage;
  const serverGatesAnsweredAt = serverGateReads.answeredAt;
  // The polled single read once it has landed; until then the list read the page started from.
  const readAtRef = useRef<number | undefined>(undefined);
  readAtRef.current = one.currentData !== undefined ? one.fulfilledTimeStamp : orders.fulfilledTimeStamp;
  const readAt = useCallback(() => readAtRef.current, []);
  const gateCheckedAt = useCallback(
    (stageName: string) => serverGatesAnsweredAt(stageName) ?? readAtRef.current,
    [serverGatesAnsweredAt],
  );
  const refreshStageGates = serverGateReads.refresh;
  const finalProbeStarted = !finalProbe.isUninitialized;
  const refreshServerGates = useCallback(async () => {
    await Promise.all([refreshStageGates(), probeCompletion && finalProbeStarted ? refetchFinal() : undefined]);
  }, [refreshStageGates, probeCompletion, finalProbeStarted, refetchFinal]);
  const reviewRequests = order?.ReviewRequests ?? EMPTY_REVIEW_REQUESTS;

  return useMemo<ChangeOrderDetail>(() => {
    if (order?.ChangeOrderID === undefined) {
      return {
        address,
        found: false,
        slug: '',
        originSpaceIds: [],
        originSpaces: [],
        skippedSpaceIds: [],
        originsReached,
        workflowCompleted,
        reviewRequests,
        abortedReason: '',
        skippedUnits: {},
        promotions: EMPTY_PROMOTIONS,
        promotionOverrides: EMPTY_OVERRIDES,
        promotionFailures: EMPTY_FAILURES,
        changeOrderReleases: EMPTY_RELEASES,
        sequence: EMPTY_SEQUENCE,
        progress: deriveProgress({
          originSpaceIds: [],
          originsReached: true,
          state: undefined,
          resolvedSpaceIds: undefined,
          releasedSpaceIds: undefined,
          restoredSpaceIds: undefined,
          releasedRestoredSpaceIds: undefined,
          releases: undefined,
        }),
        stageStates: [],
        gatesByStageId: {},
        finalGates: [],
        scopedSpaces: null,
        releaseTargetOf,
        spaceLabelsOf,
        stagesDone: 0,
        stagesTotal: 0,
        nextStageId: null,
        workflow: undefined,
        serverGatesByStage: serverGates,
        serverGateRefusals,
        gateCheckedAt,
        readAt,
        refreshServerGates,
        isLoading,
        error,
        refetch,
      };
    }

    const scopedSpaces = scopedSpacesFor(originSpaceIds, order.InScopeSpaceIDs, allSpaces);

    const progress = deriveProgress({
      originSpaceIds,
      originsReached,
      state: order.State,
      resolvedSpaceIds: order.ResolvedSpaceIDs,
      releasedSpaceIds: order.ReleasedSpaceIDs,
      restoredSpaceIds: order.RestoredSpaceIDs,
      releasedRestoredSpaceIds: order.ReleasedRestoredSpaceIDs,
      // Derived only for a read of the whole row; both reads here are.
      releases: order.Releases,
    });

    // Stage membership comes from the governing ChangeWorkflow's own
    // `whereSpace` resolution, not from `scopedSpaces` — that narrowing exists
    // for the diff tree (`useChangeOrderConsoleChanges.ts`) and the "N Spaces" caption
    // below, which are about DISPLAY scope, not about which Spaces a stage
    // selects.
    const sequence =
      workflow === undefined ? EMPTY_SEQUENCE : buildChangeOrderSequence(workflow, stageSpaces, originSpaceIds, invokes);

    const promotionRecord = { promotions: order.Promotions, overrides: order.PromotionOverrides };
    const gatesByStageId: Record<string, ChangeOrderGate[]> = {};
    for (const stage of sequence.stages) {
      const previousStage = previousStageOf(sequence, stage);
      const previousStageSpaces = previousStageGateSpaces(previousStage?.spaceIds, allSpaceById);
      const checkedGates = applyServerGates(
        buildGatesForStage({
          stage,
          previousStageSpaces,
          progress,
          componentName: componentName ?? '',
          changeOrderSlug: order.Slug ?? '',
          customPrerequisites: workflow?.CustomPrerequisites,
          attestationPrerequisites: workflow?.AttestationPrerequisites,
          originsReached,
        }),
        serverGates[stage.id],
        stage,
      );
      gatesByStageId[stage.id] = applyPromotionRecord(checkedGates, stage, promotionRecord);
    }

    const stageStates = sequence.stages.map((stage) =>
      deriveStageState({
        stage,
        gates: gatesByStageId[stage.id] ?? [],
        progress,
        // Promotion-in-flight is CLIENT-LOCAL optimistic state owned by
        // `useChangeOrderActions` — it exists only between this browser's click and
        // its response, and nothing server-side reports it. Empty here because
        // this hook issues no promotes; the acting component supplies its own.
        inFlightSpaceIds: new Set<string>(),
      }),
    );

    const consoleRow = buildConsoleRow(
      {
        changeOrderId: order.ChangeOrderID,
        slug: order.Slug,
        displayName: order.DisplayName,
        spaceId,
        spaceSlug: order.SpaceSlug ?? entry?.Space?.Slug,
        createdAt: order.CreatedAt,
        resolvedSpaceIds: order.ResolvedSpaceIDs,
        releasedSpaceIds: order.ReleasedSpaceIDs,
        restoredSpaceIds: order.RestoredSpaceIDs,
        releasedRestoredSpaceIds: order.ReleasedRestoredSpaceIDs,
        releases: order.Releases,
        updateType: order.UpdateType,
        originSpaceIds: order.OriginSpaceIDs,
        inScopeSpaceIds: order.InScopeSpaceIDs,
        annotations: order.Annotations,
        governing,
        abortedReason: order.AbortedReason,
        stage: order.Stage,
        state: order.State,
        restoreTagId: order.RestoreTagID,
        promotions: order.Promotions,
        promotionOverrides: order.PromotionOverrides,
      },
      allSpaces,
      stageSpacesByClause,
      serverGates,
    );
    // The console row's own answer, so the list and this page name the same
    // next stage for one ChangeOrder.
    const nextStageId = consoleRow.nextStageId;

    /*
     * The same gate machinery, the same inputs, one hop further on. `null` is
     * `finalStageGates`' own answer for "the workflow declares no last stage",
     * which is not a failing checklist and must not be drawn as one — it
     * collapses to no list at all, exactly as an ungoverned ChangeOrder does.
     */
    const finalGates =
      workflow === undefined
        ? []
        : (finalStageGates({
            workflow,
            sequence,
            progress,
            gateSpaceInput: (spaceId) => gateSpaceInput(spaceId, allSpaceById.get(spaceId)),
            componentName: componentName ?? '',
            changeOrderSlug: order.Slug ?? '',
          }) ?? []);

    return {
      address,
      found: true,
      slug: order.Slug,
      changeOrderId: order.ChangeOrderID,
      displayName: order.DisplayName,
      spaceId,
      spaceSlug: order.SpaceSlug ?? entry?.Space?.Slug,
      originSpaceIds,
      originSpaces: originSpaceIds
        .map((id) => ({ spaceId: id, slug: allSpaceById.get(id)?.slug }))
        .sort((a, b) => (a.slug ?? '').localeCompare(b.slug ?? '')),
      skippedSpaceIds: promotionSkippedSpaceIds({ spaceId, originSpaceIds: order.OriginSpaceIDs, updateType: order.UpdateType }),
      updateType: order.UpdateType ?? undefined,
      description: order.Description,
      inScopeSpaceIds: order.InScopeSpaceIDs,
      fanOutSource: fansOut ? fanOutSource : undefined,
      invocationSource,
      invocation,
      createdAt: order.CreatedAt,
      creatorUserId: order.UserID,
      abortedReason: order.AbortedReason ?? '',
      // Carried, not re-guessed. The console has always fetched `State` and
      // thrown it away, substituting a derived label for an authoritative field
      // already in memory.
      serverState: order.State,
      consoleRow,
      componentName,
      startTagId: order.StartTagID,
      endTagId: order.EndTagID,
      releaseTagId: order.ReleaseTagID,
      adoptedEndTagId: order.AdoptedEndTagID,
      orderStage: order.Stage,
      originsReached,
      workflowCompleted,
      finalAnswer,
      reviewRequests,
      version: order.Version,
      skippedUnits: order.SkippedUnits ?? {},
      promotions: order.Promotions ?? EMPTY_PROMOTIONS,
      promotionOverrides: order.PromotionOverrides ?? EMPTY_OVERRIDES,
      promotionFailures: order.PromotionFailures ?? EMPTY_FAILURES,
      changeOrderReleases: order.Releases ?? EMPTY_RELEASES,
      sequence,
      progress,
      stageStates,
      gatesByStageId,
      finalGates,
      scopedSpaces,
      releaseTargetOf,
      spaceLabelsOf,
      // The console row's counts, so the list and this page agree.
      stagesDone: consoleRow.stagesDone,
      stagesTotal: consoleRow.stagesTotal,
      nextStageId,
      workflow,
      serverGatesByStage: serverGates,
      serverGateRefusals,
      gateCheckedAt,
      rowsAskedAt,
      readAt,
      refreshServerGates,
      isLoading,
      error,
      refetch,
    };
    /*
     * Keyed on DATA, not on the RTK result objects. Depending on the whole
     * result re-runs this reduction on every fetch-state transition — including
     * the ones that change nothing — which churns the identity of everything
     * downstream and defeats the memo chain the diff tree depends on. For the
     * same reason nothing that moves on every poll is in here: not whether a
     * read is in flight, and not when one last landed (`gateCheckedAt` reads
     * that when asked).
     */
  }, [
    order,
    entry,
    spaceId,
    originSpaceIds,
    originsReached,
    workflowCompleted,
    finalAnswer,
    reviewRequests,
    serverGateRefusals,
    gateCheckedAt,
    rowsAskedAt,
    readAt,
    invokes,
    fansOut,
    fanOutSource,
    invocationSource,
    invocation,
    componentName,
    governing,
    workflow,
    stageSpaces,
    stageSpacesByClause,
    allSpaces,
    allSpaceById,
    releaseTargetOf,
    spaceLabelsOf,
    serverGates,
    refreshServerGates,
    address,
    isLoading,
    error,
    refetch,
  ]);
}
