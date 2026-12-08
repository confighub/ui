// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

interface ChangesPopoverProps {
  anchor: HTMLElement | null;
  onClose: () => void;
  /** One plain sentence per change. */
  changes: readonly string[];
}

/** "What did I change?": the unsaved changes of the active saved view, in plain words. */
export function ChangesPopover({ anchor, onClose, changes }: ChangesPopoverProps) {
  // Mounted only while open: closing removes the modal root in the same commit. Left mounted to run its exit transition, a slow CPU can leave it in place, invisible, taking every click.
  if (!anchor) return null;
  return (
    <Popover
      open={!!anchor}
      anchorEl={anchor}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ paper: { sx: { width: 320, p: 1.5 } } }}
    >
      <Typography
        variant='overline'
        color='text.secondary'
        component='div'
        sx={{ lineHeight: 1.6, mb: 0.5 }}
      >
        Unsaved changes
      </Typography>
      <Stack component='ul' spacing={0.75} sx={{ m: 0, pl: 2 }} data-testid='vx-changes-list'>
        {changes.map((c) => (
          <Typography key={c} component='li' variant='body2'>
            {c}
          </Typography>
        ))}
      </Stack>
    </Popover>
  );
}
