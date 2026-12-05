// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type { ExtendedSpaceRead } from '@confighub/rtk-query';

import { spaceStatusLabel, type SpaceStatusWord } from '../model/fields';

/**
 * The lineage map of a Component: which Variant takes its configuration from which, read from each
 * Space's `UpstreamSpaceID` (the Space it was cloned from, or the one set since). Pure: no React,
 * no MUI, so it is tested without a browser.
 *
 * The map's shape follows the Components view's graph: the root (usually `base`), then one row per
 * Variant of the root that others take from (a Base, such as `prod`), with every Variant under it
 * as a mark. Variants that take from the root directly and have no takers share one row, the
 * root's. A deeper chain stays in the row of its first ancestor below the root.
 */

/** A Variant's worst condition, as the Components view's marks show it; null when the counts were not read. */
export type LineageMark = 'gated' | 'unreleased' | 'stale' | 'quiet';

export interface LineageNode {
  id: string;
  /** The Space's Variant label, or its slug. */
  name: string;
  /** No release Target: a Base, which is never released. */
  base: boolean;
  /** The Space it takes from, when that Space is in the same Component. */
  upstreamId: string | null;
  mark: LineageMark | null;
}

export interface LineageRow {
  /** The row's head: a Variant others take from, or the root for its direct takers. */
  head: LineageNode;
  /** Every Variant under the head, worst first, then by name. */
  members: LineageNode[];
}

export interface LineageMap {
  roots: LineageNode[];
  rows: LineageRow[];
  /** Map order, for ← and →: each root, then each row's head (when it is not a root) and its members. */
  order: LineageNode[];
  byId: ReadonlyMap<string, LineageNode>;
}

const MARK_RANK: Record<LineageMark, number> = { gated: 0, unreleased: 1, stale: 2, quiet: 3 };

const MARK_OF_STATUS: Record<SpaceStatusWord, LineageMark> = {
  Gated: 'gated',
  'Unreleased changes': 'unreleased',
  Stale: 'stale',
  'Up to date': 'quiet',
};

/**
 * The worst condition a Space's server counts show, as a mark; null when the Space was read without
 * them. It is the Status column's word, so the column, the fold and the marks cannot disagree.
 */
export function markOf(space: ExtendedSpaceRead): LineageMark | null {
  const status = spaceStatusLabel(space);
  return status ? MARK_OF_STATUS[status] : null;
}

/** The name a Variant goes by: its Variant label, falling back to the slug. */
export function variantName(space: ExtendedSpaceRead): string {
  return space.Space?.Labels?.Variant || space.Space?.Slug || '';
}

export function nodesOf(spaces: readonly ExtendedSpaceRead[]): LineageNode[] {
  const ids = new Set(spaces.map((s) => s.Space?.SpaceID).filter((id): id is string => !!id));
  return spaces.flatMap((s) => {
    const id = s.Space?.SpaceID;
    if (!id) return [];
    const up = s.Space?.UpstreamSpaceID;
    return [
      {
        id,
        name: variantName(s),
        base: !s.Space?.ReleaseTargetID,
        upstreamId: up && up !== id && ids.has(up) ? up : null,
        mark: markOf(s),
      },
    ];
  });
}

/** Where an environment comes in a promotion, by its usual names; others after these, by name. */
const STAGE_ORDER = [
  'dev',
  'development',
  'test',
  'qa',
  'uat',
  'stage',
  'staging',
  'preprod',
  'prod',
  'production',
];
const stageRank = (name: string) => {
  const i = STAGE_ORDER.indexOf(name.toLowerCase());
  return i < 0 ? STAGE_ORDER.length : i;
};
const byStage = (a: LineageNode, b: LineageNode) =>
  stageRank(a.name) - stageRank(b.name) || a.name.localeCompare(b.name);

const byWorst = (a: LineageNode, b: LineageNode) =>
  MARK_RANK[a.mark ?? 'quiet'] - MARK_RANK[b.mark ?? 'quiet'] || a.name.localeCompare(b.name);

export function buildLineage(nodes: readonly LineageNode[]): LineageMap {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kids = new Map<string, LineageNode[]>();
  for (const n of nodes)
    if (n.upstreamId) kids.set(n.upstreamId, [...(kids.get(n.upstreamId) ?? []), n]);
  // A cycle has no root; its members are each other's upstream. Break it at the first by name.
  const rootOf = (n: LineageNode): LineageNode => {
    const seen = new Set<string>();
    let cur = n;
    while (cur.upstreamId && !seen.has(cur.id)) {
      seen.add(cur.id);
      const up = byId.get(cur.upstreamId);
      if (!up) break;
      cur = up;
    }
    return cur;
  };
  const roots = [...new Set(nodes.map((n) => rootOf(n)))].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const descendants = (n: LineageNode, seen = new Set<string>([n.id])): LineageNode[] =>
    (kids.get(n.id) ?? []).flatMap((k) =>
      seen.has(k.id) ? [] : (seen.add(k.id), [k, ...descendants(k, seen)]),
    );
  const rows: LineageRow[] = [];
  for (const root of roots) {
    const direct = (kids.get(root.id) ?? []).filter((k) => k.id !== root.id);
    const heads = direct.filter((k) => (kids.get(k.id) ?? []).length > 0).sort(byStage);
    const leaves = direct.filter((k) => (kids.get(k.id) ?? []).length === 0).sort(byWorst);
    if (leaves.length) rows.push({ head: root, members: leaves });
    for (const head of heads) rows.push({ head, members: descendants(head).sort(byWorst) });
  }
  const order: LineageNode[] = [];
  const placed = new Set<string>();
  const put = (n: LineageNode) => {
    if (placed.has(n.id)) return;
    placed.add(n.id);
    order.push(n);
  };
  for (const root of roots) {
    put(root);
    for (const row of rows) {
      if (rootOf(row.head) !== root) continue;
      put(row.head);
      row.members.forEach(put);
    }
  }
  return { roots, rows, order, byId };
}

/** The chain from the root down to a Variant, for the folded map's one line. */
export function chainOf(map: LineageMap, id: string): LineageNode[] {
  const chain: LineageNode[] = [];
  const seen = new Set<string>();
  for (
    let n = map.byId.get(id);
    n && !seen.has(n.id);
    n = n.upstreamId ? map.byId.get(n.upstreamId) : undefined
  ) {
    seen.add(n.id);
    chain.unshift(n);
  }
  return chain;
}

/** Where a Variant sits: "4 of 14 under prod", for the map's foot. */
export function placeOf(
  map: LineageMap,
  id: string,
): { index: number; count: number; under: string } | null {
  const row = map.rows.find((r) => r.members.some((m) => m.id === id));
  if (!row) return null;
  return {
    index: row.members.findIndex((m) => m.id === id) + 1,
    count: row.members.length,
    under: row.head.name,
  };
}
