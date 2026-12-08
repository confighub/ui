// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import { type ReactNode, useMemo, useState } from 'react';

import type { EntityRow } from '../model/fields';
import type { GroupLevel } from '../model/grouping';
import { isActiveFilter, pinColumn, pinFilterKey, pinFilterPasses } from '../model/pins';
import { useDerivedRows } from '../queries/useDerivedRows';
import { usePinValues } from '../queries/usePinValues';
import { type ServerMatchSets, useServerMatchSets } from '../queries/useServerMatchSets';
import { rowIdOf, useUniverseRows } from '../queries/useUniverseRows';
import type { Lens, ViewDef } from '../model/types';
import { useExplorerContext } from './context';
import { ResultsContext, type ResultsValue } from './results-context';
import { useActiveTab } from './useExplorer';

/**
 * The active tab's rows and counts, computed once for the whole page: the
 * lens column, the results and the toolbar all read the same numbers.
 *
 * Preview lenses (a suggestion under the pointer or the arrow keys) are shown
 * as if added, but they live here, not in the tab: previewing never makes a
 * draft.
 */

export function ResultsProvider({ children }: { children: ReactNode }) {
  const tab = useActiveTab();
  const { viewsById } = useExplorerContext();
  const [preview, setPreview] = useState<readonly Lens[]>([]);
  const [railOpen, setRailOpen] = useState(false);
  const [filterColumnOpen, setFilterColumnOpen] = useState(false);
  const saved = tab.viewId ? viewsById.get(tab.viewId) : undefined;

  const shown = useMemo<ViewDef>(
    () => (preview.length ? { ...tab.work, lenses: [...tab.work.lenses, ...preview] } : tab.work),
    [tab.work, preview],
  );
  const universe = useUniverseRows(shown, saved);
  const serverMatches = useServerMatchSets(shown);
  // Clearing the preview whenever the tab changes keeps a suggestion from one view off another.
  const [previewTab, setPreviewTab] = useState(tab.id);
  if (previewTab !== tab.id) {
    setPreviewTab(tab.id);
    if (preview.length) setPreview([]);
  }
  const pinValues = usePinValues(shown, universe.rows);
  // A pinned field's filter runs here, on the values the pin reads, as one more match set beside the
  // server's: the rows and every count follow it. Until the values are read it is not known (null),
  // so it filters nothing and the counts say they are partial; if they cannot be read, it passes none.
  const matchSets = useMemo<ServerMatchSets>(() => {
    const filtered = (shown.entity === 'Space' ? (shown.fieldPins ?? []) : []).filter((p) => isActiveFilter(p.filter));
    if (filtered.length === 0) return serverMatches;
    const out = new Map(serverMatches);
    for (const pin of filtered) {
      const values = pinValues.byPin.get(pin.id);
      // Values that could not be read pass nothing: the rows must not look filtered when they are not.
      if (pinValues.error) {
        out.set(pinFilterKey(pin.id), new Set());
        continue;
      }
      if (pinValues.loading || !values) {
        out.set(pinFilterKey(pin.id), null);
        continue;
      }
      // A Variant whose value is still being read stays, with a placeholder in its cell, until it is known.
      const set = new Set<string>();
      for (const row of universe.rows) {
        const id = rowIdOf('Space', row);
        if (pinValues.pending.has(id) || pinFilterPasses(pin.filter!, values.get(id))) set.add(id);
      }
      out.set(pinFilterKey(pin.id), set);
    }
    return out;
  }, [shown.entity, shown.fieldPins, serverMatches, pinValues, universe.rows]);
  const derived = useDerivedRows(universe, shown, matchSets);
  // A pinned field as a group level: each Variant's value of it. A Space of another Component, or
  // one without the field, goes to the empty group; until the values are read, so does every row.
  const pinLevels = useMemo(() => {
    const out = new Map<string, GroupLevel<EntityRow>>();
    if (shown.entity !== 'Space') return out;
    for (const pin of shown.fieldPins ?? []) {
      const values = pinValues.byPin.get(pin.id);
      out.set(pinColumn(pin), {
        field: pinColumn(pin),
        value: (row) => values?.get(rowIdOf('Space', row))?.value ?? null,
      });
    }
    return out;
  }, [shown.entity, shown.fieldPins, pinValues]);

  const value = useMemo<ResultsValue>(
    () => ({ def: shown, saved, universe, derived, preview, setPreview, railOpen, setRailOpen, filterColumnOpen, setFilterColumnOpen, pinValues, pinLevels }),
    [shown, saved, universe, derived, preview, railOpen, filterColumnOpen, pinValues, pinLevels],
  );
  return <ResultsContext.Provider value={value}>{children}</ResultsContext.Provider>;
}
