// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useMemo } from 'react';

import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';

import type { PromotionLinkChange } from '../../x/apps/change-order/changeOrderChanges';
import { MoreRowsButton, SpaceNameList } from '../components/SpaceListing';
import { useCappedRows } from '../components/useCappedRows';
import { stageLinkCopy, stageLinkRows } from './stageLinkRows';

/**
 * The Links the stage's promotion would copy into its Spaces or archive there, under the
 * outcome boxes: a promotion changes a Space's Links as well as its Units. One row per
 * Link and what happens to it, naming the Spaces it happens in, capped. Nothing is drawn
 * when it changes none.
 */
export function StageLinkChanges({
  linkChangesBySpaceId,
  nameOfSpace,
}: {
  linkChangesBySpaceId: ReadonlyMap<string, readonly PromotionLinkChange[]>;
  nameOfSpace: (spaceId: string) => string;
}) {
  const rows = useMemo(
    () => stageLinkRows(linkChangesBySpaceId, nameOfSpace),
    [linkChangesBySpaceId, nameOfSpace],
  );
  const { visible, more, showAll } = useCappedRows(rows);
  if (rows.length === 0) return null;
  return (
    <Box sx={{ p: '0 16px 16px', '@media (max-width: 759.98px)': { p: '0 12px 12px' } }}>
      <Box
        data-testid='stage-link-changes'
        sx={{
          border: '1px solid var(--bd0)',
          borderRadius: 'var(--r-sm)',
          overflow: 'hidden',
          bgcolor: 'background.paper',
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            p: '10px 12px',
            bgcolor: 'var(--bg)',
            borderBottom: '1px solid var(--bd0)',
          }}
        >
          <Typography variant='h5' component='h4' sx={{ m: 0, color: 'text.primary' }}>
            {stageLinkCopy.heading}
          </Typography>
          <Chip size='small' label={stageLinkCopy.count(rows.length)} />
        </Box>
        <Box component='ul' sx={{ listStyle: 'none', m: 0, p: '8px 12px' }}>
          {visible.map((row) => (
            <Box
              component='li'
              key={`${row.action}:${row.slug}:${row.text}`}
              data-testid='stage-link-change'
              data-action={row.action}
              sx={{ py: '3px' }}
            >
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'baseline',
                  flexWrap: 'wrap',
                  gap: '4px 8px',
                }}
              >
                <Chip
                  size='small'
                  variant='outlined'
                  label={row.action === 'Archive' ? stageLinkCopy.archive : stageLinkCopy.copy}
                />
                <Box
                  component='span'
                  sx={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 12,
                    color: 'text.primary',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {row.slug}
                </Box>
                <Typography component='span' variant='body2' sx={{ color: 'text.secondary' }}>
                  {row.text}
                </Typography>
              </Box>
              <Typography
                component='div'
                variant='body2'
                sx={{ color: 'text.secondary', fontSize: 12, pl: '2px' }}
              >
                {stageLinkCopy.in} <SpaceNameList spaces={row.spaces} />
              </Typography>
            </Box>
          ))}
        </Box>
        <MoreRowsButton total={rows.length} more={more} noun='Link' onShow={showAll} />
      </Box>
    </Box>
  );
}
