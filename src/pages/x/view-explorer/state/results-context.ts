// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import { createContext, useContext } from 'react';

import type { DerivedRows } from '../queries/useDerivedRows';
import type { PinValues } from '../queries/usePinValues';
import type { UniverseResult } from '../queries/useUniverseRows';
import type { SavedView } from '../queries/useViews';
import type { EntityRow } from '../model/fields';
import type { GroupLevel } from '../model/grouping';
import type { Lens, ViewDef } from '../model/types';

export interface ResultsValue {
  /** The active view as shown: its work with the preview lenses added. */
  def: ViewDef;
  saved: SavedView | undefined;
  universe: UniverseResult;
  derived: DerivedRows;
  /** Lenses shown as if added (a suggestion under the pointer); never part of the tab, never a draft. */
  preview: readonly Lens[];
  setPreview: (lenses: readonly Lens[]) => void;
  /**
   * A row is open in the Table layout, so the table is drawn as a rail beside the panel. The lens
   * column folds while it is, as on a narrow screen, so the panel has the room.
   */
  railOpen: boolean;
  setRailOpen: (open: boolean) => void;
  /** The filter column is open (docked or floating). The toolbar shows the filters as chips only while it is shut. */
  filterColumnOpen: boolean;
  setFilterColumnOpen: (open: boolean) => void;
  /** The values of the view's pinned fields, per Space (a Spaces view). */
  pinValues: PinValues;
  /** A group level for each pinned field, by its group key (`vx:pin:<id>`): its value in each Variant. */
  pinLevels: ReadonlyMap<string, GroupLevel<EntityRow>>;
}

export const ResultsContext = createContext<ResultsValue | null>(null);

/** The active view's shown rows (sorted), counts and match sets, preview lenses included. */
export function useDerived(): DerivedRows {
  return useResults().derived;
}

export function useResults(): ResultsValue {
  const ctx = useContext(ResultsContext);
  if (!ctx) throw new Error('useResults must be used inside ResultsProvider');
  return ctx;
}
