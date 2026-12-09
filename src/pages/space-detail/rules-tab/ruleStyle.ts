// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/** The columns of the Rules table and the text cut its cells share. */

export const CUT = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
} as const;
const HIDE_NARROW = { '@media (max-width: 1000px)': { display: 'none' } } as const;

/** The columns of the Rules table, shared by its head and every row. */
export const RULES_GRID = {
  display: 'grid',
  alignItems: 'center',
  gap: '0 14px',
  padding: '0 14px',
  gridTemplateColumns:
    'minmax(200px, 2.3fr) minmax(180px, 3.2fr) minmax(110px, 1fr) minmax(150px, 1.1fr) minmax(84px, .7fr)',
  '@media (max-width: 1000px)': {
    gridTemplateColumns: 'minmax(180px, 2fr) minmax(110px, 1fr) minmax(150px, 1.2fr)',
  },
} as const;
export const WHAT_SX = HIDE_NARROW;
export const UPDATED_SX = { ...HIDE_NARROW, textAlign: 'right' } as const;
