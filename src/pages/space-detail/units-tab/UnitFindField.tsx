// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Units tab's find field. `/` focuses it from anywhere on the page that is not a text field,
 * and Escape clears it, then leaves it.
 */
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef } from 'react';

import { R_MICRO, consoleTokens as T } from '@/pages/change-orders/consoleStyle';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';

const isTextTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

export interface UnitFindFieldProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function UnitFindField({ value, onChange, disabled = false }: UnitFindFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (disabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey || isTextTarget(event.target)) return;
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [disabled]);

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (value !== '') onChange('');
    else inputRef.current?.blur();
  };

  return (
    <Box
      component='label'
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        height: 32,
        width: 280,
        flexShrink: 1,
        minWidth: 160,
        padding: '0 6px 0 9px',
        border: `1px solid ${T.lineStrong}`,
        borderRadius: 1,
        background: T.surface,
        color: T.ink3,
        '&:focus-within': {
          borderColor: T.focus,
          outline: `2px solid ${T.focus}`,
          outlineOffset: -1,
        },
      }}
    >
      <SearchIcon aria-hidden='true' sx={{ fontSize: 16, flex: 'none' }} />
      <Box
        component='input'
        ref={inputRef}
        type='search'
        value={value}
        disabled={disabled}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
        onKeyDown={onInputKeyDown}
        placeholder='Find a Unit…'
        aria-label='Find a Unit'
        autoComplete='off'
        spellCheck={false}
        data-testid='space-units-find'
        sx={{
          flex: 1,
          minWidth: 0,
          height: 30,
          padding: 0,
          border: 0,
          outline: 0,
          background: 'none',
          font: 'inherit',
          fontFamily: T.sans,
          fontSize: 13.5,
          color: T.ink,
          '&::placeholder': { color: T.ink3, opacity: 1 },
          '&::-webkit-search-cancel-button': { display: 'none' },
        }}
      />
      {value !== '' && (
        <IconButton
          size='small'
          aria-label='Clear the find'
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
          sx={{ padding: '2px' }}
        >
          <CloseIcon sx={{ fontSize: 15 }} />
        </IconButton>
      )}
      <Box
        component='kbd'
        aria-hidden='true'
        sx={{
          flex: 'none',
          fontFamily: T.mono,
          fontSize: 11,
          lineHeight: '16px',
          color: T.ink3,
          border: `1px solid ${T.line}`,
          borderRadius: R_MICRO,
          padding: '0 5px',
          background: T.surfaceSunk,
        }}
      >
        /
      </Box>
    </Box>
  );
}
