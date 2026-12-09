// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Space page's Configure tab, when the tabs are grouped by intent: what a person who edits
 * the configuration needs. The Units first, as the Units tab lists them, with a Show menu of the
 * Space's Filters and Views; then the Space's ChangeSets.
 *
 * A Filter narrows the table in place and is in the address (`?unitFilter=<slug>`), so the
 * narrowed table can be linked. A View opens in the View explorer.
 */
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

import { VIEW_KIND_ANNOTATION_KEY } from '@/components/query-builder/groupBy-annotation';
import {
  type ExtendedSpaceRead,
  useListFiltersQuery,
  useListViewsQuery,
} from '@confighub/rtk-query';
import Box from '@mui/material/Box';

import { SpaceChangesTab } from '../changes-tab/SpaceChangesTab';
import type { UnitNeed } from '../model/statusWords';
import { SpaceUnitsTab, type UnitsFilterLens } from '../units-tab/SpaceUnitsTab';
import { type ShowList, UnitShowMenu } from './UnitShowMenu';

/** The address parameter that holds the Filter the Units table shows. */
export const UNIT_FILTER_PARAM = 'unitFilter';

const VIEW_EXPLORER = '/x/view-explorer';

export interface SpaceConfigureTabProps {
  extendedSpace: ExtendedSpaceRead;
  need?: UnitNeed;
  onAddUnit: () => void;
}

export function SpaceConfigureTab({ extendedSpace, need, onAddUnit }: SpaceConfigureTabProps) {
  const space = extendedSpace.Space;
  const spaceId = space?.SpaceID ?? '';
  const [searchParams] = useSearchParams();
  const lensSlug = searchParams.get(UNIT_FILTER_PARAM) || undefined;

  // A count that is not known is not zero, so its list is read.
  const filterCount = extendedSpace.TotalFilterCount;
  const viewCount = extendedSpace.TotalViewCount;
  const filtersRead = useListFiltersQuery(
    { spaceId, orderBy: 'Slug' },
    { skip: !spaceId || (filterCount === 0 && !lensSlug) },
  );
  const viewsRead = useListViewsQuery(
    { spaceId, include: 'FilterID', orderBy: 'Slug' },
    { skip: !spaceId || viewCount === 0 },
  );

  const hrefWith = (slug: string | undefined) => {
    const params = new URLSearchParams(searchParams);
    if (slug) params.set(UNIT_FILTER_PARAM, slug);
    else params.delete(UNIT_FILTER_PARAM);
    return { search: `?${params.toString()}` };
  };
  const allHref = hrefWith(undefined);

  // Only Filters of Units narrow the Units table.
  const unitFilters = useMemo(
    () =>
      (filtersRead.data ?? []).flatMap((e) =>
        e.Filter?.FilterID && e.Filter.From === 'Unit'
          ? [{ id: e.Filter.FilterID, slug: e.Filter.Slug, where: e.Filter.Where }]
          : [],
      ),
    [filtersRead.data],
  );
  // Views another page owns, such as a Components grouping, are not shown in the explorer.
  const views = useMemo(
    () =>
      (viewsRead.data ?? []).flatMap((e) =>
        e.View?.ViewID && !e.View.Annotations?.[VIEW_KIND_ANNOTATION_KEY]
          ? [{ id: e.View.ViewID, slug: e.View.Slug }]
          : [],
      ),
    [viewsRead.data],
  );

  const lists: ShowList[] = [];
  if (filterCount !== 0 || lensSlug) {
    lists.push({
      label: 'Filters',
      isLoading: filtersRead.isLoading,
      error: filtersRead.data ? undefined : filtersRead.error,
      choices: unitFilters.map((f) => ({
        key: `filter:${f.id}`,
        slug: f.slug,
        detail: f.where ? `where ${f.where}` : 'All Units',
        href: hrefWith(f.slug),
      })),
    });
  }
  if (viewCount !== 0) {
    lists.push({
      label: 'Views',
      note: 'open in the View explorer',
      isLoading: viewsRead.isLoading,
      error: viewsRead.data ? undefined : viewsRead.error,
      choices: views.map((v) => ({
        key: `view:${v.id}`,
        slug: v.slug,
        href: `${VIEW_EXPLORER}?${new URLSearchParams({ view: v.id }).toString()}`,
      })),
    });
  }

  let lens: UnitsFilterLens | undefined;
  if (lensSlug) {
    const found = unitFilters.find((f) => f.slug === lensSlug);
    let state: UnitsFilterLens['state'];
    if (found) state = { kind: 'found', filterId: found.id };
    else if (filtersRead.isLoading || (!filtersRead.data && !filtersRead.error))
      state = { kind: 'reading' };
    else if (!filtersRead.data)
      state = {
        kind: 'failed',
        error: filtersRead.error,
        onRetry: () => void filtersRead.refetch(),
      };
    else state = { kind: 'missing' };
    lens = { slug: lensSlug, state, clearHref: allHref };
  }

  if (!space) return null;

  return (
    <Box data-testid='space-configure-tab'>
      <SpaceUnitsTab
        space={space}
        need={need}
        onAddUnit={onAddUnit}
        lens={lens}
        tools={
          lists.length > 0 ? (
            <UnitShowMenu current={lensSlug} allHref={allHref} lists={lists} />
          ) : undefined
        }
      />
      <SpaceChangesTab space={space} filters={['changesets']} title='ChangeSets' />
    </Box>
  );
}

export default SpaceConfigureTab;
