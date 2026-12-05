// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type {
  ReleaseChangesRead,
  ReleaseRevision,
  ReleaseUnitChange,
  ReleaseUpstreamChange,
} from '@confighub/rtk-query';

/**
 * How the Release details drawer reads a Release's changes, the way `cub release changes`
 * prints them. PURE.
 */

/** The agent mark a User-Agent carries, `(agent)` or `(agent: name)`, or '' for none. */
export function agentMark(userAgent: string | undefined): string {
  return userAgent?.match(/\(agent(?::[^)]*)?\)/)?.[0] ?? '';
}

/** Who made a Revision: their username and agent mark, or "automation" for one no user made. */
export function revisionAuthor(
  revision: ReleaseRevision,
  names: Record<string, string>,
): string {
  if (!revision.UserID) return 'automation';
  const mark = agentMark(revision.UserAgent);
  const user = names[revision.UserID] ?? 'unknown user';
  return mark ? `${user} ${mark}` : user;
}

/** A Revision's description, or that it has none: the server records a stand-in in its place. */
export function revisionDescription(revision: ReleaseRevision): string {
  if (revision.Undescribed || !revision.Description) return '(no description)';
  return revision.Description;
}

/** One line of a Unit's Revisions: one Revision, a run of alike ones, or the automated ones. */
export type RevisionLine =
  | { kind: 'revisions'; first: ReleaseRevision; last: ReleaseRevision }
  | { kind: 'automated'; count: number; sources: string[] };

/** Whether two Revisions say the same thing, so that a run of them reads as one change. */
function alike(a: ReleaseRevision, b: ReleaseRevision): boolean {
  return (
    !a.Upstream?.length &&
    !b.Upstream?.length &&
    a.Description === b.Description &&
    a.Undescribed === b.Undescribed &&
    a.UserID === b.UserID &&
    a.ChangeSetID === b.ChangeSetID
  );
}

/**
 * A Unit's Revisions as lines, oldest first: consecutive Revisions that say the same thing are
 * one line, and the automated ones -- Triggers' edits and Links' resolves -- are counted by
 * Source in a last line.
 */
export function revisionLines(revisions: ReleaseRevision[] | undefined): RevisionLine[] {
  const lines: RevisionLine[] = [];
  const automated = new Map<string, number>();
  let automatedCount = 0;
  for (const revision of revisions ?? []) {
    if (revision.Automated) {
      automatedCount++;
      const source = revision.Source ?? '';
      automated.set(source, (automated.get(source) ?? 0) + 1);
      continue;
    }
    const previous = lines[lines.length - 1];
    if (previous?.kind === 'revisions' && alike(previous.last, revision)) {
      previous.last = revision;
    } else {
      lines.push({ kind: 'revisions', first: revision, last: revision });
    }
  }
  if (automatedCount > 0) {
    lines.push({
      kind: 'automated',
      count: automatedCount,
      sources: [...automated.keys()].filter(Boolean).sort(),
    });
  }
  return lines;
}

/**
 * The one upstream Revision a promotion replayed, when the merging Revision's description
 * quotes it: the two say the same thing, so the upstream Revision is shown in the merging one's
 * line rather than listed again.
 */
export function quotedUpstream(
  merging: ReleaseRevision,
  upstream: ReleaseUpstreamChange,
): ReleaseRevision | undefined {
  const revisions = upstream.Revisions ?? [];
  if (revisions.length !== 1) return undefined;
  const description = revisions[0].Description;
  if (!description || revisions[0].Undescribed) return undefined;
  return merging.Description?.includes(description) ? revisions[0] : undefined;
}

/** A name from the report's Names, or what it is when the report has none for it. */
export function nameOf(
  report: ReleaseChangesRead | undefined,
  id: string | undefined,
  what: string,
): string {
  return (id && report?.Names?.[id]) || what;
}

/**
 * Which Revisions a Unit's change spans, as far as the report knows them, and whether the Unit
 * has since been deleted, which the report says by leaving out its UnitID.
 */
export function unitSpan(unit: ReleaseUnitChange): string {
  const from = unit.FromRevisionNum ?? 0;
  const to = unit.ToRevisionNum ?? 0;
  let span = '';
  if (unit.Change === 'Added') {
    if (to > 0) span = `at revision ${to}`;
  } else if (unit.Change === 'Removed') {
    if (from > 0) span = `last released at revision ${from}`;
  } else if (from > 0 && to > 0) {
    span = `revisions ${from} to ${to}`;
  }
  if (unit.UnitID) return span;
  return span ? `${span}, since deleted` : 'since deleted';
}

/** The order Units are listed in: those whose resources a Release deletes first, then changed, then added. */
const CHANGE_ORDER: Record<NonNullable<ReleaseUnitChange['Change']>, number> = {
  Removed: 0,
  Emptied: 1,
  Changed: 2,
  Added: 3,
};

/**
 * A Release's Units with the ones that need attention first -- those it deletes resources of --
 * keeping the report's order by slug within each kind, so that a capped list names them.
 */
export function attentionFirst(units: readonly ReleaseUnitChange[]): ReleaseUnitChange[] {
  const rank = (unit: ReleaseUnitChange) =>
    unit.Change ? CHANGE_ORDER[unit.Change] : CHANGE_ORDER.Changed;
  return [...units].sort((a, b) => rank(a) - rank(b));
}
