// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The reads of the Rules tab: the Triggers that reside in the Space, apply to it or are selected by
 * it, the Units they gate or warn, and the other rule-like entities of the Space. Each group comes
 * back as rows of words, with its own loading and error state.
 */
import { useMemo } from 'react';

import { inClause } from '@/hooks/inClauseChunks';
import { validationUnitHref } from '@/pages/change-orders/releaseValidation';
import { channelPath } from '@/pages/channels/channelAddress';
import { subscriptionSummary } from '@/pages/channels/channelConnection';
import {
  RULE_GROUPS,
  type RuleGroupKey,
  type RuleTriggerFields,
  type TriggerRuleRow,
  labelsText,
  ruleGroupsOf,
  triggerDoes,
  triggerGroupCount,
  triggerRuleRows,
  unitFindings,
} from '@/pages/space-detail/model/spaceRules';
import { spaceTriggersHref } from '@/utility/space-summary-counts';
import {
  type ExtendedSpaceRead,
  type ExtendedTriggerRead,
  useListAllTriggersQuery,
  useListAttributesQuery,
  useListChangeWorkflowsQuery,
  useListChannelsQuery,
  useListFiltersQuery,
  useListInvocationsQuery,
  useListSpacesQuery,
  useListTagsQuery,
  useListTargetsQuery,
  useListUnitsQuery,
  useListViewsQuery,
} from '@confighub/rtk-query';

/** Rows a group lists before "Show all", so a Space with hundreds of Tags stays one screen. */
export const RULE_GROUP_LIMIT = 50;

/** A part of a row's words; a `code` part is a name or an expression, set in mono. */
export type RulePart = string | { code: string };

export interface RuleItem {
  key: string;
  /** The display name, or the slug when there is none */
  name: string;
  /** The slug, shown after a display name */
  slug?: string;
  /** The name is a slug, so it is set in mono */
  mono: boolean;
  /** The entity's page or drawer, where it has one */
  href?: string;
  /** For a Trigger of this Space: opens the edit drawer on a plain click. The href stays for the other clicks. */
  editTriggerId?: string;
  what: RulePart[];
  /** Undefined: this Space. Otherwise the Space the entity resides in. */
  from?: { spaceId: string; slug?: string };
  trigger?: TriggerRuleRow;
  /** For a finding: the word and colour of the Status column, Gated or Warning */
  need?: 'gated' | 'warning';
  /** A grey word for the Status column, such as "Release Target" */
  mark?: string;
  updatedAt?: string;
  /** Every text of the row, for the find */
  find: string[];
}

export interface RuleNote {
  key: string;
  text: string;
  tone: 'quiet' | 'bad';
  onRetry?: () => void;
}

export interface RuleGroup {
  key: RuleGroupKey;
  label: string;
  /** The count after the label */
  countText: string;
  /** Words on the right of the group row: the Space's Trigger selector */
  aside?: string;
  items: RuleItem[];
  isLoading: boolean;
  error?: unknown;
  onRetry: () => void;
  /** Reads that failed beside the group's own list, which leave its rows less sure */
  notes: RuleNote[];
  /** How many the Space holds, when the summary says */
  total?: number;
  /** The list stopped at the limit, and the Space holds more */
  truncated: boolean;
  /** What an empty group says */
  emptyText: string;
}

export interface SpaceRules {
  groups: RuleGroup[];
  /** The types the Space holds none of */
  none: string[];
  /** Still reading the Space slugs of Triggers in other Spaces */
  spaceSlugsPending: boolean;
}

const partsText = (parts: readonly RulePart[]) =>
  parts.map((p) => (typeof p === 'string' ? p : p.code)).join('');

const plural = (word: string) => (word.endsWith('s') ? word : `${word}s`);

interface ListRead<T> {
  data?: T[];
  isLoading: boolean;
  error?: unknown;
  refetch: () => unknown;
}

/** A group listed from one read of the Space's entities of a type. */
function simpleGroup<T>(
  key: RuleGroupKey,
  total: number | undefined,
  limited: boolean,
  read: ListRead<T>,
  toItem: (entity: T) => RuleItem | undefined,
): RuleGroup {
  const label = RULE_GROUPS.find((g) => g.key === key)!.label;
  const items = (read.data ?? []).flatMap((entity) => toItem(entity) ?? []);
  return {
    key,
    label,
    countText: String(total ?? items.length),
    items,
    isLoading: read.isLoading,
    error: read.error,
    onRetry: () => void read.refetch(),
    notes: [],
    total,
    truncated:
      limited &&
      (total !== undefined ? total > items.length : items.length >= RULE_GROUP_LIMIT),
    emptyText: `No ${label} can be listed here.`,
  };
}

export interface UseSpaceRulesArgs {
  extendedSpace: ExtendedSpaceRead;
  /** Groups the reader asked to see in full */
  expanded: ReadonlySet<RuleGroupKey>;
  /** A find is typed, so every group is read in full */
  finding: boolean;
  /** The groups the tab shows, in any order; the table keeps the order of `RULE_GROUPS`. */
  shown?: readonly RuleGroupKey[];
}

export function useSpaceRules({
  extendedSpace,
  expanded,
  finding,
  shown,
}: UseSpaceRulesArgs): SpaceRules {
  const space = extendedSpace.Space;
  const spaceId = space?.SpaceID ?? '';
  const spaceSlug = space?.Slug ?? '';
  const { listed, none } = ruleGroupsOf(extendedSpace, shown);
  // The Triggers take five reads; a table that does not show them makes none.
  const readTriggers =
    !!spaceId && (listed.includes('triggers') || listed.includes('findings'));
  const isListed = (key: RuleGroupKey) => !!spaceId && listed.includes(key);
  const limitOf = (key: RuleGroupKey) =>
    finding || expanded.has(key) ? undefined : RULE_GROUP_LIMIT;
  const totalOf = (key: RuleGroupKey) =>
    RULE_GROUPS.find((g) => g.key === key)!.count(extendedSpace);

  // ── Triggers ─────────────────────────────────────────────────────────────
  const whereTrigger = space?.WhereTrigger || '';
  const triggerFilterId = space?.TriggerFilterID || '';
  const hasSelector = !!whereTrigger || !!triggerFilterId;

  const own = useListAllTriggersQuery(
    { where: `SpaceID = '${spaceId}'`, include: 'InvocationID' },
    { skip: !readTriggers },
  );
  // What the selector selects now, read as the server reads it. Triggers in other Spaces change
  // without this page knowing, so it is read again on each visit.
  const selectedRead = useListAllTriggersQuery(
    {
      where: whereTrigger || undefined,
      filter: triggerFilterId || undefined,
      include: 'SpaceID,InvocationID',
    },
    { skip: !readTriggers || !hasSelector, refetchOnMountOrArgChange: true },
  );
  // With no selector, a Space selects the Triggers in it.
  const selected: ExtendedTriggerRead[] | undefined = hasSelector
    ? selectedRead.data
    : own.data;
  const selectedLoading = hasSelector ? selectedRead.isLoading : own.isLoading;
  const selectedError = hasSelector ? selectedRead.error : undefined;

  const applied = useMemo(() => extendedSpace.Triggers ?? [], [extendedSpace.Triggers]);
  const appliedIds = useMemo(() => space?.TriggerIDs ?? [], [space?.TriggerIDs]);

  // The slugs of the Spaces the Triggers reside in: this one, those the selected Triggers include,
  // and a read of the rest.
  const knownSlugs = useMemo(() => {
    const map = new Map<string, string>();
    if (spaceId) map.set(spaceId, spaceSlug);
    for (const t of selectedRead.data ?? []) {
      if (t.Trigger?.SpaceID && t.Space?.Slug) map.set(t.Trigger.SpaceID, t.Space.Slug);
    }
    return map;
  }, [spaceId, spaceSlug, selectedRead.data]);
  const unknownSpaceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const t of [...applied, ...(selected ?? []).map((e) => e.Trigger)]) {
      if (t?.SpaceID && !knownSlugs.has(t.SpaceID)) ids.add(t.SpaceID);
    }
    return [...ids].sort();
  }, [applied, selected, knownSlugs]);
  // A Trigger is applied by ID, so the Spaces of other Triggers are few.
  const spacesRead = useListSpacesQuery(
    { where: inClause('SpaceID', unknownSpaceIds), select: 'SpaceID,Slug' },
    { skip: !readTriggers || unknownSpaceIds.length === 0 || selectedLoading },
  );
  const spaceSlugById = useMemo(() => {
    const map = new Map(knownSlugs);
    for (const s of spacesRead.data ?? []) {
      if (s.Space?.SpaceID && s.Space.Slug) map.set(s.Space.SpaceID, s.Space.Slug);
    }
    return map;
  }, [knownSlugs, spacesRead.data]);

  // The Units that fail a Trigger. The summary says when there are none to read.
  const gatedRead = useListUnitsQuery(
    {
      spaceId,
      where: 'LEN(ValidationErrors) > 0',
      select: 'UnitID,Slug,ValidationErrors,ValidationTriggerIDs',
    },
    { skip: !readTriggers || extendedSpace.GatedUnitCount === 0 },
  );
  const warnedRead = useListUnitsQuery(
    {
      spaceId,
      where: 'LEN(ValidationWarnings) > 0',
      select: 'UnitID,Slug,ValidationWarnings,ValidationTriggerIDs',
    },
    { skip: !readTriggers || extendedSpace.WarnedUnitCount === 0 },
  );

  const invocationSlug = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of [...(own.data ?? []), ...(selectedRead.data ?? [])]) {
      if (t.Trigger?.InvocationID && t.Invocation?.Slug)
        map.set(t.Trigger.InvocationID, t.Invocation.Slug);
    }
    return map;
  }, [own.data, selectedRead.data]);

  const triggerRows = useMemo(() => {
    const fields = (list: ExtendedTriggerRead[] | undefined): RuleTriggerFields[] =>
      (list ?? []).flatMap((e) => (e.Trigger ? [e.Trigger] : []));
    return triggerRuleRows({
      spaceId,
      own: fields(own.data),
      applied,
      appliedIds,
      selected: selectedError ? undefined : selected && fields(selected),
      spaceSlugById,
      failingUnits: [...(gatedRead.data ?? []), ...(warnedRead.data ?? [])].flatMap((e) =>
        e.Unit ? [e.Unit] : [],
      ),
    });
  }, [
    spaceId,
    own.data,
    applied,
    appliedIds,
    selected,
    selectedError,
    spaceSlugById,
    gatedRead.data,
    warnedRead.data,
  ]);

  const triggerItems = triggerRows.map((row): RuleItem => {
    const t = row.trigger;
    const does = triggerDoes(
      t,
      t.InvocationID ? invocationSlug.get(t.InvocationID) : undefined,
    );
    const what: RulePart[] = [{ code: does.fn }, does.rest];
    const otherSpaceId = !row.inThisSpace && t.SpaceID ? t.SpaceID : undefined;
    return {
      key: `trigger:${row.triggerId}`,
      name: t.DisplayName || t.Slug,
      slug: t.DisplayName ? t.Slug : undefined,
      mono: !t.DisplayName,
      // A Trigger of another Space is edited on that Space's page.
      href: otherSpaceId
        ? `${spaceTriggersHref(otherSpaceId)}&edit=${row.triggerId}`
        : undefined,
      editTriggerId: otherSpaceId ? undefined : row.triggerId,
      what,
      from: otherSpaceId ? { spaceId: otherSpaceId, slug: row.spaceSlug } : undefined,
      trigger: row,
      updatedAt: t.UpdatedAt,
      find: [
        t.DisplayName,
        t.Slug,
        partsText(what),
        row.spaceSlug,
        ...row.failures.gated.map((u) => u.slug),
        ...row.failures.warned.map((u) => u.slug),
      ].filter((s): s is string => !!s),
    };
  });

  const triggerNotes: RuleNote[] = [];
  if (selectedError) {
    triggerNotes.push({
      key: 'selected-error',
      text: 'Which Triggers the selector selects could not be read, so only the Triggers the Space lists are shown.',
      tone: 'bad',
      onRetry: () => void selectedRead.refetch(),
    });
  }
  if (gatedRead.error || warnedRead.error) {
    triggerNotes.push({
      key: 'units-error',
      text: 'The Units with gates or warnings could not be read, so no Trigger shows the Units it fails.',
      tone: 'bad',
      onRetry: () => {
        if (gatedRead.error) void gatedRead.refetch();
        if (warnedRead.error) void warnedRead.refetch();
      },
    });
  }

  const triggerFilterSlug = extendedSpace.TriggerFilter?.Slug;
  const selectorParts = [
    whereTrigger && `where ${whereTrigger}`,
    triggerFilterId &&
      (triggerFilterSlug ? `by the Filter ${triggerFilterSlug}` : 'by a Trigger Filter'),
  ].filter(Boolean);

  const triggersGroup: RuleGroup = {
    key: 'triggers',
    label: 'Triggers',
    // The summary counts the Triggers in the Space until they are read.
    countText: triggerGroupCount(
      appliedIds.length,
      own.data?.length ?? totalOf('triggers') ?? 0,
    ),
    aside: selectorParts.length ? `Applied ${selectorParts.join(' and ')}` : undefined,
    items: triggerItems,
    // Until the failing Units are read, the order and the status of each row are not known.
    isLoading: own.isLoading || selectedLoading || gatedRead.isLoading || warnedRead.isLoading,
    error: own.error,
    onRetry: () => void own.refetch(),
    notes: triggerNotes,
    truncated: false,
    emptyText: 'No Triggers apply to this Space.',
  };

  // ── The findings: each gate or warning on a Unit, with the Trigger that recorded it ──
  const failingUnits = useMemo(
    () =>
      [...(gatedRead.data ?? []), ...(warnedRead.data ?? [])].flatMap((e) =>
        e.Unit ? [e.Unit] : [],
      ),
    [gatedRead.data, warnedRead.data],
  );
  const findingItems = useMemo(() => {
    const byId = new Map(triggerRows.map((row) => [row.triggerId, row]));
    const keys = triggerRows.map((row) => ({
      triggerId: row.triggerId,
      slug: row.trigger.Slug,
      spaceSlug: row.spaceSlug,
    }));
    // A Unit that both fails and warns is read twice; its findings are kept once.
    const seen = new Set<string>();
    return unitFindings(failingUnits, keys).flatMap((f): RuleItem[] => {
      const key = `finding:${f.need}:${f.unitId}:${f.gate}`;
      if (seen.has(key)) return [];
      seen.add(key);
      const row = f.triggerId ? byId.get(f.triggerId) : undefined;
      const triggerName = row?.trigger.Slug ?? f.gate;
      const what: RulePart[] = [
        f.need === 'gated' ? 'Gated by ' : 'Warned by ',
        { code: triggerName },
      ];
      const otherSpaceId = row && !row.inThisSpace ? row.trigger.SpaceID : undefined;
      return [
        {
          key,
          name: f.unitSlug,
          mono: true,
          // The Unit's Overview, with the gate's card open.
          href: validationUnitHref({ spaceId, unitId: f.unitId, gates: [f.gate] }),
          what,
          from: otherSpaceId ? { spaceId: otherSpaceId, slug: row?.spaceSlug } : undefined,
          need: f.need,
          find: [f.unitSlug, triggerName, f.gate],
        },
      ];
    });
  }, [failingUnits, triggerRows, spaceId]);

  const findingsGroup: RuleGroup = {
    key: 'findings',
    label: 'Findings',
    countText: String(findingItems.length),
    items: findingItems,
    // Until the Triggers are read, a gate's Trigger is not known.
    isLoading: gatedRead.isLoading || warnedRead.isLoading || own.isLoading || selectedLoading,
    error: gatedRead.error ?? warnedRead.error,
    onRetry: () => {
      if (gatedRead.error) void gatedRead.refetch();
      if (warnedRead.error) void warnedRead.refetch();
    },
    notes: [],
    truncated: false,
    emptyText: 'No Unit fails a gate or warns.',
  };

  // ── The other groups ─────────────────────────────────────────────────────
  const filters = useListFiltersQuery(
    { spaceId, orderBy: 'Slug', limit: limitOf('filters') },
    { skip: !isListed('filters') },
  );
  const views = useListViewsQuery(
    { spaceId, include: 'FilterID', orderBy: 'Slug', limit: limitOf('views') },
    { skip: !isListed('views') },
  );
  const tags = useListTagsQuery(
    { spaceId, orderBy: 'DESC:CreatedAt', limit: limitOf('tags') },
    { skip: !isListed('tags') },
  );
  const attributes = useListAttributesQuery(
    { spaceId, orderBy: 'Slug', limit: limitOf('attributes') },
    { skip: !isListed('attributes') },
  );
  const invocations = useListInvocationsQuery(
    { spaceId, orderBy: 'Slug', limit: limitOf('invocations') },
    { skip: !isListed('invocations') },
  );
  const channels = useListChannelsQuery(
    { spaceId, orderBy: 'Slug', limit: limitOf('channels') },
    { skip: !isListed('channels') },
  );
  const workflows = useListChangeWorkflowsQuery(
    { spaceId, orderBy: 'Slug', limit: limitOf('changeWorkflows') },
    { skip: !isListed('changeWorkflows') },
  );
  const targets = useListTargetsQuery(
    { spaceId, orderBy: 'Slug', limit: limitOf('targets') },
    { skip: !isListed('targets') },
  );

  const limited = (key: RuleGroupKey) => limitOf(key) !== undefined;
  const item = (
    key: string,
    name: string,
    what: RulePart[],
    updatedAt: string | undefined,
    extra: Partial<RuleItem> = {},
  ): RuleItem => ({
    key,
    name,
    mono: true,
    what,
    updatedAt,
    find: [name, partsText(what)],
    ...extra,
  });

  // The Space's delete gates come with the Space, so the group has no read of its own.
  const deleteGateNames = Object.keys(space?.DeleteGates ?? {}).sort();
  const deleteGatesGroup: RuleGroup = {
    key: 'deleteGates',
    label: 'Delete gates',
    countText: String(deleteGateNames.length),
    items: deleteGateNames.map((gate) =>
      item(
        `delete-gate:${gate}`,
        gate,
        ['Blocks Delete Space until you remove it'],
        undefined,
      ),
    ),
    isLoading: false,
    onRetry: () => {},
    notes: [],
    total: deleteGateNames.length,
    truncated: false,
    emptyText: 'No delete gates.',
  };

  const others: Record<Exclude<RuleGroupKey, 'triggers'>, RuleGroup> = {
    findings: findingsGroup,
    deleteGates: deleteGatesGroup,
    filters: simpleGroup('filters', totalOf('filters'), limited('filters'), filters, (e) => {
      const f = e.Filter;
      if (!f?.FilterID) return undefined;
      const what: RulePart[] = f.Where
        ? [`${plural(f.From)} where `, { code: f.Where }]
        : [`All ${plural(f.From)}`];
      if (f.ResourceType) what.push(', of type ', { code: f.ResourceType });
      if (f.WhereData) what.push(', data ', { code: f.WhereData });
      return item(`filter:${f.FilterID}`, f.Slug, what, f.UpdatedAt);
    }),
    views: simpleGroup('views', totalOf('views'), limited('views'), views, (e) => {
      const v = e.View;
      if (!v?.ViewID) return undefined;
      const what: RulePart[] = e.Filter?.Slug
        ? ['Filter ', { code: e.Filter.Slug }]
        : [`All ${plural(v.Of || 'Unit')}`];
      if (v.GroupBy) what.push(', grouped by ', { code: v.GroupBy });
      return item(`view:${v.ViewID}`, v.Slug, what, v.UpdatedAt);
    }),
    tags: simpleGroup('tags', totalOf('tags'), limited('tags'), tags, (e) => {
      const t = e.Tag;
      if (!t?.TagID) return undefined;
      const labels = labelsText(t.Labels);
      return item(
        `tag:${t.TagID}`,
        t.Slug,
        labels ? ['Labels ', { code: labels }] : ['No labels'],
        t.UpdatedAt ?? t.CreatedAt,
      );
    }),
    attributes: simpleGroup(
      'attributes',
      totalOf('attributes'),
      limited('attributes'),
      attributes,
      (e) => {
        const a = e.Attribute;
        if (!a?.AttributeID) return undefined;
        const what: RulePart[] = [{ code: a.DataType }];
        if (a.Description) what.push(` · ${a.Description}`);
        return item(`attribute:${a.AttributeID}`, a.Slug, what, a.UpdatedAt);
      },
    ),
    invocations: simpleGroup(
      'invocations',
      totalOf('invocations'),
      limited('invocations'),
      invocations,
      (e) => {
        const i = e.Invocation;
        if (!i?.InvocationID) return undefined;
        const fns = (i.FunctionInvocations ?? [])
          .map((f) => f.FunctionName)
          .filter(Boolean)
          .join(', ');
        return item(
          `invocation:${i.InvocationID}`,
          i.Slug,
          fns ? ['Runs ', { code: fns }] : ['No functions'],
          i.UpdatedAt,
        );
      },
    ),
    channels: simpleGroup(
      'channels',
      totalOf('channels'),
      limited('channels'),
      channels,
      (e) => {
        const c = e.Channel;
        if (!c?.ChannelID) return undefined;
        return item(`channel:${c.ChannelID}`, c.Slug, [subscriptionSummary(c)], c.UpdatedAt, {
          href: channelPath(spaceSlug, c.Slug),
        });
      },
    ),
    changeWorkflows: simpleGroup(
      'changeWorkflows',
      totalOf('changeWorkflows'),
      limited('changeWorkflows'),
      workflows,
      (e) => {
        const w = e.ChangeWorkflow;
        if (!w?.ChangeWorkflowID) return undefined;
        const stages = (w.Stages ?? []).map((s) => s.Name).join(', ');
        return item(
          `workflow:${w.ChangeWorkflowID}`,
          w.Slug,
          stages ? ['Stages ', { code: stages }] : ['No stages'],
          w.UpdatedAt,
          {
            href: `/change-workflows/${w.ChangeWorkflowID}`,
          },
        );
      },
    ),
    targets: simpleGroup('targets', totalOf('targets'), limited('targets'), targets, (e) => {
      const t = e.Target;
      if (!t?.TargetID) return undefined;
      const labels = labelsText(t.Labels);
      return item(
        `target:${t.TargetID}`,
        t.Slug,
        labels ? ['Labels ', { code: labels }] : ['No labels'],
        t.UpdatedAt,
        {
          href: `/targets?edit=${t.TargetID}`,
          mark: t.TargetID === space?.ReleaseTargetID ? 'Release Target' : undefined,
        },
      );
    }),
  };

  return {
    groups: listed.map((key) => (key === 'triggers' ? triggersGroup : others[key])),
    none,
    spaceSlugsPending: spacesRead.isFetching || selectedLoading,
  };
}
