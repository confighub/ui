// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useDroppable } from '@dnd-kit/core';
import FilterAltOutlinedIcon from '@mui/icons-material/FilterAltOutlined';
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';

import { GROUP_DROP_DATA, GROUP_RAIL_DROP_ID, useHeaderDrag } from './groupDnd';

/**
 * The column folded to 36 px: open it, add a filter, and the group icon, which
 * also takes a dropped column header. The filters themselves are chips in the
 * toolbar while the column is folded. A click anywhere else opens the column.
 */

interface LensRailProps {
  groupLevels: number;
  onExpand: () => void;
  onExpandToFilter: () => void;
}

export function LensRail({ groupLevels, onExpand, onExpandToFilter }: LensRailProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: GROUP_RAIL_DROP_ID,
    data: GROUP_DROP_DATA,
  });
  const headerDrag = useHeaderDrag();

  return (
    <Stack
      alignItems='center'
      spacing={0.75}
      data-testid='vx-lens-rail'
      onClick={(e) => {
        // A click on the rail's background opens the column; its buttons handle their own clicks.
        if (e.target === e.currentTarget) onExpand();
      }}
      sx={{ width: 36, height: '100%', pt: 1.25, cursor: 'pointer' }}
    >
      <Tooltip title='Expand  \' placement='right'>
        <IconButton
          size='small'
          aria-label='Expand the filter column'
          onClick={onExpand}
          data-testid='vx-rail-expand'
          sx={{ width: 30, height: 30 }}
        >
          <KeyboardDoubleArrowRightIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </Tooltip>
      <Tooltip title='Add a filter  /' placement='right'>
        <IconButton
          size='small'
          aria-label='Add a filter'
          onClick={onExpandToFilter}
          data-testid='vx-rail-filter'
          sx={{ width: 30, height: 30 }}
        >
          <FilterAltOutlinedIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </Tooltip>
      <Box sx={{ width: 16, borderTop: 1, borderColor: 'divider', my: 0.5 }} />
      <Tooltip title='Group (drop a column here)' placement='right'>
        <IconButton
          ref={setNodeRef}
          size='small'
          aria-label='Group'
          onClick={onExpand}
          data-testid='vx-rail-group'
          sx={{
            width: 30,
            height: 30,
            color: headerDrag.active ? 'primary.main' : undefined,
            bgcolor: headerDrag.active ? 'primary.light' : undefined,
            boxShadow: isOver ? '0 0 0 2px var(--rust)' : 'none',
          }}
        >
          <Badge
            badgeContent={groupLevels || null}
            color='default'
            sx={{
              // Above and right of the icon, with a ring in the rail's colour, so it never covers the icon.
              '& .MuiBadge-badge': {
                top: -3,
                right: -5,
                fontSize: 10,
                height: 16,
                minWidth: 16,
                bgcolor: 'text.primary',
                color: 'background.paper',
                boxShadow: (t) => `0 0 0 2px ${t.palette.background.default}`,
              },
            }}
          >
            <LayersOutlinedIcon sx={{ fontSize: 16 }} />
          </Badge>
        </IconButton>
      </Tooltip>
    </Stack>
  );
}
