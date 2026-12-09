// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// The Space page's tabs in its address: named tabs, the numbered links made before the tabs had
// names, the Rules tab's full Trigger table, and the two groupings of the tabs, by content and by
// intent, with the twin of each tab. No page and no server.
import { expect, test } from '@playwright/test';

import {
  SPACE_TABS,
  parseSpaceTab,
  parseTabGrouping,
  parseTriggerManageView,
  tabIn,
  triggersTabOf,
  unitsTabOf,
  withSpaceTab,
} from '../src/pages/space-detail/spaceTabs';
import { spaceTriggerEditHref, spaceTriggersHref } from '../src/utility/space-summary-counts';

const params = (search: string) => new URLSearchParams(search);

test('a named tab opens that tab', () => {
  expect(parseSpaceTab(params('tab=units'))).toBe('units');
  expect(parseSpaceTab(params('tab=changes'))).toBe('changes');
  expect(parseSpaceTab(params('tab=rules'))).toBe('rules');
  expect(parseSpaceTab(params('tab=settings'))).toBe('settings');
});

test('no tab, or a tab that does not exist, opens Units', () => {
  expect(parseSpaceTab(params(''))).toBe('units');
  expect(parseSpaceTab(params('tab=overview'))).toBe('units');
  expect(parseSpaceTab(params('tab=9'))).toBe('units');
});

test('a numbered link opens the tab it meant before the tabs had names', () => {
  expect(parseSpaceTab(params('tab=0'))).toBe('units');
  expect(parseSpaceTab(params('tab=1&edit=t1'))).toBe('rules');
  expect(parseSpaceTab(params('tab=1&triggers=applied'))).toBe('rules');
  expect(parseSpaceTab(params('tab=2'))).toBe('settings');
});

test('the Trigger view parameter opens the full Trigger table', () => {
  expect(parseTriggerManageView(params('tab=rules'))).toBeUndefined();
  expect(parseTriggerManageView(params('tab=rules&triggers=space'))).toBe('space');
  expect(parseTriggerManageView(params('tab=1&triggers=applied'))).toBe('applied');
  expect(parseTriggerManageView(params('tab=rules&triggers=other'))).toBeUndefined();
});

test('another tab drops the Trigger view and keeps the rest', () => {
  const next = withSpaceTab(params('tab=rules&triggers=applied&need=gated'), 'units');
  expect(next.get('tab')).toBe('units');
  expect(next.get('triggers')).toBeNull();
  expect(next.get('need')).toBe('gated');
  expect(withSpaceTab(params('tab=units'), 'rules').get('tab')).toBe('rules');
});

test('the Trigger links name the Rules tab', () => {
  expect(spaceTriggersHref('s1')).toBe('/spaces/s1?tab=rules&triggers=space');
  expect(spaceTriggersHref('s1', 'applied')).toBe('/spaces/s1?tab=rules&triggers=applied');
  expect(spaceTriggerEditHref('s1', 't1')).toBe('/spaces/s1?tab=rules&edit=t1');
  for (const href of [spaceTriggersHref('s1'), spaceTriggerEditHref('s1', 't1')]) {
    expect(parseSpaceTab(new URL(href, 'http://x').searchParams)).toBe('rules');
  }
});

test('each tab has a twin on the same subject in the other grouping', () => {
  expect(SPACE_TABS.intent.map((t) => t.label)).toEqual([
    'Configure',
    'Release',
    'Changes',
    'Govern',
    'Settings',
  ]);
  expect(tabIn('units', 'intent')).toBe('configure');
  // Changes is in both groupings; Release has no tab by content, and opens Changes.
  expect(tabIn('changes', 'intent')).toBe('changes');
  expect(tabIn('rules', 'intent')).toBe('govern');
  expect(tabIn('settings', 'intent')).toBe('settings');
  expect(tabIn('configure', 'content')).toBe('units');
  expect(tabIn('release', 'content')).toBe('changes');
  expect(tabIn('govern', 'content')).toBe('rules');
  for (const grouping of ['content', 'intent'] as const) {
    for (const t of SPACE_TABS[grouping]) expect(tabIn(t.id, grouping)).toBe(t.id);
  }
});

test('a link to a tab of the other grouping opens its twin', () => {
  expect(parseSpaceTab(params('tab=rules&triggers=applied'), 'intent')).toBe('govern');
  expect(parseSpaceTab(params('tab=units&need=gated'), 'intent')).toBe('configure');
  expect(parseSpaceTab(params('tab=changes'), 'intent')).toBe('changes');
  expect(parseSpaceTab(params('tab=release'), 'content')).toBe('changes');
  expect(parseSpaceTab(params('tab=govern'), 'content')).toBe('rules');
  expect(parseSpaceTab(params('tab=configure'), 'content')).toBe('units');
  expect(parseSpaceTab(params('tab=release'), 'intent')).toBe('release');
});

test('by intent, no tab opens Configure and a numbered link opens the twin of the tab it meant', () => {
  expect(parseSpaceTab(params(''), 'intent')).toBe('configure');
  expect(parseSpaceTab(params('tab=overview'), 'intent')).toBe('configure');
  expect(parseSpaceTab(params('tab=0'), 'intent')).toBe('configure');
  expect(parseSpaceTab(params('tab=1&edit=t1'), 'intent')).toBe('govern');
  expect(parseSpaceTab(params('tab=2'), 'intent')).toBe('settings');
});

test('the Units and the Triggers have a tab in each grouping', () => {
  expect(unitsTabOf('content')).toBe('units');
  expect(unitsTabOf('intent')).toBe('configure');
  expect(triggersTabOf('content')).toBe('rules');
  expect(triggersTabOf('intent')).toBe('govern');
});

test('Govern keeps the Trigger view, as Rules does', () => {
  expect(withSpaceTab(params('tab=rules&triggers=applied'), 'govern').get('triggers')).toBe(
    'applied',
  );
  expect(
    withSpaceTab(params('tab=govern&triggers=space'), 'release').get('triggers'),
  ).toBeNull();
  expect(parseTriggerManageView(params('tab=govern&triggers=space'))).toBe('space');
});

test('a stored grouping that is not one is read as Content', () => {
  expect(parseTabGrouping('intent')).toBe('intent');
  expect(parseTabGrouping('content')).toBe('content');
  expect(parseTabGrouping('role')).toBe('content');
  expect(parseTabGrouping(undefined)).toBe('content');
  expect(parseTabGrouping(3)).toBe('content');
});
