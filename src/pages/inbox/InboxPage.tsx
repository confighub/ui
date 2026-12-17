// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';

import { tokens } from '@/components/theme-provider/ThemeProvider';
import { formatRelative } from '@/utility/date-format';
import { type InboxItem, useListInboxItemsQuery } from '@confighub/rtk-query';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import PersonOutlineIcon from '@mui/icons-material/PersonOutline';
import { Alert, Box, Button, Link, Skeleton, Snackbar, Typography } from '@mui/material';

import { InboxChangeOrderPane } from './InboxChangeOrderPane';
import { InboxChangeSetPane } from './InboxChangeSetPane';
import {
  inboxItemHref,
  inboxOpenHref,
  inboxOpenLabel,
  inboxQuestion,
  inboxRowFacts,
} from './inboxText';
import { useInboxPeople } from './useInboxPeople';

function InboxRow({
  item,
  selected,
  askerName,
}: {
  item: InboxItem;
  selected: boolean;
  askerName: string | undefined;
}) {
  return (
    <Box
      component={RouterLink}
      to={inboxItemHref(item.InboxItemID ?? '')}
      role='option'
      aria-selected={selected}
      data-testid='inbox-row'
      sx={{
        display: 'grid',
        gridTemplateColumns: '20px minmax(0, 1fr) auto',
        columnGap: 1,
        p: '10px 12px',
        mx: 1,
        borderRadius: `${tokens.rSm}px`,
        border: '1px solid',
        borderColor: selected ? tokens.rust : 'transparent',
        bgcolor: selected ? tokens.rustBg : 'transparent',
        color: 'inherit',
        textDecoration: 'none',
        '&:hover': { bgcolor: selected ? tokens.rustBg : tokens.bgHover },
        '&:focus-visible': { outline: `2px solid ${tokens.rustFocus}`, outlineOffset: 1 },
      }}
    >
      <PersonOutlineIcon sx={{ fontSize: 16, mt: '2px', color: tokens.rust }} />
      <Box sx={{ minWidth: 0 }}>
        <Typography
          component='span'
          variant='body2'
          data-testid='row-title'
          sx={{ fontWeight: 700, overflowWrap: 'anywhere', mr: 1 }}
        >
          {item.SubjectSlug}
        </Typography>
        <Typography
          component='span'
          variant='body2'
          sx={{ fontSize: 12, color: 'text.secondary', overflowWrap: 'anywhere' }}
        >
          {item.SubjectSpaceSlug}
        </Typography>
        <Typography
          variant='body2'
          component='p'
          data-testid='row-facts'
          sx={{ fontSize: 12.5, mt: 0.25, color: 'text.secondary', overflowWrap: 'anywhere' }}
        >
          {inboxRowFacts(item, askerName)}
        </Typography>
      </Box>
      <Typography
        variant='body2'
        data-testid='row-time'
        sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}
      >
        {formatRelative(item.WaitingSince)}
      </Typography>
    </Box>
  );
}

function Centered({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <Box
      data-testid={testId}
      sx={{ flex: 1, display: 'grid', placeItems: 'center', p: 4, textAlign: 'center' }}
    >
      <Box>{children}</Box>
    </Box>
  );
}

/**
 * The personal inbox: the reviews that wait for you, longest wait first, and the selected one in
 * full beside them, where you approve, reject or comment without leaving.
 */
export default function InboxPage() {
  const inbox = useListInboxItemsQuery(undefined, {
    pollingInterval: 60_000,
    refetchOnFocus: true,
  });
  const items = useMemo(() => inbox.data?.Items ?? [], [inbox.data?.Items]);
  const [params] = useSearchParams();
  const selectedId = params.get('item');
  const found = items.find((item) => item.InboxItemID === selectedId);
  const selected = found ?? items[0];
  /*
   * The review you last acted on in a pane. When it leaves the list, that is your doing; any other
   * review the address names that is not listed was decided by someone else or is not yours, and
   * the page says so before it shows the next one.
   */
  const [actedOn, setActedOn] = useState<string | undefined>(undefined);
  const gone =
    inbox.isSuccess && selectedId !== null && found === undefined && selectedId !== actedOn;
  const nameOf = useInboxPeople(
    useMemo(() => items.map((item) => item.RequestedByUserID), [items]),
  );
  // A pane's message can be a failure, so no toast is shown as a success.
  const [toast, setToast] = useState<string | null>(null);
  const refetch = inbox.refetch;
  const selectedKey = selected?.InboxItemID;

  const onRecorded = useCallback(
    (result: 'Pass' | 'Fail') => {
      setActedOn(selectedKey);
      setToast(result === 'Pass' ? 'Approval recorded.' : 'Rejection recorded.');
      void refetch();
    },
    [refetch, selectedKey],
  );
  const onNotice = useCallback(
    (message: string) => {
      setActedOn(selectedKey);
      setToast(message);
      void refetch();
    },
    [refetch, selectedKey],
  );

  const list = (
    <Box
      data-testid='inbox-list'
      sx={{
        width: 'clamp(320px, 33%, 440px)',
        flexShrink: 0,
        borderRight: '1px solid var(--bd0)',
        bgcolor: 'background.paper',
        overflowY: 'auto',
        pb: 2,
      }}
    >
      <Typography
        variant='h1'
        data-testid='inbox-heading'
        sx={{ fontSize: 22, fontWeight: 700, p: '20px 20px 12px' }}
      >
        Inbox
      </Typography>
      {inbox.isLoading ? (
        <Box data-testid='loading-rows' sx={{ px: 2, display: 'grid', gap: 1 }}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} variant='rounded' height={56} />
          ))}
        </Box>
      ) : items.length > 0 ? (
        <>
          <Typography
            variant='body2'
            data-testid='group-needs-you-head'
            sx={{
              fontWeight: 700,
              px: '20px',
              pb: 1,
              position: 'sticky',
              top: 0,
              bgcolor: 'background.paper',
              zIndex: 1,
            }}
          >
            Needs you{' '}
            <Box component='span' sx={{ color: 'text.secondary', fontWeight: 400, ml: 0.5 }}>
              {items.length}
            </Box>
          </Typography>
          <Box role='listbox' aria-label='Needs you' sx={{ display: 'grid', gap: 0.5 }}>
            {items.map((item) => (
              <InboxRow
                key={item.InboxItemID}
                item={item}
                selected={item.InboxItemID === selected?.InboxItemID}
                askerName={nameOf(item.RequestedByUserID)}
              />
            ))}
          </Box>
        </>
      ) : null}
    </Box>
  );

  let pane: ReactNode;
  if (inbox.isLoading) {
    pane = (
      <Box data-testid='loading-pane' sx={{ p: 3, display: 'grid', gap: 2 }}>
        <Skeleton variant='text' width='60%' height={36} />
        <Skeleton variant='rounded' height={160} />
        <Skeleton variant='rounded' height={240} />
      </Box>
    );
  } else if (inbox.isError) {
    pane = (
      <Centered testId='error-state'>
        <Typography variant='body1' sx={{ mb: 2 }}>
          Could not load your inbox.
        </Typography>
        <Button variant='outlined' data-testid='error-retry' onClick={() => void refetch()}>
          Try again
        </Button>
      </Centered>
    );
  } else if (selected === undefined) {
    pane = (
      <Centered testId='empty-state'>
        <Typography variant='h3' component='p'>
          Nothing needs you
        </Typography>
      </Centered>
    );
  } else {
    pane = (
      <Box
        data-testid='detail-scroll'
        sx={{ p: 3, maxWidth: '64rem', display: 'grid', gap: 2, alignContent: 'start' }}
      >
        <Box>
          <Typography
            variant='h2'
            data-testid='pane-question'
            sx={{ fontSize: 20, fontWeight: 700, overflowWrap: 'anywhere' }}
          >
            {inboxQuestion(selected)}
          </Typography>
          <Box
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'baseline',
              columnGap: 2,
              rowGap: 0.5,
              mt: 0.5,
            }}
          >
            <Typography
              variant='body2'
              data-testid='pane-meta'
              sx={{ fontFamily: tokens.fontMono, fontSize: 12, color: 'text.secondary' }}
            >
              {selected.SubjectSpaceSlug}
            </Typography>
            <Link
              component={RouterLink}
              to={inboxOpenHref(selected)}
              data-testid='decide-open-link'
              variant='body2'
              sx={{ display: 'inline-flex', alignItems: 'center', fontWeight: 600 }}
            >
              {inboxOpenLabel(selected)}
              <ChevronRightIcon sx={{ fontSize: 16 }} />
            </Link>
          </Box>
        </Box>
        {selected.SubjectType === 'ChangeSet' ? (
          <InboxChangeSetPane key={selected.InboxItemID} item={selected} onNotice={onNotice} />
        ) : (
          <InboxChangeOrderPane
            key={selected.InboxItemID}
            item={selected}
            askerName={nameOf(selected.RequestedByUserID)}
            onRecorded={onRecorded}
            onNotice={onNotice}
          />
        )}
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flex: 1, minHeight: 0, width: '100%' }}>
      {list}
      <Box data-testid='detail-pane' sx={{ flex: 1, minWidth: 0, overflowY: 'auto' }}>
        {inbox.data?.Cut ? (
          <Alert severity='info' sx={{ m: 2, mb: 0 }}>
            More reviews wait than the inbox shows. The longest waits are listed.
          </Alert>
        ) : null}
        {gone ? (
          <Alert severity='info' sx={{ m: 2, mb: 0 }} data-testid='gone-notice'>
            {selected === undefined
              ? 'That review no longer waits for you.'
              : 'That review no longer waits for you. This is the next one.'}
          </Alert>
        ) : null}
        {pane}
      </Box>
      <Snackbar
        open={toast !== null}
        autoHideDuration={5000}
        onClose={() => setToast(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity='info' onClose={() => setToast(null)} data-testid='toast'>
          {toast}
        </Alert>
      </Snackbar>
    </Box>
  );
}
