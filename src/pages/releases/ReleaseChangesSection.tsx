// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useMemo } from 'react';

import { DetailsSection } from '@/components/details-drawer/DetailsFields';
import { detailsMono } from '@/components/details-drawer/detailsFormat';
import { NavLink } from '@/components/nav-link/NavLink';
import { formatAbsolute, formatRelative } from '@/utility/date-format';
import {
  type ReleaseChangesRead,
  type ReleaseRead,
  type ReleaseRevision,
  type ReleaseUnitChange,
  type ReleaseUpstreamChange,
  useGetReleaseChangesQuery,
} from '@confighub/rtk-query';
import Box from '@mui/material/Box';
import Chip, { type ChipProps } from '@mui/material/Chip';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import { changeOrderPath } from '../change-orders/changeOrderAddress';
import { MoreRowsButton } from '../change-orders/components/SpaceListing';
import { useCappedRows } from '../change-orders/components/useCappedRows';
import { changeSetPath } from '../change-sets/changeSetAddress';
import { unitRevisionHref } from '../unit-detail/unitDetailHrefs';
import {
  attentionFirst,
  nameOf,
  quotedUpstream,
  revisionAuthor,
  revisionDescription,
  revisionLines,
  unitSpan,
} from './releaseChanges';

const linkStyle = { textDecoration: 'underline', cursor: 'pointer' } as const;

const CHANGE_COLOR: Record<NonNullable<ReleaseUnitChange['Change']>, ChipProps['color']> = {
  Added: 'success',
  Changed: 'default',
  Emptied: 'warning',
  Removed: 'error',
};

/** What a Release ships: each Unit it changes and the Revisions in between, as `cub release changes` lists them. */
export function ReleaseChangesSection({ release }: { release: ReleaseRead }) {
  const { data, isLoading, isError } = useGetReleaseChangesQuery(
    { spaceId: release.SpaceID ?? '', releaseId: release.ReleaseID ?? '' },
    { skip: !release.SpaceID || !release.ReleaseID },
  );

  return (
    <DetailsSection title='Changes'>
      <Box data-testid='release-changes'>
        {isLoading ? (
          <Stack spacing={0.5} data-testid='release-changes-loading'>
            <Skeleton width='40%' />
            <Skeleton width='70%' />
            <Skeleton width='60%' />
          </Stack>
        ) : isError || !data ? (
          <Typography variant='body2' color='error'>
            Could not load what this Release changes.
          </Typography>
        ) : (
          <ReleaseChangesReport report={data} release={release} />
        )}
      </Box>
    </DetailsSection>
  );
}

function ReleaseChangesReport({
  report,
  release,
}: {
  report: ReleaseChangesRead;
  release: ReleaseRead;
}) {
  const units = useMemo(() => attentionFirst(report.Units ?? []), [report.Units]);
  const rows = useCappedRows(units);
  const previous = report.PreviousRelease;
  const nothing = units.length === 0 && !report.HiddenUnits && !report.UnnamedDeletedUnits;

  return (
    <Stack spacing={1.5}>
      <Typography variant='body2' color='text.secondary'>
        {previous
          ? `Since release ${previous.ReleaseNum}.`
          : `The first release of its Target: it adds ${units.length} ${units.length === 1 ? 'unit' : 'units'}.`}
      </Typography>

      {(report.ChangeOrders?.length ?? 0) + (report.ChangeSets?.length ?? 0) > 0 && (
        <Stack spacing={0.5}>
          {report.ChangeOrders?.map((changeOrder) => {
            const spaceSlug = nameOf(report, changeOrder.SpaceID, '');
            return (
              <Typography key={changeOrder.ChangeOrderID} variant='body2'>
                ChangeOrder{' '}
                <NavLink
                  to={changeOrderPath(spaceSlug, changeOrder.Slug ?? '')}
                  style={linkStyle}
                >
                  {spaceSlug ? `${spaceSlug}/${changeOrder.Slug}` : changeOrder.Slug}
                </NavLink>
                {changeOrder.Description ? `: ${changeOrder.Description}` : ''}
              </Typography>
            );
          })}
          {report.ChangeSets?.map((changeSet) => {
            const spaceSlug = nameOf(report, changeSet.SpaceID, '');
            return (
              <Typography key={changeSet.ChangeSetID} variant='body2'>
                ChangeSet{' '}
                <NavLink to={changeSetPath(spaceSlug, changeSet.Slug ?? '')} style={linkStyle}>
                  {spaceSlug ? `${spaceSlug}/${changeSet.Slug}` : changeSet.Slug}
                </NavLink>
                {changeSet.Description ? `: ${changeSet.Description}` : ''}
              </Typography>
            );
          })}
        </Stack>
      )}

      {nothing && (
        <Typography variant='body2' color='text.secondary'>
          No unit changed.
        </Typography>
      )}

      {rows.visible.map((unit) => (
        <UnitChange
          key={unit.UnitID ?? `deleted:${unit.UnitSlug}`}
          unit={unit}
          report={report}
          release={release}
        />
      ))}
      <MoreRowsButton total={units.length} more={rows.more} onShow={rows.showAll} />

      {!!report.HiddenUnits && (
        <Typography variant='body2' color='text.secondary'>
          {report.HiddenUnits} more {report.HiddenUnits === 1 ? 'unit' : 'units'} you cannot
          view changed.
        </Typography>
      )}
      {!!report.UnnamedDeletedUnits && (
        <Typography variant='body2' color='text.secondary'>
          {report.UnnamedDeletedUnits} more{' '}
          {report.UnnamedDeletedUnits === 1 ? 'unit' : 'units'} since deleted changed, which
          the releases do not name apart.
        </Typography>
      )}
    </Stack>
  );
}

function UnitChange({
  unit,
  report,
  release,
}: {
  unit: ReleaseUnitChange;
  report: ReleaseChangesRead;
  release: ReleaseRead;
}) {
  const name = `${release.SpaceSlug}/${unit.UnitSlug}`;
  const spaceId = release.SpaceID ?? '';
  const href = unit.UnitID
    ? unitRevisionHref(spaceId, unit.UnitID, unit.ToRevisionNum ?? unit.FromRevisionNum ?? 0)
    : undefined;

  return (
    <Box data-testid='release-unit-change'>
      <Stack direction='row' spacing={1} alignItems='baseline' flexWrap='wrap'>
        {unit.Change && (
          <Chip size='small' label={unit.Change} color={CHANGE_COLOR[unit.Change]} />
        )}
        <Typography variant='body2' sx={detailsMono}>
          {href ? (
            <NavLink to={href} style={linkStyle}>
              {name}
            </NavLink>
          ) : (
            name
          )}
        </Typography>
        <Typography variant='body2' color='text.secondary'>
          {unitSpan(unit)}
        </Typography>
      </Stack>
      {unit.UnitID && (
        <RevisionList
          revisions={unit.Revisions}
          spaceId={spaceId}
          unitId={unit.UnitID}
          report={report}
        />
      )}
    </Box>
  );
}

function RevisionList({
  revisions,
  spaceId,
  unitId,
  report,
}: {
  revisions: ReleaseRevision[] | undefined;
  spaceId: string;
  unitId: string;
  report: ReleaseChangesRead;
}) {
  const lines = revisionLines(revisions);
  if (lines.length === 0) return null;
  return (
    <Box component='ul' sx={{ listStyle: 'none', m: 0, mt: 0.5, pl: 2 }}>
      {lines.map((line) =>
        line.kind === 'automated' ? (
          <Box
            component='li'
            key='automated'
            sx={{ color: 'text.secondary', fontSize: '0.875rem' }}
          >
            {line.count} automated {line.count === 1 ? 'revision' : 'revisions'}
            {line.sources.length > 0 ? `: ${line.sources.join(', ')}` : ''}
          </Box>
        ) : (
          <RevisionLineItem
            key={line.first.RevisionNum}
            first={line.first}
            last={line.last}
            spaceId={spaceId}
            unitId={unitId}
            report={report}
          />
        ),
      )}
    </Box>
  );
}

function RevisionLineItem({
  first,
  last,
  spaceId,
  unitId,
  report,
}: {
  first: ReleaseRevision;
  last: ReleaseRevision;
  spaceId: string;
  unitId: string;
  report: ReleaseChangesRead;
}) {
  const label =
    first.RevisionNum === last.RevisionNum
      ? `r${first.RevisionNum}`
      : `r${first.RevisionNum}–${last.RevisionNum}`;
  const changeSet = report.ChangeSets?.find(
    (candidate) => candidate.ChangeSetID === last.ChangeSetID,
  );
  return (
    <Box component='li' sx={{ fontSize: '0.875rem', py: 0.25 }}>
      <Stack direction='row' spacing={1.5} alignItems='baseline' flexWrap='wrap'>
        <Box sx={{ ...detailsMono, minWidth: '4em' }}>
          <NavLink
            to={unitRevisionHref(spaceId, unitId, last.RevisionNum ?? 0)}
            style={linkStyle}
          >
            {label}
          </NavLink>
        </Box>
        <Box sx={{ color: 'text.secondary' }}>{revisionAuthor(last, report.Names ?? {})}</Box>
        <Box
          sx={{
            color: last.Undescribed || !last.Description ? 'text.secondary' : undefined,
            wordBreak: 'break-word',
          }}
        >
          {revisionDescription(last)}
        </Box>
        {changeSet && <Box sx={{ color: 'text.secondary' }}>ChangeSet {changeSet.Slug}</Box>}
        <Box
          component='span'
          title={formatAbsolute(last.CreatedAt)}
          sx={{ color: 'text.secondary' }}
        >
          {formatRelative(last.CreatedAt)}
        </Box>
      </Stack>
      {last.Upstream?.map((upstream) => (
        <UpstreamChange
          key={`${upstream.UnitID}:${upstream.ToRevisionNum}`}
          merging={last}
          upstream={upstream}
          report={report}
        />
      ))}
    </Box>
  );
}

function UpstreamChange({
  merging,
  upstream,
  report,
}: {
  merging: ReleaseRevision;
  upstream: ReleaseUpstreamChange;
  report: ReleaseChangesRead;
}) {
  const name = nameOf(report, upstream.UnitID, 'an upstream unit');
  const unitLink = (revisionNum: number | undefined) =>
    upstream.SpaceID && upstream.UnitID ? (
      <NavLink
        to={unitRevisionHref(upstream.SpaceID, upstream.UnitID, revisionNum ?? 0)}
        style={linkStyle}
      >
        {name}
      </NavLink>
    ) : (
      name
    );
  const quoted = quotedUpstream(merging, upstream);
  const isClone = upstream.FromRevisionNum === undefined;

  return (
    <Box sx={{ pl: 3, color: 'text.secondary' }} data-testid='release-upstream-change'>
      {isClone ? (
        <>
          cloned from {unitLink(upstream.ToRevisionNum)} at revision {upstream.ToRevisionNum}
        </>
      ) : quoted ? (
        <>
          from {unitLink(quoted.RevisionNum)} revision {quoted.RevisionNum} by{' '}
          {revisionAuthor(quoted, report.Names ?? {})}
        </>
      ) : (
        <>
          from {unitLink(upstream.ToRevisionNum)} revisions {upstream.FromRevisionNum} to{' '}
          {upstream.ToRevisionNum}
          {upstream.HiddenRevisions ? `: ${upstream.HiddenRevisions} you cannot view` : ''}
          {upstream.SpaceID && upstream.UnitID && (
            <RevisionList
              revisions={upstream.Revisions}
              spaceId={upstream.SpaceID}
              unitId={upstream.UnitID}
              report={report}
            />
          )}
        </>
      )}
    </Box>
  );
}
