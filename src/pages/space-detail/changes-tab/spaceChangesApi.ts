// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The reads of the Space page's Changes tab. Each list is paged on its own, with the token of
 * the `ConfigHub-Continue` header, which the generated list endpoints drop: "Show older" needs one
 * cursor per list, since the merge of the lists is cut where the first of them stops
 * (`model/spaceChanges.ts`).
 *
 * The Revisions are two lists: those a ChangeOrder names (`LEN(ChangeOrders) > 0`) and the rest.
 * So the ChangeOrders filter pages promotions only, and the Revisions filter does not page through
 * them. `distinct_on=Off`: the Revision search otherwise keeps one Revision per Unit.
 */
import { BY_ID_CHUNK_SIZE, CONTINUE_HEADER, fetchChunks } from '@/hooks/chunkedQueriesApi';
import {
  type ExtendedChangeSetRead,
  type ExtendedReleaseRead,
  type ExtendedRevisionRead,
  type ListAllChangeOrdersApiResponse,
  type ListAllRevisionsApiArg,
  type ListAllRevisionsApiResponse,
  type ListChangeSetsApiArg,
  type ListChangeSetsApiResponse,
  type ListExtendedReleasesApiArg,
  type ListExtendedReleasesApiResponse,
  confighubApi,
} from '@confighub/rtk-query';
import { type FetchBaseQueryMeta, defaultSerializeQueryArgs } from '@reduxjs/toolkit/query';

import { CHANGES_PAGE_SIZE } from '../model/spaceChanges';

/** One page of a list, and where the next one starts: absent on the last page. */
export interface ChangesPage<T> {
  rows: T[];
  continueToken?: string;
}

export interface SpaceRevisionPagesArg {
  spaceId: string;
  /** The Revisions a ChangeOrder names, or the others. */
  promotions: boolean;
}

export interface SpacePagesArg {
  spaceId: string;
}

// Typed as the generated arguments, so that tests/api-field-lists.pure.spec.ts checks the names.
const PROMOTION_FIELDS = {
  include: 'UserID,ChangeOrders',
  orderBy: 'DESC:CreatedAt',
} satisfies Pick<ListAllRevisionsApiArg, 'include' | 'orderBy'>;
const REVISION_FIELDS = {
  include: 'UserID,ChangeSetID',
  orderBy: 'DESC:CreatedAt',
} satisfies Pick<ListAllRevisionsApiArg, 'include' | 'orderBy'>;
const RELEASE_FIELDS = {
  include: 'ChangeOrderID,TargetID,UserID',
  orderBy: 'DESC:CreatedAt',
} satisfies Pick<ListExtendedReleasesApiArg, 'include' | 'orderBy'>;
const CHANGE_SET_FIELDS = {
  orderBy: 'DESC:CreatedAt',
} satisfies Pick<ListChangeSetsApiArg, 'orderBy'>;

const continueOf = (meta: unknown): string | undefined =>
  (meta as FetchBaseQueryMeta | undefined)?.response?.headers.get(CONTINUE_HEADER) ||
  undefined;

/** The first page has no token; `''` sends none. */
const PAGED = {
  initialPageParam: '',
  getNextPageParam: (lastPage: { continueToken?: string }) => lastPage.continueToken,
};
const continueParam = (pageParam: string) => (pageParam === '' ? undefined : pageParam);

const sortedIds = (ids: readonly string[] | undefined) =>
  Array.from(new Set((ids ?? []).filter(Boolean))).sort();

const spaceChangesApi = confighubApi.injectEndpoints({
  endpoints: (build) => ({
    listSpaceChangeRevisionPages: build.infiniteQuery<
      ChangesPage<ExtendedRevisionRead>,
      SpaceRevisionPagesArg,
      string
    >({
      infiniteQueryOptions: PAGED,
      query: ({ queryArg, pageParam }) => {
        const fields = queryArg.promotions ? PROMOTION_FIELDS : REVISION_FIELDS;
        return {
          url: `/revision`,
          params: {
            // Revision 1 of every Unit is empty, made with it: not a change anyone made.
            where: `SpaceID = '${queryArg.spaceId}' AND RevisionNum > 1 AND LEN(ChangeOrders) ${queryArg.promotions ? '> 0' : '= 0'}`,
            include: fields.include,
            order_by: fields.orderBy,
            distinct_on: 'Off',
            limit: CHANGES_PAGE_SIZE,
            continue: continueParam(pageParam),
          },
        };
      },
      transformResponse: (rows: ListAllRevisionsApiResponse, meta) => ({
        rows: rows ?? [],
        continueToken: continueOf(meta),
      }),
      providesTags: ['Revision'],
    }),
    listSpaceChangeReleasePages: build.infiniteQuery<
      ChangesPage<ExtendedReleaseRead>,
      SpacePagesArg,
      string
    >({
      infiniteQueryOptions: PAGED,
      query: ({ queryArg, pageParam }) => ({
        url: `/space/${queryArg.spaceId}/release`,
        params: {
          include: RELEASE_FIELDS.include,
          order_by: RELEASE_FIELDS.orderBy,
          limit: CHANGES_PAGE_SIZE,
          continue: continueParam(pageParam),
        },
      }),
      transformResponse: (rows: ListExtendedReleasesApiResponse, meta) => ({
        rows: rows ?? [],
        continueToken: continueOf(meta),
      }),
      providesTags: ['Release'],
    }),
    listSpaceChangeChangeSetPages: build.infiniteQuery<
      ChangesPage<ExtendedChangeSetRead>,
      SpacePagesArg,
      string
    >({
      infiniteQueryOptions: PAGED,
      query: ({ queryArg, pageParam }) => ({
        url: `/space/${queryArg.spaceId}/change_set`,
        params: {
          order_by: CHANGE_SET_FIELDS.orderBy,
          limit: CHANGES_PAGE_SIZE,
          continue: continueParam(pageParam),
        },
      }),
      transformResponse: (rows: ListChangeSetsApiResponse, meta) => ({
        rows: rows ?? [],
        continueToken: continueOf(meta),
      }),
      providesTags: ['ChangeSet'],
    }),
    // The ChangeOrders the promotions name, for their State: the server derives it on a
    // ChangeOrder read, and a Revision's included ChangeOrders do not carry it.
    listSpaceChangeOrdersById: build.query<
      ListAllChangeOrdersApiResponse,
      { changeOrderIds: string[] }
    >({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<ListAllChangeOrdersApiResponse[number]>(
          'ChangeOrderID',
          sortedIds(arg.changeOrderIds),
          (where) => ({ url: `/change_order`, params: { where } }),
          baseQuery,
          { maxItems: BY_ID_CHUNK_SIZE },
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { changeOrderIds: sortedIds(queryArgs?.changeOrderIds) },
        }),
      providesTags: ['ChangeOrder'],
    }),
  }),
});

export const {
  useListSpaceChangeRevisionPagesInfiniteQuery,
  useListSpaceChangeReleasePagesInfiniteQuery,
  useListSpaceChangeChangeSetPagesInfiniteQuery,
  useListSpaceChangeOrdersByIdQuery,
} = spaceChangesApi;
