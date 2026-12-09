// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Rules tab of the Space page, without React: which Triggers the tab lists and in what order,
 * which Units each Trigger gates or warns, how each Trigger stands with the Space's selector, the
 * groups the table shows and the find match.
 *
 * A failing Trigger is matched to its Units by the Trigger ID each Unit records for a gate
 * (`ValidationTriggerIDs`). A gate written before the IDs were recorded is matched by the Space
 * and Trigger slugs in its name, `<space>/<trigger>/<function>`.
 */
import { parseGateName } from '@/utility/name-format-functions';
import type { ExtendedSpaceRead, TriggerRead } from '@confighub/rtk-query';

/** The gate that is set while Triggers still run. No Trigger made it. */
const AWAITING_GATE = 'awaiting/triggers';

// ── The Units a Trigger gates or warns ──────────────────────────────────────

/** The fields of a Unit the match reads. */
export interface GatedUnitFields {
  UnitID?: string;
  Slug: string;
  ValidationErrors?: Record<string, boolean>;
  ValidationWarnings?: Record<string, boolean>;
  ValidationTriggerIDs?: Record<string, string>;
}

/** A Trigger as the match knows it: its ID, and the slugs a gate name holds. */
export interface TriggerNameKey {
  triggerId: string;
  slug: string;
  /** Undefined when the Space of the Trigger is not known. */
  spaceSlug?: string;
}

export interface FailingUnit {
  unitId: string;
  slug: string;
}

export interface TriggerFailures {
  /** The Units with a gate of the Trigger, in name order. */
  gated: FailingUnit[];
  /** The Units with a warning of the Trigger, in name order. */
  warned: FailingUnit[];
}

const NO_FAILURES: TriggerFailures = { gated: [], warned: [] };

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * The Trigger that made a gate: the ID the Unit records for the gate, or, for a gate with no
 * recorded ID, the Trigger whose Space and slug the gate name holds. `undefined` for the gate
 * that Triggers still run, and for a gate whose Trigger is not among `triggers`.
 */
export function triggerIdOfGate(
  gateName: string,
  recordedIds: Record<string, string> | undefined,
  triggers: readonly TriggerNameKey[],
): string | undefined {
  if (gateName === AWAITING_GATE) return undefined;
  const recorded = recordedIds?.[gateName];
  if (recorded) return recorded;
  const { spaceSlug, triggerSlug } = parseGateName(gateName);
  // A name without a Space slug names no single Trigger: slugs repeat between Spaces.
  if (!spaceSlug || !triggerSlug) return undefined;
  return triggers.find((t) => t.slug === triggerSlug && t.spaceSlug === spaceSlug)?.triggerId;
}

/** For each Trigger ID, the Units it gates and the Units it warns. A Unit is listed once per Trigger. */
export function failuresByTrigger(
  units: readonly GatedUnitFields[],
  triggers: readonly TriggerNameKey[],
): Map<string, TriggerFailures> {
  const gated = new Map<string, Map<string, FailingUnit>>();
  const warned = new Map<string, Map<string, FailingUnit>>();
  const add = (
    into: Map<string, Map<string, FailingUnit>>,
    triggerId: string,
    unit: FailingUnit,
  ) => {
    let byUnit = into.get(triggerId);
    if (!byUnit) {
      byUnit = new Map();
      into.set(triggerId, byUnit);
    }
    byUnit.set(unit.unitId, unit);
  };
  for (const unit of units) {
    if (!unit.UnitID) continue;
    const failing: FailingUnit = { unitId: unit.UnitID, slug: unit.Slug };
    for (const [gate, on] of Object.entries(unit.ValidationErrors ?? {})) {
      const triggerId = on
        ? triggerIdOfGate(gate, unit.ValidationTriggerIDs, triggers)
        : undefined;
      if (triggerId) add(gated, triggerId, failing);
    }
    for (const [gate, on] of Object.entries(unit.ValidationWarnings ?? {})) {
      const triggerId = on
        ? triggerIdOfGate(gate, unit.ValidationTriggerIDs, triggers)
        : undefined;
      if (triggerId) add(warned, triggerId, failing);
    }
  }
  const byName = (a: FailingUnit, b: FailingUnit) => collator.compare(a.slug, b.slug);
  const result = new Map<string, TriggerFailures>();
  for (const id of new Set([...gated.keys(), ...warned.keys()])) {
    result.set(id, {
      gated: [...(gated.get(id)?.values() ?? [])].sort(byName),
      warned: [...(warned.get(id)?.values() ?? [])].sort(byName),
    });
  }
  return result;
}

// ── How a Trigger stands with the Space ─────────────────────────────────────

/**
 * - `applied`: the Space lists it (TriggerIDs) and its selector still selects it.
 * - `notApplied`: the selector selects it, but the Space does not list it until the selector is
 *   saved or the Triggers are refreshed.
 * - `noLongerSelected`: the Space lists it, but its selector does not select it any more.
 * - `notSelected`: it is in the Space, and the Space's selector does not select it.
 *
 * The same rules as `useTriggerSelection`, which the Manage Triggers view uses.
 */
export type TriggerSelectionState =
  | 'applied'
  | 'notApplied'
  | 'noLongerSelected'
  | 'notSelected';

/**
 * The state of one Trigger. `selectedIds` is undefined while what the selector selects is not
 * known (loading or failed): a listed Trigger is then `applied`, and another has no state.
 */
export function triggerSelectionState(
  triggerId: string,
  appliedIds: ReadonlySet<string>,
  selectedIds: ReadonlySet<string> | undefined,
): TriggerSelectionState | undefined {
  const applied = appliedIds.has(triggerId);
  if (selectedIds === undefined) return applied ? 'applied' : undefined;
  const selected = selectedIds.has(triggerId);
  if (applied) return selected ? 'applied' : 'noLongerSelected';
  return selected ? 'notApplied' : 'notSelected';
}

// ── The Trigger rows ────────────────────────────────────────────────────────

/** The fields of a Trigger the rows read. */
export type RuleTriggerFields = Pick<
  TriggerRead,
  | 'TriggerID'
  | 'Slug'
  | 'DisplayName'
  | 'Description'
  | 'SpaceID'
  | 'FunctionName'
  | 'InvocationID'
  | 'Event'
  | 'Validating'
  | 'Warn'
  | 'Disabled'
  | 'UpdatedAt'
>;

/** What the Status column says about a Trigger, worst first. Undefined: nothing to say. */
export type TriggerRowStatus =
  | 'gated'
  | 'warning'
  | 'notApplied'
  | 'noLongerSelected'
  | 'notSelected'
  | 'disabled';

export interface TriggerRuleRow {
  trigger: RuleTriggerFields;
  triggerId: string;
  /** The Trigger resides in the Space the page shows. */
  inThisSpace: boolean;
  /** Undefined when the Space of the Trigger is not known, such as one the reader cannot see. */
  spaceSlug?: string;
  selection?: TriggerSelectionState;
  failures: TriggerFailures;
  status?: TriggerRowStatus;
}

export function triggerRowStatus(
  failures: TriggerFailures,
  selection: TriggerSelectionState | undefined,
  disabled: boolean,
): TriggerRowStatus | undefined {
  if (failures.gated.length > 0) return 'gated';
  if (failures.warned.length > 0) return 'warning';
  if (
    selection === 'notApplied' ||
    selection === 'noLongerSelected' ||
    selection === 'notSelected'
  ) {
    return selection;
  }
  return disabled ? 'disabled' : undefined;
}

/** Gated first, then Warning, then the rest; by name inside each. */
const failRank = (row: TriggerRuleRow) =>
  row.status === 'gated' ? 0 : row.status === 'warning' ? 1 : 2;

export const triggerRowName = (trigger: Pick<RuleTriggerFields, 'DisplayName' | 'Slug'>) =>
  trigger.DisplayName || trigger.Slug;

export function compareTriggerRows(a: TriggerRuleRow, b: TriggerRuleRow): number {
  return (
    failRank(a) - failRank(b) ||
    collator.compare(triggerRowName(a.trigger), triggerRowName(b.trigger)) ||
    collator.compare(a.trigger.Slug, b.trigger.Slug) ||
    collator.compare(a.spaceSlug ?? '', b.spaceSlug ?? '')
  );
}

export interface TriggerRowsInput {
  /** The Space the page shows. */
  spaceId: string;
  /** The Triggers that reside in the Space. */
  own: readonly RuleTriggerFields[];
  /** The Triggers the Space lists in TriggerIDs, as the Space's read includes them. */
  applied: readonly RuleTriggerFields[];
  /** The Space's TriggerIDs. */
  appliedIds: readonly string[];
  /**
   * The Triggers the Space's selector selects now; undefined while not known. With no selector,
   * a Space selects the Triggers in it.
   */
  selected: readonly RuleTriggerFields[] | undefined;
  /** The slug of each Space a Trigger resides in, where known. */
  spaceSlugById: ReadonlyMap<string, string>;
  /** The Units in the Space with a gate or a warning. */
  failingUnits: readonly GatedUnitFields[];
}

/**
 * One row per Trigger that resides in the Space, applies to it or is selected by it, failing
 * first. A Trigger in several of the lists is one row.
 */
export function triggerRuleRows(input: TriggerRowsInput): TriggerRuleRow[] {
  const byId = new Map<string, RuleTriggerFields>();
  for (const list of [input.applied, input.selected ?? [], input.own]) {
    for (const trigger of list) {
      if (trigger.TriggerID) byId.set(trigger.TriggerID, trigger);
    }
  }
  const appliedIds = new Set(input.appliedIds);
  const selectedIds = input.selected
    ? new Set(input.selected.map((t) => t.TriggerID).filter((id): id is string => !!id))
    : undefined;

  const keys: TriggerNameKey[] = [...byId.values()].map((t) => ({
    triggerId: t.TriggerID!,
    slug: t.Slug,
    spaceSlug: t.SpaceID ? input.spaceSlugById.get(t.SpaceID) : undefined,
  }));
  const failures = failuresByTrigger(input.failingUnits, keys);

  const rows = keys.map(({ triggerId, spaceSlug }): TriggerRuleRow => {
    const trigger = byId.get(triggerId)!;
    const selection = triggerSelectionState(triggerId, appliedIds, selectedIds);
    const failing = failures.get(triggerId) ?? NO_FAILURES;
    return {
      trigger,
      triggerId,
      inThisSpace: trigger.SpaceID === input.spaceId,
      spaceSlug,
      selection,
      failures: failing,
      status: triggerRowStatus(failing, selection, !!trigger.Disabled),
    };
  });
  return rows.sort(compareTriggerRows);
}

/** The Triggers group's count: "5 apply · 2 live here". */
export function triggerGroupCount(appliedCount: number, ownCount: number): string {
  const apply = appliedCount === 1 ? '1 applies' : `${appliedCount} apply`;
  const live = ownCount === 1 ? '1 lives here' : `${ownCount} live here`;
  return `${apply} · ${live}`;
}

/** What a Trigger does, in words: "vet-celexpr on Mutation · records gates". */
export function triggerDoes(
  trigger: Pick<RuleTriggerFields, 'FunctionName' | 'Event' | 'Validating' | 'Warn'>,
  invocationSlug?: string,
): { fn: string; rest: string } {
  const fn =
    trigger.FunctionName ||
    (invocationSlug ? `Invocation ${invocationSlug}` : 'an Invocation');
  let records = '';
  if (trigger.Validating) {
    if (trigger.Event === 'Release')
      records = trigger.Warn ? ' · warns on a Release' : ' · can refuse a Release';
    else records = trigger.Warn ? ' · records warnings' : ' · records gates';
  }
  return { fn, rest: ` on ${trigger.Event}${records}` };
}

// ── The findings ────────────────────────────────────────────────────────────

/** A gate or a warning a Trigger recorded on a Unit of the Space. */
export interface UnitFinding {
  unitId: string;
  unitSlug: string;
  need: 'gated' | 'warning';
  /** The gate's name as the Unit records it. */
  gate: string;
  /** The Trigger that recorded it, when the name or the record says which. */
  triggerId?: string;
}

/**
 * One finding per Unit and gate, the gates first, then the warnings, by Unit name. A Unit that
 * waits for its Triggers to run has no finding yet, so that gate is left out.
 */
export function unitFindings(
  units: readonly GatedUnitFields[],
  triggers: readonly TriggerNameKey[],
): UnitFinding[] {
  const out: UnitFinding[] = [];
  for (const unit of units) {
    if (!unit.UnitID) continue;
    const add = (need: UnitFinding['need'], gates: Record<string, boolean> | undefined) => {
      for (const [gate, on] of Object.entries(gates ?? {})) {
        if (!on || gate === AWAITING_GATE) continue;
        out.push({
          unitId: unit.UnitID!,
          unitSlug: unit.Slug,
          need,
          gate,
          triggerId: triggerIdOfGate(gate, unit.ValidationTriggerIDs, triggers),
        });
      }
    };
    add('gated', unit.ValidationErrors);
    add('warning', unit.ValidationWarnings);
  }
  const rank = (f: UnitFinding) => (f.need === 'gated' ? 0 : 1);
  return out.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      collator.compare(a.unitSlug, b.unitSlug) ||
      collator.compare(a.gate, b.gate),
  );
}

// ── The groups ──────────────────────────────────────────────────────────────

export type RuleGroupKey =
  | 'findings'
  | 'triggers'
  | 'deleteGates'
  | 'filters'
  | 'views'
  | 'tags'
  | 'attributes'
  | 'invocations'
  | 'channels'
  | 'changeWorkflows'
  | 'targets';

export interface RuleGroupDef {
  key: RuleGroupKey;
  label: string;
  /** How many the Space holds, from its summary; undefined when the read has no summary. */
  count: (space: ExtendedSpaceRead) => number | undefined;
}

const sumCounts = (counts: Record<string, number> | null | undefined): number | undefined =>
  counts === undefined
    ? undefined
    : Object.values(counts ?? {}).reduce((sum, n) => sum + n, 0);

/** The groups in table order: the Triggers and the rules beside them, then the rest of what a Space holds. */
export const RULE_GROUPS: readonly RuleGroupDef[] = [
  {
    key: 'findings',
    label: 'Findings',
    count: (s) =>
      s.GatedUnitCount === undefined && s.WarnedUnitCount === undefined
        ? undefined
        : (s.GatedUnitCount ?? 0) + (s.WarnedUnitCount ?? 0),
  },
  { key: 'triggers', label: 'Triggers', count: (s) => sumCounts(s.TriggerCountByEventType) },
  {
    key: 'deleteGates',
    label: 'Delete gates',
    count: (s) => Object.keys(s.Space?.DeleteGates ?? {}).length,
  },
  { key: 'filters', label: 'Filters', count: (s) => s.TotalFilterCount },
  { key: 'views', label: 'Views', count: (s) => s.TotalViewCount },
  { key: 'tags', label: 'Tags', count: (s) => s.TotalTagCount },
  { key: 'attributes', label: 'Attributes', count: (s) => s.TotalAttributeCount },
  { key: 'invocations', label: 'Invocations', count: (s) => s.TotalInvocationCount },
  { key: 'channels', label: 'Channels', count: (s) => s.TotalChannelCount },
  {
    key: 'changeWorkflows',
    label: 'ChangeWorkflows',
    count: (s) => s.TotalChangeWorkflowCount,
  },
  { key: 'targets', label: 'Targets', count: (s) => s.TotalTargetCount },
];

/** The groups of the Rules tab, which groups the tabs by content: every kind of rule but the delete gates, which Settings shows. */
export const RULES_TAB_GROUPS: readonly RuleGroupKey[] = [
  'triggers',
  'filters',
  'views',
  'tags',
  'attributes',
  'invocations',
  'channels',
  'changeWorkflows',
  'targets',
];

/**
 * The groups of the Govern tab, which groups the tabs by intent: what stops or shapes a change,
 * the gates and warnings the Triggers record first. Filters and Views are ways to look at the Units, on Configure; Tags mark history, on Release.
 */
export const GOVERN_TAB_GROUPS: readonly RuleGroupKey[] = [
  'findings',
  'triggers',
  'deleteGates',
  'changeWorkflows',
  'attributes',
  'invocations',
  'channels',
  'targets',
];

/**
 * Which of a tab's groups the table lists, in table order, and the names of those the Space
 * holds none of. Triggers are always listed, because Triggers of other Spaces can apply to a
 * Space with none of its own. A count that is not known is not zero: its group is listed.
 */
export function ruleGroupsOf(
  space: ExtendedSpaceRead,
  shown: readonly RuleGroupKey[] = RULES_TAB_GROUPS,
): {
  listed: RuleGroupKey[];
  none: string[];
} {
  const listed: RuleGroupKey[] = [];
  const none: string[] = [];
  for (const group of RULE_GROUPS) {
    if (!shown.includes(group.key)) continue;
    if (group.key === 'triggers' || group.count(space) !== 0) listed.push(group.key);
    else none.push(group.label);
  }
  return { listed, none };
}

// ── Find ────────────────────────────────────────────────────────────────────

/** Whether any of a row's texts holds the find text, case-blind. An empty find matches every row. */
export function matchesRuleFind(
  texts: readonly (string | undefined)[],
  find: string,
): boolean {
  const needle = find.trim().toLowerCase();
  if (!needle) return true;
  return texts.some((text) => !!text && text.toLowerCase().includes(needle));
}

/** "key=value, key=value" for a Labels map. */
export const labelsText = (labels: Record<string, string> | undefined): string =>
  Object.entries(labels ?? {})
    .map(([key, value]) => `${key}=${value}`)
    .join(', ');
