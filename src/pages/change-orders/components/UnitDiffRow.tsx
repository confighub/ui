// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import type { ReactNode } from 'react';

import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import type { ConfigDiff } from '@confighub/rtk-query';

import { ConfigDiffView, type ConfigDiffColumns } from '@/components/config-diff/ConfigDiffView';
import type { DiffComments } from '@/components/config-diff/diffComments';
import { useDiffFold } from '@/components/config-diff/diffFolds';
import { ChangeOrderUnitHeader, type ChangeOrderUnitHeaderProps } from '../../x/apps/change-order/ChangeOrderUnitHeader';
import { componentTheme } from '../../x/apps/componentTheme';
import { changeOrderInk, changeOrderType } from '../changeOrdersTokens';

export interface UnitDiffRowProps
  extends Pick<ChangeOrderUnitHeaderProps, 'unitId' | 'spaceId' | 'slug' | 'resourceKind' | 'spaceName' | 'spaceHref' | 'linksHref'> {
  /** False for a Unit in which no field differs: it says so instead of drawing a diff. */
  changed: boolean;
  /** The server's diff of the changed resources (`serverDiffGroupParts`). Absent, `fallback` draws the change. */
  diff?: ConfigDiff;
  /** The page's shared columns (`useSharedDiffColumns`). */
  columns: ConfigDiffColumns;
  /** Lines between the header and the diff. */
  notes?: ReactNode;
  /** The change, drawn some other way, for a Unit with no server diff. */
  fallback?: ReactNode;
  /** Review comments on the diff's rows. */
  comments?: DiffComments;
}

/**
 * One Unit's change as authored: its header, then the server's diff of the
 * fields that change, or a line that none do.
 *
 * Never a promotion record, so never "written", and never "undetermined": a
 * Unit whose change could not be established is left out and counted by the
 * caller, not drawn here.
 *
 * Where the page provides `DiffFoldsContext`, a chevron before the header folds the
 * Unit's diff away, and each of its resources folds on its own.
 */
export function UnitDiffRow({
  unitId,
  spaceId,
  slug,
  resourceKind,
  spaceName,
  spaceHref,
  linksHref,
  changed,
  diff,
  columns,
  notes,
  comments,
  fallback,
}: UnitDiffRowProps) {
  const fold = useDiffFold(unitId);
  const folded = fold?.[0] === true;
  const header = (
    <ChangeOrderUnitHeader
      unitId={unitId}
      spaceId={spaceId}
      slug={slug}
      resourceKind={resourceKind}
      spaceName={spaceName}
      written={false}
      undetermined={false}
      unchanged={!changed}
      spaceHref={spaceHref}
      linksHref={linksHref}
    />
  );
  return (
    <Box data-folded={fold === undefined ? undefined : folded}>
      {fold === undefined ? (
        header
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'stretch', background: componentTheme.bgSubtle, borderTop: `1px solid ${componentTheme.borderSubtle}` }}>
          <ButtonBase
            aria-expanded={!folded}
            aria-label={`${folded ? 'Expand' : 'Collapse'} ${spaceName}/${slug}`}
            onClick={fold[1]}
            data-testid={`unit-diff-toggle-${unitId}`}
            sx={{
              flexShrink: 0,
              paddingLeft: '8px',
              '&:hover': { background: componentTheme.bgInset },
              '&.Mui-focusVisible': { outline: `2px solid ${componentTheme.accent}`, outlineOffset: '-2px' },
            }}
          >
            <ChevronRightIcon
              aria-hidden="true"
              sx={{
                fontSize: 18,
                color: componentTheme.fgSubtle,
                transform: folded ? 'none' : 'rotate(90deg)',
                transition: 'transform .15s',
                '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
              }}
            />
          </ButtonBase>
          {/* The header's own top border and indent are the wrapper's now. */}
          <Box sx={{ flex: 1, minWidth: 0, '& > *': { borderTop: 'none', paddingLeft: '8px' } }}>{header}</Box>
        </Box>
      )}
      {folded ? null : (
        <>
          {notes}
          {!changed ? (
            <Box sx={{ fontSize: changeOrderType.size.body, color: changeOrderInk.muted, padding: '4px 12px 10px' }}>
              No fields differ here.
            </Box>
          ) : diff !== undefined ? (
            <ConfigDiffView diff={diff} columns={columns} hideContext comments={comments} foldKey={fold === undefined ? undefined : unitId} />
          ) : (
            fallback
          )}
        </>
      )}
    </Box>
  );
}
