// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { ReactNode } from 'react';

import Box from '@mui/material/Box';
import { GridToolbarContainer } from '@mui/x-data-grid';

import { ResetTableButton } from '../../common/ResetTableButton';

interface DataGridToolbarProps {
  hasStateChanged: boolean;
  onResetState: () => void;
  /** Filters, shown beside the Reset button and wrapping onto more lines when they need the room. */
  filterElement?: ReactNode;
  children?: ReactNode;
}

export const DataGridToolbar = ({
  hasStateChanged,
  onResetState,
  filterElement,
  children,
}: DataGridToolbarProps) => {
  return (
    <GridToolbarContainer sx={{ justifyContent: 'space-between', alignItems: 'flex-start', backgroundColor: 'white' }}>
      <Box sx={{ ml: 1, mt: 1, mb: 1.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, flex: 1, minWidth: 0 }}>
        <ResetTableButton onClick={onResetState} disabled={!hasStateChanged} />
        {filterElement}
      </Box>
      <Box sx={{ display: 'flex', gap: 1 }}>{children}</Box>
    </GridToolbarContainer>
  );
};
