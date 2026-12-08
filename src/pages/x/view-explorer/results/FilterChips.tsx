// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import CloseIcon from '@mui/icons-material/Close';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';

import { lensTitle, shortLens, shortLensText } from '../lenses/lensShort';
import type { EntityKind, Lens } from '../model/types';
import { useExplorerContext } from '../state/context';
import { useWork } from '../state/useExplorer';

/**
 * The view's filters as chips in the toolbar, while the filter column is
 * shut: a click opens the lens's editor under the chip, × removes it. Past
 * three, "+N more" opens the column. Hiding a lens and its "alone" count stay
 * in the column.
 */

const MAX_CHIPS = 3;

export function FilterChips() {
  const work = useWork();
  const { slots } = useExplorerContext();
  if (!work.lenses.length) return null;
  const shown = work.lenses.slice(0, MAX_CHIPS);
  const more = work.lenses.length - shown.length;
  return (
    <Box
      data-testid='vx-filter-chips'
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.75,
        minWidth: 0,
        flex: '0 1 auto',
        overflow: 'hidden',
      }}
    >
      {shown.map((l) => (
        <FilterChip key={l.id} entity={work.entity} lens={l} />
      ))}
      {more > 0 && (
        <Button
          size='small'
          color='inherit'
          onClick={() => slots.current.toggleFilterColumn()}
          data-testid='vx-filter-chips-more'
          sx={{
            flexShrink: 0,
            minWidth: 0,
            px: 0.75,
            fontSize: 12.5,
            fontWeight: 500,
            color: 'text.secondary',
            whiteSpace: 'nowrap',
          }}
        >
          +{more} more
        </Button>
      )}
    </Box>
  );
}

function FilterChip({ entity, lens }: { entity: EntityKind; lens: Lens }) {
  const { dispatch, slots } = useExplorerContext();
  const s = shortLens(entity, lens);
  const text = shortLensText(entity, lens);
  const hidden = !lens.enabled;
  const custom = lens.kind === 'custom';
  const dim = hidden ? 'text.disabled' : undefined;
  return (
    <Box
      data-testid='vx-filter-chip'
      data-lens-id={lens.id}
      data-enabled={lens.enabled}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        minWidth: 0,
        flex: '0 1 auto',
        height: 26,
        pl: 1,
        pr: 0.25,
        border: 1,
        borderStyle: hidden ? 'dashed' : 'solid',
        borderColor: 'divider',
        borderRadius: 999,
        bgcolor: 'background.default',
      }}
    >
      <ButtonBase
        onClick={(e) =>
          slots.current.openLensEditor({
            lensId: lens.id,
            anchorEl: e.currentTarget.parentElement ?? e.currentTarget,
          })
        }
        title={hidden ? `Hidden: ${lensTitle(entity, lens)}` : lensTitle(entity, lens)}
        aria-label={`Edit the filter ${text}${hidden ? ' (hidden)' : ''}`}
        aria-haspopup='dialog'
        sx={{
          minWidth: 0,
          height: '100%',
          borderRadius: 1,
          fontSize: 12.5,
          lineHeight: 1,
          whiteSpace: 'nowrap',
          '&.Mui-focusVisible': {
            outline: '2px solid',
            outlineColor: 'primary.main',
            outlineOffset: 2,
          },
        }}
      >
        <Box
          component='span'
          sx={{ display: 'block', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}
        >
          {custom ? (
            <Box
              component='span'
              sx={{
                fontSize: 10.5,
                fontWeight: 600,
                letterSpacing: '0.04em',
                color: dim ?? 'text.secondary',
                mr: 0.75,
              }}
            >
              WHERE
            </Box>
          ) : (
            <Box component='span' sx={{ fontWeight: 600, color: dim ?? 'text.primary' }}>
              {s.field}
            </Box>
          )}
          {!custom && (
            <Box
              component='span'
              sx={{ mx: 0.5, color: dim ?? (s.negated ? 'error.main' : 'text.disabled') }}
            >
              {s.op}
            </Box>
          )}
          <Box component='span' sx={{ color: dim ?? 'text.primary' }}>
            {s.value}
          </Box>
        </Box>
        {s.more > 0 && (
          <Box component='span' sx={{ flexShrink: 0, ml: 0.5, color: 'text.secondary' }}>
            +{s.more}
          </Box>
        )}
      </ButtonBase>
      <IconButton
        size='small'
        aria-label={`Remove the filter ${text}`}
        onClick={() => dispatch({ type: 'removeLens', lensId: lens.id })}
        data-testid='vx-filter-chip-remove'
        sx={{
          flexShrink: 0,
          width: 20,
          height: 20,
          ml: 0.25,
          color: 'text.disabled',
          '&:hover': { color: 'text.primary' },
        }}
      >
        <CloseIcon sx={{ fontSize: 14 }} />
      </IconButton>
    </Box>
  );
}
