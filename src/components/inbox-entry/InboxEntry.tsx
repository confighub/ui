// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { Link as RouterLink } from 'react-router-dom';

import { tokens } from '@/components/theme-provider/ThemeProvider';
import { ROUTE_INBOX, inboxEntryLabel } from '@/pages/inbox/inboxText';
import { useListInboxItemsQuery } from '@confighub/rtk-query';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import { Box, ButtonBase } from '@mui/material';

/**
 * The inbox entry in the top bar: the inbox icon and how many reviews wait for you. The count is
 * shown only once the inbox is read, and only when something waits: loading and a failed read show
 * no number, never 0.
 */
export function InboxEntry() {
  const inbox = useListInboxItemsQuery(undefined, {
    pollingInterval: 60_000,
    refetchOnFocus: true,
  });
  const count = inbox.isSuccess ? (inbox.data?.Items?.length ?? 0) : undefined;
  const shown = count !== undefined && count > 0;
  return (
    <ButtonBase
      component={RouterLink}
      to={ROUTE_INBOX}
      aria-label={inboxEntryLabel(count)}
      title={inboxEntryLabel(count)}
      data-testid='inbox-entry'
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1,
        py: 0.75,
        borderRadius: 1,
        color: 'white',
        flexShrink: 0,
        '&:hover': { bgcolor: 'rgba(255,255,255,0.1)' },
        '&:focus-visible': { outline: '2px solid white', outlineOffset: 1 },
      }}
    >
      <InboxOutlinedIcon sx={{ fontSize: 22 }} />
      {shown ? (
        <Box
          component='span'
          data-testid='inbox-entry-count'
          sx={{
            minWidth: 20,
            height: 20,
            px: 0.5,
            borderRadius: `${tokens.rPill}px`,
            bgcolor: tokens.surface,
            color: tokens.rust,
            fontSize: 12,
            fontWeight: 700,
            lineHeight: '20px',
            textAlign: 'center',
          }}
        >
          {count}
        </Box>
      ) : null}
    </ButtonBase>
  );
}
