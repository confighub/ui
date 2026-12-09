// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Space page's Changes tab: one history of the Space, newest first, merged from four lists
 * that the server pages one at a time:
 *  - promotions: the Space's Revisions that a ChangeOrder names, one row per ChangeOrder;
 *  - revisions: the Space's other Revisions, one row each;
 *  - the Space's Releases, and its ChangeSets.
 *
 * ⚠️ THE MERGE IS TRUE ONLY DOWN TO ITS HORIZON. Each list is read newest first, a page at a
 * time, so a list with more pages can hold rows older than its oldest row read, but none newer.
 * The rows strictly newer than the oldest row read of every list that has more pages are
 * complete. The others are held back until "Show older" reads further. A row AT the horizon is
 * held back too: rows written in one transaction share a time, and the next page can hold more of
 * them. A filter reads only its own list, so its horizon is that list's alone.
 *
 * Pure (no React, no MUI), so `tests/space-changes.pure.spec.ts` checks it without a page.
 */
import { changeOrderPath } from '@/pages/change-orders/changeOrderAddress';
import {
  type HistoryPerson,
  type HistoryUser,
  resolvePerson,
} from '@/pages/change-orders/changeOrderHistory';
import { changeSetPath } from '@/pages/change-sets/changeSetAddress';
import { unitRevisionHref } from '@/pages/unit-detail/unitDetailHrefs';
import { AUTOMATED_USER_ID } from '@/pages/x/apps/appTypes';
import { runningReleases } from '@/pages/x/apps/liveStatus';
import type {
  ChangeOrderRead,
  ExtendedChangeSetRead,
  ExtendedReleaseRead,
  ExtendedRevisionRead,
} from '@confighub/rtk-query';

/** Rows each list reads per request. */
export const CHANGES_PAGE_SIZE = 50;

/** The lists the history is merged from. */
export type ChangeSource = 'promotions' | 'revisions' | 'releases' | 'changeSets';
export const CHANGE_SOURCES: readonly ChangeSource[] = [
  'promotions',
  'revisions',
  'releases',
  'changeSets',
];

/** What the history shows. The value is the URL's. */
export type ChangesFilter = 'all' | 'changeorders' | 'releases' | 'changesets' | 'revisions';
export const CHANGES_FILTERS: ReadonlyArray<{ value: ChangesFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'changeorders', label: 'ChangeOrders' },
  { value: 'releases', label: 'Releases' },
  { value: 'changesets', label: 'ChangeSets' },
  { value: 'revisions', label: 'Revisions' },
];

/** The lists each filter shows, and so the only ones it reads further. */
export const FILTER_SOURCES: Record<ChangesFilter, readonly ChangeSource[]> = {
  all: CHANGE_SOURCES,
  changeorders: ['promotions'],
  releases: ['releases'],
  changesets: ['changeSets'],
  revisions: ['revisions'],
};

/**
 * The lists a set of offered filters reads. All reads the lists of the other filters offered with
 * it, or every list when it is offered alone.
 */
export function sourcesOf(filters: readonly ChangesFilter[]): Set<ChangeSource> {
  const named = filters.filter((f) => f !== 'all');
  return new Set(
    (named.length > 0 ? named : ['all' as const]).flatMap((f) => FILTER_SOURCES[f]),
  );
}

/** The filter a URL value names. Any other value is All. */
export function parseChangesFilter(value: string | null | undefined): ChangesFilter {
  return CHANGES_FILTERS.find((f) => f.value === value?.toLowerCase())?.value ?? 'all';
}

export type ChangeKind = 'ChangeOrder' | 'Revision' | 'Release' | 'ChangeSet';

/** A state word, only where one matters. The colour repeats the word. */
export type ChangeStatusWord = 'In progress' | 'Open' | 'Live';
export type ChangeStatus =
  | { kind: 'word'; word: ChangeStatusWord; tone: 'progress' | 'ok' }
  /** The ChangeOrder's State is still being read. */
  | { kind: 'reading' }
  /** The ChangeOrder's State could not be read. */
  | { kind: 'unknown' };

/** Said where a change has no description. */
export const NO_DESCRIPTION = 'No change description';

/** One row of the history. */
export interface SpaceChange {
  /** Unique in the history: the kind and the entity's id. */
  key: string;
  kind: ChangeKind;
  /** When it happened: the row's CreatedAt, or for a ChangeOrder that of its newest Revision here. */
  at: string;
  name: string;
  /** The name is a Unit's slug, set in mono; otherwise it is an entity's name. */
  nameIsSlug: boolean;
  /** Said after the name, quieter: "promoted here", "revision 12". Empty for none. */
  verb: string;
  href?: string;
  /** The Units it changed, by slug, in name order. */
  units: string[];
  /** What changed. Empty when nothing says; the row then says NO_DESCRIPTION. */
  detail: string;
  /** Said after the detail, quieter: "in ChangeSet hpa headroom". Empty for none. */
  note: string;
  by: HistoryPerson;
  status?: ChangeStatus;
}

/** One list as read so far. */
export interface ChangeList<T> {
  /** The rows of every page read, in the server's order: newest first. */
  rows: readonly T[];
  /** The server has rows after these. */
  more: boolean;
}

/** A read of entities by their ids. */
export interface ByIdRead<T> {
  byId: ReadonlyMap<string, T>;
  /** The read is under way, so an id it has not answered for may still come. */
  pending: boolean;
  failed: boolean;
}

export interface SpaceChangesInput {
  space: { SpaceID: string; Slug: string; ReleaseTargetID?: string };
  /** The page that lists the Space's Releases. A Release row leads there: no page shows one Release. */
  releasesHref: string;
  promotions: ChangeList<ExtendedRevisionRead>;
  revisions: ChangeList<ExtendedRevisionRead>;
  releases: ChangeList<ExtendedReleaseRead>;
  changeSets: ChangeList<ExtendedChangeSetRead>;
  /** The ChangeOrders the promotions name, read on their own: only a ChangeOrder read derives its State. */
  changeOrders: ByIdRead<ChangeOrderRead>;
  /** The Users who made the ChangeSets: a ChangeSet list cannot include them. */
  changeSetUsers: ByIdRead<HistoryUser>;
  filter: ChangesFilter;
}

export interface SpaceChanges {
  /** What the lists read so far say for certain, for the filter, newest first. */
  changes: SpaceChange[];
  /** Older changes may exist: rows held back, or pages not read yet. */
  hasOlder: boolean;
  /** The lists that "Show older" reads one more page of. */
  readMore: ChangeSource[];
}

/** Parsed, since fractional seconds vary in length and so do not compare as text. */
const timeOf = (at: string | undefined): number => Date.parse(at ?? '') || 0;

const revisionAt = (row: ExtendedRevisionRead) => row.Revision?.CreatedAt;
const releaseAt = (row: ExtendedReleaseRead) => row.Release?.CreatedAt;
const changeSetAt = (row: ExtendedChangeSetRead) => row.ChangeSet?.CreatedAt;

/** A list's row times, newest first, and whether it has more. */
export interface ListTimes {
  times: readonly number[];
  more: boolean;
}

const oldestOf = (list: ListTimes): number =>
  list.times.reduce((oldest, time) => Math.min(oldest, time), Infinity);

/**
 * The time at and under which the merge of these lists can miss a row: the newest of the oldest
 * rows read of the lists with more. -Infinity when every list is read to its end. A list with
 * more and no row read (a page can be empty and still be followed by more) holds back everything.
 */
export function changesHorizon(lists: readonly ListTimes[]): number {
  let horizon = -Infinity;
  for (const list of lists) {
    if (list.more) horizon = Math.max(horizon, oldestOf(list));
  }
  return horizon;
}

/**
 * The lists to read one more page of, so that "Show older" shows about a page more: each list that
 * holds the horizon, and each other list with more that holds back less than a page.
 */
export function listsToReadMore(
  lists: Readonly<Record<ChangeSource, ListTimes>>,
  sources: readonly ChangeSource[],
): ChangeSource[] {
  const horizon = changesHorizon(sources.map((source) => lists[source]));
  return sources.filter((source) => {
    const list = lists[source];
    if (!list.more) return false;
    if (oldestOf(list) >= horizon) return true;
    return list.times.filter((time) => time <= horizon).length < CHANGES_PAGE_SIZE;
  });
}

const sortedUnique = (ids: Iterable<string | undefined>): string[] =>
  Array.from(new Set([...ids].filter((id): id is string => !!id))).sort();

/** The ChangeOrders the promotions read so far name, for the read of their State. */
export function changeOrderIdsOf(rows: readonly ExtendedRevisionRead[]): string[] {
  return sortedUnique(rows.flatMap((row) => Object.keys(row.Revision?.ChangeOrders ?? {})));
}

/** The Users who made the ChangeSets read so far, Automation left out, for one read by id. */
export function changeSetUserIdsOf(rows: readonly ExtendedChangeSetRead[]): string[] {
  return sortedUnique(
    rows.map((row) => row.ChangeSet?.UserID).filter((id) => id !== AUTOMATED_USER_ID),
  );
}

/** The Users the lists include, and those read for the ChangeSets. */
function usersOf(input: SpaceChangesInput): Map<string, HistoryUser> {
  const users = new Map<string, HistoryUser>(input.changeSetUsers.byId);
  const add = (user: HistoryUser | undefined) => {
    if (user?.UserID) users.set(user.UserID, user);
  };
  input.promotions.rows.forEach((row) => add(row.User));
  input.revisions.rows.forEach((row) => add(row.User));
  input.releases.rows.forEach((row) => add(row.User));
  return users;
}

const nameOf = (entity: { DisplayName?: string; Slug: string }) =>
  entity.DisplayName?.trim() || entity.Slug;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One row per ChangeOrder, from the promotions shown: the Units its Revisions here changed. */
function changeOrderChanges(
  rows: readonly ExtendedRevisionRead[],
  input: SpaceChangesInput,
  users: ReadonlyMap<string, HistoryUser>,
): SpaceChange[] {
  const groups = new Map<
    string,
    { newest: ExtendedRevisionRead; time: number; units: Set<string>; named?: ChangeOrderRead }
  >();
  for (const row of rows) {
    const revision = row.Revision;
    if (!revision) continue;
    const time = timeOf(revision.CreatedAt);
    for (const id of Object.keys(revision.ChangeOrders ?? {})) {
      let group = groups.get(id);
      if (!group) {
        group = { newest: row, time, units: new Set() };
        groups.set(id, group);
      } else if (time > group.time) {
        group.newest = row;
        group.time = time;
      }
      if (revision.UnitSlug) group.units.add(revision.UnitSlug);
      group.named ??= row.ChangeOrders?.find((order) => order.ChangeOrderID === id);
    }
  }

  const { changeOrders, space } = input;
  return [...groups].map(([id, group]): SpaceChange => {
    const read = changeOrders.byId.get(id);
    // The read derives State; the Revision's own copy names the ChangeOrder before it arrives.
    const order = read ?? group.named;
    const revision = group.newest.Revision;
    let status: ChangeStatus | undefined;
    if (read) {
      status =
        read.State === 'New' || read.State === 'InProgress'
          ? { kind: 'word', word: 'In progress', tone: 'progress' }
          : undefined;
    } else if (changeOrders.pending) status = { kind: 'reading' };
    else if (changeOrders.failed) status = { kind: 'unknown' };
    return {
      key: `ChangeOrder:${id}`,
      kind: 'ChangeOrder',
      at: revision?.CreatedAt ?? '',
      // A ChangeOrder that cannot be read (deleted, or in a Space the reader cannot see) has no name to show.
      name: order ? nameOf(order) : 'A ChangeOrder you cannot read',
      nameIsSlug: false,
      verb:
        order?.UpdateType === 'Invoke'
          ? 'ran here'
          : order?.OriginSpaceIDs?.includes(space.SpaceID)
            ? 'started here'
            : 'promoted here',
      href: order ? changeOrderPath(order.SpaceSlug, order.Slug) : undefined,
      units: [...group.units].sort(),
      detail: order?.Description?.trim() || revision?.Description?.trim() || '',
      note: '',
      by: resolvePerson(revision?.UserID, users, undefined),
      status,
    };
  });
}

/** One row per Revision that no ChangeOrder names. */
function revisionChanges(
  rows: readonly ExtendedRevisionRead[],
  input: SpaceChangesInput,
  users: ReadonlyMap<string, HistoryUser>,
): SpaceChange[] {
  return rows.flatMap((row): SpaceChange[] => {
    const revision = row.Revision;
    if (!revision?.RevisionID) return [];
    const num = revision.RevisionNum;
    const changeSet = row.ChangeSet;
    return [
      {
        key: `Revision:${revision.RevisionID}`,
        kind: 'Revision',
        at: revision.CreatedAt ?? '',
        name: revision.UnitSlug || row.Unit?.Slug || 'A Unit you cannot read',
        nameIsSlug: !!(revision.UnitSlug || row.Unit?.Slug),
        verb: num === undefined ? '' : `revision ${num}`,
        href:
          revision.UnitID && num !== undefined
            ? unitRevisionHref(input.space.SpaceID, revision.UnitID, num)
            : undefined,
        units: [],
        detail: revision.Description?.trim() ?? '',
        note: changeSet ? `in ChangeSet ${nameOf(changeSet)}` : '',
        by: resolvePerson(revision.UserID, users, undefined),
      },
    ];
  });
}

/** One row per Release. `liveId` is the Release the Space's Target runs. */
function releaseChanges(
  rows: readonly ExtendedReleaseRead[],
  input: SpaceChangesInput,
  users: ReadonlyMap<string, HistoryUser>,
  liveId: string | undefined,
): SpaceChange[] {
  const targetId = input.space.ReleaseTargetID;
  return rows.flatMap((row): SpaceChange[] => {
    const release = row.Release;
    if (!release?.ReleaseID) return [];
    const live = release.ReleaseID === liveId;
    const verb: string[] = [];
    // The Target is said where it is news: on the Release that runs, and on one for another Target.
    if (row.Target?.Slug && (live || (release.TargetID && release.TargetID !== targetId)))
      verb.push(`to ${row.Target.Slug}`);
    if (release.Published === false) verb.push('withdrawn');
    const detail: string[] = [];
    if (release.UnitCount !== undefined)
      detail.push(plural(release.UnitCount, 'Unit', 'Units'));
    if (row.ChangeOrder) detail.push(`from ChangeOrder ${nameOf(row.ChangeOrder)}`);
    return [
      {
        key: `Release:${release.ReleaseID}`,
        kind: 'Release',
        at: release.CreatedAt ?? '',
        name: release.ReleaseNum === undefined ? 'Release' : `Release ${release.ReleaseNum}`,
        nameIsSlug: false,
        verb: verb.join(', '),
        href: input.releasesHref,
        units: [],
        detail: detail.join(', '),
        note: '',
        by: resolvePerson(release.UserID, users, undefined),
        status: live ? { kind: 'word', word: 'Live', tone: 'ok' } : undefined,
      },
    ];
  });
}

/** One row per ChangeSet, at the time it was created. */
function changeSetChanges(
  rows: readonly ExtendedChangeSetRead[],
  input: SpaceChangesInput,
  users: ReadonlyMap<string, HistoryUser>,
): SpaceChange[] {
  return rows.flatMap((row): SpaceChange[] => {
    const changeSet = row.ChangeSet;
    if (!changeSet?.ChangeSetID) return [];
    return [
      {
        key: `ChangeSet:${changeSet.ChangeSetID}`,
        kind: 'ChangeSet',
        at: changeSet.CreatedAt ?? '',
        name: nameOf(changeSet),
        nameIsSlug: false,
        verb: 'created',
        href: changeSetPath(changeSet.SpaceSlug || input.space.Slug, changeSet.Slug),
        units: [],
        detail: changeSet.Description?.trim() ?? '',
        note: '',
        by: resolvePerson(changeSet.UserID, users, undefined, input.changeSetUsers.pending),
        status:
          changeSet.State === 'Open'
            ? { kind: 'word', word: 'Open', tone: 'progress' }
            : undefined,
      },
    ];
  });
}

/** Ties keep one order: the kinds that say more first, then the key. */
const KIND_RANK: Record<ChangeKind, number> = {
  ChangeOrder: 0,
  Release: 1,
  ChangeSet: 2,
  Revision: 3,
};

const newestFirst = (a: SpaceChange, b: SpaceChange) =>
  timeOf(b.at) - timeOf(a.at) ||
  KIND_RANK[a.kind] - KIND_RANK[b.kind] ||
  a.key.localeCompare(b.key);

/** The history the lists read so far show for the filter, and what "Show older" reads next. */
export function spaceChanges(input: SpaceChangesInput): SpaceChanges {
  const lists: Record<ChangeSource, ListTimes> = {
    promotions: {
      times: input.promotions.rows.map((row) => timeOf(revisionAt(row))),
      more: input.promotions.more,
    },
    revisions: {
      times: input.revisions.rows.map((row) => timeOf(revisionAt(row))),
      more: input.revisions.more,
    },
    releases: {
      times: input.releases.rows.map((row) => timeOf(releaseAt(row))),
      more: input.releases.more,
    },
    changeSets: {
      times: input.changeSets.rows.map((row) => timeOf(changeSetAt(row))),
      more: input.changeSets.more,
    },
  };
  const sources = FILTER_SOURCES[input.filter];
  const horizon = changesHorizon(sources.map((source) => lists[source]));
  const shown = <T>(rows: readonly T[], at: (row: T) => string | undefined) =>
    rows.filter((row) => timeOf(at(row)) > horizon);

  const users = usersOf(input);
  const changes: SpaceChange[] = [];
  if (sources.includes('promotions'))
    changes.push(
      ...changeOrderChanges(shown(input.promotions.rows, revisionAt), input, users),
    );
  if (sources.includes('revisions'))
    changes.push(...revisionChanges(shown(input.revisions.rows, revisionAt), input, users));
  if (sources.includes('releases')) {
    // Read from every Release read, not only those shown: the newest published one is among them.
    const liveId = runningReleases(
      input.releases.rows,
      new Map([[input.space.SpaceID, input.space.ReleaseTargetID]]),
    ).get(input.space.SpaceID)?.releaseId;
    changes.push(
      ...releaseChanges(shown(input.releases.rows, releaseAt), input, users, liveId),
    );
  }
  if (sources.includes('changeSets'))
    changes.push(...changeSetChanges(shown(input.changeSets.rows, changeSetAt), input, users));
  changes.sort(newestFirst);

  return {
    changes,
    hasOlder: sources.some((source) => lists[source].more),
    readMore: listsToReadMore(lists, sources),
  };
}

/** What the table says when it has no row. */
export function noChangesText(filter: ChangesFilter, hasOlder: boolean): string {
  const label =
    filter === 'all' ? 'changes' : CHANGES_FILTERS.find((f) => f.value === filter)?.label;
  return hasOlder ? `No ${label} to show yet` : `No ${label} yet`;
}
