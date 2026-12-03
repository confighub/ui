// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import { Fragment, useMemo } from 'react';

import Box from '@mui/material/Box';

import { changeOrderAction, changeOrderBorder, changeOrderShape } from '../changeOrdersTokens';
import { SpacesMoreButton } from './SpaceListing';
import { FactLink } from './SummaryFacts';

/**
 * The Origin Spaces fact: where the change comes from (`ChangeOrder.OriginSpaceIDs`), on the
 * ChangeOrder page and its draft. A few are named and linked; more open the shared Space list, as
 * Scope does. An Invoke ChangeOrder has
 * none: nothing has been made anywhere until its Invocation runs.
 */
export function OriginSpaces({ spaces, invokes }: { spaces: readonly { spaceId: string; slug?: string }[]; invokes: boolean }) {
  const listed = useMemo(() => spaces.map((space) => ({ spaceId: space.spaceId, name: space.slug ?? '' })), [spaces]);
  if (invokes) return <>N/A</>;
  // Until every Origin has been read, a name would be a guess and an id is never shown.
  if (spaces.length === 0 || spaces.some((space) => space.slug === undefined)) return <>—</>;
  if (spaces.length <= ORIGINS_NAMED) {
    return (
      <Box component="span" data-testid="change-order-origin-spaces">
        {spaces.map((space, i) => (
          <Fragment key={space.spaceId}>
            {i > 0 ? ', ' : null}
            <FactLink href={`/spaces/${space.spaceId}`}>{space.slug}</FactLink>
          </Fragment>
        ))}
      </Box>
    );
  }
  return (
    <SpacesMoreButton
      spaces={listed}
      testId="change-order-origin-spaces"
      buttonSx={{
        font: 'inherit',
        color: 'inherit',
        textDecoration: 'underline dotted',
        textDecorationColor: changeOrderBorder.strong,
        textUnderlineOffset: '3px',
        '&.Mui-focusVisible': { outline: `2px solid ${changeOrderAction.focus}`, outlineOffset: 2, borderRadius: `${changeOrderShape.radius.xs}px` },
      }}
    >
      {`${spaces.length} Spaces`}
    </SpacesMoreButton>
  );
}

/** How many Origins the fact names before it gives a count instead. */
const ORIGINS_NAMED = 3;

