// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { componentTheme } from '@/pages/x/apps/componentTheme';
import Box from '@mui/material/Box';

import { DetailsList, type PinnedLine } from '../components/DetailsList';
import type { Pin } from '../model/pins';

/**
 * The view's pinned fields of this Variant, at the top of Configuration: each field's value here,
 * and set here where it differs from its upstream. The same fields carry a pin in the list below.
 */
export function PinnedFields({
  pinned,
  onShowPin,
}: {
  pinned: readonly PinnedLine[];
  onShowPin: (pin: Pin) => void;
}) {
  return (
    <Box
      component='section'
      aria-label='Pinned fields'
      data-testid='vx-pinned-fields'
      sx={{
        mx: 1,
        mt: 1,
        mb: 0.5,
        px: 1.5,
        pt: 1,
        pb: 0.75,
        bgcolor: 'background.paper',
        border: `1px solid ${componentTheme.borderDefault}`,
        borderRadius: `${componentTheme.radiusMd}px`,
      }}
    >
      <Box
        component='h3'
        sx={{ m: 0, mb: 0.5, fontSize: 12, fontWeight: 600, color: 'text.secondary' }}
      >
        Pinned
      </Box>
      <DetailsList pinned={pinned} testId='vx-pinned-list' onShowPin={onShowPin} />
    </Box>
  );
}
