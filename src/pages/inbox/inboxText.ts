// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type { InboxItem } from '@confighub/rtk-query';

import { changeOrderPath } from '../change-orders/changeOrderAddress';
import { COMPLETE_STAGE_ID } from '../change-orders/changeOrderCompleteStep';
import { changeSetPath } from '../change-sets/changeSetAddress';

/** The address of the Inbox page. */
export const ROUTE_INBOX = '/inbox';

/** The Inbox page with one item selected. */
export function inboxItemHref(itemId: string): string {
  return `${ROUTE_INBOX}?item=${encodeURIComponent(itemId)}`;
}

/**
 * Where the item is decided outside the inbox: its Stage card, the ChangeOrder's Complete step for
 * its sign-off (Final), or the ChangeSet page.
 */
export function inboxOpenHref(item: InboxItem): string {
  const space = item.SubjectSpaceSlug ?? '';
  const slug = item.SubjectSlug ?? '';
  if (item.SubjectType === 'ChangeSet') return changeSetPath(space, slug);
  if (item.WaitsOn === 'Final') return changeOrderPath(space, slug, COMPLETE_STAGE_ID);
  return changeOrderPath(space, slug, item.Stage || undefined);
}

/** The words of the way out to where the item is decided (`inboxOpenHref`). */
export function inboxOpenLabel(item: InboxItem): string {
  if (item.SubjectType === 'ChangeSet') return 'Open the ChangeSet';
  if (item.WaitsOn === 'Final') return 'Open the Complete step';
  if (!item.Stage) return 'Open the ChangeOrder';
  return 'Open in the Stage card';
}

/** The person who asked for a review, by name, or undefined when nobody asked or the name is not known. */
export type AskerName = string | undefined;

function spacesText(count: number): string {
  return count === 1 ? '1 Space' : `${count} Spaces`;
}

/** Why the review waits for the caller: who asked, or the gate that names the caller. */
function whyText(item: InboxItem, asker: AskerName): string | undefined {
  if (item.RequestedByUserID && asker) return `asked by ${asker}`;
  if (item.Prerequisite) return `named in ${item.Prerequisite}`;
  return undefined;
}

/**
 * The row's one phrase: what waits, where, and why the caller.
 * "Review into Public, 1 Space, named in prod-approval".
 */
export function inboxRowFacts(item: InboxItem, asker: AskerName): string {
  const why = whyText(item, asker);
  const parts: string[] = [];
  if (item.SubjectType === 'ChangeSet') {
    parts.push(`ChangeSet review in ${item.SubjectSpaceSlug ?? 'its Space'}`);
  } else {
    if (item.WaitsOn === 'ReleasePrerequisites')
      parts.push(`Release review in ${item.Stage || 'a Stage'}`);
    else if (item.WaitsOn === 'Final') parts.push('Final review');
    else if (item.WaitsOn === 'ReviewRequests') parts.push('Review');
    else parts.push(`Review into ${item.Stage || 'the next Stage'}`);
    if ((item.SpaceCount ?? 0) > 0) parts.push(spacesText(item.SpaceCount ?? 0));
  }
  if (why !== undefined) parts.push(why);
  return parts.join(', ');
}

/** The question the pane asks, as its heading. */
export function inboxQuestion(item: InboxItem): string {
  const slug = item.SubjectSlug ?? '';
  if (item.SubjectType === 'ChangeSet') return `Approve the ChangeSet ${slug}?`;
  if (item.WaitsOn === 'ReleasePrerequisites')
    return `Approve the release of ${slug} to ${item.Stage || 'its Stage'}?`;
  if (item.WaitsOn === 'Final') return `Approve the completion of ${slug}?`;
  if (item.WaitsOn === 'ReviewRequests' || !item.Stage) return `Review ${slug}?`;
  return `Approve the promotion of ${slug} into ${item.Stage}?`;
}

/** "Why you": who asked, or the gate that names the caller. */
export function inboxWhyYou(
  item: InboxItem,
  asker: AskerName,
  askedAt: string | undefined,
): string | undefined {
  if (item.RequestedByUserID && asker)
    return askedAt ? `Asked by ${asker}, ${askedAt}` : `Asked by ${asker}`;
  if (item.Prerequisite) return `Named in ${item.Prerequisite}`;
  return undefined;
}

/** "Waiting": how many Spaces wait, and where. The names follow it. */
export function inboxWaitingText(item: InboxItem): string | undefined {
  const count = item.SpaceCount ?? 0;
  if (count === 0) return undefined;
  return item.Stage ? `${spacesText(count)} in ${item.Stage}:` : `${spacesText(count)}:`;
}

/** The top-bar entry's accessible name. */
export function inboxEntryLabel(count: number | undefined): string {
  if (count === undefined || count === 0) return 'Inbox';
  return count === 1 ? 'Inbox, 1 needs you' : `Inbox, ${count} need you`;
}
