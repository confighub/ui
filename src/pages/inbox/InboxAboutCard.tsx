// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { type ReactNode, useMemo } from 'react';

import type { InboxItem } from '@confighub/rtk-query';
import { Box, Paper, Typography } from '@mui/material';

import { SpaceNameList } from '../change-orders/components/SpaceListing';
import type { ListedSpace } from '../change-orders/components/spaceListLogic';
import { reviewTime } from '../change-orders/reviews/reviewCopy';
import { inboxWaitingText, inboxWhyYou } from './inboxText';
import { useInboxPeople } from './useInboxPeople';

export interface InboxAboutCardProps {
  item: InboxItem;
  askerName: string | undefined;
  /** What the author wrote; shown as plain text, never as markup. */
  description: string | undefined;
  creatorUserId: string | undefined;
  createdAt: string | undefined;
}

function Fact({
  label,
  children,
  testId,
}: {
  label: string;
  children: ReactNode;
  testId: string;
}) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: '96px minmax(0, 1fr)',
        gap: 2,
        alignItems: 'baseline',
      }}
    >
      <Typography variant='body2' sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography variant='body2' data-testid={testId} sx={{ overflowWrap: 'anywhere' }}>
        {children}
      </Typography>
    </Box>
  );
}

/** The Description card: what the change is and why, who wrote it, and why the review waits for you. */
export function InboxAboutCard({
  item,
  askerName,
  description,
  creatorUserId,
  createdAt,
}: InboxAboutCardProps) {
  const nameOf = useInboxPeople([creatorUserId]);
  const creator = nameOf(creatorUserId);
  const byline = [creator, createdAt ? reviewTime(createdAt) : undefined]
    .filter(Boolean)
    .join(', ');
  const why = inboxWhyYou(
    item,
    askerName,
    item.RequestedAt ? reviewTime(item.RequestedAt) : undefined,
  );
  const waiting = inboxWaitingText(item);
  const named = useMemo<ListedSpace[]>(
    () =>
      (item.Spaces ?? []).flatMap((space) =>
        space.SpaceID && space.Slug ? [{ spaceId: space.SpaceID, name: space.Slug }] : [],
      ),
    [item.Spaces],
  );
  // SpaceCount counts every waiting Space; Spaces names only the ones the caller may view.
  const hidden = Math.max(0, (item.SpaceCount ?? named.length) - named.length);
  const hiddenText = `${hidden} you cannot view`;

  return (
    <Paper elevation={2} data-testid='about-card' sx={{ minWidth: 0 }}>
      <Box sx={{ p: '12px 16px', borderBottom: '1px solid var(--bd0)' }}>
        <Typography variant='h4' component='h3'>
          Description
        </Typography>
      </Box>
      <Box sx={{ p: '12px 16px', display: 'grid', gap: 1.5 }}>
        {description ? (
          <Typography
            variant='body2'
            data-testid='description'
            sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
          >
            {description}
          </Typography>
        ) : (
          <Typography
            variant='body2'
            data-testid='description'
            sx={{ color: 'text.secondary' }}
          >
            No description.
          </Typography>
        )}
        {byline ? (
          <Typography
            variant='body2'
            data-testid='description-byline'
            sx={{ fontSize: 12, color: 'text.secondary' }}
          >
            {byline}
          </Typography>
        ) : null}
        <Box sx={{ display: 'grid', gap: 0.75 }}>
          {why ? (
            <Fact label='Why you' testId='review-why'>
              {why}
            </Fact>
          ) : null}
          {waiting ? (
            <Fact label='Waiting' testId='review-waiting'>
              {waiting} {named.length > 0 ? <SpaceNameList spaces={named} /> : null}
              {hidden > 0 ? (named.length > 0 ? `, and ${hiddenText}` : hiddenText) : null}
            </Fact>
          ) : null}
        </Box>
      </Box>
    </Paper>
  );
}
