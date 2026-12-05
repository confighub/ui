// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import { type KeyboardEvent, type MutableRefObject, type PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import KeyboardDoubleArrowLeftIcon from '@mui/icons-material/KeyboardDoubleArrowLeft';
import TableRowsOutlinedIcon from '@mui/icons-material/TableRowsOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import { visuallyHidden } from '@mui/utils';

import type { ExtendedSpaceRead, ExtendedUnitRead } from '@confighub/rtk-query';

import { type EntityAdapter, getAdapter } from '../adapters';
import { useCompare } from '../compare/compare-context';
import { CompareController } from '../compare/CompareController';
import { CompareView } from '../compare/CompareView';
import { getCellValue, type GroupNavRow } from '../cell-value';
import type { DetailLine } from '../components/DetailsList';
import { EntityDetailPanel } from '../components/EntityDetailDrawer/EntityDetailDrawer';
import { BoardLayout } from '../layouts/BoardLayout';
import { MatrixLayout } from '../layouts/MatrixLayout';
import { isModalOpen } from '../keys/usePageShortcuts';
import { Kbd } from '../lenses/parts';
import { compareIdsFor, comparesRows } from '../model/compare';
import { fieldById, labelFieldId, type EntityRow } from '../model/fields';
import { tableOrder, type TableOrder } from '../model/table-order';
import type { EntityKind, Layout } from '../model/types';
import type { SavedView } from '../queries/useViews';
import { useExplorerContext, useRegisterSlot } from '../state/context';
import { RowSelectionProvider } from '../state/RowSelectionProvider';
import { useRowSelection } from '../state/selection-context';
import { useActiveTab } from '../state/useExplorer';
import { useResults } from '../state/results-context';
import { absoluteTime } from '../table/format';
import { ExplorerTable, type RevealRequest } from '../table/ExplorerTable';
import { rowNeedsAttention } from '../unit-panel/attention';
import { nextProblemIndex } from '../unit-panel/group-context';
import { panelKeyAction } from '../unit-panel/keys';
import { useSettledId } from '../unit-panel/useSettledId';
import { type PanelSelection, useUnitPanel } from '../unit-panel/useUnitPanel';
import type { ActionId } from '../unit-panel/verdict';
import type { UnitPanelModel, UnitPanelTab } from '../unit-panel/view/types';
import { readLineageOpen, writeLineageOpen } from '../variant-panel/place';
import { type Pin, pinsThatFit, railPinWidth } from '../model/pins';
import { type PinReveal, VariantPanel } from '../variant-panel/VariantPanel';
import { HoldWhileHidden } from './HoldWhileHidden';
import { Toolbar } from './Toolbar';

/**
 * The right side of the view: the toolbar, then the rows in the chosen
 * layout. A row opens in the drawer, which starts below the toolbar so Save
 * stays in reach; ⌘-click opens the row's own page instead, except in a Table of
 * Units or Spaces, where ⌘-click outside the name link picks the row and ⌘↵ opens its page.
 *
 * In compare mode the comparison takes the whole area. The toolbar, the rows
 * and the drawer stay mounted under it, hidden (not `display: none`, which
 * would drop the scroll position and measure every column as 0 wide), in the
 * same box, so "Back to table" finds the scroll, the folded groups, the
 * picked rows and the open row as they were.
 */

/** Out of sight, out of the accessibility tree and out of reach of the pointer, at the size it had. */
const HIDDEN_STYLE = { position: 'absolute', inset: 0, visibility: 'hidden', pointerEvents: 'none' } as const;

const NO_ORDER: TableOrder = { tree: [], ordered: [], index: new Map() };
const NO_PINS: readonly Pin[] = [];

const OTHER_LAYOUTS: Record<Exclude<Layout, 'table'>, () => JSX.Element | null> = {
  board: BoardLayout,
  matrix: MatrixLayout,
};

function detailText(entity: EntityKind, name: string, row: EntityRow, missing: boolean): string {
  if (missing) return 'Save the view to compute this column';
  const field = fieldById(entity, name);
  if (!field) return getCellValue(row as GroupNavRow, name);
  const v = field.value(row);
  if (v === null) return '';
  return field.type === 'time' ? absoluteTime(String(v)) : String(v);
}

/** Facts about a Space or Unit row that the view has no column for: its name, its labels, when it was made and changed. */
function otherFacts(entity: EntityKind, row: EntityRow, shown: ReadonlySet<string>): DetailLine[] {
  if (entity === 'Resource') return [];
  const labels = (entity === 'Space' ? (row as ExtendedSpaceRead).Space?.Labels : (row as ExtendedUnitRead).Unit?.Labels) ?? {};
  const fact = (id: string, label: string): DetailLine[] => {
    if (shown.has(id)) return [];
    const value = detailText(entity, id, row, false);
    return value ? [{ label, value }] : [];
  };
  return [
    ...fact('DisplayName', 'Display name'),
    ...Object.keys(labels)
      .sort((a, b) => a.localeCompare(b))
      .flatMap((key) => fact(labelFieldId(entity, key), key)),
    ...fact('CreatedAt', 'Created'),
    ...fact('UpdatedAt', 'Updated'),
  ];
}

/** Keys typed into these belong to them, not to the panel's ↑/↓. */
function isTextEntry(el: EventTarget | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !!el.closest('.monaco-editor'));
}

export const ROW_PANEL_WIDTH = 480;

/**
 * The rail: the table beside an open row in the Table layout. It starts this wide; its edge drags
 * between the two limits, and past the snap point it lets go into the whole table.
 */
export const RAIL_WIDTH = 300;
const RAIL_MIN = 240;
const RAIL_MAX = 640;
const RAIL_SNAP = 560;
/** The panel folded beside the whole table: its name and the way back. */
const STRIP_WIDTH = 44;

interface RowPanelProps {
  row: GroupNavRow;
  rowId: string;
  saved: SavedView | undefined;
  adapter: EntityAdapter;
  details: DetailLine[] | undefined;
  rowHref: string | undefined;
  /** The row is a Unit, which the panel's "Compare with…" can compare. */
  isUnit: boolean;
  /** A Unit's Summary: its verdict, its place in the view and what to do next. */
  unit: UnitPanelModel | null;
  /** The panel is moving from row to row: the row's own reads wait. */
  holdReads: boolean;
  onClose: () => void;
  /** Open another Space in the panel (a Variant's pane links to the other Variants of its Component). */
  onOpenSpace: (spaceId: string) => void;
  /** A Variant's lineage map is shown whole, or folded to one line. */
  lineageOpen: boolean;
  onToggleLineage: () => void;
  lineageStep: MutableRefObject<((delta: 1 | -1) => boolean) | null>;
  fieldPins: readonly Pin[];
  onPin: (pin: Omit<Pin, 'id'>) => void;
  onUnpin: (pinId: string) => void;
  /** Open the row above or below, in table order. */
  onStep: (delta: 1 | -1) => boolean;
  /** A pinned field to show in Configuration, once per request. */
  pinReveal: PinReveal | null;
  onPinRevealDone: (seq: number) => void;
}

/**
 * The open row's panel. A Space that is a Variant of a Component shows the Components view's pane
 * for it; a Unit's offers "Compare with…", which opens the picker with it in slot A.
 */
function RowPanel({ row, rowId, saved, adapter, details, rowHref, isUnit, unit, holdReads, onClose, onOpenSpace, lineageOpen, onToggleLineage, lineageStep, fieldPins, onPin, onUnpin, onStep, pinReveal, onPinRevealDone }: RowPanelProps) {
  const { openPicker, pickerSource } = useCompare();
  const { pinValues } = useResults();
  const onCompare = useCallback(
    (anchor: HTMLElement) => openPicker({ kind: 'start', base: rowId, source: 'drawer', anchor }),
    [openPicker, rowId],
  );
  const space = adapter.entityType === 'Space' ? (row as ExtendedSpaceRead) : null;
  // Mounted for every Variant, settled or not: the pane stays one instance while the panel moves
  // between Variants of a Component, which share its reads.
  if (space?.Space?.ComponentID)
    return (
      <VariantPanel
        row={space}
        onOpenSpace={onOpenSpace}
        onClose={onClose}
        lineageOpen={lineageOpen}
        onToggleLineage={onToggleLineage}
        stepRef={lineageStep}
        fieldPins={fieldPins}
        onPin={onPin}
        onUnpin={onUnpin}
        pinValues={pinValues}
        details={details}
        onStep={onStep}
        pinReveal={pinReveal}
        onPinRevealDone={onPinRevealDone}
      />
    );
  return (
    <EntityDetailPanel
      row={row}
      view={saved?.extended ?? null}
      adapter={adapter}
      details={details}
      rowHref={rowHref}
      onClose={onClose}
      onCompare={isUnit ? onCompare : undefined}
      compareExpanded={pickerSource === 'drawer'}
      unit={unit ?? undefined}
      holdReads={holdReads}
    />
  );
}

/** The row open in the panel, by id, with the tab and entity it was opened in, and the row as it was then. */
interface OpenedRow {
  id: string;
  row: EntityRow;
  tabId: string;
  entity: EntityKind;
}

/** A Unit's panel acts on the open Unit only: these keys run the first of its actions that the verdict lists and that can run. */
const KEYED: Partial<Record<string, readonly ActionId[]>> = {
  // u previews first; the preview's "Upgrade…" goes on to the confirm.
  upgrade: ['upgrade', 'preview-upgrade'],
  'edit-config': ['edit-config'],
  restore: ['restore', 'restore-history'],
};

function listedAndRunnable(model: UnitPanelModel, id: ActionId): boolean {
  const { primary, secondary } = model.verdict;
  const listed = (primary?.id === id && primary.enabled) || secondary.some((a) => a.id === id && a.enabled);
  return listed && !!model.actions[id];
}

/**
 * The open row is owned here, above the row selection and compare mode, which
 * both need it (`x` picks the open row, "Compare with…" starts from it);
 * everything else, the panel included, is drawn below them, so the panel can
 * read the selection (Run a Function adds the open Unit to it).
 */
export function ResultsPane() {
  const { def } = useResults();
  const { state } = useExplorerContext();
  const tab = useActiveTab();
  const comparing = comparesRows(def.entity) && compareIdsFor(state, tab.id).length > 0;
  // The open row belongs to the tab and entity it was opened in; on another
  // tab or entity the panel is closed, without an effect to close it.
  const [opened, setOpened] = useState<OpenedRow | null>(null);
  const current = opened && opened.tabId === tab.id && opened.entity === def.entity ? opened : null;
  const selectedId = current?.id ?? null;
  return (
    <RowSelectionProvider panelRowId={comparing ? null : selectedId}>
      <CompareController panelUnitId={def.entity === 'Unit' && !comparing ? selectedId : null}>
        <ResultsBody current={current} setOpened={setOpened} comparing={comparing} />
      </CompareController>
    </RowSelectionProvider>
  );
}

interface ResultsBodyProps {
  current: OpenedRow | null;
  setOpened: (opened: OpenedRow | null) => void;
  comparing: boolean;
}

function ResultsBody({ current, setOpened, comparing }: ResultsBodyProps) {
  const { def, saved, universe, derived, setRailOpen, pinLevels } = useResults();
  const tab = useActiveTab();
  const selection = useRowSelection();
  // The panel's page links carry the URL of this tab; reading it here re-renders them when it changes.
  // The row is kept by id and read from the universe on each render, so the panel follows a refetch
  // (an upgrade, a release); the row as opened stands in only once it has left the universe.
  const panelOpen = !!current;
  const rowById = useMemo(
    () => (panelOpen ? new Map(universe.rows.map((r) => [derived.rowId(r), r])) : null),
    [panelOpen, universe.rows, derived],
  );
  const panelRow = current ? (rowById?.get(current.id) ?? current.row) : null;
  // Deleted, or no longer visible to the viewer: the panel says so rather than show the row as it was.
  const rowGone = !!current && !!rowById && !universe.isLoading && !universe.isError && !rowById.has(current.id);
  const selectedId = current?.id ?? null;
  // The row the panel has stayed on: its reads wait for it, so a fast j/k reads nothing for the rows passed over.
  const settledId = useSettledId(comparing ? null : selectedId);
  const settled = settledId !== null && settledId === selectedId;
  const openId = useRef<string | null>(null);
  openId.current = selectedId;
  const comparingNow = useRef(comparing);
  comparingNow.current = comparing;
  const returnFocus = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const adapter = getAdapter(def.entity);
  // The tab of a Unit's panel is kept while the panel moves from row to row, and starts on Summary again once it closes.
  const [unitTab, setUnitTab] = useState<UnitPanelTab>('summary');
  // A panel hidden by a switch of tab or entity is closed, so it opens on Summary again, as after Esc.
  if (!current && unitTab !== 'summary') setUnitTab('summary');
  // Moves from the keyboard and the panel's own buttons show the row in the table; a click on a row does not need to,
  // and clears the last request, so a table drawn later (from the Board) does not scroll to an old row.
  const [reveal, setReveal] = useState<RevealRequest | null>(null);
  const revealSeq = useRef(0);

  // With a row open in the Table layout the table is a rail beside the panel, so the panel has the
  // width. `t` (or Table) shows the whole table, the panel folded to a strip; `t` again, the strip,
  // or opening a row brings the rail back.
  const [wholeTable, setWholeTable] = useState(false);
  if (!current && wholeTable) setWholeTable(false);
  const [railWidth, setRailWidth] = useState(RAIL_WIDTH);
  const tableLayout = def.layout === 'table';
  const railMode = !!current && tableLayout && !wholeTable;
  const stripMode = !!current && tableLayout && wholeTable;
  const railNow = useRef(railMode);
  railNow.current = railMode;
  // The lens column folds while the rail is shown (it is the page's, beside this pane).
  // It stays as it was through compare mode: folded when compare began beside the rail (the open row
  // stays open behind it), open when it began from the whole table, where filters can still be added.
  useEffect(() => setRailOpen(railMode), [railMode, setRailOpen]);
  useEffect(() => () => setRailOpen(false), [setRailOpen]);

  const openRow = useCallback(
    (row: EntityRow) => {
      const active = document.activeElement;
      const inPanel = active instanceof HTMLElement && !!panelRef.current?.contains(active);
      // Opened from the page (not by moving inside the panel): remember where to go back to.
      if (!inPanel) returnFocus.current = active instanceof HTMLElement && active !== document.body ? active : null;
      const id = derived.rowId(row);
      setOpened({ id, row, tabId: tab.id, entity: def.entity });
      setWholeTable(false);
      // From the whole table the rows become the rail's, shorter and narrower: show the row again there.
      setReveal(railNow.current ? null : { id, seq: ++revealSeq.current });
      // The panel's content is replaced for the new row; keep focus in the panel so its keys and Esc keep working.
      if (inPanel) requestAnimationFrame(() => panelRef.current?.focus());
    },
    [tab.id, def.entity, derived, setOpened],
  );
  useRegisterSlot('openRow', openRow);
  const goTo = useCallback(
    (row: EntityRow) => {
      openRow(row);
      const id = derived.rowId(row);
      setReveal({ id, seq: ++revealSeq.current });
    },
    [openRow, derived],
  );
  const closeRow = useCallback(() => {
    // Behind compare mode the row stays open, for Back to find. A Variant's pane, held there, still
    // hears Esc on the document (before the page's Esc ends compare mode) and asks to close.
    if (comparingNow.current) return;
    const id = openId.current;
    setOpened(null);
    setUnitTab('summary');
    setReveal(null);
    setWholeTable(false);
    // Back to the row the panel shows now, which ↑/↓ may have moved away from the one it opened on.
    const rowEl = id ? document.querySelector<HTMLElement>(`[data-testid="vx-row"][data-row-id="${CSS.escape(id)}"]`) : null;
    const fallback = returnFocus.current?.isConnected ? returnFocus.current : null;
    (rowEl ?? fallback)?.focus();
    returnFocus.current = null;
  }, [setOpened]);
  // A Variant's lineage map: whole or folded to one line, as the viewer last left it, across Variants
  // and visits. `m` folds it while a Variant is open in the panel (and is the Matrix key otherwise).
  const [lineageOpen, setLineageOpen] = useState(readLineageOpen);
  const toggleLineage = useCallback(() => {
    setLineageOpen((open) => {
      writeLineageOpen(!open);
      return !open;
    });
  }, []);
  // A Variant's map steps with ← and → from the panel and the rail; the Variant panel sets this.
  const lineageStep = useRef<((delta: 1 | -1) => boolean) | null>(null);
  const variantOpenNow = useRef(false);
  variantOpenNow.current = !!panelRow && !stripMode && !comparing && def.entity === 'Space' && !!(panelRow as ExtendedSpaceRead).Space?.ComponentID;
  const toggleLineageMap = useCallback(() => {
    if (!variantOpenNow.current) return false;
    toggleLineage();
    return true;
  }, [toggleLineage]);
  useRegisterSlot('toggleLineageMap', toggleLineageMap);

  // A field pinned from a Variant's pane is a column of the view: an edit, one undo step.
  const { dispatch } = useExplorerContext();
  const pinSeq = useRef(0);
  const addPin = useCallback(
    (pin: Omit<Pin, 'id'>) => dispatch({ type: 'addFieldPin', pin: { ...pin, id: `field-pin-new-${Date.now().toString(36)}-${++pinSeq.current}` } }),
    [dispatch],
  );
  const removePin = useCallback((pinId: string) => dispatch({ type: 'removeFieldPin', pinId }), [dispatch]);
  // A pinned field shown in a Variant: the row given (a click on its value), else the open row when it is of the pin's
  // Component, else the first such row. The row opens beside the rail, on Configuration, at that field.
  const [pinReveal, setPinReveal] = useState<PinReveal | null>(null);
  const pinRevealSeq = useRef(0);
  const showPin = useCallback(
    (pin: Pin, row?: EntityRow) => {
      const isOf = (r: EntityRow | null | undefined) => (r as ExtendedSpaceRead | null | undefined)?.Space?.ComponentID === pin.componentId;
      const open = openId.current ? derived.rows.find((r) => derived.rowId(r) === openId.current) : undefined;
      const target = row ?? (isOf(open) ? open : derived.rows.find(isOf));
      if (!target) return;
      if (derived.rowId(target) !== openId.current || wholeNow.current) goTo(target);
      setPinReveal({ pin, seq: ++pinRevealSeq.current });
    },
    [derived, goTo],
  );
  const pinRevealDone = useCallback((seq: number) => setPinReveal((r) => (r && r.seq === seq ? null : r)), []);

  /** A Variant's pane opened another Variant: open that Space's row, shown in the rail. */
  const openSpace = useCallback(
    (spaceId: string) => {
      const row = universe.rows.find((r) => derived.rowId(r) === spaceId);
      if (row) goTo(row);
    },
    [universe.rows, derived, goTo],
  );
  const openHref = useCallback(
    (row: EntityRow) => {
      const href = adapter.getRowHref(row as GroupNavRow);
      if (href) window.open(href, '_blank', 'noopener');
    },
    [adapter],
  );

  // The table's order, built once per change of the rows rather than on each key, and only while a panel is open.
  const order = useMemo(
    () => (panelOpen ? tableOrder(derived.rows, def.groupBy, def.entity, derived.rowId, pinLevels) : NO_ORDER),
    [panelOpen, derived, def.groupBy, def.entity, pinLevels],
  );

  /** Open the row above or below the open one, in the order the table shows them; false when there is none. */
  const move = useCallback(
    (delta: 1 | -1): boolean => {
      const at = selectedId === null ? undefined : order.index.get(selectedId);
      const next = at === undefined ? undefined : order.ordered[at + delta];
      if (!next) return false;
      goTo(next);
      return true;
    },
    [selectedId, order, goTo],
  );
  const moveRow = useCallback((delta: 1 | -1) => void move(delta), [move]);
  /** Open the next (or previous) Unit that needs attention, across groups, wrapping. */
  const moveToProblem = useCallback(
    (dir: 1 | -1): boolean => {
      const at = selectedId === null ? -1 : (order.index.get(selectedId) ?? -1);
      const i = nextProblemIndex(order.ordered, at, dir, rowNeedsAttention);
      if (i === null) return false;
      goTo(order.ordered[i]);
      return true;
    },
    [selectedId, order, goTo],
  );

  const isUnit = def.entity === 'Unit';
  const focusPanel = useCallback(() => panelRef.current?.focus(), []);
  const { enabled: selectionEnabled, count: pickedCount, picked, pick } = selection;
  const panelSelection = useMemo<PanelSelection>(
    () => ({ enabled: selectionEnabled, count: pickedCount, picked, pick }),
    [selectionEnabled, pickedCount, picked, pick],
  );
  const { model: unitModel, announcement } = useUnitPanel({
    row: isUnit && panelRow && !comparing ? (panelRow as ExtendedUnitRead) : null,
    rowId: selectedId,
    order,
    allRows: universe.rows,
    rowIdOf: derived.rowId,
    selection: panelSelection,
    gone: rowGone,
    settled,
    goTo,
    move: moveRow,
    tab: unitTab,
    onTabChange: setUnitTab,
    focusPanel,
  });

  const stripRef = useRef<HTMLButtonElement | null>(null);
  const wholeNow = useRef(wholeTable);
  wholeNow.current = wholeTable;
  const tableLayoutNow = useRef(tableLayout);
  tableLayoutNow.current = tableLayout;
  /** `t` with a row open in the Table layout: the whole table, or the rail and the panel again. */
  const toggleRailTable = useCallback(() => {
    if (!openId.current || !tableLayoutNow.current || comparingNow.current) return false;
    const next = !wholeNow.current;
    setWholeTable(next);
    if (!next && openId.current) setReveal({ id: openId.current, seq: ++revealSeq.current });
    requestAnimationFrame(() => (next ? stripRef.current : panelRef.current)?.focus());
    return true;
  }, []);
  useRegisterSlot('toggleRailTable', toggleRailTable);

  /** ↑/↓ (and j/k) on a row of the rail open the row above or below, and keep the focus in the rail. */
  const onRailKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (comparingNow.current || e.metaKey || e.ctrlKey || e.altKey || isTextEntry(e.target)) return;
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target instanceof HTMLElement && e.target.closest('[data-testid="vx-row"]')) {
      // A Variant's map: ← and → step along it from the rail too.
      if (lineageStep.current?.(e.key === 'ArrowRight' ? 1 : -1)) e.preventDefault();
      return;
    }
    const delta = e.key === 'ArrowDown' || e.key === 'j' ? 1 : e.key === 'ArrowUp' || e.key === 'k' ? -1 : 0;
    if (!delta || !(e.target instanceof HTMLElement) || !e.target.closest('[data-testid="vx-row"]')) return;
    const at = selectedId === null ? undefined : order.index.get(selectedId);
    const next = at === undefined ? undefined : order.ordered[at + delta];
    if (!next) return;
    e.preventDefault();
    goTo(next);
    const id = derived.rowId(next);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="vx-row"][data-row-id="${CSS.escape(id)}"]`)?.focus()),
    );
  };

  // The rail's edge: drag it wider or narrower; past the snap point the whole table shows.
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [railDrag, setRailDrag] = useState<number | null>(null);
  const onGripDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, width: railWidth };
    setRailDrag(railWidth);
  };
  const onGripMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setRailDrag(Math.min(RAIL_MAX, Math.max(RAIL_MIN, drag.current.width + e.clientX - drag.current.x)));
  };
  const onGripUp = () => {
    if (!drag.current) return;
    drag.current = null;
    const width = railDrag ?? railWidth;
    setRailDrag(null);
    if (width > RAIL_SNAP) {
      setRailWidth(RAIL_WIDTH);
      void toggleRailTable();
    } else setRailWidth(Math.round(width));
  };
  const shownRailWidth = railDrag ?? railWidth;
  // Pinned fields (a Spaces view) widen the rail by their columns, while the rail with them takes at
  // most half of the results; the others are in the whole table.
  const [resultsWidth, setResultsWidth] = useState(0);
  const resultsObserver = useRef<ResizeObserver | null>(null);
  const resultsRef = useCallback((el: HTMLDivElement | null) => {
    resultsObserver.current?.disconnect();
    resultsObserver.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setResultsWidth(Math.round(el.getBoundingClientRect().width)));
    observer.observe(el);
    resultsObserver.current = observer;
    setResultsWidth(Math.round(el.getBoundingClientRect().width));
  }, []);
  const fieldPins = def.entity === 'Space' ? def.fieldPins : undefined;
  const railPins = useMemo<Pin[]>(
    () => (fieldPins?.length ? pinsThatFit(fieldPins, Math.max(0, Math.round(resultsWidth / 2) - shownRailWidth)) : []),
    [fieldPins, resultsWidth, shownRailWidth],
  );
  const railPinIds = useMemo(() => railPins.map((p) => p.id), [railPins]);
  const railTotal = shownRailWidth + railPins.reduce((sum, p) => sum + railPinWidth(p), 0);
  const position = selectedId !== null && order.index.has(selectedId) ? `${(order.index.get(selectedId) ?? 0) + 1} of ${order.ordered.length}` : '';
  const onPanelKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Held behind compare mode, the panel acts on nothing: a key that reaches it anyway changes no row. The hold keeps
    // this handler as it was when compare mode began, so it reads compare mode from a ref.
    if (comparingNow.current) return;
    // A dialog opened from the panel is portalled out of its DOM, but its keys still reach here through React.
    const fromPanel = e.target instanceof Node && e.currentTarget.contains(e.target);
    if (e.key === 'Escape') {
      // A dialog closes itself on Esc, before the panel.
      if (!fromPanel) return;
      e.stopPropagation();
      closeRow();
      return;
    }
    if (
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
      fromPanel &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.shiftKey &&
      !isTextEntry(e.target) &&
      !isModalOpen() &&
      !(e.target instanceof Element && e.target.closest('[role="tab"], [role="menu"], [role="listbox"]'))
    ) {
      if (lineageStep.current?.(e.key === 'ArrowRight' ? 1 : -1)) e.preventDefault();
      return;
    }
    const action = panelKeyAction({
      key: e.key,
      metaKey: e.metaKey,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      fromPanel,
      onContainer: e.target === e.currentTarget,
      textEntry: isTextEntry(e.target),
      modalOpen: isModalOpen(),
    });
    if (action === 'next' || action === 'previous') {
      if (move(action === 'next' ? 1 : -1)) e.preventDefault();
    } else if ((action === 'next-problem' || action === 'previous-problem') && unitModel) {
      if (moveToProblem(action === 'next-problem' ? 1 : -1)) e.preventDefault();
    } else if (action === 'primary' && unitModel?.tab === 'summary') {
      const primary = unitModel.verdict.primary;
      const run = primary?.enabled && primary.id ? unitModel.actions[primary.id] : undefined;
      if (run) {
        e.preventDefault();
        run();
      }
    } else if (action === 'run-function' && unitModel) {
      // The same as the "Run a Function" item: pick the open Unit and open Functions (never close it). The page's own
      // f, which toggles the panel, does not see the key. Where the item is off (a Unit gone or hidden, the Board),
      // f does nothing here.
      e.preventDefault();
      e.stopPropagation();
      if (listedAndRunnable(unitModel, 'run-function')) unitModel.actions['run-function']?.();
    } else if (action && action !== 'run-function' && action !== 'primary' && unitModel) {
      // The panel owns its letters while it has focus, run or not: `e` also means Exclude in a cell's popover.
      e.preventDefault();
      const id = KEYED[action]?.find((a) => listedAndRunnable(unitModel, a));
      if (id) unitModel.actions[id]?.();
    }
  };

  // The open row's details: the view's columns, each marked as one, then the other facts. A Details tab lists the
  // columns; a Unit's and a Variant's Summary list all of them.
  const details = useMemo<DetailLine[] | undefined>(() => {
    if (!panelRow) return undefined;
    const missing = universe.rowsWithoutServerColumns.has(derived.rowId(panelRow));
    const columns = def.columns.map((c) => ({
      label: fieldById(def.entity, c.name)?.label ?? c.name,
      value: detailText(def.entity, c.name, panelRow, missing && universe.serverColumns.includes(c.name)),
      column: true,
    }));
    return [...columns, ...otherFacts(def.entity, panelRow, new Set(def.columns.map((c) => c.name)))];
  }, [panelRow, def.columns, def.entity, derived, universe.rowsWithoutServerColumns, universe.serverColumns]);

  const href = panelRow ? adapter.getRowHref(panelRow as GroupNavRow) : undefined;
  const panelTitle = panelRow ? getCellValue(panelRow as GroupNavRow, 'Slug') || getCellValue(panelRow as GroupNavRow, 'DisplayName') : '';
  const panelHref = href;

  // Focus moves into the panel when it opens (not when ↑/↓ change its row).
  const focusOnOpen = useCallback((el: HTMLDivElement | null) => {
    panelRef.current = el;
    el?.focus();
  }, []);

  const Other = def.layout === 'table' ? null : OTHER_LAYOUTS[def.layout];

  return (
    <Box ref={resultsRef} sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', position: 'relative' }} data-testid='vx-results'>
      <Box
        aria-hidden={comparing || undefined}
        data-testid='vx-results-layout'
        style={comparing ? HIDDEN_STYLE : undefined}
        sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
      >
        <HoldWhileHidden hold={comparing}>
          <Toolbar />
          <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
            <Box
              data-testid='vx-results-main'
              data-rail={railMode || undefined}
              onKeyDown={railMode ? onRailKeyDown : undefined}
              sx={
                railMode
                  ? {
                      width: railTotal,
                      flexShrink: 0,
                      minWidth: 0,
                      minHeight: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      borderRight: 1,
                      borderColor: 'divider',
                      position: 'relative',
                    }
                  : { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }
              }
            >
              {railMode && (
                <Box
                  data-testid='vx-rail-head'
                  sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.75, borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}
                >
                  <Button
                    size='small'
                    variant='outlined'
                    color='inherit'
                    data-testid='vx-rail-table'
                    startIcon={<TableRowsOutlinedIcon fontSize='small' />}
                    aria-keyshortcuts='t'
                    onClick={() => void toggleRailTable()}
                  >
                    Table
                    {/* In the label, not an end icon: MUI sizes an end icon's first child to 18px. */}
                    <Kbd aria-hidden sx={{ ml: 0.75 }}>
                      t
                    </Kbd>
                  </Button>
                  <Box sx={{ flex: 1 }} />
                  <Typography variant='body2' color='text.secondary' data-testid='vx-rail-position' sx={{ fontSize: 12, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                    {position}
                  </Typography>
                </Box>
              )}
              {Other ? <Other /> : <ExplorerTable
                  selectedId={selectedId}
                  onOpenRow={openRow}
                  onOpenHref={openHref}
                  reveal={reveal}
                  rail={railMode}
                  railPins={railPinIds}
                  onShowPin={def.entity === 'Space' ? showPin : undefined}
                />}
              {railMode && (
                <Box
                  role='separator'
                  aria-orientation='vertical'
                  aria-label='Drag to make the list wider; past the snap point it shows the whole table'
                  data-testid='vx-rail-grip'
                  data-snap={(railDrag ?? 0) > RAIL_SNAP || undefined}
                  onPointerDown={onGripDown}
                  onPointerMove={onGripMove}
                  onPointerUp={onGripUp}
                  onPointerCancel={onGripUp}
                  onDoubleClick={() => void toggleRailTable()}
                  sx={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    right: -4,
                    width: 8,
                    zIndex: 4,
                    cursor: 'col-resize',
                    '&::after': { content: '""', position: 'absolute', top: 0, bottom: 0, left: 3, width: 2, bgcolor: 'transparent' },
                    '&:hover::after, &[data-snap]::after': { bgcolor: 'primary.main' },
                  }}
                />
              )}
            </Box>
            {stripMode && (
              <ButtonBase
                ref={stripRef}
                data-testid='vx-panel-strip'
                aria-label={`Show ${panelTitle || 'the open row'} beside the list (t)`}
                title='Back to the open row (t)'
                onClick={() => void toggleRailTable()}
                sx={{
                  width: STRIP_WIDTH,
                  flexShrink: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'flex-start',
                  alignItems: 'center',
                  gap: 1.25,
                  py: 1.5,
                  borderLeft: 1,
                  borderColor: 'divider',
                  bgcolor: 'background.paper',
                  color: 'text.primary',
                  '&:hover': { bgcolor: 'grey.100' },
                  '&.Mui-focusVisible': { outline: 2, outlineColor: 'primary.main', outlineOffset: -3 },
                }}
              >
                <KeyboardDoubleArrowLeftIcon fontSize='small' sx={{ color: 'text.secondary' }} />
                <Box component='span' sx={{ writingMode: 'vertical-rl', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden' }}>
                  {panelTitle}
                </Box>
                <Kbd>t</Kbd>
              </ButtonBase>
            )}
            {panelRow && (
              <Box
                ref={focusOnOpen}
                role='complementary'
                aria-label={panelTitle ? `Row details: ${panelTitle}` : 'Row details'}
                aria-hidden={stripMode || undefined}
                tabIndex={-1}
                data-testid='vx-row-panel'
                data-wide={railMode || undefined}
                onKeyDown={onPanelKeyDown}
                // Folded to the strip, the panel stays mounted (its tab and its scroll are kept) and out of sight.
                style={stripMode ? HIDDEN_STYLE : undefined}
                sx={{
                  ...(railMode ? { flex: 1, minWidth: 0 } : { width: ROW_PANEL_WIDTH, maxWidth: '50%', flexShrink: 0, borderLeft: 1 }),
                  display: 'flex',
                  flexDirection: 'column',
                  minHeight: 0,
                  borderColor: 'divider',
                  bgcolor: 'background.paper',
                  outline: 'none',
                }}
              >
                {/* Outside the row's own content, which is drawn anew for each row, so a move is announced. */}
                <Box role='status' aria-live='polite' sx={visuallyHidden} data-testid='vx-row-panel-status'>
                  {announcement}
                </Box>
                <RowPanel
                  row={panelRow as GroupNavRow}
                  rowId={selectedId ?? ''}
                  saved={saved}
                  adapter={adapter}
                  details={details}
                  rowHref={panelHref}
                  isUnit={isUnit}
                  unit={unitModel}
                  holdReads={!settled}
                  onClose={closeRow}
                  onOpenSpace={openSpace}
                  lineageOpen={lineageOpen}
                  onToggleLineage={toggleLineage}
                  lineageStep={lineageStep}
                  fieldPins={fieldPins ?? NO_PINS}
                  onPin={addPin}
                  onUnpin={removePin}
                  onStep={move}
                  pinReveal={pinReveal}
                  onPinRevealDone={pinRevealDone}
                />
              </Box>
            )}
          </Box>
        </HoldWhileHidden>
      </Box>
      {comparing && <CompareView />}
    </Box>
  );
}
