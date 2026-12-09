// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { expect, test } from '@playwright/test';

import {
  GOVERN_TAB_GROUPS,
  type GatedUnitFields,
  type RuleTriggerFields,
  failuresByTrigger,
  matchesRuleFind,
  ruleGroupsOf,
  triggerDoes,
  triggerGroupCount,
  triggerIdOfGate,
  triggerRuleRows,
  triggerSelectionState,
  unitFindings,
} from '../src/pages/space-detail/model/spaceRules';

const HERE = 'space-here';
const POLICIES = 'space-policies';
const slugs = new Map([
  [HERE, 'checkout-prod1'],
  [POLICIES, 'platform-policies'],
]);

const trigger = (
  id: string,
  slug: string,
  spaceId: string,
  extra: Partial<RuleTriggerFields> = {},
): RuleTriggerFields => ({
  TriggerID: id,
  Slug: slug,
  SpaceID: spaceId,
  FunctionName: 'vet-celexpr',
  Event: 'Mutation',
  Validating: true,
  ...extra,
});

const unit = (
  id: string,
  slug: string,
  extra: Partial<GatedUnitFields> = {},
): GatedUnitFields => ({
  UnitID: id,
  Slug: slug,
  ...extra,
});

test.describe('the Units a Trigger gates or warns', () => {
  const keys = [
    { triggerId: 't-limits', slug: 'require-limits', spaceSlug: 'platform-policies' },
    { triggerId: 't-digest', slug: 'prefer-digest', spaceSlug: 'platform-policies' },
    { triggerId: 't-local', slug: 'require-limits', spaceSlug: 'checkout-prod1' },
  ];

  test('a gate is matched by the Trigger ID the Unit records for it', () => {
    // The gate name holds the slugs from when it was written; the Trigger was renamed since.
    const id = triggerIdOfGate(
      'platform-policies/old-name/vet-celexpr',
      { 'platform-policies/old-name/vet-celexpr': 't-limits' },
      keys,
    );
    expect(id).toBe('t-limits');
  });

  test('a gate with no recorded ID is matched by its Space and Trigger slugs', () => {
    expect(triggerIdOfGate('checkout-prod1/require-limits/vet-celexpr', undefined, keys)).toBe(
      't-local',
    );
    expect(triggerIdOfGate('platform-policies/require-limits/vet-celexpr:2', {}, keys)).toBe(
      't-limits',
    );
  });

  test('the awaiting gate, a name without a Space and an unknown Trigger match nothing', () => {
    expect(triggerIdOfGate('awaiting/triggers', undefined, keys)).toBeUndefined();
    expect(triggerIdOfGate('require-limits/vet-celexpr', undefined, keys)).toBeUndefined();
    expect(
      triggerIdOfGate('platform-policies/gone/vet-celexpr', undefined, keys),
    ).toBeUndefined();
  });

  test('each Trigger gets its gated and warned Units once, in name order', () => {
    const failures = failuresByTrigger(
      [
        unit('u-worker', 'worker', {
          ValidationErrors: {
            'platform-policies/require-limits/vet-celexpr': true,
            'platform-policies/require-limits/vet-celexpr:2': true,
          },
          ValidationTriggerIDs: {
            'platform-policies/require-limits/vet-celexpr': 't-limits',
            'platform-policies/require-limits/vet-celexpr:2': 't-limits',
          },
        }),
        unit('u-api', 'api', {
          ValidationErrors: {
            'platform-policies/require-limits/vet-celexpr': true,
            'awaiting/triggers': true,
          },
          ValidationWarnings: { 'platform-policies/prefer-digest/vet-celexpr': true },
        }),
        unit('u-off', 'off', {
          ValidationErrors: { 'platform-policies/require-limits/vet-celexpr': false },
        }),
      ],
      keys,
    );
    expect(failures.get('t-limits')).toEqual({
      gated: [
        { unitId: 'u-api', slug: 'api' },
        { unitId: 'u-worker', slug: 'worker' },
      ],
      warned: [],
    });
    expect(failures.get('t-digest')).toEqual({
      gated: [],
      warned: [{ unitId: 'u-api', slug: 'api' }],
    });
    expect(failures.has('t-local')).toBe(false);
  });
});

test.describe('how a Trigger stands with the Space', () => {
  const applied = new Set(['a', 'b']);
  const selected = new Set(['a', 'c']);

  test('the same four states as the Manage Triggers view', () => {
    expect(triggerSelectionState('a', applied, selected)).toBe('applied');
    expect(triggerSelectionState('b', applied, selected)).toBe('noLongerSelected');
    expect(triggerSelectionState('c', applied, selected)).toBe('notApplied');
    expect(triggerSelectionState('d', applied, selected)).toBe('notSelected');
  });

  test('while the selection is not known, nothing is claimed but what the Space lists', () => {
    expect(triggerSelectionState('b', applied, undefined)).toBe('applied');
    expect(triggerSelectionState('d', applied, undefined)).toBeUndefined();
  });
});

test.describe('the Trigger rows', () => {
  const limits = trigger('t-limits', 'require-limits', POLICIES, {
    DisplayName: 'Containers set memory limits',
  });
  const digest = trigger('t-digest', 'prefer-digest', POLICIES, {
    DisplayName: 'Images use a digest',
    Warn: true,
  });
  const schema = trigger('t-schema', 'checkout-schema', HERE, {
    DisplayName: 'Checkout config schema',
  });
  const latest = trigger('t-latest', 'no-latest-tag', POLICIES, {
    DisplayName: 'No :latest image tags',
  });
  const draft = trigger('t-draft', 'draft-rule', HERE, { DisplayName: 'A draft rule' });
  const fresh = trigger('t-fresh', 'fresh-rule', POLICIES, { DisplayName: 'Fresh rule' });
  const off = trigger('t-off', 'disabled-rule', HERE, {
    DisplayName: 'Banned registries',
    Disabled: true,
  });

  const rows = triggerRuleRows({
    spaceId: HERE,
    own: [schema, draft, off],
    applied: [limits, digest, schema, latest, off],
    appliedIds: ['t-limits', 't-digest', 't-schema', 't-latest', 't-off'],
    selected: [limits, digest, schema, fresh, off],
    spaceSlugById: slugs,
    failingUnits: [
      unit('u-api', 'api', {
        ValidationErrors: { 'platform-policies/require-limits/vet-celexpr': true },
        ValidationTriggerIDs: { 'platform-policies/require-limits/vet-celexpr': 't-limits' },
      }),
      unit('u-worker', 'worker', {
        ValidationWarnings: { 'platform-policies/prefer-digest/vet-celexpr': true },
      }),
    ],
  });

  test('one row per Trigger, failing first, then by name', () => {
    expect(rows.map((r) => r.trigger.Slug)).toEqual([
      'require-limits',
      'prefer-digest',
      'draft-rule',
      'disabled-rule',
      'checkout-schema',
      'fresh-rule',
      'no-latest-tag',
    ]);
  });

  test('each row says where the Trigger lives and how it stands', () => {
    const bySlug = new Map(rows.map((r) => [r.trigger.Slug, r]));
    expect(bySlug.get('require-limits')).toMatchObject({
      inThisSpace: false,
      spaceSlug: 'platform-policies',
      status: 'gated',
    });
    expect(bySlug.get('require-limits')?.failures.gated.map((u) => u.slug)).toEqual(['api']);
    expect(bySlug.get('prefer-digest')).toMatchObject({ status: 'warning' });
    expect(bySlug.get('prefer-digest')?.failures.warned.map((u) => u.slug)).toEqual([
      'worker',
    ]);
    expect(bySlug.get('checkout-schema')).toMatchObject({
      inThisSpace: true,
      selection: 'applied',
      status: undefined,
    });
    expect(bySlug.get('no-latest-tag')).toMatchObject({
      selection: 'noLongerSelected',
      status: 'noLongerSelected',
    });
    expect(bySlug.get('fresh-rule')).toMatchObject({
      selection: 'notApplied',
      status: 'notApplied',
    });
    expect(bySlug.get('draft-rule')).toMatchObject({
      selection: 'notSelected',
      status: 'notSelected',
    });
    expect(bySlug.get('disabled-rule')).toMatchObject({
      selection: 'applied',
      status: 'disabled',
    });
  });

  test('a Trigger in a Space the reader cannot see has no Space slug', () => {
    const [row] = triggerRuleRows({
      spaceId: HERE,
      own: [],
      applied: [trigger('t-x', 'hidden-rule', 'space-unseen')],
      appliedIds: ['t-x'],
      selected: undefined,
      spaceSlugById: slugs,
      failingUnits: [],
    });
    expect(row).toMatchObject({
      inThisSpace: false,
      spaceSlug: undefined,
      selection: 'applied',
      status: undefined,
    });
  });
});

test.describe('the words of the Triggers group', () => {
  test('the count', () => {
    expect(triggerGroupCount(5, 2)).toBe('5 apply · 2 live here');
    expect(triggerGroupCount(1, 1)).toBe('1 applies · 1 lives here');
    expect(triggerGroupCount(0, 0)).toBe('0 apply · 0 live here');
  });

  test('what a Trigger does', () => {
    expect(
      triggerDoes({ FunctionName: 'vet-celexpr', Event: 'Mutation', Validating: true }),
    ).toEqual({
      fn: 'vet-celexpr',
      rest: ' on Mutation · records gates',
    });
    expect(
      triggerDoes({
        FunctionName: 'vet-celexpr',
        Event: 'Mutation',
        Validating: true,
        Warn: true,
      }).rest,
    ).toBe(' on Mutation · records warnings');
    expect(
      triggerDoes({ FunctionName: 'set-label', Event: 'PostClone', Validating: false }).rest,
    ).toBe(' on PostClone');
    expect(triggerDoes({ Event: 'Release', Validating: true }, 'release-checks')).toEqual({
      fn: 'Invocation release-checks',
      rest: ' on Release · can refuse a Release',
    });
  });
});

test.describe('the groups and the find', () => {
  test('a group with none is named on the last line; an unknown count is listed', () => {
    const { listed, none } = ruleGroupsOf({
      TriggerCountByEventType: {},
      TotalFilterCount: 1,
      TotalViewCount: 2,
      TotalTagCount: 3,
      TotalAttributeCount: 0,
      TotalInvocationCount: 0,
      TotalChannelCount: 0,
      TotalChangeWorkflowCount: 0,
      TotalTargetCount: undefined,
    });
    expect(listed).toEqual(['triggers', 'filters', 'views', 'tags', 'targets']);
    expect(none).toEqual(['Attributes', 'Invocations', 'Channels', 'ChangeWorkflows']);
  });

  test('Govern lists what stops or shapes a change: no Filters, Views or Tags, and the delete gates', () => {
    const space = {
      Space: { DeleteGates: { 'retail-prod-lock': true } },
      TriggerCountByEventType: {},
      TotalFilterCount: 1,
      TotalViewCount: 2,
      TotalTagCount: 3,
      TotalAttributeCount: 0,
      TotalInvocationCount: 0,
      TotalChannelCount: 0,
      TotalChangeWorkflowCount: 1,
      TotalTargetCount: 2,
    } as unknown as Parameters<typeof ruleGroupsOf>[0];
    const govern = ruleGroupsOf(space, GOVERN_TAB_GROUPS);
    // The summary was read without counts of failing Units, so Findings is listed.
    expect(govern.listed).toEqual([
      'findings',
      'triggers',
      'deleteGates',
      'changeWorkflows',
      'targets',
    ]);
    expect(govern.none).toEqual(['Attributes', 'Invocations', 'Channels']);
    // The Rules tab keeps its groups; Settings shows the delete gates.
    expect(ruleGroupsOf(space).listed).toEqual([
      'triggers',
      'filters',
      'views',
      'tags',
      'changeWorkflows',
      'targets',
    ]);
    expect(
      ruleGroupsOf({ ...space, Space: {} } as typeof space, GOVERN_TAB_GROUPS).none,
    ).toContain('Delete gates');
  });

  test('the find matches any text of a row, case-blind', () => {
    expect(matchesRuleFind(['Containers set memory limits', 'require-limits'], 'MEMORY')).toBe(
      true,
    );
    expect(matchesRuleFind(['Containers set memory limits', undefined], ' limits ')).toBe(
      true,
    );
    expect(matchesRuleFind(['by-kind'], 'digest')).toBe(false);
    expect(matchesRuleFind([], '  ')).toBe(true);
  });
});

test.describe('the findings', () => {
  const TRIGGERS = [
    { triggerId: 't-limits', slug: 'require-limits', spaceSlug: 'platform-policies' },
    { triggerId: 't-replicas', slug: 'replicas-advice', spaceSlug: 'checkout-prod1' },
  ];

  test('one per Unit and gate, the gates first, by Unit name, each with its Trigger', () => {
    const findings = unitFindings(
      [
        {
          UnitID: 'u-worker',
          Slug: 'worker',
          ValidationWarnings: { 'checkout-prod1/replicas-advice/cel-validate': true },
        },
        {
          UnitID: 'u-api',
          Slug: 'api',
          ValidationErrors: { 'platform-policies/require-limits/vet-celexpr': true },
          ValidationWarnings: { 'checkout-prod1/replicas-advice/cel-validate': true },
        },
        {
          UnitID: 'u-hpa',
          Slug: 'hpa',
          ValidationErrors: { 'platform-policies/require-limits/vet-celexpr': true },
        },
      ],
      TRIGGERS,
    );
    expect(findings.map((f) => `${f.need} ${f.unitSlug} ${f.triggerId}`)).toEqual([
      'gated api t-limits',
      'gated hpa t-limits',
      'warning api t-replicas',
      'warning worker t-replicas',
    ]);
  });

  test('a gate that waits for the Triggers, or is off, is not a finding; an unknown Trigger keeps its gate name', () => {
    const findings = unitFindings(
      [
        {
          UnitID: 'u-new',
          Slug: 'new',
          ValidationErrors: { 'awaiting/triggers': true, 'platform-policies/gone/vet': true },
          ValidationWarnings: { 'checkout-prod1/replicas-advice/cel-validate': false },
        },
      ],
      TRIGGERS,
    );
    expect(findings).toEqual([
      {
        unitId: 'u-new',
        unitSlug: 'new',
        need: 'gated',
        gate: 'platform-policies/gone/vet',
        triggerId: undefined,
      },
    ]);
  });
});
