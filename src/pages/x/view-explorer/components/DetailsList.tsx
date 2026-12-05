// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type { ReactNode } from 'react';

import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import ViewWeekOutlinedIcon from '@mui/icons-material/ViewWeekOutlined';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Skeleton from '@mui/material/Skeleton';

import type { Pin, PinValue } from '../model/pins';

/** One line of a row's details: a column of the view, or another fact about the row. */
export interface DetailLine {
  label: string;
  value: string;
  /** Show the value in the code font (ids, paths). */
  mono?: boolean;
  /** The value is a column of the table; a quiet mark beside its name says so. */
  column?: boolean;
}

/** A pinned field and its value in the open Variant; no value while the values are read. */
export interface PinnedLine {
  pin: Pin;
  value: PinValue | undefined;
  loading: boolean;
  /** The values could not be read. */
  failed?: boolean;
}

const HINT = {
  pin: { Icon: PushPinOutlinedIcon, title: 'Pinned as a column' },
  column: { Icon: ViewWeekOutlinedIcon, title: 'A column of the table' },
} as const;

/** The quiet mark beside a name: the line is a pinned field, or a column of the table. */
function Hint({ kind }: { kind: keyof typeof HINT }) {
  const { Icon, title } = HINT[kind];
  return (
    <Box
      component='span'
      role='img'
      aria-label={title}
      title={title}
      data-testid={`vx-detail-hint-${kind}`}
      sx={{ display: 'inline-flex', flexShrink: 0, color: 'text.disabled' }}
    >
      <Icon sx={{ fontSize: 13 }} />
    </Box>
  );
}

const MONO = { fontFamily: 'var(--font-mono, monospace)', fontSize: 12.5 } as const;

/** A pinned field's value: set here (it differs from its upstream) is bold on grey and names the upstream's. */
function PinnedValue({ line }: { line: PinnedLine }) {
  const { value, loading, failed } = line;
  if (failed)
    return (
      <Box component='span' data-testid='vx-detail-failed' sx={{ color: 'error.main', fontSize: 12.5, fontWeight: 600 }}>
        The value could not be read
      </Box>
    );
  if (!value)
    return loading ? (
      <Skeleton variant='text' width={64} data-testid='vx-detail-loading' />
    ) : (
      <Box component='span' sx={{ color: 'text.disabled' }}>
        —
      </Box>
    );
  if (value.state === 'absent')
    return (
      <Box
        component='span'
        sx={{ color: 'text.disabled', fontStyle: 'italic', fontSize: 12.5 }}
      >
        Not in this Variant
      </Box>
    );
  const override = value.state === 'override';
  return (
    <>
      <Box
        component='span'
        data-state={value.state}
        sx={{
          ...MONO,
          wordBreak: 'break-word',
          ...(override
            ? { bgcolor: 'grey.200', fontWeight: 700, px: 0.5, borderRadius: 0.5 }
            : { color: 'text.primary' }),
        }}
      >
        {value.value}
      </Box>
      {override && (
        <Box
          component='span'
          sx={{ display: 'block', mt: 0.25, fontSize: 12, color: 'text.secondary' }}
        >
          Set here. {value.upstreamName ?? 'Its upstream'} has{' '}
          <Box component='span' sx={MONO}>
            {value.upstream}
          </Box>
          .
        </Box>
      )}
    </>
  );
}

function Line({
  label,
  title = label,
  hint,
  kind,
  onName,
  children,
}: {
  label: string;
  /** The name in full, on hover. */
  title?: string;
  hint?: keyof typeof HINT;
  kind: 'pin' | 'column' | 'fact';
  /** The name is a button: it shows the field in Configuration. */
  onName?: () => void;
  children: ReactNode;
}) {
  return (
    <Box
      data-testid='vx-detail'
      data-kind={kind}
      data-label={label}
      sx={{
        display: 'grid',
        // One line of the list's grid: the names share one column, as wide as the longest (at most 40%).
        gridColumn: '1 / -1',
        gridTemplateColumns: 'subgrid',
        alignItems: 'baseline',
        py: 0.5,
      }}
    >
      <Box
        component='dt'
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
          minWidth: 0,
          m: 0,
          fontSize: 12.5,
          color: 'text.secondary',
        }}
      >
        {onName ? (
          <ButtonBase
            onClick={onName}
            title={`${title}\nShow it in Configuration`}
            data-testid='vx-detail-show'
            sx={{
              minWidth: 0,
              font: 'inherit',
              color: 'inherit',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              textDecoration: 'underline',
              textDecorationColor: 'transparent',
              textUnderlineOffset: 3,
              '&:hover, &.Mui-focusVisible': { color: 'primary.main', textDecorationColor: 'currentColor' },
            }}
          >
            {label}
          </ButtonBase>
        ) : (
          <Box
            component='span'
            sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            title={title}
          >
            {label}
          </Box>
        )}
        {hint && <Hint kind={hint} />}
      </Box>
      <Box
        component='dd'
        sx={{
          m: 0,
          minWidth: 0,
          fontSize: 13,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

/**
 * A row's details as name and value: the pinned fields first, then the lines given (the view's
 * columns, then the other facts). A quiet mark beside a name says the value is also on the table:
 * a pin for a pinned field, a column for a column.
 */
export function DetailsList({
  pinned = [],
  lines = [],
  testId = 'vx-details',
  onShowPin,
}: {
  pinned?: readonly PinnedLine[];
  lines?: readonly DetailLine[];
  testId?: string;
  /** A pinned field's name shows the field in Configuration. */
  onShowPin?: (pin: Pin) => void;
}) {
  return (
    <Box
      component='dl'
      data-testid={testId}
      sx={{
        m: 0,
        display: 'grid',
        gridTemplateColumns: 'fit-content(40%) minmax(0, 1fr)',
        columnGap: 3,
      }}
    >
      {pinned.map((line) => (
        <Line
          key={`pin:${line.pin.id}`}
          label={line.pin.label}
          title={`${line.pin.label}: ${line.pin.kind} ${line.pin.name} in ${line.pin.unit} (${line.pin.path})`}
          hint='pin'
          kind='pin'
          onName={onShowPin ? () => onShowPin(line.pin) : undefined}
        >
          <PinnedValue line={line} />
        </Line>
      ))}
      {lines.map(({ label, value, mono, column }, i) => (
        <Line
          key={`${i}:${label}`}
          label={label}
          hint={column ? 'column' : undefined}
          kind={column ? 'column' : 'fact'}
        >
          {value ? (
            <Box component='span' sx={mono ? MONO : undefined}>
              {value}
            </Box>
          ) : (
            <Box component='span' sx={{ color: 'text.disabled' }}>
              —
            </Box>
          )}
        </Line>
      ))}
    </Box>
  );
}
