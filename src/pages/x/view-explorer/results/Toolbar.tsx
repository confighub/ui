// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { forwardRef } from 'react';

import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import type { EntityKind } from '../model/types';
import { useResults } from '../state/results-context';
import { useRowSelection } from '../state/selection-context';
import { useWork } from '../state/useExplorer';
import { SelectionBar } from '../table/SelectionBar';
import { SaveActions } from '../tabs/SaveActions';
import { COMPACT, LABEL, TOOLBAR_CONTAINER } from './compact';
import { FilterChips } from './FilterChips';
import { ViewMenu } from './ViewMenu';

/**
 * The results toolbar: the View menu (layout, kind of row, Fold up to date),
 * the filters as chips while the filter column is shut, how many rows match,
 * and Save at the right end, the one place Save shows. While rows are picked,
 * the selection bar takes the left side in place of the View menu and the
 * chips, and its count replaces the row count. It is a size container: its
 * parts get smaller as it narrows (`compact.ts`), and it never wraps.
 */

const NOUN: Record<EntityKind, [string, string]> = {
  Unit: ['unit', 'units'],
  Space: ['space', 'spaces'],
  Resource: ['resource', 'resources'],
};

export const Toolbar = forwardRef<HTMLDivElement>(function Toolbar(_props, ref) {
  const { def, derived, filterColumnOpen } = useResults();
  const hasFilters = useWork().lenses.length > 0;
  const [one, many] = NOUN[def.entity];
  const { enabled, count } = useRowSelection();
  const selecting = enabled && count > 0;
  const shown = derived.rows.length;

  return (
    <Stack
      ref={ref}
      direction='row'
      alignItems='center'
      spacing={1}
      data-testid='vx-toolbar'
      sx={{
        minHeight: 48,
        px: 1.25,
        py: 0.75,
        borderBottom: 1,
        borderColor: 'divider',
        bgcolor: 'background.paper',
        flexShrink: 0,
        ...TOOLBAR_CONTAINER,
      }}
    >
      {/* First, and always rendered: its live region must never be remounted. */}
      <SelectionBar />
      {!selecting && <ViewMenu />}
      {!selecting && !filterColumnOpen && hasFilters && (
        <>
          <Divider orientation='vertical' flexItem sx={{ my: 0.75 }} />
          <FilterChips />
        </>
      )}
      <Box sx={{ flex: 1 }} />
      {!selecting && (
        <Typography
          variant='body2'
          color='text.secondary'
          title={`${shown} of ${derived.total} ${derived.total === 1 ? one : many}`}
          data-short={`${shown}/${derived.total}`}
          sx={{
            whiteSpace: 'nowrap',
            px: 0.5,
            // The short form is drawn, not written, so the element's text stays "M of M units".
            [COMPACT]: { [`& .${LABEL}`]: { display: 'none' }, '&::after': { content: 'attr(data-short)' } },
          }}
          data-testid='vx-count'
        >
          <span className={LABEL}>
            <Typography
              component='span'
              variant='body2'
              fontWeight={800}
              color='text.primary'
              sx={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {shown}
            </Typography>{' '}
            of {derived.total} {derived.total === 1 ? one : many}
          </span>
        </Typography>
      )}
      <SaveActions />
    </Stack>
  );
});
