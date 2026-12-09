// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Space page's Units tab: every Unit of the Space in one table, those that need someone first
 * ("Need you": Gated, then Unreleased changes, Stale, Warning), then the rest ("Up to date"). A find
 * field narrows the table by name, and `need` narrows it to one state, as the header's verdict
 * button and the old count links ask with `?need=gated`.
 *
 * The tab reads every Unit in one request with no limit, which the server answers with all of
 * them. It draws every Unit that needs someone, and the Up to date ones a page at a time, so a big
 * Space stays quick to draw and no Unit that needs someone waits behind a "Show more".
 */
import { type ReactNode, memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Link as RouterLink, type To, useLocation } from 'react-router-dom';

import { When } from '@/components/console-detail/ConsoleDetail';
import {
  ConsoleTable,
  type ConsoleTableColumn,
  ConsoleTableRow,
} from '@/components/console-table/ConsoleTable';
import {
  ABOVE_ROW_LINK_SX,
  ROW_LINK_SX,
  R_SURFACE,
  consoleTokens as T,
  controlSx,
} from '@/pages/change-orders/consoleStyle';
import { getApiErrorMessage } from '@/utility/error-functions';
import { type SpaceRead, useListUnitsQuery } from '@confighub/rtk-query';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { SxProps, Theme } from '@mui/material/styles';

import { NEED_TONE, NEED_WORD, type UnitNeed } from '../model/statusWords';
import {
  UP_TO_DATE_PAGE,
  type UnitLine,
  type UnitsTableRow,
  noneWithNeedText,
  releaseView,
  releasedNote,
  searchWithoutNeed,
  shownCountText,
  toUnitLine,
  unitsTableRows,
  unitsView,
} from '../model/unitNeeds';
import { nameIds } from '../model/readableText';
import { useSpaceSlugs } from '../useSpaceSlugs';
import { UnitFindField } from './UnitFindField';

/** The fields the rows read, so a big Space does not send each Unit's validation results and paths. */
const UNITS_SELECT = [
  'Slug',
  'DisplayName',
  'TargetID',
  'HeadRevisionNum',
  'LastReleasedRevisionNum',
  'UpstreamRevisionNum',
  'UpstreamUnitID',
  'UpstreamSpaceID',
  'ValidationErrors',
  'ValidationWarnings',
  'LastChangeDescription',
  'UpdatedAt',
  'UpstreamUnit.Slug',
  'UpstreamUnit.HeadRevisionNum',
  'UpstreamSpace.Slug',
].join(',');
const UNITS_INCLUDE = 'UpstreamUnitID,UpstreamSpaceID';

const TABLE_LABEL = 'Units in this Space, the ones that need you first';

type Row = UnitsTableRow | { kind: 'skeleton'; id: string; index: number };

interface UnitColumn {
  id: string;
  header: string;
  sx?: SxProps<Theme>;
  cell: (line: UnitLine) => ReactNode;
}

const NARROW = '@media (max-width: 1100px)';
const HIDE_NARROW = { [NARROW]: { display: 'none' } } as const;
const RIGHT = { textAlign: 'right' } as const;

const gridOf = (showStatus: boolean): SxProps<Theme> => {
  const unit = 'minmax(160px, 1.7fr)';
  const status = showStatus ? ['minmax(150px, 1.6fr)'] : [];
  const revision = 'minmax(96px, 1fr)';
  const upstream = 'minmax(160px, 1.9fr)';
  const change = 'minmax(140px, 3fr)';
  const changed = 'minmax(92px, .9fr)';
  return {
    display: 'grid',
    alignItems: 'center',
    gap: '0 16px',
    padding: '0 14px',
    gridTemplateColumns: [unit, ...status, revision, upstream, change, changed].join(' '),
    [NARROW]: {
      gridTemplateColumns: [unit, ...status, revision, upstream, changed].join(' '),
    },
  };
};

const CUT = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;
const TEXT_SX = { fontSize: 12.5, lineHeight: T.lh, color: T.ink2, ...CUT } as const;
const NUM = { fontVariantNumeric: 'tabular-nums' } as const;

function NeedChip({ need }: { need: UnitNeed }) {
  return (
    <Box
      component='span'
      data-need={need}
      sx={{
        ...NEED_TONE[need],
        fontSize: 11.5,
        lineHeight: T.lh,
        fontWeight: 600,
        padding: '1px 7px',
        borderRadius: '999px',
        whiteSpace: 'nowrap',
      }}
    >
      {NEED_WORD[need]}
    </Box>
  );
}

function UpstreamCell({ line }: { line: UnitLine }) {
  if (!line.upstream) {
    return (
      <Typography component='span' sx={{ ...TEXT_SX, color: T.ink3, display: 'block' }}>
        None
      </Typography>
    );
  }
  const { spaceSlug, unitSlug, behind } = line.upstream;
  if (!unitSlug) {
    return (
      <Typography component='span' sx={{ ...TEXT_SX, color: T.ink3, display: 'block' }}>
        Cannot be read
      </Typography>
    );
  }
  const path = spaceSlug ? `${spaceSlug}/${unitSlug}` : unitSlug;
  return (
    <Box
      title={behind > 0 ? `${path}, ${behind} behind` : path}
      sx={{
        ...ABOVE_ROW_LINK_SX,
        display: 'flex',
        alignItems: 'baseline',
        overflow: 'hidden',
        fontFamily: T.mono,
        fontVariantLigatures: 'none',
        fontSize: 12,
        lineHeight: T.lh,
      }}
    >
      {/* The Space part gives way first, so the Unit stays readable. */}
      {spaceSlug && (
        <Box component='span' sx={{ ...CUT, color: T.ink3, minWidth: 24, flex: '0 1 auto' }}>
          {spaceSlug}/
        </Box>
      )}
      <Box component='span' sx={{ color: T.ink, whiteSpace: 'nowrap', flex: 'none' }}>
        {unitSlug}
      </Box>
      {behind > 0 && (
        <Box
          component='span'
          sx={{
            ...NUM,
            marginLeft: '8px',
            flex: 'none',
            whiteSpace: 'nowrap',
            fontFamily: T.sans,
            fontSize: 12.5,
            fontWeight: 600,
            color: NEED_TONE.stale.color,
          }}
        >
          {behind} behind
        </Box>
      )}
    </Box>
  );
}

const columnsOf = (showStatus: boolean, spaceId: string | undefined): UnitColumn[] => [
  {
    id: 'unit',
    header: 'Unit',
    cell: (line) => (
      <Typography
        component={RouterLink}
        to={`/units/${line.spaceId ?? spaceId}/${line.unitId}`}
        title={line.slug}
        sx={{
          ...ROW_LINK_SX,
          ...CUT,
          display: 'block',
          fontFamily: T.mono,
          fontVariantLigatures: 'none',
          fontSize: 13,
          lineHeight: T.lh,
          fontWeight: 500,
          color: T.ink,
          '&:hover': { textDecoration: 'underline' },
        }}
      >
        {line.slug}
      </Typography>
    ),
  },
  ...(showStatus
    ? [
        {
          id: 'status',
          header: 'Status',
          cell: (line: UnitLine) =>
            line.needs.length > 0 ? (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                {line.needs.map((need) => (
                  <NeedChip key={need} need={need} />
                ))}
              </Box>
            ) : null,
        },
      ]
    : []),
  {
    id: 'revision',
    header: 'Revision',
    cell: (line) => {
      const note = releasedNote(line);
      return (
        <Typography component='span' sx={{ ...TEXT_SX, ...NUM, display: 'block' }}>
          {line.headRevisionNum ?? ''}
          {note && (
            <Box component='span' sx={{ color: T.ink3 }}>
              {' · '}
              {note}
            </Box>
          )}
        </Typography>
      );
    },
  },
  { id: 'upstream', header: 'Upstream', cell: (line) => <UpstreamCell line={line} /> },
  {
    id: 'change',
    header: 'Last Change',
    sx: HIDE_NARROW,
    cell: (line) => (
      <Typography
        component='span'
        title={line.lastChange}
        sx={{ ...ABOVE_ROW_LINK_SX, ...TEXT_SX, display: 'block' }}
      >
        {line.lastChange ?? ''}
      </Typography>
    ),
  },
  {
    id: 'changed',
    header: 'Changed',
    sx: RIGHT,
    cell: (line) => (
      <Typography
        component='span'
        sx={{
          ...ABOVE_ROW_LINK_SX,
          ...TEXT_SX,
          color: T.ink3,
          marginLeft: 'auto',
          display: 'block',
        }}
      >
        <When value={line.changedAt} never='' />
      </Typography>
    ),
  },
];

const UnitRow = memo(function UnitRow({
  line,
  columns,
  grid,
}: {
  line: UnitLine;
  columns: readonly UnitColumn[];
  grid: SxProps<Theme>;
}) {
  return (
    <ConsoleTableRow
      grid={grid}
      attributes={{
        'data-testid': 'space-units-row',
        'data-slug': line.slug,
        'data-needs': line.needs.join(' ') || undefined,
      }}
    >
      {columns.map((column) => (
        <Box key={column.id} sx={{ minWidth: 0, ...(column.sx as object) }}>
          {column.cell(line)}
        </Box>
      ))}
    </ConsoleTableRow>
  );
});

function GroupRow({ label, count }: { label: string; count: number }) {
  return (
    <Box
      data-testid='space-units-group'
      sx={{
        display: 'flex',
        alignItems: 'center',
        minHeight: 28,
        padding: '3px 14px',
        background: T.surfaceSunk,
        borderBottom: `1px solid ${T.line}`,
      }}
    >
      <Typography
        component='h2'
        sx={{ margin: 0, fontSize: 11.5, lineHeight: T.lh, fontWeight: 600, color: T.ink2 }}
      >
        {label}
        <Box
          component='span'
          sx={{ ...NUM, marginLeft: '6px', fontWeight: 500, color: T.ink3 }}
        >
          {count.toLocaleString('en-US')}
        </Box>
      </Typography>
    </Box>
  );
}

function MoreRow({
  shown,
  total,
  onMore,
}: {
  shown: number;
  total: number;
  onMore: () => void;
}) {
  const next = Math.min(UP_TO_DATE_PAGE, total - shown);
  return (
    <Stack
      direction='row'
      alignItems='center'
      sx={{ gap: '12px', padding: '8px 14px', background: T.surfaceSunk }}
    >
      <Typography sx={{ ...NUM, fontSize: 12.5, lineHeight: T.lh, color: T.ink3 }}>
        {shown.toLocaleString('en-US')} of {total.toLocaleString('en-US')} Units that are up to
        date are shown.
      </Typography>
      <Box component='button' type='button' onClick={onMore} sx={controlSx('quiet', true)}>
        Show {next.toLocaleString('en-US')} more
      </Box>
    </Stack>
  );
}

const SKELETON_WIDTHS = [150, 90, 120, 110, 140, 80, 130, 100];
const SKELETON_ROWS: Row[] = SKELETON_WIDTHS.map((_, index) => ({
  kind: 'skeleton',
  id: `skeleton:${index}`,
  index,
}));

const Bar = ({ width }: { width: number }) =>
  width > 0 ? (
    <Box
      component='span'
      sx={{
        display: 'block',
        width,
        maxWidth: '100%',
        height: 10,
        borderRadius: '3px',
        background: T.idleSoft,
      }}
    />
  ) : null;

function SkeletonRow({
  index,
  columns,
  grid,
}: {
  index: number;
  columns: readonly UnitColumn[];
  grid: SxProps<Theme>;
}) {
  const widths: Record<string, number> = {
    unit: SKELETON_WIDTHS[index],
    status: index < 3 ? 84 : 0,
    revision: 36,
    upstream: 170,
    change: index < 4 ? 260 : 0,
    changed: 80,
  };
  return (
    <ConsoleTableRow grid={grid}>
      {columns.map((column) => (
        <Box
          key={column.id}
          sx={{
            minWidth: 0,
            display: 'flex',
            justifyContent: column.id === 'changed' ? 'flex-end' : 'flex-start',
            ...(column.sx as object),
          }}
        >
          <Bar width={widths[column.id] ?? 0} />
        </Box>
      ))}
    </ConsoleTableRow>
  );
}

/** A line in place of the rows: the empty Space, a find or state that matches nothing, or an error. */
function TableNote({
  title,
  tone = 'ink',
  alert = false,
  children,
}: {
  title: string;
  tone?: 'ink' | 'bad';
  alert?: boolean;
  children?: ReactNode;
}) {
  return (
    <Box
      role={alert ? 'alert' : undefined}
      data-testid='space-units-note'
      sx={{ padding: '24px 14px 26px', fontSize: 13.5, lineHeight: T.lh, color: T.ink2 }}
    >
      <Typography
        sx={{
          fontSize: 13.5,
          lineHeight: T.lh,
          fontWeight: 600,
          color: tone === 'bad' ? T.bad : T.ink,
        }}
      >
        {title}
      </Typography>
      {children}
    </Box>
  );
}

const SR_ONLY = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const;

const LINK_SX = {
  fontSize: 12.5,
  lineHeight: T.lh,
  color: T.action,
  textDecoration: 'none',
  '&:hover': { textDecoration: 'underline' },
  '&:focus-visible': { outline: `2px solid ${T.focus}`, outlineOffset: 2 },
} as const;

/**
 * A Filter of the Space that narrows the table: the server reads only the Units it matches. Until
 * its name is resolved the table reads nothing, so it never shows every Unit first.
 */
export interface UnitsFilterLens {
  slug: string;
  state:
    | { kind: 'reading' }
    | { kind: 'found'; filterId: string }
    | { kind: 'missing' }
    | { kind: 'failed'; error: unknown; onRetry: () => void };
  /** The address of the table without the Filter. */
  clearHref: To;
}

export interface SpaceUnitsTabProps {
  space: SpaceRead;
  /**
   * `needs`: every Unit, those that need someone first (the Units and Configure tabs).
   * `release`: only the Units a Release or an upgrade would change, by what holds them (the
   * Release tab).
   */
  arrangement?: 'needs' | 'release';
  /** Shows only the Units in this state, as `?need=gated` asks. */
  need?: UnitNeed;
  /** Shows the Add Unit button. */
  onAddUnit?: () => void;
  /** Buttons at the right end of the toolbar, in place of Add Unit. */
  actions?: ReactNode;
  /** Shows only the Units a Filter of the Space matches. */
  lens?: UnitsFilterLens;
  /** Controls after the find field, such as the Show menu. */
  tools?: ReactNode;
}

export function SpaceUnitsTab({
  space,
  arrangement = 'needs',
  need,
  onAddUnit,
  actions,
  lens,
  tools,
}: SpaceUnitsTabProps) {
  const spaceId = space.SpaceID;
  const release = arrangement === 'release';
  const location = useLocation();
  const lensFilterId = lens?.state.kind === 'found' ? lens.state.filterId : undefined;
  const lensBlocks = lens !== undefined && lensFilterId === undefined;
  const { data, isLoading, error, refetch } = useListUnitsQuery(
    {
      spaceId: spaceId ?? '',
      select: UNITS_SELECT,
      include: UNITS_INCLUDE,
      orderBy: 'Slug',
      filter: lensFilterId,
    },
    { skip: !spaceId || lensBlocks },
  );

  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [upToDateLimit, setUpToDateLimit] = useState(UP_TO_DATE_PAGE);

  // A cloned Unit's description names the Space it came from by id; show the Space's slug.
  const slugs = useSpaceSlugs((data ?? []).map((item) => item.Unit?.LastChangeDescription));
  const lines = useMemo(
    () =>
      (data ?? []).flatMap((item) => {
        const line = toUnitLine(item);
        return line ? [{ ...line, lastChange: nameIds(line.lastChange, slugs) }] : [];
      }),
    [data, slugs],
  );
  const view = useMemo(
    () => unitsView(lines, { need, query: deferredQuery }),
    [lines, need, deferredQuery],
  );
  const shipping = useMemo(
    () => (release ? releaseView(lines, deferredQuery) : undefined),
    [release, lines, deferredQuery],
  );

  const lensState = lens?.state.kind;
  const loading =
    lensState === 'reading' || (!lensBlocks && (isLoading || (!data && !error)));
  const lensFailed = lens?.state.kind === 'failed' ? lens.state : undefined;
  const failed = !loading && !lensBlocks && !data && error !== undefined;
  // With a Filter, no rows means none match, not a Space with no Units.
  const empty = !lens && !release && !!data && lines.length === 0;
  // On the Release tab: no Unit that a Release or an upgrade would change.
  const nothingToShip = !!shipping && !!data && shipping.total === 0;
  const noneMatch = !!lens && (lensState === 'missing' || (!!data && lines.length === 0));
  const showStatus = release || loading || failed || empty || view.showStatus;

  const grid = useMemo(() => gridOf(showStatus), [showStatus]);
  const columns = useMemo(() => columnsOf(showStatus, spaceId), [showStatus, spaceId]);
  const heads = useMemo<ConsoleTableColumn<Row>[]>(
    () => columns.map(({ id, header, sx }) => ({ id, header, sx })),
    [columns],
  );

  const rows = useMemo<Row[]>(() => {
    if (loading) return SKELETON_ROWS;
    if (failed || empty || noneMatch || lensFailed || nothingToShip) return [];
    if (shipping) return shipping.rows;
    return unitsTableRows(view, upToDateLimit);
  }, [loading, failed, empty, noneMatch, lensFailed, nothingToShip, shipping, view, upToDateLimit]);

  const showMore = useCallback(() => setUpToDateLimit((limit) => limit + UP_TO_DATE_PAGE), []);
  const renderRow = useCallback(
    (row: Row) => {
      switch (row.kind) {
        case 'group':
          return <GroupRow label={row.label} count={row.count} />;
        case 'more':
          return <MoreRow shown={row.shown} total={row.total} onMore={showMore} />;
        case 'skeleton':
          return <SkeletonRow index={row.index} columns={columns} grid={grid} />;
        case 'unit':
          return <UnitRow line={row.line} columns={columns} grid={grid} />;
      }
    },
    [columns, grid, showMore],
  );

  const allUnitsHref = {
    pathname: location.pathname,
    search: searchWithoutNeed(location.search),
    hash: location.hash,
  };

  let note: ReactNode = null;
  if (lensFailed) {
    note = (
      <TableNote title={`The Filter ${lens?.slug} could not be read.`} tone='bad' alert>
        <Typography
          sx={{ fontSize: 13.5, lineHeight: T.lh, color: T.ink2, margin: '4px 0 10px' }}
        >
          {getApiErrorMessage(lensFailed.error, 'The server did not answer.')}
        </Typography>
        <Button variant='outlined' size='small' onClick={lensFailed.onRetry}>
          Try again
        </Button>
      </TableNote>
    );
  } else if (lens && lensState === 'missing') {
    note = (
      <TableNote title={`This Space has no Filter ${lens.slug}.`}>
        <Box component={RouterLink} to={lens.clearHref} sx={LINK_SX}>
          Show all Units
        </Box>
      </TableNote>
    );
  } else if (failed) {
    note = (
      <TableNote title='The Units could not be read.' tone='bad' alert>
        <Typography
          sx={{ fontSize: 13.5, lineHeight: T.lh, color: T.ink2, margin: '4px 0 10px' }}
        >
          {getApiErrorMessage(error, 'The server did not answer.')}
        </Typography>
        <Button variant='outlined' size='small' onClick={() => refetch()}>
          Try again
        </Button>
      </TableNote>
    );
  } else if (empty) {
    note = (
      <TableNote title='No Units yet'>
        Add a Unit here, or with{' '}
        <Box component='span' sx={{ fontFamily: T.mono, fontSize: 12.5 }}>
          cub unit create --space {space.Slug}
        </Box>{' '}
        from the command line.
      </TableNote>
    );
  } else if (nothingToShip) {
    note = (
      <TableNote title='Nothing to release'>
        Every Unit is released and current with its upstream.
      </TableNote>
    );
  } else if (lens && noneMatch && deferredQuery.trim() === '' && !need) {
    note = (
      <TableNote title={`No Unit matches the Filter ${lens.slug}.`}>
        <Box component={RouterLink} to={lens.clearHref} sx={LINK_SX}>
          Show all Units
        </Box>
      </TableNote>
    );
  } else if (deferredQuery.trim() !== '') {
    note = (
      <TableNote title={`No Unit matches “${deferredQuery.trim()}”.`}>
        <Box
          component='button'
          type='button'
          onClick={() => setQuery('')}
          sx={{ ...(controlSx('quiet', true) as object), marginTop: '8px' }}
        >
          Clear the find
        </Box>
      </TableNote>
    );
  } else if (need) {
    note = (
      <TableNote title={noneWithNeedText(need)}>
        <Box component={RouterLink} to={allUnitsHref} sx={LINK_SX}>
          Show all Units
        </Box>
      </TableNote>
    );
  }

  const narrowed =
    !loading &&
    !failed &&
    !empty &&
    !lensBlocks &&
    !nothingToShip &&
    (need !== undefined || query.trim() !== '' || lens !== undefined);

  return (
    <Box data-testid='space-units-tab' sx={{ padding: '12px 16px 16px', minWidth: 0 }}>
      <Stack
        direction='row'
        alignItems='center'
        flexWrap='wrap'
        sx={{ gap: '10px', minHeight: 32, marginBottom: '8px' }}
      >
        {!empty && !nothingToShip && (
          <UnitFindField value={query} onChange={setQuery} disabled={loading || failed} />
        )}
        {tools}
        {need && <NeedChip need={need} />}
        {narrowed && (
          <Typography
            data-testid='space-units-count'
            sx={{ ...NUM, fontSize: 12.5, lineHeight: T.lh, color: T.ink3 }}
          >
            {shipping
              ? shownCountText(shipping.shown, shipping.total)
              : lens && !need && query.trim() === ''
                ? `${view.total} ${view.total === 1 ? 'Unit matches' : 'Units match'}`
                : shownCountText(view.shown, view.total)}
          </Typography>
        )}
        {need && (
          <Box
            component={RouterLink}
            to={allUnitsHref}
            data-testid='space-units-show-all'
            sx={LINK_SX}
          >
            Show all Units
          </Box>
        )}
        <Box sx={{ flex: 1 }} />
        {/* The Space's main action only while it is empty: then no verdict button competes with it. */}
        {/* On the Release tab, a Release button only while a Unit is ready to release. */}
        {(!shipping || shipping.ready > 0) && actions}
        {onAddUnit && (
          <Button variant={empty ? 'contained' : 'outlined'} color={empty ? 'primary' : 'inherit'} onClick={onAddUnit}>
            Add Unit
          </Button>
        )}
      </Stack>
      <Box
        aria-busy={loading || undefined}
        sx={{ '& > section': { borderRadius: R_SURFACE, overflow: 'hidden' } }}
      >
        {loading && (
          <Box component='span' sx={SR_ONLY}>
            Reading the Units…
          </Box>
        )}
        <ConsoleTable
          label={release ? 'Units a Release or an upgrade would change' : TABLE_LABEL}
          data={rows}
          columns={heads}
          grid={grid}
          getRowId={(row) => row.id}
          empty={note}
          renderRow={renderRow}
        />
      </Box>
    </Box>
  );
}
