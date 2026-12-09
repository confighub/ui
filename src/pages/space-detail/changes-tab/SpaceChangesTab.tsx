// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Space page's Changes tab: one history of the Space, newest first. ChangeOrders that reached
 * it, its own Revisions, its Releases and its ChangeSets, in one table, with a filter by kind.
 * A state word shows only where one matters: In progress, Open, Live.
 *
 * The lists are paged on their own and merged in `model/spaceChanges.ts`, which also says which
 * of them "Show older" reads further. The filter is in the address (`?show=releases`).
 */
import { type ReactNode, useCallback, useMemo } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';

import { When } from '@/components/console-detail/ConsoleDetail';
import {
  ConsoleTable,
  type ConsoleTableColumn,
} from '@/components/console-table/ConsoleTable';
import { useListUsersByIdChunkedQuery } from '@/hooks/chunkedQueriesApi';
import { spaceFilteredPath } from '@/hooks/useSpaceParam';
import type { HistoryUser } from '@/pages/change-orders/changeOrderHistory';
import { ConsoleEmpty } from '@/pages/change-orders/components/ConsoleParts';
import {
  ABOVE_ROW_LINK_SX,
  ROW_LINK_SX,
  R_MICRO,
  R_SURFACE,
  consoleTokens as T,
  controlSx,
} from '@/pages/change-orders/consoleStyle';
import { getApiErrorMessage } from '@/utility/error-functions';
import type { ChangeOrderRead, SpaceRead } from '@confighub/rtk-query';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import {
  CHANGES_FILTERS,
  type ChangeSource,
  type ChangeStatus,
  type ChangesFilter,
  NO_DESCRIPTION,
  type SpaceChange,
  changeOrderIdsOf,
  changeSetUserIdsOf,
  noChangesText,
  parseChangesFilter,
  sourcesOf,
  spaceChanges,
} from '../model/spaceChanges';
import { nameIds } from '../model/readableText';
import { useSpaceSlugs } from '../useSpaceSlugs';
import {
  useListSpaceChangeChangeSetPagesInfiniteQuery,
  useListSpaceChangeOrdersByIdQuery,
  useListSpaceChangeReleasePagesInfiniteQuery,
  useListSpaceChangeRevisionPagesInfiniteQuery,
} from './spaceChangesApi';

/** The address parameter that holds the filter. Absent is All. */
export const CHANGES_FILTER_PARAM = 'show';

export interface SpaceChangesTabProps {
  space: SpaceRead;
  /**
   * The filters the table offers, All first; every filter when not given. With one, the table
   * shows only that kind, under `title`, and reads only its list.
   */
  filters?: readonly ChangesFilter[];
  /** The heading of a table with one filter, such as "ChangeSets". */
  title?: string;
}

const ALL_FILTERS: readonly ChangesFilter[] = CHANGES_FILTERS.map((f) => f.value);

const CUT = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;
const CELL_SX = { fontSize: 12.5, lineHeight: T.lh, color: T.ink2, ...CUT } as const;
const DIM_SX = { color: T.ink3 } as const;
const NAME_SX = {
  fontSize: 12.5,
  lineHeight: T.lh,
  fontWeight: 500,
  color: T.ink,
  minWidth: 0,
  flex: '0 1 auto',
  ...CUT,
} as const;
const SLUG_SX = { ...NAME_SX, fontFamily: T.mono, fontSize: 13 } as const;
const LINK_SX = {
  fontSize: 12.5,
  lineHeight: T.lh,
  color: T.action,
  textDecoration: 'none',
  '&:hover': { textDecoration: 'underline' },
  '&:focus-visible': {
    outline: `2px solid ${T.focus}`,
    outlineOffset: 2,
    borderRadius: R_MICRO,
  },
} as const;

const GRID = {
  gap: '0 14px',
  padding: '0 14px',
  display: 'grid',
  alignItems: 'center',
  gridTemplateColumns:
    'minmax(96px, .8fr) minmax(84px, .7fr) minmax(180px, 2.4fr) minmax(160px, 3fr) minmax(72px, .7fr) minmax(96px, 1.1fr)',
  '@media (max-width: 1000px)': {
    gridTemplateColumns: 'minmax(96px, .8fr) minmax(180px, 2fr) minmax(96px, 1fr)',
  },
} as const;
const HIDE_NARROW = { '@media (max-width: 1000px)': { display: 'none' } } as const;

const STATUS_TONES = {
  progress: { color: T.progressInk, background: T.progressSoft },
  ok: { color: T.ok, background: T.okSoft },
} as const;

function StatusCell({ status }: { status: ChangeStatus | undefined }) {
  if (!status) return null;
  if (status.kind !== 'word')
    return (
      <Typography component='span' sx={{ ...CELL_SX, ...DIM_SX, display: 'block' }}>
        {status.kind === 'reading' ? 'Reading…' : 'State unknown'}
      </Typography>
    );
  return (
    <Box
      component='span'
      sx={{
        ...STATUS_TONES[status.tone],
        display: 'inline-block',
        fontSize: 11.5,
        lineHeight: T.lh,
        fontWeight: 600,
        padding: '1px 7px',
        borderRadius: '999px',
        whiteSpace: 'nowrap',
      }}
    >
      {status.word}
    </Box>
  );
}

function ChangeCell({ change }: { change: SpaceChange }) {
  // The name keeps its room and the words after it ("to <Target>") give way first.
  const nameSx = { ...(change.nameIsSlug ? SLUG_SX : NAME_SX), flexShrink: 0, maxWidth: '100%' };
  return (
    <Stack direction='row' alignItems='baseline' sx={{ gap: '6px', minWidth: 0 }}>
      {change.href ? (
        <Typography
          component={RouterLink}
          to={change.href}
          title={change.name}
          sx={{ ...ROW_LINK_SX, ...nameSx }}
        >
          {change.name}
        </Typography>
      ) : (
        <Typography component='span' title={change.name} sx={nameSx}>
          {change.name}
        </Typography>
      )}
      {change.verb ? (
        <Typography
          component='span'
          title={change.verb}
          sx={{ ...CELL_SX, ...DIM_SX, ...ABOVE_ROW_LINK_SX, flex: '0 10 auto', minWidth: 0 }}
        >
          {change.verb}
        </Typography>
      ) : null}
    </Stack>
  );
}

function DetailCell({ change }: { change: SpaceChange }) {
  const units = change.units.join(', ');
  const text = change.detail || NO_DESCRIPTION;
  const full = [units, [text, change.note].filter(Boolean).join(', ')]
    .filter(Boolean)
    .join(' · ');
  return (
    <Typography
      component='span'
      title={full}
      sx={{ ...CELL_SX, ...ABOVE_ROW_LINK_SX, display: 'block' }}
    >
      {units ? (
        <>
          <Box component='span' sx={{ fontFamily: T.mono, fontSize: 12 }}>
            {units}
          </Box>
          <Box component='span' sx={DIM_SX}>
            {' · '}
          </Box>
        </>
      ) : null}
      <Box component='span' sx={change.detail ? undefined : DIM_SX}>
        {text}
      </Box>
      {change.note ? (
        <Box component='span' sx={DIM_SX}>
          {`, ${change.note}`}
        </Box>
      ) : null}
    </Typography>
  );
}

const COLUMNS: ConsoleTableColumn<SpaceChange>[] = [
  {
    id: 'when',
    header: 'When',
    cell: (change) => (
      <Typography
        component='span'
        sx={{
          ...CELL_SX,
          ...ABOVE_ROW_LINK_SX,
          display: 'block',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <When value={change.at} never='' />
      </Typography>
    ),
  },
  {
    id: 'type',
    header: 'Type',
    sx: HIDE_NARROW,
    cell: (change) => (
      <Typography component='span' sx={{ ...CELL_SX, display: 'block' }}>
        {change.kind}
      </Typography>
    ),
  },
  { id: 'change', header: 'Change', cell: (change) => <ChangeCell change={change} /> },
  {
    id: 'detail',
    header: 'Detail',
    sx: HIDE_NARROW,
    cell: (change) => <DetailCell change={change} />,
  },
  {
    id: 'by',
    header: 'By',
    sx: HIDE_NARROW,
    cell: (change) => (
      <Typography
        component='span'
        title={change.by.name}
        sx={{
          ...CELL_SX,
          ...ABOVE_ROW_LINK_SX,
          display: 'block',
          ...(change.by.kind === 'person' ? {} : DIM_SX),
        }}
      >
        {change.by.name}
      </Typography>
    ),
  },
  { id: 'status', header: 'Status', cell: (change) => <StatusCell status={change.status} /> },
];

/** All, ChangeOrders, Releases, ChangeSets, Revisions: one pressed at a time. */
function FilterButtons({
  value,
  offered,
  onChange,
}: {
  value: ChangesFilter;
  offered: readonly ChangesFilter[];
  onChange: (filter: ChangesFilter) => void;
}) {
  return (
    <Box
      role='group'
      aria-label='Show'
      sx={{
        display: 'inline-flex',
        gap: '2px',
        padding: '2px',
        border: `1px solid ${T.line}`,
        borderRadius: '6px',
        background: T.surface,
      }}
    >
      {CHANGES_FILTERS.filter((f) => offered.includes(f.value)).map((f) => {
        const pressed = f.value === value;
        return (
          <Box
            key={f.value}
            component='button'
            type='button'
            aria-pressed={pressed}
            onClick={() => onChange(f.value)}
            sx={{
              all: 'unset',
              boxSizing: 'border-box',
              height: 26,
              padding: '0 10px',
              borderRadius: '4px',
              cursor: 'pointer',
              fontFamily: T.sans,
              fontSize: 12.5,
              lineHeight: '26px',
              fontWeight: pressed ? 600 : 500,
              color: pressed ? T.ink : T.ink2,
              background: pressed ? T.actionSoft : 'transparent',
              boxShadow: pressed ? `inset 0 0 0 1.5px ${T.action}` : 'none',
              '&:hover': { color: T.ink, background: pressed ? T.actionSoft : T.surfaceHover },
              '&:focus-visible': { outline: `2px solid ${T.focus}`, outlineOffset: 2 },
            }}
          >
            {f.label}
          </Box>
        );
      })}
    </Box>
  );
}

function ShowOlderButton({ reading, onClick }: { reading: boolean; onClick: () => void }) {
  return (
    <Button variant='text' size='small' onClick={onClick} disabled={reading}>
      {reading ? 'Reading…' : 'Show older'}
    </Button>
  );
}

const Retry = ({ onClick }: { onClick: () => void }) => (
  <Box component='button' type='button' onClick={onClick} sx={controlSx('quiet', true)}>
    Retry
  </Box>
);

export function SpaceChangesTab({ space, filters = ALL_FILTERS, title }: SpaceChangesTabProps) {
  const spaceId = space.SpaceID ?? '';
  const skip = spaceId === '';
  const fixed = filters.length === 1 ? filters[0] : undefined;
  // The lists no offered filter shows are not read.
  const offeredSources = sourcesOf(filters);
  const skipOf = (source: ChangeSource) => skip || !offeredSources.has(source);

  const [searchParams, setSearchParams] = useSearchParams();
  const asked = parseChangesFilter(searchParams.get(CHANGES_FILTER_PARAM));
  const filter = fixed ?? (filters.includes(asked) ? asked : (filters[0] ?? 'all'));
  const setFilter = useCallback(
    (next: ChangesFilter) =>
      setSearchParams(
        (params) => {
          const nextParams = new URLSearchParams(params);
          if (next === 'all') nextParams.delete(CHANGES_FILTER_PARAM);
          else nextParams.set(CHANGES_FILTER_PARAM, next);
          return nextParams;
        },
        { replace: true },
      ),
    [setSearchParams],
  );

  const promotions = useListSpaceChangeRevisionPagesInfiniteQuery(
    { spaceId, promotions: true },
    { skip: skipOf('promotions') },
  );
  const revisions = useListSpaceChangeRevisionPagesInfiniteQuery(
    { spaceId, promotions: false },
    { skip: skipOf('revisions') },
  );
  const releases = useListSpaceChangeReleasePagesInfiniteQuery(
    { spaceId },
    { skip: skipOf('releases') },
  );
  const changeSets = useListSpaceChangeChangeSetPagesInfiniteQuery(
    { spaceId },
    { skip: skipOf('changeSets') },
  );

  // `currentData`, not `data`: `data` would keep another Space's pages while this one loads.
  const promotionRows = useMemo(
    () => promotions.currentData?.pages.flatMap((page) => page.rows) ?? [],
    [promotions.currentData],
  );
  const revisionRows = useMemo(
    () => revisions.currentData?.pages.flatMap((page) => page.rows) ?? [],
    [revisions.currentData],
  );
  const releaseRows = useMemo(
    () => releases.currentData?.pages.flatMap((page) => page.rows) ?? [],
    [releases.currentData],
  );
  const changeSetRows = useMemo(
    () => changeSets.currentData?.pages.flatMap((page) => page.rows) ?? [],
    [changeSets.currentData],
  );

  const changeOrderIds = useMemo(() => changeOrderIdsOf(promotionRows), [promotionRows]);
  // `data`: a read for a longer list of ids keeps the States already read on screen meanwhile.
  const orders = useListSpaceChangeOrdersByIdQuery(
    { changeOrderIds },
    { skip: changeOrderIds.length === 0 },
  );
  const changeOrdersById = useMemo(() => {
    const byId = new Map<string, ChangeOrderRead>();
    for (const entry of orders.data ?? []) {
      const order = entry.ChangeOrder;
      if (order?.ChangeOrderID) byId.set(order.ChangeOrderID, order);
    }
    return byId;
  }, [orders.data]);

  const userIds = useMemo(() => changeSetUserIdsOf(changeSetRows), [changeSetRows]);
  const users = useListUsersByIdChunkedQuery({ userIds }, { skip: userIds.length === 0 });
  const usersById = useMemo(() => {
    const byId = new Map<string, HistoryUser>();
    for (const entry of users.data ?? []) {
      if (entry.User?.UserID) byId.set(entry.User.UserID, entry.User);
    }
    return byId;
  }, [users.data]);

  const releasesHref = spaceFilteredPath('/releases', space.Slug);
  const builtView = useMemo(
    () =>
      spaceChanges({
        space: { SpaceID: spaceId, Slug: space.Slug, ReleaseTargetID: space.ReleaseTargetID },
        releasesHref,
        promotions: { rows: promotionRows, more: promotions.hasNextPage },
        revisions: { rows: revisionRows, more: revisions.hasNextPage },
        releases: { rows: releaseRows, more: releases.hasNextPage },
        changeSets: { rows: changeSetRows, more: changeSets.hasNextPage },
        changeOrders: {
          byId: changeOrdersById,
          pending: orders.isFetching,
          failed: orders.isError,
        },
        changeSetUsers: { byId: usersById, pending: users.isFetching, failed: users.isError },
        filter,
      }),
    [
      spaceId,
      space.Slug,
      space.ReleaseTargetID,
      releasesHref,
      promotionRows,
      revisionRows,
      releaseRows,
      changeSetRows,
      promotions.hasNextPage,
      revisions.hasNextPage,
      releases.hasNextPage,
      changeSets.hasNextPage,
      changeOrdersById,
      orders.isFetching,
      orders.isError,
      usersById,
      users.isFetching,
      users.isError,
      filter,
    ],
  );
  // A cloned Unit's first content names the Space it came from by id; show the Space's slug.
  const slugs = useSpaceSlugs(builtView.changes.map((change) => change.detail));
  const view = useMemo(
    () => ({
      ...builtView,
      changes: builtView.changes.map((change) => ({ ...change, detail: nameIds(change.detail, slugs) })),
    }),
    [builtView, slugs],
  );

  const lists: Record<ChangeSource, typeof promotions | typeof releases | typeof changeSets> =
    {
      promotions,
      revisions,
      releases,
      changeSets,
    };
  const all = (Object.keys(lists) as ChangeSource[])
    .filter((source) => offeredSources.has(source))
    .map((source) => lists[source]);
  // A list with no page of this Space yet: loading, unless its read failed.
  const loading = !skip && all.some((list) => list.currentData === undefined && !list.isError);
  const failed = all.filter((list) => list.isError && list.currentData === undefined);
  const olderFailed = all.filter((list) => list.isError && list.currentData !== undefined);
  const reading = all.some((list) => list.isFetchingNextPage);
  const showOlder = () => {
    for (const source of view.readMore) void lists[source].fetchNextPage();
  };

  let table: ReactNode;
  if (failed.length > 0) {
    table = (
      <Stack
        direction='row'
        alignItems='center'
        role='alert'
        sx={{ gap: '12px', padding: '14px' }}
      >
        <Typography sx={{ fontSize: 12.5, lineHeight: T.lh, color: T.bad }}>
          {getApiErrorMessage(
            failed[0].error,
            'The history of this Space could not be loaded.',
          )}
        </Typography>
        <Retry onClick={() => failed.forEach((list) => void list.refetch())} />
      </Stack>
    );
  } else {
    table = (
      <ConsoleTable
        label='What changed in this Space, newest first'
        data={view.changes}
        columns={COLUMNS}
        grid={GRID}
        getRowId={(change) => change.key}
        isLoading={loading}
        loadingTestId='space-changes-loading'
        rowAttributes={(change) => ({
          'data-testid': 'space-change',
          'data-kind': change.kind,
        })}
        empty={
          <ConsoleEmpty
            message={noChangesText(filter, view.hasOlder)}
            action={
              view.hasOlder ? (
                <ShowOlderButton reading={reading} onClick={showOlder} />
              ) : undefined
            }
          />
        }
        footer={
          <Stack
            direction='row'
            alignItems='center'
            sx={{
              gap: '18px',
              minHeight: 40,
              padding: '4px 14px',
              borderTop: `1px solid ${T.line}`,
              background: T.surfaceSunk,
              flexWrap: 'wrap',
            }}
          >
            {view.hasOlder ? <ShowOlderButton reading={reading} onClick={showOlder} /> : null}
            {olderFailed.length > 0 ? (
              <Stack direction='row' alignItems='center' role='alert' sx={{ gap: '10px' }}>
                <Typography sx={{ fontSize: 12.5, lineHeight: T.lh, color: T.bad }}>
                  Older changes could not be loaded.
                </Typography>
                <Retry
                  onClick={() => olderFailed.forEach((list) => void list.fetchNextPage())}
                />
              </Stack>
            ) : null}
            <Box sx={{ flex: 1 }} />
            {offeredSources.has('releases') && (
              <Box component={RouterLink} to={releasesHref} sx={LINK_SX}>
                All Releases
              </Box>
            )}
            {offeredSources.has('promotions') && (
              <Box
                component={RouterLink}
                to={spaceFilteredPath('/change-orders', space.Slug)}
                sx={LINK_SX}
              >
                All ChangeOrders
              </Box>
            )}
            {offeredSources.has('changeSets') && (
              <Box
                component={RouterLink}
                to={spaceFilteredPath('/change-sets', space.Slug)}
                sx={LINK_SX}
              >
                All ChangeSets
              </Box>
            )}
          </Stack>
        }
      />
    );
  }

  return (
    <Box
      data-testid={fixed ? `space-changes-${fixed}` : 'space-changes'}
      sx={{ padding: '12px 16px 14px', minWidth: 0 }}
    >
      <Stack
        direction='row'
        alignItems='center'
        sx={{ gap: '10px', minHeight: 32, marginBottom: '8px', flexWrap: 'wrap' }}
      >
        {fixed ? (
          <Typography
            component='h2'
            sx={{ margin: 0, fontSize: 13.5, lineHeight: T.lh, fontWeight: 600, color: T.ink }}
          >
            {title}
          </Typography>
        ) : (
          <FilterButtons value={filter} offered={filters} onChange={setFilter} />
        )}
        <Box sx={{ flex: 1 }} />
        <Typography component='span' sx={{ fontSize: 12.5, lineHeight: T.lh, color: T.ink3 }}>
          Newest first
        </Typography>
      </Stack>
      <Box
        sx={{
          minWidth: 0,
          // ConsoleTable's list joins a filter bar above it; here it stands alone, so all four corners are round.
          '& > section': { borderRadius: R_SURFACE, overflow: 'hidden' },
        }}
      >
        {failed.length > 0 ? (
          <Box
            component='section'
            aria-label='What changed in this Space'
            sx={{ background: T.surface, border: `1px solid ${T.line}`, boxShadow: T.shadow }}
          >
            {table}
          </Box>
        ) : (
          table
        )}
      </Box>
    </Box>
  );
}
