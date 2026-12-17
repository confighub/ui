// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * An experimental browser of a Component's configuration: the Components tree, then a column each
 * for its Variants, a Variant's Units and a Unit's resources, and the configuration itself in the
 * room that is left. Each step is in the address.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { type GroupableFieldCatalog, LABEL_PREFIX } from '@/components/group-nav';
import { useComponentSlugs } from '@/hooks/useComponentSlugs';
import { useUnitDataMap } from '@/hooks/useUnitData';
import { useChangeWorkflowNames } from '@/pages/change-orders/useChangeWorkflowNames';
import {
  type SpaceRead,
  useListAllTargetsQuery,
  useListAllUnitsQuery,
} from '@confighub/rtk-query';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import Box from '@mui/material/Box';

import { LABEL_VARIANT } from '../apps/componentData';
import {
  COMPONENT_CATALOG,
  COMPONENT_DEFAULT_LEVELS,
  COMPONENT_FIELD,
  COMPONENT_ICON_MAP,
  COMPONENT_WORKFLOW_LEVEL,
  getComponentGroupValue,
  getComponentLabelKeyCounts,
  getComponentLabelKeys,
  normalizeComponentLevels,
  workflowSlugsForGrouping,
} from '../apps/componentGroupFields';
import { type ComponentNavItem, buildComponentNavItems } from '../apps/componentIndex';
import { useListComponentSpacesQuery } from '../apps/componentSpacesApi';
import { componentTheme as t } from '../apps/componentTheme';
import { useComponentSpaces } from '../apps/useComponentSpaces';
import {
  ChangesPane,
  type ChangesScope,
  type ReleasesPlacement,
  type VariantCell,
} from './ChangesPane';
import { Column, ColumnNote, type ColumnRow, ColumnRows, Panel } from './Columns';
import { CompareView, DiffCount } from './CompareView';
import { DocumentView, type DocumentViewProps } from './DocumentView';
import { GroupedList } from './GroupedList';
import { type DiffCounts, type DocResource, countDifferences } from './docModel';
import { type ColumnsSelection, columnsHref, readSelection } from './hrefs';
import { labelKeysOf } from './labelKeys';

type Fold = 'components' | 'variants' | 'units' | 'resources';

const NO_RESOURCES: DocResource[] = [];

/** A Variant as the Variants column lists it. */
interface VariantNode {
  slug: string;
  /** The Space's Variant label, or its slug. */
  label: string;
  /** No release Target: a base, which is never released. */
  base: boolean;
  /** The release Target's name, for a deployment whose Target was read. */
  target?: string;
  /** 0 for a Variant that takes from none in this Component. */
  depth: number;
}

/**
 * A Component's Variants two ways: by name with the bases first, and as the tree of which takes
 * its configuration from which (`UpstreamSpaceID`), each under the one it takes from.
 */
function variantNodes(
  spaces: readonly SpaceRead[],
  targetSlug: ReadonlyMap<string, string>,
): { list: VariantNode[]; tree: VariantNode[] } {
  const byId = new Map<string, SpaceRead>();
  for (const space of spaces) if (space.SpaceID && space.Slug) byId.set(space.SpaceID, space);
  const node = (space: SpaceRead, depth: number): VariantNode => ({
    slug: space.Slug,
    label: space.Labels?.[LABEL_VARIANT] || space.Slug,
    base: !space.ReleaseTargetID,
    target: space.ReleaseTargetID ? targetSlug.get(space.ReleaseTargetID) : undefined,
    depth,
  });
  const order = (a: SpaceRead, b: SpaceRead) =>
    Number(!!a.ReleaseTargetID) - Number(!!b.ReleaseTargetID) ||
    node(a, 0).label.localeCompare(node(b, 0).label);
  const all = [...byId.values()].sort(order);

  const children = new Map<string, SpaceRead[]>();
  const roots: SpaceRead[] = [];
  for (const space of all) {
    const up = space.UpstreamSpaceID;
    if (up && up !== space.SpaceID && byId.has(up))
      children.set(up, [...(children.get(up) ?? []), space]);
    else roots.push(space);
  }
  const tree: VariantNode[] = [];
  const seen = new Set<string>();
  const walk = (space: SpaceRead, depth: number) => {
    if (!space.SpaceID || seen.has(space.SpaceID)) return;
    seen.add(space.SpaceID);
    tree.push(node(space, depth));
    for (const child of children.get(space.SpaceID) ?? []) walk(child, depth + 1);
  };
  for (const root of roots) walk(root, 0);
  // Variants that only take from each other have no root; list them rather than lose them.
  for (const space of all) walk(space, 0);
  return { list: all.map((space) => node(space, 0)), tree };
}

/** Hollow for a base, filled for a deployment. */
const KindMark = ({ base, target }: { base: boolean; target?: string }) => (
  <Box
    role='img'
    aria-label={base ? 'Base' : 'Deployment'}
    title={
      base
        ? 'Base: has no release Target'
        : `Deployment${target ? `: releases to ${target}` : ''}`
    }
    sx={{
      flex: '0 0 8px',
      height: 8,
      borderRadius: '50%',
      boxSizing: 'border-box',
      border: `1.5px solid ${base ? t.fgSubtle : t.success}`,
      background: base ? 'transparent' : t.success,
    }}
  />
);

const ModeSwitch = ({
  mode,
  onChange,
}: {
  mode: 'tree' | 'list';
  onChange: (mode: 'tree' | 'list') => void;
}) => (
  <Box
    sx={{
      display: 'inline-flex',
      border: `1px solid ${t.borderDefault}`,
      borderRadius: `${t.radiusSm}px`,
      overflow: 'hidden',
    }}
  >
    {(['tree', 'list'] as const).map((option) => (
      <Box
        key={option}
        component='button'
        type='button'
        aria-pressed={mode === option}
        onClick={() => onChange(option)}
        data-testid={`variants-mode-${option}`}
        sx={{
          all: 'unset',
          px: '7px',
          py: '1px',
          fontFamily: t.fontSans,
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: 0,
          textTransform: 'none',
          cursor: 'pointer',
          color: mode === option ? t.fgDefault : t.fgSubtle,
          background: mode === option ? t.bgInset : 'transparent',
          '&:hover': { color: t.fgDefault },
          '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}`, outlineOffset: -2 },
        }}
      >
        {option === 'tree' ? 'Tree' : 'List'}
      </Box>
    ))}
  </Box>
);

/** A Target's own Space, as a field to group Targets by. */
const TARGET_SPACE_FIELD = 'Space';
const TARGET_CATALOG: GroupableFieldCatalog = {
  staticCategories: [
    { header: 'Target', fields: [{ field: TARGET_SPACE_FIELD, label: 'Space' }] },
  ],
  fieldLabels: { [TARGET_SPACE_FIELD]: 'Space' },
};
/** Spaces in no Component are grouped by their labels alone. */
const NO_FIELDS_CATALOG: GroupableFieldCatalog = { staticCategories: [], fieldLabels: {} };

const labelOf = (labels: Record<string, string>, field: string): string =>
  field.startsWith(LABEL_PREFIX) ? (labels[field.slice(LABEL_PREFIX.length)] ?? '') : '';

/** A toolchain's name for a panel: the YAML format, being the usual one, is left unsaid. */
const toolchainTitle = (toolchain: string) => toolchain.replace(/\/YAML$/, '');

type TargetItem = {
  key: string;
  slug: string;
  spaceSlug: string;
  labels: Record<string, string>;
  spaces: {
    Space?: { SpaceID?: string };
    UnreleasedUnitCount?: number;
    UpgradableUnitCount?: number;
  }[];
};
const targetId = (item: TargetItem) => item.key;
const targetCount = (item: TargetItem) => item.spaces.length;
const targetValue = (item: TargetItem, field: string) =>
  field === TARGET_SPACE_FIELD ? item.spaceSlug : labelOf(item.labels, field);

type LooseSpaceItem = { slug: string; labels: Record<string, string> };
const looseSpaceId = (item: LooseSpaceItem) => item.slug;
const looseSpaceValue = (item: LooseSpaceItem, field: string) => labelOf(item.labels, field);

const componentId = (item: ComponentNavItem) => item.slug;
const componentCount = (item: ComponentNavItem) => item.spaces.length;

export const ConfigColumnsPage = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const selection = useMemo(() => readSelection(params), [params]);

  const {
    componentById,
    isLoaded: componentsLoaded,
    isError: componentsError,
  } = useComponentSlugs();
  const { spaces, isSpacesLoaded, isSpacesError, isSummaryLoaded, retrySpaces } =
    useComponentSpaces(null);
  const items = useMemo(
    () =>
      buildComponentNavItems(
        componentById,
        spaces.filter((s) => s.Space?.ComponentID),
      ),
    [componentById, spaces],
  );

  const [levels, setLevels] = useState<string[]>(COMPONENT_DEFAULT_LEVELS);
  // The status fields read the Spaces' summary counts, and the workflow field the ChangeWorkflows'
  // names, which are fetched only while it is a level.
  const workflowNames = useChangeWorkflowNames(!levels.includes(COMPONENT_WORKFLOW_LEVEL));
  const workflowSlugById = workflowSlugsForGrouping(workflowNames);
  const componentValue = useCallback(
    (item: ComponentNavItem, field: string) =>
      getComponentGroupValue(item, field, { isSummaryLoaded, workflowSlugById }),
    [isSummaryLoaded, workflowSlugById],
  );
  const labelKeys = useMemo(() => getComponentLabelKeys(items), [items]);
  const labelKeyCounts = useMemo(() => getComponentLabelKeyCounts(items), [items]);

  // A fold the person chose wins.
  const [chosenFolds, setChosenFolds] = useState<Partial<Record<Fold, boolean>>>({});
  // A column with nothing picked in it stays open, whatever was chosen before: it is where the
  // page is asking the person to pick.
  const picked: Record<Fold, boolean> = {
    components: !!(selection.component || selection.target || selection.space),
    variants: !!selection.space,
    units: !!selection.unit,
    resources: true,
  };
  // Otherwise, with a Unit open, columns fold from the left, and only as many as it takes to
  // leave the document room. Room is kept for a Resources column, so one arriving moves nothing.
  const pageRef = useRef<HTMLDivElement>(null);
  const [pageWidth, setPageWidth] = useState(0);
  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    setPageWidth(page.clientWidth);
    const observer = new ResizeObserver(() => setPageWidth(page.clientWidth));
    observer.observe(page);
    return () => observer.disconnect();
  }, []);
  const hasVariantsColumn = !!(selection.component || selection.target);
  const autoFolds = useMemo((): Partial<Record<Fold, boolean>> => {
    if (!selection.unit || !pageWidth) return {};
    const viewport = window.innerWidth;
    const clamp = (min: number, share: number, max: number) =>
      Math.min(Math.max(min, viewport * share), max);
    const column = clamp(160, 0.15, 230);
    const widths = {
      components: clamp(200, 0.18, 280),
      variants: hasVariantsColumn ? column : 0,
    };
    const state = {
      components: chosenFolds.components ?? false,
      variants: chosenFolds.variants ?? false,
    };
    const needed = () =>
      (state.components ? FOLDED_WIDTH : widths.components) +
      (state.variants && widths.variants ? FOLDED_WIDTH : widths.variants) +
      2 * column +
      DOCUMENT_MIN_WIDTH;
    for (const fold of ['components', 'variants'] as const) {
      if (needed() <= pageWidth) break;
      if (chosenFolds[fold] === undefined) state[fold] = true;
    }
    return state;
  }, [selection.unit, pageWidth, hasVariantsColumn, chosenFolds]);
  const folded = (fold: Fold): boolean =>
    picked[fold] && (chosenFolds[fold] ?? autoFolds[fold] ?? false);
  const toggle = (fold: Fold) => () =>
    setChosenFolds((prev) => ({ ...prev, [fold]: !folded(fold) }));

  const component = items.find((item) => item.slug === selection.component);
  // What the tree needs of each Variant's Space and the Components tree does not read: the Space
  // it takes from, and its release Target.
  const lineageQuery = useListComponentSpacesQuery(
    {
      select: 'SpaceID,Slug,Labels,UpstreamSpaceID,ReleaseTargetID',
      where: `ComponentID = '${component?.id}'`,
    },
    { skip: !component },
  );
  const targetsQuery = useListAllTargetsQuery({ include: 'SpaceID' });
  const variants = useMemo(() => {
    const targetSlug = new Map<string, string>();
    for (const target of targetsQuery.currentData ?? []) {
      if (target.Target?.TargetID) targetSlug.set(target.Target.TargetID, target.Target.Slug);
    }
    return variantNodes(
      (lineageQuery.currentData ?? component?.spaces ?? []).flatMap((s) =>
        s.Space ? [s.Space] : [],
      ),
      targetSlug,
    );
  }, [lineageQuery.currentData, targetsQuery.currentData, component]);
  const deepest = variants.tree.reduce((max, v) => Math.max(max, v.depth), 0);
  // A Component of one base and its direct Variants gains nothing from the tree but an indent.
  // Where the Releases pane sits, which the experiment lets a person try each way.
  const [placement, setPlacement] = useState<Layout>(readPlacement);
  const place = (next: Layout) => {
    setPlacement(next);
    try {
      localStorage.setItem(PLACEMENT_KEY, next);
    } catch {
      // Remembering the choice is a convenience.
    }
  };
  // With `tracks` there is no pane: a Variant leads on to its Units or to its Releases.
  const tracks = placement === 'tracks';
  const onReleases =
    tracks &&
    selection.track === 'releases' &&
    !!selection.space &&
    !selection.unit &&
    !selection.with;
  // With `modes` the page as a whole is on the Releases or on the configuration, and the
  // columns before the Units only narrow what either shows. A Unit is configuration.
  const modes = placement === 'modes';
  const onConfig =
    modes && (!!selection.unit || !!selection.with || selection.track === 'config');
  // The way the page is on stays the same from one Component or Variant to the next.
  const carried = modes ? (onConfig ? 'config' : undefined) : selection.track;
  const navTrack = onConfig ? ('config' as const) : undefined;
  const [chosenVariantMode, setVariantMode] = useState<'tree' | 'list'>();
  const variantMode = chosenVariantMode ?? (deepest > 1 ? 'tree' : 'list');
  const variantRows = useMemo(
    (): ColumnRow[] =>
      (variantMode === 'tree' ? variants.tree : variants.list).map((v) => ({
        key: v.slug,
        label: v.label,
        // One line a row, so the indent reads as a tree: the Space's slug is in the hover, and in
        // the document's title once the Variant is open.
        detail: v.target ? `→ ${v.target}` : undefined,
        detailInline: true,
        title: v.slug,
        depth: variantMode === 'tree' ? v.depth : 0,
        leading: <KindMark base={v.base} target={v.target} />,
        // The way on that was last taken stays taken from one Variant to the next.
        href: columnsHref({
          component: selection.component,
          space: v.slug,
          track: carried,
        }),
        // With Command or Control held, a second Variant is picked to compare the first with;
        // again on it, it is let go.
        altHref:
          selection.space && v.slug !== selection.space
            ? columnsHref({
                component: selection.component,
                space: selection.space,
                with: v.slug === selection.with ? undefined : v.slug,
                unit: selection.unit,
                track: v.slug === selection.with ? carried : undefined,
              })
            : undefined,
      })),
    [
      variants,
      variantMode,
      selection.component,
      selection.space,
      selection.with,
      selection.unit,
      carried,
    ],
  );

  // A Space in no Component is reached by following a value to its source, such as a Unit of
  // facts a Link reads. It opens here too, named by its Space alone.
  // What the first pane's selection is: a Component, a Target, or a Space in no Component.
  const mode = selection.target
    ? 'target'
    : selection.component
      ? 'component'
      : selection.space
        ? 'space'
        : 'none';
  const looseSpace = mode === 'space';
  const looseSpaces = useMemo(
    () =>
      spaces
        .flatMap((s) =>
          s.Space?.Slug && !s.Space.ComponentID
            ? [{ slug: s.Space.Slug, labels: s.Space.Labels ?? {} }]
            : [],
        )
        .sort((a, b) => a.slug.localeCompare(b.slug)),
    [spaces],
  );
  const spaceLabels = useMemo(
    () => labelKeysOf(looseSpaces.map((s) => s.labels)),
    [looseSpaces],
  );
  const [spaceLevels, setSpaceLevels] = useState<string[]>([]);

  // Each Target with the Spaces released to it. A Target's slug repeats across Spaces, so it is
  // named with its Space.
  const targets = useMemo(() => {
    const spacesByTarget = new Map<string, typeof spaces>();
    for (const s of spaces) {
      const id = s.Space?.ReleaseTargetID;
      if (id) spacesByTarget.set(id, [...(spacesByTarget.get(id) ?? []), s]);
    }
    return (targetsQuery.currentData ?? [])
      .flatMap((entry) => {
        const id = entry.Target?.TargetID;
        const spaceSlug = entry.Space?.Slug;
        if (!id || !entry.Target || !spaceSlug) return [];
        return [
          {
            key: `${spaceSlug}/${entry.Target.Slug}`,
            slug: entry.Target.Slug,
            spaceSlug,
            labels: entry.Target.Labels ?? {},
            spaces: spacesByTarget.get(id) ?? [],
          },
        ];
      })
      .sort((a, b) => a.key.localeCompare(b.key));
  }, [targetsQuery.currentData, spaces]);
  const target = targets.find((item) => item.key === selection.target);
  const targetLabels = useMemo(
    () => labelKeysOf(targets.map((item) => item.labels)),
    [targets],
  );
  const [targetLevels, setTargetLevels] = useState<string[]>([TARGET_SPACE_FIELD]);
  const openComponent = useCallback(
    (slug: string) => navigate(columnsHref({ component: slug, track: navTrack })),
    [navigate, navTrack],
  );
  // Under its Space the Target's own name is enough; anywhere else the name repeats across
  // Spaces, so the Space goes in front.
  const targetLabel = useCallback(
    (item: TargetItem) => (targetLevels.includes(TARGET_SPACE_FIELD) ? item.slug : item.key),
    [targetLevels],
  );
  const openTarget = useCallback(
    (key: string) => navigate(columnsHref({ target: key, track: navTrack })),
    [navigate, navTrack],
  );
  const openSpace = useCallback(
    (slug: string) => navigate(columnsHref({ space: slug, track: navTrack })),
    [navigate, navTrack],
  );
  const clearSelection = useCallback(
    () => navigate(columnsHref({ track: navTrack })),
    [navigate, navTrack],
  );
  const deploymentRows = useMemo(
    (): ColumnRow[] =>
      (target?.spaces ?? [])
        .flatMap((s) => {
          const slug = s.Space?.Slug;
          if (!slug) return [];
          const componentSlug = s.Space?.ComponentID
            ? componentById.get(s.Space.ComponentID)?.Slug
            : undefined;
          const variant = s.Space?.Labels?.[LABEL_VARIANT];
          return [
            {
              key: slug,
              label: componentSlug ? `${componentSlug} / ${variant || slug}` : slug,
              title: slug,
              href: columnsHref({
                target: selection.target,
                space: slug,
                track: carried,
              }),
              altHref:
                selection.space && slug !== selection.space
                  ? columnsHref({
                      target: selection.target,
                      space: selection.space,
                      with: slug === selection.with ? undefined : slug,
                      unit: selection.unit,
                      track: slug === selection.with ? carried : undefined,
                    })
                  : undefined,
            },
          ];
        })
        .sort((a, b) => a.label.localeCompare(b.label)),
    [
      target,
      componentById,
      selection.target,
      selection.space,
      selection.with,
      selection.unit,
      carried,
    ],
  );

  // A panel the person opened or closed stays so; otherwise the one holding the selection is open.
  type PanelKey = 'components' | 'targets' | 'spaces';
  const [chosenPanels, setChosenPanels] = useState<Partial<Record<PanelKey, boolean>>>({});
  const panelOpen = (panel: PanelKey): boolean =>
    chosenPanels[panel] ??
    (panel === 'components'
      ? mode === 'component' || mode === 'none'
      : panel === 'targets'
        ? mode === 'target'
        : mode === 'space');
  const togglePanel = (panel: PanelKey) => () =>
    setChosenPanels((prev) => ({ ...prev, [panel]: !panelOpen(panel) }));

  const space = (mode === 'component' ? (component?.spaces ?? []) : spaces).find(
    (s) => s.Space?.Slug === selection.space,
  )?.Space;
  const spaceId = space?.SpaceID;
  const unitsQuery = useListAllUnitsQuery(
    { where: `SpaceID = '${spaceId}'` },
    { skip: !spaceId },
  );
  const units = useMemo(
    () =>
      (unitsQuery.currentData ?? [])
        .flatMap((u) => (u.Unit ? [u.Unit] : []))
        .sort((a, b) => a.Slug.localeCompare(b.Slug)),
    [unitsQuery.currentData],
  );
  // A second Variant the first is compared with, Unit by Unit of the same name.
  const compareSpace =
    selection.with && spaceId
      ? spaces.find((s) => s.Space?.Slug === selection.with)?.Space
      : undefined;
  const compareSpaceId = compareSpace?.SpaceID;
  // Whether differences in guarded fields are left out of a comparison: they are meant to be.
  const [hideGuarded, setHideGuarded] = useState(true);
  const comparing = !!spaceId && !!compareSpaceId;
  const compareUnitsQuery = useListAllUnitsQuery(
    { where: `SpaceID = '${compareSpaceId}'` },
    { skip: !comparing },
  );
  const compareUnits = useMemo(
    () =>
      comparing
        ? (compareUnitsQuery.currentData ?? []).flatMap((u) => (u.Unit ? [u.Unit] : []))
        : NO_UNITS,
    [comparing, compareUnitsQuery.currentData],
  );
  const unitsRead =
    !!unitsQuery.currentData && (!comparing || !!compareUnitsQuery.currentData);
  const comparedIds = useMemo(
    () => (comparing && unitsRead ? [...units, ...compareUnits].map((u) => u.UnitID) : []),
    [comparing, unitsRead, units, compareUnits],
  );
  const compareData = useUnitDataMap(comparedIds);
  const compareReady = comparedIds.length > 0 && comparedIds.every(compareData.answered);
  const variantLabel = (
    found: { Slug?: string; Labels?: Record<string, string> } | undefined,
  ) => found?.Labels?.[LABEL_VARIANT] || found?.Slug || '';
  const shownLabel = variantLabel(space);
  const baseLabel = variantLabel(compareSpace);
  // How each Unit differs between the two, by its name; unset until both are read.
  const unitDiffs = useMemo(() => {
    const bySlug = new Map<string, { only?: 'shown' | 'base'; counts?: DiffCounts }>();
    if (!comparing || !compareReady) return bySlug;
    const inBase = new Map(compareUnits.map((u) => [u.Slug, u]));
    for (const u of units) {
      const other = inBase.get(u.Slug);
      bySlug.set(
        u.Slug,
        other
          ? {
              counts: countDifferences(
                compareData.dataFor(u.UnitID),
                compareData.dataFor(other.UnitID),
                u.PathAnnotations,
                other.PathAnnotations,
                hideGuarded,
              ),
            }
          : { only: 'shown' },
      );
    }
    for (const u of compareUnits)
      if (!bySlug.has(u.Slug)) bySlug.set(u.Slug, { only: 'base' });
    return bySlug;
  }, [comparing, compareReady, units, compareUnits, compareData, hideGuarded]);
  // The Units of each toolchain, in a panel of its own. In a comparison, those of either Variant,
  // each with how it differs.
  const unitPanels = useMemo(() => {
    const byToolchain = new Map<string, ColumnRow[]>();
    const listed = comparing
      ? [
          ...units,
          ...compareUnits.filter((u) => !units.some((own) => own.Slug === u.Slug)),
        ].sort((a, b) => a.Slug.localeCompare(b.Slug))
      : units;
    for (const unit of listed) {
      const rows = byToolchain.get(unit.ToolchainType) ?? [];
      const diff = unitDiffs.get(unit.Slug);
      rows.push({
        key: unit.Slug,
        label: unit.Slug,
        href: columnsHref({
          component: selection.component,
          space: selection.space,
          with: comparing ? selection.with : undefined,
          target: selection.target,
          unit: unit.Slug,
        }),
        trailing: diff && (
          <UnitDiffMark
            only={
              diff.only === 'shown' ? shownLabel : diff.only === 'base' ? baseLabel : undefined
            }
            counts={diff.counts}
          />
        ),
      });
      byToolchain.set(unit.ToolchainType, rows);
    }
    return [...byToolchain.entries()]
      .map(([toolchain, rows]) => ({ toolchain, title: toolchainTitle(toolchain), rows }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [
    units,
    compareUnits,
    comparing,
    unitDiffs,
    shownLabel,
    baseLabel,
    selection.component,
    selection.target,
    selection.space,
    selection.with,
  ]);
  const [closedToolchains, setClosedToolchains] = useState<ReadonlySet<string>>(new Set());
  const toggleToolchain = (toolchain: string) => () =>
    setClosedToolchains((closed) => {
      const next = new Set(closed);
      if (!next.delete(toolchain)) next.add(toolchain);
      return next;
    });
  const unit = units.find((u) => u.Slug === selection.unit);
  const compareUnit = comparing
    ? compareUnits.find((u) => u.Slug === selection.unit)
    : undefined;

  // The open Unit's resources, as its document read them.
  const [resourcesOf, setResourcesOf] = useState<{
    unitId: string;
    resources: DocResource[];
  }>();
  // What the resources read belong to: the open Unit, or in a comparison the pair of them.
  const unitId = comparing
    ? selection.unit && `${unit?.UnitID ?? ''}/${compareUnit?.UnitID ?? ''}`
    : unit?.UnitID;
  const handleResources = useCallback(
    (resources: DocResource[]) => {
      if (unitId) setResourcesOf({ unitId, resources });
    },
    [unitId],
  );
  const resourcesRead = resourcesOf?.unitId === unitId;
  // Only what the document names by type and name is a resource to pick.
  const resources = useMemo(
    () =>
      resourcesRead
        ? (resourcesOf?.resources ?? []).filter((r) => r.type && r.name)
        : NO_RESOURCES,
    [resourcesRead, resourcesOf],
  );
  // A list of one resource offers nothing to pick, so the column waits for a second.
  const hasResources = resources.length > 1;
  const resourceRows = useMemo(
    (): ColumnRow[] =>
      resources.map((resource) => ({
        key: resource.key,
        label: resource.name,
        detail: resource.kind,
        href: columnsHref({
          component: selection.component,
          space: selection.space,
          with: comparing ? selection.with : undefined,
          target: selection.target,
          unit: selection.unit,
          resource: resource.key,
        }),
        trailing: resource.differs && <UnitDiffMark counts={resource.differs} />,
      })),
    [
      resources,
      comparing,
      selection.component,
      selection.target,
      selection.space,
      selection.with,
      selection.unit,
    ],
  );

  // A Unit's address here: by its Space's Component, or by its Space alone when it is in none.
  // Undefined for a Space this page did not read.
  const componentOfSpace = useMemo(() => {
    const bySpace = new Map<string, string | undefined>();
    for (const s of spaces) if (s.Space?.Slug) bySpace.set(s.Space.Slug, undefined);
    for (const item of items) {
      for (const s of item.spaces) if (s.Space?.Slug) bySpace.set(s.Space.Slug, item.slug);
    }
    return bySpace;
  }, [items, spaces]);
  // What the changes pane lists: the Variant when one is picked, else all of what the first pane
  // has selected, else everything.
  const changesScope = useMemo((): ChangesScope | undefined => {
    const counted = (
      list: {
        Space?: { SpaceID?: string };
        UnreleasedUnitCount?: number;
        UpgradableUnitCount?: number;
      }[],
    ) =>
      isSummaryLoaded
        ? {
            unreleased: list.filter((s) => (s.UnreleasedUnitCount ?? 0) > 0).length,
            unreleasedSpaceIds: list.flatMap((s) =>
              (s.UnreleasedUnitCount ?? 0) > 0 && s.Space?.SpaceID ? [s.Space.SpaceID] : [],
            ),
            upgradable: list.reduce((n, s) => n + (s.UpgradableUnitCount ?? 0), 0),
          }
        : {};
    const ids = (list: { Space?: { SpaceID?: string } }[]) =>
      list.flatMap((s) => (s.Space?.SpaceID ? [s.Space.SpaceID] : []));
    if (selection.space) {
      if (!spaceId) return undefined;
      const picked = spaces.filter((s) => s.Space?.SpaceID === spaceId);
      return {
        label: `in ${selection.space}`,
        spaceIds: [spaceId],
        oneSpace: true,
        subject: picked[0]?.Space?.Labels?.[LABEL_VARIANT] || selection.space,
        ...counted(picked),
      };
    }
    if (mode === 'component') {
      if (!component) return undefined;
      return {
        label: `in ${component.slug}`,
        spaceIds: ids(component.spaces),
        ...counted(component.spaces),
      };
    }
    if (mode === 'target') {
      if (!target) return undefined;
      return {
        label: `released to ${target.slug}`,
        spaceIds: ids(target.spaces),
        ...counted(target.spaces),
      };
    }
    return { label: 'everywhere', ...counted(spaces) };
  }, [selection.space, spaceId, spaces, mode, component, target, isSummaryLoaded]);
  const spaceSlugById = useMemo(
    () =>
      new Map(
        spaces.flatMap((s): [string, string][] =>
          s.Space?.SpaceID && s.Space.Slug ? [[s.Space.SpaceID, s.Space.Slug]] : [],
        ),
      ),
    [spaces],
  );
  // A Space as a row of the pane names it: the Variant alone inside its Component, else with it.
  const variantOf = useCallback(
    (spaceSlug: string): VariantCell | undefined => {
      const found = spaces.find((s) => s.Space?.Slug === spaceSlug)?.Space;
      if (!found) return undefined;
      const inComponent = componentOfSpace.get(spaceSlug);
      const variant = found.Labels?.[LABEL_VARIANT] || spaceSlug;
      return {
        label: mode === 'component' || !inComponent ? variant : `${inComponent} / ${variant}`,
        href: columnsHref({
          component: mode === 'target' ? undefined : inComponent,
          target: mode === 'target' ? selection.target : undefined,
          space: spaceSlug,
          track: tracks ? 'releases' : undefined,
        }),
        mark: <KindMark base={!found.ReleaseTargetID} />,
      };
    },
    [spaces, componentOfSpace, mode, selection.target, tracks],
  );
  const [chosenChangesOpen, setChosenChangesOpen] = useState<boolean>();
  // The pane makes way for the document once a Unit is open, unless a change in it opened the Unit.
  const changesOpen = chosenChangesOpen ?? (!selection.unit || !!selection.rev);
  // In the detail area the pane is a strip above the document: opened at one Revision of a Unit,
  // it closes again when the address moves to another.
  const shownKey = `${selection.space ?? ''}/${selection.unit ?? ''}/${selection.rev ?? ''}/${selection.since ?? ''}`;
  const [detailOpenAt, setDetailOpenAt] = useState<string>();
  const detailOpen = detailOpenAt === shownKey;
  const changedUnitHref = useCallback(
    (spaceSlug: string, unitSlug: string, rev: number, since?: number) =>
      columnsHref({
        component: mode === 'target' ? undefined : componentOfSpace.get(spaceSlug),
        target: mode === 'target' ? selection.target : undefined,
        space: spaceSlug,
        unit: unitSlug,
        rev,
        since,
      }),
    [mode, componentOfSpace, selection.target],
  );
  const unitHref = useCallback<DocumentViewProps['unitHref']>(
    ({ spaceSlug, unitSlug, path, pathResource }) => {
      return componentOfSpace.has(spaceSlug)
        ? columnsHref({
            component: componentOfSpace.get(spaceSlug),
            space: spaceSlug,
            unit: unitSlug,
            path,
            pathResource,
          })
        : undefined;
    },
    [componentOfSpace],
  );

  const docSelection: ColumnsSelection = selection;
  const treeLoading =
    !(componentsLoaded && isSpacesLoaded) && !(componentsError || isSpacesError);

  const hasDocument = !!unit?.UnitID && !!spaceId && !comparing;
  const variantAddress = {
    component: mode === 'target' ? undefined : selection.component,
    target: mode === 'target' ? selection.target : undefined,
    space: selection.space,
  };
  // A Unit opened from the Releases is a step onto the other way, which the document shows
  // with a bar that leads back.
  const releasesBack = columnsHref({
    ...variantAddress,
    track: tracks && selection.space ? 'releases' : undefined,
  });
  const releaseLinkState = useCallback(
    (spaceSlug: string, release?: string) => {
      const variant = variantOf(spaceSlug)?.label ?? spaceSlug;
      return {
        followed: [
          {
            label:
              release === 'pending'
                ? `Not yet released in ${variant}`
                : release
                  ? `Release ${release} of ${variant}`
                  : `Releases of ${variant}`,
            field: '',
            href: releasesBack,
          },
        ],
      };
    },
    [variantOf, releasesBack],
  );
  const trackSwitch = (
    <LinkSwitch
      label='What to list for this Variant'
      testId='track-switch'
      options={[
        { label: 'Units', href: columnsHref(variantAddress), on: !onReleases },
        {
          label: 'Releases',
          href: columnsHref({ ...variantAddress, track: 'releases' }),
          on: onReleases,
          dot: !!changesScope?.unreleased,
        },
      ]}
    />
  );
  const pageSwitch = (
    <LinkSwitch
      label='What this page shows'
      testId='page-switch'
      options={[
        {
          label: 'Releases',
          href: columnsHref(variantAddress),
          on: !onConfig,
          dot: !!changesScope?.unreleased,
        },
        {
          label: 'Configuration',
          href: columnsHref({ ...variantAddress, track: 'config' }),
          on: onConfig,
        },
      ]}
    />
  );
  const releasesPane = (
    <ChangesPane
      scope={changesScope}
      open={
        modes || (placement === 'detail' || tracks ? !hasDocument || detailOpen : changesOpen)
      }
      onToggle={
        modes
          ? keepOpen
          : placement === 'detail' || tracks
            ? () => setDetailOpenAt(detailOpen ? undefined : shownKey)
            : () => setChosenChangesOpen(!changesOpen)
      }
      // Beside a document the pane is a strip above it, which opens by pushing the document down.
      placement={
        tracks || placement === 'modes'
          ? 'detail'
          : placement === 'detail' && hasDocument
            ? 'top'
            : placement
      }
      headerEnd={modes ? undefined : <PlacementSwitch value={placement} onChange={place} />}
      heading={
        modes ? (
          <Box
            sx={{
              fontFamily: t.fontSans,
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: t.fgMuted,
            }}
          >
            Releases
          </Box>
        ) : tracks && selection.space ? (
          trackSwitch
        ) : undefined
      }
      linkState={tracks || modes ? releaseLinkState : undefined}
      unitHref={changedUnitHref}
      spaceSlugById={spaceSlugById}
      variantOf={variantOf}
      // The per-Space counts are polled slowly, so a publish asks for them at once.
      onPublished={retrySpaces}
      shown={{ space: selection.space, unit: selection.unit, rev: selection.rev }}
    />
  );
  const sideHref = (spaceSlug: string | undefined, has: boolean) =>
    has && selection.unit
      ? columnsHref({
          component: mode === 'target' ? undefined : selection.component,
          target: mode === 'target' ? selection.target : undefined,
          space: spaceSlug,
          unit: selection.unit,
        })
      : undefined;
  const differing = [...unitDiffs.values()].filter(
    (d) => d.only || !d.counts || d.counts.added + d.counts.removed > 0,
  ).length;
  const compareArea = !comparing ? null : selection.unit && (unit || compareUnit) ? (
    <CompareView
      key={selection.unit}
      unitSlug={selection.unit}
      shown={{
        label: shownLabel,
        text: unit ? compareData.dataFor(unit.UnitID) : undefined,
        guards: unit?.PathAnnotations,
        href: sideHref(selection.space, !!unit),
      }}
      base={{
        label: baseLabel,
        text: compareUnit ? compareData.dataFor(compareUnit.UnitID) : undefined,
        guards: compareUnit?.PathAnnotations,
        href: sideHref(selection.with, !!compareUnit),
      }}
      state={compareData.isError ? 'error' : compareReady ? 'ready' : 'loading'}
      resourceKey={selection.resource}
      swapHref={columnsHref({
        ...variantAddress,
        space: selection.with,
        with: selection.space,
        unit: selection.unit,
      })}
      hideGuarded={hideGuarded}
      onHideGuarded={setHideGuarded}
      onResources={handleResources}
    />
  ) : (
    <Box
      data-testid='compare-summary'
      sx={{
        flex: 1,
        minWidth: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: t.bgSubtle,
        fontFamily: t.fontSans,
        fontSize: 13,
        color: t.fgSubtle,
      }}
    >
      {compareData.isError || compareUnitsQuery.isError
        ? 'Could not read both Variants.'
        : !compareReady
          ? `Comparing ${shownLabel} with ${baseLabel}…`
          : selection.unit
            ? 'Neither Variant has a Unit of this name.'
            : differing === 0
              ? `${shownLabel} and ${baseLabel} hold the same configuration.`
              : `${shownLabel} compared with ${baseLabel}: ${differing} of ${unitDiffs.size} Units differ. Pick a Unit.`}
    </Box>
  );
  const documentView = unit?.UnitID && spaceId && (
    <DocumentView
      key={unit.UnitID}
      spaceId={spaceId}
      unitId={unit.UnitID}
      spaceSlug={selection.space ?? ''}
      unitSlug={unit.Slug}
      hasUpstream={!!unit.UpstreamUnitID}
      selection={docSelection}
      unitHref={unitHref}
      onResources={handleResources}
    />
  );

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        width: '100%',
        minHeight: 0,
        overflow: 'hidden',
      }}
      data-testid='config-columns'
      ref={pageRef}
    >
      {modes && (
        <Box
          sx={{
            flex: '0 0 auto',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            px: '10px',
            py: '5px',
            borderBottom: `1px solid ${t.borderDefault}`,
            background: t.bgSubtle,
          }}
        >
          {pageSwitch}
          <Box sx={{ flex: 1 }} />
          <PlacementSwitch value={placement} onChange={place} />
        </Box>
      )}
      <Box sx={{ flex: 1, display: 'flex', width: '100%', minHeight: 0, overflow: 'hidden' }}>
        {folded('components') ? (
          <Column
            title={mode === 'target' ? 'Targets' : looseSpace ? 'Spaces' : 'Components'}
            rows={[]}
            selectedLabel={
              mode === 'target'
                ? target?.slug
                : looseSpace
                  ? selection.space
                  : selection.component
            }
            folded
            onToggleFold={toggle('components')}
            emptyText=''
            testId='column-components'
          />
        ) : (
          <Box
            data-testid='column-components'
            sx={{
              flex: '0 0 auto',
              width: 'clamp(200px, 18vw, 280px)',
              display: 'flex',
              flexDirection: 'column',
              minHeight: 0,
              borderRight: `1px solid ${t.borderDefault}`,
            }}
          >
            <Panel
              title='Components'
              count={items.length}
              open={panelOpen('components')}
              onToggle={togglePanel('components')}
              testId='panel-components'
              action={
                <Box
                  component='button'
                  type='button'
                  onClick={toggle('components')}
                  aria-label='Fold this pane'
                  data-testid='column-components-fold'
                  sx={{
                    all: 'unset',
                    display: 'flex',
                    p: '3px',
                    borderRadius: `${t.radiusSm}px`,
                    cursor: 'pointer',
                    color: t.fgSubtle,
                    '&:hover': { background: t.bgInset, color: t.fgDefault },
                    '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}` },
                  }}
                >
                  <ChevronLeftIcon sx={{ fontSize: 16 }} />
                </Box>
              }
            >
              {componentsError || isSpacesError ? (
                <ColumnNote tone='error'>Could not load the Components.</ColumnNote>
              ) : (
                <GroupedList
                  items={items}
                  getId={componentId}
                  getCount={componentCount}
                  getValue={componentValue}
                  levels={levels}
                  onEditLevels={(next) => setLevels(normalizeComponentLevels(next))}
                  labelKeys={labelKeys}
                  labelKeyCounts={labelKeyCounts}
                  catalog={COMPONENT_CATALOG}
                  iconMap={COMPONENT_ICON_MAP}
                  leafIconField={COMPONENT_FIELD}
                  selectedId={mode === 'component' ? selection.component : undefined}
                  onOpen={openComponent}
                  onAll={clearSelection}
                  allLabel='All'
                  isLoading={treeLoading}
                  testId='components'
                />
              )}
            </Panel>
            <Panel
              title='Targets'
              count={targetsQuery.currentData ? targets.length : undefined}
              open={panelOpen('targets')}
              onToggle={togglePanel('targets')}
              testId='panel-targets'
            >
              {targetsQuery.isError ? (
                <ColumnNote tone='error'>Could not load the Targets.</ColumnNote>
              ) : !targetsQuery.currentData ? (
                <ColumnNote>Loading…</ColumnNote>
              ) : targets.length === 0 ? (
                <ColumnNote>No Targets.</ColumnNote>
              ) : (
                <GroupedList
                  items={targets}
                  getId={targetId}
                  getLabel={targetLabel}
                  getCount={targetCount}
                  getValue={targetValue}
                  levels={targetLevels}
                  onEditLevels={setTargetLevels}
                  labelKeys={targetLabels.keys}
                  labelKeyCounts={targetLabels.counts}
                  catalog={TARGET_CATALOG}
                  leafIconField='Target'
                  selectedId={mode === 'target' ? selection.target : undefined}
                  onOpen={openTarget}
                  onAll={clearSelection}
                  allLabel='All'
                  testId='targets'
                />
              )}
            </Panel>
            <Panel
              title='Spaces in no Component'
              count={looseSpaces.length}
              open={panelOpen('spaces')}
              onToggle={togglePanel('spaces')}
              testId='panel-spaces'
            >
              {looseSpaces.length === 0 ? (
                <ColumnNote>Every Space is in a Component.</ColumnNote>
              ) : (
                <GroupedList
                  items={looseSpaces}
                  getId={looseSpaceId}
                  getValue={looseSpaceValue}
                  levels={spaceLevels}
                  onEditLevels={setSpaceLevels}
                  labelKeys={spaceLabels.keys}
                  labelKeyCounts={spaceLabels.counts}
                  catalog={NO_FIELDS_CATALOG}
                  leafIconField='Space'
                  selectedId={looseSpace ? selection.space : undefined}
                  onOpen={openSpace}
                  onAll={clearSelection}
                  allLabel='All'
                  testId='spaces'
                />
              )}
            </Panel>
          </Box>
        )}

        <Box
          sx={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}
        >
          {placement === 'top' && !comparing && releasesPane}
          <Box sx={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
            {mode === 'target' && (
              <Column
                title='Deployments'
                rows={deploymentRows}
                selectedKey={selection.space}
                selectedLabel={selection.space}
                folded={folded('variants')}
                onToggleFold={toggle('variants')}
                state={treeLoading || !targetsQuery.currentData ? 'loading' : 'ready'}
                emptyText={
                  target ? 'Nothing releases to this Target.' : 'No Target of this name.'
                }
                testId='column-deployments'
              />
            )}

            {mode === 'component' && (
              <Column
                title='Variants'
                heading={
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Box sx={{ flex: 1 }}>Variants</Box>
                    <ModeSwitch mode={variantMode} onChange={setVariantMode} />
                  </Box>
                }
                rows={variantRows}
                selectedKey={selection.space}
                alsoKey={comparing ? selection.with : undefined}
                footer={
                  selection.space && (
                    <ColumnNote>
                      {comparing
                        ? `Compared with ${baseLabel}. ⌘-click it again to stop.`
                        : '⌘-click another Variant to compare.'}
                    </ColumnNote>
                  )
                }
                selectedLabel={space?.Labels?.[LABEL_VARIANT] || selection.space}
                folded={folded('variants')}
                onToggleFold={toggle('variants')}
                state={treeLoading ? 'loading' : 'ready'}
                emptyText={
                  component ? 'This Component has no Variants.' : 'No Component of this name.'
                }
                testId='column-variants'
              />
            )}

            {selection.space && (modes ? onConfig : !onReleases) && (
              <Column
                title='Units'
                heading={tracks ? trackSwitch : undefined}
                rows={[]}
                selectedKey={selection.unit}
                selectedLabel={selection.unit}
                folded={folded('units')}
                onToggleFold={toggle('units')}
                state={
                  !spaceId
                    ? treeLoading
                      ? 'loading'
                      : 'ready'
                    : unitsQuery.isError
                      ? 'error'
                      : unitsQuery.currentData
                        ? 'ready'
                        : 'loading'
                }
                emptyText={
                  spaceId
                    ? `This ${looseSpace ? 'Space' : 'Variant'} has no Units.`
                    : `No ${looseSpace ? 'Space' : 'Variant'} of this name.`
                }
                testId='column-units'
              >
                {unitPanels.length > 0
                  ? unitPanels.map((panel) => (
                      <Panel
                        key={panel.toolchain}
                        title={panel.title}
                        count={panel.rows.length}
                        open={!closedToolchains.has(panel.toolchain)}
                        onToggle={toggleToolchain(panel.toolchain)}
                        testId='panel-toolchain'
                      >
                        <ColumnRows
                          rows={panel.rows}
                          selectedKey={selection.unit}
                          testId='column-units'
                        />
                      </Panel>
                    ))
                  : undefined}
              </Column>
            )}

            {selection.unit && (unit || compareUnit) && hasResources && (
              <Column
                title='Resources'
                rows={resourceRows}
                selectedKey={selection.resource}
                selectedLabel={resources.find((r) => r.key === selection.resource)?.name}
                folded={folded('resources')}
                onToggleFold={toggle('resources')}
                state={resourcesOf?.unitId === unitId ? 'ready' : 'loading'}
                emptyText='No resources.'
                testId='column-resources'
              />
            )}

            {comparing ? (
              compareArea
            ) : placement === 'detail' ? (
              <Box
                sx={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: 0,
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                {releasesPane}
                {hasDocument && (
                  <Box
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      minHeight: 0,
                      display: 'flex',
                    }}
                  >
                    {documentView}
                  </Box>
                )}
              </Box>
            ) : hasDocument ? (
              documentView
            ) : (tracks && (!selection.space || onReleases)) || (modes && !onConfig) ? (
              releasesPane
            ) : (
              <Box
                sx={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: t.bgSubtle,
                  fontFamily: t.fontSans,
                  fontSize: 13,
                  color: t.fgSubtle,
                }}
              >
                {selection.unit && spaceId && unitsQuery.currentData
                  ? 'No Unit of this name.'
                  : mode === 'none'
                    ? 'Pick a Component, a Target or a Space.'
                    : mode === 'target' && !selection.space
                      ? 'Pick a deployment.'
                      : !selection.space
                        ? 'Pick a Variant.'
                        : 'Pick a Unit to read its configuration.'}
              </Box>
            )}
          </Box>
          {placement === 'bottom' && !comparing && releasesPane}
          {((tracks && (hasDocument || (!!selection.space && !onReleases))) ||
            (comparing && !modes)) && (
            <Box
              sx={{
                flex: '0 0 auto',
                display: 'flex',
                justifyContent: 'flex-end',
                py: '3px',
                borderTop: `1px solid ${t.borderMuted}`,
                background: t.bgSubtle,
              }}
            >
              <PlacementSwitch value={placement} onChange={place} />
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  );
};

/** A folded column's width, and the least a document is left with before columns fold for it. */
const FOLDED_WIDTH = 30;
const DOCUMENT_MIN_WIDTH = 700;

const NO_UNITS: never[] = [];

/** How a Unit or a resource differs between the two Variants compared, at the end of its row. */
const UnitDiffMark = ({
  only,
  counts,
}: {
  /** The one Variant that has it, when the other does not. */
  only?: string;
  counts?: DiffCounts;
}) =>
  only ? (
    <Box
      data-testid='diff-only'
      sx={{ flex: '0 0 auto', fontSize: 11, fontWeight: 500, color: t.attentionEmphasis }}
    >
      only in {only}
    </Box>
  ) : !counts ? null : counts.added + counts.removed === 0 && counts.guarded > 0 ? (
    <Box
      data-testid='diff-guarded-only'
      title='Differs only in fields that a guard covers'
      sx={{ flex: '0 0 auto', fontSize: 11, fontWeight: 500, color: t.heldInk }}
    >
      guarded only
    </Box>
  ) : counts.added + counts.removed === 0 ? (
    <Box
      data-testid='diff-same'
      sx={{ flex: '0 0 auto', fontSize: 11, fontWeight: 500, color: t.fgSubtle }}
    >
      same
    </Box>
  ) : (
    <DiffCount added={counts.added} removed={counts.removed} />
  );

const PLACEMENT_KEY = 'confighub:x-config:releases-placement';
type Layout = ReleasesPlacement | 'tracks' | 'modes';
const keepOpen = () => undefined;
const PLACEMENTS: { value: Layout; label: string }[] = [
  { value: 'top', label: 'Top' },
  { value: 'bottom', label: 'Bottom' },
  { value: 'detail', label: 'Detail' },
  { value: 'tracks', label: 'Tracks' },
  { value: 'modes', label: 'Modes' },
];

function readPlacement(): Layout {
  try {
    const stored = localStorage.getItem(PLACEMENT_KEY);
    return PLACEMENTS.find((p) => p.value === stored)?.value ?? 'bottom';
  } catch {
    return 'bottom';
  }
}

/** A choice between views that each have an address, drawn as one control. */
const LinkSwitch = ({
  label,
  testId,
  options,
}: {
  label: string;
  testId: string;
  /** `dot` marks the view as having unreleased changes. */
  options: { label: string; href: string; on: boolean; dot?: boolean }[];
}) => (
  <Box
    role='group'
    aria-label={label}
    data-testid={testId}
    sx={{
      display: 'inline-flex',
      border: `1px solid ${t.borderDefault}`,
      borderRadius: `${t.radiusSm}px`,
      overflow: 'hidden',
    }}
  >
    {options.map((option) => (
      <Box
        key={option.label}
        component={Link}
        to={option.href}
        aria-current={option.on ? 'true' : undefined}
        title={option.dot ? 'Has unreleased changes' : undefined}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          px: '8px',
          py: '2px',
          textDecoration: 'none',
          fontFamily: t.fontSans,
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: 0,
          textTransform: 'none',
          color: option.on ? t.fgDefault : t.fgSubtle,
          background: option.on ? t.bgInset : 'transparent',
          '&:hover': { color: t.fgDefault },
          '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}`, outlineOffset: -2 },
        }}
      >
        {option.label}
        {option.dot && (
          <Box
            aria-hidden
            sx={{ width: 7, height: 7, borderRadius: '50%', background: t.attention }}
          />
        )}
      </Box>
    ))}
  </Box>
);

/** Where the Releases go. Part of the experiment: it is here to compare the layouts. */
const PlacementSwitch = ({
  value,
  onChange,
}: {
  value: Layout;
  onChange: (next: Layout) => void;
}) => (
  <Box
    role='group'
    aria-label='Where the Releases pane sits'
    data-testid='releases-placement'
    sx={{ flex: '0 0 auto', display: 'flex', gap: '2px', px: '8px' }}
  >
    {PLACEMENTS.map((p) => (
      <Box
        key={p.value}
        component='button'
        type='button'
        aria-pressed={value === p.value}
        onClick={() => onChange(p.value)}
        sx={{
          all: 'unset',
          boxSizing: 'border-box',
          px: '8px',
          height: 22,
          display: 'inline-flex',
          alignItems: 'center',
          borderRadius: `${t.radiusSm}px`,
          fontFamily: t.fontSans,
          fontSize: 11,
          fontWeight: 600,
          cursor: 'pointer',
          color: value === p.value ? t.fgDefault : t.fgSubtle,
          background: value === p.value ? t.bgInset : 'transparent',
          '&:hover': { color: t.fgDefault },
          '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}` },
        }}
      >
        {p.label}
      </Box>
    ))}
  </Box>
);

export default ConfigColumnsPage;
