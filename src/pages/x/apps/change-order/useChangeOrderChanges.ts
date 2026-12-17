// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The before/after values for the SELECTED ChangeOrder stage.
 *
 * Fetched for the selected stage only, since both sources are relatively
 * expensive and there is only ever one stage on screen at a time (D2). Keyed by
 * stage id in the return value for continuity with callers that loop over the
 * whole sequence (e.g. the override-callout derivation), but in practice holds
 * at most one entry.
 *
 * TWO SOURCES, chosen PER SPACE by whether that Space has already taken the
 * change — see `takenSpaceIds` below, and U16:
 *
 *  - NOT YET PROMOTED — a dry run of the promotion itself (`POST /promote`
 *    with `DryRun` and `include=ConfigData,Diff,Context`). The server plans and runs the
 *    promotion without persisting it and returns what each Unit would hold, and
 *    what would change in it, so
 *    the "incoming" value is what the Promote button would genuinely write, by
 *    whatever means the ChangeOrder's UpdateType takes — an upgrade, a resolve
 *    over its Links, or an invocation — and not a guess assembled in the
 *    browser. It is FORCED past the stage's gates: a preview of a stage that is
 *    not open yet is still a question worth answering, and a dry run records no
 *    override. Forcing needs Edit on the ChangeOrder, so for a reader without it
 *    the request fails and the stage reads as undetermined.
 *
 *  - ALREADY PROMOTED — the Revisions that carry the ChangeOrder in that
 *    Space. Their `Data` is what was actually written (the "after" side), so
 *    it is a record rather than a re-derivation. The "before" side is NOT
 *    `currentDataByUnitId` — that is the unit's CURRENT, already-promoted
 *    data, which equals the written revision's own data for any unit
 *    nothing has touched since, silently diffing as "no change" instead of
 *    showing the promotion that actually happened. The real "before" is the
 *    revision immediately PRECEDING the one that carries the ChangeOrder,
 *    for the SAME unit (`priorDataByUnitId`) — this works identically for
 *    the source stage too, since its own ChangeSet-closing revision is
 *    found by the exact same `ChangeOrders ? '<id>'` query.
 *
 *    What the promotion changed is the server's diff of the Unit from
 *    `Before:ChangeOrder:<id>` to `ChangeOrder:<id>`: the ChangeOrder's start Tag
 *    goes on a Unit's head before a promotion writes it and its end Tag on what it
 *    writes, so the two bound the change however many Revisions it took.
 *
 * Both read real configuration data. Neither infers what changed from
 * `ResolvedSpaceIDs`, which is a claim about Link pointers and can legitimately
 * disagree with the bytes — see the header of `changeOrderChanges.ts`.
 *
 * PARTITIONED PER SPACE, NOT PER STAGE (U16). An earlier version of this hook
 * scoped BOTH fetches on a single stage-level "is this stage written" flag,
 * inherited from `changeOrderState.ts`'s aggregate stage verdict (`'promoted'`
 * requires EVERY Space of the stage). Promote is two calls (clone, then
 * upgrade), and a mid-sequence failure (predecessor §9.3) can leave a stage
 * with some Spaces written and others not — which the stage-level scoping
 * defeated in a specific way: the written-Revision query was scoped to ALL of
 * the stage's Spaces or NONE of them, so a part-promoted stage never queried
 * Revisions for ANY of its Spaces, including the one that genuinely was
 * written. Every unit in that stage then fell through to the dry-run path and
 * read as not-written — the mirror image of the bug `ChangeOrderChangeGroup.written`
 * was written to prevent (an UN-written unit marked written), landing on
 * WRITTEN units marked un-written instead, because the fix that carries
 * provenance per unit was still fed by a scope decided per stage.
 *
 * The two fetch scopes now partition the stage's Spaces by `takenSpaceIds`
 * directly, so a mixed stage queries both sources at once: written data for
 * the Spaces that have taken the change, a dry run for the ones that have not.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import { useListAllRevisionsQuery, usePromoteMutation, type ConfigDiff } from '@confighub/rtk-query';
import { useRevisionDataMap } from '@/hooks/useUnitData';
import { promotionClearance } from '@/utility/clearance-functions';

import { useGetChangeOrderUnitDiffQuery } from '../../../change-orders/changeOrderImageDiffApi';

import {
  buildChangeOrderChangeGroups,
  changeOrderChangesStatus,
  readPromotionPreview,
  type ChangeOrderChangeSource,
  type ChangeOrderChangesStatus,
  type PromotionLinkChange,
} from './changeOrderChanges';
import type { ChangeOrderChangeGroup, ChangeOrderResourceConflict, ChangeOrderStage } from './changeOrderTypes';

export interface UseChangeOrderChangesArgs {
  changeOrderId: string | undefined;
  stages: ChangeOrderStage[];
  /**
   * The one stage currently in view. Only its data is fetched — there is no
   * accordion anymore (D2, D7c), so fetching for stages nobody can see would be
   * pure waste.
   */
  selectedStageId: string | null;
  /**
   * Space ids that have taken the ChangeOrder — per Space (`ChangeOrderProgress.
   * resolvedSpaceIds`), not per stage. See the file header (U16) for why a
   * stage-level flag is the wrong granularity here specifically.
   */
  takenSpaceIds: ReadonlySet<string>;
  /**
   * Current configuration data per Unit, keyed by unit id — the "before" side. `data` is
   * `undefined` until it is read, and `''` for a Unit that holds none.
   */
  currentDataByUnitId: ReadonlyMap<string, { slug: string; spaceId: string; data?: string }>;
  skip: boolean;
  /**
   * Changes when what the dry run plans has changed without the scope changing: an Invoke
   * ChangeOrder's Invocation edited, its clearance included. A new value plans again.
   */
  refreshKey?: string;
  /**
   * `ChangeOrder.UpdateType`, which decides the clearance the dry run sends
   * (`promotionClearance`), so it plans what a promotion would write.
   */
  updateType?: string;
}

const EMPTY_GROUPS: ReadonlyMap<string, ChangeOrderChangeGroup[]> = new Map();

export interface ChangeOrderChangesResult {
  groups: ReadonlyMap<string, ChangeOrderChangeGroup[]>;
  status: ChangeOrderChangesStatus;
  /**
   * The selected stage's Spaces the dry run did not plan, with why
   * (`StagePromotionPreview.unplannedReasonBySpaceId`). Empty while loading, and
   * for a Space that has taken the change, which is read from what was written.
   */
  unplannedReasonBySpaceId: ReadonlyMap<string, string>;
  /**
   * The Links the selected stage's dry run would copy into or archive in each of its pending
   * Spaces (`PromotionPreview.linkChangesBySpaceId`). Empty while loading, and for a Space that
   * has taken the change: nothing records which Links that promotion copied or archived.
   */
  linkChangesBySpaceId: ReadonlyMap<string, readonly PromotionLinkChange[]>;
}

const EMPTY_REASONS: ReadonlyMap<string, string> = new Map();
const EMPTY_LINK_CHANGES: ReadonlyMap<string, readonly PromotionLinkChange[]> = new Map();

const LOADING_RESULT: ChangeOrderChangesResult = {
  groups: EMPTY_GROUPS,
  status: 'loading',
  unplannedReasonBySpaceId: EMPTY_REASONS,
  linkChangesBySpaceId: EMPTY_LINK_CHANGES,
};

/** The diff of a Unit the promotion leaves as it is. */
const NO_CHANGE: ConfigDiff = { Resources: [] };

/**
 * Recorded on nothing, since a dry run records no override, but the server requires a reason
 * with Force.
 */
const PREVIEW_FORCE_REASON = 'Previewing what the promotion would write';

export function useChangeOrderChanges(args: UseChangeOrderChangesArgs): ReadonlyMap<string, ChangeOrderChangeGroup[]> {
  return useChangeOrderChangesWithStatus(args).groups;
}

/** {@link useChangeOrderChanges}, with whether the groups can be trusted yet. */
export function useChangeOrderChangesWithStatus(args: UseChangeOrderChangesArgs): ChangeOrderChangesResult {
  const { changeOrderId, stages, selectedStageId, takenSpaceIds, currentDataByUnitId, skip, refreshKey, updateType } = args;

  const selectedStage = useMemo(
    () => stages.find((s) => s.id === selectedStageId),
    [stages, selectedStageId],
  );

  const [runPromote] = usePromoteMutation();
  const [dryRunDataByUnitId, setDryRunDataByUnitId] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const [dryRunDiffByUnitId, setDryRunDiffByUnitId] = useState<ReadonlyMap<string, ConfigDiff>>(
    () => new Map(),
  );
  /**
   * Units the dry run ANSWERED FOR and gave no configuration back.
   *
   * ⚠️ NOT THE SAME AS A UNIT THE RESPONSE NEVER MENTIONED, and collapsing the
   * two is what made "we could not tell" render as a confident verdict. A unit
   * absent from the response was never considered; a unit present in it with no
   * `ConfigData` and no `Error` WAS considered and produced no answer. Both used
   * to arrive downstream as an undefined `afterData`, which
   * `buildChangeOrderChangeGroups` reads as "this promotion changes nothing here" —
   * so the second case became an empty field-diff set, and an empty diff set is
   * a signature the variant matrix compares against its peers. A unit nobody
   * could get an answer for was reported as taking a DIFFERENT change from its
   * siblings, which is a claim with nothing behind it, on the screen a person
   * promotes from.
   *
   * Kept per unit because the failure is per unit. `dryRunFailed` is per SCOPE:
   * it can only say the whole request failed, so it can never describe one unit
   * inside a 200.
   */
  const [answeredWithNoDataUnitIds, setAnsweredWithNoDataUnitIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  /**
   * Units the dry run would not write — marked, skipped or left unchanged — whose
   * configuration therefore stays what it is now.
   */
  const [unwrittenUnitIds, setUnwrittenUnitIds] = useState<ReadonlySet<string>>(() => new Set());
  /** Spaces the dry run could not plan, none of whose Units has an answer, with why. */
  const [unplannedSpaceIds, setUnplannedSpaceIds] = useState<ReadonlyMap<string, string>>(() => new Map());
  /** The Links the dry run would copy or archive, per Space it planned. */
  const [dryRunLinkChanges, setDryRunLinkChanges] = useState<ReadonlyMap<string, readonly PromotionLinkChange[]>>(() => new Map());
  /** What the dry run refused, per resource. Empty until a dry run reports one. */
  const [dryRunConflictsByUnitId, setDryRunConflictsByUnitId] = useState<
    ReadonlyMap<string, readonly ChangeOrderResourceConflict[]>
  >(() => new Map());
  /**
   * The outcome of the most recent dry-run attempt for a given scope key —
   * `undefined` (absent) until the first attempt returns at all.
   *
   * Distinct from a plain "settled" boolean (which this replaces): the other
   * half of hard rule 16 is that "this promotion changes nothing here" is a
   * claim that must be EARNED, and a failed attempt earns nothing. `succeeded`
   * lets the assembly step below tell "we checked, and it changes nothing" from
   * "we tried to check and could not" — see the caller-half guard in the
   * assembly `useMemo`, and changeOrderChanges.ts's `determinable` field, which is
   * where this distinction actually lands per unit.
   */
  const [dryRunOutcomeByKey, setDryRunOutcomeByKey] = useState<ReadonlyMap<string, 'succeeded' | 'failed'>>(
    () => new Map(),
  );

  // Space ids of the selected stage that have NOT taken the change yet — the
  // dry-run scope. The source stage has already taken its own change by
  // definition, so it is never part of this scope.
  const pendingSpaceIds = useMemo(() => {
    if (selectedStage === undefined || selectedStage.isSource) return [];
    return selectedStage.spaceIds.filter((id) => !takenSpaceIds.has(id)).sort((a, b) => a.localeCompare(b));
  }, [selectedStage, takenSpaceIds]);

  // Join once so the effect below depends on a primitive rather than a fresh
  // array identity every render.
  const pendingKey = pendingSpaceIds.join(',');

  // Guards against re-issuing the same dry-run when an unrelated render happens.
  const lastDryRunKeyRef = useRef<string>('');

  useEffect(() => {
    if (skip || changeOrderId === undefined || pendingKey === '') return;
    const scopeKey = `${changeOrderId}|${pendingKey}|${refreshKey ?? ''}|${updateType ?? ''}`;
    if (lastDryRunKeyRef.current === scopeKey) return;
    lastDryRunKeyRef.current = scopeKey;
    const markOutcome = (outcome: 'succeeded' | 'failed') =>
      setDryRunOutcomeByKey((prev) => {
        const next = new Map(prev);
        next.set(scopeKey, outcome);
        return next;
      });

    const clearance = promotionClearance(updateType);
    const where = `SpaceID IN (${pendingKey
      .split(',')
      .map((id) => `'${id}'`)
      .join(', ')})`;

    runPromote({
      // Context: the unchanged paths around each change, which the image summary reads.
      include: 'ConfigData,Diff,Context',
      // As the query parameter too, as the Promote dialog's own preview sends it: it is
      // what tells a dry run from a promotion without reading the body.
      dryRun: true,
      promoteRequest: {
        ChangeOrderID: changeOrderId,
        WhereSpace: where,
        DryRun: true,
        Force: true,
        ForceReason: PREVIEW_FORCE_REASON,
        ...(clearance && { Clearance: clearance }),
      },
    })
      .unwrap()
      .then((result) => {
        const preview = readPromotionPreview(result);
        setDryRunDataByUnitId((prev) => new Map([...prev, ...preview.dataByUnitId]));
        setDryRunDiffByUnitId((prev) => new Map([...prev, ...preview.diffByUnitId]));
        /*
         * The refusals arrive on the SAME envelope as the configuration, keyed
         * by the resource they belong to. Attribution needs no name matching:
         * the response says which resource each conflict is for, so nothing here
         * touches the row key. An empty list stays the ordinary case and must
         * render as though this feature were not here.
         */
        setDryRunConflictsByUnitId((prev) => {
          const next = new Map(prev);
          for (const space of result.Spaces ?? []) {
            for (const unit of space.Units ?? []) {
              if (unit.UnitID === undefined) continue;
              const conflicts = preview.conflictsByUnitId.get(unit.UnitID);
              if (conflicts !== undefined) next.set(unit.UnitID, conflicts);
              else next.delete(unit.UnitID);
            }
          }
          return next;
        });
        // The response named these and gave nothing for them. Recording that is
        // the whole point: silently skipping them threw away the one fact that
        // separates "no answer" from "no change".
        setAnsweredWithNoDataUnitIds((prev) => {
          const next = new Set(prev);
          for (const unitId of preview.undeterminedUnitIds) next.add(unitId);
          for (const unitId of [...preview.dataByUnitId.keys(), ...preview.unchangedUnitIds]) next.delete(unitId);
          return next;
        });
        setUnwrittenUnitIds((prev) => {
          const next = new Set(prev);
          for (const unitId of preview.unchangedUnitIds) next.add(unitId);
          for (const unitId of [...preview.dataByUnitId.keys(), ...preview.undeterminedUnitIds]) next.delete(unitId);
          return next;
        });
        setDryRunLinkChanges((prev) => {
          const next = new Map(prev);
          for (const spaceId of pendingKey.split(',')) {
            const links = preview.linkChangesBySpaceId.get(spaceId);
            if (links !== undefined) next.set(spaceId, links);
            else next.delete(spaceId);
          }
          return next;
        });
        setUnplannedSpaceIds((prev) => {
          const next = new Map(prev);
          for (const spaceId of pendingKey.split(',')) {
            const reason = preview.unplannedReasonBySpaceId.get(spaceId);
            if (preview.undeterminedSpaceIds.has(spaceId)) next.set(spaceId, reason ?? 'Failed');
            else next.delete(spaceId);
          }
          return next;
        });
        markOutcome('succeeded');
      })
      .catch(() => {
        /*
         * A failed dry-run leaves the previous values in place rather than
         * blanking the tree. An empty tree would read as "this promotion writes
         * nothing", which is a much more misleading thing to show than slightly
         * stale values -- and the promote itself is guarded independently.
         *
         * Marking the outcome 'failed' (rather than leaving it unset forever)
         * is still necessary: leaving the step on "working it out" forever would
         * be its own false claim. The assembly step below uses the outcome, not
         * just its presence, to tell a real "nothing changed" apart from "we
         * could not check" for any unit that has no prior data to fall back on.
         */
        markOutcome('failed');
      });
  }, [skip, changeOrderId, pendingKey, refreshKey, updateType, runPromote]);

  // ── Written: the Revisions that carry the ChangeOrder, for the Spaces that
  //    have actually taken it (plus the source, which always has) ───────────
  const writtenSpaceIds = useMemo(() => {
    if (selectedStage === undefined) return [];
    if (selectedStage.isSource) return [...selectedStage.spaceIds].sort((a, b) => a.localeCompare(b));
    return selectedStage.spaceIds.filter((id) => takenSpaceIds.has(id)).sort((a, b) => a.localeCompare(b));
  }, [selectedStage, takenSpaceIds]);

  const writtenWhere = useMemo(() => {
    if (changeOrderId === undefined || writtenSpaceIds.length === 0) return undefined;
    const spaces = writtenSpaceIds.map((id) => `'${id}'`).join(', ');
    return `ChangeOrders ? '${changeOrderId}' AND SpaceID IN (${spaces})`;
  }, [changeOrderId, writtenSpaceIds]);

  const { data: carryingRevisions, isLoading: revisionsLoading } = useListAllRevisionsQuery(
    { where: writtenWhere, select: 'RevisionID,UnitID,SpaceID,RevisionNum' },
    { skip: skip || writtenWhere === undefined },
  );
  // Revision configuration is its own API now, not a selectable field — see
  // useUnitData.ts's file header. Fetched for exactly the revisions the list
  // above named, in one request.
  const { dataFor: carryingDataFor, answered: carryingDataAnswered, isFetching: carryingDataFetching } = useRevisionDataMap(
    (carryingRevisions ?? []).map((r) => r.Revision?.RevisionID),
  );

  /**
   * A unit can have MORE THAN ONE revision carrying the same ChangeOrder id —
   * confirmed against real data: a base unit's `change_orders` column gets
   * stamped onto every revision from the ChangeSet's own start through its
   * close, not only the final one. `writtenDataByUnitId`/
   * `writtenRevisionNumByUnitId` must resolve to the LATEST (highest
   * RevisionNum) match per unit — the actual current/head state this
   * promotion left behind — not whichever one happens to come last out of
   * the query, which silently produced the wrong "before" reference (an
   * earlier revision that ALSO already carries the ChangeOrder, so its own
   * predecessor read as no-change).
   */
  const { writtenDataByUnitId, writtenRevisionNumByUnitId } = useMemo(() => {
    const dataIndex = new Map<string, string>();
    const revisionNumIndex = new Map<string, number>();
    for (const revision of carryingRevisions ?? []) {
      const unitId = revision.Unit?.UnitID ?? revision.Revision?.UnitID;
      const revisionId = revision.Revision?.RevisionID;
      const revisionNum = revision.Revision?.RevisionNum;
      if (unitId === undefined || revisionId === undefined || revisionNum === undefined) continue;
      const existingNum = revisionNumIndex.get(unitId);
      if (existingNum !== undefined && existingNum >= revisionNum) continue;
      // A Revision whose data was not read is written all the same, with nothing to say
      // what it holds; one that was read as '' is a Unit this change left empty.
      if (carryingDataAnswered(revisionId)) dataIndex.set(unitId, carryingDataFor(revisionId));
      else dataIndex.delete(unitId);
      revisionNumIndex.set(unitId, revisionNum);
    }
    return { writtenDataByUnitId: dataIndex, writtenRevisionNumByUnitId: revisionNumIndex };
  }, [carryingRevisions, carryingDataFor, carryingDataAnswered]);

  const writtenUnitIds = useMemo(
    () => [...writtenRevisionNumByUnitId.keys()].sort((a, b) => a.localeCompare(b)),
    [writtenRevisionNumByUnitId],
  );
  const { currentData: writtenUnitDiffs, isError: writtenDiffErrored } = useGetChangeOrderUnitDiffQuery(
    { changeOrderId: changeOrderId ?? '', unitIds: writtenUnitIds },
    { skip: skip || changeOrderId === undefined || writtenUnitIds.length === 0 },
  );
  // Waited on through its data, for the reason `priorDataPending` gives below.
  const writtenDiffPending = writtenUnitIds.length > 0 && writtenUnitDiffs === undefined && !writtenDiffErrored;
  /** A Unit whose diff came back with an error has none here, and reads as undetermined. */
  const writtenDiffByUnitId = useMemo(() => {
    const index = new Map<string, ConfigDiff>();
    for (const unitDiff of writtenUnitDiffs ?? []) {
      if (unitDiff.UnitID === undefined || unitDiff.Error !== undefined) continue;
      index.set(unitDiff.UnitID, unitDiff.Diff ?? NO_CHANGE);
    }
    return index;
  }, [writtenUnitDiffs]);

  /**
   * A written unit's "before" is the revision immediately PRECEDING the one
   * that carries the ChangeOrder — for the SAME unit, in the SAME Space —
   * never `currentDataByUnitId`, which is the unit's CURRENT (post-promotion)
   * data and so equals the written revision's own data for any unit nothing
   * has touched since. Diffing current-against-current silently reads as "no
   * change", which is exactly the gap this fixes: "click a promoted node,
   * see what happened" needs the actual pre-promotion value, not a
   * tautology. Works identically for the SOURCE stage too — base's own
   * revision that closes the ChangeSet is found by the SAME `ChangeOrders ?
   * '<id>'` query above (`writtenSpaceIds` already includes it), so its
   * RevisionNum - 1 is the ChangeSet's own start state. No separate
   * Tag-based lookup needed for the source stage.
   *
   * `UnitID IN (...) AND RevisionNum IN (...)` over-fetches on purpose — the
   * two lists aren't paired server-side, so this can return, e.g., unit A's
   * revision at a number that was really meant for unit B. Harmless: the
   * assembly below matches every returned row against its OWN unit's target
   * RevisionNum exactly, so a mismatched cross-unit row is simply never
   * selected. Cheaper than one request per unit, and simpler than exposing a
   * per-unit "latest before X" query.
   */
  const priorWhere = useMemo(() => {
    if (writtenRevisionNumByUnitId.size === 0) return undefined;
    const unitIds = [...writtenRevisionNumByUnitId.keys()].map((id) => `'${id}'`).join(', ');
    const priorNums = [...writtenRevisionNumByUnitId.values()]
      .map((n) => n - 1)
      .filter((n) => n >= 0);
    if (priorNums.length === 0) return undefined;
    return `UnitID IN (${unitIds}) AND RevisionNum IN (${priorNums.join(', ')})`;
  }, [writtenRevisionNumByUnitId]);

  const { data: priorRevisions, isLoading: priorRevisionsLoading, isError: priorRevisionsErrored } = useListAllRevisionsQuery(
    { where: priorWhere, select: 'RevisionID,UnitID,RevisionNum' },
    { skip: skip || priorWhere === undefined },
  );
  // Same reason as carryingDataFor above: Revision configuration is fetched
  // separately from the list now.
  const { dataFor: priorDataFor, answered: priorDataAnswered, isFetching: priorDataFetching } = useRevisionDataMap(
    (priorRevisions ?? []).map((r) => r.Revision?.RevisionID),
  );

  /**
   * `isLoading` alone is not enough here — reproduced live (see the "click a
   * node, sometimes get an unfiltered treeview that clears on the next
   * click" bug report): on the VERY FIRST render where `priorWhere` goes
   * from undefined to a real value (the instant `writtenRevisionNumByUnitId`
   * arrives), this query un-skips for the first time, and `isLoading` can
   * still read `false` for that one render before RTK Query's fetch actually
   * dispatches and flips it — a real, observed one-render gap, not a
   * theoretical one. `writtenPending` gated on `isLoading` alone let
   * `stageSettled` go true for exactly that render, with `priorDataByUnitId`
   * still empty, so the written unit's `beforeData` read as `undefined` and
   * `determinable` false — a settled-looking snapshot that is simply wrong. Anything that acts on
   * it once is not re-run when the real, non-zero counts land a render later.
   * Checking the DATA itself (still undefined until a real response lands)
   * is immune to that gap in a way the loading flag is not.
   */
  const priorDataPending =
    writtenRevisionNumByUnitId.size > 0 &&
    priorWhere !== undefined &&
    (priorRevisions === undefined || priorDataFetching) &&
    !priorRevisionsErrored;

  const priorDataByUnitId = useMemo(() => {
    const index = new Map<string, string>();
    for (const revision of priorRevisions ?? []) {
      const unitId = revision.Unit?.UnitID ?? revision.Revision?.UnitID;
      const revisionNum = revision.Revision?.RevisionNum;
      const revisionId = revision.Revision?.RevisionID;
      if (unitId === undefined || revisionNum === undefined || revisionId === undefined) continue;
      if (writtenRevisionNumByUnitId.get(unitId) !== revisionNum + 1) continue;
      if (priorDataAnswered(revisionId)) index.set(unitId, priorDataFor(revisionId));
    }
    return index;
  }, [priorRevisions, writtenRevisionNumByUnitId, priorDataFor, priorDataAnswered]);

  // ── Assemble the selected stage ─────────────────────────────────────────────
  return useMemo(() => {
    if (skip || changeOrderId === undefined || selectedStage === undefined) return LOADING_RESULT;

    /*
     * Hard rule 16, caller half: do not answer "what does this promotion write"
     * before BOTH sources this stage actually needs have arrived. A stage with
     * any un-taken Space waits on the dry run; a stage with any taken Space (or
     * the source) waits on the Revision query. Either half omitted here renders
     * as "working it out" rather than as a confident nothing — and, per U16,
     * only the half a Space genuinely needs is waited on, so a fully-pending
     * stage never blocks on a Revision query it has no Spaces for, and vice
     * versa.
     */
    const writtenPending =
      writtenSpaceIds.length > 0 &&
      (revisionsLoading || carryingDataFetching || priorRevisionsLoading || priorDataPending || writtenDiffPending);
    const scopeKey = `${changeOrderId}|${pendingKey}|${refreshKey ?? ''}|${updateType ?? ''}`;
    const dryRunOutcome = pendingKey === '' ? undefined : dryRunOutcomeByKey.get(scopeKey);
    const dryRunPending = pendingKey !== '' && dryRunOutcome === undefined;
    if (writtenPending || dryRunPending) return LOADING_RESULT;

    const dryRunFailed = pendingKey !== '' && dryRunOutcome === 'failed';

    /*
     * EVERY Space in the stage, not one representative. A promote writes the
     * same change into each of a stage's Spaces, which is why an earlier
     * version of this assembly showed only the first Space that had values —
     * that was correct for a tree keyed on resource NAME (the old stepper's
     * tree), but the tree this hook now feeds is keyed on real UNIT identity,
     * one mounted section per unit (D2: "the stage owns all its Spaces"). Under
     * a mid-sequence promote failure (§9.3) a stage's Spaces can genuinely
     * differ from each other, and collapsing to one Space would silently drop
     * the others' units rather than show the disagreement.
     */
    const sources: ChangeOrderChangeSource[] = [];
    for (const spaceId of selectedStage.spaceIds) {
      for (const [unitId, unit] of currentDataByUnitId) {
        if (unit.spaceId !== spaceId) continue;
        const written = writtenRevisionNumByUnitId.has(unitId);
        const unwritten = !written && !dryRunDataByUnitId.has(unitId) && unwrittenUnitIds.has(unitId);
        // A Unit the promotion would not write keeps what it holds now.
        const afterData = written
          ? writtenDataByUnitId.get(unitId)
          : (dryRunDataByUnitId.get(unitId) ?? (unwritten ? unit.data : undefined));
        // A written unit's "before" is its own pre-promotion revision (see
        // priorDataByUnitId above), never `unit.data` — that's the CURRENT,
        // already-promoted value, which is what afterData is too for any
        // unit nothing has touched since. Absent when no prior revision
        // could be resolved (e.g. this was the unit's very first revision);
        // `determinable` (changeOrderChanges.ts) already reads a missing
        // beforeData as "cannot show this diff" rather than "no change".
        sources.push({
          unitId,
          slug: unit.slug,
          conflicts: dryRunConflictsByUnitId.get(unitId),
          beforeData: written ? priorDataByUnitId.get(unitId) : unit.data,
          afterData,
          diff: written
            ? writtenDiffByUnitId.get(unitId)
            : (dryRunDiffByUnitId.get(unitId) ?? (unwritten ? NO_CHANGE : undefined)),
          written,
          /*
           * Undeterminable when the request failed outright, OR when this
           * specific unit came back named with no answer. The second is the per-unit
           * case a scope-level flag structurally cannot express. A written Unit is
           * undeterminable when the Revision it was written as could not be read.
           */
          cannotDetermineAfter:
            afterData === undefined
            && (written || dryRunFailed || answeredWithNoDataUnitIds.has(unitId) || unplannedSpaceIds.has(spaceId)),
        });
      }
    }

    const result = new Map<string, ChangeOrderChangeGroup[]>();
    const built = buildChangeOrderChangeGroups(sources);
    result.set(selectedStage.id, built);
    // Only this stage's pending Spaces: an earlier scope's answer about a Space
    // that has since taken the change says nothing about what it holds now.
    const unplannedReasonBySpaceId = new Map<string, string>();
    for (const spaceId of pendingKey === '' ? [] : pendingKey.split(',')) {
      const reason = unplannedSpaceIds.get(spaceId);
      if (reason !== undefined) unplannedReasonBySpaceId.set(spaceId, reason);
    }
    const linkChangesBySpaceId = new Map<string, readonly PromotionLinkChange[]>();
    for (const spaceId of pendingKey === '' ? [] : pendingKey.split(',')) {
      const links = dryRunLinkChanges.get(spaceId);
      if (links !== undefined) linkChangesBySpaceId.set(spaceId, links);
    }
    return {
      groups: result,
      status: changeOrderChangesStatus({ pending: false, dryRunFailed, groups: built }),
      unplannedReasonBySpaceId,
      linkChangesBySpaceId,
    };
  }, [
    skip,
    changeOrderId,
    selectedStage,
    currentDataByUnitId,
    writtenDataByUnitId,
    writtenRevisionNumByUnitId,
    priorDataByUnitId,
    dryRunDataByUnitId,
    dryRunDiffByUnitId,
    writtenDiffByUnitId,
    writtenDiffPending,
    dryRunConflictsByUnitId,
    answeredWithNoDataUnitIds,
    unwrittenUnitIds,
    unplannedSpaceIds,
    dryRunLinkChanges,
    writtenSpaceIds,
    revisionsLoading,
    carryingDataFetching,
    priorRevisionsLoading,
    priorDataPending,
    dryRunOutcomeByKey,
    pendingKey,
    refreshKey,
    updateType,
  ]);
}
