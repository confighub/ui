// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import { useMemo } from 'react';

import { useGetChangeOrderSourceDiffQuery } from './changeOrderImageDiffApi';
import { imageChangesOfRead, type ImageChanges } from './imageChange';

export interface UseChangeOrderImageChangesArgs {
  changeOrderId: string | undefined;
  /** The ChangeOrder's Origins (`changeOrderOrigins`), whose Units hold the change at the source. */
  originSpaceIds: readonly string[];
  /** True to make no request: the row is off screen, or the ChangeOrder has no change of its own to read. */
  skip?: boolean;
}

/**
 * The image moves and field summary of one ChangeOrder, at its source.
 *
 * One `GET /api/unit_diff` over the Origins, from the Revision before the
 * ChangeOrder to the ChangeOrder's own (`Before:ChangeOrder:<id>` →
 * `ChangeOrder:<id>`). A Unit the ChangeOrder never touched has no Revision on
 * either side and comes back with an empty diff, so it adds nothing.
 * `include=Context` brings the unchanged siblings of each changed container,
 * which is where `restartPolicy: Always` (a native sidecar) is read.
 *
 * Shared by the list and the detail page: RTK Query keys the request by its
 * arguments, so both views read one cache entry. Never polls, and carries no
 * `Unit` tag (`changeOrderImageDiffApi`): the change a ChangeOrder makes at its
 * source does not move once made, so a Unit write elsewhere must not refetch it.
 *
 * Only for ChangeOrders whose Origins hold the change as their own Revisions
 * (`changeOrderOriginsReached`). An Invoke ChangeOrder has no Origins, and a
 * fan-out one's change is read over the Units its Links take from
 * (`useFanOutImageChanges`), so callers must pass `skip` for those rather than
 * read an empty diff as "No image change".
 */
export function useChangeOrderImageChanges({
  changeOrderId,
  originSpaceIds,
  skip = false,
}: UseChangeOrderImageChangesArgs): ImageChanges {
  const origins = useMemo(() => [...originSpaceIds].sort(), [originSpaceIds]);
  const ready = changeOrderId !== undefined && changeOrderId !== '' && origins.length > 0;
  const { currentData, isError } = useGetChangeOrderSourceDiffQuery(
    { originSpaceIds: origins, changeOrderId: changeOrderId ?? '' },
    { skip: skip || !ready },
  );

  return useMemo(() => imageChangesOfRead(currentData, isError), [currentData, isError]);
}
