// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import { useCallback, useEffect, useMemo } from 'react';

import type { ExtendedUnitRead } from '@confighub/rtk-query';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';

import { CompareColumnDnd } from '@/pages/x/apps/compare/CompareColumnDnd';
import { ComponentCompareSection, type CompareUnit } from '@/pages/x/apps/compare/ComponentCompareSection';
import { CompareLayout, PAGE_LAYOUT } from '@/pages/x/apps/compare/compareLayout';
import { CompareVocabulary, SPACE_VOCABULARY, UNIT_VOCABULARY } from '@/pages/x/apps/compare/compareVocabulary';

import { type CompareEntity, MAX_COMPARE_SLOTS } from '../model/compare';
import { useEscLayer, useExplorerContext } from '../state/context';
import { useResults } from '../state/results-context';
import { useActiveTab } from '../state/useExplorer';
import { useCopyLink } from '../tabs/useCopyLink';
import { variantName } from '../variant-panel/lineage';
import { type SlotFace, unitFace } from './columns';
import { useCompare } from './compare-context';
import { CompareRail } from './CompareRail';
import { suggestForEmptySlot } from './suggest';
import { idOf } from './unit-row';
import { type SlotRequest, UnitSlots } from './UnitSlots';
import { usePickerSuggestions } from './usePickerSections';
import { useCompareSpaces } from './useCompareSpaces';
import { useCompareUnits } from './useCompareUnits';

/**
 * Compare mode: the results area shows the compared Units side by side, in
 * the grid the Components view uses, with the slots above it and the view's
 * rows as a rail of names beside it. The table stays mounted and hidden
 * behind (ResultsPane), so "Back to table" and Esc return to the same
 * scroll, folds, selection and open row.
 *
 * A Spaces view compares Spaces the same way: a column per Space (named by
 * its Variant), a row per Unit slug. The picker lists Units only, so there
 * the rail is the way to add a Space.
 *
 * Read-only: nothing here changes a Unit.
 *
 * The grid shows only while two rows or more can be read; one gets the
 * state that offers a second, and a row that could not be read gets its
 * error, never a verdict ("0 differences") over the rows that are left.
 *
 * A window narrower than 1100px has no rail; the slots alone hold the
 * comparison there.
 */

const WIDE_QUERY = '(min-width:1100px)';
/** Below this the rail gives the grid 40px more. */
const ROOMY_QUERY = '(min-width:1600px)';
const RAIL_WIDTH = { roomy: 272, narrow: 232 } as const;
const NO_IDS: readonly string[] = [];

/** "alpha in prod", for a Unit the button and the empty slot name. */
const unitName = (row: ExtendedUnitRead) => `${row.Unit?.Slug ?? ''} in ${row.Space?.Slug ?? ''}`;

/** "temporal-frontend in 2 Spaces", "3 Units in checkout-prod", "2 slugs in 2 Spaces". */
function crumbFor(rows: readonly ExtendedUnitRead[]): string {
  const slugs = new Set(rows.map((r) => r.Unit?.Slug ?? ''));
  const spaces = new Set(rows.map((r) => r.Space?.Slug ?? ''));
  const spaceCount = `${spaces.size} ${spaces.size === 1 ? 'Space' : 'Spaces'}`;
  if (rows.length === 1) return `${rows[0].Unit?.Slug ?? ''} in ${rows[0].Space?.Slug ?? ''}`;
  if (slugs.size === 1) return `${[...slugs][0]} in ${spaceCount}`;
  if (spaces.size === 1) return `${rows.length} Units in ${[...spaces][0]}`;
  return `${slugs.size} slugs in ${spaceCount}`;
}

/** What the surface draws, for Units or for Spaces. */
interface Compared {
  /** The ids found, in slot order. */
  resolvedIds: readonly string[];
  faces: ReadonlyMap<string, SlotFace>;
  crumb: string;
  units: readonly CompareUnit[];
  labels: ReadonlyMap<string, string>;
  mismatch: boolean;
  unresolved: readonly string[];
  loading: boolean;
  failed: boolean;
  /** How each row whose configuration could not be read is named in a sentence. */
  unread: readonly string[];
  retryUnread: () => void;
  /** The rows the grid can show: read, or still being read. */
  readable: number;
  /** The rows the grid shows hold no Units. */
  empty: boolean;
}

const COPY = {
  Unit: {
    mismatch: 'These Units have different resources. Only matching documents line up.',
    oneHint: (wide: boolean) =>
      wide
        ? 'Choose one from the list of Units on the left, or from the empty slot above.'
        : 'Choose one from the empty slot above, or widen the window to see the list of Units.',
  },
  Space: {
    mismatch: 'These Spaces are not Variants of one Component. Only Units with the same slug line up.',
    oneHint: (wide: boolean) =>
      wide ? 'Choose one from the list of Spaces on the left.' : 'Widen the window to see the list of Spaces, or go back to the table and pick one there.',
  },
} as const;

export function CompareView() {
  const { def, universe } = useResults();
  const { toast } = useExplorerContext();
  const tab = useActiveTab();
  const copyLink = useCopyLink();
  const { ids, setIds, add, exit, openPicker, pickerSource, pickerSlot } = useCompare();
  const wide = useMediaQuery(WIDE_QUERY, { noSsr: true });
  const railWidth = useMediaQuery(ROOMY_QUERY, { noSsr: true }) ? RAIL_WIDTH.roomy : RAIL_WIDTH.narrow;
  const noun: CompareEntity = def.entity === 'Space' ? 'Space' : 'Unit';
  const nouns = `${noun}s`;
  const isUnits = noun === 'Unit';
  // Both are called on every render; the one for the other entity reads nothing.
  const unitSet = useCompareUnits(isUnits ? ids : NO_IDS);
  const spaceSet = useCompareSpaces(isUnits ? NO_IDS : ids);

  const unitRows = unitSet.rows;
  const unitFaces = useMemo(() => new Map(unitRows.map((r) => [idOf(r), unitFace(r)])), [unitRows]);
  const compared: Compared = isUnits
    ? {
        ...unitSet,
        faces: unitFaces,
        crumb: unitRows.length ? crumbFor(unitRows) : '',
        unread: unitSet.unread.map(unitName),
        readable: unitSet.units[0]?.columns.length ?? 0,
        empty: false,
      }
    : { ...spaceSet, unread: spaceSet.unread.map(variantName) };
  const { resolvedIds, faces, crumb, units, labels, mismatch, unresolved, loading, failed, unread, retryUnread, readable, empty } = compared;

  useEscLayer(true, exit);

  // A row deleted, or no longer visible, leaves the comparison once the rows have loaded: one change, one message.
  const unresolvedKey = unresolved.join(',');
  useEffect(() => {
    if (!unresolvedKey) return;
    const gone = unresolvedKey.split(',');
    setIds(ids.filter((id) => !gone.includes(id)));
    toast({
      message:
        gone.length === 1
          ? `1 ${noun} is no longer available and was removed from the comparison.`
          : `${gone.length} ${nouns} are no longer available and were removed from the comparison.`,
      severity: 'warning',
    });
    // Run once per set of missing rows; ids is read as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unresolvedKey]);

  // What the empty slot suggests: the first free Unit the picker offers for slot A, from the same sections.
  const slotA = isUnits ? unitRows[0] : undefined;
  const sections = usePickerSuggestions(slotA, ids);
  const suggestion = useMemo(() => {
    if (!slotA || ids.length >= MAX_COMPARE_SLOTS) return undefined;
    const option = suggestForEmptySlot(sections);
    if (!option) return undefined;
    const { Unit: unit, Space: space } = option.row;
    const label = unit?.Slug === slotA.Unit?.Slug ? (space?.Slug ?? '') : `${unit?.Slug ?? ''} · ${space?.Slug ?? ''}`;
    return { row: option.row, label };
  }, [slotA, ids.length, sections]);

  const onRequestPicker = useCallback(
    ({ slot, anchor }: SlotRequest) => openPicker(slot === 'add' ? { kind: 'add', anchor } : { kind: 'replace', index: slot, anchor }),
    [openPicker],
  );

  const onReorder = useCallback((next: string[]) => setIds(next), [setIds]);
  const onRemove = useCallback((id: string) => setIds(ids.filter((x) => x !== id)), [ids, setIds]);

  // Focus moves to the comparison when it opens, so Tab and the screen reader start there.
  const focusOnOpen = useCallback((el: HTMLElement | null) => el?.focus({ preventScroll: true }), []);

  const count = ids.length;
  const first = faces.get(resolvedIds[0]);
  return (
    <Box
      data-testid='vx-compare'
      sx={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: 'grid',
        gridTemplateColumns: wide ? `${railWidth}px minmax(0, 1fr)` : 'minmax(0, 1fr)',
        bgcolor: 'background.paper',
      }}
    >
      {wide && <CompareRail width={railWidth} ids={ids} onAdd={add} onRemove={onRemove} onBack={exit} />}
      <Box
        component='section'
        ref={focusOnOpen}
        tabIndex={-1}
        aria-label={`Compare ${nouns}`}
        data-testid='vx-compare-region'
        sx={{ minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', outline: 'none' }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2, py: 1.25, minHeight: 48, borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}>
          <Typography variant='h3' component='h2' sx={{ whiteSpace: 'nowrap' }} data-testid='vx-compare-title'>
            {count >= 2 ? `Compare ${count} ${nouns}` : `Compare ${nouns}`}
          </Typography>
          {resolvedIds.length > 0 && (
            <Typography variant='body2' color='text.secondary' noWrap sx={{ minWidth: 0 }} data-testid='vx-compare-crumb'>
              · {crumb}
            </Typography>
          )}
          <Box sx={{ flex: 1 }} />
          <Button
            size='small'
            color='inherit'
            onClick={() => void copyLink(tab)}
            // Filled on hover and keyboard focus only: a click leaves focus here, and a fill would stay with it.
            sx={{ color: 'text.secondary', flexShrink: 0, bgcolor: 'transparent', '&:hover, &.Mui-focusVisible': { bgcolor: 'grey.100' } }}
            data-testid='vx-compare-copy-link'
          >
            Copy link
          </Button>
          <Button size='small' variant='outlined' color='inherit' startIcon={<ArrowBackIcon />} onClick={exit} sx={{ flexShrink: 0 }} data-testid='vx-compare-back'>
            Back to table
          </Button>
        </Box>

        {failed && (
          <Alert severity='error' sx={{ mx: 2, mt: 1.5 }} action={<Button size='small' onClick={universe.refetch}>Retry</Button>}>
            {resolvedIds.length
              ? `The ${nouns} could not be refreshed. The comparison shows them as they were last read.`
              : `The ${nouns} could not be loaded, so the comparison cannot be shown.`}
          </Alert>
        )}

        <CompareColumnDnd order={resolvedIds} labels={labels} onReorder={onReorder}>
          <UnitSlots
            noun={noun}
            ids={ids}
            faces={faces}
            loading={loading}
            suggestion={suggestion?.label}
            emptyHint={isUnits ? undefined : wide ? 'Add a Space from the list' : 'Pick more in the table'}
            onChange={setIds}
            onRequestPicker={isUnits ? onRequestPicker : undefined}
            openSlot={pickerSlot}
          />
          {unread.length > 0 && (
            <Alert
              severity='error'
              sx={{ mx: 2, mt: 1.5, flexShrink: 0 }}
              data-testid='vx-compare-unread'
              action={
                <Button size='small' onClick={retryUnread}>
                  Retry
                </Button>
              }
            >
              {unread.length === 1
                ? `The configuration of ${unread[0]} could not be read, so it is left out of the grid.`
                : `The configuration of ${unread.length} ${nouns} could not be read, so they are left out of the grid.`}
            </Alert>
          )}
          {mismatch && (
            <Alert severity='warning' sx={{ mx: 2, mt: 1.5, mb: 0.5, py: 0, flexShrink: 0 }} data-testid='vx-compare-mismatch'>
              {COPY[noun].mismatch}
            </Alert>
          )}
          {loading ? (
            <Box sx={{ px: 2, py: 1.5 }} aria-busy='true' data-testid='vx-compare-loading'>
              {[62, 48, 70, 40].map((w) => (
                <Skeleton key={w} variant='text' width={`${w}%`} />
              ))}
            </Box>
          ) : readable >= 2 && empty ? (
            <Box sx={{ px: 2, py: 6, textAlign: 'center' }} data-testid='vx-compare-empty'>
              <Typography variant='h3'>These Spaces hold no Units</Typography>
            </Box>
          ) : readable >= 2 ? (
            <CompareVocabulary.Provider value={isUnits ? UNIT_VOCABULARY : SPACE_VOCABULARY}>
              <CompareLayout.Provider value={PAGE_LAYOUT}>
                <ComponentCompareSection units={units} deploymentCount={readable} showUnitHeader={!isUnits} />
              </CompareLayout.Provider>
            </CompareVocabulary.Provider>
          ) : resolvedIds.length === 1 && first ? (
            <Box sx={{ px: 2, py: 6, textAlign: 'center' }} data-testid='vx-compare-one'>
              <Typography variant='h3'>
                Pick a second {noun} to compare with {first.label}
              </Typography>
              <Typography variant='body2' color='text.secondary' sx={{ mt: 0.5 }}>
                {COPY[noun].oneHint(wide)}
              </Typography>
              {isUnits && (
                <Stack direction='row' spacing={1} justifyContent='center' sx={{ mt: 1.5 }}>
                  {suggestion && (
                    <Button
                      variant='contained'
                      size='small'
                      onClick={() => add(idOf(suggestion.row), suggestion.row.Unit?.Slug ?? '')}
                      data-testid='vx-compare-suggested'
                    >
                      Compare with {unitName(suggestion.row)}
                    </Button>
                  )}
                  <Button
                    variant='outlined'
                    color='inherit'
                    size='small'
                    aria-haspopup='dialog'
                    aria-expanded={pickerSource === 'one-unit'}
                    onClick={(e) => openPicker({ kind: 'add', anchor: e.currentTarget, source: 'one-unit' })}
                    data-testid='vx-compare-choose'
                    sx={{
                      // Pressed while its picker is open.
                      '&[aria-expanded="true"], &[aria-expanded="true"]:hover': {
                        bgcolor: 'primary.light',
                        color: 'primary.dark',
                        borderColor: 'primary.main',
                      },
                    }}
                  >
                    Choose another Unit…
                  </Button>
                </Stack>
              )}
            </Box>
          ) : null}
        </CompareColumnDnd>
      </Box>
    </Box>
  );
}
