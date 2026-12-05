// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import {
  type MutableRefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { usePolling } from '@/hooks/usePolling';
import { AppComponentView } from '@/pages/x/apps/AppComponentView';
import type { PaneField, PaneSummaryApi } from '@/pages/x/apps/ComponentSidePane';
import { ChromePeek } from '@/pages/x/apps/PaneChrome';
import { useListComponentSpacesQuery } from '@/pages/x/apps/componentSpacesApi';
import { roundIconButtonSx } from '@/pages/x/apps/paneChromeStyles';
import { COMPONENT_SPACE_SELECT } from '@/pages/x/apps/useComponentSpaces';
import { getApiErrorMessage } from '@/utility/error-functions';
import { type ExtendedSpaceRead, useListAllTargetsQuery } from '@confighub/rtk-query';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';

import type { DetailLine, PinnedLine } from '../components/DetailsList';
import { type Pin, pinLabel, samePinField } from '../model/pins';
import type { PinValues } from '../queries/usePinValues';
import { LineageMap } from './LineageMap';
import { PinnedFields } from './PinnedFields';
import { type VariantCounts, VariantSummary } from './VariantSummary';
import { buildLineage, nodesOf } from './lineage';
import { type SheetPlace, capturePlace, restorePlace, revealField } from './place';

/** The Spaces of the open Component stay live as on the Components page, which polls them as often. */
const LIVE_POLL_INTERVAL_MS = 5_000;
/** Their counts (the map's marks) are the expensive summary; the Components page reads them as seldom. */
const SUMMARY_POLL_INTERVAL_MS = 60_000;
/** The Components page's Space fields, and the upstream the lineage map is drawn from. */
const VARIANT_SPACE_SELECT = `${COMPONENT_SPACE_SELECT},UpstreamSpaceID`;
/** After a move, the new Variant's list settles for this long before the place it shows is the reader's. */
const RESTORE_MS = 1_500;
/** Showing a pinned field tries for this long: the tab, the Unit and its parts mount in turn. */
const REVEAL_MS = 2_500;
const NO_SPACES: ExtendedSpaceRead[] = [];
const NO_DETAILS: readonly DetailLine[] = [];

/** A pinned field to show in Configuration; `seq` tells one request from the next. */
export interface PinReveal {
  pin: Pin;
  seq: number;
}
const NOOP = () => undefined;

interface Props {
  /** The open Space row; it is a Variant of a Component. */
  row: ExtendedSpaceRead;
  /** Open another Variant of the Component in the panel (the map, a link in the pane, Fix in origin). */
  onOpenSpace: (spaceId: string) => void;
  onClose: () => void;
  /** The lineage map is shown whole, or folded to one line (`m`). */
  lineageOpen: boolean;
  onToggleLineage: () => void;
  /** Set to a step along the map, for the panel's and the rail's ← and →. */
  stepRef: MutableRefObject<((delta: 1 | -1) => boolean) | null>;
  /** The view's pinned fields; a field's hover card pins it as a column, or unpins it. */
  fieldPins: readonly Pin[];
  onPin: (pin: Omit<Pin, 'id'>) => void;
  onUnpin: (pinId: string) => void;
  /** The pinned fields' values in every Variant of the view. */
  pinValues: PinValues;
  /** The row's details: the view's columns, then the other facts. */
  details: readonly DetailLine[] | undefined;
  /** Open the row above or below in the table, as ↑ and ↓ do; false when there is none. */
  onStep: (delta: 1 | -1) => boolean;
  /** Show this pinned field in Configuration (a click on its value, or Show in the config). */
  pinReveal?: PinReveal | null;
  /** The request was handled: the host clears it, so a panel mounted later does not act on it again. */
  onPinRevealDone?: (seq: number) => void;
}

/**
 * A Variant's panel: the Components view's pane for this Space, with its tabs (Summary,
 * Configuration, Releases, Readme, Gates, Settings), filling the row panel, and the Component's
 * lineage map under its title. The Summary and the top of Configuration show the view's pinned
 * fields for this Variant. The pane reads every Variant of the Component, as it does on the Components page:
 * Incoming and Fix in origin need them. Comparing is the table's (pick rows, Compare), not the pane's.
 *
 * Moving to another Variant (the rail, the map, ↑ ↓, ← →) keeps the tab, the scope, the open Units
 * and the place in Configuration: the line at the top is found again by Unit, resource and path.
 */
export function VariantPanel({
  row,
  onOpenSpace,
  onClose,
  lineageOpen,
  onToggleLineage,
  stepRef,
  fieldPins,
  onPin,
  onUnpin,
  pinValues,
  details,
  onStep,
  pinReveal = null,
  onPinRevealDone,
}: Props) {
  const spaceId = row.Space?.SpaceID ?? '';
  const componentId = row.Space?.ComponentID ?? '';
  const where = componentId ? `ComponentID = '${componentId}'` : undefined;
  const spacesQuery = useListComponentSpacesQuery(
    { select: VARIANT_SPACE_SELECT, where },
    { skip: !where },
  );
  usePolling(spacesQuery.refetch, LIVE_POLL_INTERVAL_MS);
  const summaryQuery = useListComponentSpacesQuery({ where, summary: true }, { skip: !where });
  usePolling(summaryQuery.refetch, SUMMARY_POLL_INTERVAL_MS);
  const targetsQuery = useListAllTargetsQuery({});
  const spaces = spacesQuery.data ?? NO_SPACES;
  const targets = useMemo(() => targetsQuery.data ?? [], [targetsQuery.data]);

  // The map's marks are the summary's counts; until it answers, the marks say their status is not read.
  const lineage = useMemo(() => {
    const counts = new Map((summaryQuery.data ?? []).map((s) => [s.Space?.SpaceID, s]));
    const merged = spaces.map((s) => {
      const c = counts.get(s.Space?.SpaceID);
      return c
        ? {
            ...s,
            GatedUnitCount: c.GatedUnitCount,
            UnreleasedUnitCount: c.UnreleasedUnitCount,
            UpgradableUnitCount: c.UpgradableUnitCount,
          }
        : s;
    });
    return buildLineage(nodesOf(merged));
  }, [spaces, summaryQuery.data]);

  // This Variant's status, as the map's marks read it; unknown until the summary answers.
  const counts = useMemo<VariantCounts | null>(() => {
    const s = summaryQuery.data?.find((x) => x.Space?.SpaceID === spaceId);
    if (!s) return null;
    return {
      units: s.TotalUnitCount ?? 0,
      gated: s.GatedUnitCount ?? 0,
      unreleased: s.UnreleasedUnitCount ?? 0,
      stale: s.UpgradableUnitCount ?? 0,
    };
  }, [summaryQuery.data, spaceId]);
  const here = lineage.byId.get(spaceId);
  const upstreamName = (here?.upstreamId && lineage.byId.get(here.upstreamId)?.name) || null;
  const downstream = useMemo(
    () => lineage.order.filter((n) => n.upstreamId === spaceId).length,
    [lineage, spaceId],
  );
  // The view's pins of this Component, with this Variant's value of each.
  const pinned = useMemo<PinnedLine[]>(
    () =>
      fieldPins
        .filter((p) => p.componentId === componentId)
        .map((pin) => ({
          pin,
          value: pinValues.byPin.get(pin.id)?.get(spaceId),
          loading: pinValues.loading || pinValues.pending.has(spaceId),
          failed: pinValues.error,
        })),
    [fieldPins, componentId, pinValues, spaceId],
  );
  // Show a pinned field in Configuration: open its Unit and scroll to it, as each step mounts.
  const revealTimer = useRef(0);
  const showField = useCallback(
    (pin: Pin) => {
      window.clearTimeout(revealTimer.current);
      // The reader's own move: the place kept from the last Variant gives way.
      settlingUntil.current = 0;
      const until = performance.now() + REVEAL_MS;
      const tick = () => {
        const pane = boxRef.current?.querySelector<HTMLElement>(
          `[data-testid="component-side-pane"][data-space-id="${CSS.escape(spaceId)}"]`,
        );
        const scroller = pane?.querySelector<HTMLElement>('[data-chrome-scroll]');
        const got = scroller ? revealField(scroller, pin) : null;
        if (got === 'shown' || performance.now() > until) return;
        revealTimer.current = window.setTimeout(tick, 80);
      };
      tick();
    },
    [spaceId],
  );
  useEffect(() => () => window.clearTimeout(revealTimer.current), []);
  // A request from the table: Configuration, then the field. Each request once, on this Variant.
  const [tabFocus, setTabFocus] = useState<{
    id: string;
    tab: 'config';
    nonce: number;
  } | null>(null);
  const handledReveal = useRef(0);
  useEffect(() => {
    if (!pinReveal || pinReveal.seq === handledReveal.current) return;
    if (pinReveal.pin.componentId !== componentId) return;
    handledReveal.current = pinReveal.seq;
    // Above any nonce the pane's own requests use, so the pane takes it as new.
    setTabFocus({ id: spaceId, tab: 'config', nonce: 1_000_000 + pinReveal.seq });
    showField(pinReveal.pin);
    onPinRevealDone?.(pinReveal.seq);
  }, [pinReveal, componentId, spaceId, showField, onPinRevealDone]);

  const summary = useCallback(
    (pane: PaneSummaryApi) => (
      <VariantSummary
        base={here?.base ?? false}
        counts={counts}
        upstreamName={upstreamName}
        downstream={downstream}
        pinned={pinned}
        details={details ?? NO_DETAILS}
        pane={pane}
        onShowPin={(pin) => {
          pane.go('config');
          showField(pin);
        }}
      />
    ),
    [here?.base, counts, upstreamName, downstream, pinned, details, showField],
  );

  const selected = useMemo(() => new Set(spaceId ? [spaceId] : []), [spaceId]);
  // No compare of the pane's own: Variants are compared from the table, with the rail as the list
  // (pick rows, Compare). Without a compare handler the pane shows no Compare button.
  const onSelectedChange = useCallback(
    (ids: Set<string>) => {
      const next = ids.values().next().value as string | undefined;
      if (!next) onClose();
      else if (next !== spaceId) onOpenSpace(next);
    },
    [spaceId, onClose, onOpenSpace],
  );

  // A field of this Variant as a pin of the view: the same field in every Variant of the Component.
  const asPin = useCallback(
    (f: PaneField): Omit<Pin, 'id'> => ({
      componentId,
      unit: f.unitSlug,
      kind: f.kind ?? '',
      name: f.name ?? '',
      path: f.path,
      label: pinLabel(f.path),
    }),
    [componentId],
  );
  const isPinnedField = useCallback(
    (f: PaneField) => fieldPins.some((p) => samePinField(p, asPin(f))),
    [fieldPins, asPin],
  );
  const onTogglePinField = useCallback(
    (f: PaneField) => {
      const pin = asPin(f);
      const pinned = fieldPins.find((p) => samePinField(p, pin));
      if (pinned) onUnpin(pinned.id);
      else onPin(pin);
    },
    [asPin, fieldPins, onPin, onUnpin],
  );

  // ← and → step along the map, in its order; the panel and the rail own the keys and call this.
  useEffect(() => {
    stepRef.current = (delta) => {
      const at = lineage.order.findIndex((n) => n.id === spaceId);
      const next = at < 0 ? undefined : lineage.order[at + delta];
      if (!next) return false;
      onOpenSpace(next.id);
      return true;
    };
    return () => {
      stepRef.current = null;
    };
  }, [stepRef, lineage, spaceId, onOpenSpace]);

  // The reader's place in Configuration, read as the list scrolls (when it rests), and found again
  // on the next Variant. While the next Variant settles, its own first lines are not the reader's.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const place = useRef<SheetPlace | null>(null);
  const settlingUntil = useRef(0);
  const captureTimer = useRef<number | undefined>(undefined);
  // Native listeners in the capture phase: a scroll does not bubble, and the list scrolls inside the pane.
  const boxReady = !!spacesQuery.data && !!targetsQuery.data;
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onScroll = (e: Event) => {
      const el = e.target;
      if (
        !(el instanceof HTMLElement) ||
        !el.hasAttribute('data-chrome-scroll') ||
        performance.now() < settlingUntil.current
      )
        return;
      window.clearTimeout(captureTimer.current);
      captureTimer.current = window.setTimeout(() => {
        if (performance.now() < settlingUntil.current) return;
        place.current = capturePlace(el);
        // The line kept as the reader's place, for a test to wait on.
        box.dataset.place = place.current?.path ?? place.current?.resource ?? '';
      }, 120);
    };
    // A wheel or a press in the list is the reader's own move: it ends the settling at once.
    const endSettling = () => {
      settlingUntil.current = 0;
    };
    box.addEventListener('scroll', onScroll, true);
    box.addEventListener('wheel', endSettling, { capture: true, passive: true });
    box.addEventListener('pointerdown', endSettling, true);
    return () => {
      box.removeEventListener('scroll', onScroll, true);
      box.removeEventListener('wheel', endSettling, true);
      box.removeEventListener('pointerdown', endSettling, true);
      window.clearTimeout(captureTimer.current);
    };
  }, [boxReady]);
  useEffect(() => {
    const kept = place.current;
    if (!kept) return;
    const until = performance.now() + RESTORE_MS;
    settlingUntil.current = until;
    let held = 0;
    let timer = 0;
    const tick = () => {
      // The reader scrolled (settling was ended): their place now wins.
      if (settlingUntil.current !== until || performance.now() > until) return;
      // The list of this Variant, not the one before it, which has the same Units and paths.
      const pane = boxRef.current?.querySelector<HTMLElement>(
        `[data-testid="component-side-pane"][data-space-id="${CSS.escape(spaceId)}"]`,
      );
      const scroller = pane?.querySelector<HTMLElement>('[data-chrome-scroll]');
      const got = scroller ? restorePlace(scroller, kept) : null;
      // The Units' parts mount as they come near the screen, and the title rows come back on a
      // move: try until the field is there, then hold it a few times while the layout settles.
      if (got === 'field' && ++held > 6) {
        settlingUntil.current = 0;
        return;
      }
      timer = window.setTimeout(tick, 30);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [spaceId]);

  if (spacesQuery.isError || targetsQuery.isError) {
    const error = spacesQuery.error ?? targetsQuery.error;
    return (
      <Alert
        severity='error'
        sx={{ m: 2 }}
        data-testid='vx-variant-panel-error'
        action={
          <Button
            size='small'
            onClick={() => {
              void spacesQuery.refetch();
              void targetsQuery.refetch();
            }}
          >
            Retry
          </Button>
        }
      >
        {getApiErrorMessage(error) || 'The Variants of this Component could not be loaded.'}
      </Alert>
    );
  }
  if (!spacesQuery.data || !targetsQuery.data) {
    return (
      <Box sx={{ p: 2, display: 'grid', gap: 1.5 }} data-testid='vx-variant-panel-loading'>
        <Skeleton variant='text' width='40%' height={28} />
        <Skeleton variant='rounded' height={32} />
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} variant='text' width={`${55 + ((i * 13) % 40)}%`} />
        ))}
      </Box>
    );
  }
  return (
    <Box
      ref={boxRef}
      sx={{ flex: 1, minHeight: 0, display: 'flex' }}
      data-testid='vx-variant-panel'
    >
      <AppComponentView
        spaces={spaces}
        componentSpaces={spaces}
        targets={targets}
        graphKey={componentId}
        selectedDeploymentIds={selected}
        onSelectedDeploymentIdsChange={onSelectedChange}
        displayMode='pane'
        onViewParamsChange={NOOP}
        onComponentSelect={NOOP}
        onTogglePinField={onTogglePinField}
        isPinnedField={isPinnedField}
        paneSummary={summary}
        paneTabFocus={tabFocus}
        paneTitleActions={
          <>
            <ChromePeek title='Previous row' sub='↑'>
              <Box
                component='button'
                type='button'
                aria-label='Previous row'
                data-testid='vx-variant-prev'
                onClick={() => onStep(-1)}
                sx={roundIconButtonSx()}
              >
                <KeyboardArrowUpIcon sx={{ fontSize: 18 }} />
              </Box>
            </ChromePeek>
            <ChromePeek title='Next row' sub='↓'>
              <Box
                component='button'
                type='button'
                aria-label='Next row'
                data-testid='vx-variant-next'
                onClick={() => onStep(1)}
                sx={roundIconButtonSx()}
              >
                <KeyboardArrowDownIcon sx={{ fontSize: 18 }} />
              </Box>
            </ChromePeek>
          </>
        }
        paneConfigTop={
          pinned.length > 0 ? (
            <PinnedFields pinned={pinned} onShowPin={showField} />
          ) : undefined
        }
        paneHeader={
          <LineageMap
            map={lineage}
            openId={spaceId}
            open={lineageOpen}
            onToggle={onToggleLineage}
            onGo={onOpenSpace}
          />
        }
      />
    </Box>
  );
}
