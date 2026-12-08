// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import type { EntityRow } from '../model/fields';
import type { EntityKind, LensSpec } from '../model/types';

/**
 * Calls one part of the page makes into a part that another part provides. Each
 * slot starts as a no-op; the component that provides the feature registers the
 * real function with `useRegisterSlot` while it is mounted. A cell can ask for its popover, or a group
 * count for a peek, before (or without) the popover existing.
 */

/** A click on a value in a cell or a card: the popover with Only this / Exclude / Group by / Sort. */
export interface CellPopoverRequest {
  entity: EntityKind;
  /** The field id of the column the value is in. */
  field: string;
  /** The value as text; null for an empty cell. */
  value: string | null;
  rowId: string;
  anchorEl: HTMLElement;
  /** ⇧-click: add the value to the current selection instead of starting a new one. */
  additive: boolean;
}

/** A click on a count: a peek at the part of the current view it stands for. */
export interface PeekRequest {
  anchorEl: HTMLElement;
  title: string;
  /** The group path as field lenses; a value of '' is the empty group. */
  lenses: LensSpec[];
  /** The group levels below that part, kept when it is pinned as a draft. */
  groupBy: string[];
  /** The ids of exactly the rows the peek is about, as the layout shows them; absent: the peek works them out from `lenses`. */
  rowIds?: readonly string[];
}

/** A chip flying from where a filter was made to the lens row that now holds it. */
export interface FlyInRequest {
  from: DOMRect;
  label: string;
  lensId: string;
}

export interface ExplorerSlots {
  /** Focus the add-lens input now. Returns false when it is not on screen. */
  focusAddLens: () => boolean;
  openCellPopover: (request: CellPopoverRequest) => void;
  /** Close the cell popover, if one is open. */
  closeCellPopover: () => void;
  openPeek: (request: PeekRequest) => void;
  /** Close the peek, if one is open. */
  closePeek: () => void;
  flyIn: (request: FlyInRequest) => void;
  /** Open the view switcher (⌘P); while none is registered, the "N more" menu stands in. */
  openSwitcher: (anchor?: HTMLElement) => void;
  /** Open a row in the row drawer (from any layout); ⌘/Ctrl-click layouts open its detail page themselves. */
  openRow: (row: EntityRow) => void;
  /** Start a lens on a field with no values yet, its editor open: the header menu's "Filter on <column>…". */
  startLens: (request: { field: string; anchorEl?: HTMLElement }) => void;
  /** Switch the column to text mode, selecting one lens's conjunct when given. */
  openTextMode: (request?: { selectLensId?: string }) => void;
  /**
   * With a row open in the Table layout: the whole table (the panel folds to a strip), or the rail
   * and the panel again. False when no row is open there, so `t` keeps its own meaning.
   */
  toggleRailTable: () => boolean;
  /** With a Variant open in the panel: fold its lineage map to one line, or show it whole. False otherwise. */
  toggleLineageMap: () => boolean;
  /** Open the filter column, or fold it: the View menu's item and the chips' "+N more". */
  toggleFilterColumn: () => void;
  /** Open one lens's editor under `anchorEl` (a toolbar chip), or close it when it is already open there. */
  openLensEditor: (request: { lensId: string; anchorEl: HTMLElement }) => void;
}

export type SlotName = keyof ExplorerSlots;

export const NOOP_SLOTS: ExplorerSlots = {
  focusAddLens: () => false,
  openCellPopover: () => undefined,
  closeCellPopover: () => undefined,
  openPeek: () => undefined,
  closePeek: () => undefined,
  flyIn: () => undefined,
  openSwitcher: () => undefined,
  openTextMode: () => undefined,
  startLens: () => undefined,
  openRow: () => undefined,
  toggleRailTable: () => false,
  toggleLineageMap: () => false,
  toggleFilterColumn: () => undefined,
  openLensEditor: () => undefined,
};
