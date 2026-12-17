// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useCallback, useMemo } from 'react';

import { useListUsersByIdChunkedQuery } from '@/hooks/chunkedQueriesApi';

/**
 * The names of some Users, by ID, read in one chunked request. A name not read yet, or a User
 * the caller cannot see, is undefined: never the ID.
 */
export function useInboxPeople(
  userIds: readonly (string | undefined)[],
): (userId: string | undefined) => string | undefined {
  const ids = useMemo(
    () => [...new Set(userIds.filter((id): id is string => Boolean(id)))].sort(),
    [userIds],
  );
  const users = useListUsersByIdChunkedQuery({ userIds: ids }, { skip: ids.length === 0 });
  const names = useMemo(() => {
    const byId = new Map<string, string>();
    for (const entry of users.data ?? []) {
      const user = entry.User;
      const name = user?.DisplayName?.trim() || user?.Username;
      if (user?.UserID && name) byId.set(user.UserID, name);
    }
    return byId;
  }, [users.data]);
  return useCallback(
    (userId: string | undefined) => (userId ? names.get(userId) : undefined),
    [names],
  );
}
