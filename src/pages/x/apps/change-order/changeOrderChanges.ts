// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * What a promotion carries, per resource, for the step's treeview.
 *
 * VALUES, NOT COUNTS. This reads the actual configuration data on both sides
 * and diffs it. It deliberately does NOT infer "what changed" from the
 * ChangeOrder's `ResolvedSpaceIDs`, because those two can legitimately
 * disagree: resolution means a Space's Links have merged at or past the end
 * Tag, which is a statement about pointers, not about the bytes. A Space can
 * therefore count as resolved while its data still shows the old values.
 *
 * That is not hypothetical. Every fault found while building the test fixture
 * returned 200 OK with entirely plausible counts, and only reading the
 * configuration data revealed that nothing had moved. So the rule here is: if
 * the counts and the values disagree, show the values, because the values are
 * what the user actually gets.
 *
 * The diffing itself is the server's (`ConfigDiff`): it diffs each document of a
 * Unit on its own and matches array elements by merge key. Flattening a Unit's
 * documents into one map instead compares a path two documents share in the last
 * of them only, which hides a change to any of the others, and matching arrays by
 * index reports every element after an insertion as changed.
 *
 * RULE 11 BINDS THIS FILE. The other ten bind the row key and the outcome
 * filter; all eleven are listed in `changeOrderMatrix.ts`'s header.
 *
 * 11. ABSENT IS NOT EMPTY. `undefined` is a configuration nobody has read, and
 *     nothing is claimed from it. `''` is one that was read and holds nothing: a
 *     Unit emptied to remove its resources, or one not filled yet. Taking the
 *     second for the first reports a Space as unreadable for as long as it holds
 *     one empty Unit; taking the first for the second claims a comparison nobody
 *     made. `useUnitData`'s `dataFor` accessors answer `''` for both, so a caller
 *     asks `answered` before it passes their value here. What a change removes is
 *     the server's diff to say, never an absence of data.
 */

import type { ConfigDiff, MutationConflict, PathChange, PromoteLinkResult, PromoteResult, ResourceInfo } from '@confighub/rtk-query';

import { PLACEHOLDER_RESOURCE_TYPE, segmentLabel } from '../../../../components/config-diff/configDiffTree';
import { parseUnitDataStructured, resourceIdentitiesOf } from '../configParser';
import { groupFieldEntriesByDocument, VALUE_PLACEHOLDER } from '../diffTree';
import type { ChangeOrderChangeGroup, ChangeOrderResourceConflict } from './changeOrderTypes';
import { conflictGuards, guardText } from '../../../../utility/clearance-functions';
import { isKeptOnMergeConflict } from '../../../../utility/override-guard';

/** One resource's before/after, however the caller obtained them. */
export interface ChangeOrderChangeSource {
  unitId: string;
  /** Unit slug — used as the resource name. Never rendered as "unit". */
  slug: string;
  /**
   * Configuration data BEFORE the promotion (or before the change): `undefined` when it
   * has not been read, `''` when the Unit holds none.
   */
  beforeData: string | undefined;
  /** Configuration data AFTER it, in the same terms. */
  afterData: string | undefined;
  /**
   * What changes from BEFORE to AFTER, as the server computed it: the promote dry
   * run's `Diff`, or the diff of the Revisions a promotion wrote. Empty for a Unit
   * the promotion leaves as it is. `undefined` when it could not be had, which
   * makes the change undeterminable wherever there is AFTER data to diff.
   */
  diff: ConfigDiff | undefined;
  /** True when `afterData` came from a written Revision rather than a dry run. */
  written: boolean;
  /**
   * True when the caller could not establish `afterData` at all this round — the
   * dry run's first attempt failed before any data ever landed for this unit.
   * Distinct from `afterData` simply being `undefined` because a successful dry
   * run found nothing to change here.
   */
  cannotDetermineAfter: boolean;
  /**
   * What the dry run refused to do to this resource, already in UI shape.
   *
   * Absent is the ordinary case. A resource with no changed paths is normally
   * one the change does not touch; this is the exception, and it cannot be
   * inferred from the diffs because a refusal and an untouched resource both
   * produce none.
   */
  conflicts?: readonly ChangeOrderResourceConflict[];
}

/**
 * Reasons that report the change LANDING, not being refused.
 *
 * `ExclusiveCleared` says the patch applied and the variant lost an exclusive
 * value; `DeleteShadowed` says the delete applied and shadowed a target
 * mutation. Both describe a consequence of success. Reading either as "blocked"
 * would tell a reader the promote did not do something it did.
 */
const APPLIED_CONFLICT_REASONS: ReadonlySet<string> = new Set(['ExclusiveCleared', 'DeleteShadowed']);

/**
 * Does this reason mean the promotion was stopped?
 *
 * UNRECOGNISED REASONS BLOCK. The API types `Reason` as a plain string, so this
 * list is a snapshot of what was known when it was written and cannot be
 * exhaustive. Defaulting an unknown reason to "not blocking" would delete it
 * from the screen; defaulting it to blocking says "something stopped this" and
 * shows the reason verbatim, which is true even when we cannot interpret it.
 */
export function conflictBlocks(reason: string | undefined): boolean {
  return reason === undefined || !APPLIED_CONFLICT_REASONS.has(reason);
}

/** A mutation value as the server writes it, a YAML document, without its final newline. */
function scalarText(value: string | undefined): string | undefined {
  return value === undefined ? undefined : value.replace(/\n+$/, '');
}

/** One of the server's merge conflicts, in the shape the stage tree reads. */
export function resourceConflictOf(conflict: MutationConflict): ChangeOrderResourceConflict {
  const withheldBy = conflictGuards(conflict);
  const guards = withheldBy.map(guardText);
  return {
    reason: conflict.Reason ?? '',
    resourceName: conflict.Resource?.ResourceName,
    ...(conflict.Resource?.ResourceType ? { resourceType: conflict.Resource.ResourceType } : {}),
    ...(conflict.Resource?.ResourceNameWithoutScope ? { resourceNameWithoutScope: conflict.Resource.ResourceNameWithoutScope } : {}),
    path: conflict.Path,
    details: conflict.Details,
    targetValue: scalarText(conflict.Target?.Value),
    sourceValue: scalarText(conflict.Source?.Value),
    targetKept: isKeptOnMergeConflict(conflict),
    ...(guards.length > 0 ? { guards } : {}),
    blocks: conflictBlocks(conflict.Reason),
  };
}

/**
 * A Link a promotion would copy into a Space, update there with its upstream Link's changes, or
 * archive there, or a copy there that differs from its upstream Link and keeps its values.
 */
export interface PromotionLinkChange {
  /** The Link's slug: the copy's for an update or an archive, the upstream Link's for a copy. */
  slug: string;
  action: 'Create' | 'Update' | 'Diverged' | 'Archive';
  /**
   * The server's reason code: `UpstreamLinkArchived` or `UpstreamLinkDeleted` for an archive,
   * `SlugTaken` for a copy that can't have its upstream Link's slug.
   */
  reason?: string;
  /** Why, in the server's words: for an archive, that the Link it was copied from is archived or deleted. */
  message?: string;
  /** For an update, the fields it changes; for a copy that differs, the fields it keeps. */
  paths?: string[];
  /** For an update, the fields its kept-on-merge paths hold against the upstream Link's change. */
  withheld?: string[];
}

/** What a promote dry run says it would do to each Unit, in the shape the stage tree reads. */
export interface PromotionPreview {
  /** The configuration each Unit the promotion writes would hold. */
  dataByUnitId: Map<string, string>;
  /** What the promotion would change in each Unit in `dataByUnitId`. */
  diffByUnitId: Map<string, ConfigDiff>;
  /** What the promotion would withhold from each Unit, where it would withhold anything. */
  conflictsByUnitId: Map<string, ChangeOrderResourceConflict[]>;
  /** Units the promotion would not write: their configuration stays as it is. */
  unchangedUnitIds: Set<string>;
  /**
   * Units the dry run answered for without saying what they would hold: an error, or a
   * write that came back with no configuration.
   */
  undeterminedUnitIds: Set<string>;
  /**
   * Spaces the dry run did not plan — Blocked, because they take from another Space of the
   * same promotion, or Failed — so none of their Units has an answer.
   */
  undeterminedSpaceIds: Set<string>;
}

/** {@link PromotionPreview}, with why each Space the dry run did not plan went unplanned. */
export interface StagePromotionPreview extends PromotionPreview {
  /**
   * Every Space in `undeterminedSpaceIds`, with the server's `Reason` code
   * (`UpstreamPromotedFirst`, `UpstreamFailed`, …) or, when it gave none, its
   * `Action` (`Failed`, `Blocked`).
   *
   * THE CAUSE DECIDES WHETHER THE READER IS WARNED. A dry run blocks every
   * Space that takes from another Space of the same promotion, because it
   * cannot plan against a state that does not exist yet: that is the shape of
   * every chained ChangeOrder, and saying "we could not tell what changes" there
   * would fire on the commonest promotion there is. A Space that failed to plan
   * is a different answer, and only the cause tells the two apart.
   */
  unplannedReasonBySpaceId: Map<string, string>;
  /**
   * The Links the promotion would copy or archive, per Space, in the server's order. A Space
   * with none has no entry. Copies and archives change the Space as its Units' writes do.
   */
  linkChangesBySpaceId: Map<string, PromotionLinkChange[]>;
}

/**
 * The actions that write nothing to a Unit's configuration. A Mark only moves the
 * ChangeOrder's Tags onto a Unit that already holds the change.
 */
const NON_WRITING_UNIT_ACTIONS: ReadonlySet<string> = new Set(['Mark', 'Unchanged', 'Skip']);

/** The Space actions under which the dry run planned each of the Space's Units. */
const PLANNED_SPACE_ACTIONS: ReadonlySet<string> = new Set(['Promote', 'Unchanged', 'Skipped']);

/**
 * Read a `POST /promote` dry run made with `include=ConfigData,Diff` into what each Unit
 * would hold, and what would change in it.
 *
 * ⚠️ A UNIT WITH NO CONFIGURATION IS ONE OF TWO THINGS. The server returns `ConfigData`
 * and `Diff` only for a Unit the promotion writes, so a Unit it marks, skips or leaves
 * unchanged has neither and is unchanged. One it would write and has no `Diff` for, or
 * reports an error for, is not: it is undetermined, and must not read as "this promotion
 * changes nothing here". One with a `Diff` and no `ConfigData` is a Unit the promotion
 * empties, because the server leaves an empty string out of its response.
 */
export function readPromotionPreview(result: PromoteResult | undefined): StagePromotionPreview {
  const preview: StagePromotionPreview = {
    dataByUnitId: new Map(),
    diffByUnitId: new Map(),
    conflictsByUnitId: new Map(),
    unchangedUnitIds: new Set(),
    undeterminedUnitIds: new Set(),
    undeterminedSpaceIds: new Set(),
    linkChangesBySpaceId: new Map(),
    unplannedReasonBySpaceId: new Map(),
  };
  for (const space of result?.Spaces ?? []) {
    if (space.SpaceID !== undefined && !PLANNED_SPACE_ACTIONS.has(space.Action ?? '')) {
      preview.undeterminedSpaceIds.add(space.SpaceID);
      preview.unplannedReasonBySpaceId.set(space.SpaceID, space.Reason || space.Action || 'Failed');
    }
    const linkChanges = space.SpaceID === undefined ? [] : linkChangesOf(space.Links ?? []);
    if (space.SpaceID !== undefined && linkChanges.length > 0) preview.linkChangesBySpaceId.set(space.SpaceID, linkChanges);
    for (const unit of space.Units ?? []) {
      const unitId = unit.UnitID;
      // A clone the dry run would make has no id yet, and no current Unit to stand beside.
      if (unitId === undefined) continue;
      const conflicts = (unit.Conflicts ?? []).map(resourceConflictOf);
      if (conflicts.length > 0) preview.conflictsByUnitId.set(unitId, conflicts);
      if (unit.Error !== undefined) {
        preview.undeterminedUnitIds.add(unitId);
      } else if (unit.ConfigData !== undefined && unit.ConfigData !== '' && unit.Diff !== undefined) {
        preview.dataByUnitId.set(unitId, unit.ConfigData);
        preview.diffByUnitId.set(unitId, unit.Diff);
      } else if (NON_WRITING_UNIT_ACTIONS.has(unit.Action ?? '')) {
        preview.unchangedUnitIds.add(unitId);
      } else if (unit.Diff !== undefined) {
        preview.dataByUnitId.set(unitId, '');
        preview.diffByUnitId.set(unitId, unit.Diff);
      } else {
        preview.undeterminedUnitIds.add(unitId);
      }
    }
  }
  return preview;
}

const LINK_CHANGE_ACTIONS: ReadonlySet<string> = new Set(['Create', 'Update', 'Diverged', 'Archive']);

/**
 * The Links of a Space's result that the promotion copies, updates or archives, and the copies
 * that keep values of their own. One that failed or is blocked is reported as a failure instead.
 */
function linkChangesOf(links: readonly PromoteLinkResult[]): PromotionLinkChange[] {
  const changes: PromotionLinkChange[] = [];
  for (const link of links) {
    if (link.Error !== undefined || !LINK_CHANGE_ACTIONS.has(link.Action ?? '')) continue;
    changes.push({
      slug: link.Slug ?? '',
      action: link.Action as PromotionLinkChange['action'],
      ...(link.Reason === undefined || link.Reason === '' ? {} : { reason: link.Reason }),
      ...(link.Message === undefined || link.Message === '' ? {} : { message: link.Message }),
      ...(link.Paths === undefined || link.Paths.length === 0 ? {} : { paths: link.Paths }),
      ...(link.Withheld === undefined || link.Withheld.length === 0 ? {} : { withheld: link.Withheld }),
    });
  }
  return changes;
}

/** The resource type of each document of a payload, in document order. */
function documentTypesOf(data: string | undefined): (string | undefined)[] {
  if (!hasConfig(data)) return [];
  return groupFieldEntriesByDocument(parseUnitDataStructured(data)).map((document) => document.resource?.ResourceType);
}

/** `kind` from an `apiVersion/kind` resource type. A placeholder type names no kind. */
function kindOfType(type: string | undefined): string | undefined {
  if (!type || type === PLACEHOLDER_RESOURCE_TYPE) return undefined;
  return type.slice(type.lastIndexOf('/') + 1) || undefined;
}

/** Distinct kinds, in order, as the badge shows them. */
function joinKinds(types: (string | undefined)[]): string | undefined {
  const kinds = [...new Set(types.map(kindOfType).filter((kind) => kind !== undefined))];
  return kinds.length > 0 ? kinds.join(', ') : undefined;
}

/**
 * Kubernetes-style `kind` for the resource row's badge, when the data has one.
 *
 * Purely a display nicety. Absent for formats that have no such concept (ini,
 * properties, plain JSON), and its absence is not an error — the resource still
 * renders, just without a kind badge.
 *
 * A Unit may hold several documents — a Service, a Deployment and an
 * IngressRoute, say. The badge names the kinds of the resources the diff says
 * change, which are the ones the rows below are about. Where none change, or the
 * change cannot be established, it names every kind the Unit holds.
 */
function resourceKindOf(
  beforeData: string | undefined,
  afterData: string | undefined,
  diff: ConfigDiff | undefined,
): string | undefined {
  const changed = joinKinds((diff?.Resources ?? []).map((resource) => resource.Resource?.ResourceType));
  if (changed !== undefined) return changed;
  return joinKinds(documentTypesOf(hasConfig(afterData) ? afterData : beforeData));
}

/** The resources a diff changes: a read may also list the ones it does not. */
function changedResourcesOf(diff: ConfigDiff): ConfigDiff {
  return { Resources: (diff.Resources ?? []).filter((resource) => resource.ChangeType !== 'None') };
}

/**
 * What a group shows of a server diff: the resources it changes (with any context
 * the read returned, which the rows leave out and the image summary reads), one
 * entry per change, and the kind badge. The data is only for the badge of a Unit
 * the diff says nothing changes in.
 */
export function serverDiffGroupParts(
  diff: ConfigDiff,
  beforeData: string | undefined,
  afterData: string | undefined,
): Pick<ChangeOrderChangeGroup, 'diff' | 'fieldDiffs' | 'resourceKind'> {
  const changed = changedResourcesOf(diff);
  return {
    diff: changed,
    fieldDiffs: changeEntriesOf(changed),
    resourceKind: resourceKindOf(beforeData, afterData, changed),
  };
}

/**
 * A resource as the change entries name it: type and name, without the namespace.
 * The entries are compared across variants, and a per-variant namespace is the
 * ordinary way to make one (see `resourceIdentityKeyOf`).
 */
function entryResourceLabel(resource: ResourceInfo | undefined): string {
  return [resource?.ResourceType, resource?.ResourceNameWithoutScope || resource?.ResourceName]
    .filter(Boolean)
    .join(' ');
}

/** A change's path, as the entry names it: the path syntax, and what about the node changed. */
function entryPath(change: PathChange): string {
  const path = (change.Segments ?? []).map(segmentLabel).join('.') || change.DisplayPath || change.Path || '';
  if (change.Comment) return `${path} (${change.Comment.toLowerCase()} comment)`;
  if (change.ChangeType === 'Reorder' || change.ChangeType === 'Rename') return `${path} (${change.ChangeType.toLowerCase()})`;
  return path;
}

function entryValues(changeType: string | undefined, fromValue: string | undefined, toValue: string | undefined) {
  return {
    oldValue: changeType === 'Add' ? VALUE_PLACEHOLDER : (fromValue ?? ''),
    newValue: changeType === 'Delete' ? VALUE_PLACEHOLDER : (toValue ?? ''),
  };
}

/**
 * A diff as one entry per change: a path changed, or a resource added or deleted
 * whole, which is one change however much it holds. The unchanged paths a read
 * may return as context are not changes.
 *
 * Each entry's path names the resource as well as the path within it, so that the
 * same path in two documents of one Unit is two entries, and two variants making
 * the same change produce the same entries.
 */
export function changeEntriesOf(diff: ConfigDiff): { path: string; oldValue: string; newValue: string }[] {
  const entries: { path: string; oldValue: string; newValue: string }[] = [];
  for (const resource of diff.Resources ?? []) {
    const label = entryResourceLabel(resource.Resource);
    if (resource.ChangeType === 'Add' || resource.ChangeType === 'Delete') {
      entries.push({ path: label, ...entryValues(resource.ChangeType, resource.FromValue, resource.ToValue) });
      continue;
    }
    for (const change of resource.Changes ?? []) {
      if (change.ChangeType === 'None') continue;
      entries.push({
        path: `${label}: ${entryPath(change)}`,
        ...entryValues(change.ChangeType, change.FromValue, change.ToValue),
      });
    }
  }
  return entries;
}

/**
 * The configuration of a Unit a change creates, from the server's diff of it: every resource
 * is added whole. It identifies the Unit's resources where its own data has not been read.
 */
export function addedDataOf(diff: ConfigDiff | undefined): string | undefined {
  const added = (diff?.Resources ?? []).flatMap((resource) =>
    resource.ChangeType === 'Add' && resource.ToValue ? [resource.ToValue.replace(/\n*$/, '\n')] : [],
  );
  return added.length === 0 ? undefined : added.join('---\n');
}

/** Is there configuration here to parse? Neither unread nor empty data has any. */
function hasConfig(data: string | undefined): boolean {
  return data !== undefined && data !== '';
}

/**
 * The key that joins one resource across variants.
 *
 * Read from the configuration, never from the slug. A slug belongs to one Space,
 * so two variants can hold one resource under two different slugs. Keying on the
 * slug then splits one resource into two rows, and each variant reads as lacking
 * the other's row — which the outcome bar reports as "adds resources" about
 * variants that hold the resource already.
 *
 * A multi-document payload is keyed on EVERY document it holds, so a payload is
 * identified by its contents rather than by whichever document leads it.
 *
 * ⚠️ THE NAMESPACE IS DELIBERATELY NOT PART OF THIS KEY. `cub variant create
 * --namespace` rewrites every namespace in the units it clones and records the
 * value as the new Space's label, so a per-variant namespace is the documented,
 * first-class way to make a variant. Keying on it splits one resource across
 * exactly the variants the feature exists to compare, and the reader is told
 * both of them are "adding" a resource both already hold.
 *
 * Measured on a real production dataset: of the 4 units two real Spaces
 * share, 3 split on the namespace alone and 0 differ in any other way.
 *
 * "Compare the namespace only where both sides declare one" was the narrower
 * rule available and it is not enough: the same corpus holds
 * `confighub-prod/confighub-api-https` against `default/confighub-api-https`,
 * where both sides declare and still disagree. Two variants that each name their
 * own namespace are the ordinary case, not the exception.
 *
 * The cost is that two resources of one Space sharing a kind and a name in
 * different namespaces now key alike. They are genuinely different resources, so
 * `buildStageMatrix` separates them by slug rather than letting one take the
 * other's row. Measured occurrences of that clash in the corpus: 0 in each
 * Space.
 *
 * KNOWN RESIDUAL, recorded rather than designed around: two variants whose
 * payloads hold genuinely different SETS of documents still key differently and
 * will not join. The product supports reaching that state — `Link.WhereResource`
 * selects a subset for a downstream unit, a protected downstream path refuses an
 * upstream add, and PostClone triggers can diverge two variants on their first
 * revision. It has 0 occurrences in the corpus measured above. One row per
 * document is the model that fixes it, and it would not fix the namespace split,
 * which is why the namespace comes first.
 *
 * `undefined` when the configuration carries no identity. The caller must not
 * invent one: a guessed key joins two resources that are not the same.
 */
/**
 * `namespace/name` -> `name`. `extractResourceIdentity` joins the two with a
 * `/`, and a Kubernetes name cannot contain one, so the first separator is the
 * only one.
 */
function withoutNamespace(resourceName: string): string {
  const at = resourceName.indexOf('/');
  return at === -1 ? resourceName : resourceName.slice(at + 1);
}

function identityKey(data: string | undefined, keepNamespace: boolean): string | undefined {
  const named = resourceIdentitiesOf(data).filter((i) => i.ResourceName !== undefined);
  if (named.length === 0) return undefined;
  // SORTED, so the key describes WHICH resources the payload holds and not the
  // order it happens to list them in. Two variants that hold the same documents
  // in a different sequence hold the same thing, and a positional key would
  // split them into two rows that each variant reads as missing.
  const parts = named
    .map((i) => {
      const name = i.ResourceName as string;
      return JSON.stringify([i.ResourceType ?? null, keepNamespace ? name : withoutNamespace(name)]);
    })
    .sort();
  return JSON.stringify(parts);
}

export function resourceIdentityKeyOf(data: string | undefined): string | undefined {
  return identityKey(data, false);
}

/**
 * The same key with the namespace kept, for telling apart two resources of ONE
 * Space that the namespace-free key cannot separate.
 *
 * The namespace is the only thing that distinguishes them, so it is the only
 * honest tiebreak. It is also the RIGHT tiebreak for a key that has to join
 * across Spaces: the slug was the obvious alternative and it is Space-scoped,
 * which is the defect this whole key exists to remove — disambiguating by it
 * would have put every multi-namespace Space back into the split it fixes.
 */
export function resourceIdentityNamespacedKeyOf(data: string | undefined): string | undefined {
  return identityKey(data, true);
}

/**
 * Every spelling a payload may be joined under, for a caller that tests
 * membership rather than equality.
 *
 * Both sides and both forms. A row keys from the BEFORE side, and a change that
 * alters identity — a rename, a namespace rewrite, a document added to a bundle
 * — makes the two sides disagree; a row keyed on its namespace needs that form.
 *
 * BREADTH IS NOT FREE, and the cost runs one way. Every extra spelling widens
 * what counts as carried, so a change carrying `prod/api` also admits any row
 * keyed on the bare `api` — which is right where that row IS the same resource
 * under a rewritten namespace, and wrong where it is a different one. The error
 * therefore admits rows rather than silencing them, and an admitted row states
 * its own comparison for the reader to judge, where a silenced one states
 * nothing. That asymmetry is the whole justification; it is not that the entries
 * are cheap.
 */
export function resourceIdentityJoinKeysOf(
  ...data: (string | undefined)[]
): string[] {
  const keys = new Set<string>();
  for (const one of data) {
    const bare = resourceIdentityKeyOf(one);
    if (bare !== undefined) keys.add(bare);
    const namespaced = resourceIdentityNamespacedKeyOf(one);
    if (namespaced !== undefined) keys.add(namespaced);
  }
  return [...keys];
}

/**
 * Build the treeview groups.
 *
 * A resource whose data is identical on both sides is KEPT, with no rows. That
 * is deliberate: the design calls for an explicit "no path in this resource
 * changes under this ChangeOrder" row, and dropping such resources instead
 * would leave the reader unable to tell "this resource is untouched" from "this
 * resource was not considered".
 *
 * ABSENT `afterData` MEANS "THIS PROMOTION DOES NOT CHANGE THIS RESOURCE",
 * NOT "EVERYTHING IS DELETED". Diffing real data against nothing reports every
 * path as removed, which rendered as this promotion wiping the reader's entire
 * configuration — the exact failure the component view's hard rule 16 exists to
 * prevent ("absent dry-run data flags every field as removed → a transient
 * 'everything removed' preview").
 *
 * It is also not merely transient here. A resource the promotion does not touch
 * can stay absent from the dry run's response permanently, so its `afterData`
 * never arrives. Treating that absence as deletion would have shown an untouched
 * Namespace being erased, forever, on every stage.
 *
 * ⚠️ THE ORIGINAL WORDING HERE SAID THE DRY RUN "RETURNS ONLY THE UNITS IT
 * CHANGED". THAT IS MEASURED FALSE. Intercepted against a live server, an
 * upgrade dry run over a stage where nothing changes returned every unit in
 * scope, each WITH its configuration. So absence from the response no longer
 * implies "unchanged", and presence no longer implies "changed" — the rule the
 * paragraph above rests on is weaker than it was written to be.
 *
 * What still holds is the conclusion: absence must never render as destruction.
 * What does not hold is using absence as positive evidence of no change. A unit
 * the response NAMES and gives nothing for is a third case, and it is now
 * carried separately — see `answeredWithNoDataUnitIds` in `useChangeOrderChanges`.
 *
 * A Unit that holds no configuration and that the change leaves that way has no group:
 * there is no resource to report on. One the change fills or empties has the server's diff.
 *
 * The caller is responsible for not asking at all until the dry-run has landed —
 * see `useChangeOrderChanges`. This function guarantees only that absence is never
 * rendered as destruction.
 */
export function buildChangeOrderChangeGroups(sources: ChangeOrderChangeSource[]): ChangeOrderChangeGroup[] {
  return sources.flatMap((source) => {
    // Rule 16's mirror image: "before" data nobody read means there is nothing
    // honest to diff against, so this resource's fate is undetermined too — never
    // "every path is new", which is what diffing against absence would report. Nor
    // is AFTER data with no diff to say what changes in it.
    const writes = source.afterData !== undefined;
    const determinable =
      source.beforeData !== undefined && !source.cannotDetermineAfter && (!writes || source.diff !== undefined);
    const parts =
      determinable && writes && source.diff !== undefined
        ? serverDiffGroupParts(source.diff, source.beforeData, source.afterData)
        : { diff: undefined, fieldDiffs: [], resourceKind: resourceKindOf(source.beforeData, source.afterData, undefined) };
    /*
     * An empty Unit the change leaves empty holds no resource, so it has no row. With one,
     * it would be keyed on its slug and the matrix would take its Space for one that files
     * resources under slugs, and could no longer say that the Space lacks a resource.
     */
    if (
      determinable
      && source.beforeData === ''
      && parts.fieldDiffs.length === 0
      && (source.conflicts ?? []).length === 0
    ) return [];
    return [{
      unitId: source.unitId,
      resourceName: source.slug,
      resourceKind: parts.resourceKind,
      // Either side identifies the resource, and the two agree wherever both can
      // be read. The BEFORE side is preferred because it is what the Space holds
      // now, which is the thing the row claims to be about.
      resourceIdentity:
        resourceIdentityKeyOf(source.beforeData) ?? resourceIdentityKeyOf(source.afterData),
      resourceIdentityNamespaced:
        resourceIdentityNamespacedKeyOf(source.beforeData)
        ?? resourceIdentityNamespacedKeyOf(source.afterData),
      // Set HERE as well as on the source groups. A carried set built from stage
      // groups would otherwise hold bare spellings alone and silently fail to
      // match any row keyed on its namespace — a trap that leaves no trace,
      // because a missing spelling reads as "the change does not carry this".
      resourceIdentityJoinKeys: resourceIdentityJoinKeysOf(source.beforeData, source.afterData),
      // Carried through untouched. Nothing here decides whether a conflict is
      // shown — the group records what the dry run said, and the card decides
      // what to do with it.
      conflicts: source.conflicts,
      fieldDiffs: parts.fieldDiffs,
      diff: parts.diff,
      written: source.written,
      determinable,
    }];
  });
}

/** Total changed paths across every resource — the step header's count. */
export function countChangedPaths(groups: ChangeOrderChangeGroup[]): number {
  let total = 0;
  for (const group of groups) total += group.fieldDiffs.length;
  return total;
}

/**
 * Do the values agree with the claim that this stage has taken the change?
 *
 * Used to catch the disagreement described in the file header: a stage the
 * ChangeOrder reports as resolved, whose resources still differ from the
 * source. When that happens the UI says so rather than quietly showing an empty
 * diff and letting the stepper's "Promoted" stand unchallenged.
 */
export function hasOutstandingDifferences(groups: ChangeOrderChangeGroup[]): boolean {
  return groups.some((group) => group.fieldDiffs.length > 0);
}

/**
 * Whether a stage's groups can be read yet. `loading` until every read the stage needs has
 * arrived (or has not started); `failed` when the dry run was refused or a Unit it answered
 * for has no configuration to diff, so an empty diff is not evidence of "no change";
 * `resolved` otherwise.
 */
export type ChangeOrderChangesStatus = 'loading' | 'resolved' | 'failed';

export function changeOrderChangesStatus(input: {
  /** A read the stage needs has not arrived, or was never started. */
  pending: boolean;
  /** The whole dry-run request failed. */
  dryRunFailed: boolean;
  groups: readonly Pick<ChangeOrderChangeGroup, 'determinable'>[];
}): ChangeOrderChangesStatus {
  if (input.pending) return 'loading';
  if (input.dryRunFailed || input.groups.some((group) => !group.determinable)) return 'failed';
  return 'resolved';
}
