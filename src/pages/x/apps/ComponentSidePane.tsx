// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import {
  Suspense,
  lazy,
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react';

import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import CloseIcon from '@mui/icons-material/Close';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import SearchIcon from '@mui/icons-material/Search';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import { InfoPeekTooltip } from '@/components/info-peek/InfoPeek';
import { useLeaveGuard } from '@/components/trail/LeaveGuard';
import { useAnalytics } from '@/hooks/useAnalytics';
import CircularProgress from '@mui/material/CircularProgress';
import Skeleton from '@mui/material/Skeleton';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { styled } from '@mui/material/styles';

import { useListAllUnitsQuery, type ExtendedTargetRead, type PathAnnotationList, type ResourceGuards } from '@confighub/rtk-query';

import { unitOffersOverview } from '@/components/resource-overview/overviewAvailability';
import { useUnitMutationSourcesMap } from '@/hooks/useUnitData';

import { deliveriesOf, deliveryHref } from '../../delivery/deliveryGraph';
import { useDeliveryResources } from '../../delivery/useDeliveryResources';
import type { FieldPathMeta } from './configParser';
import { ComponentToolbar } from './ComponentToolbar';
import { CONFIG_VIEW_NAME } from './configViewName';
import { CompareColumnDnd } from './compare/CompareColumnDnd';
import { ComponentCompareSection, type CompareUnit } from './compare/ComponentCompareSection';
import { DeploymentSelectors, type DeploymentOption } from './compare/DeploymentSelectors';
import { resourceAliasesFromMutationSources, type ResourceAliasIndex } from './compare/identityPaths';
import { buildFieldPathMeta } from './configParser';
import { pathContainsArrayIndex } from './componentKeyUtils';
import { buildProtectedPathLookup } from './protectedPaths';
import type { StagedCommitPayload, StagedCommitResult } from './spec-sheet/staging/types';
import { ChromePeek, PaneTitleRow } from './PaneChrome';
import { quietIconButtonSx } from './paneChromeStyles';
import { SpaceSettingsSheet, type SpaceSettingsFooterState, type SpaceSettingsSheetHandle } from './SpaceSettingsSheet';
import {
  BottomBar,
  ChevronIcon,
  ErrorCard,
  ErrorDetail,
  ErrorHeader,
  PaneContainer,
  PaneContent,
  ResizeHandle,
  UnitRow,
  bottomBarPrimaryButtonSx,
  bottomBarTextButtonSx,
} from './diffStyles';
import { formatTimeAgo, stageKeyPath } from './diffTree';
import { SheetSkeleton } from './spec-sheet/SheetSkeleton';
import { hasUnreleasedChanges } from './spec-sheet/unreleasedKeys';
import { UnreleasedKeysProbe } from './spec-sheet/UnreleasedKeysProbe';
import { UpgradingIcon } from './flow-graph/DeploymentFlowNode';
import { SpecSheet } from './spec-sheet/SpecSheet';
import { useUnitStagingStore } from './spec-sheet/staging/useUnitStagingStore';
import { buildSheetCommit } from './spec-sheet/staging/commitPayload';
import { buildProtectionEdits } from './spec-sheet/staging/protectionPayload';
import { isStagedDeleteSentinel } from './spec-sheet/staging/types';
import { commitPlan, footerVerb, stagedCounts, stagedValueKeys } from './spec-sheet/staging/stagingReducer';
import { HeavyUnitGate, HeavyUnitLoading, UnitSourceOverrideBar } from './HeavyUnitGate';
import { isHeavyUnitData, shouldDeferUnitPaint } from './unitSizeGuard';
import { computeTotalAllFields, changesScopeKeys, countChanges, countLogicalChanges, countSelectableUpgradeFields, countUpgradeChanges, countUpgradableBadgeFields, hasRealUpgrade, selectAllUpgradeKeys } from './entryBuilders';
import { upgradeButtonState } from './upgradeButtonState';
import { buildDeploymentMap } from './componentData';
import { componentTheme } from './componentTheme';
import { isMultiComponent } from './flow-graph/componentFrames';
import { README_UNIT_SLUG } from './readme';
import { ReadmePane } from './ReadmePane';
import { DECLARED_BAR_ID, ReleasesPane } from './ReleasesPane';
import { NameInput, PaneButton } from './releasePaneStyles';
import { useResourceCounts } from './useResourceCounts';
import { RELEASE_DIFF_HEAD, useReleaseDiff } from './useReleaseDiff';
import type { ReleaseUnitRef } from './useReleaseMagnitudes';
import { RELEASE_FRESH_SETTLE_MS, useFreshSignal } from './useFreshSignal';
import { UnitDetailsPane } from './UnitDetailsPane';
import { UnitHeader } from './UnitHeader';
import type { UnitMetaPatch } from './unit-details/types';
import type {
  ApplyEntryWithGates,
  MergedUnit,
  PaneUnit,
  ComponentDeployment,
  UpgradeEntry,
  VariationEntry,
} from './componentTypes';
import type { ReleaseActions } from './useReleaseActions';
import type { ChangeSetEntry } from './useChangeSetEntries';
import type { HiddenUnitsState, PaneFilterMode, PaneScopeFilter, PaneUnitScope, PaneViewMode } from './ComponentToolbar';
import { changeSetLabel, isChangeSetOpenHere } from './changeSets';
import { ChangeSetCloseBar, ChangeSetWaitNotice } from './ChangeSetPaneNotices';
import { GateCountBadge } from './gates/GateCountBadge';
import type { Gate } from './gates/gateModel';
import type { FieldOrigin } from './gates/gateOrigin';
import { GatesPane } from './gates/GatesPane';
import { useComponentGates } from './gates/useComponentGates';

// Lazy-loaded: pulls in CodeEditor -> @monaco-editor/react, monaco-editor, and
// monaco-yaml (a multi-MB stack with a module-level initMonaco() side effect).
// Source view is opt-in (the user must switch the pane to "Source view"), so
// none of this should be part of the /components route's initial chunk — it's
// only fetched the first time viewMode becomes 'source' below. Named-export
// modules need the `.then` adapter since React.lazy expects a default export.
const ComponentSourceSection = lazy(() =>
  import('./ComponentSourceSection').then((m) => ({ default: m.ComponentSourceSection })),
);
// Lazy-loaded for the same reason: the friendly views of every resource kind,
// and the YAML parser they read with, are only needed once the pane is switched
// to Overview.
const ComponentOverviewSection = lazy(() =>
  import('./ComponentOverviewSection').then((m) => ({ default: m.ComponentOverviewSection })),
);

// ============================================================================
// CONSTANTS
// ============================================================================

const MIN_SIZE = 250;
const MAX_PERCENT = 1;
/** Stable empty-array reference: the unreleased diff reads nothing while the Releases tab isn't active. */
const EMPTY_UNIT_IDS: string[] = [];
/** Stable empty-Set reference so `expansionState` doesn't churn while no search is active. */
const EMPTY_STRING_SET: Set<string> = new Set();
/** Stable identity, so an untouched selection with no releases yet does not
    hand the pane a new array on every render. */
const EMPTY_RELEASE_SELECTION: readonly string[] = [];

/** Stable identity for "nothing extra is being compared", so memos downstream don't churn. */
const EMPTY_COMPARE_IDS: readonly string[] = [];

/** Under this pane width the chrome is narrow: the search is an icon, the single Target an icon only. */
const NARROW_PANE_PX = 560;
/** How long a fold of the title and tabs rows ignores the scroll it causes (one or two frames). */
const CHROME_FOLD_LOCK_MS = 80;


// ============================================================================
// STYLED COMPONENTS — pane content tabs (Configuration / Releases / Readme)
// ============================================================================

/**
 * Only rendered when the selected deployment is release-enabled or has a
 * README.md Unit or Readme annotation (a Space with none of them has nothing
 * to switch between — its pane looks byte-identical to before this feature).
 * Dense, componentTheme-styled MUI Tabs — no existing Tabs usage in ui/src
 * shares componentTheme (ComponentActivityFeed etc. use the
 * default MUI palette), so this is styled from scratch to match the pane's
 * own rust-accent, Manrope, dense idiom rather than inheriting a mismatched
 * look.
 */
type PaneContentTab = 'summary' | 'config' | 'releases' | 'readme' | 'gates' | 'settings';

const PaneTabs = styled(Tabs)({
  minHeight: 36,
  height: 36,
  boxSizing: 'border-box',
  padding: '0 4px',
  borderTop: `1px solid ${componentTheme.borderMuted}`,
  borderBottom: `1px solid ${componentTheme.borderDefault}`,
  background: componentTheme.bgDefault,
  flexShrink: 0,
  '& .MuiTabs-indicator': {
    backgroundColor: componentTheme.accent,
    height: 2,
  },
});

const PaneTab = styled(Tab)({
  minHeight: 34,
  padding: '0 12px',
  '@container (max-width: 520px)': { padding: '0 9px' },
  fontSize: 13,
  fontWeight: 600,
  fontFamily: componentTheme.fontSans,
  textTransform: 'none',
  color: componentTheme.fgMuted,
  minWidth: 0,
  '&.Mui-selected': {
    color: componentTheme.accent,
  },
});

const TabFreshDot = styled('span')({
  display: 'inline-block',
  width: 6,
  height: 6,
  borderRadius: '50%',
  background: componentTheme.accent,
  marginLeft: 6,
});

// ============================================================================
// STYLED COMPONENTS — optional "Name this release" (plan 002)
// ============================================================================

/**
 * Collapsed-by-default notes disclosure, in the footer's action row beside
 * the release-name field. A plain one-click publish never opens it.
 */
const ReleaseNameToggle = styled('button', {
  shouldForwardProp: (p) => p !== '$expanded',
})<{ $expanded?: boolean }>(({ $expanded }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  flexShrink: 0,
  margin: 0,
  padding: '3px 6px',
  border: 'none',
  background: 'transparent',
  borderRadius: componentTheme.radiusSm,
  color: $expanded ? componentTheme.fgDefault : componentTheme.fgSubtle,
  fontSize: 11,
  fontWeight: 600,
  fontFamily: componentTheme.fontSans,
  letterSpacing: '.02em',
  cursor: 'pointer',
  width: 'fit-content',
  transition: 'color 0.15s',
  '&:hover': { color: componentTheme.fgDefault },
}));

/**
 * The notes field opens ABOVE the footer instead of growing it: `BottomBar`
 * is a fixed-height row shared with the Configuration tab, so an inline
 * textarea would overflow it.
 */
const ReleaseNameFields = styled(Box)({
  position: 'absolute',
  bottom: 'calc(100% + 8px)',
  right: 0,
  width: 'min(280px, 100%)',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: 8,
  zIndex: 6,
  background: componentTheme.bgDefault,
  border: `1px solid ${componentTheme.borderDefault}`,
  borderRadius: componentTheme.radiusMd,
  boxShadow: componentTheme.shadowMd,
});

// ============================================================================
// HELPERS
// ============================================================================

/**
 * The line under a deployment's name in the deployment selectors: how many
 * units it has and, once they have been counted, how many resources they hold.
 */
const deploymentSummary = (unitCount: number, resourceCount: number | undefined): string => {
  const units = `${unitCount} ${unitCount === 1 ? 'unit' : 'units'}`;
  if (resourceCount === undefined) return units;
  return `${units} · ${resourceCount} ${resourceCount === 1 ? 'resource' : 'resources'}`;
};

/** The pane state that decides whether a unit's values section is rendered. */
interface UnitExpansionState {
  collapsedGroups: Set<string>;
  forcedExpandedGroups: Set<string>;
  recentlyUpgradedUnitIds: Set<string>;
  /** Oversized units the user has explicitly asked to render (see `isUnitGated`). */
  materializedUnitIds: Set<string>;
  filterMode: PaneFilterMode;
  scopeFilter: PaneScopeFilter;
  /** How many units the selected node has, so a lone unit can open with nothing to click. */
  unitCount: number;
  /** Units whose DIFF/PATH content (not just their slug) matched the active search. */
  searchContentMatchedUnitIds: Set<string>;
}

/**
 * Whether the pane expands this unit — i.e. mounts its values section, which is
 * what MATERIALIZES the unit (parses its Data into per-document leaves).
 *
 * Unit rows start CLOSED. A pane that opens every unit buries the handful of rows
 * that actually need attention and pays a parse for all the rest, so a unit is
 * only opened unasked when the pane already knows there is something worth reading
 * inside it: a pending incoming upgrade while the Incoming tab is showing, the
 * result of an upgrade the user just committed, a match for an active scope
 * filter — picking 'local-overrides' or 'local-only' IS the request to see those
 * rows, so leaving them shut would answer it with nothing — a unit whose CONTENT
 * (not just its name) matched an active search, for the same reason — or the
 * unit is the only one the selected node has, where collapsing buys nothing
 * (there is no sibling row it would declutter) but costs an extra click.
 * Everything else waits for a click (`forcedExpandedGroups`), and
 * `collapsedGroups` overrides all of them — including a search match — so a
 * click can always close a row again, and typing a query never reopens a row
 * the user shut on purpose.
 *
 * Extracted so the row rendering and the field-count chip ask the SAME question —
 * a chip that disagreed with what is on screen would either under-count silently
 * or pay for parses of units nobody rendered.
 */
const isUnitExpandedInPane = (unit: MergedUnit, state: UnitExpansionState): boolean =>
  !state.collapsedGroups.has(unit.unitId) && (
    // Incoming and ChangeSet both show a unit's diff; a unit with one opens.
    (state.filterMode !== 'all' && !!unit.upgradeEntry) ||
    (state.scopeFilter === 'local-overrides' && (unit.variationEntry?.fieldDiffs.length ?? 0) > 0) ||
    ((state.scopeFilter === 'local-only' || state.scopeFilter === 'local-overrides') && (unit.variationEntry?.localOnlyKeys.length ?? 0) > 0) ||
    (state.scopeFilter === 'changes' && !!unit.applyEntry && !!unit.targetId) ||
    // Over-inclusive on purpose (same reasoning as 'local-overrides'): a unit
    // with zero live diffs has zero candidates for "kept", but a unit WITH
    // live diffs may or may not have any actually kept — expanding it either
    // way answers the filter request rather than risking a shut row.
    (state.scopeFilter === 'kept-on-merge' && (unit.variationEntry?.liveFieldDiffs.length ?? 0) > 0) ||
    state.searchContentMatchedUnitIds.has(unit.unitId) ||
    state.unitCount === 1 ||
    state.forcedExpandedGroups.has(unit.unitId) ||
    state.recentlyUpgradedUnitIds.has(unit.unitId)
  );

/**
 * Whether this unit's field tree is being HELD BACK because its payload is too
 * big to build without freezing the pane, and the user hasn't asked for it.
 *
 * Assessed from the configuration string's LENGTH only — no parse, no
 * parse. That is the whole value of the gate: the ~700ms of `parseAllDocuments`
 * on a multi-megabyte payload is a floor that cannot be optimized away, so the
 * only way to stop paying it is to never enter it.
 *
 * Independent of `viewMode` on purpose. The treeview swaps in the placeholder
 * card for a gated unit; the field-COUNT chip must also treat it as unparsed in
 * either view, because a unit we never decoded genuinely has no known field
 * count: the All count leaves it out.
 */
const isUnitGated = (unit: MergedUnit, materializedUnitIds: Set<string>): boolean =>
  !materializedUnitIds.has(unit.unitId) && isHeavyUnitData(unit.data);

/**
 * Whether the pane will actually BUILD this unit's field tree — i.e. pay the
 * decode + parse + tree build.
 *
 * Distinct from `isUnitExpandedInPane`: an oversized unit IS expanded (its body
 * is open, showing the placeholder card) but is NOT materialized. Anything that
 * would cost a parse must ask THIS question, not the expansion one — components.md
 * rule 4 (count, filter and dimming share one predicate) applies here too, and a
 * counter that parsed a unit the tree never rendered would pay exactly the cost
 * the gate exists to avoid.
 */
const isUnitMaterializedInPane = (unit: MergedUnit, state: UnitExpansionState): boolean =>
  isUnitExpandedInPane(unit, state) && !isUnitGated(unit, state.materializedUnitIds);

/**
 * Return a Set with `key` present or absent per `present`. Returns the same
 * reference when already in the desired state so React can skip the update.
 */
const setSetMember = (set: Set<string>, key: string, present: boolean): Set<string> => {
  if (set.has(key) === present) return set;
  const next = new Set(set);
  if (present) next.add(key);
  else next.delete(key);
  return next;
};

// ============================================================================
// TYPES
// ============================================================================

export interface ComponentSidePaneProps {
  upgradeEntries: UpgradeEntry[];
  allApplyEntries: ApplyEntryWithGates[];
  variationEntries: VariationEntry[];
  /**
   * What the selected Deployment's ChangeSets changed, one entry per unit
   * (`useChangeSetEntries`). Drawn by the ChangeSet filter, read-only, in the
   * Incoming view's style.
   */
  changeSetEntries?: ChangeSetEntry[];
  /** The ChangeSet entries are still being read. */
  isChangeSetLoading?: boolean;
  /** Why a unit's ChangeSet entry could not be read, by UnitID; such a unit shows the error. */
  changeSetErrorByUnitId?: ReadonlyMap<string, string>;
  /** Why an upgradable unit's upgrade preview could not be built, by UnitID; such a unit shows the error, not its rows. */
  upgradeErrorByUnitId?: ReadonlyMap<string, string>;
  /** Why what a unit differs from its upstream in could not be read, by UnitID; its header shows it. */
  variationErrorByUnitId?: ReadonlyMap<string, string>;
  /** Closes a ChangeSet on every unit it is open on; resolves true on success. */
  onCloseChangeSet?: (changeSetId: string) => Promise<boolean>;
  /** Opens a Deployment on the ChangeSet filter. */
  onOpenChangeSet?: (deploymentId: string) => void;
  deployments: ComponentDeployment[];
  /** Org-wide targets (from `useListAllTargetsQuery`) — the Space settings sheet filters these to OCI-provider ones for the release-target row. */
  targets: ExtendedTargetRead[];
  unitsByDeployment: Map<string, PaneUnit[]>;
  /** Which units the pane lists: those a Release publishes, or all of them. */
  unitScope: PaneUnitScope;
  onUnitScopeChange: (scope: PaneUnitScope) => void;
  /** Whether hidden units are listed too; `unitsByDeployment` holds them when they are. */
  includeHiddenUnits: boolean;
  onIncludeHiddenUnitsChange: (include: boolean) => void;
  hiddenUnitsState: HiddenUnitsState;
  hiddenUnitsError?: string;
  selectedDeploymentIds: Set<string>;
  /**
   * A deep-link request from a status-chip peek to focus a specific tab
   * ('config' → Configuration/upgradable, 'releases' → Releases). The monotonic
   * `nonce` lets a repeat request re-focus even when the node is already open.
   * `releaseNum`, set only by the release-stamp peek, asks the Releases tab
   * to scroll to and highlight that specific release.
   */
  tabFocus?: { id: string; tab: 'config' | 'releases' | 'changeset' | 'gates'; nonce: number; releaseNum?: number } | null;
  /** Selects another node in the pane on one of its tabs: "Fix in <origin Space>" of the Gates tab. */
  onOpenTab?: (deploymentId: string, tab: 'config' | 'gates') => void;
  width: number;
  defaultWidth: number;
  onWidthChange: (width: number) => void;
  layoutRef?: React.RefObject<HTMLDivElement | null>;
  isUpgrading?: boolean;
  isDryRunLoading?: boolean;
  /**
   * True while the units list is silently re-fetching in the background
   * (post-mutation invalidation or settle-window polling) — NOT the initial
   * load, which is handled by the pane's own loading state. Drives a subtle
   * header indicator only; it does not gate any interaction.
   */
  isRefreshing?: boolean;
  /** Cheap synchronous signal (revision-number compare) that the selected node has upgradable units. True the instant a node is selected, before the dry-run resolves. */
  hasUpgradableUnits?: boolean;
  /** True once the dry run for the currently-selected node has completed (or the node has no upgradable units). Distinguishes 'dry run not finished yet' from 'finished with zero upgradable fields'. */
  dryRunSettled?: boolean;
  dryRunPendingIds?: Set<string>;
  isResizing?: boolean;
  onResizeStart?: () => void;
  onResizeEnd?: () => void;
  error?: { title: string; detail: string; timestamp: Date } | null;
  onClearError?: () => void;
  successMessage?: string | null;
  filterUrl?: string;
  onClose?: () => void;
  /** Opens the inline variant composer for the selected deployment -- identical to hovering its node and pressing 'V'. */
  onCreateVariant?: (deploymentId: string) => void;
  /** Optimistic per-unit field overlay from useSetAttributesMutation, keyed by unitId. */
  fieldOverlay?: Map<string, Map<string, string | null>>;
  onSetFieldValue?: (unitId: string, spaceId: string, path: string, newValue: string, meta?: FieldPathMeta) => Promise<boolean>;
  onDeleteFieldValue?: (unitId: string, spaceId: string, path: string, meta?: FieldPathMeta) => Promise<void>;
  onSaveData?: (unitId: string, spaceId: string, newEncodedData: string) => Promise<void>;
  /**
   * Commit a single unit's STAGED upgrade batch in one network call:
   *  - { kind: 'upgrade-all' } → wholesale `upgrade: true` mutation for the unit
   *  - { kind: 'patch-data', data } → ONE bulkPatch{Data} with the merged data
   * Resolves true on success. The staging Upgrade button commits all staged units.
   */
  onCommitStaged?: (unitId: string, spaceId: string, payload: StagedCommitPayload) => Promise<StagedCommitResult>;
  /**
   * Commit a single unit's STAGED Keep on merge batch, as Override guard edits
   * (a separate revision from onCommitStaged; see handleConfirmCommit for the
   * order of the two). Resolves true on success.
   */
  onCommitProtection?: (unitId: string, spaceId: string, guards: ResourceGuards[]) => Promise<boolean>;
  /**
   * Persist a unit's Labels/Annotations (full-map replacement) for the inline
   * unit details pane. Resolves true on success.
   */
  onUpdateUnitMeta?: (unitId: string, spaceId: string, patch: UnitMetaPatch) => Promise<boolean>;
  /** Pan the canvas to the deployment node for the given spaceId. */
  onFocusDeployment?: (spaceId: string) => void;
  /**
   * Reports whether the open Space settings sheet currently has an unsaved
   * staged edit. Lets `AppComponentView` apply the same don't-silently-
   * discard guarantee the sheet's own footer already has to the close
   * routes IT owns — a node switch (clicking a different deployment) or the
   * pane's header close button — both of which change `selectedDeploymentIds`
   * and therefore unmount this component (and the sheet inside it) before
   * anything inside `ComponentSidePane` itself could intervene.
   */
  onSettingsDirtyChange?: (isDirty: boolean) => void;
  /**
   * Bundled release (publish/withdraw) state + handlers for the selected
   * deployment's Space, from `useReleaseActions`. Not yet rendered — the
   * Release button and history section land in U4/U5, gated on the winning
   * design mockup (RULE 14). Declared here now so the data/handler seam
   * (U1–U3) is complete and this prop's shape is settled ahead of time.
   */
  release?: ReleaseActions;
  /**
   * The deployments compared ALONGSIDE the open one, in slot order — slots B
   * onwards. Empty is the shipped pane: one deployment, one tree.
   */
  compareDeploymentIds?: readonly string[];
  /** The WHOLE comparison in slot order, the open deployment first, written as one URL patch. */
  onCompareSelectionChange?: (next: readonly string[]) => void;
  /**
   * Whether the bulk unit-configuration request is still in flight.
   *
   * The comparison needs this to tell a unit whose bytes have not arrived from
   * one that has none: both read as an empty string, and only this says which.
   */
  isUnitDataFetching?: boolean;
  /**
   * Fill the parent box: no resize edge and no left border. The View explorer's row panel, which
   * places and sizes it. `width` is still the drawn width, for the pane's narrow layouts.
   */
  fill?: boolean;
  /**
   * Moving to another Variant keeps the tab, the scope and the open Units (matched by slug), so
   * Variants can be read one after another at the same place: the View explorer's panel. The
   * Components page starts each Variant afresh.
   */
  keepPlaceOnSwitch?: boolean;
  /** Drawn under the title row and above the tabs (the View explorer's lineage map). */
  belowTitle?: ReactNode;
  /**
   * A Summary tab, the first, which a Variant opens on: the View explorer's status, actions and
   * details of the Variant. Its actions go to the pane's tabs through `pane`. The Components page
   * has none.
   */
  summary?: (pane: PaneSummaryApi) => ReactNode;
  /** Drawn at the top of Configuration's list (the View explorer's pinned fields). */
  configTop?: ReactNode;
  /** The host's buttons in the title row, and the Component's name before the Variant's even in a one-Component graph. */
  titleActions?: ReactNode;
  alwaysNameComponent?: boolean;
  /** Show a field of a Unit as a column of the View explorer's Spaces view; absent elsewhere. */
  onTogglePinField?: (field: PaneField) => void;
  isPinnedField?: (field: PaneField) => boolean;
}

/** Where a Summary's action takes the reader: a tab, or Configuration's Incoming scope (the upgrade). */
export type PaneGoal = 'incoming' | 'config' | 'releases' | 'gates' | 'settings';

export interface PaneSummaryApi {
  go: (to: PaneGoal) => void;
  /** The pane can go there for this Variant: it has Releases, gates, or changes to take. */
  has: (to: PaneGoal) => boolean;
  /** The Target the Variant releases to, by name. */
  targetName?: string;
  /** Start a new Variant that takes from this one (the title row's Create variant), where the pane offers it. */
  createVariant?: () => void;
}

/** A field of the open Variant: its Unit (by slug, the same in every Variant), resource and path. */
export interface PaneField {
  unitSlug: string;
  kind?: string;
  name?: string;
  path: string;
}

// ============================================================================
// ICONS
// ============================================================================

const ChevronRightIcon = () => (
  <svg viewBox='0 0 16 16' fill='none' stroke='currentColor' strokeWidth='2'>
    <path d='M6 4l4 4-4 4' />
  </svg>
);

/**
 * Content-shaped placeholder for the lazy-loaded {@link ComponentSourceSection}
 * (CodeEditor/Monaco chunk) while its dynamic import resolves. Mirrors ragged
 * code-line widths rather than a generic spinner, matching this file's
 * `upgradeLoading` skeleton below. The fetch is normally fast (a warm cache
 * after the first "Source view" click), so this is only visible briefly on
 * the first switch to Source view per page load.
 */
const CodeEditorFallback = () => (
  <Box sx={{ px: 2, py: 2, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
    {[92, 78, 85, 60, 90, 45, 82, 70].map((widthPct, i) => (
      <Skeleton
        key={i}
        variant='rounded'
        height={14}
        width={`${widthPct}%`}
        sx={{ bgcolor: componentTheme.bgInset, borderRadius: '4px' }}
      />
    ))}
  </Box>
);

/** The footer's Update: the theme's primary (rust), so it never reads as the violet Upgrade. */
const updateButtonSx = {
  ...bottomBarPrimaryButtonSx,
  backgroundColor: componentTheme.accent,
  '&:hover': { backgroundColor: componentTheme.accentEmphasis },
} as const;

// ============================================================================
// BOTTOM BAR BUTTON STYLES
// ============================================================================

// ============================================================================
// COMPONENT
// ============================================================================

export const ComponentSidePane = memo(
  ({
    upgradeEntries,
    allApplyEntries,
    variationEntries,
    changeSetEntries,
    isChangeSetLoading = false,
    changeSetErrorByUnitId,
    upgradeErrorByUnitId,
    variationErrorByUnitId,
    onCloseChangeSet,
    onOpenChangeSet,
    deployments,
    targets,
    unitsByDeployment,
    unitScope,
    onUnitScopeChange,
    includeHiddenUnits,
    onIncludeHiddenUnitsChange,
    hiddenUnitsState,
    hiddenUnitsError,
    selectedDeploymentIds,
    tabFocus,
    width,
    defaultWidth,
    onWidthChange,
    layoutRef,
    isUpgrading,
    isDryRunLoading,
    hasUpgradableUnits,
    dryRunPendingIds,
    isResizing,
    onResizeStart,
    onResizeEnd,
    error,
    onClearError,
    successMessage,
    filterUrl,
    onClose,
    onCreateVariant,
    onSaveData,
    onCommitStaged,
    onCommitProtection,
    onUpdateUnitMeta,
    onFocusDeployment,
    onOpenTab,
    onSettingsDirtyChange,
    release,
    compareDeploymentIds,
    onCompareSelectionChange,
    isUnitDataFetching,
    fill = false,
    keepPlaceOnSwitch = false,
    belowTitle,
    summary,
    configTop,
    titleActions,
    alwaysNameComponent = false,
    onTogglePinField,
    isPinnedField,
  }: ComponentSidePaneProps) => {
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
    // The unit selected for the inline details pane. Local presentation state —
    // does not affect the graph, Redux selection, or the parent. Set on slug
    // click, cleared on back/close and on node switch. The overview's other
    // local state (viewMode/filterMode/staging) is left untouched, so returning
    // via `onBack` restores the exact prior overview state.
    const [detailsUnit, setDetailsUnit] = useState<{ unitId: string; spaceId: string; slug: string } | null>(null);
    // Whether the open settings sheet has an unsaved staged edit right now —
    // reported up by SpaceSettingsSheet's onDirtyChange. Exists so every
    // close route (not just the sheet's own footer, which already makes
    // Discard a required first click before Close) can apply the same
    // don't-silently-discard guarantee. See confirmDiscardSettingsIfDirty
    // below and its two call sites (the cog) plus onSettingsDirtyChange
    // (bubbled to AppComponentView for the routes it owns: node switch,
    // the pane's own header close, status-chip peek jumps).
    const [isSettingsDirty, setIsSettingsDirty] = useState(false);
    // Imperative handle onto the open sheet's own Save/discardOrClose — the
    // BottomBar buttons below call these directly rather than this pane
    // re-implementing any staging logic. `sheetFooterState` is the read side
    // (dirty count, saving, error) the BottomBar needs to render those
    // buttons correctly; both replace the sheet's OWN footer, removed in
    // favor of this ONE footer showing contextual contents ("Replace the
    // upgrade footer with the save button. as a footer. style them the
    // same."). A ref, not a second lifted-state copy of the drafts
    // themselves, because the drafts have no reason to exist outside the
    // sheet — only the ACTIONS need to be reachable from here.
    const settingsSheetRef = useRef<SpaceSettingsSheetHandle>(null);
    const [sheetFooterState, setSheetFooterState] = useState<SpaceSettingsFooterState>({
      isDirty: false,
      dirtyCount: 0,
      isSaving: false,
      saveError: null,
    });
    const [forcedExpandedGroups, setForcedExpandedGroups] = useState<Set<string>>(new Set());
    const [filterText, setFilterText] = useState('');
    // Which deployment the dormant-revision-gap explainer banner was dismissed
    // for. Storing the id (rather than a boolean) makes the dismissal reset
    // itself when the selected component changes — no effect, no cleanup.
    const [dormantBannerDismissedFor, setDormantBannerDismissedFor] = useState<string | null>(null);
    // Which pane-content tab is showing — only meaningful when the tab bar
    // renders (a Space with neither a release target nor a README never
    // renders it, so this stays 'config').
    // A pane with a Summary opens each Variant on it; else on Configuration.
    const hasSummary = summary !== undefined;
    const homeTab: PaneContentTab = hasSummary ? 'summary' : 'config';
    const [activeTab, setActiveTab] = useState<PaneContentTab>(homeTab);
    // The Settings tab shows the Space settings sheet. Deliberately NOT an early return: it
    // renders absolutely positioned over the content band, with the Configuration content still
    // mounted under it, so the staged edits there never unmount while it is open.
    const isSettingsOpen = activeTab === 'settings';
    // The compare bar opens only when the Compare button is pressed, or while Variants are compared.
    const [compareBarRequested, setCompareBarRequested] = useState(false);
    // A release-stamp peek's deep-link to one specific release, forwarded to
    // ReleasesPane, which selects that release's bar and scroll-pulses it.
    // The nonce (borrowed from tabFocus) lets re-clicking the same release
    // re-trigger the scroll/highlight even though `num` didn't change.
    // One-shot: the pane reports back once it has applied the link and this is
    // cleared, because the pane is unmounted whenever the Configuration tab is
    // showing and an uncleared link would re-select its release on every
    // subsequent visit to the Releases tab.
    const [highlightRelease, setHighlightRelease] = useState<{ num: number; nonce: number } | null>(null);
    const handleHighlightConsumed = useCallback(() => setHighlightRelease(null), []);
    // What the two release selectors hold: 0, 1 or 2 ids (a ReleaseID, or
    // ReleasesPane's declared-bar sentinel), in click order.
    // Lives HERE rather than inside the pane because the shared BottomBar —
    // which is outside the tab body — swaps its verb on it. Ephemeral view
    // state by design: not a route, and deliberately does not survive a
    // reload or a node switch.
    //
    // `null` means UNTOUCHED, and is not the same as the empty array. A reader
    // arriving at the tab is shown the latest release against its predecessor
    // — the change they are most likely to have come to see — which needs a
    // starting value that the release list can only supply once it has loaded.
    // An explicit `[]` is the reader asking to compare nothing, which is how
    // they get back to the unreleased view; if both meant the same thing the
    // default would reassert itself the moment they cleared it.
    const [releaseSelection, setReleaseSelection] = useState<readonly string[] | null>(null);
    // ── Named release (plan 002): optional Name/Notes, notes collapsed by
    // default. Both fields live in the footer action row now (v7), alongside
    // the Release button that consumes them.
    const [isNamingExpanded, setIsNamingExpanded] = useState(false);
    const [releaseName, setReleaseName] = useState('');
    const [releaseNotes, setReleaseNotes] = useState('');
    const [filterMode, setFilterMode] = useState<PaneFilterMode>(
      (upgradeEntries.length > 0 || hasUpgradableUnits) ? 'incoming' : 'all'
    );
    const [scopeFilter, setScopeFilter] = useState<PaneScopeFilter>(null);

    // Auto-manage the staged selection as the filter tab changes (done in the
    // setter — not a useEffect — so it covers tab clicks, node switches):
    //   - entering 'incoming' → stage ALL upgradable paths (same as Select all)
    //   - leaving 'incoming'  → discard the staged selection (same as Discard)
    // Clearing staged never touches committedDiffs, so committed/"done" rows stay
    // visible; re-staging stages only currently-upgradable paths (committed excluded).
    const setFilterModeWithStaging = setFilterMode;
    const [recentlyUpgradedUnitIds, setRecentlyUpgradedUnitIds] = useState<Set<string>>(new Set());
    // ── Oversized-unit gate ("show fast, load full on demand") ──
    // Units whose payload is over `HEAVY_UNIT_BYTES` and which the user
    // has explicitly chosen to render anyway. Opt-in is per-unit and per-node
    // visit: cleared on node switch below, alongside recentlyUpgradedUnitIds.
    const [materializedUnitIds, setMaterializedUnitIds] = useState<Set<string>>(new Set());
    // Which unit's "Render anyway" is in flight. Set URGENTLY so the card is
    // replaced by the loading state on the very next paint, while the build
    // itself runs as a low-priority transition (see handleRenderAnyway).
    const [materializingUnitId, setMaterializingUnitId] = useState<string | null>(null);
    const [isMaterializing, startMaterializing] = useTransition();
    const [viewMode, setViewMode] = useState<PaneViewMode>('diff');
    const { trackConfigViewShown } = useAnalytics();
    // One `open` per Component the drawer opens, in the view in use then: the default view is
    // never clicked, so a click count alone cannot say how many read in it.
    const viewTrackedForRef = useRef<string | undefined>(undefined);
    const openedId = selectedDeploymentIds.values().next().value;
    useEffect(() => {
      if (openedId === undefined || openedId === viewTrackedForRef.current) return;
      viewTrackedForRef.current = openedId;
      trackConfigViewShown({ view: CONFIG_VIEW_NAME[viewMode], surface: 'component_drawer', trigger: 'open' });
    }, [openedId, viewMode, trackConfigViewShown]);
    // What each Unit has staged, held above every field view so a scope switch or a
    // remount loses nothing. Dropped on a node switch.
    const staging = useUnitStagingStore();
    // Staged edits are in neither the address nor the server: a link that leaves the page asks first.
    useLeaveGuard(staging.unitIds.length > 0);
    // A commit that could not be built: shown in the footer, and that Unit's staged edits stay.
    const [commitError, setCommitError] = useState<string | null>(null);
    // The fields each Unit's Kept on merge scope holds, for "Stop keeping N keys".
    const keptKeysByUnit = useRef<Map<string, string[]>>(new Map());
    // Each Unit's Unreleased fields by stage key, read by a probe per Unit (UnreleasedKeysProbe),
    // for the Changes chip.
    const [unreleasedByUnit, setUnreleasedByUnit] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
    const setUnreleasedKeys = useCallback((unitId: string, keys: ReadonlySet<string> | undefined) => {
      setUnreleasedByUnit((prev) => {
        if (prev.get(unitId) === keys) return prev;
        const next = new Map(prev);
        if (keys === undefined) next.delete(unitId);
        else next.set(unitId, keys);
        return next;
      });
    }, []);
    // Each sheet's count of fields that match the search; the search field shows their sum.
    const [matchCounts, setMatchCounts] = useState<ReadonlyMap<string, number>>(new Map());
    const setMatchCount = useCallback((unitId: string, count: number | undefined) => {
      setMatchCounts((prev) => {
        if (prev.get(unitId) === count) return prev;
        const next = new Map(prev);
        if (count === undefined) next.delete(unitId);
        else next.set(unitId, count);
        return next;
      });
    }, []);
    const matchCount = matchCounts.size > 0 ? [...matchCounts.values()].reduce((a, b) => a + b, 0) : undefined;
    const settledDataUnitIds = useRef<Set<string>>(new Set());
    // Units whose origin read failed: the sheet reports it, the Unit header shows the icon.
    const [originErrorUnitIds, setOriginErrorUnitIdsState] = useState<ReadonlySet<string>>(new Set());
    const setOriginErrorUnits = useCallback((unitId: string, failed: boolean) => {
      setOriginErrorUnitIdsState((prev) => {
        if (prev.has(unitId) === failed) return prev;
        const next = new Set(prev);
        if (failed) next.add(unitId);
        else next.delete(unitId);
        return next;
      });
    }, []);
    const resetStaging = staging.reset;
    // ── Per-unit Source-view override ────────────────────────────────────────
    // Oversized units the user opened in Source view FROM their placeholder
    // card. Separate state from `viewMode` on purpose, and `viewMode` is never
    // written by this path: the pane toggle is PANE-WIDE, so answering "what is
    // in this one 5MB unit?" through it would drag every sibling into Monaco.
    //
    // components.md rule 13 ("Treeview is the DEFAULT view … do not flip the
    // default") is respected literally: the pane default stays 'diff', nothing
    // auto-switches, and this only ever moves on an explicit click.
    //
    // Per-node like `materializedUnitIds` — cleared on node switch below.
    const [sourceOverrideUnitIds, setSourceOverrideUnitIds] = useState<Set<string>>(new Set());
    const [upgradeHovered, setUpgradeHovered] = useState(false);
    // Persist the full upgrade-all preview (inline value-swap + dim unchanged
    // rows + pill scaling) whenever the Upgradable tab is active, not just while
    // the footer Upgrade-all button is hovered.
    const showUpgradePreview = upgradeHovered || filterMode !== 'all';
    const isDragging = useRef(false);
    const dragStartPos = useRef(0);
    const dragStartSize = useRef(0);
    const containerRef = useRef<HTMLDivElement>(null);

    const handleResizeStart = useCallback(
      (e: React.MouseEvent) => {
        e.preventDefault();
        isDragging.current = true;
        dragStartPos.current = e.clientX;
        dragStartSize.current = width;
        let didMove = false;
        onResizeStart?.();

        const handleMouseMove = (moveEvent: MouseEvent) => {
          if (!isDragging.current) return;
          const delta = dragStartPos.current - moveEvent.clientX;
          if (Math.abs(delta) > 3) didMove = true;
          if (!didMove) return;
          const parentSize = layoutRef?.current?.clientWidth ?? window.innerWidth;
          const maxSize = parentSize * MAX_PERCENT;
          const newSize = Math.min(Math.max(dragStartSize.current + delta, MIN_SIZE), maxSize);
          onWidthChange(newSize);
        };

        const handleMouseUp = () => {
          isDragging.current = false;
          onResizeEnd?.();
          document.removeEventListener('mousemove', handleMouseMove);
          document.removeEventListener('mouseup', handleMouseUp);
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
      },
      [width, onWidthChange, layoutRef, onResizeStart, onResizeEnd],
    );

    const handleResizeDoubleClick = useCallback(() => {
      const parentSize = layoutRef?.current?.clientWidth ?? window.innerWidth;
      const maxSize = parentSize * MAX_PERCENT;
      const isAtMax = Math.abs(width - maxSize) < 10;
      onWidthChange(isAtMax ? defaultWidth : maxSize);
    }, [width, defaultWidth, onWidthChange, layoutRef]);

    const deploymentMap = useMemo(() => buildDeploymentMap(deployments), [deployments]);

    // Currently-selected deployment (single-select model). Bases (no Target)
    // can't be applied; root deployments (no upstream) can't be upgraded —
    // hide the corresponding tabs/actions for them.
    const selectedDeployment = useMemo(() => {
      const id = selectedDeploymentIds.values().next().value;
      return id ? deploymentMap.get(id) : undefined;
    }, [selectedDeploymentIds, deploymentMap]);
    // The Unit that delivers the selected Space: the one holding the Argo CD Application, Flux
    // Kustomization or Sveltos Profile whose source is this Space's Release, read from the
    // resources themselves, as the GitOps page reads them. `cub` also records the Unit it
    // created in the ClusterUnitID annotation, which is the fallback: it carries only the
    // Unit's ID, and the Unit's page is keyed by its Space too, so that one is read.
    const { resources: deliveryResources } = useDeliveryResources({ skip: !selectedDeployment });
    const delivery = useMemo(() => {
      if (!selectedDeployment || !deliveryResources) return undefined;
      const self = [{ spaceId: selectedDeployment.deploymentId, slug: selectedDeployment.slug }];
      return deliveriesOf(deliveryResources, self).find(
        (d) => d.toSpaceId === selectedDeployment.deploymentId && d.fromSpaceId !== selectedDeployment.deploymentId,
      );
    }, [selectedDeployment, deliveryResources]);
    const clusterUnitId = delivery ? undefined : selectedDeployment?.clusterUnitId;
    const { annotatedUnit } = useListAllUnitsQuery(
      { where: `UnitID = '${clusterUnitId}'`, select: 'UnitID,SpaceID,Slug' },
      { skip: !clusterUnitId, selectFromResult: ({ data }) => ({ annotatedUnit: data?.[0]?.Unit }) },
    );
    const clusterUnit = delivery
      ? { SpaceID: delivery.fromSpaceId, UnitID: delivery.unitId, Slug: delivery.unitSlug ?? delivery.name }
      : annotatedUnit;
    const deliveryPath = delivery && selectedDeployment ? deliveryHref(selectedDeployment.slug) : undefined;
    const headerTargets = selectedDeployment?.targets ?? [];
    const clusterUnitPath =
      clusterUnit?.SpaceID && clusterUnit.UnitID ? `/units/${clusterUnit.SpaceID}/${clusterUnit.UnitID}` : undefined;
    // In a graph of several Components every Component has a "prod", so the
    // header says which Component the open node belongs to.
    const multiComponent = useMemo(() => isMultiComponent(deployments), [deployments]);
    const headerComponent = multiComponent || alwaysNameComponent ? selectedDeployment?.componentName : undefined;
    const canRelease = !!selectedDeployment?.releaseTargetId;
    // The Gates tab is for any Variant whose Triggers found something, released or not: what fails
    // them is wrong with its configuration either way. Its count is read for the tab badge even
    // while another tab is showing.
    const componentSpaceIds = useMemo(() => deployments.map((d) => d.deploymentId), [deployments]);
    const componentGates = useComponentGates(selectedDeployment?.deploymentId, componentSpaceIds);
    // Whether there is anything for the Gates tab: a gate, a warning, a Unit still being checked,
    // or a read that failed, which is not "nothing". Undefined while it is being read.
    const hasGates = componentGates.isLoading
      ? undefined
      : !!componentGates.error ||
        componentGates.gates.length > 0 ||
        componentGates.warnings.length > 0 ||
        !!componentGates.awaiting;
    // The tab shows while it is open, too: a Variant whose last gate was just fixed keeps it, to
    // say so. Arriving at a Variant on the Gates tab, from another's or by a link, with nothing
    // there opens Configuration instead -- once its gates are read, and only on arriving.
    const showGatesTab = hasGates === true || activeTab === 'gates';
    const gatesCheckedFor = useRef<string | undefined>(undefined);
    useEffect(() => {
      const id = selectedDeployment?.deploymentId;
      if (hasGates === undefined || gatesCheckedFor.current === id) return;
      gatesCheckedFor.current = id;
      if (activeTab === 'gates' && !hasGates) setActiveTab('config');
      // Only arriving at a Variant, or its gates being read, decides: not a click on the tab.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedDeployment?.deploymentId, hasGates]);
    const componentGateUnits = useMemo(
      () =>
        deployments.flatMap((d) =>
          (unitsByDeployment.get(d.deploymentId) ?? []).map((u) => ({
            unitId: u.unitId,
            spaceId: u.spaceId,
            label: `${d.slug}/${u.slug}`,
            gateNames: Object.keys(u.validationErrors ?? {}),
          })),
        ),
      [deployments, unitsByDeployment],
    );
    const handleGateOpenConfiguration = useCallback(
      (unitId: string) => {
        const unit = componentGates.units.find((u) => u.UnitID === unitId);
        setActiveTab('config');
        if (unit?.SpaceID) setDetailsUnit({ unitId, spaceId: unit.SpaceID, slug: unit.Slug });
      },
      [componentGates.units],
    );
    const handleGateFixInOrigin = useCallback(
      (origin: FieldOrigin, gate: Gate) => {
        const target = deployments.find((d) => d.deploymentId === origin.from.SpaceID);
        if (!target) return;
        // The origin's Gates tab when the same finding gates it there, else its Configuration.
        const blame = gate.warning ? componentGates.componentBlame.warnings : componentGates.componentBlame.errors;
        const gatedThere =
          !!target.releaseTargetId &&
          (blame ?? []).some((u) =>
            (u.Fields ?? []).some(
              (f) => f.UnitID === origin.from.UnitID && (f.Validation ?? []).some((v) => v.Function === gate.functionName),
            ),
          );
        onOpenTab?.(target.deploymentId, gatedThere ? 'gates' : 'config');
      },
      [deployments, componentGates.componentBlame, onOpenTab],
    );
    // The Space's README.md Unit and Readme annotation, which the Readme tab renders.
    const readmeUnit = useMemo(
      () =>
        selectedDeployment
          ? unitsByDeployment.get(selectedDeployment.deploymentId)?.find((u) => u.slug === README_UNIT_SLUG)
          : undefined,
      [selectedDeployment, unitsByDeployment],
    );
    const spaceReadme = selectedDeployment?.readme;
    const hasReadme = !!readmeUnit || !!spaceReadme;
    // also true for a same-Space upstream, which parentDeploymentId excludes
    const canUpgrade = selectedDeployment?.parentDeploymentId != null || !!hasUpgradableUnits;

    // ── Comparing several deployments ──────────────────────────────────────
    //
    // Slot A is `selectedDeployment`: the deployment this pane is open on. The
    // extra slots come from the URL, so a comparison is a link. Empty is the
    // shipped pane — one deployment, one tree, one set of staging controls —
    // and nothing below changes until a second deployment is picked.
    const compareExtraIds = compareDeploymentIds ?? EMPTY_COMPARE_IDS;
    /**
     * Units whose configuration request has completed at least once.
     *
     * A ref rather than state: it records what has already happened and must not
     * itself cause a render, and it only ever grows.
     */
    const settledUnitIdsRef = useRef<Set<string>>(new Set());
    const isComparing = compareExtraIds.length > 0 && !!selectedDeployment;

    /** Slot order, the open deployment first — what the selector row and the columns both read. */
    const compareSelection = useMemo(
      () => (selectedDeployment ? [selectedDeployment.deploymentId, ...compareExtraIds] : []),
      [selectedDeployment, compareExtraIds],
    );

    const deploymentIds = useMemo(() => deployments.map((d) => d.deploymentId), [deployments]);
    // Only the deployment selectors show these, and they show only on the
    // Configuration tab, for a node with somewhere to compare it to.
    const resourceCounts = useResourceCounts(deploymentIds, {
      skip: activeTab !== 'config' || deployments.length < 2,
    });

    const compareOptions = useMemo<DeploymentOption[]>(
      () =>
        deployments.map((deployment) => {
          const units = unitsByDeployment.get(deployment.deploymentId);
          // `deployment.displayName` is the SAME `Space.Labels.Variant ?? slug`
          // the flow graph node prints (`componentData.ts`, `DeploymentFlowNode`'s
          // `NodeName`) — the one source of truth for what a deployment is
          // called, reused rather than re-derived. `label` is what every compare
          // surface shows primarily; `displayName` is the Space name, carried
          // along ONLY when it differs from what is shown, so a deployment with
          // no variant gets no redundant second line.
          const shown = deployment.displayName;
          return {
            id: deployment.deploymentId,
            label: shown,
            displayName: shown === deployment.slug ? undefined : deployment.slug,
            componentName: multiComponent ? deployment.componentName : undefined,
            isCurrent: !!deployment.releaseTargetId && deployment.unappliedCount === 0,
            isDeclared: deployment.unappliedCount > 0,
            meta: deploymentSummary(deployment.unitCount, resourceCounts ? (resourceCounts.get(deployment.deploymentId) ?? 0) : undefined),
            // A deployment whose units have not arrived cannot be counted yet,
            // and must not report zero — zero reads as "identical".
            state: units === undefined ? 'pending' : 'ready',
            changedFields: units === undefined ? undefined : deployment.upgradeableCount,
          };
        }),
      [deployments, unitsByDeployment, multiComponent, resourceCounts],
    );

    /**
     * Deployment ID → what it is shown as (variant label, or the Space slug
     * when it has none), for the drag layer's overlay chip and announcements.
     */
    const compareLabelById = useMemo(
      () => new Map(compareOptions.map((option) => [option.id, option.label])),
      [compareOptions],
    );

    /**
     * One entry per unit ANY selected deployment holds, each with a column per
     * slot.
     *
     * Walking `compareSelection` left to right — first-appearance order —
     * rather than reading only slot A's units: with no reference column, a
     * unit only a LATER slot carries is still worth a row, the same way a
     * field only a later column carries still gets one in the grid itself.
     */
    const compareUnits = useMemo<CompareUnit[]>(() => {
      if (!isComparing || !selectedDeployment) return [];
      // Anything visible while the query is idle has had its answer, whatever
      // that answer was.
      if (!isUnitDataFetching) {
        for (const ids of unitsByDeployment.values()) {
          for (const unit of ids) settledUnitIdsRef.current.add(unit.unitId);
        }
      }
      const slugs: string[] = [];
      const seenSlugs = new Set<string>();
      for (const deploymentId of compareSelection) {
        for (const unit of unitsByDeployment.get(deploymentId) ?? []) {
          if (seenSlugs.has(unit.slug)) continue;
          seenSlugs.add(unit.slug);
          slugs.push(unit.slug);
        }
      }
      return slugs.map((slug) => ({
        slug,
        columns: compareSelection.map((deploymentId) => {
          const deployment = deploymentMap.get(deploymentId);
          // Same rule as `compareOptions` above: show the variant label (or the
          // slug, when there is none), and carry the Space slug alongside only
          // when it says something the shown name does not already.
          const shown = deployment?.displayName ?? deployment?.slug ?? deploymentId;
          const sibling = unitsByDeployment
            .get(deploymentId)
            ?.find((candidate) => candidate.slug === slug);
          return {
            deploymentId,
            label: shown,
            displayName: deployment && shown !== deployment.slug ? deployment.slug : undefined,
            data: sibling?.data,
            unitId: sibling?.unitId,
            // Three separate facts, and each gets its own word. "Loading" is
            // the only one that is transient, so it is the only one allowed to
            // depend on a request being in flight — a unit with no bytes and no
            // request outstanding is empty, and saying "loading" about it is a
            // wait that never ends.
            unavailable: !sibling
              ? ('no-such-unit' as const)
              : sibling.data
                ? undefined
                : // PER UNIT, not per component. `isUnitDataFetching` is one flag
                  // over one bulk query covering every unit of every deployment,
                  // so a refetch caused by editing somewhere else would flip an
                  // already-settled empty unit back to "loading" — the stuck
                  // loading bug returning through a different door. A unit that
                  // has once been seen settled stays settled.
                  isUnitDataFetching && !settledUnitIdsRef.current.has(sibling.unitId)
                  ? ('loading' as const)
                  : ('empty-unit' as const),
          };
        }),
      }));
    }, [isComparing, selectedDeployment, unitsByDeployment, compareSelection, deploymentMap, isUnitDataFetching]);

    const handleCompareSelectionChange = useCallback(
      (next: readonly string[]) => onCompareSelectionChange?.(next),
      [onCompareSelectionChange],
    );

    // Leaving the Settings tab with an unsaved edit asks first, as closing the sheet does.
    const handleTabChange = useCallback(
      (next: PaneContentTab) => {
        if (activeTab === 'settings' && next !== 'settings' && isSettingsDirty) {
          if (!window.confirm('Discard unsaved Space settings changes?')) return false;
          setIsSettingsDirty(false);
        }
        setActiveTab(next);
        return true;
      },
      [activeTab, isSettingsDirty],
    );
    const isCompareBarOpen = compareBarRequested || isComparing;
    // Compare opens the bar on the Configuration tab; pressed again it closes the bar and ends
    // the compare.
    const handleCompareToggle = useCallback(() => {
      if (isCompareBarOpen) {
        setCompareBarRequested(false);
        if (isComparing) onCompareSelectionChange?.([]);
        return;
      }
      if (activeTab !== 'config' && !handleTabChange('config')) return;
      setCompareBarRequested(true);
    }, [isCompareBarOpen, isComparing, onCompareSelectionChange, activeTab, handleTabChange]);
    const isNarrowPane = width < NARROW_PANE_PX;
    const summaryApi: PaneSummaryApi = {
      go: (to) => {
        if (to !== 'incoming') {
          handleTabChange(to);
          return;
        }
        if (!handleTabChange('config')) return;
        setFilterModeWithStaging('incoming');
        setScopeFilter(null);
      },
      has: (to) =>
        to === 'releases'
          ? canRelease && !!release
          : to === 'gates'
            ? hasGates === true
            : to === 'incoming'
              ? upgradeEntries.length > 0 || !!hasUpgradableUnits
              : true,
      targetName: selectedDeployment?.releaseTargetName,
      createVariant:
        onCreateVariant && selectedDeployment ? () => onCreateVariant(selectedDeployment.deploymentId) : undefined,
    };

    // The title and tabs rows go away once the Configuration list has scrolled down past them,
    // and come back on any scroll up. Kept per tab and node, so another tab or node opens with
    // them shown.
    const chromeKey = `${activeTab}:${selectedDeployment?.deploymentId ?? ''}`;
    const [chromeAwayFor, setChromeAwayFor] = useState<string | null>(null);
    const chromeAway = chromeAwayFor === chromeKey;
    const chromeTopRef = useRef<HTMLDivElement>(null);
    const chromeScroll = useRef({ top: 0, lockedUntil: 0, height: 0 });
    // The scroll that keeps the list's content where it was on screen when the rows go or come.
    const chromeShift = useRef<{ el: HTMLElement; by: number } | null>(null);
    const handleChromeScroll = useCallback(
      (e: React.UIEvent<HTMLElement>) => {
        const el = e.target;
        // Where the place is kept across Variants (the View explorer), the rows stay: a line's
        // place in the list is then its place on screen, on this Variant and the next.
        if (keepPlaceOnSwitch || !(el instanceof HTMLElement) || !el.hasAttribute('data-chrome-scroll')) return;
        const memo = chromeScroll.current;
        const top = el.scrollTop;
        const delta = top - memo.top;
        memo.top = top;
        // The shift below moves the scroll position too: that is not the reader scrolling.
        if (performance.now() < memo.lockedUntil) return;
        // A jump in the sheet settling (landInView) may scroll back up a little: not the reader.
        const jumping = performance.now() < Number(el.dataset.chromeJump ?? 0);
        const fold = (away: boolean, shift: number) => {
          memo.lockedUntil = performance.now() + CHROME_FOLD_LOCK_MS;
          chromeShift.current = shift ? { el, by: shift } : null;
          setChromeAwayFor(away ? chromeKey : null);
        };
        if (!chromeAway) {
          const height = chromeTopRef.current?.offsetHeight ?? 0;
          if (delta > 2 && height > 0 && top >= height && el.scrollHeight - el.clientHeight > height * 2) {
            memo.height = height;
            fold(true, -height);
          }
        } else if (top <= 0) {
          fold(false, 0);
        } else if (delta < -2 && !jumping) {
          fold(false, memo.height);
        }
      },
      [chromeAway, chromeKey, keepPlaceOnSwitch],
    );
    useLayoutEffect(() => {
      const shift = chromeShift.current;
      chromeShift.current = null;
      if (!shift) return;
      shift.el.scrollTop = Math.max(0, shift.el.scrollTop + shift.by);
      // The shift is not the reader scrolling: it becomes the base of the next delta, so its own
      // scroll event moves nothing. The time lock alone failed on a slow machine, where that
      // event came after the lock and folded or unfolded the rows again, back and forth.
      chromeScroll.current.top = shift.el.scrollTop;
      // Coming back, the rows slide in from above.
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (!chromeAway && !reduced) {
        chromeTopRef.current?.animate?.([{ transform: 'translateY(-100%)' }, { transform: 'none' }], {
          duration: 160,
          easing: 'ease-out',
        });
      }
    }, [chromeAway]);

    // A node switch can land on a tab that no longer exists for the new node
    // (e.g. from a release-enabled Space to a plain one) — reset rather than
    // render a tab bar showing something else selected.
    useEffect(() => {
      if (activeTab === 'releases' && !(canRelease && release)) setActiveTab('config');
      if (activeTab === 'readme' && !hasReadme) setActiveTab('config');
      // Only the current node's own capabilities matter here — a node SWITCH
      // is what can invalidate the current tab, not activeTab itself
      // changing (that would fight a legitimate user click into a tab that
      // is about to be gated true a moment later, e.g. release data still
      // loading).
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedDeployment?.deploymentId, canRelease, release, hasReadme]);

    // "Just published" signal for the Releases tab's fresh-tint dot. It lives
    // HERE, not inside the Releases pane, because that pane unmounts while
    // the Configuration tab is active and would miss the transition;
    // ComponentSidePane stays mounted regardless of the active tab, so it can
    // catch it. Do not move it into ReleasesPane.
    const isReleaseFresh = useFreshSignal(
      release?.latestRelease?.Release?.ReleaseID,
      release?.latestRelease?.Release?.CreatedAt,
      RELEASE_FRESH_SETTLE_MS,
    );

    const mergedUnits = useMemo((): MergedUnit[] => {
      const upgradeByUnit = new Map(upgradeEntries.map((e) => [e.unitId, e]));
      const applyByUnit = new Map(allApplyEntries.map((e) => [e.unitId, e]));
      const variationByUnit = new Map(variationEntries.map((e) => [e.unitId, e]));

      const units: MergedUnit[] = [];
      for (const [did, deploymentUnits] of unitsByDeployment) {
        if (!selectedDeploymentIds.has(did)) continue;
        for (const u of deploymentUnits) {
          if (unitScope === 'releasable' && !u.releasable) continue;
          const ue = upgradeByUnit.get(u.unitId);
          const ae = applyByUnit.get(u.unitId);
          const ve = variationByUnit.get(u.unitId);
          const upgradeError = ue ? undefined : upgradeErrorByUnitId?.get(u.unitId);
          const isUpgradeLoading = !upgradeError && !!dryRunPendingIds?.has(u.unitId);
          units.push({
            ...u,
            upgradeEntry: ue,
            applyEntry: ae,
            variationEntry: ve,
            isUpgradeLoading,
            upgradeError,
            variationError: variationErrorByUnitId?.get(u.unitId),
            hasAction: !!ue || !!ae || isUpgradeLoading || !!upgradeError,
          });
        }
      }

      units.sort((a, b) => {
        if (a.hasAction !== b.hasAction) return a.hasAction ? -1 : 1;
        return a.slug.localeCompare(b.slug);
      });

      return units;
    }, [
      upgradeEntries,
      allApplyEntries,
      variationEntries,
      unitsByDeployment,
      unitScope,
      selectedDeploymentIds,
      dryRunPendingIds,
      upgradeErrorByUnitId,
      variationErrorByUnitId,
    ]);

    // Whether the Releasable scope is what leaves the pane with no units, so the
    // empty pane says so rather than reading as a deployment with none.
    const hasUnreleasableUnitsOnly = useMemo(() => {
      if (unitScope !== 'releasable' || mergedUnits.length > 0) return false;
      for (const [did, deploymentUnits] of unitsByDeployment) {
        if (selectedDeploymentIds.has(did) && deploymentUnits.length > 0) return true;
      }
      return false;
    }, [unitScope, mergedUnits.length, unitsByDeployment, selectedDeploymentIds]);

    // The ChangeSet filter's view of the same units: a unit a ChangeSet covers
    // shows what the ChangeSet changed, drawn as Incoming draws an upgrade --
    // before the ChangeSet as the current value, the unit now as the incoming
    // one -- and read-only. Every other unit is listed with nothing to show, so
    // switching filters never unmounts a unit's values section, and staged
    // manual edits survive it (components.md rule 9).
    const changeSetCoveredUnitIds = useMemo(() => {
      const ids = new Set<string>();
      for (const d of deployments) {
        if (!selectedDeploymentIds.has(d.deploymentId)) continue;
        for (const cs of d.changeSets ?? []) {
          for (const id of [...cs.openUnitIds, ...cs.closedOnHeadUnitIds]) ids.add(id);
        }
      }
      return ids;
    }, [deployments, selectedDeploymentIds]);
    const hasChangeSet = changeSetCoveredUnitIds.size > 0;
    const changeSetUnits = useMemo(() => {
      const byUnit = new Map((changeSetEntries ?? []).map((e) => [e.unitId, e]));
      const units: MergedUnit[] = mergedUnits.map((u) => {
        const entry = byUnit.get(u.unitId);
        const covered = changeSetCoveredUnitIds.has(u.unitId);
        const upgradeError = covered && !entry ? changeSetErrorByUnitId?.get(u.unitId) : undefined;
        return {
          ...u,
          data: entry ? entry.beforeData : u.data,
          upgradeEntry: entry,
          applyEntry: undefined,
          variationEntry: undefined,
          isUpgradeLoading: covered && !entry && !upgradeError && isChangeSetLoading,
          upgradeError,
          variationError: undefined,
          hasAction: covered,
        };
      });
      units.sort((a, b) => {
        if (a.hasAction !== b.hasAction) return a.hasAction ? -1 : 1;
        return a.slug.localeCompare(b.slug);
      });
      return units;
    }, [mergedUnits, changeSetEntries, changeSetCoveredUnitIds, isChangeSetLoading, changeSetErrorByUnitId]);
    const totalChangeSetFields = useMemo(
      () => changeSetUnits.reduce((n, u) => n + (u.upgradeEntry ? countUpgradableBadgeFields(u) : 0), 0),
      [changeSetUnits],
    );
    // A node whose ChangeSet is gone -- another change made since it closed --
    // has no ChangeSet filter to stay on.
    if (filterMode === 'changeset' && !hasChangeSet) setFilterMode('all');
    const displayUnits = filterMode === 'changeset' ? changeSetUnits : mergedUnits;
    // Which ChangeSets the filter shows, and what each is, for its button's tooltip.
    const changeSetTooltip = useMemo(() => {
      const items = deployments
        .filter((d) => selectedDeploymentIds.has(d.deploymentId))
        .flatMap((d) => (d.changeSets ?? []).map((cs) => ({ d, cs })));
      if (items.length === 0) return undefined;
      return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: 360 }}>
          {items.map(({ d, cs }) => (
            <Box key={`${d.deploymentId}:${cs.changeSetId}`}>
              <Box sx={{ fontFamily: componentTheme.fontMono, fontWeight: 600 }}>
                {changeSetLabel(cs, d.slug)} · {isChangeSetOpenHere(cs) ? 'open' : 'closed'}
              </Box>
              {cs.changeSet?.Description && (
                <Box sx={{ whiteSpace: 'pre-wrap' }}>{cs.changeSet.Description}</Box>
              )}
            </Box>
          ))}
        </Box>
      );
    }, [deployments, selectedDeploymentIds]);

    // Units belonging to the selected Space's Release target set — the SAME
    // filter release_core.go applies when bundling a publish (TargetID ==
    // Space.ReleaseTargetID). Feeds the Releases tab, whose server diffs
    // compare these units' Revisions. Deliberately independent of
    // `mergedUnits` above: that structure carries Upgrade/Apply/Variation
    // entries that don't apply here, and this only needs {unitId, slug, spaceId}.
    const releaseUnits = useMemo(() => {
      if (!selectedDeployment?.releaseTargetId) return [];
      const targetId = selectedDeployment.releaseTargetId;
      const list: ReleaseUnitRef[] = [];
      for (const [did, deploymentUnits] of unitsByDeployment) {
        if (!selectedDeploymentIds.has(did)) continue;
        for (const u of deploymentUnits) {
          if (u.targetId === targetId) {
            list.push({ unitId: u.unitId, slug: u.slug, spaceId: u.spaceId });
          }
        }
      }
      return list;
    }, [selectedDeployment, unitsByDeployment, selectedDeploymentIds]);

    // Shared "changed since the last release" diff — HEAD-SCOPED, feeds the
    // footer Release button's count chip unconditionally and, in the default
    // state, the diff viewport, which is why it is read with context. Only fed
    // real units while the Releases tab is actually active — on the
    // Configuration tab the Release button doesn't even render, so there's
    // nothing to keep this warm for. With no release yet, it diffs
    // from nothing.
    const releaseUnitIds = useMemo(
      () => (activeTab === 'releases' ? releaseUnits.map((u) => u.unitId) : EMPTY_UNIT_IDS),
      [activeTab, releaseUnits],
    );
    const unreleased = useReleaseDiff(releaseUnitIds, release?.latestRelease?.Release?.ReleaseID, RELEASE_DIFF_HEAD, {
      context: true,
    });
    // Read, or failed to read: either way the default selection below has its answer.
    const unreleasedSettled = unreleased.allResolved || unreleased.unavailable;
    const totalUnreleasedFields = unreleased.totalChanges;

    // Single pass so the visible list and "why it matched" stay in sync by
    // construction — a unit only auto-opens for search (see `isUnitExpandedInPane`)
    // when the SAME check that put it in the list found the query inside its
    // content, not just in its name. A slug-only match doesn't get the row
    // opened: the name is already on screen in the header, so there's nothing
    // hidden that the search was looking for.
    const { filteredUnits, searchContentMatchedUnitIds } = useMemo(() => {
      if (!filterText) return { filteredUnits: displayUnits, searchContentMatchedUnitIds: EMPTY_STRING_SET };
      const lower = filterText.toLowerCase();
      const units: MergedUnit[] = [];
      const contentMatchedIds = new Set<string>();
      for (const u of displayUnits) {
        const slugMatches = u.slug.toLowerCase().includes(lower);
        const allDiffs = [
          ...(u.upgradeEntry?.fieldDiffs ?? []),
          ...(u.applyEntry?.fieldDiffs ?? []),
        ];
        const allPathEntries = [
          ...(u.upgradeEntry?.allPaths ?? []),
          ...(u.applyEntry?.allPaths ?? []),
          ...(u.variationEntry?.allPaths ?? []),
        ];
        const contentMatches =
          allDiffs.some(
            (d) =>
              d.path.toLowerCase().includes(lower) ||
              d.oldValue.toLowerCase().includes(lower) ||
              d.newValue.toLowerCase().includes(lower),
          ) ||
          allPathEntries.some(
            (p) => p.path.toLowerCase().includes(lower) || p.value.toLowerCase().includes(lower),
          );
        if (slugMatches || contentMatches) units.push(u);
        if (contentMatches) contentMatchedIds.add(u.unitId);
      }
      return { filteredUnits: units, searchContentMatchedUnitIds: contentMatchedIds };
    }, [displayUnits, filterText]);

    // The expansion inputs, bundled so the row rendering and the field-count chip
    // evaluate the SAME predicate against the SAME state.
    const expansionState = useMemo<UnitExpansionState>(
      () => ({
        collapsedGroups,
        forcedExpandedGroups,
        recentlyUpgradedUnitIds,
        materializedUnitIds,
        filterMode,
        scopeFilter,
        unitCount: mergedUnits.length,
        searchContentMatchedUnitIds,
      }),
      [
        collapsedGroups,
        forcedExpandedGroups,
        recentlyUpgradedUnitIds,
        materializedUnitIds,
        filterMode,
        scopeFilter,
        mergedUnits.length,
        searchContentMatchedUnitIds,
      ],
    );

    /**
     * Opt an oversized unit in to being rendered.
     *
     * Two updates on purpose, at two different priorities:
     *   1. `setMaterializingUnitId` is URGENT, so the very next paint swaps the
     *      placeholder card for the loading state. The click acknowledges itself
     *      immediately instead of appearing to do nothing for a second.
     *   2. `setMaterializedUnitIds` runs inside `startTransition`, so React
     *      builds the (expensive) values section at low priority with the
     *      loading state still on screen, rather than blocking the click's own
     *      paint. Without this the page would freeze straight from card to
     *      finished tree and the loading state would never be seen — which the
     *      design calls out explicitly as worse than having designed none.
     *
     * `materializingUnitId` is deliberately never cleared on completion: once the
     * id is in `materializedUnitIds` the gate branch is not taken, so a stale
     * value is unreachable. It IS cleared on node switch, with everything else.
     */
    const handleRenderAnyway = useCallback((unitId: string) => {
      setMaterializingUnitId(unitId);
      startMaterializing(() => {
        setMaterializedUnitIds((prev) => setSetMember(prev, unitId, true));
      });
    }, []);

    /**
     * Show ONE oversized unit in Source view, leaving the pane — and every
     * sibling unit in it — in Tree view.
     *
     * Not deferred through a transition the way `handleRenderAnyway` is,
     * because it doesn't need to be. Measured in Chromium on the 5.3MB kyverno
     * fixture (`test-data/kyverno-no-replicas.yaml`) with the Monaco chunk
     * already loaded: ~120ms of blocked main thread, editor on screen at
     * ~155ms, fully settled at ~300ms — inside the 300ms budget
     * `HEAVY_UNIT_BUILD_BUDGET_MS` sets, and roughly an eighth of the ~900ms
     * the same payload costs as a field tree. Monaco renders only the ~26 lines
     * in view, and above `MONACO_SCHEMA_MAX_BYTES` (CodeEditor.tsx) it drops
     * schema validation, the per-line decoration pass and the minimap, which is
     * what keeps this cheap. That guard is load-bearing for this action: if it
     * is ever removed, re-measure before trusting this button.
     */
    const handleOpenInSource = useCallback((unitId: string) => {
      setSourceOverrideUnitIds((prev) => setSetMember(prev, unitId, true));
      trackConfigViewShown({ view: 'code', surface: 'component_drawer', trigger: 'large_unit' });
    }, [trackConfigViewShown]);

    /** Return one overridden unit to the treeview — i.e. to its gate card. */
    const handleBackToTree = useCallback((unitId: string) => {
      setSourceOverrideUnitIds((prev) => setSetMember(prev, unitId, false));
    }, []);

    // ── Deferred first paint for merely-LARGE (allowed) units ────────────────
    // `useDeferredValue` is React 18's purpose-built tool for "show lighter UI
    // while a heavy update is in flight" — the same reasoning, and the same
    // shape, as `UnitListPage`'s cross-tab transition flag.
    //
    // When the user switches node, this key changes; React first re-renders at
    // high priority with the STALE key (so `isHeavyPaintPending` is true and big
    // units render a skeleton, which paints in a frame), then re-renders at low
    // priority with the current key and swaps the real trees in. The alternative
    // — mounting every values section synchronously — makes the pane's own
    // chrome wait behind the heaviest unit in the node.
    //
    // KEYED ON THE SELECTED NODE ONLY, deliberately. Filter-tab, scope and
    // view changes are NOT in the key, even though they are also expensive
    // re-renders: a skeleton in place of a mounted sheet would unmount it and
    // lose its scroll place and open folds on every tab switch. A node switch
    // shows different units anyway, and the staging store drops its edits then.
    //
    // Bounded by `shouldDeferUnitPaint` at the point of use, so ordinary units
    // never flash a skeleton they didn't need. Note this defers on CHANGES; the
    // pane's very first render for a session has no previous key to lag behind,
    // and pays the full mount as before.
    const heavyPaintKey = useMemo(
      () => [...selectedDeploymentIds].join(','),
      [selectedDeploymentIds],
    );
    const deferredHeavyPaintKey = useDeferredValue(heavyPaintKey);
    const isHeavyPaintPending = deferredHeavyPaintKey !== heavyPaintKey;

    // The historical / span comparisons the Releases tab can show are owned
    // by `ReleasesPane`, which reads each through its own `useReleaseDiff`.
    // The head-scoped instance above stays separate and unconditional, which
    // is what makes the footer's "cannot publish while reading history" guard
    // trustworthy — the footer reads
    // `totalUnreleasedFields`/`unreleasedSettled` from that instance and
    // from nothing else.
    // `releases` is newest-first, so [0] is current.
    const currentReleaseId = release?.releases?.[0]?.Release?.ReleaseID;
    // THE DEFAULT IS THE CHANGE A READER MOST LIKELY CAME FOR, which depends on
    // whether there is anything unreleased:
    //   work waiting  ->  the working configuration
    //   none waiting  ->  the current release
    // The target — the newer end — goes in the first slot, which is where the
    // pane already puts it.
    //
    // ONE END ONLY. The second slot starts empty and is the reader's to fill.
    // It is not a missing value: a lone selection is read against its own
    // immediate predecessor, so the diff on screen is the same one a seeded
    // pair produced, and picking that predecessor by hand changes only which
    // control names it. Seeding it instead answered a question the reader had
    // not asked, and spent the pane's widest control saying what the pane was
    // already going to show.
    //
    // HELD UNTIL THE UNRELEASED COUNT RESOLVES. It arrives from a query, so
    // seeding before it lands would show one comparison and silently replace it
    // with the other. The pane already has a loading treatment for "not known
    // yet"; a comparison that changes under a reader who touched nothing has
    // none, and leaves them unable to tell whether they mis-saw it or it moved.
    const effectiveReleaseSelection = useMemo(() => {
      if (releaseSelection) return releaseSelection;
      if (!currentReleaseId || !unreleasedSettled) return EMPTY_RELEASE_SELECTION;
      return totalUnreleasedFields > 0 ? [DECLARED_BAR_ID] : [currentReleaseId];
    }, [releaseSelection, currentReleaseId, unreleasedSettled, totalUnreleasedFields]);
    // Untouched AND undecided. The pane cannot tell that apart from a reader
    // who cleared both slots, and the two mean opposite things, so it is told.
    //
    // BOTH INPUTS, because the default above needs both. The unreleased count
    // and the release list resolve independently, so when the count lands first
    // the selection is still empty while nothing is marked undecided — and the
    // pane renders two empty selectors stating "nothing is selected" at the one
    // moment it cannot know that. The guard has to cover every condition under
    // which the default is still withheld, or it is not guarding that default.
    const releaseSelectionPending =
      releaseSelection === null && (!unreleasedSettled || !currentReleaseId);
    // The footer offers Release whenever UNRELEASED WORK IS PART OF WHAT IS ON
    // SCREEN, and shows nothing at all otherwise. Two cases qualify: a slot
    // holding the working configuration, and nothing selected at all — which
    // renders the current release against the working configuration and is
    // therefore a view OF the unreleased work, not a view of history.
    //
    // Keyed on what is being SHOWN rather than on whether a selection exists.
    // The footgun this closes is a live Release button under a screenful of
    // some past release's diff.
    const showsUnreleased =
      effectiveReleaseSelection.length === 0 ||
      effectiveReleaseSelection.includes(DECLARED_BAR_ID);

    const totalUpgradableFields = useMemo(
      () => mergedUnits.reduce((n, u) => n + countUpgradableBadgeFields(u), 0),
      [mergedUnits],
    );
    // What "Select all" ticks: the same, but the changes a guard holds back.
    const totalSelectableFields = useMemo(
      () => mergedUnits.reduce((n, u) => n + countSelectableUpgradeFields(u), 0),
      [mergedUnits],
    );
    // Units with a REAL revision gap (an entry in `upgradeEntries` only ever
    // exists when upstreamRevisionNum < upstreamHeadRevisionNum — see
    // buildUpgradeEntries) but ZERO stageable fields — either the upstream's
    // new revision is byte-identical in content, or every diffed path is
    // blocked by a local override. Staging has nothing to offer these units,
    // so they never appear in `totalStaged`, but the revision POINTER is
    // still genuinely behind and Upgrade should still be able to advance it.
    const dormantUpgradeableUnits = useMemo(
      () => mergedUnits.filter((u) => !!u.upgradeEntry && countUpgradableBadgeFields(u) === 0),
      [mergedUnits],
    );
    // The All count is the fields the sheet draws: those of the Units open in the pane, each
    // counted as the sheet counts it. A closed Unit, or an oversized one still held back, draws
    // no field, so it adds none; nothing is parsed only to count it.
    const totalAllFields = useMemo(
      () => computeTotalAllFields(mergedUnits, (u) => isUnitMaterializedInPane(u, expansionState)),
      [mergedUnits, expansionState],
    );
    // Local overrides, "Local only" folded in: a key only this Unit has is one of the
    // variation's diffs already (an Add), so it is counted once, as the scope draws it.
    const totalLocalOverrides = useMemo(
      () => mergedUnits.reduce((n, u) => n + countChanges(u.variationEntry?.fieldDiffs ?? []), 0),
      [mergedUnits],
    );
    // The Changes scope: the Unreleased fields the Unit headers show, plus what is staged, each
    // field once: the set the scope draws.
    const stagingStateOf = staging.stateOf;
    // The Changes chip counts the Unreleased fields only; staged edits show in the footer.
    const totalChanges = useMemo(
      () => mergedUnits.reduce((n, u) => n + changesScopeKeys(unreleasedByUnit.get(u.unitId) ?? []).size, 0),
      [mergedUnits, unreleasedByUnit],
    );
    const changesTitle = totalChanges > 0 ? `${totalChanges} unreleased` : 'No changes';

    // ── "Kept on merge" (L2) ──────────────────────────────────────────────
    // Units that could contribute to the chip: anything liveFieldDiffs (the
    // untainted, current-vs-upstream set the value border also reads — see
    // VariationEntry.liveFieldDiffs) reports as differing from upstream right
    // now. Deliberately NOT variationEntry.fieldDiffs (dry-run-tainted): using
    // that here would be the same bug this whole feature exists to avoid.
    const contributingUnits = useMemo(
      () => mergedUnits.filter((u) => (u.variationEntry?.liveFieldDiffs.length ?? 0) > 0),
      [mergedUnits],
    );
    // Per unit, the live-diverged paths a Keep on merge lookup can actually
    // answer for — array-indexed paths excluded (see protectedPaths.ts's module
    // comment for why: PathAnnotations keys array elements by merge key, while
    // the tree addresses them positionally, and there is no parser in ui/src to
    // translate between the two, so guessing would risk reporting "will be
    // overwritten" about a value a merge in fact keeps).
    const checkablePathsByUnit = useMemo(() => {
      const m = new Map<string, string[]>();
      for (const u of contributingUnits) {
        const paths = (u.variationEntry?.liveFieldDiffs ?? [])
          .map((d) => d.path)
          .filter((p) => !pathContainsArrayIndex(p));
        if (paths.length > 0) m.set(u.unitId, paths);
      }
      return m;
    }, [contributingUnits]);
    // L = every path liveFieldDiffs reports, across all contributing units,
    // arrays included. M = the checkable subset (see checkablePathsByUnit).
    // M <= L always, by construction, so "M of L" can never invert.
    const totalLiveL = useMemo(
      () => contributingUnits.reduce((n, u) => n + (u.variationEntry?.liveFieldDiffs.length ?? 0), 0),
      [contributingUnits],
    );
    const totalCheckableM = useMemo(
      () => Array.from(checkablePathsByUnit.values()).reduce((n, paths) => n + paths.length, 0),
      [checkablePathsByUnit],
    );
    // Only the compared units need their MutationSources, for the names their
    // resources had before (below): the pane's main units query leaves it out
    // (AppComponentView.tsx's useListAllUnitsQuery `select` — its own comment
    // explains the ~5MB/revision cost), and this asks only for the handful of
    // units the comparison is showing, sorted so the cache key is stable.
    const compareSourceUnitIds = useMemo(() => {
      const ids = new Set<string>();
      for (const unit of compareUnits) {
        for (const column of unit.columns) if (column.unitId) ids.add(column.unitId);
      }
      return Array.from(ids).sort();
    }, [compareUnits]);
    const { sourcesFor: mutationSourcesFor } = useUnitMutationSourcesMap(compareSourceUnitIds);
    const mutationSourcesByUnitId = useMemo(
      () => new Map(compareSourceUnitIds.map((id) => [id, mutationSourcesFor(id)])),
      [compareSourceUnitIds, mutationSourcesFor],
    );
    // Each unit's PathAnnotations come with the unit list, so whether a path is
    // kept on merge is known as soon as the unit is.
    const pathAnnotationsByUnitId = useMemo(() => {
      const m = new Map<string, PathAnnotationList | undefined>();
      for (const deploymentUnits of unitsByDeployment.values()) {
        for (const u of deploymentUnits) m.set(u.unitId, u.pathAnnotations);
      }
      return m;
    }, [unitsByDeployment]);
    const totalKeptOnMergeN = useMemo(() => {
      let n = 0;
      for (const u of contributingUnits) {
        const paths = checkablePathsByUnit.get(u.unitId);
        if (!paths) continue;
        const fieldPathMeta = buildFieldPathMeta(u.data);
        const isProtected = buildProtectedPathLookup(u.pathAnnotations, fieldPathMeta);
        n += paths.filter(isProtected).length;
      }
      return n;
    }, [contributingUnits, checkablePathsByUnit]);
    // Per-unit CURRENT effective Keep on merge lookup, handed to each Unit's
    // sheet as `isProtected`.
    const isProtectedByUnit = useMemo(() => {
      const m = new Map<string, (path: string) => boolean>();
      for (const u of mergedUnits) {
        const fieldPathMeta = buildFieldPathMeta(u.data);
        m.set(u.unitId, buildProtectedPathLookup(u.pathAnnotations, fieldPathMeta));
      }
      return m;
    }, [mergedUnits]);
    /**
     * Per-unit kept-on-merge lookups for the compared deployments.
     *
     * Same source the single-deployment tree reads —
     * `buildProtectedPathLookup(pathAnnotations, fieldPathMeta)` — so the two
     * surfaces cannot disagree about what is kept.
     */
    const compareProtectionByUnitId = useMemo(() => {
      const lookups = new Map<string, (path: string) => boolean>();
      for (const unit of compareUnits) {
        for (const column of unit.columns) {
          if (!column.unitId || lookups.has(column.unitId)) continue;
          lookups.set(
            column.unitId,
            buildProtectedPathLookup(
              pathAnnotationsByUnitId.get(column.unitId),
              buildFieldPathMeta(column.data),
            ),
          );
        }
      }
      return lookups;
    }, [compareUnits, pathAnnotationsByUnitId]);

    // The names each compared unit's resources had before, from the same
    // MutationSources, so a resource renamed in one deployment still joins its
    // counterpart in another — the way the server's diff matches them.
    const compareAliasesByUnitId = useMemo(() => {
      const aliases = new Map<string, ResourceAliasIndex>();
      for (const unit of compareUnits) {
        for (const column of unit.columns) {
          if (!column.unitId || aliases.has(column.unitId)) continue;
          aliases.set(column.unitId, resourceAliasesFromMutationSources(mutationSourcesByUnitId.get(column.unitId)));
        }
      }
      return aliases;
    }, [compareUnits, mutationSourcesByUnitId]);

    const compareUnitsWithProtection = useMemo(
      () =>
        compareUnits.map((unit) => ({
          ...unit,
          columns: unit.columns.map((column) => ({
            ...column,
            isProtected: column.unitId ? compareProtectionByUnitId.get(column.unitId) : undefined,
            resourceAliases: column.unitId ? compareAliasesByUnitId.get(column.unitId) : undefined,
          })),
        })),
      [compareUnits, compareProtectionByUnitId, compareAliasesByUnitId],
    );

    const prevSelectedIdRef = useRef<string | undefined>(undefined);
    const prevTabFocusNonceRef = useRef<number | undefined>(undefined);
    // The Units whose changes entering Incoming has ticked. A node switch drops all staging, so
    // it forgets these too, and a node opened again in Incoming is ticked again.
    const autoStagedRef = useRef<Set<string>>(new Set());
    // The ticks entering Incoming set, per Unit: until the person changes them, there is
    // nothing of theirs to discard.
    const [entryTicks, setEntryTicks] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
    // Bubble the settings sheet's dirty state up to AppComponentView, which
    // owns the close routes THIS component can't guard itself: a node switch
    // (clicking a different deployment) reaches here only after
    // `selectedDeploymentIds` already changed — by then this component's own
    // effects are too late to stop anything, since the sheet's `key` prop
    // (keyed on the deployment id) has already forced React to unmount the
    // old instance as part of the same commit. Only the caller that ORIGINATES
    // the selection change (AppComponentView's node-click / close handlers)
    // can actually block it, which is why this is reported one level further
    // up rather than guarded locally like the cog is.
    useEffect(() => {
      onSettingsDirtyChange?.(isSettingsDirty);
    }, [isSettingsDirty, onSettingsDirtyChange]);
    // On node switch, reset filterMode to the optimistic default for the new node.
    // Uses the cheap synchronous signal so we land on 'upgradable' the instant a
    // node with known upgrades is selected, without waiting for the dry-run. Manual
    // tab selection is preserved while the user stays on the same node (this only
    // fires when the selected id actually changes).
    useEffect(() => {
      const selectedId = selectedDeploymentIds.values().next().value;
      const previousId = prevSelectedIdRef.current;
      if (selectedId === previousId) return;
      prevSelectedIdRef.current = selectedId;
      if (selectedId === undefined) return; // selection cleared; pane is unmounting anyway
      // Kept (the View explorer): the scope, the tab and the open Units go on to the next Variant.
      const keep = keepPlaceOnSwitch && previousId !== undefined;
      if (!keep) {
        setFilterMode(hasUpgradableUnits ? 'incoming' : 'all');
        setScopeFilter(null);
      }
      resetStaging();
      autoStagedRef.current = new Set();
      setEntryTicks((prev) => (prev.size ? new Map() : prev));
      // Drop the inline details pane when switching graph nodes so it never
      // persists across deployments.
      setDetailsUnit(null);
      // Same for the compare bar: it is opened for the node being looked at.
      setCompareBarRequested(false);
      // Land back on the Configuration tab for the newly-selected node —
      // a manually-chosen Releases tab shouldn't stick across node switches.
      // Kept, the tab stays; a tab the new node lacks falls back below.
      if (!keep) setActiveTab(homeTab);
      // A half-typed release name/notes for the PREVIOUS node's release must
      // never leak into the newly-selected node's publish.
      setIsNamingExpanded(false);
      setReleaseName('');
      setReleaseNotes('');
      // A lane selection belongs to the node it was made on — the new node's
      // release history is a different list entirely. The deep link that made
      // that selection goes with it: replayed on another node it would match
      // whichever unrelated release happens to share the same ReleaseNum.
      setReleaseSelection(null);
      setHighlightRelease(null);
      // The "just upgraded" display is purely transient for the current node's
      // interaction — drop it on node switch so it never persists across nodes
      // (and the Set can't grow unbounded over a session).
      setRecentlyUpgradedUnitIds((prev) => (prev.size ? new Set() : prev));
      // Open/closed rows are a decision about the node being looked at. Since
      // rows now start closed, a leaked forced-expand would open rows on a node
      // the user never opened them on, and a leaked collapse would hold a row
      // shut against the incoming-upgrade rule — so a newly selected node must
      // start from the pane's own default, fully collapsed.
      if (keep) {
        // Open and folded Units carry over by slug: the same Unit in the next Variant.
        const slugOf = new Map((unitsByDeployment.get(previousId) ?? []).map((u) => [u.unitId, u.slug]));
        const idBySlug = new Map((unitsByDeployment.get(selectedId) ?? []).map((u) => [u.slug, u.unitId]));
        const carry = (prev: Set<string>) => {
          const next = new Set<string>();
          prev.forEach((id) => {
            const to = idBySlug.get(slugOf.get(id) ?? '');
            if (to) next.add(to);
          });
          return next;
        };
        setForcedExpandedGroups(carry);
        setCollapsedGroups(carry);
      } else {
        setForcedExpandedGroups((prev) => (prev.size ? new Set() : prev));
        setCollapsedGroups((prev) => (prev.size ? new Set() : prev));
      }
      // Same for the oversized-unit opt-in: "render this one anyway" is a
      // decision about the node the user is looking at, not a standing
      // preference. Carrying it across nodes would silently re-introduce the
      // multi-second freeze on the next node that happens to reuse a unit id,
      // and would let the Set grow unbounded over a session.
      setMaterializedUnitIds((prev) => (prev.size ? new Set() : prev));
      setMaterializingUnitId(null);
      // And the per-unit "show me this one as source" override, for the same
      // reasons: it is a decision about a unit on the node being looked at, not
      // a standing preference, and the pane's own default must be Tree view
      // (components.md rule 13) every time a node is opened.
      setSourceOverrideUnitIds((prev) => (prev.size ? new Set() : prev));
    }, [selectedDeploymentIds, hasUpgradableUnits, resetStaging, keepPlaceOnSwitch, unitsByDeployment, homeTab]);

    // Honor a status-chip peek's deep-link to a specific tab. Runs AFTER the
    // node-switch reset above (later effect wins), so a chip that opens a NEW
    // node still lands on the requested tab; the nonce guard means it also
    // re-focuses when the node is already open, and never re-fires for a stale
    // request when the user later navigates normally.
    //
    // The request can arrive a render before the selection it names: the
    // selection comes back through the URL, the request does not. So a request
    // for another node waits for the selection to catch up, and is dropped only
    // once the selection moves somewhere else instead.
    const tabFocusWaitingOnRef = useRef<string | undefined>(undefined);
    useEffect(() => {
      if (!tabFocus || tabFocus.nonce === prevTabFocusNonceRef.current) return;
      const selectedId = selectedDeploymentIds.values().next().value;
      if (tabFocus.id !== selectedId) {
        if (tabFocusWaitingOnRef.current === undefined) {
          tabFocusWaitingOnRef.current = selectedId;
          return;
        }
        if (tabFocusWaitingOnRef.current === selectedId) return;
      }
      prevTabFocusNonceRef.current = tabFocus.nonce;
      tabFocusWaitingOnRef.current = undefined;
      if (tabFocus.id !== selectedId) return;
      // 'changeset' is the Configuration tab on the ChangeSet filter. A Deployment
      // that cannot release has no Releases tab, so a request for it opens
      // Configuration rather than an empty pane. Whether it can is known before its
      // Releases have loaded, which a request often arrives ahead of.
      const hasReleasesTab = canRelease;
      setActiveTab(
        tabFocus.tab === 'changeset' || (tabFocus.tab === 'releases' && !hasReleasesTab)
          ? 'config'
          : tabFocus.tab,
      );
      if (tabFocus.tab === 'changeset') setFilterModeWithStaging('changeset');
      if (tabFocus.releaseNum != null && hasReleasesTab) {
        setHighlightRelease({ num: tabFocus.releaseNum, nonce: tabFocus.nonce });
      }
    }, [tabFocus, selectedDeploymentIds, setFilterModeWithStaging, canRelease]);

    // The sheet's Incoming ticks live in the staging store: entering Incoming ticks every
    // change "Select all" would, once per Unit as its dry run lands, so a person starts from the
    // whole upgrade; leaving it drops the upgrade picks only, as edits and keeps are the
    // person's own work.
    const stagingDispatch = staging.dispatch;
    useEffect(() => {
      if (filterMode !== 'incoming') {
        if (autoStagedRef.current.size > 0) {
          for (const u of mergedUnits) stagingDispatch(u.unitId, { type: 'clearUpgradeOnly' });
          autoStagedRef.current = new Set();
          setEntryTicks(new Map());
        }
        return;
      }
      const added = new Map<string, ReadonlySet<string>>();
      for (const u of mergedUnits) {
        if (!u.upgradeEntry || autoStagedRef.current.has(u.unitId)) continue;
        autoStagedRef.current.add(u.unitId);
        const keys = selectAllUpgradeKeys(u);
        stagingDispatch(u.unitId, { type: 'stageAll', keys });
        added.set(u.unitId, new Set(keys));
      }
      if (added.size > 0) setEntryTicks((prev) => new Map([...prev, ...added]));
    }, [filterMode, mergedUnits, stagingDispatch]);
    // In Incoming, the staging is still what entering it set: the same ticks, no edit, no keep.
    const incomingPristine =
      filterMode === 'incoming' &&
      mergedUnits.every((u) => {
        const st = staging.stateOf(u.unitId);
        const entry = entryTicks.get(u.unitId) ?? new Set<string>();
        return (
          st.edits.size === 0 &&
          st.protection.size === 0 &&
          st.upgrades.size === entry.size &&
          [...st.upgrades].every((k) => entry.has(k))
        );
      });

    // Pre-bind the per-unit field handlers so each Unit's view receives stable
    // callback references across renders. Inline arrows would be recreated
    // every render, breaking the view's memo during unrelated re-renders
    // (group collapse, filter typing, etc.).
    // Keyed on mergedUnits (not filteredUnits) so callbacks are stable across
    // search keystrokes: filteredUnits changes on every character typed.
    const saveDataByUnit = useMemo(() => {
      if (!onSaveData) return null;
      const m = new Map<string, (newEncodedData: string) => Promise<void>>();
      for (const u of mergedUnits) {
        m.set(u.unitId, (newEncodedData) => onSaveData(u.unitId, u.spaceId, newEncodedData));
      }
      return m;
    }, [mergedUnits, onSaveData]);

    // Per-unit protection-commit binding: Keep on merge is a SEPARATE
    // endpoint and revision from the value write (onCommitStaged).
    const commitProtectionByUnit = useMemo(() => {
      if (!onCommitProtection) return null;
      const m = new Map<string, (guards: ResourceGuards[]) => Promise<boolean>>();
      for (const u of mergedUnits) {
        m.set(u.unitId, (guards) => onCommitProtection(u.unitId, u.spaceId, guards));
      }
      return m;
    }, [mergedUnits, onCommitProtection]);

    // Counted as the badge counts (countLogicalChanges), so the footer and the badge agree.
    const totalStaged = useMemo(
      () => mergedUnits.reduce((n, u) => n + countLogicalChanges([...stagedValueKeys(stagingStateOf(u.unitId))]), 0),
      [mergedUnits, stagingStateOf],
    );
    // Whether every change "Select all" would tick is ticked already: then it has nothing to do.
    const allSelectableStaged = useMemo(
      () =>
        mergedUnits.every((u) => {
          const upgrades = stagingStateOf(u.unitId).upgrades;
          return selectAllUpgradeKeys(u).every((k) => upgrades.has(k));
        }),
      [mergedUnits, stagingStateOf],
    );
    // Counted separately: a staged Keep on merge change is never part of "N staged" (value changes).
    const totalStagedProtection = useMemo(
      () => mergedUnits.reduce((n, u) => n + stagingStateOf(u.unitId).protection.size, 0),
      [mergedUnits, stagingStateOf],
    );
    const totalStagedProtectionProtectCount = useMemo(
      () =>
        mergedUnits.reduce((n, u) => {
          let keeps = 0;
          for (const keep of stagingStateOf(u.unitId).protection.values()) if (keep) keeps++;
          return n + keeps;
        }, 0),
      [mergedUnits, stagingStateOf],
    );
    // T / K: of the staged MANUAL edits (never upgrade picks), how many total and how many are
    // not yet effectively kept. Removals are not offered a keep.
    const keepableEditKeys = useCallback(
      (unitId: string): string[] =>
        [...stagingStateOf(unitId).edits]
          .filter(([key, value]) => !isStagedDeleteSentinel(value) && !/\.\d+(\.|$)/.test(stageKeyPath(key)))
          .map(([key]) => key),
      [stagingStateOf],
    );
    const isEffectivelyKept = useCallback(
      (unitId: string, key: string) =>
        stagingStateOf(unitId).protection.get(key) ?? isProtectedByUnit.get(unitId)?.(stageKeyPath(key)) ?? false,
      [stagingStateOf, isProtectedByUnit],
    );
    const totalStagedEditsKeepable = useMemo(
      () => mergedUnits.reduce((n, u) => n + keepableEditKeys(u.unitId).length, 0),
      [mergedUnits, keepableEditKeys],
    );
    const totalStagedEditsUnkept = useMemo(
      () =>
        mergedUnits.reduce(
          (n, u) => n + keepableEditKeys(u.unitId).filter((k) => !isEffectivelyKept(u.unitId, k)).length,
          0,
        ),
      [mergedUnits, keepableEditKeys, isEffectivelyKept],
    );
    // "Keep both on merge" stages a keep for every staged edit not yet kept; "Undo keep" takes
    // those back (staging-level, not commits).
    const keepStagedEdits = useCallback(() => {
      for (const u of mergedUnits) {
        for (const key of keepableEditKeys(u.unitId)) {
          if (!isEffectivelyKept(u.unitId, key)) stagingDispatch(u.unitId, { type: 'setProtection', key, keep: true, committed: false });
        }
      }
    }, [mergedUnits, keepableEditKeys, isEffectivelyKept, stagingDispatch]);
    const undoKeepStagedEdits = useCallback(() => {
      for (const u of mergedUnits) {
        for (const key of keepableEditKeys(u.unitId)) {
          const committed = isProtectedByUnit.get(u.unitId)?.(stageKeyPath(key)) ?? false;
          stagingDispatch(u.unitId, { type: 'setProtection', key, keep: committed, committed });
        }
      }
    }, [mergedUnits, keepableEditKeys, isProtectedByUnit, stagingDispatch]);

    // ── The bar's derived disclosure state ──
    // "one derived label, no new control" — this never adds a control, only
    // chooses which of the existing bar strings/buttons to show. The
    // `extraScope` heuristic (protection entries beyond what the T
    // staged-edited paths could account for) is a best-effort approximation:
    // exact per-path attribution of which staged protection entries came from
    // an edited row vs an independent kebab click would need path-level
    // plumbing across unit boundaries that isn't built, so it's a lower
    // bound, appended to the edits-based lead text rather than replacing it.
    // Whenever T > 0 (any manual edit is staged), this ALWAYS prefers the
    // edits-based may-be-overwritten/kept-on-merge framing and its
    // Keep-both/Undo-keep controls — even if an unrelated, independently-staged
    // lock/unlock also exists — rather than collapsing to a plain "N scope
    // changes" lead with no controls: an edited-and-kept row plus two
    // independent scope changes reads "1 staged · kept on merge · 2 more scope
    // changes" and keeps Undo-keep. An unrelated lock elsewhere should never
    // make the undo for what you JUST did disappear. It only affects the
    // wording, never which endpoint(s) get called or in what order.
    // The footer verb: edits and Keep on merge changes write with Update, upstream changes
    // merge with Upgrade.
    const footerCounts = useMemo(() => {
      let edits = 0;
      let upgrades = 0;
      const keeps = totalStagedProtection;
      for (const u of mergedUnits) {
        const c = stagedCounts(stagingStateOf(u.unitId));
        edits += c.edits;
        upgrades += countUpgradeChanges(u, commitPlan(stagingStateOf(u.unitId)).upgrades);
      }
      return { edits, upgrades, keeps };
    }, [mergedUnits, stagingStateOf, totalStagedProtection]);
    const footer = footerVerb(footerCounts);
    // The lead counts what is staged as the button and its peek do (footerCounts), so the
    // three never disagree.
    const stagedForLead = footerCounts.edits + footerCounts.upgrades;
    const barKeepState = useMemo((): {
      kind: 'none' | 'editsUnkept' | 'editsKept' | 'scopeUniform' | 'scopeMixed' | 'valuesAndScope';
      lead?: string;
      keepButtonLabel?: string; // "Keep both on merge" / "Keep N on merge" / "Keep N keys"
      showUndoKeep: boolean;
      showKeepButton: boolean;
    } => {
      const T = totalStagedEditsKeepable;
      const K = totalStagedEditsUnkept;
      if (totalStaged === 0 && totalStagedProtection === 0) {
        return { kind: 'none', showUndoKeep: false, showKeepButton: false };
      }
      if (totalStaged === 0) {
        // Pure scope batch — one endpoint, one revision.
        const uniform = totalStagedProtectionProtectCount === totalStagedProtection;
        return uniform
          ? {
              kind: 'scopeUniform',
              lead: `${totalStagedProtection} ${totalStagedProtection === 1 ? 'key' : 'keys'} will be kept on merge`,
              keepButtonLabel: `Keep ${totalStagedProtection} ${totalStagedProtection === 1 ? 'key' : 'keys'}`,
              showUndoKeep: false,
              showKeepButton: false, // committed via the relabeled Upgrade-slot button, not a separate stage-only action
            }
          : {
              kind: 'scopeMixed',
              lead: `${totalStagedProtection} scope ${totalStagedProtection === 1 ? 'change' : 'changes'}`,
              keepButtonLabel: `Update ${totalStagedProtection} ${totalStagedProtection === 1 ? 'key' : 'keys'}`,
              showUndoKeep: false,
              showKeepButton: false,
            };
      }
      // Value changes are staged. `extraScope`: staged protection entries
      // beyond what the T edited paths could plausibly account for — a
      // best-effort lower bound (see the approximation note above), appended
      // to the edits-based lead rather than replacing it, so an unrelated
      // independent lock/unlock never hides the Keep-both/Undo-keep controls,
      // whatever else is staged at the same time.
      const extraScope = Math.max(0, totalStagedProtection - T);
      const extraScopeSuffix = extraScope > 0 ? ` · ${extraScope} more scope ${extraScope === 1 ? 'change' : 'changes'}` : '';
      if (T === 0) {
        if (totalStagedProtection === 0) return { kind: 'none', showUndoKeep: false, showKeepButton: false };
        return {
          kind: 'valuesAndScope',
          lead: `${stagedForLead} staged · ${totalStagedProtection} scope ${totalStagedProtection === 1 ? 'change' : 'changes'}`,
          showUndoKeep: false,
          showKeepButton: false,
        };
      }
      if (K === 0) {
        return {
          kind: 'editsKept',
          lead: `${stagedForLead} staged · ${T === 2 ? 'both' : T} kept on merge${extraScopeSuffix}`,
          showUndoKeep: true,
          showKeepButton: false,
        };
      }
      return {
        kind: 'editsUnkept',
        lead: `${stagedForLead} staged · ${K === 2 && K === T ? 'both' : K} may be overwritten${extraScopeSuffix}`,
        keepButtonLabel: `Keep ${K === 2 && K === T ? 'both' : K} on merge`,
        showUndoKeep: false,
        showKeepButton: true,
      };
    }, [totalStaged, stagedForLead, totalStagedProtection, totalStagedProtectionProtectCount, totalStagedEditsKeepable, totalStagedEditsUnkept]);

    // Clear the hover flag whenever the Upgrade button becomes disabled while the
    // cursor may still be over it. A disabled element does not dispatch mouseleave,
    // so clicking Upgrade (enabled→disabled with no enabled frame under a stationary
    // cursor) would otherwise latch `upgradeHovered` true forever — leaving the
    // upgrade-preview dim stuck on the 'all' tab after the upgrade completes. This
    // covers ANY path that disables the button while hovered, not just commit.
    useEffect(() => {
      if (totalStaged === 0 || isUpgrading) setUpgradeHovered(false);
    }, [totalStaged, isUpgrading]);

    // Commit the staged changes (upgrades + manual edits) directly — the Upgrade
    // button runs this with no intermediate review step.

    const handleConfirmCommit = useCallback(() => {
      // Belt-and-suspenders: also clear the hover flag on commit so the disabled
      // button's swallowed mouseleave can never leave the preview dim stuck on.
      setUpgradeHovered(false);
      setCommitError(null);
      setRecentlyUpgradedUnitIds((prev) => {
        const next = new Set(prev);
        for (const u of mergedUnits) if (hasRealUpgrade(u)) next.add(u.unitId);
        return next;
      });
      // Dormant units have nothing stageable, so the staged commits below never
      // reach them: a wholesale upgrade advances each one's revision pointer.
      // It is the same payload as a fully staged upgrade, so it takes the same
      // upgrade:true mutation and the caller's isUpgrading tracking
      // (handleCommitStaged in AppComponentView.tsx).
      if (onCommitStaged) {
        for (const u of dormantUpgradeableUnits) {
          void onCommitStaged(u.unitId, u.spaceId, { kind: 'upgrade-all' });
        }
      }
      // What the sheet staged, per Unit, from the staging store. Keep on merge is its own
      // revision: a wholesale upgrade is a merge, so the guards go first and it cannot overwrite
      // what is kept; any other batch writes its values first, then the guards, so a guard set
      // first does not withhold the values the person chose.
      const failed: string[] = [];
      for (const u of mergedUnits) {
        const state = stagingStateOf(u.unitId);
        const built = buildSheetCommit(u, state);
        // Nothing of this Unit is written, guards included: a guard alone would commit Keep on
        // merge without the values it was staged with.
        if (built && 'error' in built) {
          failed.push(`${u.slug}: ${built.error}`);
          continue;
        }
        const commitGuards = commitProtectionByUnit?.get(u.unitId);
        const guards = state.protection.size > 0 && commitGuards ? buildProtectionEdits(state.protection, u.data, u.hasUpstream) : undefined;
        /** False when values were staged and not written (the write failed or was cancelled). */
        const writeValues = async (): Promise<boolean> => {
          if (!built) return true;
          if (!onCommitStaged) return false;
          const outcome = await onCommitStaged(u.unitId, u.spaceId, built.payload);
          // The write failed (the caller shows why) or the person cancelled it: the edits stay.
          if (outcome === false) return false;
          stagingDispatch(u.unitId, {
            type: 'committed',
            withheldKeys: typeof outcome === 'object' ? outcome.withheldKeys : undefined,
          });
          return true;
        };
        const writeGuards = async (): Promise<boolean> => {
          if (!guards || !commitGuards) return true;
          const ok = await commitGuards(guards);
          if (ok) stagingDispatch(u.unitId, { type: 'protectionCommitted' });
          return ok;
        };
        void (async () => {
          const wholesale = built?.payload.kind === 'upgrade-all';
          if (wholesale) {
            if (await writeGuards()) await writeValues();
          } else if (await writeValues()) {
            await writeGuards();
          }
        })();
      }
      if (failed.length > 0) setCommitError(`${failed.join('; ')}. Staged changes were not committed.`);
    }, [mergedUnits, dormantUpgradeableUnits, onCommitStaged, stagingStateOf, stagingDispatch, commitProtectionByUnit]);

    // The dormant revision-gap state, surfaced IN the panel rather
    // than only through the Upgrade button's tooltip: the component is behind
    // its upstream but the dry run found nothing stageable, so the Incoming
    // list looks empty for no visible reason.
    //
    // Deliberately NOT the Upgrade button's own `isDormantEdgeCase`: that one
    // has no loading guard (correct for the button — it only decides enabled/
    // disabled), so reusing it here would flash the explainer while the dry run
    // is still in flight, since totalUpgradableFields is 0 until it resolves.
    // `isDryRunLoading` is the same signal the Incoming segment's `dormant`
    // dimming uses, so the explainer and the dimmed segment appear together.
    const isDormantRevisionGap =
      totalStaged === 0 &&
      totalUpgradableFields === 0 &&
      !!hasUpgradableUnits &&
      !isUpgrading &&
      !isDryRunLoading;
    const showDormantBanner =
      isDormantRevisionGap && dormantBannerDismissedFor !== selectedDeployment?.deploymentId;
    // Nothing staged, nothing ticked, nothing to say: the Configuration footer goes, rather than
    // a disabled "Upgrade 0" that reads as broken. Outside Incoming, with incoming changes, it is
    // one quiet button to review them.
    const footerIdle =
      activeTab === 'config' &&
      !isSettingsOpen &&
      totalStaged === 0 &&
      totalStagedProtection === 0 &&
      !successMessage &&
      !isDormantRevisionGap &&
      !isUpgrading &&
      !(scopeFilter === 'kept-on-merge' && totalKeptOnMergeN > 0);
    const reviewIncoming = footerIdle && filterMode !== 'incoming' && totalUpgradableFields > 0 && !isComparing;
    // Outside Incoming, upstream changes keep an entry in the footer, staged edits or not, so
    // they are not forgotten: a violet text button with the Stale up arrow, which opens the
    // Incoming scope (whose fields are the Stale ones).
    const incomingEntry = filterMode !== 'incoming' && totalUpgradableFields > 0 && !isComparing;
    const reviewIncomingButton = (pushRight: boolean) => (
            <Button
              data-testid='component-review-incoming-button'
              variant='text'
              size='small'
              onClick={() => {
                setFilterModeWithStaging('incoming');
                setScopeFilter(null);
              }}
              startIcon={
                <Box component='span' aria-hidden sx={{ display: 'inline-flex', width: 12, height: 12, '& svg': { width: 12, height: 12 } }}>
                  <UpgradingIcon />
                </Box>
              }
              sx={{
                ...bottomBarTextButtonSx,
                ml: pushRight ? 'auto' : 0,
                color: componentTheme.upgradeInk,
                fontWeight: 600,
                '& .MuiButton-startIcon': { mr: '6px' },
                '&:hover': { bgcolor: componentTheme.upgradeMuted, color: componentTheme.upgradeInk },
              }}
            >
              {`Review ${totalUpgradableFields} incoming`}
            </Button>
    );

    // Inline unit details mode: render the details pane in place of the overview.
    // The overview's local state remains mounted (we early-return above its JSX
    // but the component stays mounted), so `onBack` restores the prior state.
    if (detailsUnit && onUpdateUnitMeta) {
      return (
        <UnitDetailsPane
          unitId={detailsUnit.unitId}
          spaceId={detailsUnit.spaceId}
          slug={detailsUnit.slug}
          width={width}
          defaultWidth={defaultWidth}
          isResizing={isResizing}
          onWidthChange={onWidthChange}
          onResizeStart={onResizeStart}
          onResizeEnd={onResizeEnd}
          layoutRef={layoutRef}
          onBack={() => setDetailsUnit(null)}
          onClose={() => { setDetailsUnit(null); onClose?.(); }}
          onUpdateUnitMeta={onUpdateUnitMeta}
          onNavigate={(uid, sid, sl) => {
            setDetailsUnit({ unitId: uid, spaceId: sid, slug: sl });
            onFocusDeployment?.(sid);
          }}
        />
      );
    }

    return (
      <PaneContainer
        ref={containerRef}
        data-testid='component-side-pane'
        // Which Variant the pane shows now: a caller that waits for the next Variant's content reads it.
        data-space-id={selectedDeployment?.deploymentId}
        $width={width}
        $isResizing={isResizing}
        className={showUpgradePreview ? 'pane-upgrade-preview' : undefined}
        sx={{
          // In upgrade-preview mode, tint unchecked non-blocked checkboxes purple
          // and scale them slightly so they read as "ready to check". Blocked rows
          // lose their dim (opacity 1) — the lock-icon shake this used to also
          // trigger was removed with the lock glyph itself (the dashed provenance
          // border now carries that signal).
          '&.pane-upgrade-preview .upgrade-pill:not(.upgrade-pill-blocked) .MuiCheckbox-root': {
            color: componentTheme.upgrade,
            transform: 'scale(1.07)',
          },
          '&.pane-upgrade-preview .upgrade-pill-blocked': {
            opacity: 1,
          },
          // Filling a box that draws its own edges (the View explorer's panel).
          ...(fill ? { width: '100%', borderLeft: 0, transition: 'none' } : {}),
        }}
      >
        {!fill && (
          <ResizeHandle
            data-testid='component-side-pane-resize'
            onMouseDown={handleResizeStart}
            onDoubleClick={handleResizeDoubleClick}
          />
        )}

        {/* The title and tabs rows. They go away once the Configuration list scrolls down past
            them, and any scroll up brings them back; the filter row and the resource heading
            stay. They go or come whole, so they are never shown cut. */}
        <Box
          ref={chromeTopRef}
          data-testid='component-side-pane-chrome-top'
          sx={{ flexShrink: 0, containerType: 'inline-size', display: chromeAway ? 'none' : 'block', position: 'relative', zIndex: 1 }}
        >
          <PaneTitleRow
            componentName={headerComponent}
            name={selectedDeployment?.displayName ?? 'Component Review'}
            nameHref={filterUrl}
            targets={headerTargets}
            deliveryPath={deliveryPath}
            clusterUnit={clusterUnitPath && clusterUnit?.Slug ? { slug: clusterUnit.Slug, path: clusterUnitPath } : undefined}
            narrow={isNarrowPane}
            compare={
              // Only where the host compares (the Components page); the View explorer compares from its table.
              selectedDeployment && compareOptions.length > 1 && onCompareSelectionChange
                ? { pressed: isCompareBarOpen, onToggle: handleCompareToggle }
                : undefined
            }
            onCreateVariant={
              onCreateVariant && selectedDeployment ? () => onCreateVariant(selectedDeployment.deploymentId) : undefined
            }
            onClose={onClose}
            actions={titleActions}
          />
          {belowTitle}
          {/* A Summary first where the host gives one (the View explorer).
              Every Variant has Configuration and Settings; Releases when it has a release Target,
              Readme when it has a README.md Unit or Readme annotation, and Gates when its Triggers
              found something. */}
          <PaneTabs
            value={activeTab}
            onChange={(_, v: PaneContentTab) => handleTabChange(v)}
            variant='scrollable'
            scrollButtons={false}
            aria-label='Side pane content'
          >
            {hasSummary && <PaneTab label='Summary' value='summary' data-testid='component-pane-tab-summary' />}
            <PaneTab label='Configuration' value='config' data-testid='component-pane-tab-config' />
            {canRelease && release && (
              <PaneTab
                value='releases'
                data-testid='component-pane-tab-releases'
                label={
                  <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    Releases
                    {isReleaseFresh && <TabFreshDot data-testid='component-releases-tab-fresh-dot' />}
                  </Box>
                }
              />
            )}
            {hasReadme && <PaneTab label='Readme' value='readme' data-testid='component-pane-tab-readme' />}
            {showGatesTab && (
              <PaneTab
                value='gates'
                data-testid='component-pane-tab-gates'
                label={
                  <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    Gates
                    <GateCountBadge count={componentGates.count} />
                  </Box>
                }
              />
            )}
            {selectedDeployment && <PaneTab label='Settings' value='settings' data-testid='component-pane-tab-settings' />}
          </PaneTabs>
        </Box>

        {/* Content band: error card + the tab contents (below) PLUS the Space
            settings sheet of the Settings tab all share this box. It — not
            PaneContainer — is the settings sheet's positioned ancestor, so the
            sheet's `position: absolute; inset: 0` covers exactly this band:
            never the title and tabs above (outside this box) and never
            BottomBar below (also outside this box, unconditionally rendered
            after it closes). PaneContent stays a normal mounted flex child
            here at all times — the sheet only sits visually on top of it via
            z-index, so the Unit sheets under it never unmount and keep their
            place. */}
        {/* `isolation: 'isolate'` establishes a fresh stacking context for this
            band: several treeview rows use their own z-index (up to 20, e.g.
            diffStyles.ts's $plain ReviewRow at 11, the column-resize divider at
            10, ComponentKeyComposer's popover at 20) for THEIR internal
            layering needs. Without isolation those values compete directly
            against the sheet's z-index at the PaneContainer level instead of
            staying scoped to this band, and specific rows visibly punch through
            the sheet. Isolating guarantees the sheet (below) only has to out-
            rank whatever is used inside this band, never anything outside it. */}
        <Box
          onScrollCapture={handleChromeScroll}
          sx={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', isolation: 'isolate' }}
        >

        {/* Pane-wide, not tab-scoped: a Release/Withdraw error (Releases tab
            action) and an Apply/Upgrade error (Configuration tab action)
            must both surface regardless of which tab is currently showing. */}
        {error && (
          <ErrorCard data-testid='component-error-card'>
            <ErrorHeader>
              <ErrorOutlineIcon sx={{ fontSize: 18, color: componentTheme.danger }} />
              <Typography
                sx={{
                  fontSize: 15,
                  fontWeight: 700,
                  fontFamily: componentTheme.fontSans,
                  color: componentTheme.danger,
                  flex: 1,
                }}
              >
                {error.title}
              </Typography>
              <Typography
                sx={{
                  fontSize: 13,
                  fontFamily: componentTheme.fontSans,
                  color: componentTheme.danger,
                  opacity: 0.7,
                  flexShrink: 0,
                }}
              >
                {formatTimeAgo(error.timestamp)}
              </Typography>
            </ErrorHeader>
            <ErrorDetail>{error.detail}</ErrorDetail>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button
                size='small'
                onClick={onClearError}
                sx={{
                  textTransform: 'none',
                  fontWeight: 600,
                  fontSize: 14,
                  borderRadius: '6px',
                  color: componentTheme.danger,
                  border: `1px solid ${componentTheme.danger}`,
                  px: 1.5,
                  '&:hover': { backgroundColor: componentTheme.dangerHoverTint },
                }}
              >
                Dismiss
              </Button>
            </Box>
          </ErrorCard>
        )}

        {canRelease && release && activeTab === 'releases' && (
          // The v7 pane is edge-to-edge and draws its own dividers, so the
          // shared PaneContent's padding/gap are zeroed here — it is kept for
          // the scroll container (and the sticky pane head that needs one).
          <PaneContent sx={{ padding: 0, gap: 0 }}>
            <ReleasesPane
              release={release}
              targetName={selectedDeployment?.releaseTargetName}
              releaseUnits={releaseUnits}
              unreleased={unreleased}
              highlightRelease={highlightRelease}
              onHighlightConsumed={handleHighlightConsumed}
              selection={effectiveReleaseSelection}
              selectionPending={releaseSelectionPending}
              onSelectionChange={setReleaseSelection}
            />
          </PaneContent>
        )}

        {activeTab === 'gates' && selectedDeployment && (
          <PaneContent sx={{ padding: 0, gap: 0 }}>
            <GatesPane
              key={selectedDeployment.deploymentId}
              data={componentGates}
              spaceSlug={selectedDeployment.slug}
              onOpenConfiguration={handleGateOpenConfiguration}
              onFixInOrigin={handleGateFixInOrigin}
              componentUnits={componentGateUnits}
              componentSpaceIds={componentSpaceIds}
            />
          </PaneContent>
        )}

        {activeTab === 'summary' && hasSummary && (
          <PaneContent sx={{ padding: 0, gap: 0 }} data-testid='component-pane-summary'>
            {summary?.(summaryApi)}
          </PaneContent>
        )}

        {activeTab === 'readme' && hasReadme && (
          <PaneContent sx={{ padding: 0, gap: 0 }}>
            <ReadmePane
              spaceReadme={spaceReadme}
              data={readmeUnit ? (readmeUnit.data ?? '') : undefined}
              loading={!!isUnitDataFetching}
            />
          </PaneContent>
        )}

        {(activeTab === 'config' || activeTab === 'settings') && selectedDeployment && (
          <CompareColumnDnd
            order={compareSelection}
            labels={compareLabelById}
            onReorder={handleCompareSelectionChange}
          >
            {isCompareBarOpen && compareOptions.length > 1 && (
              <Box data-testid='component-compare-bar' sx={{ flex: 'none' }}>
                <DeploymentSelectors
                  options={compareOptions}
                  selection={compareSelection}
                  onSelectionChange={handleCompareSelectionChange}
                />
              </Box>
            )}

            {isComparing && (
              <ComponentCompareSection
                units={compareUnitsWithProtection}
                deploymentCount={compareSelection.length}
                onCommitStaged={onCommitStaged}
              />
            )}
          </CompareColumnDnd>
        )}

        {mergedUnits.filter(hasUnreleasedChanges).map((u) => (
          <UnreleasedKeysProbe key={u.unitId} unit={u} onKeys={setUnreleasedKeys} />
        ))}
        {(activeTab === 'config' || activeTab === 'settings') && !isComparing && (
        <>
        <ComponentToolbar
          testIdPrefix="component"
          paneWidth={width}
          filterText={filterText}
          matchCount={matchCount}
          onFilterTextChange={setFilterText}
          viewMode={viewMode}
          onViewModeChange={(mode) => {
            // Overview cannot be searched, so a search left in the box would
            // narrow the units with nothing on screen saying why.
            if (mode === 'overview') setFilterText('');
            if (mode !== viewMode) {
              trackConfigViewShown({ view: CONFIG_VIEW_NAME[mode], surface: 'component_drawer', trigger: 'switch' });
            }
            setViewMode(mode);
          }}
          searchDisabledReason={viewMode === 'overview' ? 'Search is not available in Overview' : undefined}
          filterMode={filterMode}
          onFilterModeChange={(next) => { setFilterModeWithStaging(next); setScopeFilter(null); }}
          totalUpgradableFields={totalUpgradableFields}
          isDryRunLoading={isDryRunLoading}
          hasUpgradableUnits={hasUpgradableUnits}
          totalAllFields={totalAllFields}
          hasChangeSet={hasChangeSet}
          totalChangeSetFields={totalChangeSetFields}
          isChangeSetLoading={isChangeSetLoading}
          changeSetTooltip={changeSetTooltip}
          scopeFilter={scopeFilter}
          onScopeFilterChange={setScopeFilter}
          totalLocalOverrides={totalLocalOverrides}
          totalChanges={totalChanges}
          changesTitle={changesTitle}
          totalCheckableM={totalCheckableM}
          totalKeptOnMergeN={totalKeptOnMergeN}
          totalLiveL={totalLiveL}
          unitScope={unitScope}
          onUnitScopeChange={onUnitScopeChange}
          includeHiddenUnits={includeHiddenUnits}
          onIncludeHiddenUnitsChange={onIncludeHiddenUnitsChange}
          hiddenUnitsState={hiddenUnitsState}
          hiddenUnitsError={hiddenUnitsError}
          leading={
            // While the title row is scrolled away, the filter row names the Variant, so the
            // reader still knows which one the list is.
            chromeAway && selectedDeployment ? (
              <Box
                component='span'
                data-testid='component-filter-title'
                title={selectedDeployment.displayName}
                sx={{
                  flex: '0 1 auto',
                  minWidth: 24,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  fontFamily: componentTheme.fontSans,
                  fontSize: 12,
                  fontWeight: 600,
                  color: componentTheme.fgMuted,
                }}
              >
                {selectedDeployment.displayName}
              </Box>
            ) : undefined
          }
          trailing={
            chromeAway && onClose ? (
              <ChromePeek title='Close'>
                <Box component='button' type='button' aria-label='Close' data-testid='component-filter-close' onClick={onClose} sx={quietIconButtonSx}>
                  <CloseIcon />
                </Box>
              </ChromePeek>
            ) : undefined
          }
        />

        {/* Kept-on-merge flatnote — page-specific explanatory text for the
            flattened scope view, not a toolbar control, so it stays here
            rather than moving into the shared ComponentToolbar. */}
        {scopeFilter === 'kept-on-merge' && (
          <Box
            data-testid='component-kept-on-merge-flatnote'
            sx={{
              px: '10px', py: '5px',
              fontFamily: componentTheme.fontSans, fontSize: 11,
              color: componentTheme.fgSubtle,
              background: componentTheme.bgSubtle,
              borderBottom: `1px solid ${componentTheme.borderSubtle}`,
            }}
          >
            Set here and kept on merge. A merge from base will not change these.
          </Box>
        )}

        {/* `unit-list` is also the guided
            tour's stable handle for "the Configuration view" as a whole. Its
            only alternative, `component-leaf-row`, is stamped per row, so a
            tour anchor resolved to whichever row happened to match first
            (`apiVersion`) while the copy described the entire view. */}
        <PaneContent
          data-testid='unit-list'
          data-chrome-scroll
          // The container the Unit cards' narrow-pane rules read, on the quiet ground the cards sit on.
          sx={{ containerType: 'inline-size', background: componentTheme.bgSubtle }}
        >
          {activeTab === 'config' && configTop}
          {selectedDeployment && (
            <ChangeSetWaitNotice
              deployment={selectedDeployment}
              deployments={deployments}
              onOpenChangeSet={onOpenChangeSet}
            />
          )}
          {filterMode === 'changeset' && selectedDeployment && onCloseChangeSet && (
            <ChangeSetCloseBar deployment={selectedDeployment} onCloseChangeSet={onCloseChangeSet} />
          )}
          {showDormantBanner && (
            <Box
              data-testid='dormant-upgrade-banner'
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                mx: 1,
                mt: '6px',
                mb: '2px',
                px: '10px',
                py: '7px',
                borderRadius: '7px',
                // Faint upgrade tint (not borderMuted) so the explainer reads as
                // belonging to the Upgrade action rather than as a warning.
                border: `1px solid ${componentTheme.upgradeEdge}`,
                background: componentTheme.bgSubtle,
                fontSize: 11,
                fontFamily: componentTheme.fontSans,
                color: componentTheme.fgMuted,
              }}
            >
              <Box component='span' sx={{ flexShrink: 0, color: componentTheme.upgrade, opacity: 0.8, lineHeight: 1 }}>
                <svg viewBox='0 0 14 14' fill='none' stroke='currentColor' strokeWidth='1.5' style={{ width: 12, height: 12, display: 'block' }}>
                  <circle cx='7' cy='7' r='5.5' />
                  <line x1='7' y1='5' x2='7' y2='7.5' />
                  <circle cx='7' cy='9.5' r='0.6' fill='currentColor' stroke='none' />
                </svg>
              </Box>
              <Box component='span' sx={{ flex: 1, lineHeight: 1.4 }}>
                The upstream changes don&apos;t touch this component&apos;s fields. Upgrading only brings the revision in line &mdash; your config won&apos;t change.
              </Box>
              <Box
                component='button'
                onClick={() => setDormantBannerDismissedFor(selectedDeployment?.deploymentId ?? null)}
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '2px',
                  borderRadius: '4px',
                  color: componentTheme.fgSubtle,
                  flexShrink: 0,
                  lineHeight: 1,
                  transition: 'color .12s, background .12s',
                  '&:hover': { color: componentTheme.fgDefault, background: componentTheme.bgInset },
                }}
                aria-label='Dismiss'
              >
                <svg viewBox='0 0 12 12' fill='none' stroke='currentColor' strokeWidth='1.8' style={{ width: 11, height: 11 }}>
                  <line x1='2' y1='2' x2='10' y2='10' />
                  <line x1='10' y1='2' x2='2' y2='10' />
                </svg>
              </Box>
            </Box>
          )}
          {hasUnreleasableUnitsOnly && (
            <Box
              data-testid='component-units-none-releasable'
              sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                py: 6,
                px: 3,
                gap: 1,
                fontFamily: componentTheme.fontSans,
              }}
            >
              <Typography sx={{ fontSize: 13, fontFamily: componentTheme.fontSans, color: componentTheme.fgMuted }}>
                No releasable units
              </Typography>
              <Button size='small' onClick={() => onUnitScopeChange('all')}>
                Show all units
              </Button>
            </Box>
          )}
          {filteredUnits.length === 0 && !filterText && !hasUnreleasableUnitsOnly && !isUnitDataFetching && (
            <Box
              data-testid='unit-list-empty'
              sx={{ py: 6, px: 3, textAlign: 'center', fontFamily: componentTheme.fontSans, fontSize: 13, color: componentTheme.fgMuted }}
            >
              This Space has no Units.
            </Box>
          )}
          {filteredUnits.length === 0 && filterText && (
            <Box
              sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                py: 6,
                px: 3,
                gap: 1,
              }}
            >
              <SearchIcon sx={{ fontSize: 32, color: componentTheme.fgSubtle, opacity: 0.5 }} />
              <Typography
                sx={{
                  fontSize: 13,
                  fontFamily: componentTheme.fontSans,
                  color: componentTheme.fgMuted,
                }}
              >
                No results for &ldquo;{filterText}&rdquo;
              </Typography>
            </Box>
          )}
          {filteredUnits.map((unit) => {
            const upgradeLoading = unit.isUpgradeLoading && !unit.upgradeEntry;
            const upgradeError = unit.upgradeEntry ? undefined : unit.upgradeError;
            const unitKey = unit.unitId;
            const isUnitExpanded = isUnitExpandedInPane(unit, expansionState);
            // A unit is "changed" by an upgrade if at least one upstream field
            // would ACTUALLY upgrade — including brand-new paths. Only paths the
            // unit overrides with a local value set are excluded. A unit whose
            // every available upgrade is blocked by a local override is treated
            // as unchanged and dimmed while the Upgrade button is hovered, to
            // preview the real upgrade scope. Units still computing their
            // upgrade stay "changed" (not dimmed). A just-upgraded unit also stays
            // un-dimmed so its accepted rows clearly read as upgraded.
            const isUpgradeChanged =
              unit.isUpgradeLoading || hasRealUpgrade(unit) || recentlyUpgradedUnitIds.has(unitKey);

            // Is THIS unit showing source while the pane shows trees?
            //
            // `isUnitGated` is re-evaluated here rather than trusting the Set
            // alone, and that is the safety property, not belt-and-braces: it
            // makes the override structurally incapable of applying to a
            // MATERIALIZED unit: a materialized unit shows its sheet, and a
            // switch to Source there would unmount it and lose its place.
            // (A gated unit has no mounted sheet to lose in the first place:
            // its body is the placeholder card.)
            //
            // Also gated on the pane being in 'diff': when the pane toggle is
            // on Source everything is already source, so the per-unit override
            // is dormant rather than double-applied — and it is remembered, so
            // toggling the pane back to Tree restores exactly what was on
            // screen before.
            // The field sheet draws All and the scopes but Incoming and Kept on merge, which still
            // use the tree.
            // A Unit whose data read has once settled is never "loading" again: a refetch for
            // another Unit flips the one shared flag, and an empty Unit would wait forever.
            if (!isUnitDataFetching) settledDataUnitIds.current.add(unit.unitId);
            const unitDataLoading = !!isUnitDataFetching && !unit.data && !settledDataUnitIds.current.has(unit.unitId);
            const sheetShown =
              viewMode === 'diff' && (filterMode === 'incoming' || filterMode === 'all' || filterMode === 'changeset');
            const isSourceOverridden =
              viewMode === 'diff' &&
              isUnitGated(unit, materializedUnitIds) &&
              sourceOverrideUnitIds.has(unitKey);

            return (
              <UnitRow
                key={unit.unitId}
                data-testid='unit-card'
                // The Unit across Variants, for keeping the reader's place on a switch.
                data-unit-slug={unit.slug}
                // The source view is always rendered fully opaque, so we only
                // tag unchanged units with the dim class in diff view. The
                // upgrade-preview dim (.pane-upgrade-preview .unit-unchanged)
                // therefore never affects the source view.
                // A Unit with nothing incoming says so (in its body when open, on its header when
                // folded), so it dims only while the Upgrade button is hovered, never for the
                // scope alone.
                className={viewMode === 'diff' && !isUpgradeChanged && upgradeHovered ? 'unit-unchanged' : undefined}
              >
                <UnitHeader
                  unit={unit}
                  dataLoading={unitDataLoading}
                  originError={originErrorUnitIds.has(unit.unitId)}
                  spaceSlug={deploymentMap.get(unit.spaceId)?.slug ?? unit.spaceId}
                  expanded={isUnitExpanded}
                  note={
                    filterMode === 'incoming' && viewMode === 'diff' && !isUnitExpanded && !isUpgradeChanged
                      ? 'Nothing incoming'
                      : undefined
                  }
                  held={isUnitGated(unit, materializedUnitIds)}
                  filterText={filterText}
                  canOpenDetails={!!onUpdateUnitMeta}
                  onToggle={() => {
                    // A click has to reconcile BOTH sets to invert the effective
                    // state, because each one alone can only move it in a single
                    // direction: `forcedExpandedGroups` is the only thing that
                    // opens a unit no rule opens by itself, and `collapsedGroups`
                    // is the only thing that closes a unit the incoming-upgrade
                    // or just-upgraded rule opens. Flipping one would leave the
                    // other pinning the row, so a click on some units would do
                    // nothing.
                    if (isUnitExpanded) {
                      setCollapsedGroups((prev) => setSetMember(prev, unitKey, true));
                      setForcedExpandedGroups((prev) => setSetMember(prev, unitKey, false));
                    } else {
                      setCollapsedGroups((prev) => setSetMember(prev, unitKey, false));
                      setForcedExpandedGroups((prev) => setSetMember(prev, unitKey, true));
                    }
                  }}
                  onOpenDetails={() => setDetailsUnit({ unitId: unit.unitId, spaceId: unit.spaceId, slug: unit.slug })}
                  onReview={() => {
                    setCollapsedGroups((prev) => setSetMember(prev, unitKey, false));
                    setForcedExpandedGroups((prev) => setSetMember(prev, unitKey, true));
                  }}
                />
                {isUnitExpanded && (
                  <>
                    {upgradeError && !sheetShown && (
                      <Typography
                        data-testid='component-unit-entry-error'
                        sx={{
                          px: 2,
                          py: 1.5,
                          fontSize: 12.5,
                          fontFamily: componentTheme.fontSans,
                          color: componentTheme.danger,
                        }}
                      >
                        The changes to this Unit could not be read: {upgradeError}
                      </Typography>
                    )}
                    {upgradeLoading && sheetShown && (
                      <SheetSkeleton />
                    )}
                    {upgradeLoading && !sheetShown && (
                      <Box
                        sx={{
                          px: 2,
                          py: 1.5,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 0.75,
                        }}
                      >
                        <Skeleton
                          variant='rounded'
                          width={80}
                          height={14}
                          sx={{ bgcolor: componentTheme.upgradeSkeleton, borderRadius: '4px' }}
                        />
                        <Skeleton
                          variant='rounded'
                          height={26}
                          sx={{ bgcolor: componentTheme.upgradeSkeletonQuiet, borderRadius: '4px' }}
                        />
                        <Skeleton
                          variant='rounded'
                          height={26}
                          sx={{ bgcolor: componentTheme.upgradeSkeletonQuiet, borderRadius: '4px' }}
                        />
                      </Box>
                    )}
                    {/* ── Oversized-unit gate ────────────────────────────────
                        Sits OUTSIDE the Unit's sheet on purpose: the gate
                        only ever sees `unit.data`, a configuration STRING, and a gated
                        unit's section is never mounted, so no decode, no YAML
                        parse and no tree build happen for it at all. Gating from
                        inside the section would mean the section had already
                        been handed the payload and run its memos.

                        Per-unit because expansion is not a one-row-at-a-time
                        affair: an auto-expand rule (incoming upgrades, a scope
                        filter, a just-committed upgrade) can open several units
                        at once, and clicks accumulate open rows. The cost of a
                        parse is paid per unit, so the gate has to be decided per
                        unit too — a single 5MB payload among ten open rows would
                        otherwise stall the whole pane. */}
                    {!upgradeLoading && !upgradeError && viewMode === 'diff' && isUnitGated(unit, materializedUnitIds) && !isSourceOverridden && (
                      isMaterializing && materializingUnitId === unit.unitId ? (
                        <HeavyUnitLoading narrate />
                      ) : (
                        <HeavyUnitGate
                          data={unit.data}
                          slug={unit.slug}
                          toolchainType={unit.toolchainType}
                          onRenderAnyway={() => handleRenderAnyway(unit.unitId)}
                          onOpenInSource={() => handleOpenInSource(unit.unitId)}
                        />
                      )
                    )}
                    {!upgradeLoading && (!upgradeError || sheetShown) && viewMode === 'diff' && !isUnitGated(unit, materializedUnitIds) && (
                      // A large-but-allowed unit shows skeleton rows for the one
                      // high-priority render before the deferred key catches up,
                      // so the pane's chrome paints without waiting on its tree.
                      // Small units skip this entirely — see shouldDeferUnitPaint.
                      isHeavyPaintPending && shouldDeferUnitPaint(unit.data) ? (
                        <HeavyUnitLoading />
                      ) : sheetShown ? (
                        // The spec sheet: the fields of the Unit in document order, all of them or
                        // the fields of one scope.
                        <SpecSheet
                          unit={unit}
                          filterText={filterText}
                          onTogglePin={onTogglePinField}
                          isPinned={isPinnedField}
                          scope={
                            filterMode === 'incoming' || filterMode === 'changeset'
                              ? 'incoming'
                              : scopeFilter === 'changes'
                                ? 'changes'
                                : scopeFilter === 'kept-on-merge'
                                  ? 'kept'
                                  : scopeFilter
                                    ? 'local'
                                    : 'all'
                          }
                          deployments={deployments}
                          unitsByDeployment={unitsByDeployment}
                          readOnly={filterMode === 'changeset'}
                          onKeptKeys={(keys) => keptKeysByUnit.current.set(unit.unitId, keys)}
                          onMatchCount={(count) => setMatchCount(unit.unitId, count)}
                          onToggleUpgrade={(key) =>
                            staging.dispatch(unit.unitId, {
                              type: 'stageUpgrade',
                              key,
                              on: !staging.stateOf(unit.unitId).upgrades.has(key),
                            })
                          }
                          staging={staging.stateOf(unit.unitId)}
                          readError={!!upgradeError}
                          dataLoading={unitDataLoading}
                          onOriginError={(failed) => setOriginErrorUnits(unit.unitId, failed)}
                          onStageEdit={
                            filterMode === 'changeset'
                              ? undefined
                              : (key, value, add) => staging.dispatch(unit.unitId, { type: 'stageEdit', key, value, add })
                          }
                          onUnstageEdit={(key) => staging.dispatch(unit.unitId, { type: 'unstageEdit', key })}
                          onToggleRemove={(key) =>
                            staging.dispatch(
                              unit.unitId,
                              isStagedDeleteSentinel(staging.stateOf(unit.unitId).edits.get(key))
                                ? { type: 'unstageEdit', key }
                                : { type: 'stageRemove', key },
                            )
                          }
                          onSetProtection={(key, keep, committed) =>
                            staging.dispatch(unit.unitId, { type: 'setProtection', key, keep, committed })
                          }
                          isProtected={isProtectedByUnit.get(unit.unitId)}
                        />
                      ) : (
                      null
                      )
                    )}
                    {/* Source view: for the whole pane, or for this one
                        oversized unit the user asked to read. The override
                        carries its own "back to tree view" strip so the action
                        is never a one-way door — the pane toggle still says
                        Tree, and without a way back that reads as a bug. */}
                    {/* Overview: the friendly view of each resource.
                        Configuration with no friendly view is shown as
                        written, as the Unit's Resources tab does. */}
                    {!upgradeLoading && viewMode === 'overview' && unitOffersOverview(unit.toolchainType, unit.data) && (
                      <Suspense
                        fallback={
                          <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
                            <CircularProgress size={16} />
                          </Box>
                        }
                      >
                        <ComponentOverviewSection
                          spaceId={unit.spaceId}
                          unitId={unit.unitId}
                          data={unit.data}
                        />
                      </Suspense>
                    )}
                    {!upgradeLoading && (viewMode === 'source' || isSourceOverridden || (viewMode === 'overview' && !unitOffersOverview(unit.toolchainType, unit.data))) && (
                      <>
                        {isSourceOverridden && (
                          <UnitSourceOverrideBar
                            onBackToTree={() => handleBackToTree(unit.unitId)}
                          />
                        )}
                        <Suspense fallback={<CodeEditorFallback />}>
                          <ComponentSourceSection
                            data={unit.data}
                            toolchainType={unit.toolchainType}
                            filterText={filterText}
                            onSaveData={saveDataByUnit?.get(unit.unitId)}
                          />
                        </Suspense>
                      </>
                    )}
                  </>
                )}
              </UnitRow>
            );
          })}
        </PaneContent>
        </>
        )}

        {isSettingsOpen && selectedDeployment && (
          <SpaceSettingsSheet
            ref={settingsSheetRef}
            key={selectedDeployment.deploymentId}
            spaceId={selectedDeployment.deploymentId}
            slug={selectedDeployment.slug}
            unitCount={selectedDeployment.unitCount}
            targets={targets}
            onFooterStateChange={setSheetFooterState}
            onClose={() => setActiveTab('config')}
            // Deleted variant: close the settings sheet AND clear the pane's
            // selection, as nothing is left to show — reuses the same `onClose` the
            // header's own close button uses, since that already empties
            // `selectedDeploymentIds` in AppComponentView (`handleClose`).
            onDeleted={() => {
              setActiveTab('config');
              // Clear dirty state SYNCHRONOUSLY (both locally and in the
              // parent, not via the async onDirtyChange effect below, which
              // wouldn't have fired yet by the time onClose() runs in this
              // same tick) — the Space is already gone, so any staged draft
              // is moot and must not trigger AppComponentView's "discard
              // unsaved changes?" guard on the onClose() call right after.
              setIsSettingsDirty(false);
              onSettingsDirtyChange?.(false);
              onClose?.();
            }}
            onDirtyChange={setIsSettingsDirty}
          />
        )}
        </Box>

        {/* The Gates tab saves from each gate's own footer, so the pane footer would be empty. */}
        {(isSettingsOpen || activeTab !== 'gates') && (!footerIdle || reviewIncoming) && (
        <BottomBar>
          {reviewIncoming ? (
            reviewIncomingButton(true)
          ) : isSettingsOpen ? (
            <>
              {/* ONE footer, contextual contents: while the Space
                  settings sheet is open, this BottomBar shows ITS Save/Discard
                  instead of Upgrade/Release — never both, never stacked. The
                  buttons below call the sheet's own `save`/`discardOrClose`
                  via `settingsSheetRef`; they own no staging logic here. The
                  sheet's OWN drafts (`draftLabels`/`releaseTargetDraft`/etc.)
                  are a completely separate state tree from the staging store's
                  edits below (`totalStaged`) — this branch and the staged
                  edits' Discard button are mutually
                  exclusive in the DOM, so a Discard click can never touch the
                  wrong one. */}
              {sheetFooterState.isDirty && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.875, mr: 'auto' }}>
                  <Box sx={{ width: 6, height: 6, borderRadius: '50%', background: componentTheme.accent }} />
                  <Typography sx={{ fontSize: 12, fontWeight: 600, fontFamily: componentTheme.fontSans, color: componentTheme.accent }}>
                    {sheetFooterState.dirtyCount} unsaved change{sheetFooterState.dirtyCount === 1 ? '' : 's'}
                  </Typography>
                </Box>
              )}
              {sheetFooterState.saveError && (
                <Typography
                  sx={{
                    fontSize: 12,
                    fontWeight: 600,
                    fontFamily: componentTheme.fontSans,
                    color: componentTheme.danger,
                    mr: sheetFooterState.isDirty ? 0 : 'auto',
                  }}
                >
                  {sheetFooterState.saveError}
                </Typography>
              )}
              <Button
                data-testid='space-settings-discard'
                variant='text'
                size='small'
                disabled={sheetFooterState.isSaving}
                onClick={() => settingsSheetRef.current?.discardOrClose()}
                sx={bottomBarTextButtonSx}
              >
                {sheetFooterState.isDirty ? 'Discard' : 'Close'}
              </Button>
              <Button
                data-testid='space-settings-save'
                variant='contained'
                size='small'
                disabled={!sheetFooterState.isDirty || sheetFooterState.isSaving}
                onClick={() => settingsSheetRef.current?.save()}
                sx={bottomBarPrimaryButtonSx}
              >
                {sheetFooterState.isSaving ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : 'Save'}
              </Button>
            </>
          ) : (
            <>
          {commitError && !successMessage && (
            <Box
              role='alert'
              data-testid='component-commit-error'
              sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mr: 'auto', minWidth: 0 }}
            >
              <ErrorOutlineIcon sx={{ fontSize: 17, color: componentTheme.danger, flexShrink: 0 }} />
              <Typography sx={{ fontSize: 12, fontWeight: 600, fontFamily: componentTheme.fontSans, color: componentTheme.danger, overflowWrap: 'anywhere' }}>
                {commitError}
              </Typography>
              <Box component='button' type='button' aria-label='Dismiss' data-testid='component-commit-error-dismiss' onClick={() => setCommitError(null)} sx={quietIconButtonSx}>
                <CloseIcon sx={{ fontSize: 14 }} />
              </Box>
            </Box>
          )}
          {successMessage && (
            <Box
              data-testid="component-action-success"
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                mr: 'auto',
                animation: 'fadeIn 0.2s ease-out',
                '@keyframes fadeIn': {
                  from: { opacity: 0, transform: 'translateX(-4px)' },
                  to: { opacity: 1, transform: 'translateX(0)' },
                },
              }}
            >
              <CheckCircleOutlineIcon sx={{ fontSize: 17, color: componentTheme.success }} />
              <Typography
                sx={{
                  fontSize: 14,
                  fontWeight: 600,
                  fontFamily: componentTheme.fontSans,
                  color: componentTheme.success,
                }}
              >
                {successMessage}
              </Typography>
            </Box>
          )}
          {/* The "Kept on merge" scope's OWN
              dedicated bar — "N kept in this component" / "Stop keeping N
              keys" — REPLACES the normal staged-commit controls while nothing
              is staged yet (the moment something IS staged, e.g. by clicking
              this very button, totalStagedProtection > 0 and the normal bar's
              "scope changes" state takes back over, which is where
              the actual commit happens — this button only stages). */}
          {scopeFilter === 'kept-on-merge' && totalStagedProtection === 0 && totalKeptOnMergeN > 0 && activeTab === 'config' && (
            <>
              <Typography
                data-testid='component-kept-on-merge-bar-lead'
                sx={{ fontSize: 12, fontWeight: 600, fontFamily: componentTheme.fontSans, color: componentTheme.fgMuted, mr: 'auto' }}
              >
                {totalKeptOnMergeN} kept in this component
              </Typography>
              <Button
                data-testid='component-stop-keeping-button'
                variant='text'
                size='small'
                disabled={isUpgrading}
                onClick={() => {
                  for (const [unitId, keys] of keptKeysByUnit.current) stagingDispatch(unitId, { type: 'stopKeepingAll', keys });
                }}
                sx={bottomBarTextButtonSx}
              >
                {`Stop keeping ${totalKeptOnMergeN} ${totalKeptOnMergeN === 1 ? 'key' : 'keys'}`}
              </Button>
            </>
          )}
          {/* The staged-commit controls show when the deployment can upgrade OR
              whenever ANY change is staged (sticky manual edits can exist even on
              a root deployment with no upstream) — AND only on the Configuration
              tab: these are config-scoped actions, as Release is scoped to the
              Releases tab. A Space with no tab bar at all is always 'config'. */}
          {!(scopeFilter === 'kept-on-merge' && totalStagedProtection === 0 && totalKeptOnMergeN > 0)
            && (canUpgrade || totalStaged > 0 || totalStagedProtection > 0) && activeTab === 'config'
            // The comparison is a read-only surface. Nothing on it stages
            // anything, so an Upgrade bar under it would be offering to commit
            // changes the user cannot see and did not make here.
            && !isComparing && (
            <>
              {/* The lead line, one derived label and no new control: states
                  which staged edits will be overwritten vs kept
                  on the next merge, or names a pure scope batch. Warn colour
                  (accent) for "may be overwritten"/mixed-scope; muted for the
                  reassuring "kept on merge" state. */}
              {!successMessage && !commitError && barKeepState.lead && (
                <Typography
                  data-testid='component-bar-keep-lead'
                  sx={{
                    fontSize: 12,
                    fontWeight: 600,
                    fontFamily: componentTheme.fontSans,
                    color: barKeepState.kind === 'editsUnkept' ? componentTheme.accent : componentTheme.fgMuted,
                    mr: 'auto',
                  }}
                >
                  {barKeepState.lead}
                </Typography>
              )}
              {incomingEntry && !successMessage && reviewIncomingButton(!barKeepState.lead)}
              {/* Select all — STAGES every available upgrade (does not commit).
                  Only meaningful on the Incoming tab: staging is auto-cleared
                  when leaving 'incoming' (setFilterModeWithStaging), so the
                  button is inert on 'all' — gate it to that tab. */}
              {filterMode === 'incoming' && totalSelectableFields > 0 && !allSelectableStaged && (
                <Button
                  data-testid='component-select-all-button'
                  variant='text'
                  size='small'
                  disabled={isUpgrading}
                  onClick={() => {
                    for (const u of mergedUnits) stagingDispatch(u.unitId, { type: 'stageAll', keys: selectAllUpgradeKeys(u) });
                  }}
                  sx={{
                    textTransform: 'none',
                    fontWeight: 600,
                    fontSize: 13,
                    borderRadius: `${componentTheme.radiusMd}px`,
                    color: componentTheme.done,
                    px: 1,
                    '&:hover': { backgroundColor: componentTheme.doneMuted },
                  }}
                >
                  {`Select all (${totalSelectableFields})`}
                </Button>
              )}
              {/* Keep both on merge — STAGES a protect for every currently
                  staged-edited-but-not-yet-kept path. Does not
                  write; the same commit button/two-call ordering handles it. */}
              {barKeepState.showKeepButton && (
                <Button
                  data-testid='component-keep-staged-edits-button'
                  variant='text'
                  size='small'
                  disabled={isUpgrading}
                  onClick={keepStagedEdits}
                  sx={{
                    textTransform: 'none',
                    fontWeight: 600,
                    fontSize: 13,
                    borderRadius: `${componentTheme.radiusMd}px`,
                    color: componentTheme.accent,
                    px: 1,
                    '&:hover': { backgroundColor: '#fdf2ec' },
                  }}
                >
                  {barKeepState.keepButtonLabel}
                </Button>
              )}
              {/* Undo keep — a STAGING-level undo of the click above (or an
                  individual kebab protect on an edited row), not a second
                  full-width verb. Dies when the set commits or is discarded;
                  the durable reverse ("Let merges update this") lives on the
                  row's own kebab. */}
              {barKeepState.showUndoKeep && (
                <Button
                  data-testid='component-undo-keep-button'
                  variant='text'
                  size='small'
                  disabled={isUpgrading}
                  onClick={undoKeepStagedEdits}
                  sx={bottomBarTextButtonSx}
                >
                  Undo keep
                </Button>
              )}
              {/* Discard — clears the staged set without committing. On entering Incoming the
                  ticks are set for the person, so Discard waits until they change something:
                  before that it would read as "reject upstream". */}
              {(totalStaged > 0 || totalStagedProtection > 0) && !incomingPristine && (
                <Button
                  data-testid='component-discard-staged-button'
                  variant='text'
                  size='small'
                  disabled={isUpgrading}
                  onClick={() => {
                    for (const u of mergedUnits) stagingDispatch(u.unitId, { type: 'discardAll' });
                  }}
                  sx={bottomBarTextButtonSx}
                >
                  Discard
                </Button>
              )}
              {/* A unit can have a REAL revision gap (hasUpgradableUnits)
                  with literally nothing stageable (totalUpgradableFields === 0 —
                  the upstream's new revision is either byte-identical in content
                  or every diffed path is blocked by a local override). Staging
                  can never produce totalStaged > 0 in that state, so the button
                  must ALSO enable there — otherwise a genuine revision gap could
                  never be resolved. This does NOT loosen the normal case: when
                  there ARE upgradable fields simply not yet staged
                  (totalUpgradableFields > 0 && totalStaged === 0), the button
                  stays disabled exactly as before. Nor does it enable while a
                  preview is still loading: nothing is stageable then only because
                  nothing is known yet (upgradeButtonState). */}
              {(() => {
                const upgradeButton = upgradeButtonState({
                  totalStaged,
                  totalStagedProtection,
                  totalUpgradableFields,
                  hasUpgradableUnits: !!hasUpgradableUnits,
                  isPreviewPending: !!isDryRunLoading,
                  isUpgrading: !!isUpgrading,
                  isChangeSetView: filterMode === 'changeset',
                });
                // The button's hover says what it writes, on the light info-peek card.
                const reasonLine =
                  upgradeButton.reason === 'revision-gap'
                    ? 'No fields to stage, but the revision is behind: this brings the revisions in line.'
                    : upgradeButton.reason === 'preview-pending'
                      ? 'Reading what the upgrade would change…'
                      : undefined;
                const peekLine =
                  footer.verb === 'Upgrade'
                    ? `Merges ${footer.count} change${footer.count === 1 ? '' : 's'} from upstream into this Unit. Fields you kept on merge stay.`
                    : footerCounts.edits > 0 && footerCounts.upgrades > 0
                      ? `Writes your ${footerCounts.edits} staged edit${footerCounts.edits === 1 ? '' : 's'} and merges ${footerCounts.upgrades} change${footerCounts.upgrades === 1 ? '' : 's'} from upstream into this Unit. Fields you kept on merge stay.`
                      : footerCounts.edits > 0
                        ? `Writes your ${footerCounts.edits} staged edit${footerCounts.edits === 1 ? '' : 's'} to this Unit.`
                        : `Writes ${footer.count} Keep on merge change${footer.count === 1 ? '' : 's'} to this Unit.`;
                return (
                  <InfoPeekTooltip
                    color={componentTheme.fgDefault}
                    sans
                    spec={{ eyebrow: footer.verb, lines: reasonLine ? [peekLine, reasonLine] : [peekLine] }}
                    placement='top'
                    maxWidth={320}
                    describeChild
                    testId='footer-peek'
                  >
                    <span>
                      <Button
                        data-testid='component-upgrade-button'
                        variant='contained'
                        size='small'
                        disabled={upgradeButton.disabled}
                        onClick={() => {
                          // Commit all staged changes immediately — no review step.
                          handleConfirmCommit();
                        }}
                        onMouseEnter={() => setUpgradeHovered(true)}
                        onMouseLeave={() => setUpgradeHovered(false)}
                        // Update writes your edits: the house primary. Violet is the upstream's hue
                        // (Stale, Incoming), so it is kept for Upgrade alone.
                        sx={footer.verb === 'Update' ? updateButtonSx : bottomBarPrimaryButtonSx}
                      >
                        {isUpgrading ? (
                          <CircularProgress size={14} sx={{ color: 'inherit' }} />
                        ) : barKeepState.kind === 'scopeUniform' || barKeepState.kind === 'scopeMixed' ? (
                          // Pure scope batch: the button's own
                          // label already carries the count — one endpoint call,
                          // one revision, no separate "Upgrade" verb and no badge.
                          barKeepState.keepButtonLabel
                        ) : (
                          // The verb and the count in one label.
                          `${footer.verb} ${footer.count}`
                        )}
                      </Button>
                    </span>
                  </InfoPeekTooltip>
                );
              })()}
            </>
          )}
          {/* Release only occupies the deploy-verb slot while the Releases
              tab is active — on the Configuration tab the slot is
              intentionally empty. */}
          {/* The action row appears only while UNRELEASED WORK IS ON SCREEN.
              With none there is nothing to release and no way back to offer, so
              the row is absent rather than empty — an empty action bar
              advertises a capability that does not exist in that state. */}
          {canRelease && release && activeTab === 'releases' && showsUnreleased && (
              // The mockup's `.act` row, rendered in the footer that already
              // exists rather than as a second sticky bar: [name][⌄][Release].
              <Box sx={{ display: 'flex', alignItems: 'center', gap: '7px', flex: '1 1 auto', minWidth: 0, position: 'relative' }}>
                {/* PLACEHOLDER, not a pre-filled value — a deliberate
                    one-attribute deviation from the mockup. Pre-filling
                    `rel-N+1` would send a name on EVERY publish, which
                    creates a Tag every time and turns every release into a
                    "named" one. An empty field still publishes unnamed,
                    exactly as before. */}
                <NameInput
                  size='small'
                  placeholder={`rel-${(release.latestRelease?.Release?.ReleaseNum ?? 0) + 1}`}
                  value={releaseName}
                  onChange={(e) => setReleaseName(e.target.value)}
                  disabled={release.isReleasing}
                  slotProps={{ htmlInput: { 'aria-label': 'New release name' } }}
                  data-testid='component-release-name-input'
                />
                <ReleaseNameToggle
                  type='button'
                  $expanded={isNamingExpanded}
                  aria-expanded={isNamingExpanded}
                  aria-label='Release notes'
                  disabled={release.isReleasing}
                  onClick={() => setIsNamingExpanded((v) => !v)}
                  data-testid='component-release-name-toggle'
                >
                  <ChevronIcon $expanded={isNamingExpanded}>
                    <ChevronRightIcon />
                  </ChevronIcon>
                  Notes
                </ReleaseNameToggle>
                {/* Opens ABOVE the footer rather than growing it — BottomBar
                    is a fixed-height row shared with the Configuration tab. */}
                {isNamingExpanded && (
                  <ReleaseNameFields>
                    <TextField
                      size='small'
                      placeholder='Notes (optional)'
                      value={releaseNotes}
                      onChange={(e) => setReleaseNotes(e.target.value)}
                      disabled={release.isReleasing}
                      multiline
                      minRows={2}
                      maxRows={6}
                      data-testid='component-release-notes-input'
                    />
                  </ReleaseNameFields>
                )}
                <PaneButton
                  data-testid='component-release-button'
                  $tone='go'
                  disabled={release.isReleasing}
                  onClick={() => {
                    // Optimistic reset (plan 002): the name/notes are "consumed"
                    // into the Tag being created the instant this fires — collapse
                    // and clear immediately rather than waiting to learn whether
                    // the publish succeeds, so a later unnamed publish never
                    // silently reuses a stale name.
                    const name = releaseName;
                    const notes = releaseNotes;
                    setIsNamingExpanded(false);
                    setReleaseName('');
                    setReleaseNotes('');
                    release.onRelease({ name, notes });
                  }}
                >
                  {release.isReleasing ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : 'Release'}
                  {/* Unlike Apply/Upgrade's chips (which always show,
                      even "0", since those actions are inherently partial/
                      selectable), Release stays chip-less until we have a real,
                      fully-resolved, non-zero count — publish is atomic, so a
                      "0" chip here would misleadingly suggest a partial
                      action, and a chip that pops in in the middle of loading
                      would flicker. */}
                  {unreleasedSettled && totalUnreleasedFields > 0 && (
                    <Chip
                      label={totalUnreleasedFields}
                      size='small'
                      data-testid='component-release-changes-chip'
                      sx={{
                        height: 16,
                        minWidth: 16,
                        fontSize: 11,
                        fontWeight: 700,
                        backgroundColor: 'rgba(255,255,255,0.25)',
                        color: 'inherit',
                        '.MuiChip-label': { px: 0.5 },
                      }}
                    />
                  )}
                </PaneButton>
              </Box>
          )}
            </>
          )}
        </BottomBar>
        )}
      </PaneContainer>
    );
  },
);

ComponentSidePane.displayName = 'ComponentSidePane';
