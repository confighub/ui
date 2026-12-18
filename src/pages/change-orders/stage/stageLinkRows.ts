// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Links a stage's promotion would copy into its Spaces, update or archive there, as the
 * rows the Links box under the outcome boxes lists. A promotion changes a Space's Links as
 * well as its Units: it copies the Links added upstream, applies an upstream Link's changes
 * to its copies, and archives a copy whose upstream Link was archived or deleted, which stops
 * what that Link wrote. A copy that differs from its upstream Link keeps its values, which is
 * listed too.
 *
 * One row per Link and what happens to it, with the Spaces it happens in: a stage that
 * copies one new Link into 54 Spaces shows one row, and the 54 names are capped.
 */
import type { PromotionLinkChange } from '../../x/apps/change-order/changeOrderChanges';
import { plural } from '../changeOrderHistory';
import type { ListedSpace } from '../components/spaceListLogic';

export interface StageLinkRow {
  /** The Link's slug, the same in every Space it is copied into or archived in. */
  slug: string;
  action: PromotionLinkChange['action'];
  /** What happens to the Link, and why. */
  text: string;
  /** The Spaces it happens in, by name. */
  spaces: ListedSpace[];
}

export const stageLinkCopy = {
  heading: 'Links',
  count: (n: number) => plural(n, 'Link'),
  chip: { Create: 'Copy', Update: 'Update', Diverged: 'Keep', Archive: 'Archive' },
  copied: 'Copied from upstream.',
  updated: (paths: readonly string[]) => `Takes upstream changes to ${paths.join(', ')}.`,
  withheld: (paths: readonly string[]) => `Kept on merge: ${paths.join(', ')}.`,
  diverged: (paths: readonly string[]) =>
    `Differs from the Link it was copied from, and keeps its own ${paths.join(', ')}.`,
  archivedUpstream: 'The Link it was copied from is archived.',
  deletedUpstream: 'The Link it was copied from no longer exists.',
  in: 'In',
} as const;

function textOf(change: PromotionLinkChange): string {
  const parts: string[] = [];
  if (change.action === 'Create') parts.push(stageLinkCopy.copied);
  else if (change.action === 'Update') {
    if (change.paths !== undefined) parts.push(stageLinkCopy.updated(change.paths));
    if (change.withheld !== undefined) parts.push(stageLinkCopy.withheld(change.withheld));
  } else if (change.action === 'Diverged') parts.push(stageLinkCopy.diverged(change.paths ?? []));
  else if (change.reason === 'UpstreamLinkArchived') parts.push(stageLinkCopy.archivedUpstream);
  else if (change.reason === 'UpstreamLinkDeleted') parts.push(stageLinkCopy.deletedUpstream);
  // The server's words: for a copy, which name it has instead of its upstream Link's.
  if (change.message !== undefined && (change.action !== 'Archive' || parts.length === 0)) {
    parts.push(change.message);
  }
  return parts.join(' ');
}

/** The rows, by Link slug and then action, each with its Spaces by name. */
export function stageLinkRows(
  linkChangesBySpaceId: ReadonlyMap<string, readonly PromotionLinkChange[]>,
  nameOf: (spaceId: string) => string,
): StageLinkRow[] {
  const rows = new Map<string, StageLinkRow>();
  for (const [spaceId, changes] of linkChangesBySpaceId) {
    for (const change of changes) {
      const text = textOf(change);
      const key = JSON.stringify([change.slug, change.action, text]);
      let row = rows.get(key);
      if (row === undefined) {
        row = { slug: change.slug, action: change.action, text, spaces: [] };
        rows.set(key, row);
      }
      row.spaces.push({ spaceId, name: nameOf(spaceId) });
    }
  }
  const sorted = [...rows.values()].sort(
    (a, b) => a.slug.localeCompare(b.slug) || a.action.localeCompare(b.action),
  );
  for (const row of sorted) row.spaces.sort((a, b) => a.name.localeCompare(b.name));
  return sorted;
}
