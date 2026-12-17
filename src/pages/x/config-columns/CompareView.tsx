// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * A Unit of one Variant read against the Unit of the same name in another: the first Variant's
 * configuration, with the lines only the other has in their places, drawn as the document draws
 * a comparison between two Revisions.
 */
import { memo, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import type { PathAnnotationList } from '@confighub/rtk-query';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import Box from '@mui/material/Box';

import { componentTheme as t } from '../apps/componentTheme';
import {
  type DiffCounts,
  type DocResource,
  type DocRow,
  buildDocModel,
  docChanges,
  docRows,
  guardedDifferences,
  guardedLineSet,
  tokenizeLine,
} from './docModel';
import { excerpt } from './excerpt';

const LINE_HEIGHT = 20;
const ADDED_GROUND = 'rgba(22,163,74,0.09)';
const REMOVED_GROUND = 'rgba(220,38,38,0.07)';

/** One side of the comparison: a Variant, and its Unit's configuration when it has the Unit. */
export interface CompareSide {
  /** The Variant's name. */
  label: string;
  /** Unset when the Variant has no Unit of this name. */
  text?: string;
  /** The Unit's guards. */
  guards?: PathAnnotationList | null;
  /** The Unit on its own, when the Variant has it. */
  href?: string;
}

interface CompareViewProps {
  unitSlug: string;
  /** The Variant whose configuration is shown. */
  shown: CompareSide;
  /** The Variant it is compared with. */
  base: CompareSide;
  state: 'loading' | 'error' | 'ready';
  /** `<type>/<name>` of a resource, which narrows the comparison to it. */
  resourceKey?: string;
  /** The same comparison the other way round. */
  swapHref: string;
  /** Whether differences in guarded fields are left out. */
  hideGuarded: boolean;
  onHideGuarded: (hide: boolean) => void;
  /** The shown side's resources, each with how much of it differs. */
  onResources: (resources: DocResource[]) => void;
}

/** How many lines differ, as the document's header writes it. */
export const DiffCount = ({ added, removed }: Pick<DiffCounts, 'added' | 'removed'>) => (
  <Box
    component='span'
    data-testid='diff-count'
    sx={{ flex: '0 0 auto', fontFamily: t.fontMono, fontSize: 11, whiteSpace: 'nowrap' }}
  >
    <Box component='span' sx={{ color: t.success }}>
      +{added}
    </Box>{' '}
    <Box component='span' sx={{ color: t.danger }}>
      −{removed}
    </Box>
  </Box>
);

const toggleSx = (on: boolean) => ({
  all: 'unset' as const,
  boxSizing: 'border-box' as const,
  display: 'inline-flex',
  flex: '0 0 auto',
  alignItems: 'center',
  gap: '6px',
  height: 26,
  px: '10px',
  borderRadius: `${t.radiusSm}px`,
  border: `1px solid ${on ? t.borderEdge : t.borderDefault}`,
  background: on ? t.bgInset : t.bgDefault,
  color: on ? t.fgDefault : t.fgMuted,
  fontFamily: t.fontSans,
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  textDecoration: 'none',
  '&:hover': { background: t.bgInset, color: t.fgDefault },
  '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}` },
});

const Gutter = ({ bar, number }: { bar?: string; number: string | number }) => (
  <Box
    aria-hidden
    sx={{
      flex: '0 0 52px',
      position: 'sticky',
      left: 0,
      zIndex: 1,
      display: 'flex',
      background: 'inherit',
      userSelect: 'none',
    }}
  >
    <Box sx={{ flex: '0 0 3px', background: bar ?? 'transparent' }} />
    <Box sx={{ flex: 1, textAlign: 'right', pr: '12px', color: t.fgSubtle, fontSize: 11 }}>
      {number}
    </Box>
  </Box>
);

/** Says a differing line is in a field that a guard covers. */
const GuardedMark = () => (
  <Box
    component='span'
    data-testid='compare-guarded'
    title='Guarded in one of the Variants, so the two are meant to differ here'
    sx={{
      flex: '0 0 auto',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '3px',
      fontFamily: t.fontSans,
      fontSize: 11,
      fontWeight: 600,
      color: t.heldInk,
      whiteSpace: 'nowrap',
    }}
  >
    <LockOutlinedIcon sx={{ fontSize: 13 }} /> guarded
  </Box>
);

const Note = ({ children, tone }: { children: string; tone?: 'error' }) => (
  <Box
    sx={{
      px: '16px',
      py: '10px',
      fontFamily: t.fontSans,
      fontSize: 13,
      color: tone === 'error' ? t.danger : t.fgMuted,
    }}
  >
    {children}
  </Box>
);

export const CompareView = memo(
  ({
    unitSlug,
    shown,
    base,
    state,
    resourceKey,
    swapHref,
    hideGuarded,
    onHideGuarded,
    onResources,
  }: CompareViewProps) => {
    const shownText = shown.text ?? '';
    const baseText = base.text ?? '';
    const model = useMemo(() => buildDocModel(shownText), [shownText]);
    const changes = useMemo(
      () => (state === 'ready' ? docChanges(model, baseText) : undefined),
      [model, baseText, state],
    );
    const everyRow = useMemo(
      () => docRows(model, changes, baseText, true),
      [model, changes, baseText],
    );
    // Differences in fields either Variant guards: the two are meant to differ there.
    const guarded = useMemo(
      () =>
        changes
          ? guardedDifferences(
              changes,
              guardedLineSet(shownText, shown.guards, base.guards),
              guardedLineSet(baseText, base.guards, shown.guards),
            )
          : { added: new Set<number>(), removedBase: new Set<number>() },
      [changes, shownText, baseText, shown.guards, base.guards],
    );
    const isGuarded = useMemo(
      () => (row: DocRow) =>
        row.kind === 'line'
          ? row.change === 'added' && guarded.added.has(row.line)
          : guarded.removedBase.has(Number(row.key.slice('removed-'.length)) + 1),
      [guarded],
    );
    // With guarded differences left out, the other side's guarded lines are not drawn and the
    // shown side's are drawn as lines that do not differ.
    const allRows = useMemo(
      () =>
        hideGuarded
          ? everyRow.filter((row) => !(row.kind === 'removed' && isGuarded(row)))
          : everyRow,
      [everyRow, hideGuarded, isGuarded],
    );
    const differs = useMemo(
      () => (row: DocRow) =>
        (row.kind === 'removed' || row.change === 'added') && !(hideGuarded && isGuarded(row)),
      [hideGuarded, isGuarded],
    );

    // Each resource of the shown side with what differs inside it, for the column that lists them.
    const resources = useMemo(
      () =>
        model.resources.map((resource): DocResource => {
          const counts = { added: 0, removed: 0, guarded: 0 };
          for (const row of everyRow) {
            const inside =
              row.kind === 'line'
                ? row.line >= resource.firstLine && row.line <= resource.lastLine
                : row.before > resource.firstLine && row.before <= resource.lastLine + 1;
            if (!inside || (row.kind === 'line' && row.change !== 'added')) continue;
            if (isGuarded(row)) counts.guarded++;
            if (hideGuarded && isGuarded(row)) continue;
            if (row.kind === 'line') counts.added++;
            else counts.removed++;
          }
          return { ...resource, differs: changes ? counts : undefined };
        }),
      [model, everyRow, changes, isGuarded, hideGuarded],
    );
    useEffect(() => {
      if (state === 'ready') onResources(resources);
    }, [state, resources, onResources]);

    const resource = resources.find((r) => r.key === resourceKey);
    const rows = useMemo(() => {
      if (!resource) return allRows;
      return allRows.filter((row) =>
        row.kind === 'line'
          ? row.line >= resource.firstLine && row.line <= resource.lastLine
          : row.before > resource.firstLine && row.before <= resource.lastLine + 1,
      );
    }, [allRows, resource]);
    const added = rows.filter((row) => row.kind === 'line' && differs(row)).length;
    const removed = rows.filter((row) => row.kind === 'removed' && differs(row)).length;
    const guardedCount = resource
      ? (resource.differs?.guarded ?? 0)
      : guarded.added.size + guarded.removedBase.size;

    const [onlyChanges, setOnlyChanges] = useState(true);
    const [openedGaps, setOpenedGaps] = useState<ReadonlySet<number>>(new Set());
    const items = useMemo(() => {
      if (!onlyChanges) return rows.map((row) => ({ kind: 'row' as const, row }));
      return excerpt(rows, differs, {
        context: 3,
        textOf: (row) => row.text,
        opened: openedGaps,
      });
    }, [rows, onlyChanges, openedGaps, differs]);

    const missing =
      shown.text === undefined ? shown : base.text === undefined ? base : undefined;
    const present = missing === shown ? base : shown;

    return (
      <Box
        data-testid='compare-view'
        sx={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          background: t.bgDefault,
        }}
      >
        <Box
          sx={{
            flex: '0 0 auto',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            px: '14px',
            pt: '8px',
            pb: '4px',
            fontFamily: t.fontSans,
            fontSize: 13,
            whiteSpace: 'nowrap',
          }}
        >
          <Box
            data-testid='compare-title'
            sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 700 }}
            title={`${unitSlug}: ${shown.label} compared with ${base.label}`}
          >
            {unitSlug}
            <Box component='span' sx={{ fontWeight: 500, color: t.fgMuted }}>
              {' in '}
            </Box>
            {shown.label}
            <Box component='span' sx={{ fontWeight: 500, color: t.fgMuted }}>
              {' compared with '}
            </Box>
            {base.label}
          </Box>
          {resource && (
            <Box sx={{ flex: '0 0 auto', color: t.fgMuted, fontSize: 12 }}>
              {resource.kind} {resource.name}
            </Box>
          )}
          {state === 'ready' && changes && <DiffCount added={added} removed={removed} />}
        </Box>
        <Box
          sx={{
            flex: '0 0 auto',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            px: '14px',
            pb: '8px',
            overflowX: 'auto',
            whiteSpace: 'nowrap',
            fontFamily: t.fontSans,
            fontSize: 12,
            color: t.fgMuted,
            borderBottom: `1px solid ${t.borderDefault}`,
          }}
        >
          <Box
            component='button'
            type='button'
            aria-pressed={onlyChanges}
            onClick={() => {
              setOnlyChanges(!onlyChanges);
              setOpenedGaps(new Set());
            }}
            sx={toggleSx(onlyChanges)}
            data-testid='compare-only-changes'
          >
            Only differences
          </Box>
          <Box
            component='button'
            type='button'
            aria-pressed={hideGuarded}
            onClick={() => onHideGuarded(!hideGuarded)}
            sx={toggleSx(hideGuarded)}
            title='Leave out differences in fields that either Variant guards'
            data-testid='compare-hide-guarded'
          >
            <LockOutlinedIcon sx={{ fontSize: 14 }} /> Hide guarded
            {state === 'ready' && guardedCount > 0 && (
              <Box
                component='span'
                sx={{ fontFamily: t.fontMono, fontSize: 11, color: t.heldInk }}
              >
                {guardedCount}
              </Box>
            )}
          </Box>
          <Box component={Link} to={swapHref} sx={toggleSx(false)} data-testid='compare-swap'>
            <SwapHorizIcon sx={{ fontSize: 15 }} /> Swap
          </Box>
          <Box sx={{ flex: '0 0 auto', display: 'inline-flex', gap: '12px', ml: '6px' }}>
            <Box component='span'>
              <Box component='span' sx={{ color: t.success, fontFamily: t.fontMono }}>
                +
              </Box>{' '}
              only in {shown.label}
            </Box>
            <Box component='span'>
              <Box component='span' sx={{ color: t.danger, fontFamily: t.fontMono }}>
                −
              </Box>{' '}
              only in {base.label}
            </Box>
          </Box>
          <Box sx={{ flex: 1 }} />
          {[shown, base].map(
            (side) =>
              side.href && (
                <Box
                  key={side.label}
                  component={Link}
                  to={side.href}
                  sx={{
                    flex: '0 0 auto',
                    color: t.fgMuted,
                    '&:hover': { color: t.fgDefault },
                  }}
                >
                  Open in {side.label}
                </Box>
              ),
          )}
        </Box>
        <Box
          data-testid='compare-lines'
          sx={{
            flex: '1 1 0',
            minHeight: 0,
            overflow: 'auto',
            py: '8px',
            fontFamily: t.fontMono,
            fontSize: 12.5,
            lineHeight: `${LINE_HEIGHT}px`,
            color: t.fgDefault,
          }}
        >
          {state === 'loading' ? (
            <Note>Loading…</Note>
          ) : state === 'error' ? (
            <Note tone='error'>Could not read the configuration of both Variants.</Note>
          ) : (
            <>
              {missing && (
                <Note>{`${missing.label} has no Unit named ${unitSlug}. This is all of it in ${present.label}.`}</Note>
              )}
              {!changes && <Note>These two are too large to compare line by line.</Note>}
              {changes && !missing && added + removed === 0 && (
                <Note>
                  {guardedCount > 0
                    ? `${resource ? 'This resource' : 'This Unit'} differs only in guarded fields.`
                    : resource
                      ? 'This resource is the same in both Variants.'
                      : 'This Unit is the same in both Variants.'}
                </Note>
              )}
              {items.map((item) => {
                if (item.kind === 'gap') {
                  return (
                    <Box
                      key={`gap-${item.key}`}
                      component='button'
                      type='button'
                      onClick={() => setOpenedGaps((prev) => new Set(prev).add(item.key))}
                      sx={{
                        all: 'unset',
                        boxSizing: 'border-box',
                        display: 'block',
                        width: '100%',
                        pl: '52px',
                        fontFamily: t.fontSans,
                        fontSize: 11,
                        color: t.fgSubtle,
                        background: t.bgSubtle,
                        cursor: 'pointer',
                        '&:hover': { color: t.fgDefault, background: t.bgInset },
                        '&:focus-visible': {
                          outline: `2px solid ${t.accentFocusRing}`,
                          outlineOffset: -2,
                        },
                      }}
                    >
                      ⋯ {item.count === 1 ? '1 line' : `${item.count} lines`}
                    </Box>
                  );
                }
                const row = item.row;
                if (row.kind === 'removed') {
                  return (
                    <Box
                      key={row.key}
                      data-testid='compare-removed'
                      sx={{
                        display: 'flex',
                        background: REMOVED_GROUND,
                        minWidth: 'fit-content',
                      }}
                    >
                      <Gutter bar={t.danger} number='−' />
                      <Box sx={{ whiteSpace: 'pre', color: t.fgMuted, pr: '24px' }}>
                        {row.text || ' '}
                      </Box>
                      {isGuarded(row) && <GuardedMark />}
                    </Box>
                  );
                }
                const isAdded = differs(row);
                const lineGuarded = isGuarded(row);
                const tokens = tokenizeLine(row.text);
                return (
                  <Box
                    key={row.line}
                    data-testid={isAdded ? 'compare-added' : undefined}
                    sx={{
                      display: 'flex',
                      minWidth: 'fit-content',
                      background: isAdded ? ADDED_GROUND : t.bgDefault,
                    }}
                  >
                    <Gutter bar={isAdded ? t.success : undefined} number={row.line} />
                    <Box sx={{ whiteSpace: 'pre', pr: '24px' }}>
                      {tokens.comment ? (
                        <Box component='span' sx={{ color: t.fgSubtle }}>
                          {tokens.comment}
                        </Box>
                      ) : (
                        <>
                          {tokens.indent}
                          <Box component='span' sx={{ color: t.fgSubtle }}>
                            {tokens.dash}
                          </Box>
                          <Box component='span' sx={{ color: t.variationEmphasis }}>
                            {tokens.key}
                          </Box>
                          <Box component='span' sx={{ color: t.fgSubtle }}>
                            {tokens.colon}
                          </Box>
                          {tokens.value}
                        </>
                      )}
                    </Box>
                    {lineGuarded && <GuardedMark />}
                  </Box>
                );
              })}
            </>
          )}
        </Box>
      </Box>
    );
  },
);
CompareView.displayName = 'CompareView';
