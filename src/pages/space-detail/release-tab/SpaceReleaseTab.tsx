// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Space page's Release tab, when the tabs are grouped by intent: what a person who ships the
 * configuration needs. The Units a Release or an upgrade would change, by what holds them: ready
 * to release, held back by a gate, behind their upstream. Then the Space's Tags, which mark points
 * in its history. What shipped is on the Changes tab beside it.
 *
 * The Release itself is done on the Component's page; the header's verdict button goes there too.
 */
import { Link as RouterLink } from 'react-router-dom';

import { componentsHref } from '@/pages/x/view-explorer/unit-panel/links';
import type { ExtendedSpaceRead } from '@confighub/rtk-query';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';

import { SpaceRulesTab } from '../rules-tab/SpaceRulesTab';
import { SpaceUnitsTab } from '../units-tab/SpaceUnitsTab';

export interface SpaceReleaseTabProps {
  extendedSpace: ExtendedSpaceRead;
  onEditTrigger: (triggerId: string) => void;
  onCreateTrigger: () => void;
  onManageTriggers: () => void;
}

export function SpaceReleaseTab({
  extendedSpace,
  onEditTrigger,
  onCreateTrigger,
  onManageTriggers,
}: SpaceReleaseTabProps) {
  const space = extendedSpace.Space;
  const componentSlug = extendedSpace.Component?.Slug;
  if (!space?.SpaceID) return null;

  return (
    <Box data-testid='space-release-tab'>
      <SpaceUnitsTab
        space={space}
        arrangement='release'
        actions={
          componentSlug ? (
            <Button
              variant='outlined'
              color='inherit'
              component={RouterLink}
              to={componentsHref(componentSlug, space.SpaceID)}
              data-testid='space-release-component'
            >
              Release from {componentSlug}
            </Button>
          ) : undefined
        }
      />
      <SpaceRulesTab
        extendedSpace={extendedSpace}
        groups={['tags']}
        title='Tags'
        label='Tags of this Space'
        onEditTrigger={onEditTrigger}
        onCreateTrigger={onCreateTrigger}
        onManageTriggers={onManageTriggers}
      />
    </Box>
  );
}

export default SpaceReleaseTab;
