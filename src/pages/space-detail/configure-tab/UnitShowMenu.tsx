// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Show menu on the Configure tab: the ways this Space has to look at its Units. A Filter
 * narrows the table in place; a View opens in the View explorer, which shows its columns and
 * groups.
 */
import { useState } from 'react';
import { Link as RouterLink, type To } from 'react-router-dom';

import { consoleTokens as T } from '@/pages/change-orders/consoleStyle';
import { getApiErrorMessage } from '@/utility/error-functions';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import CheckIcon from '@mui/icons-material/Check';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ListSubheader from '@mui/material/ListSubheader';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';

/** One entry of the menu: a Filter or a View of the Space. */
export interface ShowChoice {
  key: string;
  slug: string;
  /** Quieter words after the name, such as the Filter's where. */
  detail?: string;
  href: To;
}

/** A list of the menu, with the state of its read. */
export interface ShowList {
  label: string;
  /** Quieter words after the label, said once for every entry: where they open. */
  note?: string;
  choices: ShowChoice[];
  isLoading: boolean;
  error?: unknown;
}

export interface UnitShowMenuProps {
  /** The Filter the table shows, or undefined for every Unit. */
  current?: string;
  allHref: To;
  lists: ShowList[];
}

const ITEM_SX = {
  display: 'flex',
  alignItems: 'baseline',
  gap: '10px',
  minHeight: 32,
  paddingLeft: '34px',
  position: 'relative',
  fontSize: 13,
  color: T.ink,
} as const;

const CHECK_SX = {
  position: 'absolute',
  left: 10,
  top: '50%',
  transform: 'translateY(-50%)',
  fontSize: 16,
  color: T.action,
} as const;

const SUBHEADER_SX = {
  fontSize: 11.5,
  fontWeight: 600,
  lineHeight: '28px',
  color: T.ink3,
  background: T.surface,
} as const;

export function UnitShowMenu({ current, allHref, lists }: UnitShowMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = () => setAnchor(null);

  return (
    <>
      <Button
        variant='outlined'
        color='inherit'
        onClick={(event) => setAnchor(event.currentTarget)}
        aria-haspopup='menu'
        aria-expanded={anchor ? 'true' : undefined}
        endIcon={<ArrowDropDownIcon />}
        data-testid='space-units-show'
        sx={{ fontWeight: 500, color: T.ink2 }}
      >
        Show
        <Box
          component='span'
          sx={{
            marginLeft: '6px',
            fontWeight: 600,
            color: T.ink,
            ...(current ? { fontFamily: T.mono, fontSize: 12.5 } : {}),
          }}
        >
          {current ?? 'All Units'}
        </Box>
      </Button>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={close}
        slotProps={{ paper: { sx: { minWidth: 280, maxWidth: 460, maxHeight: 420 } } }}
      >
        <MenuItem
          component={RouterLink}
          to={allHref}
          onClick={close}
          selected={!current}
          sx={ITEM_SX}
        >
          {!current && <CheckIcon sx={CHECK_SX} />}
          All Units
        </MenuItem>
        {lists.flatMap((list) => [
          <ListSubheader key={`head:${list.label}`} sx={SUBHEADER_SX}>
            {list.label}
            {list.note && (
              <Box component='span' sx={{ fontWeight: 400, marginLeft: '6px' }}>
                {list.note}
              </Box>
            )}
          </ListSubheader>,
          ...(list.isLoading
            ? [
                <MenuItem key={`reading:${list.label}`} disabled sx={ITEM_SX}>
                  Reading the {list.label}…
                </MenuItem>,
              ]
            : list.error
              ? [
                  <MenuItem
                    key={`error:${list.label}`}
                    disabled
                    sx={{ ...ITEM_SX, color: T.bad }}
                  >
                    {getApiErrorMessage(list.error, `The ${list.label} could not be read.`)}
                  </MenuItem>,
                ]
              : list.choices.length === 0
                ? [
                    <MenuItem key={`none:${list.label}`} disabled sx={ITEM_SX}>
                      None in this Space
                    </MenuItem>,
                  ]
                : list.choices.map((choice) => (
                    <MenuItem
                      key={choice.key}
                      component={RouterLink}
                      to={choice.href}
                      onClick={close}
                      selected={choice.slug === current}
                      data-testid='space-units-show-choice'
                      sx={ITEM_SX}
                    >
                      {choice.slug === current && <CheckIcon sx={CHECK_SX} />}
                      <Box
                        component='span'
                        sx={{ fontFamily: T.mono, fontSize: 12.5, flex: 'none' }}
                      >
                        {choice.slug}
                      </Box>
                      {choice.detail && (
                        <Box
                          component='span'
                          sx={{
                            fontSize: 12,
                            color: T.ink3,
                            minWidth: 0,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {choice.detail}
                        </Box>
                      )}
                    </MenuItem>
                  ))),
        ])}
      </Menu>
    </>
  );
}
