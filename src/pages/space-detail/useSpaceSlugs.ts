// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useMemo } from 'react';

import { inClause } from '@/hooks/inClauseChunks';
import { useListSpacesQuery } from '@confighub/rtk-query';

import { idsInTexts } from './model/readableText';

/**
 * The slugs of the Spaces whose ids appear in the texts, by id, so the texts can name them. One
 * read, only when a text holds an id; a Space the reader cannot see stays out of the map.
 */
export function useSpaceSlugs(texts: Iterable<string | undefined>): ReadonlyMap<string, string> {
  const ids = idsInTexts(texts);
  const key = ids.join(',');
  const stableIds = useMemo(() => (key ? key.split(',') : []), [key]);
  const { data } = useListSpacesQuery(
    { where: inClause('SpaceID', stableIds), select: 'SpaceID,Slug' },
    { skip: stableIds.length === 0 },
  );
  return useMemo(() => {
    const map = new Map<string, string>();
    for (const s of data ?? []) {
      if (s.Space?.SpaceID && s.Space.Slug) map.set(s.Space.SpaceID.toLowerCase(), s.Space.Slug);
    }
    return map;
  }, [data]);
}
