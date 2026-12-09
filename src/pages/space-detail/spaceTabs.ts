// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Space page's tabs and how the page address names them. The tabs come in two groupings,
 * which the reader picks with a toggle and the browser keeps:
 *
 * - Content, one tab for each kind of thing: Units, Changes, Rules, Settings.
 * - Intent, one tab for each job: Configure, Release, Changes, Govern, Settings.
 *
 * Each tab has a twin in the other grouping, on the same subject: Units and Configure, Rules and
 * Govern. Changes and Settings are in both. Release has no tab of its own by content: what ships
 * next is in Units, what shipped in Changes, so its twin is Changes. The address holds the tab's
 * name (`?tab=rules`), and opens the twin when it names a tab of the other grouping, so a link
 * made by a reader of either grouping, or by another page, opens the same subject for everyone. Links
 * made before the tabs had names hold a number, which still opens the tab it meant then: 0 the
 * Overview (now Units), 1 the Triggers (now Rules), 2 the Settings.
 */
import { SPACE_TRIGGER_VIEW_PARAM } from '@/utility/space-summary-counts';

export type TabGrouping = 'content' | 'intent';

export type ContentTab = 'units' | 'changes' | 'rules' | 'settings';
export type IntentTab = 'configure' | 'release' | 'changes' | 'govern' | 'settings';
export type SpaceTab = ContentTab | IntentTab;

export const TAB_GROUPINGS: ReadonlyArray<{ id: TabGrouping; label: string; hint: string }> = [
  {
    id: 'content',
    label: 'Content',
    hint: 'One tab for each kind of thing: Units, Changes, Rules, Settings',
  },
  {
    id: 'intent',
    label: 'Intent',
    hint: 'One tab for each job: Configure, Release, Changes, Govern, Settings',
  },
];

/** The grouping a reader who never picked one sees. */
export const DEFAULT_TAB_GROUPING: TabGrouping = 'content';

/** Where the browser keeps the reader's grouping. */
export const TAB_GROUPING_STORAGE_KEY = 'space-page:tab-grouping';

export const SPACE_TABS: Readonly<
  Record<TabGrouping, ReadonlyArray<{ id: SpaceTab; label: string }>>
> = {
  content: [
    { id: 'units', label: 'Units' },
    { id: 'changes', label: 'Changes' },
    { id: 'rules', label: 'Rules' },
    { id: 'settings', label: 'Settings' },
  ],
  intent: [
    { id: 'configure', label: 'Configure' },
    { id: 'release', label: 'Release' },
    { id: 'changes', label: 'Changes' },
    { id: 'govern', label: 'Govern' },
    { id: 'settings', label: 'Settings' },
  ],
};

export const SPACE_TAB_PARAM = 'tab';

/** The tab on the same subject in the other grouping. */
const TO_INTENT: Readonly<Record<ContentTab, IntentTab>> = {
  units: 'configure',
  changes: 'changes',
  rules: 'govern',
  settings: 'settings',
};
const TO_CONTENT: Readonly<Record<IntentTab, ContentTab>> = {
  configure: 'units',
  release: 'changes',
  changes: 'changes',
  govern: 'rules',
  settings: 'settings',
};

const LEGACY: Record<string, ContentTab> = { '0': 'units', '1': 'rules', '2': 'settings' };

const ALL_TABS: readonly string[] = [...Object.keys(TO_INTENT), ...Object.keys(TO_CONTENT)];
const isSpaceTab = (value: string): value is SpaceTab => ALL_TABS.includes(value);

/** A stored or typed grouping, or the default when it is not one. */
export function parseTabGrouping(value: unknown): TabGrouping {
  return value === 'content' || value === 'intent' ? value : DEFAULT_TAB_GROUPING;
}

/** The tab on the same subject in a grouping: the tab itself when it is already of that grouping. */
export function tabIn(tab: SpaceTab, grouping: TabGrouping): SpaceTab {
  if (SPACE_TABS[grouping].some((t) => t.id === tab)) return tab;
  if (grouping === 'content') return TO_CONTENT[tab as IntentTab] ?? SPACE_TABS.content[0].id;
  return TO_INTENT[tab as ContentTab] ?? SPACE_TABS.intent[0].id;
}

/**
 * The tab the address opens in a grouping: the tab it names, or that tab's twin when it names
 * one of the other grouping. The first tab when it names none or one that does not exist.
 */
export function parseSpaceTab(
  params: URLSearchParams,
  grouping: TabGrouping = DEFAULT_TAB_GROUPING,
): SpaceTab {
  const value = params.get(SPACE_TAB_PARAM) ?? '';
  const named = isSpaceTab(value) ? value : LEGACY[value];
  return named ? tabIn(named, grouping) : SPACE_TABS[grouping][0].id;
}

/** The tab of a grouping that lists the Units, which the verdict's filters open. */
export const unitsTabOf = (grouping: TabGrouping): SpaceTab => tabIn('units', grouping);

/** The tab of a grouping that holds the Triggers and, behind "Manage Triggers", their full table. */
export const triggersTabOf = (grouping: TabGrouping): SpaceTab => tabIn('rules', grouping);

/** Whether the tab holds the Triggers. */
export const isTriggersTab = (tab: SpaceTab) => tab === 'rules' || tab === 'govern';

/**
 * Which Triggers the full Trigger table lists, or undefined for the Rules or Govern table. The
 * full table keeps today's selection, bulk edit and delete; `space` lists the Triggers that reside
 * in the Space, `applied` those that apply to its Units from any Space.
 */
export type TriggerManageView = 'space' | 'applied';

export function parseTriggerManageView(
  params: URLSearchParams,
): TriggerManageView | undefined {
  const value = params.get(SPACE_TRIGGER_VIEW_PARAM);
  if (value === 'applied') return 'applied';
  if (value === 'space') return 'space';
  return undefined;
}

/** The address with this tab open; leaves the other parameters as they are, except a stale Trigger view. */
export function withSpaceTab(params: URLSearchParams, tab: SpaceTab): URLSearchParams {
  const next = new URLSearchParams(params);
  next.set(SPACE_TAB_PARAM, tab);
  if (!isTriggersTab(tab)) next.delete(SPACE_TRIGGER_VIEW_PARAM);
  return next;
}
