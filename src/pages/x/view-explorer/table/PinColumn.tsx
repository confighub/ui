// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { memo, useState } from 'react';

import type { ExtendedSpaceRead } from '@confighub/rtk-query';
import CloseIcon from '@mui/icons-material/Close';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FilterAltIcon from '@mui/icons-material/FilterAlt';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';

import type { EntityRow } from '../model/fields';
import {
  type Pin,
  type PinFilter,
  type PinValue,
  isActiveFilter,
  pinFilterText,
  toggleFilterSetHere,
  toggleFilterValue,
} from '../model/pins';

/** An image shows its image tag, as the Image Tag column does; other values as they are. */
function shown(pin: Pin, value: string): string {
  if (pin.label !== 'image' || !value.includes(':')) return value;
  const slash = value.lastIndexOf('/');
  const colon = value.indexOf(':', slash + 1);
  return colon < 0 ? value : value.slice(colon + 1);
}

function why(value: PinValue, variant: string): string {
  if (value.state === 'override')
    return `Set here. ${value.upstreamName ?? 'Its upstream'} has ${value.upstream}.`;
  if (value.state === 'absent') return `${variant} does not have this field.`;
  if (value.state === 'unknown')
    return 'Its upstream is not in this list, so it is not compared.';
  return 'The same as its upstream.';
}

/**
 * A pinned field's value in one Variant. Set here (it differs from the Variant it takes from) is
 * bold on grey; a Variant without the field says so; a Space of another Component shows nothing.
 * While the values are read, a placeholder, never "absent". A click opens that Variant at the field.
 */
export const PinCell = memo(function PinCell({
  pin,
  row,
  value,
  loading,
  failed = false,
  onShow,
}: {
  pin: Pin;
  row: EntityRow;
  value: PinValue | undefined;
  /** This Variant's value is still being read. */
  loading: boolean;
  /** The values could not be read: the cell says so, so the column does not look complete. */
  failed?: boolean;
  onShow?: (pin: Pin, row: EntityRow) => void;
}) {
  const space = (row as ExtendedSpaceRead).Space;
  if (space?.ComponentID !== pin.componentId) return null;
  if (failed)
    return (
      <Box
        component='span'
        title='The value could not be read.'
        data-testid='vx-pin-failed'
        sx={{ color: 'error.main', fontSize: 12, fontWeight: 600 }}
      >
        not read
      </Box>
    );
  if (!value)
    return loading ? (
      <Skeleton variant='text' width={48} data-testid='vx-pin-loading' />
    ) : null;
  const variant = space?.Labels?.Variant || space?.Slug || '';
  if (value.state === 'absent')
    return (
      <Box
        component='span'
        title={why(value, variant)}
        data-testid='vx-pin-value'
        data-state='absent'
        sx={{ color: 'text.disabled', fontStyle: 'italic', fontSize: 12 }}
      >
        none
      </Box>
    );
  const text = shown(pin, value.value ?? '');
  const override = value.state === 'override';
  return (
    <ButtonBase
      component='span'
      title={`${value.value}\n${why(value, variant)}${onShow ? '\nClick to see it in the Variant' : ''}`}
      data-testid='vx-pin-value'
      data-state={value.state}
      onClick={
        onShow
          ? (e) => {
              e.stopPropagation();
              onShow(pin, row);
            }
          : undefined
      }
      sx={{
        justifyContent: 'flex-start',
        font: 'inherit',
        '&:hover': onShow ? { outline: 1, outlineColor: 'grey.400' } : undefined,
        display: 'inline-block',
        maxWidth: '100%',
        px: 0.75,
        py: '1px',
        borderRadius: 1,
        fontFamily: 'var(--font-mono, monospace)',
        fontSize: 12,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        ...(override
          ? { bgcolor: 'grey.200', color: 'text.primary', fontWeight: 700 }
          : { color: 'text.secondary' }),
      }}
    >
      {text}
    </ButtonBase>
  );
});

/** How a pinned field's values spread over the Variants shown: each value and how many have it. */
export interface PinSpread {
  values: ReadonlyArray<{ value: string; count: number }>;
  /** Variants of the pin's Component shown, and how many set the field themselves. */
  variants: number;
  setHere: number;
}

/**
 * A pinned field's column head: the field and, in the whole table, its resource under it; a filter
 * mark when the pin filters the rows. A click opens its menu: how its values spread over the
 * Variants (a value filters the rows to it; a second click clears it), Only where it differs from
 * upstream, Clear filter, Group by it, Show in the config (the open Variant, or the first of the
 * Component, at that field) and Unpin.
 */
export function PinHeader({
  pin,
  spreadOf,
  compact = false,
  onShow,
  onFilter,
  grouped = false,
  onGroup,
  onUnpin,
}: {
  pin: Pin;
  /** How the pin's values spread, read only while its menu is open: it walks every row. */
  spreadOf?: (pin: Pin) => PinSpread;
  /** In the rail: one line, the field alone. */
  compact?: boolean;
  onShow?: (pin: Pin) => void;
  onFilter?: (pin: Pin, filter: PinFilter | undefined) => void;
  /** The rows are grouped by this pin; the menu groups by it, or stops. */
  grouped?: boolean;
  onGroup?: (pin: Pin) => void;
  onUnpin: (pin: Pin) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const spread = anchor ? spreadOf?.(pin) : undefined;
  const close = () => setAnchor(null);
  const filter = isActiveFilter(pin.filter) ? pin.filter : undefined;
  const filterBy = (next: PinFilter | undefined) => {
    close();
    onFilter?.(pin, next);
  };
  return (
    <Box
      role='columnheader'
      data-column={`pin:${pin.id}`}
      data-testid='vx-pin-header'
      data-filtered={filter ? 'true' : undefined}
      title={`${pin.label}: ${pin.kind} ${pin.name} in ${pin.unit} (${pin.path})${filter ? `\nFiltered: ${pinFilterText(pin, filter)}` : ''}`}
      sx={{ display: 'flex', alignItems: 'center', minWidth: 0, overflow: 'hidden' }}
    >
      <ButtonBase
        aria-haspopup='menu'
        aria-expanded={!!anchor}
        aria-label={`${pin.label}: pinned field menu${filter ? ', filtered' : ''}`}
        data-testid='vx-pin-menu-open'
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{
          flex: 1,
          minWidth: 0,
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-start',
          gap: 0.5,
          pl: 1,
          pr: 0.25,
          textAlign: 'left',
          '&:hover': { bgcolor: 'grey.100' },
          '&.Mui-focusVisible': {
            outline: 2,
            outlineColor: 'primary.main',
            outlineOffset: -2,
          },
        }}
      >
        <PushPinOutlinedIcon sx={{ fontSize: 14, color: 'primary.main', flexShrink: 0 }} />
        <Box sx={{ minWidth: 0, flex: 1, lineHeight: 1.15 }}>
          <Box
            component='span'
            sx={{
              display: 'block',
              fontFamily: 'var(--font-mono, monospace)',
              fontSize: 11.5,
              fontWeight: 600,
              color: 'text.primary',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {pin.label}
          </Box>
          {!compact && (
            <Box
              component='span'
              data-testid='vx-pin-header-resource'
              sx={{
                display: 'block',
                fontSize: 10.5,
                color: 'text.disabled',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {pin.name || pin.kind}
            </Box>
          )}
        </Box>
        {filter && (
          <FilterAltIcon
            data-testid='vx-pin-filtered'
            aria-hidden
            sx={{ fontSize: 13, color: 'primary.main', flexShrink: 0 }}
          />
        )}
        <ExpandMoreIcon sx={{ fontSize: 15, color: 'text.disabled', flexShrink: 0 }} />
      </ButtonBase>
      <IconButton
        size='small'
        aria-label={`Unpin ${pin.label}`}
        data-testid='vx-pin-unpin'
        onClick={() => onUnpin(pin)}
        sx={{
          p: 0.25,
          mr: 0.25,
          color: 'text.disabled',
          '&:hover': { color: 'text.primary' },
        }}
      >
        <CloseIcon sx={{ fontSize: 14 }} />
      </IconButton>
      {/* Mounted only while open: an item re-renders the whole table, and under that render React can
          drop the last update of the closing fade, which then leaves the menu's invisible backdrop over
          the page, taking every click. */}
      {anchor && (
        <Menu
          anchorEl={anchor}
          open
          onClose={close}
          slotProps={{
            paper: { sx: { minWidth: 260, maxWidth: 360 } },
            list: { dense: true, 'aria-label': `${pin.label} menu` },
          }}
          data-testid='vx-pin-menu'
        >
          <Box sx={{ px: 2, pt: 0.75, pb: 1, outline: 'none' }} tabIndex={-1}>
            <Box
              sx={{
                fontFamily: 'var(--font-mono, monospace)',
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              {pin.label}
            </Box>
            <Box sx={{ fontSize: 11.5, color: 'text.secondary', mt: 0.25 }}>
              {pin.kind} {pin.name} in {pin.unit}
            </Box>
          </Box>
          {spread && spread.variants > 0 && (
            <Box
              data-testid='vx-pin-spread'
              sx={{ px: 2, pb: 0.5, outline: 'none', fontSize: 11.5, color: 'text.disabled' }}
              tabIndex={-1}
            >
              {spread.values.length === 1 ? '1 value' : `${spread.values.length} values`} in{' '}
              {spread.variants} {spread.variants === 1 ? 'Variant' : 'Variants'}
              {spread.setHere > 0 ? `, set in ${spread.setHere}` : ''}
            </Box>
          )}
          {spread?.values.slice(0, 8).map((v) => {
            const on = !!filter?.values?.includes(v.value);
            return (
              <MenuItem
                key={v.value}
                selected={on}
                disabled={!onFilter}
                data-testid='vx-pin-filter-value'
                data-value={v.value}
                aria-checked={on}
                role='menuitemcheckbox'
                onClick={() => filterBy(toggleFilterValue(pin.filter, v.value))}
                sx={{ gap: 1, '&.Mui-disabled': { opacity: 1 } }}
              >
                <Box
                  component='span'
                  sx={{
                    fontFamily: 'var(--font-mono, monospace)',
                    fontSize: 12,
                    bgcolor: on ? 'background.paper' : 'grey.100',
                    px: 0.5,
                    borderRadius: 0.5,
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {shown(pin, v.value)}
                </Box>
                <Box
                  component='span'
                  sx={{
                    ml: 'auto',
                    color: 'text.secondary',
                    fontSize: 12,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {v.count}
                </Box>
              </MenuItem>
            );
          })}
          {spread && spread.values.length > 8 && (
            <Box
              sx={{ px: 2, py: 0.25, fontSize: 11.5, color: 'text.disabled', outline: 'none' }}
              tabIndex={-1}
            >
              {spread.values.length - 8} more
            </Box>
          )}
          {onFilter && spread && spread.variants > 0 && (
            <MenuItem
              selected={!!filter?.setHere}
              role='menuitemcheckbox'
              aria-checked={!!filter?.setHere}
              data-testid='vx-pin-filter-set-here'
              onClick={() => filterBy(toggleFilterSetHere(pin.filter))}
              sx={{ gap: 1, fontSize: 12.5 }}
            >
              Only where it differs from upstream
              <Box component='span' sx={{ ml: 'auto', color: 'text.secondary', fontSize: 12 }}>
                {spread.setHere}
              </Box>
            </MenuItem>
          )}
          {onFilter && filter && (
            <MenuItem
              data-testid='vx-pin-filter-clear'
              onClick={() => filterBy(undefined)}
              sx={{ fontSize: 12.5 }}
            >
              Clear filter
            </MenuItem>
          )}
          <Divider />
          {onGroup && (
            <MenuItem
              data-testid='vx-pin-group'
              onClick={() => {
                close();
                onGroup(pin);
              }}
            >
              {grouped ? `Stop grouping by ${pin.label}` : `Group by ${pin.label}`}
            </MenuItem>
          )}
          {onShow && (
            <MenuItem
              data-testid='vx-pin-show'
              onClick={() => {
                close();
                onShow(pin);
              }}
            >
              Show in the config
            </MenuItem>
          )}
          <MenuItem
            data-testid='vx-pin-menu-unpin'
            onClick={() => {
              close();
              onUnpin(pin);
            }}
          >
            Unpin
          </MenuItem>
        </Menu>
      )}
    </Box>
  );
}
