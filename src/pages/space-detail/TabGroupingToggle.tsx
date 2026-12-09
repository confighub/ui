// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The toggle at the end of the Space page's tab row: groups the tabs by content (one tab for
 * each kind of thing) or by intent (one tab for each job).
 */
import { consoleTokens as T } from '@/pages/change-orders/consoleStyle';
import Box from '@mui/material/Box';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';

import { TAB_GROUPINGS, type TabGrouping } from './spaceTabs';

export interface TabGroupingToggleProps {
  value: TabGrouping;
  onChange: (next: TabGrouping) => void;
}

export function TabGroupingToggle({ value, onChange }: TabGroupingToggleProps) {
  return (
    <Box
      sx={{ display: 'flex', alignItems: 'center', alignSelf: 'center', gap: 1, flex: 'none' }}
    >
      <Box
        component='span'
        id='space-tab-grouping-label'
        sx={{ fontSize: 11.5, color: T.ink3, whiteSpace: 'nowrap' }}
      >
        Group tabs by
      </Box>
      <ToggleButtonGroup
        size='small'
        exclusive
        color='primary'
        value={value}
        onChange={(_, next: TabGrouping | null) => {
          if (next) onChange(next);
        }}
        aria-labelledby='space-tab-grouping-label'
        data-testid='space-tab-grouping'
      >
        {TAB_GROUPINGS.map((g) => (
          <Tooltip key={g.id} title={g.hint}>
            <ToggleButton
              value={g.id}
              data-testid={`space-tab-grouping-${g.id}`}
              sx={{ textTransform: 'none', py: 0.25, px: 1.25, fontSize: 12 }}
            >
              {g.label}
            </ToggleButton>
          </Tooltip>
        ))}
      </ToggleButtonGroup>
    </Box>
  );
}
