// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * What the Space page's Units tab knows about each Unit: the states that need someone, worst
 * first, and how the tab orders, groups, finds and filters the Units. Pure, so the order and the
 * groups can be checked without a page.
 *
 * A Unit's states are read from the same fields the server's per-Space counts read, so the table
 * and the header's verdict agree: Gated is a key in `ValidationErrors` (GatedUnitCount), Unreleased
 * changes is `hasUnreleasedChanges` (UnreleasedUnitCount), Stale is an upstream head past the
 * Revision the Unit last took (UpgradableUnitCount), and Warning is a key in `ValidationWarnings`.
 */
import { hasUnreleasedChanges } from '@/utility/unit-release-functions';
import type { ExtendedUnitRead } from '@confighub/rtk-query';

import { NEED_ORDER, NEED_WORD, UP_TO_DATE, type UnitNeed } from './statusWords';

/** The query parameter that narrows the Units tab to one state: `?need=gated`. */
export const UNIT_NEED_PARAM = 'need';

/** The label of the group of Units that need someone. */
export const NEED_YOU = 'Need you';

/**
 * How many Up to date Units the table draws before it offers more. A Unit that needs someone is
 * never held back; only the quiet ones wait for "Show more", and the find field reaches them all.
 */
export const UP_TO_DATE_PAGE = 250;

/** The Unit an upstream Unit feeds, as the Upstream column shows it. */
export interface UnitUpstream {
  /** The upstream Unit's Space. Undefined when the list could not read it. */
  spaceSlug: string | undefined;
  /** The upstream Unit. Undefined when the list could not read it. */
  unitSlug: string | undefined;
  /** How many Revisions the upstream head is past the one this Unit last took: 0 when current or unknown. */
  behind: number;
}

/** One Unit, reduced to what a row of the Units tab shows. */
export interface UnitLine {
  /** For the address and the row key only; never shown. */
  unitId: string;
  /** For the address only; never shown. */
  spaceId: string | undefined;
  slug: string;
  displayName: string | undefined;
  /** The states that need someone, in `NEED_ORDER`. Empty for a Unit that is up to date. */
  needs: UnitNeed[];
  headRevisionNum: number | undefined;
  lastReleasedRevisionNum: number | undefined;
  /** Undefined for a Unit that has no upstream. */
  upstream: UnitUpstream | undefined;
  /** The Unit's own description of its last change. */
  lastChange: string | undefined;
  changedAt: string | undefined;
}

const hasKeys = (map: Record<string, boolean> | undefined) =>
  Object.keys(map ?? {}).length > 0;

/** Revisions the upstream head is past the one the Unit last took. 0 when current, or when the upstream could not be read. */
export function behindUpstream(item: ExtendedUnitRead): number {
  const head = item.UpstreamUnit?.HeadRevisionNum;
  if (!item.Unit?.UpstreamUnitID || head === undefined) return 0;
  return Math.max(0, head - (item.Unit.UpstreamRevisionNum ?? 0));
}

/** A Unit's states that need someone, worst first. */
export function unitNeedsOf(item: ExtendedUnitRead): UnitNeed[] {
  const unit = item.Unit;
  if (!unit) return [];
  const has: Record<UnitNeed, boolean> = {
    gated: hasKeys(unit.ValidationErrors),
    unreleased: hasUnreleasedChanges(unit),
    stale: behindUpstream(item) > 0,
    warning: hasKeys(unit.ValidationWarnings),
  };
  return NEED_ORDER.filter((need) => has[need]);
}

/** The row of one listed Unit, or undefined for an entry with no Unit. */
export function toUnitLine(item: ExtendedUnitRead): UnitLine | undefined {
  const unit = item.Unit;
  if (!unit?.UnitID) return undefined;
  return {
    unitId: unit.UnitID,
    spaceId: unit.SpaceID,
    slug: unit.Slug,
    displayName: unit.DisplayName || undefined,
    needs: unitNeedsOf(item),
    headRevisionNum: unit.HeadRevisionNum,
    lastReleasedRevisionNum: unit.LastReleasedRevisionNum,
    upstream: unit.UpstreamUnitID
      ? {
          spaceSlug: item.UpstreamSpace?.Slug,
          unitSlug: item.UpstreamUnit?.Slug,
          behind: behindUpstream(item),
        }
      : undefined,
    lastChange: unit.LastChangeDescription || undefined,
    changedAt: unit.UpdatedAt,
  };
}

/** The place of a Unit's worst state in `NEED_ORDER`, or after them all for a Unit that is up to date. */
export function needRank(line: Pick<UnitLine, 'needs'>): number {
  return line.needs.length > 0 ? NEED_ORDER.indexOf(line.needs[0]) : NEED_ORDER.length;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const timeOf = (at: string | undefined): number => {
  const time = at ? Date.parse(at) : Number.NaN;
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
};

/**
 * The tab's order: the worst state first (Gated, Unreleased changes, Stale, Warning); among Units
 * that need someone, the newest change first, because that is the one to look at; Units that are
 * up to date by name, with runs of digits as numbers.
 */
export function compareUnitLines(a: UnitLine, b: UnitLine): number {
  const byNeed = needRank(a) - needRank(b);
  if (byNeed !== 0) return byNeed;
  if (a.needs.length > 0) {
    const ta = timeOf(a.changedAt);
    const tb = timeOf(b.changedAt);
    if (ta !== tb) return tb > ta ? 1 : -1;
  }
  return collator.compare(a.slug, b.slug);
}

/** Whether a Unit's name holds the find text, ignoring case. An empty find matches every Unit. */
export function matchesFind(
  line: Pick<UnitLine, 'slug' | 'displayName'>,
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return (
    line.slug.toLowerCase().includes(q) ||
    (line.displayName?.toLowerCase().includes(q) ?? false)
  );
}

/** What the table shows of a Space's Units for a find text and a state filter. */
export interface UnitsView {
  /** Shown Units that need someone, in `compareUnitLines` order. */
  needYou: UnitLine[];
  /** Shown Units that are up to date, by name. */
  upToDate: UnitLine[];
  /** Whether the two groups get a head: only when both have Units. */
  grouped: boolean;
  /** Whether the Status column shows: when some Unit of the Space has a state, or a state filter is on. */
  showStatus: boolean;
  /** Units shown, after the find and the state filter. */
  shown: number;
  /** Units in the Space. */
  total: number;
}

export function unitsView(
  lines: readonly UnitLine[],
  { need, query = '' }: { need?: UnitNeed; query?: string } = {},
): UnitsView {
  const shown = lines
    .filter(
      (line) => (need === undefined || line.needs.includes(need)) && matchesFind(line, query),
    )
    .sort(compareUnitLines);
  const needYou = shown.filter((line) => line.needs.length > 0);
  const upToDate = shown.filter((line) => line.needs.length === 0);
  return {
    needYou,
    upToDate,
    grouped: needYou.length > 0 && upToDate.length > 0,
    showStatus: need !== undefined || lines.some((line) => line.needs.length > 0),
    shown: shown.length,
    total: lines.length,
  };
}

/** One row of the Units table: a group's head, a Unit, or the offer to draw more Up to date Units. */
export type UnitsTableRow =
  | { kind: 'group'; id: string; label: string; count: number }
  | { kind: 'unit'; id: string; line: UnitLine }
  | { kind: 'more'; id: string; shown: number; total: number };

const unitRow = (line: UnitLine): UnitsTableRow => ({
  kind: 'unit',
  id: `unit:${line.unitId}`,
  line,
});

/**
 * The table's rows: every Unit that needs someone, then at most `upToDateLimit` Units that are up
 * to date and a "more" row when there are others. A group head counts its whole group.
 */
export function unitsTableRows(view: UnitsView, upToDateLimit: number): UnitsTableRow[] {
  const rows: UnitsTableRow[] = [];
  if (view.grouped)
    rows.push({
      kind: 'group',
      id: 'group:need',
      label: NEED_YOU,
      count: view.needYou.length,
    });
  rows.push(...view.needYou.map(unitRow));
  if (view.grouped)
    rows.push({
      kind: 'group',
      id: 'group:quiet',
      label: UP_TO_DATE,
      count: view.upToDate.length,
    });
  const limit = Math.max(0, upToDateLimit);
  rows.push(...view.upToDate.slice(0, limit).map(unitRow));
  if (view.upToDate.length > limit)
    rows.push({ kind: 'more', id: 'more:quiet', shown: limit, total: view.upToDate.length });
  return rows;
}

/** What the Revision cell says after the head of a Unit with unreleased changes: "released 55" or "never released". */
export function releasedNote(
  line: Pick<UnitLine, 'needs' | 'lastReleasedRevisionNum'>,
): string | undefined {
  if (!line.needs.includes('unreleased')) return undefined;
  const released = line.lastReleasedRevisionNum ?? 0;
  return released > 0 ? `released ${released}` : 'never released';
}

const count = (n: number) => n.toLocaleString('en-US');

/** "5 of 140 Units", beside the find field while a find or a state filter narrows the table. */
export function shownCountText(shown: number, total: number): string {
  return `${count(shown)} of ${count(total)} ${total === 1 ? 'Unit' : 'Units'}`;
}

/** The state a `?need=` value names, or undefined for a missing or unknown one. */
export function parseUnitNeed(value: string | null | undefined): UnitNeed | undefined {
  return NEED_ORDER.find((need) => need === value);
}

/** A location's query without the state filter, for the link that shows every Unit again. */
export function searchWithoutNeed(search: string): string {
  const params = new URLSearchParams(search);
  params.delete(UNIT_NEED_PARAM);
  const rest = params.toString();
  return rest === '' ? '' : `?${rest}`;
}

const NONE_WITH_NEED: Record<UnitNeed, string> = {
  gated: `No Unit is ${NEED_WORD.gated} now.`,
  unreleased: `No Unit has ${NEED_WORD.unreleased.toLowerCase()} now.`,
  stale: `No Unit is ${NEED_WORD.stale} now.`,
  warning: `No Unit has a ${NEED_WORD.warning.toLowerCase()} now.`,
};

/** The table's line when a state filter matches no Unit, as after a link that is out of date. */
export function noneWithNeedText(need: UnitNeed): string {
  return NONE_WITH_NEED[need];
}

// ── The Release tab ─────────────────────────────────────────────────────────

/** The groups of the Release tab's Units, in table order, and the Units each holds. */
export const RELEASE_GROUPS: ReadonlyArray<{
  key: 'ready' | 'held' | 'behind';
  label: string;
  holds: (line: Pick<UnitLine, 'needs'>) => boolean;
}> = [
  {
    key: 'ready',
    label: 'Ready to release',
    holds: (line) => line.needs.includes('unreleased') && !line.needs.includes('gated'),
  },
  {
    key: 'held',
    label: 'Held back by a gate',
    holds: (line) => line.needs.includes('unreleased') && line.needs.includes('gated'),
  },
  {
    // A Unit with unreleased changes is in a group above, so it is not said twice.
    key: 'behind',
    label: 'Behind its upstream',
    holds: (line) => line.needs.includes('stale') && !line.needs.includes('unreleased'),
  },
];

/** What the Release tab shows of a Space's Units: those a Release or an upgrade would change. */
export interface ReleaseView {
  rows: UnitsTableRow[];
  /** Units shown, after the find. */
  shown: number;
  /** Units a Release or an upgrade would change, before the find. */
  total: number;
  /** How many Units are ready to release, before the find. */
  ready: number;
}

/**
 * The Release tab's rows: a head for each group that has Units, then its Units in the Units tab's
 * order. Units that are up to date, or that only fail a gate or warn, are left out: a Release
 * would not change them.
 */
export function releaseView(lines: readonly UnitLine[], query = ''): ReleaseView {
  const sorted = [...lines].sort(compareUnitLines);
  const rows: UnitsTableRow[] = [];
  let shown = 0;
  let total = 0;
  let ready = 0;
  for (const group of RELEASE_GROUPS) {
    const all = sorted.filter(group.holds);
    total += all.length;
    if (group.key === 'ready') ready = all.length;
    const found = all.filter((line) => matchesFind(line, query));
    if (found.length === 0) continue;
    shown += found.length;
    rows.push({
      kind: 'group',
      id: `group:${group.key}`,
      label: group.label,
      count: found.length,
    });
    rows.push(...found.map(unitRow));
  }
  return { rows, shown, total, ready };
}
