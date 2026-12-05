// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { memo } from 'react';

import { MARK_LABEL, markStyle } from '@/pages/x/apps/flow-graph/fold/markStyle';
import type { ExtendedSpaceRead } from '@confighub/rtk-query';
import Box from '@mui/material/Box';
import { useTheme } from '@mui/material/styles';

import { rowStatus, toneOf } from '../layouts/matrix/matrix-model';
import type { EntityRow } from '../model/fields';
import type { EntityKind } from '../model/types';
import { markOf } from '../variant-panel/lineage';

/** The rail's last column: the row's status as a mark. */
export const RAIL_MARK_COLUMN = 'vx:rail-mark';

const markSx = { width: 8, height: 8, borderRadius: '50%', flexShrink: 0 } as const;

/**
 * A row's status in the rail, where there is no room for the Status column's words; its name on
 * hover and for assistive technology. A Space shows the worst condition its Units' counts show, in
 * the marks of the Components view and of the lineage map beside it (a ring for Gated); a Space
 * read without its counts shows none, since its status is not known. Other rows take the Status
 * column's colours.
 */
export const RailMark = memo(function RailMark({
  entity,
  row,
}: {
  entity: EntityKind;
  row: EntityRow;
}) {
  const theme = useTheme();
  if (entity === 'Space') {
    const kind = markOf(row as ExtendedSpaceRead);
    if (!kind) return null;
    return (
      <Box
        component='span'
        role='img'
        title={MARK_LABEL[kind]}
        aria-label={MARK_LABEL[kind]}
        data-testid='vx-rail-mark'
        data-status={kind}
        sx={{ ...markSx, borderRadius: kind === 'gated' ? '50%' : '2px', ...markStyle(kind) }}
      />
    );
  }
  const status = rowStatus(entity)(row);
  const tone = toneOf(entity, status);
  const color = tone === 'grey' ? theme.palette.text.disabled : theme.palette[tone].main;
  return (
    <Box
      component='span'
      role='img'
      title={status}
      aria-label={status}
      data-testid='vx-rail-mark'
      data-status={status}
      sx={{ ...markSx, bgcolor: color }}
    />
  );
});
