// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { memo } from 'react';

import { markStyle } from '@/pages/x/apps/flow-graph/fold/markStyle';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';

/**
 * A group's up-to-date Variants folded into one line: "12 up to date", with the quiet mark of the
 * rail and the lineage map. A click opens it, and the Variants follow it; another folds them again.
 */
export const QuietRow = memo(function QuietRow({
  foldKey,
  count,
  open,
  lead,
  rowIndex,
  onToggle,
}: {
  foldKey: string;
  count: number;
  open: boolean;
  /** The table's checkbox track, which the line is moved right by. */
  lead: number;
  rowIndex: number;
  onToggle: (key: string) => void;
}) {
  return (
    <Box
      role='row'
      aria-rowindex={rowIndex}
      data-testid='vx-quiet-row'
      data-fold-key={foldKey}
      data-open={open}
      sx={{
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        borderBottom: 1,
        borderColor: 'grey.200',
        bgcolor: 'background.paper',
      }}
    >
      {/* One cell across the row, so the line is a row of the grid and the toggle keeps its button role. */}
      <Box
        role='gridcell'
        sx={{ height: '100%', display: 'flex', alignItems: 'center', minWidth: 0 }}
      >
        <ButtonBase
          aria-expanded={open}
          aria-label={`${open ? 'Fold' : 'Show'} ${count} up-to-date Variants`}
          data-testid='vx-quiet-toggle'
          onClick={() => onToggle(foldKey)}
          sx={{
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            pl: `${lead + 8}px`,
            pr: 1.5,
            fontSize: 13,
            color: 'text.secondary',
            '&:hover': { color: 'text.primary' },
            '&.Mui-focusVisible': {
              outline: 2,
              outlineColor: 'primary.main',
              outlineOffset: -2,
            },
          }}
        >
          <ChevronRightIcon
            sx={{
              fontSize: 16,
              color: 'text.disabled',
              transition: 'transform 150ms',
              '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
              transform: open ? 'rotate(90deg)' : 'none',
            }}
          />
          <Box
            component='span'
            aria-hidden
            sx={{
              width: 8,
              height: 8,
              borderRadius: '2px',
              flexShrink: 0,
              ...markStyle('quiet'),
            }}
          />
          <span>
            <Box component='b' sx={{ color: 'text.primary', fontWeight: 500 }}>
              {count}
            </Box>{' '}
            up to date
          </span>
        </ButtonBase>
      </Box>
    </Box>
  );
});
