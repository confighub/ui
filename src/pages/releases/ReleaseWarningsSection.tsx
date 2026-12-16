// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useMemo } from 'react';

import { DetailsSection } from '@/components/details-drawer/DetailsFields';
import { detailsMono } from '@/components/details-drawer/detailsFormat';
import { NavLink } from '@/components/nav-link/NavLink';
import { useListUnitsByIdChunkedQuery } from '@/hooks/chunkedQueriesApi';
import { inClause, uniqueIds } from '@/hooks/inClauseChunks';
import { gateTitle, parseGateName } from '@/utility/name-format-functions';
import { spaceTriggerEditHref } from '@/utility/space-summary-counts';
import {
  type ReleaseRead,
  type TriggerRead,
  useListAllTriggersQuery,
} from '@confighub/rtk-query';
import Box from '@mui/material/Box';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import { MoreRowsButton } from '../change-orders/components/SpaceListing';
import { useCappedRows } from '../change-orders/components/useCappedRows';
import { unitConfigHref } from '../unit-detail/unitDetailHrefs';
import {
  type ReleaseWarning,
  releaseWarnings,
  warningTrigger,
  warningTriggerSlugs,
  warningUnits,
} from './releaseFields';

const linkStyle = { textDecoration: 'underline', cursor: 'pointer' } as const;

type UnitsRead =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'read'; slugById: ReadonlyMap<string, string> };

/**
 * The Warn Release Triggers that failed on what a Release bundles, as `cub release get` lists them:
 * each a link to its Trigger, with the Units it found something in, each a link to its
 * configuration, where a finding is fixed.
 */
export function ReleaseWarningsSection({ release }: { release: ReleaseRead }) {
  const warnings = useMemo(() => releaseWarnings(release), [release]);

  const triggerSlugs = useMemo(() => warningTriggerSlugs(warnings), [warnings]);
  const triggersRead = useListAllTriggersQuery(
    { where: `Event = 'Release' AND ${inClause('Slug', triggerSlugs)}` },
    { skip: triggerSlugs.length === 0 },
  );
  const triggers = useMemo(
    () => (triggersRead.data ?? []).flatMap((entry) => (entry.Trigger ? [entry.Trigger] : [])),
    [triggersRead.data],
  );

  const unitIds = useMemo(() => uniqueIds(warnings.flatMap((w) => w.unitIds)), [warnings]);
  const unitsQuery = useListUnitsByIdChunkedQuery(
    { unitIds, select: 'UnitID,Slug' },
    { skip: unitIds.length === 0 },
  );
  const units = useMemo((): UnitsRead => {
    if (unitsQuery.isError) return { status: 'failed' };
    if (unitIds.length > 0 && unitsQuery.currentData === undefined)
      return { status: 'loading' };
    const slugById = new Map<string, string>();
    for (const entry of unitsQuery.currentData ?? []) {
      if (entry.Unit?.UnitID) slugById.set(entry.Unit.UnitID, entry.Unit.Slug);
    }
    return { status: 'read', slugById };
  }, [unitIds.length, unitsQuery.isError, unitsQuery.currentData]);

  if (warnings.length === 0) return null;

  return (
    <DetailsSection title='Release warnings'>
      <Stack spacing={1.5} data-testid='release-warnings'>
        {warnings.map((warning) => (
          <WarningRow
            key={warning.gate}
            warning={warning}
            trigger={warningTrigger(warning.gate, triggers)}
            units={units}
            release={release}
          />
        ))}
      </Stack>
    </DetailsSection>
  );
}

function WarningRow({
  warning,
  trigger,
  units,
  release,
}: {
  warning: ReleaseWarning;
  trigger: TriggerRead | undefined;
  units: UnitsRead;
  release: ReleaseRead;
}) {
  const title = gateTitle(warning.gate, trigger);
  const { functionName } = parseGateName(warning.gate);
  const triggerHref =
    trigger?.SpaceID && trigger.TriggerID
      ? spaceTriggerEditHref(trigger.SpaceID, trigger.TriggerID)
      : undefined;

  return (
    <Box data-testid='release-warning'>
      <Typography variant='body2' sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
        {triggerHref ? (
          <NavLink to={triggerHref} style={linkStyle} data-testid='release-warning-trigger'>
            {title}
          </NavLink>
        ) : (
          title
        )}
        {functionName && (
          <Box
            component='span'
            sx={{ ...detailsMono, fontWeight: 400, color: 'text.secondary', ml: 1 }}
          >
            {functionName}
          </Box>
        )}
      </Typography>
      {warning.unitIds.length > 0 &&
        (units.status === 'loading' ? (
          <Skeleton width='30%' data-testid='release-warning-units-loading' />
        ) : units.status === 'failed' ? (
          <Typography variant='body2' color='error'>
            Could not load the Units.
          </Typography>
        ) : (
          <WarningUnits warning={warning} slugById={units.slugById} release={release} />
        ))}
    </Box>
  );
}

function WarningUnits({
  warning,
  slugById,
  release,
}: {
  warning: ReleaseWarning;
  slugById: ReadonlyMap<string, string>;
  release: ReleaseRead;
}) {
  const { units, missing } = useMemo(
    () => warningUnits(warning.unitIds, slugById, release.SpaceSlug),
    [warning.unitIds, slugById, release.SpaceSlug],
  );
  const rows = useCappedRows(units);
  const spaceId = release.SpaceID ?? '';

  return (
    <>
      <Box component='ul' sx={{ m: 0, mt: 0.5, pl: 2.5, ...detailsMono }}>
        {rows.visible.map((unit) => (
          <li key={unit.unitId}>
            <NavLink to={unitConfigHref(spaceId, unit.unitId)} style={linkStyle}>
              {unit.name}
            </NavLink>
          </li>
        ))}
      </Box>
      <MoreRowsButton total={units.length} more={rows.more} onShow={rows.showAll} />
      {missing > 0 && (
        <Typography variant='body2' color='text.secondary'>
          {missing === 1 ? '1 Unit' : `${missing} Units`} not found.
        </Typography>
      )}
    </>
  );
}
