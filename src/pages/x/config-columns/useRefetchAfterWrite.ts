// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useEffect } from 'react';

/** The parts of a query's result that say when it was asked for. */
interface TimedQuery {
  isFetching: boolean;
  isUninitialized: boolean;
  startedTimeStamp?: number;
  refetch: () => unknown;
}

/**
 * Reads a query again when its answer was asked for before a write finished. A write refetches
 * what it changes, but not a read that is still running at that moment, which is what the dry run
 * just before the write leaves behind: that read's answer is from before the write.
 */
export function useRefetchAfterWrite(query: TimedQuery, writtenAt: number | undefined): void {
  const { isFetching, isUninitialized, startedTimeStamp, refetch } = query;
  useEffect(() => {
    if (writtenAt === undefined || isFetching || isUninitialized) return;
    if (startedTimeStamp !== undefined && startedTimeStamp < writtenAt) refetch();
  }, [writtenAt, isFetching, isUninitialized, startedTimeStamp, refetch]);
}
