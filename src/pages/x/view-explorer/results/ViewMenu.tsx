// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useState } from 'react';

import type { SvgIconComponent } from '@mui/icons-material';
import CheckIcon from '@mui/icons-material/Check';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import GridViewOutlinedIcon from '@mui/icons-material/GridViewOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import ViewKanbanOutlinedIcon from '@mui/icons-material/ViewKanbanOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import MenuList from '@mui/material/MenuList';
import Popover from '@mui/material/Popover';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';

import { modKey } from '../lenses/layer';
import { Kbd } from '../lenses/parts';
import { isDirty } from '../model/reducer';
import { ENTITY_KINDS, type EntityKind, LAYOUTS, type Layout } from '../model/types';
import { foldsQuiet } from '../model/view-codec';
import { useExplorerContext } from '../state/context';
import { useResults } from '../state/results-context';
import { useActiveTab } from '../state/useExplorer';
import { entityChangedFrom, useSaveFlow } from '../tabs/useSaveFlow';
import { COMPACT, LABEL } from './compact';

/**
 * How the rows are drawn, in one menu: the layout and the kind of row as two
 * switches, Fold up to date, and the column, Text mode and Save with their
 * keys. Each of them has a key or another control as well; the menu is where
 * a person finds them.
 */

const LAYOUT_META: Record<Layout, { label: string; Icon: SvgIconComponent }> = {
  table: { label: 'Table', Icon: TableChartOutlinedIcon },
  board: { label: 'Board', Icon: ViewKanbanOutlinedIcon },
  matrix: { label: 'Matrix', Icon: GridViewOutlinedIcon },
};

const ENTITY_LABEL: Record<EntityKind, string> = {
  Space: 'Spaces',
  Unit: 'Units',
  Resource: 'Resources',
};

const SWITCH_SX = {
  display: 'flex',
  bgcolor: 'background.default',
  p: 0.25,
  borderRadius: 1.5,
  '& .MuiToggleButton-root': {
    flex: 1,
    border: 0,
    borderRadius: '6px !important',
    px: 1,
    py: 0.5,
    gap: 0.75,
    fontSize: 12.5,
    fontWeight: 600,
    color: 'text.secondary',
    textTransform: 'none',
    whiteSpace: 'nowrap',
  },
  '& .MuiToggleButton-root.Mui-selected, & .MuiToggleButton-root.Mui-selected:hover': {
    bgcolor: 'background.paper',
    color: 'text.primary',
    boxShadow: 1,
    '& svg': { color: 'primary.main' },
  },
} as const;

function Heading({ children }: { children: string }) {
  return (
    <Typography
      variant='overline'
      color='text.secondary'
      component='div'
      sx={{ lineHeight: 1.6, px: 0.5, pb: 0.5 }}
    >
      {children}
    </Typography>
  );
}

export function ViewMenu() {
  const { def, filterColumnOpen } = useResults();
  const { state, dispatch, slots, namingTabId } = useExplorerContext();
  const tab = useActiveTab();
  const { save, busy } = useSaveFlow();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { Icon } = LAYOUT_META[def.layout];
  const close = () => setAnchor(null);
  const run = (fn: () => void) => () => {
    close();
    fn();
  };
  const textMode = state.mode === 'text';
  const canFold = def.entity === 'Space' && def.layout === 'table';
  const saveLabel = tab.kind === 'temp' ? 'Save view…' : 'Save';
  const saveOff =
    busy ||
    namingTabId === tab.id ||
    (tab.kind === 'saved' && (!isDirty(tab) || !!entityChangedFrom(tab)));

  return (
    <>
      <Button
        size='small'
        color='inherit'
        variant='outlined'
        startIcon={<Icon sx={{ color: 'primary.main', fontSize: '16px !important' }} />}
        endIcon={<ExpandMoreIcon fontSize='small' />}
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup='dialog'
        aria-expanded={!!anchor}
        aria-label={`View: ${LAYOUT_META[def.layout].label}, ${ENTITY_LABEL[def.entity]}`}
        data-testid='vx-view-menu'
        sx={{
          flexShrink: 0,
          height: 30,
          px: 1.25,
          fontSize: 12.5,
          fontWeight: 600,
          borderColor: 'divider',
          bgcolor: 'background.paper',
          '&:hover': { bgcolor: 'grey.50', borderColor: 'grey.300' },
          [COMPACT]: {
            px: 0.75,
            minWidth: 0,
            [`& .${LABEL}`]: { display: 'none' },
            '& .MuiButton-startIcon': { m: 0 },
          },
        }}
      >
        <span className={LABEL}>View</span>
      </Button>
      {/* Mounted only while open: closing unmounts it at once. A closing popover left to its exit animation can stay mounted (invisible) while the page re-renders, and then takes every click. */}
      {anchor && (
        <Popover
          open
          anchorEl={anchor}
          onClose={close}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
          transformOrigin={{ vertical: 'top', horizontal: 'left' }}
          slotProps={{
            paper: { sx: { mt: 0.5, p: 1, width: 268 }, role: 'dialog', 'aria-label': 'View' },
          }}
          data-testid='vx-view-menu-panel'
        >
          <Heading>Layout</Heading>
          <ToggleButtonGroup
            size='small'
            exclusive
            value={def.layout}
            onChange={(_, next: Layout | null) => {
              close();
              if (next) dispatch({ type: 'setLayout', layout: next });
            }}
            aria-label='Layout'
            sx={SWITCH_SX}
          >
            {LAYOUTS.map((l) => {
              const { label, Icon: LayoutIcon } = LAYOUT_META[l];
              return (
                <ToggleButton
                  key={l}
                  value={l}
                  aria-label={label}
                  data-testid={`vx-layout-${l}`}
                  autoFocus={l === def.layout}
                >
                  <LayoutIcon sx={{ fontSize: 16 }} />
                  {label}
                </ToggleButton>
              );
            })}
          </ToggleButtonGroup>
          <Box sx={{ pt: 1.25 }}>
            <Heading>Rows</Heading>
            <ToggleButtonGroup
              size='small'
              exclusive
              value={def.entity}
              onChange={(_, next: EntityKind | null) => {
                close();
                if (next) dispatch({ type: 'setEntity', entity: next });
              }}
              aria-label='Rows'
              sx={SWITCH_SX}
            >
              {ENTITY_KINDS.map((k) => (
                <ToggleButton
                  key={k}
                  value={k}
                  aria-label={ENTITY_LABEL[k]}
                  data-testid={`vx-entity-${k}`}
                >
                  {ENTITY_LABEL[k]}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Box>
          <MenuList
            dense
            sx={{
              pt: 1,
              pb: 0,
              '& .MuiMenuItem-root': { borderRadius: 1, fontSize: 13 },
              '& .MuiListItemIcon-root': { minWidth: 26 },
            }}
          >
            {canFold && <Divider sx={{ my: 0.5 }} />}
            {canFold && (
              <MenuItem
                role='menuitemcheckbox'
                aria-checked={foldsQuiet(def)}
                data-testid='vx-fold-quiet'
                onClick={run(() => dispatch({ type: 'setFoldQuiet', on: !foldsQuiet(def) }))}
              >
                <ListItemIcon>
                  {foldsQuiet(def) && (
                    <CheckIcon sx={{ fontSize: 16, color: 'primary.main' }} />
                  )}
                </ListItemIcon>
                <ListItemText>Fold up to date</ListItemText>
              </MenuItem>
            )}
            <Divider sx={{ my: 0.5 }} />
            <MenuItem
              data-testid='vx-view-column'
              onClick={run(() => slots.current.toggleFilterColumn())}
            >
              <ListItemIcon />
              <ListItemText>
                {filterColumnOpen ? 'Fold the filter column' : 'Show the filter column'}
              </ListItemText>
              <Kbd>\</Kbd>
            </MenuItem>
            <MenuItem
              role='menuitemcheckbox'
              aria-checked={textMode}
              data-testid='vx-view-text-mode'
              onClick={run(() =>
                dispatch({ type: 'setMode', mode: textMode ? 'lenses' : 'text' }),
              )}
            >
              <ListItemIcon>
                {textMode && <CheckIcon sx={{ fontSize: 16, color: 'primary.main' }} />}
              </ListItemIcon>
              <ListItemText>Text mode</ListItemText>
              <Kbd>{modKey}E</Kbd>
            </MenuItem>
            {tab.kind !== 'builtin' && (
              <MenuItem data-testid='vx-view-save' disabled={saveOff} onClick={run(save)}>
                <ListItemIcon />
                <ListItemText>{saveLabel}</ListItemText>
                <Kbd>{modKey}S</Kbd>
              </MenuItem>
            )}
          </MenuList>
        </Popover>
      )}
    </>
  );
}
