// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type { CompareUnit } from '@/pages/x/apps/compare/ComponentCompareSection';
import type { CompareColumnInput } from '@/pages/x/apps/compare/deploymentCompareModel';
import type { ExtendedSpaceRead } from '@confighub/rtk-query';

import { variantName } from '../variant-panel/lineage';
import type { SlotFace } from './columns';

/**
 * Compared Spaces as the grid reads them, which is its own model: a column per
 * Space, a row per Unit slug, the Unit of that slug in each Space side by side.
 * Pure: no React, no MUI, so it is tested without a browser.
 *
 * A Space is named by its Variant label, falling back to its slug, never by
 * an id. A cell that cannot answer says why: the Space's Units are still being
 * listed or read (`loading`), the Space holds no Unit of this slug
 * (`no-such-unit`), or the Unit holds no configuration (`empty-unit`).
 */

/** A Unit of a compared Space, as the list of its Units has it. */
export interface ListedUnit {
  unitId: string;
  slug: string;
}

/** One compared Space and what is known of its Units. */
export interface SpaceColumnSource {
  space: ExtendedSpaceRead;
  /** Its slot's letter, which its column keeps when another Space is left out. */
  letter: string;
  /** Its Units, once listed; undefined while they are being listed. */
  units: readonly ListedUnit[] | undefined;
}

/** A Unit's configuration as read: the text, '' for none, or undefined while it is being read. */
export type ReadOf = (unitId: string) => string | undefined;

export const spaceIdOf = (row: ExtendedSpaceRead): string => row.Space?.SpaceID ?? '';
const slugOf = (row: ExtendedSpaceRead) => row.Space?.Slug ?? '';
const componentOf = (row: ExtendedSpaceRead) =>
  row.Space?.ComponentID ? (row.Component?.Slug ?? '') : '';
const units = (n: number) => `${n} ${n === 1 ? 'Unit' : 'Units'}`;

/**
 * A column's head in two lines: the Variant name, then the Space's slug when
 * the name is a Variant label (two Components can both have a `prod`), else
 * its Component. None when there is nothing to put on the second line.
 */
export function spaceHeading(
  row: ExtendedSpaceRead,
): { primary: string; secondary: string } | undefined {
  const name = variantName(row);
  const secondary = name !== slugOf(row) ? slugOf(row) : componentOf(row);
  return secondary ? { primary: name, secondary } : undefined;
}

/** A slot card: the Variant name; the slug when it is not the name, and the Component; then how many Units. */
export function spaceFace(row: ExtendedSpaceRead, unitCount: number | undefined): SlotFace {
  const name = variantName(row);
  const slug = slugOf(row);
  const place = [name !== slug ? slug : '', componentOf(row)].filter(Boolean).join(' · ');
  return { label: name, place, tail: unitCount === undefined ? '' : units(unitCount), name };
}

/** "3 Variants of checkout", "prod of checkout", "2 Spaces in 2 Components", "2 Spaces". */
export function spaceCrumb(rows: readonly ExtendedSpaceRead[]): string {
  if (rows.length === 0) return '';
  const components = new Set(rows.map(componentOf));
  const [only] = components;
  if (rows.length === 1)
    return only ? `${variantName(rows[0])} of ${only}` : variantName(rows[0]);
  if (components.size === 1 && only) return `${rows.length} Variants of ${only}`;
  if (!components.has('')) return `${rows.length} Spaces in ${components.size} Components`;
  return `${rows.length} Spaces`;
}

/** The Spaces are not all Variants of one Component (or all of none), so their Units may not line up. */
export function spacesDiffer(rows: readonly ExtendedSpaceRead[]): boolean {
  return new Set(rows.map((r) => r.Space?.ComponentID ?? '')).size > 1;
}

function column(source: SpaceColumnSource, slug: string, readOf: ReadOf): CompareColumnInput {
  const { space, letter } = source;
  const name = variantName(space);
  const unit = source.units?.find((u) => u.slug === slug);
  const data = unit ? readOf(unit.unitId) : undefined;
  return {
    deploymentId: spaceIdOf(space),
    label: name,
    displayName: name !== slugOf(space) ? slugOf(space) : undefined,
    letter,
    heading: spaceHeading(space),
    unitId: unit?.unitId,
    data: data || undefined,
    unavailable: !source.units
      ? 'loading'
      : !unit
        ? 'no-such-unit'
        : data === undefined
          ? 'loading'
          : data === ''
            ? 'empty-unit'
            : undefined,
  };
}

/**
 * The grid's input: one entry per Unit slug any compared Space holds, each
 * with a column per Space in slot order. Slugs come in the order the slots
 * first hold them (each Space's by slug), so a Unit only a later Space holds
 * still gets its row, after the ones slot A holds.
 */
export function spaceCompareUnits(
  sources: readonly SpaceColumnSource[],
  readOf: ReadOf,
): CompareUnit[] {
  const slugs: string[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    const bySlug = [...(source.units ?? [])].sort((a, b) => a.slug.localeCompare(b.slug));
    for (const { slug } of bySlug) {
      if (seen.has(slug)) continue;
      seen.add(slug);
      slugs.push(slug);
    }
  }
  return slugs.map((slug) => ({
    slug,
    columns: sources.map((source) => column(source, slug, readOf)),
  }));
}
