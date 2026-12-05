// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { Fragment, memo } from 'react';

import { InfoPeekTooltip } from '@/components/info-peek/InfoPeek';
import { componentTheme } from '@/pages/x/apps/componentTheme';
import { MARK_LABEL, markStyle } from '@/pages/x/apps/flow-graph/fold/markStyle';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import MapOutlinedIcon from '@mui/icons-material/MapOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';

import { Kbd } from '../lenses/parts';
import {
  type LineageMap as Lineage,
  type LineageMark,
  type LineageNode,
  chainOf,
  placeOf,
} from './lineage';

const MARK_COLOR: Record<LineageMark, string> = {
  gated: componentTheme.danger,
  unreleased: componentTheme.variation,
  stale: componentTheme.upgrade,
  quiet: componentTheme.fgSubtle,
};

interface Props {
  map: Lineage;
  openId: string;
  /** Shown whole, or folded to one line; kept as the viewer left it. */
  open: boolean;
  onToggle: () => void;
  /** Open this Variant, on the same tab at the same place. */
  onGo: (id: string) => void;
}

/** A Variant as a mark in its status colour and shape; its name and status on hover. */
const Mark = memo(function Mark({
  node,
  here,
  under,
  onGo,
}: {
  node: LineageNode;
  here: boolean;
  under: string;
  onGo: (id: string) => void;
}) {
  const kind = node.mark ?? 'quiet';
  const status = node.mark ? MARK_LABEL[kind] : 'Status not read';
  return (
    <InfoPeekTooltip
      color={MARK_COLOR[kind]}
      spec={{ eyebrow: status, lines: [node.name, `Takes from ${under}`] }}
      placement='bottom'
      describeChild
    >
      <ButtonBase
        data-testid='vx-lineage-mark'
        data-space-id={node.id}
        data-here={here || undefined}
        aria-label={`${node.name}: ${status}`}
        aria-current={here || undefined}
        tabIndex={-1}
        onClick={() => onGo(node.id)}
        sx={{
          width: 17,
          height: 18,
          borderRadius: '3px',
          display: 'inline-grid',
          placeItems: 'center',
          '&:hover': { bgcolor: 'action.hover' },
        }}
      >
        <Box
          component='span'
          sx={{
            width: 10,
            height: 10,
            borderRadius: '2px',
            ...(node.mark
              ? markStyle(kind)
              : { boxShadow: `inset 0 0 0 1px ${componentTheme.borderDefault}` }),
            ...(here
              ? { outline: `1.5px solid ${componentTheme.accent}`, outlineOffset: '2px' }
              : {}),
          }}
        />
      </ButtonBase>
    </InfoPeekTooltip>
  );
});

const nameSx = {
  height: 22,
  px: 0.75,
  borderRadius: '4px',
  fontSize: 12,
  fontWeight: 600,
  color: 'text.secondary',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  justifyContent: 'flex-start',
  '&:hover': { color: 'text.primary', bgcolor: 'action.hover' },
} as const;

/**
 * The Component's lineage at the top of a Variant's pane: the root, a row per Variant others take
 * from, and under each the Variants that take from it as marks, worst first. This Variant's mark
 * has a ring and its row is lit. A click on a mark, a row's head or the root opens that Variant.
 * "Hide map" folds it to one line: the chain down to this Variant, where it sits, the steps.
 */
export function LineageMap({ map, openId, open, onToggle, onGo }: Props) {
  const index = map.order.findIndex((n) => n.id === openId);
  const prev = index > 0 ? map.order[index - 1] : undefined;
  const next = index >= 0 && index < map.order.length - 1 ? map.order[index + 1] : undefined;
  const place = placeOf(map, openId);
  const where = place ? (
    <>
      <b>
        {place.index} of {place.count}
      </b>{' '}
      under {place.under}
    </>
  ) : null;
  const steps = (
    <>
      <IconButton
        size='small'
        aria-label={prev ? `Previous on the map: ${prev.name} (←)` : 'Previous on the map'}
        disabled={!prev}
        onClick={() => prev && onGo(prev.id)}
        data-testid='vx-lineage-prev'
      >
        <ChevronRightIcon fontSize='small' sx={{ transform: 'rotate(180deg)' }} />
      </IconButton>
      <Box
        component='span'
        data-testid='vx-lineage-place'
        sx={{
          fontSize: 12,
          color: 'text.secondary',
          whiteSpace: 'nowrap',
          '& b': { color: 'text.primary' },
        }}
      >
        {where}
      </Box>
      <IconButton
        size='small'
        aria-label={next ? `Next on the map: ${next.name} (→)` : 'Next on the map'}
        disabled={!next}
        onClick={() => next && onGo(next.id)}
        data-testid='vx-lineage-next'
      >
        <ChevronRightIcon fontSize='small' />
      </IconButton>
    </>
  );
  const toggle = (
    <Button
      size='small'
      color='inherit'
      onClick={onToggle}
      aria-expanded={open}
      data-testid='vx-lineage-toggle'
      startIcon={<MapOutlinedIcon sx={{ fontSize: 16 }} />}
      aria-keyshortcuts='m'
      sx={{ color: 'text.secondary', fontWeight: 600, fontSize: 12, flexShrink: 0 }}
    >
      {open ? 'Hide map' : 'Show map'}
      {open ? (
        <ExpandLessIcon sx={{ fontSize: 16, ml: 0.25 }} />
      ) : (
        <ExpandMoreIcon sx={{ fontSize: 16, ml: 0.25 }} />
      )}
      {/* In the label, not an end icon: MUI sizes an end icon's first child to 18px. */}
      <Kbd aria-hidden sx={{ ml: 0.75 }}>
        m
      </Kbd>
    </Button>
  );
  const frame = {
    mx: 2,
    mb: 1.5,
    border: 1,
    borderColor: 'divider',
    borderRadius: 1.5,
    bgcolor: 'background.default',
  } as const;

  if (!open) {
    const chain = chainOf(map, openId);
    return (
      <Box
        role='group'
        aria-label='Lineage'
        data-testid='vx-lineage'
        data-open='false'
        sx={{
          ...frame,
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
          px: 1,
          minHeight: 36,
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            minWidth: 0,
            overflow: 'hidden',
            flex: 1,
          }}
        >
          {chain.map((n, i) => (
            <Fragment key={n.id}>
              {i > 0 && (
                <ChevronRightIcon
                  sx={{ fontSize: 14, color: 'text.disabled', flexShrink: 0 }}
                />
              )}
              {n.id === openId ? (
                <Box
                  component='span'
                  sx={{ px: 0.75, fontSize: 12.5, fontWeight: 800, whiteSpace: 'nowrap' }}
                >
                  {n.name}
                </Box>
              ) : (
                <ButtonBase
                  onClick={() => onGo(n.id)}
                  data-testid='vx-lineage-crumb'
                  sx={{ ...nameSx, fontSize: 12.5 }}
                >
                  {n.name}
                </ButtonBase>
              )}
            </Fragment>
          ))}
        </Box>
        {steps}
        {toggle}
      </Box>
    );
  }

  const openNode = map.byId.get(openId);
  const litHead = map.rows.find(
    (r) => r.members.some((m) => m.id === openId) || r.head.id === openId,
  )?.head.id;
  return (
    <Box
      role='group'
      aria-label='Lineage'
      data-testid='vx-lineage'
      data-open='true'
      sx={{ ...frame, px: 1.25, pt: 1, pb: 0.25 }}
    >
      {map.roots.map((root) => {
        const rows = map.rows.filter(
          (r) => r.head.id === root.id || chainOf(map, r.head.id)[0]?.id === root.id,
        );
        return (
          <Box
            key={root.id}
            sx={{
              display: 'grid',
              gridTemplateColumns: 'auto minmax(0, 1fr)',
              alignItems: 'start',
              columnGap: 1,
              mb: 0.5,
            }}
          >
            <ButtonBase
              onClick={() => onGo(root.id)}
              data-testid='vx-lineage-root'
              aria-current={root.id === openId || undefined}
              sx={{
                ...nameSx,
                border: 1,
                borderColor: root.id === openId ? 'primary.main' : 'divider',
                bgcolor: 'background.paper',
              }}
            >
              {root.name}
            </ButtonBase>
            <Box>
              {rows.map((row) => {
                const lit = row.head.id === litHead;
                return (
                  <Box
                    key={`${row.head.id}:${row.head.id === root.id ? 'root' : 'row'}`}
                    data-testid='vx-lineage-row'
                    data-lit={lit || undefined}
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(48px, max-content) minmax(0, 1fr) 32px',
                      alignItems: 'start',
                      columnGap: 0.75,
                      px: 0.5,
                      py: '1px',
                      borderRadius: 1,
                      ...(lit
                        ? {
                            bgcolor: 'background.paper',
                            boxShadow: (t) => `0 0 0 1px ${t.palette.divider}`,
                          }
                        : {}),
                    }}
                  >
                    {row.head.id === root.id ? (
                      <Box
                        component='span'
                        sx={{
                          ...nameSx,
                          display: 'inline-flex',
                          alignItems: 'center',
                          fontWeight: 500,
                          color: 'text.disabled',
                          '&:hover': {},
                        }}
                      >
                        takes from {root.name}
                      </Box>
                    ) : (
                      <ButtonBase
                        onClick={() => onGo(row.head.id)}
                        aria-current={row.head.id === openId || undefined}
                        data-testid='vx-lineage-head'
                        sx={{
                          ...nameSx,
                          ...(lit ? { color: 'text.primary', fontWeight: 700 } : {}),
                          ...(row.head.id === openId
                            ? {
                                boxShadow: (t) =>
                                  `inset 0 0 0 1.5px ${t.palette.primary.main}`,
                              }
                            : {}),
                        }}
                      >
                        {row.head.name}
                      </ButtonBase>
                    )}
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', minWidth: 0, py: '2px' }}>
                      {row.members.map((m) => (
                        <Mark
                          key={m.id}
                          node={m}
                          here={m.id === openId}
                          under={row.head.name}
                          onGo={onGo}
                        />
                      ))}
                    </Box>
                    <Box
                      component='span'
                      sx={{
                        justifySelf: 'end',
                        pt: '4px',
                        fontSize: 11.5,
                        color: 'text.disabled',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {row.members.length}
                    </Box>
                  </Box>
                );
              })}
            </Box>
          </Box>
        );
      })}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mx: -0.5, minHeight: 30 }}>
        {steps}
        <Box sx={{ flex: 1 }} />
        {openNode && toggle}
      </Box>
    </Box>
  );
}
