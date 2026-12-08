// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import { type CSSProperties, type KeyboardEvent, memo, type MouseEvent, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ExtendedSpaceRead, ExtendedUnitRead } from '@confighub/rtk-query';
import { horizontalListSortingStrategy, SortableContext } from '@dnd-kit/sortable';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Skeleton from '@mui/material/Skeleton';
import { alpha } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useVirtualizer } from '@tanstack/react-virtual';

import { LETTER_SX } from '@/pages/x/apps/compare/slotLetter';

import { getCellValue, type GroupNavRow } from '../cell-value';

import { type DndHandler, dragItemOf, useDndHandler } from '../dnd/registry';
import { fieldById, spaceStatusLabel, STATUS_LABEL, type EntityRow } from '../model/fields';
import {
  buildGroupTree,
  flattenGroups,
  foldQuiet,
  type GroupNode,
  quietKey,
  type TableItem,
} from '../model/grouping';
import { lensPredicate } from '../model/client-eval';
import { groupLevelsFor } from '../model/sort';
import type { ColumnSourceDef, EntityKind, StatusKind } from '../model/types';
import { useExplorerContext } from '../state/context';
import { useResults } from '../state/results-context';
import { useRowSelection } from '../state/selection-context';
import { useActiveTab } from '../state/useExplorer';
import { ExplorerRowLink } from '../results/ExplorerRowLink';
import { PRIMARY_FIELD } from './format';
import { AddColumnButton } from './AddColumnButton';
import { type CellActions, TableCellContent } from './cells/TableCellContent';
import { isPrimaryField } from './format';
import { RAIL_MARK_COLUMN, RailMark } from './RailMark';
import { PinCell, PinHeader, type PinSpread } from './PinColumn';
import { QuietRow } from './QuietRow';
import {
  type Pin,
  type PinFilter,
  isActiveFilter,
  pinColumn,
  pinFilterKey,
  pinIdOfColumn,
  pinOfColumn,
  railPinWidth,
  toggleFilterValue,
} from '../model/pins';
import { foldsQuiet } from '../model/view-codec';
import type { PinValues } from '../queries/usePinValues';
import { GroupHeaderRow } from './GroupHeaderRow';
import { groupPaths, groupValueText, pathLenses } from './groups';
import { HeaderCell } from './HeaderCell';
import { labelKeysOf } from './label-keys';
import { type GroupSpans, groupSpans, type PinnedGroup, pinnedGroups } from './pinned-groups';
import { type ExplorerColumn, MIN_COLUMN_WIDTH, useExplorerTable } from './useExplorerTable';

/**
 * The Table layout. Rows come sorted from the view's derived rows; groups come
 * from `model/grouping.ts`; headers and rows are one virtual list, so a view
 * of thousands of Units scrolls without drawing them all. Every change made
 * here (sort, group, move, hide, resize, add a column) is a reducer action,
 * so it makes a draft and is one undo step.
 *
 * A table of Units or of Spaces also has a leading track of checkboxes, for
 * picking rows to compare. Picking is not a change to the view, so it is not a step.
 */

export const HEADER_HEIGHT = 34;
export const ROW_HEIGHT = 38;
export const GROUP_ROW_HEIGHT = 36;
/** A row of the rail: one line of text, so the rail shows more of the view beside the panel. */
export const RAIL_ROW_HEIGHT = 32;
const ADD_COLUMN_WIDTH = 44;
/** The checkbox track before the first column of a table of Units or Spaces. */
const PICK_TRACK_WIDTH = 36;
/** A checkbox of the table: an unticked box in the quiet grey of the design, never invisible. */
const PICK_SX = { p: 0.5, color: 'grey.400', '&:hover': { color: 'grey.500' } } as const;
const DEFAULT_WIDTH = 160;

/** The height of an item of the virtual list; also what places the pinned group headers. */
const itemSize = (item: TableItem<EntityRow>) => (item.type === 'group' ? GROUP_ROW_HEIGHT : ROW_HEIGHT);
const railItemSize = (item: TableItem<EntityRow>) => (item.type === 'group' ? GROUP_ROW_HEIGHT : RAIL_ROW_HEIGHT);
/** A Variant that needs no attention: its Units' counts say it is up to date. */
const isQuietRow = (row: EntityRow) => spaceStatusLabel(row as ExtendedSpaceRead) === 'Up to date';
/** The rail's column header, shown only when pinned fields need their names. */
const RAIL_HEAD_HEIGHT = 32;
/** A pinned field's column in the whole table, before the viewer sizes it. */
const PIN_COLUMN_WIDTH = 160;

const NOUN: Record<EntityKind, string> = { Unit: 'units', Space: 'spaces', Resource: 'resources' };

/** A Variant's own name (its Variant label), when it has one and belongs to a Component. */
const variantLabel = (row: EntityRow): string | undefined => {
  const space = (row as ExtendedSpaceRead).Space;
  return space?.ComponentID ? space.Labels?.Variant || undefined : undefined;
};

/** What a row's checkbox names: the Unit's or the Space's slug. */
const pickName = (entity: EntityKind, row: EntityRow, rowId: string) =>
  (entity === 'Space' ? (row as ExtendedSpaceRead).Space?.Slug : (row as ExtendedUnitRead).Unit?.Slug) ?? rowId;

/** Shorter headers for revision columns, which read as "r18". */
const HEADER_LABEL: Record<string, string> = {
  HeadRevisionNum: 'Revision',
  'Unit.HeadRevisionNum': 'Revision',
  LastReleasedRevisionNum: 'Released',
  UpstreamRevisionNum: 'Upstream rev.',
};

function headerLabel(entity: EntityKind, name: string): string {
  const field = fieldById(entity, name);
  if (field) return HEADER_LABEL[field.id] ?? field.label;
  const last = name.split('.').pop() ?? name;
  return last.split('/')[0].replace(/([a-z])([A-Z])/g, '$1 $2');
}

interface TrackInput {
  column: ExplorerColumn;
  /** The viewer set this width (or is dragging it): it is kept exactly. */
  fixed: boolean;
  /** The field's default width: the share of free space an unfixed column takes. */
  weight: number;
}

/** The narrowest an unfixed column becomes before the table scrolls sideways. */
function minTrack(weight: number): number {
  return Math.max(MIN_COLUMN_WIDTH, Math.round(weight * 0.6));
}

/**
 * The width of a column whose content has a known size (status chips,
 * numbers, times, the toolchain): it does not grow, so the spare room goes to
 * text columns (names, Spaces, Targets). Null for a text column.
 */
function contentWidth(entity: EntityKind, name: string): number | null {
  const field = fieldById(entity, name);
  if (!field) return null;
  if (field.type === 'status') return entity === 'Unit' ? 180 : 130;
  if (field.type === 'number') return 104;
  if (field.type === 'time' || field.type === 'bool') return 104;
  if (field.id === 'ToolchainType' || field.id === 'Unit.ToolchainType') return 136;
  return null;
}

/**
 * Column tracks: a width the viewer chose is kept exactly; the others share
 * the room in proportion to their default widths and shrink (with "…") down
 * to a floor, so the `+` stays in view on a narrow screen. With every width
 * fixed, the last column takes what is left.
 */
function gridTemplate(tracks: readonly TrackInput[], leading: number): { template: string; minWidth: number } {
  const anyFlexible = tracks.some((t) => !t.fixed);
  const parts = tracks.map((t, i) => {
    if (!t.fixed) return `minmax(${minTrack(t.weight)}px, ${t.weight}fr)`;
    return !anyFlexible && i === tracks.length - 1 ? `minmax(${t.column.width}px, 1fr)` : `${t.column.width}px`;
  });
  const minWidth = tracks.reduce((sum, t) => sum + (t.fixed ? t.column.width : minTrack(t.weight)), 0) + ADD_COLUMN_WIDTH + leading;
  return { template: [...(leading ? [`${leading}px`] : []), ...parts, `${ADD_COLUMN_WIDTH}px`].join(' '), minWidth };
}

interface RowProps {
  entity: EntityKind;
  row: EntityRow;
  rowId: string;
  columns: readonly string[];
  missingServer: boolean;
  serverColumns: ReadonlySet<string>;
  /** The row is open in the panel. */
  selected: boolean;
  rowIndex: number;
  actions: CellActions;
  onOpen: (row: EntityRow, event: MouseEvent | KeyboardEvent) => void;
  /** A plain click on the row's name link: the details panel. */
  onOpenRow: (row: EntityRow) => void;
  /** The row has a checkbox (a table of Units or Spaces). */
  pickable: boolean;
  picked: boolean;
  /** The slot letter of a picked row among the first five in table order; empty otherwise. */
  letter: string;
  onPick: (row: EntityRow, event: MouseEvent) => void;
  /** Drawn in the rail: no trailing cell under the "add a column" button, which the rail lacks. */
  rail: boolean;
  /** The view's pinned fields, by id, and their values (a Spaces view). */
  pins: ReadonlyMap<string, Pin>;
  pinValues: PinValues;
  /** A click on a pinned value: that Variant, at that field. */
  onShowPin?: (pin: Pin, row: EntityRow) => void;
  /** In the rail under a Component's group: a Variant goes by its Variant name, the slug on hover. */
  variantNames?: boolean;
}

const TableRow = memo(function TableRow({
  entity,
  row,
  rowId,
  columns,
  missingServer,
  serverColumns,
  selected,
  rowIndex,
  actions,
  onOpen,
  onOpenRow,
  pickable,
  picked,
  letter,
  onPick,
  rail,
  pins,
  pinValues,
  onShowPin,
  variantNames = false,
}: RowProps) {
  return (
    <Box
      role='row'
      tabIndex={0}
      aria-rowindex={rowIndex}
      data-selected={selected}
      data-picked={pickable ? picked : undefined}
      data-slot={letter || undefined}
      data-testid='vx-row'
      data-row-id={rowId}
      // A click on the name link does not reach the row (NavLink stops it), so the link
      // handles every click on itself (in a table of Units or Spaces, a ⇧-click there picks a range, and a
      // ⌘/Ctrl-click opens the page in a new tab), and the row handles clicks on the rest of it.
      onClick={(e) => onOpen(row, e)}
      onMouseDown={(e) => {
        // ⇧-click picks a range; without this the browser also selects the text across it.
        // A value keeps its own ⇧-click, which adds to the cell popover's selection.
        if (pickable && e.shiftKey && !(e.target instanceof Element && e.target.closest('[data-vx-value]'))) e.preventDefault();
      }}
      onKeyDown={(e) => {
        // Enter on a control inside the row (a value, a status chip, the name link) is that control's.
        if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(row, e);
      }}
      sx={{
        display: 'grid',
        gridTemplateColumns: 'var(--vx-grid)',
        height: '100%',
        borderBottom: 1,
        borderColor: 'grey.200',
        cursor: 'pointer',
        bgcolor: (t) => (selected ? t.palette.primary.light : picked ? alpha(t.palette.primary.main, 0.035) : t.palette.background.paper),
        '&:hover': { bgcolor: selected || picked ? 'primary.light' : 'grey.100' },
        '&:focus-visible': { outline: 2, outlineColor: 'primary.main', outlineOffset: -2 },
        // In the rail the row's status mark holds the checkbox's place until the row is pointed at,
        // focused or picked. The checkbox is only hidden from sight, so it keeps its name for
        // assistive technology. In the table the checkbox always shows.
        ...(rail && {
          '& .vx-pick': { opacity: picked ? 1 : 0 },
          '& .vx-lead-mark': { opacity: picked ? 0 : 1 },
          '&:hover .vx-pick, &:focus-within .vx-pick': { opacity: 1 },
          '&:hover .vx-lead-mark, &:focus-within .vx-lead-mark': { opacity: 0 },
        }),
      }}
    >
      {pickable && (
        <Box role='cell' sx={{ display: 'grid', placeItems: 'center', '& > *': { gridArea: '1 / 1' } }}>
          {rail && (
            <Box className='vx-lead-mark' sx={{ display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
              <RailMark entity={entity} row={row} />
            </Box>
          )}
          <Checkbox
            size='small'
            className='vx-pick'
            checked={picked}
            tabIndex={-1}
            inputProps={{ 'aria-label': `Select ${pickName(entity, row, rowId)}` }}
            data-testid='vx-row-pick'
            onClick={(e) => {
              e.stopPropagation();
              onPick(row, e);
            }}
            sx={PICK_SX}
          />
        </Box>
      )}
      {columns.map((name) => {
        if (name === RAIL_MARK_COLUMN)
          return (
            <Box key={name} role='cell' data-column={name} sx={{ display: 'grid', placeItems: 'center' }}>
              <RailMark entity={entity} row={row} />
            </Box>
          );
        const pinId = pinIdOfColumn(name);
        if (pinId) {
          const pin = pins.get(pinId);
          return (
            <Box key={name} role='cell' data-column={name} sx={{ display: 'flex', alignItems: 'center', minWidth: 0, px: 1, overflow: 'hidden' }}>
              {pin && (
                <PinCell
                  pin={pin}
                  row={row}
                  value={pinValues.byPin.get(pin.id)?.get(rowId)}
                  loading={pinValues.loading || pinValues.pending.has(rowId)}
                  failed={pinValues.error}
                  onShow={onShowPin}
                />
              )}
            </Box>
          );
        }
        // A Unit's slug repeats across Spaces (base, prod): the rail names it as space/unit, the Space
        // muted in a cell of its own so the name cell holds the name alone.
        if (rail && entity === 'Unit' && name === 'Space')
          return (
            <Box
              key={name}
              role='cell'
              data-column={name}
              sx={{ display: 'flex', alignItems: 'center', minWidth: 0, pl: 1, overflow: 'hidden', whiteSpace: 'nowrap', typography: 'body1', color: 'text.secondary' }}
            >
              <Box component='span' sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {getCellValue(row as GroupNavRow, 'Space')}
              </Box>
              /
            </Box>
          );
        const primary = isPrimaryField(entity, name);
        return (
          <Box
            key={name}
            role='cell'
            data-column={name}
            sx={{
              display: 'flex',
              alignItems: 'center',
              minWidth: 0,
              px: rail ? 1 : 1.5,
              ...(rail && entity === 'Unit' ? { pl: 0 } : {}),
              overflow: 'hidden',
              whiteSpace: 'nowrap',
              typography: 'body1',
              color: primary ? 'text.primary' : 'text.secondary',
            }}
          >
            {primary && letter && (
              <Box component='span' title={`Slot ${letter}`} data-testid='vx-row-slot' sx={{ ...LETTER_SX, mr: 0.75 }}>
                {letter}
              </Box>
            )}
            {primary ? (
              <ExplorerRowLink
                entity={entity}
                row={row}
                onOpen={() => onOpenRow(row)}
                onRangePick={pickable ? (e) => onPick(row, e) : undefined}
                style={{ display: 'flex', alignItems: 'center', flex: 1, alignSelf: 'stretch', minWidth: 0 }}
              >
                {variantNames && variantLabel(row) ? (
                  <Box
                    component='span'
                    title={(row as ExtendedSpaceRead).Space?.Slug}
                    data-testid={rail ? 'vx-rail-variant' : 'vx-variant-name'}
                    sx={{ overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 500 }}
                  >
                    {variantLabel(row)}
                  </Box>
                ) : (
                  <TableCellContent
                    entity={entity}
                    name={name}
                    row={row}
                    rowId={rowId}
                    primary
                    serverMissing={missingServer && serverColumns.has(name)}
                    actions={actions}
                  />
                )}
              </ExplorerRowLink>
            ) : (
              <TableCellContent
                entity={entity}
                name={name}
                row={row}
                rowId={rowId}
                primary={false}
                serverMissing={missingServer && serverColumns.has(name)}
                actions={actions}
              />
            )}
          </Box>
        );
      })}
      {!rail && <Box role='cell' />}
    </Box>
  );
});

const samePins = (a: readonly PinnedGroup<EntityRow>[], b: readonly PinnedGroup<EntityRow>[]) =>
  a.length === b.length && a.every((p, i) => p.index === b[i].index && p.top === b[i].top);

interface PinnedProps {
  scrollRef: RefObject<HTMLDivElement | null>;
  items: readonly TableItem<EntityRow>[];
  spans: GroupSpans;
  /** The drawn height of the column header, which the pinned headers sit under. */
  top: number;
  entity: EntityKind;
  collapsed: ReadonlySet<string>;
  onToggle: (key: string) => void;
  onPeek: (anchor: HTMLElement, node: GroupNode<EntityRow>) => void;
  onValue: (anchor: HTMLElement, field: string, value: string | null, additive: boolean) => void;
  /** The leading track's width, which the headers are moved right by. */
  lead: number;
  /** In the rail: the short form of the header. */
  compact: boolean;
  /** How many of a group's rows are picked, when rows can be picked; and its checkbox. */
  pickStateOf?: (node: GroupNode<EntityRow>) => 'all' | 'some' | 'none';
  pickCountOf?: (node: GroupNode<EntityRow>) => number;
  onPickGroup?: (node: GroupNode<EntityRow>) => void;
  /** A group level's name where it is not a field's (a pinned field). */
  fieldNameOf?: (field: string) => string | undefined;
}

/**
 * The headers of the groups scrolled into, pinned under the column header,
 * outermost first. They are drawn over the virtual list rather than made
 * sticky in it: its items are placed absolutely, so a sticky header there
 * would have no group to stick within. This part follows the scroll by
 * itself and re-renders only when a pin changes, so scrolling inside a group
 * does not re-render the table.
 */
function PinnedGroupHeaders({ scrollRef, items, spans, top, entity, collapsed, onToggle, onPeek, onValue, lead, compact, pickStateOf, pickCountOf, onPickGroup, fieldNameOf }: PinnedProps) {
  const [scrollTop, setScrollTop] = useState(0);
  // The list is the scroll element's, not this part's, so its scroll is
  // followed with a listener; it changes with the items it is placed over.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const read = () => {
      const next = el.scrollTop;
      setScrollTop((prev) =>
        samePins(pinnedGroups(items, spans, prev, GROUP_ROW_HEIGHT), pinnedGroups(items, spans, next, GROUP_ROW_HEIGHT)) ? prev : next,
      );
    };
    read();
    el.addEventListener('scroll', read, { passive: true });
    return () => el.removeEventListener('scroll', read);
  }, [scrollRef, items, spans]);
  const pins = useMemo(() => pinnedGroups(items, spans, scrollTop, GROUP_ROW_HEIGHT), [items, spans, scrollTop]);
  const headerIndex = useMemo(() => {
    const byKey = new Map<string, number>();
    items.forEach((item, i) => {
      if (item.type === 'group') byKey.set(item.node.key, i);
    });
    return byKey;
  }, [items]);
  const onPinnedToggle = useCallback(
    (key: string) => {
      onToggle(key);
      // Folding from the pinned copy brings the group's own header back to where the copy was,
      // instead of leaving the viewer deep in whatever follows.
      const index = headerIndex.get(key);
      const item = index === undefined ? undefined : items[index];
      const el = scrollRef.current;
      if (el && index !== undefined && item?.type === 'group') el.scrollTop = spans.starts[index] - item.node.depth * GROUP_ROW_HEIGHT;
    },
    [onToggle, headerIndex, items, scrollRef, spans],
  );
  if (pins.length === 0) return null;
  return (
    <Box data-testid='vx-pinned-groups' sx={{ position: 'sticky', top, zIndex: 2, height: 0 }}>
      {pins.map((pin, depth) => (
        <Box
          key={pin.node.key}
          // Outer levels above inner ones, so an inner header pushed up slides under its group's header.
          style={{ position: 'absolute', left: 0, width: '100%', top: pin.top, height: GROUP_ROW_HEIGHT, zIndex: pins.length - depth }}
        >
          <GroupHeaderRow
            pinned
            compact={compact}
            lead={lead}
            entity={entity}
            node={pin.node}
            collapsed={collapsed.has(pin.node.key)}
            rowIndex={pin.index + 2}
            onToggle={onPinnedToggle}
            onPeek={onPeek}
            onValue={onValue}
            pickState={pickStateOf?.(pin.node)}
            pickCount={pickCountOf?.(pin.node)}
            onPickGroup={onPickGroup}
            fieldName={fieldNameOf?.(pin.node.field)}
          />
        </Box>
      ))}
    </Box>
  );
}

/** Show a row: unfold the groups it is in and scroll it into view. A new `seq` asks again for the same row. */
export interface RevealRequest {
  id: string;
  seq: number;
}

/** The keys of the groups that hold `row`, outermost first. */
function groupKeysOf(tree: readonly GroupNode<EntityRow>[], row: EntityRow): string[] {
  const node = tree.find((n) => n.rows.includes(row));
  return node ? [node.key, ...groupKeysOf(node.children, row)] : [];
}

interface Props {
  selectedId: string | null;
  onOpenRow: (row: EntityRow) => void;
  onOpenHref: (row: EntityRow) => void;
  /**
   * The row the panel moved to. A prop, not a slot: the table is held unchanged
   * behind compare mode, and a slot registered here would keep stale values.
   */
  reveal?: RevealRequest | null;
  /**
   * Drawn as the rail beside an open row's panel: the name and a status mark, one line per row,
   * the groups in their short form, and no column header. The same table, so its folds, its
   * selection and its place in the list stay when it becomes the whole table again.
   */
  rail?: boolean;
  /** In the rail, the pinned fields that fit beside the name, by id; the others are in the whole table. */
  railPins?: readonly string[];
  /** Open a Variant at a pinned field: the row given, else the open row or the first of the pin's Component. */
  onShowPin?: (pin: Pin, row?: EntityRow) => void;
}

const NO_RAIL_PINS: readonly string[] = [];

export function ExplorerTable({ selectedId, onOpenRow, onOpenHref, reveal = null, rail = false, railPins = NO_RAIL_PINS, onShowPin }: Props) {
  const { def, universe, derived, pinValues, pinLevels } = useResults();
  const { dispatch, slots } = useExplorerContext();
  const tab = useActiveTab();
  const entity = def.entity;
  const { rows, rowId } = derived;
  // Every row is a Variant of one Component: the table says the Component nowhere (the tab and the
  // filter name it), and names each Variant by its own name.
  const oneComponent = useMemo(() => {
    if (entity !== 'Space' || rows.length === 0) return null;
    const first = (rows[0] as ExtendedSpaceRead).Space?.ComponentID;
    return first && rows.every((r) => (r as ExtendedSpaceRead).Space?.ComponentID === first) ? first : null;
  }, [entity, rows]);
  // In the rail the group names the Component; in the table, one Component does.
  const variantNames = entity === 'Space' && (rail ? def.groupBy.includes('Component') : !!oneComponent);
  // The table leaves out a Component group level that would hold every row; the rail keeps its header.
  const shownGroupBy = useMemo(
    () => (!rail && oneComponent && def.groupBy[0] === 'Component' ? def.groupBy.slice(1) : def.groupBy),
    [rail, oneComponent, def.groupBy],
  );
  const selection = useRowSelection();
  const pickable = selection.enabled;
  const lead = pickable ? PICK_TRACK_WIDTH : 0;
  const { toggle: togglePick, range: rangePick } = selection;

  // Unfixed columns are given to TanStack at the width they are drawn at, so
  // a resize starts from what the viewer sees.
  const [measured, setMeasured] = useState<Readonly<Record<string, number>>>({});
  const defaultWidth = useCallback((name: string) => fieldById(entity, name)?.width ?? DEFAULT_WIDTH, [entity]);
  // A Spaces view's Component column is left out while it would say nothing, unless the viewer sized
  // it: no Space has a Component (an all-empty column), or every row shown is of one Component.
  const autoHidden = useMemo(() => {
    if (entity !== 'Space') return null;
    const column = def.columns.find((c) => c.name === 'Component');
    if (!column || column.width !== undefined) return null;
    const component = fieldById('Space', 'Component');
    const empty = !!component && universe.rows.every((r) => component.value(r) === null);
    return empty || oneComponent ? 'Component' : null;
  }, [entity, def.columns, universe.rows, oneComponent]);
  const shownColumns = useMemo(
    () => (autoHidden ? def.columns.filter((c) => c.name !== autoHidden) : def.columns),
    [def.columns, autoHidden],
  );
  // Pinned fields (a Spaces view) are columns after the name; they are the view's, not its saved columns.
  const fieldPins = useMemo(() => (entity === 'Space' ? (def.fieldPins ?? []) : []), [entity, def.fieldPins]);
  const pinById = useMemo(() => new Map(fieldPins.map((p) => [p.id, p])), [fieldPins]);
  // A pin's column shows while a row of its Component does; the filter column still lists it.
  const shownComponents = useMemo(
    () => (fieldPins.length ? new Set(rows.map((r) => (r as ExtendedSpaceRead).Space?.ComponentID)) : null),
    [fieldPins.length, rows],
  );
  const withPins = useMemo(() => {
    const pins = fieldPins.filter((p) => shownComponents?.has(p.componentId));
    if (!pins.length) return shownColumns;
    const at = shownColumns.findIndex((c) => isPrimaryField(entity, c.name)) + 1;
    const pinned = pins.map((p) => ({ name: pinColumn(p), width: PIN_COLUMN_WIDTH }));
    return [...shownColumns.slice(0, at), ...pinned, ...shownColumns.slice(at)];
  }, [shownColumns, fieldPins, shownComponents, entity]);
  const onUnpin = useCallback((pin: Pin) => dispatch({ type: 'removeFieldPin', pinId: pin.id }), [dispatch]);
  const onPinFilter = useCallback(
    (pin: Pin, filter: PinFilter | undefined) => dispatch({ type: 'setPinFilter', pinId: pin.id, filter }),
    [dispatch],
  );
  // How a pinned field's values spread over the shown Variants of its Component, for its menu (read only
  // while the menu is open). A pin that filters counts over the rows every other filter lets through, so
  // its menu still lists each value.
  const spreadOf = useCallback(
    (pin: Pin): PinSpread => {
      const byValue = new Map<string, number>();
      let variants = 0;
      let setHere = 0;
      const values = pinValues.byPin.get(pin.id);
      const own = pinFilterKey(pin.id);
      const others = derived.matches.filter((m) => m.enabled && m.set !== null && m.lensId !== own);
      const base = isActiveFilter(pin.filter)
        ? universe.rows.filter((r) => others.every((m) => m.set!.has(rowId(r))))
        : rows;
      for (const r of base) {
        if ((r as ExtendedSpaceRead).Space?.ComponentID !== pin.componentId) continue;
        variants += 1;
        const v = values?.get(rowId(r));
        if (!v || v.value === undefined) continue;
        if (v.state === 'override') setHere += 1;
        byValue.set(v.value, (byValue.get(v.value) ?? 0) + 1);
      }
      const sorted = [...byValue].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
      return { values: sorted, variants, setHere };
    },
    [pinValues, rows, rowId, derived.matches, universe.rows],
  );
  const railPinList = useMemo(() => (rail ? railPins.map((id) => pinById.get(id)).filter((p): p is Pin => !!p) : []), [rail, railPins, pinById]);
  const inputs = useMemo(
    () =>
      withPins.map((c) => ({
        name: c.name,
        width: c.width ?? contentWidth(entity, c.name) ?? measured[c.name] ?? defaultWidth(c.name),
      })),
    [withPins, entity, measured, defaultWidth],
  );
  const onResizeEnd = useCallback((name: string, width: number) => dispatch({ type: 'resizeColumn', name, width }), [dispatch]);
  const table = useExplorerTable(inputs, onResizeEnd);
  const tableColumnNames = useMemo(() => withPins.map((c) => c.name), [withPins]);
  // The rail's columns: the name, and for a Resource its type (a name alone repeats across kinds). The status mark is
  // in the checkbox track where the rows have one (Units, Spaces), else last.
  const columnNames = useMemo(
    () =>
      rail
        ? entity === 'Unit'
          ? ['Space', PRIMARY_FIELD[entity]]
          : entity === 'Resource'
            ? [PRIMARY_FIELD[entity], 'ResourceType', RAIL_MARK_COLUMN]
            : [PRIMARY_FIELD[entity], ...railPinList.map(pinColumn)]
        : tableColumnNames,
    [rail, entity, tableColumnNames, railPinList],
  );
  const sizeOf = rail ? railItemSize : itemSize;
  const rowHeight = rail ? RAIL_ROW_HEIGHT : ROW_HEIGHT;
  const labelKeys = useMemo(() => labelKeysOf(entity, universe.rows), [entity, universe.rows]);
  const serverColumns = useMemo(() => new Set(universe.serverColumns), [universe.serverColumns]);

  // The definitions of this view's computed columns (as saved, or kept for a
  // group level or the sort), so a column hidden and added back keeps its source.
  const savedSources = useMemo(() => {
    const sources = new Map<string, ColumnSourceDef>();
    for (const c of tab.baseline?.columns ?? []) if (c.source) sources.set(c.name, c.source);
    for (const [name, source] of Object.entries(def.extraColumnSources ?? {})) sources.set(name, source);
    for (const c of def.columns) if (c.source) sources.set(c.name, c.source);
    return sources;
  }, [tab.baseline, def.extraColumnSources, def.columns]);
  const hiddenViewColumns = useMemo(
    () => [
      ...(autoHidden ? [{ id: autoHidden, label: headerLabel(entity, autoHidden) }] : []),
      ...[...savedSources.keys()]
        .filter((name) => !def.columns.some((c) => c.name === name))
        .map((name) => ({ id: name, label: headerLabel(entity, name) })),
    ],
    [autoHidden, savedSources, def.columns, entity],
  );

  // Folded groups are kept per tab for this visit only; a group key names the
  // same group across renders (`Space=a/Target=b`).
  const [collapsedByTab, setCollapsedByTab] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
  const collapsed = useMemo(() => collapsedByTab.get(tab.id) ?? new Set<string>(), [collapsedByTab, tab.id]);
  const toggleGroup = useCallback(
    (key: string) =>
      setCollapsedByTab((prev) => {
        const set = new Set(prev.get(tab.id) ?? []);
        if (set.has(key)) set.delete(key);
        else set.add(key);
        return new Map(prev).set(tab.id, set);
      }),
    [tab.id],
  );

  // Open quiet folds, per tab and for this visit, as folded groups are.
  const [openQuietByTab, setOpenQuietByTab] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
  const openQuiet = useMemo(() => openQuietByTab.get(tab.id) ?? new Set<string>(), [openQuietByTab, tab.id]);
  const toggleQuiet = useCallback(
    (key: string) =>
      setOpenQuietByTab((prev) => {
        const set = new Set(prev.get(tab.id) ?? []);
        if (set.has(key)) set.delete(key);
        else set.add(key);
        return new Map(prev).set(tab.id, set);
      }),
    [tab.id],
  );
  const foldOn = foldsQuiet(def) && def.layout === 'table';

  const groupKey = shownGroupBy.join('|');
  const tree = useMemo(() => {
    return buildGroupTree(rows, groupLevelsFor(entity, shownGroupBy, pinLevels));
    // groupKey stands for shownGroupBy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, entity, groupKey, pinLevels]);
  const paths = useMemo(() => groupPaths(tree), [tree]);
  // A reveal unfolds the row's groups as it arrives, in the same render, so the row is in `items` below.
  const [revealSeen, setRevealSeen] = useState(reveal?.seq);
  if (reveal && reveal.seq !== revealSeen) {
    setRevealSeen(reveal.seq);
    const row = rows.find((r) => rowId(r) === reveal.id);
    const folded = row ? groupKeysOf(tree, row).filter((k) => collapsed.has(k)) : [];
    if (folded.length)
      setCollapsedByTab((prev) => {
        const set = new Set(prev.get(tab.id) ?? []);
        folded.forEach((k) => set.delete(k));
        return new Map(prev).set(tab.id, set);
      });
    // A Variant folded with the up-to-date ones of its group: the fold opens too.
    if (row && foldOn && isQuietRow(row)) {
      const fold = quietKey(groupKeysOf(tree, row).at(-1) ?? '');
      if (!openQuiet.has(fold))
        setOpenQuietByTab((prev) => new Map(prev).set(tab.id, new Set([...(prev.get(tab.id) ?? []), fold])));
    }
  }
  const flat = useMemo(() => flattenGroups(rows, tree, collapsed), [rows, tree, collapsed]);
  const items = useMemo<TableItem<EntityRow>[]>(
    () => (foldOn ? foldQuiet(flat, isQuietRow, openQuiet) : flat),
    [flat, foldOn, openQuiet],
  );
  const spans = useMemo(() => groupSpans(items, sizeOf), [items, sizeOf]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  // The column header's drawn height (its border included), which the pinned group headers sit under.
  const [headerHeight, setHeaderHeight] = useState(HEADER_HEIGHT);
  // The drawn widths change with the window and the lens column, which React
  // does not see; a ResizeObserver is the only way to follow them.
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      const next: Record<string, number> = {};
      el.querySelectorAll<HTMLElement>('[role="columnheader"][data-column]').forEach((h) => {
        next[h.dataset.column ?? ''] = Math.round(h.getBoundingClientRect().width);
      });
      setMeasured((prev) => {
        const keys = Object.keys(next);
        return keys.length === Object.keys(prev).length && keys.every((k) => prev[k] === next[k]) ? prev : next;
      });
      setHeaderHeight(el.offsetHeight);
    };
    const observer = new ResizeObserver(read);
    observer.observe(el);
    el.querySelectorAll('[role="columnheader"]').forEach((h) => observer.observe(h));
    read();
    return () => observer.disconnect();
  }, [columnNames]);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (items[i] ? sizeOf(items[i]) : rowHeight),
    getItemKey: (i) => {
      const it = items[i];
      return it.type === 'group' ? `g:${it.node.key}` : it.type === 'quiet' ? `q:${it.key}` : `r:${rowId(it.row)}`;
    },
    overscan: 12,
  });
  // The rows change height between the rail and the table; the list is measured again for the new sizes.
  useEffect(() => virtualizer.measure(), [virtualizer, sizeOf]);
  // The rail has no column header (unless pinned fields need theirs), so its groups pin to the top.
  const railHead = rail && railPinList.length > 0;
  const headTop = rail ? (railHead ? RAIL_HEAD_HEIGHT : 0) : headerHeight;

  // Scroll the revealed row into view, below the pinned headers of its groups, once it is in the list.
  const scrolledSeq = useRef<number | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!reveal || !el || scrolledSeq.current === reveal.seq) return;
    const index = items.findIndex((i) => i.type === 'row' && rowId(i.row) === reveal.id);
    const item = items[index];
    if (item?.type !== 'row') return;
    scrolledSeq.current = reveal.seq;
    const top = spans.starts[index];
    const pinned = item.depth * GROUP_ROW_HEIGHT;
    if (top - pinned < el.scrollTop) el.scrollTop = top - pinned;
    else if (headTop + top + rowHeight > el.scrollTop + el.clientHeight) el.scrollTop = headTop + top + rowHeight - el.clientHeight;
  }, [reveal, items, spans, rowId, headTop, rowHeight]);

  const openPeekForGroup = useCallback(
    (anchorEl: HTMLElement, node: GroupNode<EntityRow>) => {
      const path = paths.get(node.key) ?? [];
      const title = path.map((s) => `${fieldById(entity, s.field)?.label ?? s.field} ${groupValueText(s.value) || 'none'}`).join(' › ');
      slots.current.openPeek({
        anchorEl,
        title,
        lenses: pathLenses(entity, path),
        groupBy: shownGroupBy.slice(node.depth + 1),
        rowIds: node.rows.map(rowId),
      });
    },
    [paths, entity, slots, shownGroupBy, rowId],
  );

  const actions = useMemo<CellActions>(
    () => ({
      onValue: (anchorEl, id, field, value, additive) => slots.current.openCellPopover({ entity, field, value, rowId: id, anchorEl, additive }),
      onStatus: (anchorEl, status: StatusKind) => {
        // The rows on screen with this status, so the peek's count is the one the chips add up to.
        const has = lensPredicate(entity, { id: 'peek', enabled: true, kind: 'status', status });
        slots.current.openPeek({
          anchorEl,
          title: STATUS_LABEL[status],
          lenses: [{ kind: 'status', status }],
          groupBy: def.groupBy,
          rowIds: has ? rows.filter(has).map(rowId) : undefined,
        });
      },
    }),
    [slots, entity, def.groupBy, rows, rowId],
  );

  // The click handlers read the rows on screen when they run, so they stay the same
  // functions across a fold and the memoized rows are not drawn again for them.
  const shown = useRef(items);
  shown.current = items;
  const onPick = useCallback(
    (row: EntityRow, e: MouseEvent) => {
      const id = rowId(row);
      if (e.shiftKey) rangePick(shown.current.flatMap((i) => (i.type === 'row' ? [rowId(i.row)] : [])), id);
      else togglePick(id);
    },
    [rowId, togglePick, rangePick],
  );

  // In a table of Units or Spaces a click with ⇧ or ⌘ on the row outside its name link picks rows, so
  // ⌘↵ opens the row's page there. Elsewhere ⌘/Ctrl+Enter, and a ⌘/Ctrl-click on the row
  // outside its name link, have no link to take them, so they open the row's page themselves.
  const onOpen = useCallback(
    (row: EntityRow, e: MouseEvent | KeyboardEvent) => {
      if (pickable && e.type === 'click' && (e.shiftKey || e.metaKey || e.ctrlKey)) onPick(row, e as MouseEvent);
      else if (e.metaKey || e.ctrlKey) onOpenHref(row);
      else onOpenRow(row);
    },
    [pickable, onPick, onOpenRow, onOpenHref],
  );

  const onFilter = useCallback(
    (field: string, anchorEl: HTMLElement | null) => slots.current.startLens({ field, anchorEl: anchorEl ?? undefined }),
    [slots],
  );
  // A pinned field's group: its value filters by it, as the pin's menu does; a field's opens the cell popover.
  const onGroupValue = useCallback(
    (anchorEl: HTMLElement, field: string, value: string | null, additive: boolean) => {
      const pin = pinOfColumn(fieldPins, field);
      if (pin) {
        if (value !== null) dispatch({ type: 'setPinFilter', pinId: pin.id, filter: toggleFilterValue(pin.filter, value) });
        return;
      }
      slots.current.openCellPopover({ entity, field, value, rowId: '', anchorEl, additive });
    },
    [slots, entity, fieldPins, dispatch],
  );
  const fieldNameOf = useCallback((field: string) => pinOfColumn(fieldPins, field)?.label, [fieldPins]);
  const onPinGroup = useCallback(
    (pin: Pin) => {
      const key = pinColumn(pin);
      dispatch({
        type: 'setGroupBy',
        groupBy: def.groupBy.includes(key) ? def.groupBy.filter((g) => g !== key) : [...def.groupBy, key],
      });
    },
    [dispatch, def.groupBy],
  );

  // A header dropped on another header moves the column there. A drop on the
  // Group section is handled by its owner; this one ignores it.
  const reorder = useMemo<DndHandler>(
    () => ({
      onDragEnd: (e) => {
        const item = dragItemOf(e);
        const over = e.over?.data.current as { kind?: string; field?: string } | undefined;
        if (item?.type !== 'column-header' || over?.kind !== 'column-slot' || !over.field || over.field === item.field) return;
        const from = def.columns.findIndex((c) => c.name === item.field);
        const to = def.columns.findIndex((c) => c.name === over.field);
        if (from !== -1 && to !== -1) dispatch({ type: 'moveColumn', from, to });
      },
    }),
    [def.columns, dispatch],
  );
  useDndHandler('column-header', reorder);

  const fixedNames = useMemo(() => new Set(def.columns.filter((c) => c.width !== undefined).map((c) => c.name)), [def.columns]);
  const { template, minWidth } = gridTemplate(
    table.columns.map((column) => ({
      column,
      fixed: fixedNames.has(column.name) || column.isResizing || contentWidth(entity, column.name) !== null,
      weight: defaultWidth(column.name),
    })),
    lead,
  );
  // The rail: the name takes the room left by the checkbox track (which holds the status mark) and the pins.
  const railPinTracks = railPinList.map((p) => ` ${railPinWidth(p)}px`).join('');
  const railTracks =
    entity === 'Resource'
      ? 'minmax(0, 1fr) minmax(0, 1fr) 28px'
      : entity === 'Unit'
        ? 'fit-content(55%) minmax(0, 1fr)'
        : `minmax(0, 1fr)${railPinTracks}`;
  const gridStyle = { '--vx-grid': rail ? `${lead ? `${lead}px ` : ''}${railTracks}` : template } as CSSProperties;
  const allPicked = rows.length > 0 && selection.count === rows.length;
  // A Spaces table shows a row's checkbox on hover and focus, and every checkbox once one is ticked.
  const quietPicks = entity === 'Space' && !rail && pickable && selection.count === 0;
  // The rows a group's checkbox picks: those drawn. With Fold up to date on, the Variants behind a closed
  // fold are not drawn, so they are left out; a group that shows only its fold picks them all.
  const pickRowsOf = useCallback(
    (node: GroupNode<EntityRow>): readonly EntityRow[] => {
      if (!foldOn) return node.rows;
      const out: EntityRow[] = [];
      const walk = (n: GroupNode<EntityRow>) => {
        if (n.children.length) return n.children.forEach(walk);
        const quiet = n.rows.filter(isQuietRow).length;
        out.push(...(quiet < 2 || openQuiet.has(quietKey(n.key)) ? n.rows : n.rows.filter((r) => !isQuietRow(r))));
      };
      walk(node);
      return out.length ? out : node.rows;
    },
    [foldOn, openQuiet],
  );
  // A group's checkbox: all of its rows picked, some, or none; a click picks them all, or takes them all out.
  const pickStateOf = useCallback(
    (node: GroupNode<EntityRow>): 'all' | 'some' | 'none' => {
      const own = pickRowsOf(node);
      let n = 0;
      for (const r of own) if (selection.picked.has(rowId(r))) n += 1;
      return n === 0 ? 'none' : n === own.length ? 'all' : 'some';
    },
    [selection.picked, rowId, pickRowsOf],
  );
  const { pickMany, unpickMany } = selection;
  const onPickGroup = useCallback(
    (node: GroupNode<EntityRow>) => {
      const ids = pickRowsOf(node).map(rowId);
      if (pickStateOf(node) === 'all') unpickMany(ids);
      else pickMany(ids);
    },
    [rowId, pickRowsOf, pickStateOf, pickMany, unpickMany],
  );
  const pickCountOf = useCallback((node: GroupNode<EntityRow>) => pickRowsOf(node).length, [pickRowsOf]);
  const pickAll = (
    <Box role='columnheader' sx={{ display: 'grid', placeItems: 'center' }}>
      <Checkbox
        size='small'
        checked={allPicked}
        indeterminate={selection.count > 0 && !allPicked}
        disabled={rows.length === 0}
        onChange={allPicked ? selection.unselectShown : selection.selectShown}
        inputProps={{ 'aria-label': `Select all ${rows.length} ${entity === 'Space' ? (rows.length === 1 ? 'Space' : 'Spaces') : rows.length === 1 ? 'Unit' : 'Units'}` }}
        data-testid='vx-pick-all'
        className='vx-pick'
        sx={PICK_SX}
      />
    </Box>
  );
  const virtualItems = virtualizer.getVirtualItems();

  let body;
  if (universe.isLoading) {
    body = (
      <Box data-testid='vx-loading-rows'>
        {Array.from({ length: 10 }, (_, i) => (
          <Box key={i} sx={{ height: rowHeight, px: 1.5, display: 'flex', alignItems: 'center', borderBottom: 1, borderColor: 'grey.200' }}>
            <Skeleton variant='text' width={`${40 + ((i * 17) % 45)}%`} />
          </Box>
        ))}
      </Box>
    );
  } else if (universe.isError) {
    body = (
      <Alert severity='error' sx={{ m: 2 }} action={<Button size='small' onClick={universe.refetch}>Retry</Button>}>
        The {NOUN[entity]} could not be loaded.
      </Alert>
    );
  } else if (items.length === 0) {
    body = (
      <Box sx={{ py: 8, textAlign: 'center' }} data-testid='vx-empty'>
        <Typography variant='h3'>No {NOUN[entity]} match</Typography>
        <Typography variant='body2' color='text.secondary' sx={{ mt: 0.5 }}>
          {derived.total ? 'Turn off a filter, or press ⌘Z to undo the last change.' : `There are no ${NOUN[entity]} yet.`}
        </Typography>
      </Box>
    );
  } else {
    body = (
      <Box role='rowgroup' sx={{ position: 'relative', height: virtualizer.getTotalSize() }}>
        {virtualItems.map((v) => {
          const item = items[v.index];
          return (
            <Box
              key={v.key}
              data-index={v.index}
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: v.size, transform: `translateY(${v.start}px)` }}
            >
              {item.type === 'group' ? (
                <GroupHeaderRow
                  compact={rail}
                  lead={lead}
                  entity={entity}
                  node={item.node}
                  collapsed={collapsed.has(item.node.key)}
                  rowIndex={v.index + 2}
                  onToggle={toggleGroup}
                  onPeek={openPeekForGroup}
                  onValue={onGroupValue}
                  pickState={pickable ? pickStateOf(item.node) : undefined}
                  pickCount={pickable ? pickCountOf(item.node) : undefined}
                  onPickGroup={pickable ? onPickGroup : undefined}
                  fieldName={fieldNameOf(item.node.field)}
                />
              ) : item.type === 'quiet' ? (
                <QuietRow
                  foldKey={item.key}
                  count={item.rows.length}
                  open={item.open}
                  lead={lead}
                  rowIndex={v.index + 2}
                  onToggle={toggleQuiet}
                />
              ) : (
                <TableRow
                  entity={entity}
                  row={item.row}
                  rowId={rowId(item.row)}
                  columns={columnNames}
                  missingServer={universe.rowsWithoutServerColumns.has(rowId(item.row))}
                  serverColumns={serverColumns}
                  selected={selectedId === rowId(item.row)}
                  rowIndex={v.index + 2}
                  actions={actions}
                  onOpen={onOpen}
                  onOpenRow={onOpenRow}
                  pickable={pickable}
                  picked={selection.picked.has(rowId(item.row))}
                  letter={selection.letters.get(rowId(item.row)) ?? ''}
                  onPick={onPick}
                  rail={rail}
                  pins={pinById}
                  pinValues={pinValues}
                  onShowPin={onShowPin}
                  variantNames={variantNames}
                />
              )}
            </Box>
          );
        })}
      </Box>
    );
  }

  return (
    <Box
      ref={scrollRef}
      role='table'
      aria-label={rail ? 'Results, beside the open row' : 'Results'}
      aria-rowcount={items.length + 1}
      data-testid='vx-table'
      data-quiet-picks={quietPicks || undefined}
      style={gridStyle}
      sx={{
        flex: 1,
        minHeight: 0,
        overflow: 'auto',
        position: 'relative',
        overscrollBehavior: 'contain',
        // Hidden from sight only, so each checkbox keeps its name for assistive technology.
        ...(quietPicks && {
          '& .vx-pick': { opacity: 0 },
          '& [role="row"]:hover .vx-pick, & [role="row"]:focus-within .vx-pick': { opacity: 1 },
        }),
      }}
    >
      <Box sx={{ minWidth: rail ? 0 : minWidth, width: '100%' }}>
        {!rail && (
        <Box
          ref={headerRef}
          role='row'
          aria-rowindex={1}
          sx={{
            position: 'sticky',
            top: 0,
            zIndex: 3,
            display: 'grid',
            gridTemplateColumns: 'var(--vx-grid)',
            height: HEADER_HEIGHT,
            bgcolor: 'background.default',
            borderBottom: 1,
            borderColor: 'divider',
            userSelect: table.isResizing ? 'none' : undefined,
          }}
        >
          {pickable && pickAll}
          <SortableContext items={columnNames} strategy={horizontalListSortingStrategy}>
            {table.columns.map((c) => {
              const pinId = pinIdOfColumn(c.name);
              const pin = pinId ? pinById.get(pinId) : undefined;
              if (pin)
                return (
                  <PinHeader
                    key={c.name}
                    pin={pin}
                    spreadOf={spreadOf}
                    onShow={onShowPin}
                    onFilter={onPinFilter}
                    grouped={def.groupBy.includes(pinColumn(pin))}
                    onGroup={onPinGroup}
                    onUnpin={onUnpin}
                  />
                );
              const field = fieldById(entity, c.name);
              return (
                <HeaderCell
                  key={c.name}
                  entity={entity}
                  name={c.name}
                  label={variantNames && isPrimaryField(entity, c.name) ? 'Variant' : headerLabel(entity, c.name)}
                  def={def}
                  visible={columnNames}
                  known={!!field}
                  filterable={!!field?.where}
                  isResizing={c.isResizing}
                  width={c.width}
                  onResizeStart={c.onResizeStart}
                  onNudge={(delta) => table.nudge(c.name, delta)}
                  onNudgeEnd={() => table.commitNudge(c.name)}
                  dispatch={dispatch}
                  onFilter={onFilter}
                />
              );
            })}
          </SortableContext>
          <Box role='columnheader' sx={{ display: 'grid', placeItems: 'center', color: 'text.disabled' }}>
            <AddColumnButton
              entity={entity}
              visible={def.columns.map((c) => c.name)}
              labelKeys={labelKeys}
              viewColumns={hiddenViewColumns}
              onAdd={(name) => {
                // A column the table left out is in the view already: sized, it always shows.
                if (name === autoHidden) return dispatch({ type: 'resizeColumn', name, width: defaultWidth(name) });
                const source = savedSources.get(name);
                dispatch({ type: 'setColumns', columns: [...def.columns, source ? { name, source } : { name }] });
              }}
            />
          </Box>
        </Box>
        )}
        {railHead && (
          <Box
            role='row'
            data-testid='vx-rail-pin-head'
            sx={{
              position: 'sticky',
              top: 0,
              zIndex: 3,
              display: 'grid',
              gridTemplateColumns: 'var(--vx-grid)',
              height: RAIL_HEAD_HEIGHT,
              bgcolor: 'background.default',
              borderBottom: 1,
              borderColor: 'divider',
            }}
          >
            {pickable && pickAll}
            <Box role='columnheader' sx={{ display: 'flex', alignItems: 'center', px: 1, fontSize: 12, fontWeight: 600, color: 'text.secondary' }}>
              {headerLabel(entity, PRIMARY_FIELD[entity])}
            </Box>
            {railPinList.map((pin) => (
              <PinHeader
                key={pin.id}
                pin={pin}
                compact
                spreadOf={spreadOf}
                onShow={onShowPin}
                onFilter={onPinFilter}
                grouped={def.groupBy.includes(pinColumn(pin))}
                onGroup={onPinGroup}
                onUnpin={onUnpin}
              />
            ))}
          </Box>
        )}
        {!universe.isLoading && !universe.isError && (
          <PinnedGroupHeaders
            scrollRef={scrollRef}
            items={items}
            spans={spans}
            top={headTop}
            entity={entity}
            collapsed={collapsed}
            onToggle={toggleGroup}
            onPeek={openPeekForGroup}
            onValue={onGroupValue}
            lead={lead}
            compact={rail}
            pickStateOf={pickable ? pickStateOf : undefined}
            pickCountOf={pickable ? pickCountOf : undefined}
            onPickGroup={pickable ? onPickGroup : undefined}
            fieldNameOf={fieldNameOf}
          />
        )}
        {body}
      </Box>
    </Box>
  );
}
