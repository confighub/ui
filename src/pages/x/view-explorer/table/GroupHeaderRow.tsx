// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import { memo, type MouseEvent } from 'react';

import { componentTheme } from '@/pages/x/apps/componentTheme';
import { type MarkKind, markStyle } from '@/pages/x/apps/flow-graph/fold/markStyle';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Typography from '@mui/material/Typography';

import { fieldById, type EntityRow } from '../model/fields';
import { EMPTY_GROUP_VALUE, type GroupNode } from '../model/grouping';
import type { EntityKind } from '../model/types';
import { groupMix, groupValueText, mixIsRedundant } from './groups';

/**
 * One group header in the table: "SPACE checkout-dev 3 · 3 unreleased".
 * A click on the row (or Enter on its fold button) folds the group; the value
 * opens the cell popover, like a value in a cell; the count asks for a peek.
 */

interface Props {
  entity: EntityKind;
  node: GroupNode<EntityRow>;
  collapsed: boolean;
  rowIndex: number;
  onToggle: (key: string) => void;
  onPeek: (anchor: HTMLElement, node: GroupNode<EntityRow>) => void;
  /** The group's value was clicked; `value` is null for the empty group. */
  onValue: (anchor: HTMLElement, field: string, value: string | null, additive: boolean) => void;
  /**
   * A copy pinned over the list while its group scrolls under it. The row in
   * the list stays the one in the Tab order, so the copy's buttons are not;
   * their names and test ids say "pinned", so neither matches the row's twice.
   */
  pinned?: boolean;
  /**
   * In the rail beside an open row: the field's name is left out (the value names the group) and
   * the counts of unreleased and upgradable rows are numbers beside a status dot.
   */
  compact?: boolean;
  /** The width of the table's leading track (the checkboxes), so the header lines up with the rows' first column. */
  lead?: number;
  /** How many of the group's rows are picked, when its rows can be picked; its checkbox picks them all or none. */
  pickState?: 'all' | 'some' | 'none';
  /** How many rows the checkbox picks, when fewer than the group's (some are folded away). */
  pickCount?: number;
  onPickGroup?: (node: GroupNode<EntityRow>) => void;
  /** The level's name where it is not a field's (a pinned field). */
  fieldName?: string;
}

const GROUP_INDENT = 20;

const focusRing = { '&.Mui-focusVisible': { outline: 2, outlineColor: 'primary.main', outlineOffset: 1 } } as const;

const valueSx = (value: string) =>
  ({
    minWidth: 0,
    px: 0.5,
    mx: -0.5,
    borderRadius: 1,
    fontSize: 13.5,
    fontWeight: 600,
    color: value ? 'text.primary' : 'text.disabled',
    fontStyle: value ? 'normal' : 'italic',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    justifyContent: 'flex-start',
  }) as const;

export const GroupHeaderRow = memo(function GroupHeaderRow({
  entity,
  node,
  collapsed,
  rowIndex,
  onToggle,
  onPeek,
  onValue,
  pinned = false,
  compact = false,
  lead = 0,
  pickState,
  pickCount,
  onPickGroup,
  fieldName,
}: Props) {
  const def = fieldById(entity, node.field);
  const label = fieldName ?? def?.label ?? node.field;
  // A value can be a filter when its field has one (a pinned field's own filter, a status, a WHERE
  // attribute); a computed value with none (a Space's Status) is plain text, not a button that refuses.
  const filterable = fieldName !== undefined || !def || def.type === 'status' || !!def.where;
  const value = groupValueText(node.value);
  const mix = mixIsRedundant(node.field) ? null : groupMix(entity, node.rows);
  const spaces = entity === 'Space';
  const tones = spaces ? SPACE_TONES : ROW_TONES;
  const units = mix?.ofUnits ? ' units' : '';
  const tabIndex = pinned ? -1 : undefined;
  const testId = (part: string) => (pinned ? `vx-pinned-group-${part}` : `vx-group-${part}`);
  const named = (name: string) => (pinned ? `${name} (pinned)` : name);
  const stop = (e: MouseEvent<HTMLElement>, run: (el: HTMLElement) => void) => {
    e.stopPropagation();
    run(e.currentTarget);
  };

  return (
    <Box
      role='row'
      aria-rowindex={rowIndex}
      aria-level={node.depth + 1}
      data-testid={testId('row')}
      data-group-key={node.key}
      data-collapsed={collapsed}
      onClick={() => onToggle(node.key)}
      sx={{
        position: 'relative',
        height: '100%',
        bgcolor: node.depth === 0 ? 'background.default' : 'grey.100',
        borderBottom: 1,
        borderColor: 'divider',
        cursor: 'pointer',
        userSelect: 'none',
      }}
    >
      {lead > 0 && pickState && onPickGroup && (
        <Box
          sx={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: lead, display: 'grid', placeItems: 'center' }}
          onClick={(e) => e.stopPropagation()}
        >
          <Checkbox
            size='small'
            checked={pickState === 'all'}
            indeterminate={pickState === 'some'}
            tabIndex={pinned ? -1 : 0}
            onChange={() => onPickGroup(node)}
            inputProps={{
              'aria-label': named(
                pickCount !== undefined && pickCount < node.rows.length
                  ? `Select the ${pickCount} shown in ${value || 'none'}`
                  : `Select all ${node.rows.length} in ${value || 'none'}`,
              ),
            }}
            data-testid={testId('pick')}
            className='vx-pick'
            sx={{ p: 0.5, color: 'grey.400', '&:hover': { color: 'grey.500' } }}
          />
        </Box>
      )}
      <Box
        role='rowheader'
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          height: '100%',
          pl: `${lead + 12 + node.depth * GROUP_INDENT}px`,
          pr: 1.5,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
        }}
      >
        <ButtonBase
          aria-expanded={!collapsed}
          aria-label={named(`${collapsed ? 'Show' : 'Hide'} ${label} ${value || 'none'}`)}
          data-testid={testId('toggle')}
          tabIndex={tabIndex}
          onClick={(e) => stop(e, () => onToggle(node.key))}
          sx={{ gap: 1, borderRadius: 1, px: 0.25, mx: -0.25, ...focusRing }}
        >
          <ExpandMoreIcon
            sx={{
              fontSize: 16,
              color: 'text.disabled',
              transition: 'transform 150ms',
              '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
              transform: collapsed ? 'rotate(-90deg)' : 'none',
            }}
          />
          {!compact && (
            <Typography variant='caption' sx={{ color: 'text.disabled', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              {label}
            </Typography>
          )}
        </ButtonBase>
        {filterable ? (
          <ButtonBase
            data-vx-value={node.field}
            data-testid={testId('value')}
            aria-label={pinned ? named(value || 'none') : undefined}
            tabIndex={tabIndex}
            onClick={(e) => stop(e, (el) => onValue(el, node.field, node.value === EMPTY_GROUP_VALUE ? null : node.value, e.shiftKey))}
            sx={{ ...valueSx(value), '&:hover': { bgcolor: 'action.hover' }, ...focusRing }}
          >
            {value || 'none'}
          </ButtonBase>
        ) : (
          <Box component='span' data-testid={testId('value')} sx={valueSx(value)}>
            {value || 'none'}
          </Box>
        )}
        <ButtonBase
          onClick={(e) => stop(e, (el) => onPeek(el, node))}
          aria-label={named(`Peek at ${node.rows.length} in ${label} ${value || 'none'}`)}
          data-testid={testId('count')}
          tabIndex={tabIndex}
          sx={{
            height: 20,
            minWidth: 22,
            px: 0.75,
            borderRadius: 'var(--r-pill)',
            bgcolor: 'grey.200',
            color: 'text.secondary',
            fontSize: '11.5px',
            fontWeight: 500,
            fontVariantNumeric: 'tabular-nums',
            '&:hover': { bgcolor: 'grey.300', color: 'text.primary' },
            ...focusRing,
          }}
        >
          {node.rows.length}
        </ButtonBase>
        {compact && <Box sx={{ flex: 1 }} />}
        {mix && mix.unreleased > 0 && (compact ? (
          <CompactCount n={mix.unreleased} tone={tones.unreleased} mark={spaces ? 'unreleased' : undefined} label={`${mix.unreleased} unreleased${units}`} />
        ) : (
          <Typography variant='body2' data-testid={testId('unreleased')} sx={{ color: tones.unreleased, fontWeight: 600 }}>
            {mix.unreleased} unreleased{units}
          </Typography>
        ))}
        {mix && mix.upgradable > 0 && (compact ? (
          <CompactCount n={mix.upgradable} tone={tones.upgradable} mark={spaces ? 'stale' : undefined} label={`${mix.upgradable} upgradable${units}`} />
        ) : (
          <Typography variant='body2' data-testid={testId('upgradable')} sx={{ color: tones.upgradable, fontWeight: 600 }}>
            {mix.upgradable} upgradable{units}
          </Typography>
        ))}
      </Box>
    </Box>
  );
});

/**
 * A count in the rail's short group header: a dot in the status colour (for Spaces, the mark the rail's
 * rows and the lineage map use) and the number; the words on hover.
 */
function CompactCount({ n, tone, mark, label }: { n: number; tone: string; mark?: MarkKind; label: string }) {
  return (
    <Box component='span' title={label} aria-label={label} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, flexShrink: 0, fontSize: 12, fontWeight: 500, fontVariantNumeric: 'tabular-nums', color: 'text.secondary' }}>
      <Box component='span' sx={mark ? { width: 7, height: 7, borderRadius: '2px', ...markStyle(mark) } : { width: 7, height: 7, borderRadius: '50%', bgcolor: tone }} />
      {n}
    </Box>
  );
}

/**
 * The colours of a group's counts. A Spaces table uses the Components view's text colours, as its
 * Status chips do (`SPACE_STATUS_INK`): upgradable counts take `upgradeInk`, not the marks' lighter
 * purple, which is too faint for small text. Units and Resources keep the explorer's status colours.
 */
const SPACE_TONES = { unreleased: componentTheme.variation, upgradable: componentTheme.upgradeInk } as const;
const ROW_TONES = { unreleased: 'warning.main', upgradable: 'secondary.main' } as const;
