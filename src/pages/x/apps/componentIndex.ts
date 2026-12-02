// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type { ComponentRead, ExtendedSpaceRead } from '@confighub/rtk-query';

import { componentOwner } from './componentOwner';

/**
 * One Component as the Components nav tree shows it: a leaf of the tree.
 * The tree groups these by properties of the Component (its labels, its
 * owner, its change rules, the Component it was cloned from, the roll-up of
 * its Spaces' status), never by a property of one of its Spaces, so a
 * Component is in exactly one place in the tree.
 */
export interface ComponentNavItem {
  /** Component.ComponentID. */
  id: string;
  /** Component.Slug — the `?app=` value and the leaf's label. */
  slug: string;
  /** The Component's own labels. */
  labels: Record<string, string>;
  /** The owner read with `componentOwner` ("" when it has none). */
  owner: string;
  /** Component.RequireChangeWorkflow. The server omits it when false. */
  requireChangeWorkflow: boolean;
  /** Component.RequireChangeTracking. The server omits it when false. */
  requireChangeTracking: boolean;
  /** Component.AllowedChangeWorkflowIDs. Empty allows every workflow. */
  allowedChangeWorkflowIds: readonly string[];
  /**
   * The Component it was cloned from (Component.UpstreamComponentID):
   * `{ slug }` when that Component is in the list, `{ slug: undefined }` when
   * it is not (deleted, or not visible to this user), and `undefined` when
   * the Component is not a clone.
   */
  upstream: { slug: string | undefined } | undefined;
  /** The Component's Spaces (its variants) on the page. Empty for a
   * Component that has no variants yet. */
  spaces: ExtendedSpaceRead[];
}

/**
 * One item per Component in `componentById`, sorted by Slug, with its Spaces
 * from `appSpaces`. A Component with no Spaces is included, with an empty
 * `spaces` list, so the tree can show it. `componentById` is every Component
 * the user can see, so an upstream Component that is not in it is not
 * visible, or no longer exists.
 */
export function buildComponentNavItems(
  componentById: ReadonlyMap<string, ComponentRead>,
  appSpaces: readonly ExtendedSpaceRead[],
): ComponentNavItem[] {
  const spacesById = new Map<string, ExtendedSpaceRead[]>();
  for (const space of appSpaces) {
    const id = space.Space?.ComponentID;
    if (!id) continue;
    const list = spacesById.get(id);
    if (list) list.push(space);
    else spacesById.set(id, [space]);
  }
  const items: ComponentNavItem[] = [];
  for (const [id, component] of componentById) {
    const spaces = spacesById.get(id) ?? [];
    const upstreamId = component.UpstreamComponentID;
    items.push({
      id,
      slug: component.Slug,
      labels: component.Labels ?? {},
      owner: componentOwner(component, spaces.map((s) => s.Space)),
      requireChangeWorkflow: component.RequireChangeWorkflow === true,
      requireChangeTracking: component.RequireChangeTracking === true,
      allowedChangeWorkflowIds: component.AllowedChangeWorkflowIDs ?? [],
      upstream: upstreamId ? { slug: componentById.get(upstreamId)?.Slug } : undefined,
      spaces,
    });
  }
  return items.sort((a, b) => a.slug.localeCompare(b.slug));
}
