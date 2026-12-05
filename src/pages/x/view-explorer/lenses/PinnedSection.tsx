// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import CloseIcon from '@mui/icons-material/Close';
import FilterAltIcon from '@mui/icons-material/FilterAlt';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import { type Pin, isActiveFilter, pinFilterText } from '../model/pins';
import { Section } from './parts';

/**
 * The view's pinned fields, under Sort: each field with its resource, and × to unpin it. A field is
 * pinned from a Variant's Configuration; its column follows the name in the table.
 */
export function PinnedSection({
  pins,
  onUnpin,
}: {
  pins: readonly Pin[];
  onUnpin: (pinId: string) => void;
}) {
  if (pins.length === 0) return null;
  return (
    <Section
      label='Pinned'
      testId='vx-pinned-section'
      right={
        <Typography component='span' sx={{ fontSize: 12, color: 'text.disabled' }}>
          {pins.length}
        </Typography>
      }
    >
      <Stack spacing={0.75}>
        {pins.map((pin) => (
          <Box
            key={pin.id}
            data-testid='vx-pinned-item'
            data-pin-id={pin.id}
            title={`${pin.label}: ${pin.kind} ${pin.name} in ${pin.unit} (${pin.path})`}
            sx={{
              display: 'grid',
              gridTemplateColumns: '20px minmax(0, 1fr) auto',
              alignItems: 'center',
              columnGap: 0.5,
              py: 0.75,
              pl: 0.75,
              pr: 0.25,
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
              bgcolor: 'background.paper',
            }}
          >
            <PushPinOutlinedIcon sx={{ fontSize: 14, color: 'primary.main' }} />
            <Box sx={{ minWidth: 0 }}>
              <Typography
                sx={{
                  fontFamily: 'var(--font-mono, monospace)',
                  fontSize: 12,
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {pin.label}
              </Typography>
              <Typography
                sx={{
                  fontSize: 11.5,
                  color: 'text.disabled',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {pin.kind} {pin.name}
              </Typography>
              {isActiveFilter(pin.filter) && (
                <Typography
                  data-testid='vx-pinned-item-filter'
                  sx={{ fontSize: 11.5, color: 'primary.main', fontWeight: 600, mt: 0.25 }}
                >
                  Filters: {pinFilterText(pin, pin.filter)}
                </Typography>
              )}
            </Box>
            <IconButton
              size='small'
              aria-label={`Unpin ${pin.label}`}
              data-testid='vx-pinned-unpin'
              onClick={() => onUnpin(pin.id)}
              sx={{ p: 0.5, color: 'text.disabled', '&:hover': { color: 'text.primary' } }}
            >
              <CloseIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Box>
        ))}
      </Stack>
    </Section>
  );
}

/**
 * A pinned field's filter, among the Filters: what it lets through and how many Variants pass it,
 * with × to clear it. It is set from the pin's menu; it is not part of the view's WHERE (the text
 * mode does not show it), since it runs on the values the pin reads.
 */
export function PinFilterRow({
  pin,
  count,
  reading,
  failed = false,
  onClear,
}: {
  pin: Pin;
  /** Variants that pass it; null while the values are read, or above the live-count limit. */
  count: number | null;
  /** The pin's values are still being read. */
  reading: boolean;
  /** The pin's values could not be read: the filter lets nothing through. */
  failed?: boolean;
  onClear: () => void;
}) {
  if (!isActiveFilter(pin.filter)) return null;
  const text = pinFilterText(pin, pin.filter);
  return (
    <Box
      data-testid='vx-pin-filter'
      data-pin-id={pin.id}
      title={`${text}\nFrom the pinned field ${pin.label} (${pin.kind} ${pin.name}); not part of the WHERE`}
      sx={{
        display: 'grid',
        gridTemplateColumns: '28px minmax(0, 1fr) auto auto',
        alignItems: 'center',
        columnGap: 0.25,
        py: 0.625,
        pl: 0.25,
        pr: 0.25,
        borderRadius: 1,
        '&:hover': { bgcolor: 'grey.100' },
      }}
    >
      <Box sx={{ display: 'grid', placeItems: 'center', color: 'primary.main' }}>
        <FilterAltIcon sx={{ fontSize: 16 }} />
      </Box>
      <Typography
        sx={{
          fontSize: 13,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        <Box
          component='span'
          sx={{ fontFamily: 'var(--font-mono, monospace)', fontSize: 12, fontWeight: 600 }}
        >
          {pin.label}
        </Box>{' '}
        {text.slice(pin.label.length + 1)}
      </Typography>
      <Typography
        data-testid='vx-pin-filter-count'
        sx={{
          fontSize: 12,
          color: 'text.disabled',
          fontVariantNumeric: 'tabular-nums',
          px: 0.5,
        }}
      >
        {failed ? (
          <Box component='span' title='The values could not be read' sx={{ color: 'error.main', fontWeight: 600 }}>
            not read
          </Box>
        ) : (
          (count ?? (reading ? '…' : ''))
        )}
      </Typography>
      <IconButton
        size='small'
        aria-label={`Clear the filter on ${pin.label}`}
        data-testid='vx-pin-filter-clear-row'
        onClick={onClear}
        sx={{ p: 0.5, color: 'text.disabled', '&:hover': { color: 'text.primary' } }}
      >
        <CloseIcon sx={{ fontSize: 15 }} />
      </IconButton>
    </Box>
  );
}
