// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Links a stage's promotion would copy into its Spaces or archive there, as the rows
 * the Links box under the outcome boxes lists. A promotion changes a Space's Links as
 * well as its Units: it copies the Links added upstream, and archives a copy whose
 * upstream Link was archived or deleted, which stops what that Link wrote.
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
  copy: 'Copy',
  archive: 'Archive',
  copied: 'Copied from upstream.',
  archivedUpstream: 'The Link it was copied from is archived.',
  deletedUpstream: 'The Link it was copied from no longer exists.',
  in: 'In',
} as const;

function textOf(change: PromotionLinkChange): string {
  if (change.action === 'Create') return stageLinkCopy.copied;
  if (change.reason === 'UpstreamLinkArchived') return stageLinkCopy.archivedUpstream;
  if (change.reason === 'UpstreamLinkDeleted') return stageLinkCopy.deletedUpstream;
  return change.message ?? '';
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
