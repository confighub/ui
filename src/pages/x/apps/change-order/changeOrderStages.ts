// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * Derives a ChangeOrder's stage sequence from the ChangeWorkflow governing it.
 *
 * ARRAY POSITION IS THE SEQUENCE: the stages are ordered between one another
 * and unordered within one, so there is no cycle or unreachability to detect.
 *
 * A stage that selects no Space in the ChangeOrder's scope is passed over, as the
 * server's promotion passes over it: it holds nothing, and the stage after it is
 * entered from the stage with Spaces before it, or from the Origins. Only a
 * sequence none of whose stages selects a Space reports `stage-selects-nothing`,
 * since then nothing can be promoted.
 */

import type { ChangeWorkflowSpec } from '@confighub/rtk-query';

import type { ExtendedSpaceRead } from '@confighub/rtk-query';
import type { ChangeOrderSequence, ChangeOrderSequenceProblem, ChangeOrderStage } from './changeOrderTypes';

/**
 * Identity of the synthetic row for where the change comes from: the ChangeOrder's Origins.
 *
 * ⚠️ AN IDENTITY, NEVER A TEST. `ChangeWorkflowStageNameRegexp` is
 * `LabelValueRegexp`, whose permissive character class includes `_`, so the
 * server stores a stage genuinely called `__change_order_source__` without
 * complaint. Anything that asks a question by comparing a stage NAME against
 * this constant is a question a user can answer for it by naming a stage —
 * which is how naming one stage `__change_order_source__` once removed every gate
 * from the stage after it. The facts this constant used to stand in for are
 * flags on `ChangeOrderStage` now: `isSource` and `isFirst`.
 *
 * The source row is never itself a promotion target, so it is always
 * rendered as this separate, unnumbered row rather than folded into a real
 * stage.
 */
export const SOURCE_STAGE_ID = '__change_order_source__';

/**
 * Build the ChangeOrder sequence.
 *
 * `sourceSpaceIds` are where the change comes from, the ChangeOrder's Origins
 * (`changeOrderOrigins`), which always get their own synthetic row at the front
 * of the sequence, since a ChangeWorkflow's stages describe promotion targets,
 * not the entry point. An Invoke ChangeOrder has none: its row stands for the
 * Invocation it runs.
 *
 * ⚠️ THE SOURCE ROW IS A SECOND VIEW OF THE ORIGINS, NEVER A CLAIM ON THEM. It
 * is drawn so the reader can see where the change comes from; it does not take
 * an Origin out of the workflow. The server's promotion resolves a stage's
 * selector and filters by scope and nothing else, so a stage whose selector
 * covers an Origin in scope covers it — and that Space is then one of the
 * Variants every entry gate to the next stage quantifies over. Withholding it
 * here made the UI decide different questions from `cub` in both directions at
 * once: a stage selecting only an Origin looked empty, which refused a promotion
 * `cub` performs, and an Origin sharing its stage with a released peer vanished
 * from the gate, which offered a promotion `cub` refuses.
 *
 * `stageSpaces` is each stage's membership as `changeOrderStageMembers` gives
 * it: the stage's selector narrowed to the ChangeOrder's `InScopeSpaceIDs`,
 * the same rule the server applies. Nothing is narrowed again here.
 */
export function buildChangeOrderSequence(
  workflow: ChangeWorkflowSpec,
  stageSpaces: Record<string, ExtendedSpaceRead[]>,
  sourceSpaceIds: readonly string[],
  /** Whether the source is an Invocation run in each stage (`ChangeOrderStage.runsInvocation`). */
  runsInvocation = false,
): ChangeOrderSequence {
  const problems: ChangeOrderSequenceProblem[] = [];
  const realStages: ChangeOrderStage[] = [];

  /*
   * `Stages` is `json:",omitempty"` on the Go model, so the generated TS
   * declaring it required is a promise the wire does not keep. Read defensively
   * here too, at the boundary of an exported function, rather than only where
   * `changeOrderWorkflow` classifies such a copy as unresolved — this one is
   * callable with any spec, and an empty sequence is a far better answer than a
   * render-time throw.
   */
  const stageDefs = workflow.Stages ?? [];
  // The name of the last stage so far that selects a Space: the next stage's predecessor.
  let previousWithSpaces: string | null = null;
  stageDefs.forEach((stageDef, i) => {
    const resolved = stageSpaces[stageDef.Name] ?? [];
    const spaceIds: string[] = [];
    for (const s of resolved) {
      const id = s.Space?.SpaceID;
      if (id === undefined) continue;
      spaceIds.push(id);
    }
    realStages.push({
      id: stageDef.Name,
      previousStageId: previousWithSpaces ?? SOURCE_STAGE_ID,
      spaceIds,
      index: i + 1,
      isSource: false,
      // Whether a stage with Spaces precedes it, read off positions: the one fact
      // about a stage's predecessor that no ChangeWorkflow author can write.
      isFirst: previousWithSpaces === null,
      // Absent is an EMPTY gate list, never an unknown one: a stage that
      // declares no prerequisite is gated on nothing.
      prerequisites: stageDef.Prerequisites ?? [],
    });
    if (spaceIds.length > 0) previousWithSpaces = stageDef.Name;
  });
  if (realStages.length > 0 && realStages.every((stage) => stage.spaceIds.length === 0)) {
    for (const stage of realStages) problems.push({ kind: 'stage-selects-nothing', stageName: stage.id });
  }

  const sourceStage: ChangeOrderStage = {
    id: SOURCE_STAGE_ID,
    previousStageId: null,
    spaceIds: [...sourceSpaceIds],
    index: 0,
    isSource: true,
    isFirst: false,
    prerequisites: [],
    ...(runsInvocation ? { runsInvocation: true } : {}),
  };
  return { stages: [sourceStage, ...realStages], problems };
}

/**
 * The UpdateTypes that carry a change to Units of the Origins into the Spaces in
 * scope over Links of that type, such as the registry-facts Units a
 * TransformPaths image update reads from.
 */
const FAN_OUT_UPDATE_TYPES: ReadonlySet<string> = new Set(['TransformPaths', 'Upsert', 'Insert']);

/** Whether a ChangeOrder of this UpdateType fans a change out over Links (`FAN_OUT_UPDATE_TYPES`). */
export function isFanOutUpdateType(updateType: string | null | undefined): boolean {
  return updateType !== undefined && updateType !== null && FAN_OUT_UPDATE_TYPES.has(updateType);
}

/**
 * Whether a ChangeOrder's Origins count as having taken and released the change
 * without anything having propagated into them — the server's
 * `ChangeOrderOriginsReached`.
 *
 * They do for UpgradeUnit and MergeUnits: the Origins hold the Revisions being
 * promoted, so the server counts them in `ResolvedSpaceIDs`. An Invoke
 * ChangeOrder has no Origins, and nothing has changed anywhere until an
 * invocation runs. A fan-out ChangeOrder's Origins hold the Units its Links
 * read, which it does not count: what it tracks is the Spaces taking the change.
 *
 * An absent UpdateType is the server's default, UpgradeUnit.
 */
export function changeOrderOriginsReached(updateType: string | null | undefined): boolean {
  if (updateType === undefined || updateType === null || updateType === '') return true;
  return updateType !== 'Invoke' && !FAN_OUT_UPDATE_TYPES.has(updateType);
}

/** What `changeOrderOrigins` reads off a ChangeOrder. */
export interface ChangeOrderOriginsInput {
  /** `ChangeOrder.SpaceID`: the Space it resides in. */
  spaceId?: string;
  /** `ChangeOrder.OriginSpaceIDs`, exactly as it arrived. */
  originSpaceIds?: readonly string[];
  updateType?: string | null;
}

/**
 * The ChangeOrder's Origins: the Spaces its change comes from — the server's
 * `ChangeOrderOrigins`. They are `OriginSpaceIDs`, which the server works out
 * at creation from where the change goes, not from where the ChangeOrder
 * resides. A ChangeOrder that follows Links and was read without them has the
 * Space it resides in as its Origin, as every one did before they were
 * recorded. An Invoke ChangeOrder has none.
 */
export function changeOrderOrigins(order: ChangeOrderOriginsInput): string[] {
  const recorded = order.originSpaceIds ?? [];
  if (recorded.length > 0 || order.updateType === 'Invoke' || isFanOutUpdateType(order.updateType)) {
    return [...recorded];
  }
  return order.spaceId === undefined ? [] : [order.spaceId];
}

/**
 * `PromoteSpaceResult.Reason` for a Space the promotion passes over because the change comes
 * from it: one of the ChangeOrder's Origins. The one skip that means nothing is wrong.
 */
export const PROMOTE_REASON_ORIGIN = 'Origin';

/**
 * Whether a promote result passed a Space over because the change comes from it. A failure
 * stored on a ChangeOrder keeps the reason it was recorded with, and those recorded before the
 * reason was named `Origin` say `ChangeOrderSpace`.
 */
export function isOriginSkip(space: { Action?: string; Reason?: string }): boolean {
  return space.Action === 'Skipped' && (space.Reason === PROMOTE_REASON_ORIGIN || space.Reason === 'ChangeOrderSpace');
}

/**
 * The Spaces a promotion of this ChangeOrder passes over: its Origins. The
 * server skips each one (Reason `Origin`), since promoting it would ask a Space
 * to take what it originated.
 */
export function promotionSkippedSpaceIds(order: ChangeOrderOriginsInput): string[] {
  return changeOrderOrigins(order);
}

/**
 * The Spaces of a stage a promotion actually WRITES INTO — its membership minus
 * the Spaces the promotion passes over (`promotionSkippedSpaceIds`).
 *
 * ⚠️ MEMBERSHIP AND THE WRITE SET ARE DIFFERENT QUESTIONS. `buildChangeOrderSequence`
 * does not withhold an Origin from a stage whose selector covers it, because
 * every entry gate to the next stage quantifies over that membership. The
 * server's promotion then skips the Origin: the change comes from there, so
 * promoting it would ask a Space to take what it originated, and releasing it
 * would publish a Release the promotion never asked for.
 *
 * Every other Space in a stage is promoted, including the Space the ChangeOrder
 * resides in when it is not an Origin: the UI names the Spaces it promotes
 * explicitly, so a Space this drops is a Space never sent.
 *
 * The count a confirmation dialog states must come from HERE and not from the
 * stage's membership, or the dialog names a number of variants the promote will
 * not write.
 */
export function promotionTargets(
  spaceIds: readonly string[],
  skippedSpaceIds: readonly string[],
): string[] {
  return spaceIds.filter((spaceId) => !skippedSpaceIds.includes(spaceId));
}

/**
 * Whether the workflow names prerequisites a Release of this stage must meet
 * (`ReleasePrerequisites`). Such a stage is promoted first and released as a
 * separate step, once its release gates hold, so "Promote and release" is not
 * offered there: its release leg would be refused.
 */
export function stageHasReleasePrerequisites(workflow: ChangeWorkflowSpec | undefined, stageId: string): boolean {
  return (workflow?.Stages ?? []).some((stage) => stage.Name === stageId && (stage.ReleasePrerequisites ?? []).length > 0);
}

/** The stages that can actually be promoted into — everything but the source. */
export function promotableStages(sequence: ChangeOrderSequence): ChangeOrderStage[] {
  return sequence.stages.filter((stage) => !stage.isSource);
}

/** The stages that select a Space in scope: the ones a promotion does not pass over. */
export function stagesWithSpaces(sequence: ChangeOrderSequence): ChangeOrderStage[] {
  return promotableStages(sequence).filter((stage) => stage.spaceIds.length > 0);
}

/**
 * The stage ahead of this one, whose Spaces every entry gate is evaluated over:
 * the nearest earlier stage that selects a Space, or the source row when none
 * does. `undefined` for the source row, which has nothing ahead of it.
 *
 * BY POSITION, NOT BY NAME. `stages.find((s) => s.id === stage.previousStageId)`
 * reads the same in the ordinary case and resolves to the wrong row whenever a
 * real stage is called `__change_order_source__`: `find` returns the synthetic source
 * row sitting at position 0, so the gates judge the Origins instead of the
 * stage the change actually has to come through. `index` is the position
 * `buildChangeOrderSequence` assigned, so this cannot be steered by a stage name.
 */
export function previousStageOf(
  sequence: ChangeOrderSequence,
  stage: ChangeOrderStage,
): ChangeOrderStage | undefined {
  if (stage.index === 0) return undefined;
  // A stage that selects no Space is passed over, back to the source row.
  for (let i = stage.index - 1; i > 0; i--) {
    if (sequence.stages[i].spaceIds.length > 0) return sequence.stages[i];
  }
  return sequence.stages[0];
}
