// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { parseGateName } from '@/utility/name-format-functions';
import type {
  ExtendedReleaseRead,
  ReleaseRead,
  TriggerRead,
  UserRead,
} from '@confighub/rtk-query';

import { changeOrderPath } from '../change-orders/changeOrderAddress';
import { triggerIdOfGate } from '../space-detail/model/spaceRules';

/**
 * How the Releases page names what a Release references, the way `cub release
 * list` and `cub release get` do. PURE.
 */

/**
 * A slug, prefixed with its Space's slug when that is not the Release's own
 * Space: a Release's Tag or ChangeOrder may be in another Space.
 */
export function qualifiedSlug(slug: string | undefined, spaceSlug: string | undefined, releaseSpaceSlug: string | undefined): string {
  if (!slug) return '';
  if (!spaceSlug || spaceSlug === releaseSpaceSlug) return slug;
  return `${spaceSlug}/${slug}`;
}

/** The Tag on the Revisions a Release bundled, or its id when the response did not expand it. */
export function releaseTagName(entry: ExtendedReleaseRead): string {
  const release = entry.Release;
  if (entry.Tag) return qualifiedSlug(entry.Tag.Slug, entry.Tag.SpaceSlug, release?.SpaceSlug);
  return release?.TagID ?? '';
}

/** The ChangeOrder a Release was published for, or its id when the response did not expand it. */
export function releaseChangeOrderName(entry: ExtendedReleaseRead): string {
  const release = entry.Release;
  if (entry.ChangeOrder) {
    return qualifiedSlug(entry.ChangeOrder.Slug, entry.ChangeOrder.SpaceSlug, release?.SpaceSlug);
  }
  return release?.ChangeOrderID ?? '';
}

/** The page of the ChangeOrder a Release was published for, when the response expanded it. */
export function releaseChangeOrderHref(entry: ExtendedReleaseRead): string | undefined {
  const changeOrder = entry.ChangeOrder;
  if (!changeOrder?.Slug) return undefined;
  return changeOrderPath(changeOrder.SpaceSlug, changeOrder.Slug);
}

/** The Target a Release was published for, or its id when the response did not expand it. */
export function releaseTargetName(entry: ExtendedReleaseRead): string {
  const release = entry.Release;
  if (entry.Target) return qualifiedSlug(entry.Target.Slug, entry.Target.SpaceSlug, release?.SpaceSlug);
  return release?.TargetID ?? '';
}

/** Who published a Release, or their id when the response did not expand them. */
export function releaseUserName(user: UserRead | undefined, userId: string | undefined): string {
  return user?.Username || user?.DisplayName || userId || '';
}

/** A Warn Release Trigger that failed on what a Release bundles. */
export interface ReleaseWarning {
  /** The gate, `<space>/<trigger>/<function>`, as the Release records it. */
  gate: string;
  /** The bundled Units it found something in. */
  unitIds: string[];
}

/**
 * The Warn Release Triggers that failed on what a Release bundles, by gate, each
 * with the Units it found something in, as `cub release get` lists them.
 */
export function releaseWarnings(release: ReleaseRead | undefined): ReleaseWarning[] {
  const failed = release?.ValidationFailedUnitIDs ?? {};
  return Object.entries(release?.ValidationWarnings ?? {})
    .filter(([, on]) => on)
    .map(([gate]) => gate)
    .sort()
    .map((gate) => ({ gate, unitIds: failed[gate] ?? [] }));
}

/** The slugs of the Triggers that a Release's warnings name, to read the Triggers by. */
export function warningTriggerSlugs(warnings: readonly ReleaseWarning[]): string[] {
  const slugs = warnings
    .map((w) => parseGateName(w.gate).triggerSlug)
    .filter((slug) => slug !== '');
  return [...new Set(slugs)].sort();
}

/**
 * The Trigger behind a warning. A Release records no Trigger IDs, so it is the Trigger whose Space
 * and slug the gate name holds. A Trigger renamed, moved or deleted since is not found.
 */
export function warningTrigger(
  gate: string,
  triggers: readonly TriggerRead[],
): TriggerRead | undefined {
  const keys = triggers.map((t) => ({
    triggerId: t.TriggerID ?? '',
    slug: t.Slug,
    spaceSlug: t.SpaceSlug,
  }));
  const triggerId = triggerIdOfGate(gate, undefined, keys);
  return triggerId ? triggers.find((t) => t.TriggerID === triggerId) : undefined;
}

/** A Unit a warning names, as `space/unit`, as the drawer names the Units a Release bundles. */
export interface WarningUnit {
  unitId: string;
  name: string;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * The Units a warning found something in, by name, and how many were not read back: a Unit
 * deleted since, or one the reader cannot see, has no name to show.
 */
export function warningUnits(
  unitIds: readonly string[],
  slugById: ReadonlyMap<string, string>,
  spaceSlug: string | undefined,
): { units: WarningUnit[]; missing: number } {
  const units: WarningUnit[] = [];
  for (const unitId of new Set(unitIds)) {
    const slug = slugById.get(unitId);
    if (slug) units.push({ unitId, name: spaceSlug ? `${spaceSlug}/${slug}` : slug });
  }
  units.sort((a, b) => collator.compare(a.name, b.name));
  return { units, missing: new Set(unitIds).size - units.length };
}
