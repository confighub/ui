// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * Bulk reads by id, split into requests the server accepts.
 *
 * The generated `listAllUnits`, `searchUnitData`, `searchRevisionData` and the two
 * mutation-source searches take one `where` string. For a large Component the
 * `<column> IN (...)` over every id is longer than the server's 8,192-character query
 * string, and a Revision search's `limit` goes over its 1,000-row cap, so the whole read
 * fails with HTTP 400. These endpoints take the ids themselves, send one request per
 * chunk from `chunkInClause` and return the rows of all chunks as one list, with the
 * generated endpoints' URLs, parameters, response types and tags.
 *
 * The cache key is the SET of ids: the same ids in another order or with duplicates
 * share one cache entry, so a list that arrives in a different order does not refetch.
 */
import {
  type ListAllReleasesApiArg,
  type ListAllResourcesApiArg,
  type ListAllResourcesApiResponse,
  type ListAllReleasesApiResponse,
  type ListAllRevisionsApiResponse,
  type ListAllUnitsApiArg,
  type ListAllUnitsApiResponse,
  type ListUsersApiResponse,
  type SearchRevisionDataApiResponse,
  type SearchRevisionMutationSourcesApiResponse,
  type SearchUnitBlameApiResponse,
  type SearchUnitDataApiResponse,
  type SearchUnitMutationSourcesApiResponse,
  confighubApi,
} from '@confighub/rtk-query';
import {
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
  type FetchBaseQueryMeta,
  defaultSerializeQueryArgs,
} from '@reduxjs/toolkit/query';

import { chunkIds, inClause } from './inClauseChunks';

/** At most this many chunk requests are in flight for one query. */
export const MAX_PARALLEL_CHUNKS = 4;

export interface ListAllUnitsChunkedArg
  extends Pick<ListAllUnitsApiArg, 'select' | 'include' | 'includeHidden'> {
  spaceIds: string[];
  /** ANDed with each chunk's `SpaceID IN (...)`. */
  where?: string;
}

export interface SpaceIdsArg {
  spaceIds: string[];
}

export interface ReleasesSinceArg {
  spaceIds: string[];
  /** RFC 3339 time; Releases created at or after it are read. */
  since: string;
  /**
   * A where expression the Releases also have to match, such as a filter the user chose. A where
   * expression is a conjunction of terms, with no grouping, so it is joined to the others with AND.
   */
  where?: string;
}

export interface RecentRevisionsArg {
  spaceIds: string[];
  /** The Revision `Source`s to read. */
  sources: string[];
  /** How many of the newest Revisions to return, across every Space. */
  limit: number;
}

export interface UnitIdsArg {
  unitIds: string[];
}

export interface ListUnitsByIdChunkedArg extends Pick<ListAllUnitsApiArg, 'select' | 'include'> {
  unitIds: string[];
}

export interface ListResourcesBySpaceChunkedArg extends Pick<ListAllResourcesApiArg, 'select'> {
  spaceIds: string[];
}

export interface RevisionIdsArg {
  revisionIds: string[];
}

export interface ReleaseIdsArg {
  releaseIds: string[];
}

export interface UserIdsArg {
  userIds: string[];
}

// The Release reads' fields, typed as the generated argument's so that
// tests/api-field-lists.pure.spec.ts checks them against the API.
const PUBLISHED_RELEASE_FIELDS: Pick<ListAllReleasesApiArg, 'select'> = {
  select:
    'ReleaseID,SpaceID,TargetID,ReleaseNum,ManifestDigest,CreatedAt,Published,LiveStatus',
};
const RELEASES_SINCE_FIELDS: Pick<ListAllReleasesApiArg, 'select'> = {
  select: 'ReleaseID,SpaceID,ReleaseNum,CreatedAt,Published,LiveStatus',
};
/** Every field, and every entity a Release references, for a table of Releases and their details. */
export const RELEASE_DETAILS_INCLUDE: Pick<ListAllReleasesApiArg, 'include'> = {
  include: 'SpaceID,TagID,ChangeOrderID,TargetID,UserID',
};

/** Ids for each request of a by-id read that a page fires on its own, kept short. */
export const BY_ID_CHUNK_SIZE = 50;

/** The base query RTK hands a `queryFn`: the API's own, with its auth handling. */
export type ChunkBaseQuery = (
  args: string | FetchArgs,
) => ReturnType<BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError>>;
/** `truncated`: a `maxPages` cap stopped a read before its last page. */
export type ChunkResult<T> =
  | { data: T[]; truncated?: boolean }
  | { error: FetchBaseQueryError };

/**
 * Sorted and without duplicates or empties: the form the cache key is built from.
 *
 * `ids` can be undefined: when a query is skipped, RTK still runs the endpoint's
 * `serializeQueryArgs` on `skipToken` (a Symbol, so every field reads undefined), and a
 * throw there takes the whole page down on first render.
 */
const idSet = (ids: readonly (string | undefined | null)[] | undefined): string[] =>
  Array.from(new Set((ids ?? []).filter((id): id is string => !!id))).sort();

/** The response header carrying the token for a list's next page. */
export const CONTINUE_HEADER = 'ConfigHub-Continue';

/** The largest page a list returns. */
export const PAGE_LIMIT = 1000;

/**
 * Every page of one list request: the request is repeated with the token from the
 * previous response's `ConfigHub-Continue` header until a response has none. A page can
 * hold fewer rows than the limit, or none, and still be followed by more, so the header
 * and not the row count says when the list is done.
 *
 * Every page sends `limit` (PAGE_LIMIT), which a read with `distinct_on=Off` must.
 * With `maxPages`, the read stops after that many pages and says `truncated`.
 */
export async function fetchAllPages<T>(
  args: FetchArgs,
  baseQuery: ChunkBaseQuery,
  { maxPages }: { maxPages?: number } = {},
): Promise<
  { data: T[]; truncated?: boolean; error?: undefined } | { error: FetchBaseQueryError }
> {
  const rows: T[] = [];
  let token: string | undefined;
  let pages = 0;
  do {
    if (maxPages !== undefined && pages >= maxPages) return { data: rows, truncated: true };
    const params: Record<string, unknown> = { ...args.params, limit: PAGE_LIMIT };
    if (token) params.continue = token;
    const result = await baseQuery({ ...args, params });
    if (result.error) return { error: result.error };
    pages += 1;
    rows.push(...((result.data as T[] | undefined) ?? []));
    const meta = result.meta as FetchBaseQueryMeta | undefined;
    token = meta?.response?.headers.get(CONTINUE_HEADER) ?? undefined;
  } while (token);
  return { data: rows };
}

/** Run `work` over `items`, at most `parallel` at a time, results in item order. */
export async function inParallel<T, R>(
  items: readonly T[],
  parallel: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, items.length) }, () => worker()));
  return results;
}

/**
 * One request per chunk, at most MAX_PARALLEL_CHUNKS at a time, rows concatenated in
 * chunk order. When a chunk fails, the result is the error of the first failed chunk:
 * a partial list would look complete to every caller. With `paged`, each chunk is read
 * to its last page, or to `maxPages` pages, and the result says `truncated` if any was
 * cut. `request` also receives the chunk's ids, for a clause that depends on them.
 */
export async function fetchChunks<T>(
  column: string,
  ids: readonly string[],
  request: (where: string, count: number, chunk: readonly string[]) => FetchArgs,
  baseQuery: ChunkBaseQuery,
  {
    paged = false,
    maxItems,
    maxPages,
  }: { paged?: boolean; maxItems?: number; maxPages?: number } = {},
): Promise<ChunkResult<T>> {
  const chunks = chunkIds(column, ids, { maxItems });
  const results: (
    | { data: T[]; truncated?: boolean }
    | { error: FetchBaseQueryError }
    | undefined
  )[] = new Array(chunks.length);
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const index = next++;
      const chunk = chunks[index];
      const args = request(inClause(column, chunk), chunk.length, chunk);
      const result = paged
        ? await fetchAllPages<T>(args, baseQuery, { maxPages })
        : await baseQuery(args);
      results[index] = result.error
        ? { error: result.error }
        : {
            data: (result.data as T[] | undefined) ?? [],
            truncated: 'truncated' in result && result.truncated === true,
          };
      // Later chunks cannot change the outcome once one has failed.
      if (result.error) next = chunks.length;
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(MAX_PARALLEL_CHUNKS, chunks.length) }, () => worker()),
  );

  const rows: T[] = [];
  let truncated = false;
  for (const result of results) {
    if (!result) continue;
    if ('error' in result) return { error: result.error };
    rows.push(...result.data);
    truncated = truncated || result.truncated === true;
  }
  return truncated ? { data: rows, truncated } : { data: rows };
}

const chunkedQueriesApi = confighubApi.injectEndpoints({
  endpoints: (build) => ({
    listAllUnitsChunked: build.query<ListAllUnitsApiResponse, ListAllUnitsChunkedArg>({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<ListAllUnitsApiResponse[number]>(
          'SpaceID',
          idSet(arg.spaceIds),
          (where) => ({
            url: `/unit`,
            params: {
              where: arg.where ? `${where} AND ${arg.where}` : where,
              select: arg.select,
              include: arg.include,
              include_hidden: arg.includeHidden,
            },
          }),
          baseQuery,
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { ...queryArgs, spaceIds: idSet(queryArgs.spaceIds) },
        }),
      providesTags: ['Unit'],
    }),
    // Units by ID, with the fields asked for: the Units a page already knows it wants, too many
    // to name in one filter.
    listUnitsByIdChunked: build.query<ListAllUnitsApiResponse, ListUnitsByIdChunkedArg>({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<ListAllUnitsApiResponse[number]>(
          'UnitID',
          idSet(arg.unitIds),
          (where) => ({ url: `/unit`, params: { where, select: arg.select, include: arg.include } }),
          baseQuery,
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { ...queryArgs, unitIds: idSet(queryArgs.unitIds) },
        }),
      providesTags: ['Unit'],
    }),
    // The resources of the Units in some Spaces, with the fields asked for.
    listResourcesBySpaceChunked: build.query<
      ListAllResourcesApiResponse,
      ListResourcesBySpaceChunkedArg
    >({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<ListAllResourcesApiResponse[number]>(
          'SpaceID',
          idSet(arg.spaceIds),
          (where) => ({ url: `/resource`, params: { where, select: arg.select } }),
          baseQuery,
          { paged: true },
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { ...queryArgs, spaceIds: idSet(queryArgs.spaceIds) },
        }),
      providesTags: ['Resource'],
    }),
    // Every published Release of the Spaces, narrowed to what picking each Space's
    // running Release and drawing its live status needs. Releases accumulate with every
    // publish, so unlike the reads above one chunk can run to several pages.
    listPublishedReleasesChunked: build.query<ListAllReleasesApiResponse, SpaceIdsArg>({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<ListAllReleasesApiResponse[number]>(
          'SpaceID',
          idSet(arg.spaceIds),
          (where) => ({
            url: `/release`,
            params: {
              where: `${where} AND Published = true`,
              select: PUBLISHED_RELEASE_FIELDS.select,
            },
          }),
          baseQuery,
          { paged: true },
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { spaceIds: idSet(queryArgs.spaceIds) },
        }),
      providesTags: ['Release'],
    }),
    // Every Release, withdrawn ones too: each was released on the day it was created. The search
    // keeps only the newest Release of each Space unless told distinct_on=Off.
    listReleasesSinceChunked: build.query<ListAllReleasesApiResponse, ReleasesSinceArg>({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<ListAllReleasesApiResponse[number]>(
          'SpaceID',
          idSet(arg.spaceIds),
          (where) => ({
            url: `/release`,
            params: {
              where: `${where} AND CreatedAt >= '${arg.since}'`,
              select: RELEASES_SINCE_FIELDS.select,
              distinct_on: 'Off',
            },
          }),
          baseQuery,
          { paged: true },
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { spaceIds: idSet(queryArgs.spaceIds), since: queryArgs.since },
        }),
      providesTags: ['Release'],
    }),
    listReleaseDetailsSinceChunked: build.query<ListAllReleasesApiResponse, ReleasesSinceArg>({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<ListAllReleasesApiResponse[number]>(
          'SpaceID',
          idSet(arg.spaceIds),
          (where) => ({
            url: `/release`,
            params: {
              where: `${where} AND CreatedAt >= '${arg.since}'${arg.where ? ` AND ${arg.where}` : ''}`,
              include: RELEASE_DETAILS_INCLUDE.include,
              distinct_on: 'Off',
            },
          }),
          baseQuery,
          { paged: true },
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { spaceIds: idSet(queryArgs.spaceIds), since: queryArgs.since, where: queryArgs.where ?? '' },
        }),
      providesTags: ['Release'],
    }),
    listReleasesByIdChunked: build.query<ListAllReleasesApiResponse, ReleaseIdsArg>({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<ListAllReleasesApiResponse[number]>(
          'ReleaseID',
          idSet(arg.releaseIds),
          (where) => ({ url: `/release`, params: { where } }),
          baseQuery,
          { maxItems: BY_ID_CHUNK_SIZE },
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { releaseIds: idSet(queryArgs.releaseIds) },
        }),
      providesTags: ['Release'],
    }),
    // The newest Revisions of the Spaces, of the given Sources, by every User and by none:
    // an activity feed. Each chunk returns its own newest `limit`, so the newest `limit` of
    // all of them are among the chunks' rows. distinct_on=Off, since the default keeps one
    // Revision per Unit, needs the explicit limit.
    listRecentRevisionsChunked: build.query<ListAllRevisionsApiResponse, RecentRevisionsArg>({
      queryFn: async (arg, _api, _extra, baseQuery) => {
        const sources = idSet(arg.sources)
          .map((source) => `'${source}'`)
          .join(', ');
        const result = await fetchChunks<ListAllRevisionsApiResponse[number]>(
          'SpaceID',
          idSet(arg.spaceIds),
          (where) => ({
            url: `/revision`,
            params: {
              where: `${where} AND Source IN (${sources})`,
              include: 'UserID,UnitID',
              limit: arg.limit,
              order_by: 'DESC:CreatedAt',
              distinct_on: 'Off',
            },
          }),
          baseQuery,
        );
        if ('error' in result) return result;
        // Parsed, since fractional seconds vary in length and so do not compare as text.
        const time = (row: ListAllRevisionsApiResponse[number]) =>
          Date.parse(row.Revision?.CreatedAt ?? '') || 0;
        const newest = [...result.data].sort((a, b) => time(b) - time(a)).slice(0, arg.limit);
        return { data: newest };
      },
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: {
            spaceIds: idSet(queryArgs.spaceIds),
            sources: idSet(queryArgs.sources),
            limit: queryArgs.limit,
          },
        }),
      providesTags: ['Revision'],
    }),
    listUsersByIdChunked: build.query<ListUsersApiResponse, UserIdsArg>({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<ListUsersApiResponse[number]>(
          'UserID',
          idSet(arg.userIds),
          (where) => ({ url: `/user`, params: { where } }),
          baseQuery,
          { maxItems: BY_ID_CHUNK_SIZE },
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { userIds: idSet(queryArgs.userIds) },
        }),
      providesTags: ['User'],
    }),
    searchUnitDataChunked: build.query<SearchUnitDataApiResponse, UnitIdsArg>({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<SearchUnitDataApiResponse[number]>(
          'UnitID',
          idSet(arg.unitIds),
          (where) => ({ url: `/unit_data`, params: { where } }),
          baseQuery,
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { unitIds: idSet(queryArgs.unitIds) },
        }),
      providesTags: ['Unit'],
    }),
    // distinct_on=Off: the default keeps one Revision per Unit, and a diff asks for two
    // of the same Unit. The server wants an explicit limit in exchange, and the rows of
    // one chunk are at most its ids.
    searchRevisionDataChunked: build.query<SearchRevisionDataApiResponse, RevisionIdsArg>({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<SearchRevisionDataApiResponse[number]>(
          'RevisionID',
          idSet(arg.revisionIds),
          (where, count) => ({
            url: `/revision_data`,
            params: { where, distinct_on: 'Off', limit: count },
          }),
          baseQuery,
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { revisionIds: idSet(queryArgs.revisionIds) },
        }),
      providesTags: ['Revision'],
    }),
    // The guarded fields of some Units, each as the Unit itself records it: its value, its guards
    // and which of them are inherited. The blame search returns at most 50 Units a request.
    searchGuardedFieldsChunked: build.query<SearchUnitBlameApiResponse, UnitIdsArg>({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<SearchUnitBlameApiResponse[number]>(
          'UnitID',
          idSet(arg.unitIds),
          (where, count) => ({
            url: `/unit_blame`,
            params: { where, flags: 'Guarded', upstream: false, limit: count },
          }),
          baseQuery,
          { maxItems: BY_ID_CHUNK_SIZE },
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { unitIds: idSet(queryArgs.unitIds) },
        }),
      providesTags: ['Unit'],
    }),
    searchUnitMutationSourcesChunked: build.query<
      SearchUnitMutationSourcesApiResponse,
      UnitIdsArg
    >({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<SearchUnitMutationSourcesApiResponse[number]>(
          'UnitID',
          idSet(arg.unitIds),
          (where) => ({ url: `/unit_mutation_sources`, params: { where } }),
          baseQuery,
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { unitIds: idSet(queryArgs.unitIds) },
        }),
      providesTags: ['Unit'],
    }),
    searchRevisionMutationSourcesChunked: build.query<
      SearchRevisionMutationSourcesApiResponse,
      RevisionIdsArg
    >({
      queryFn: (arg, _api, _extra, baseQuery) =>
        fetchChunks<SearchRevisionMutationSourcesApiResponse[number]>(
          'RevisionID',
          idSet(arg.revisionIds),
          (where, count) => ({
            url: `/revision_mutation_sources`,
            params: { where, distinct_on: 'Off', limit: count },
          }),
          baseQuery,
        ),
      serializeQueryArgs: ({ endpointName, endpointDefinition, queryArgs }) =>
        defaultSerializeQueryArgs({
          endpointName,
          endpointDefinition,
          queryArgs: { revisionIds: idSet(queryArgs.revisionIds) },
        }),
      providesTags: ['Revision'],
    }),
  }),
  overrideExisting: false,
});

export const {
  useListAllUnitsChunkedQuery,
  useListUnitsByIdChunkedQuery,
  useListResourcesBySpaceChunkedQuery,
  useListPublishedReleasesChunkedQuery,
  useListReleasesSinceChunkedQuery,
  useListReleaseDetailsSinceChunkedQuery,
  useListReleasesByIdChunkedQuery,
  useListRecentRevisionsChunkedQuery,
  useListUsersByIdChunkedQuery,
  useSearchUnitDataChunkedQuery,
  useSearchGuardedFieldsChunkedQuery,
  useSearchRevisionDataChunkedQuery,
  useSearchUnitMutationSourcesChunkedQuery,
  useSearchRevisionMutationSourcesChunkedQuery,
} = chunkedQueriesApi;

/** The published Releases of some Spaces as the cache has them, asking for nothing. */
export const useListPublishedReleasesChunkedQueryState =
  chunkedQueriesApi.endpoints.listPublishedReleasesChunked.useQueryState;
