// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The columns of the config browser: each lists what the selection of the one before it holds,
 * and folds to a rail that names its own selection, so the document keeps the room.
 */
import type { MouseEvent, ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import Box from '@mui/material/Box';

import { componentTheme as t } from '../apps/componentTheme';

export interface ColumnRow {
  key: string;
  label: string;
  /** A quieter second part of the name, such as a resource's kind. */
  detail?: string;
  /** Put the detail after the name on one line, cut short where it does not fit. */
  detailInline?: boolean;
  /** What hovering the row says, such as a name the row leaves out. */
  title?: string;
  /** A mark before the name. */
  leading?: ReactNode;
  /** How far the row is indented: 0 for none. */
  depth?: number;
  /** Marks at the row's end. */
  trailing?: ReactNode;
  href: string;
  /** Where a click with Command or Control held goes, in place of a new tab. */
  altHref?: string;
}

interface ColumnProps {
  title: string;
  /** Replaces the title, for a column that offers more than one list. */
  heading?: ReactNode;
  rows: ColumnRow[];
  selectedKey?: string;
  /** The selection's name, for the rail. */
  selectedLabel?: string;
  /** A second row that is picked, beside the selection. */
  alsoKey?: string;
  /** A quiet line under the rows. */
  footer?: ReactNode;
  folded: boolean;
  onToggleFold: () => void;
  state?: 'loading' | 'error' | 'ready';
  emptyText: string;
  /** Shown in place of the rows. */
  children?: ReactNode;
  testId: string;
}

const HEAD_HEIGHT = 34;

/** The rows of a column, or of one panel in it. */
export const ColumnRows = ({
  rows,
  selectedKey,
  alsoKey,
  testId,
}: {
  rows: ColumnRow[];
  selectedKey?: string;
  alsoKey?: string;
  testId: string;
}) => {
  const navigate = useNavigate();
  return (
    <>
      {rows.map((row) => {
        const selected = row.key === selectedKey;
        const also = !selected && row.key === alsoKey;
        return (
          <Box
            key={row.key}
            component={Link}
            to={row.href}
            aria-current={selected ? 'true' : undefined}
            title={row.title}
            data-testid={`${testId}-row`}
            data-also={also || undefined}
            onClick={(event: MouseEvent) => {
              if (!row.altHref || !(event.metaKey || event.ctrlKey)) return;
              event.preventDefault();
              navigate(row.altHref);
            }}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              mx: '4px',
              px: '8px',
              py: '5px',
              borderRadius: `${t.radiusSm}px`,
              textDecoration: 'none',
              fontFamily: t.fontSans,
              fontSize: 13,
              lineHeight: 1.3,
              color: t.fgDefault,
              background: selected ? t.accentMuted : also ? t.bgInset : 'transparent',
              boxShadow: selected
                ? `inset 2px 0 0 ${t.accent}`
                : also
                  ? `inset 2px 0 0 ${t.fgSubtle}`
                  : 'none',
              fontWeight: selected || also ? 600 : 500,
              '&:hover': {
                background: selected ? t.accentMuted : also ? t.bgInset : t.bgSubtle,
              },
            }}
          >
            {Array.from({ length: row.depth ?? 0 }, (_, level) => (
              <Box
                key={level}
                aria-hidden
                sx={{
                  flex: '0 0 16px',
                  alignSelf: 'stretch',
                  my: '-5px',
                  ml: level === 0 ? '3px' : '-6px',
                  borderLeft: `1px solid ${t.borderDefault}`,
                }}
              />
            ))}
            {row.leading}
            {row.detailInline ? (
              <Box
                sx={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: '8px',
                }}
              >
                <Box
                  sx={{
                    flex: '0 1 auto',
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {row.label}
                </Box>
                {row.detail && (
                  <Box
                    sx={{
                      flex: '1 10 0',
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      fontSize: 11,
                      fontWeight: 500,
                      color: t.fgSubtle,
                    }}
                  >
                    {row.detail}
                  </Box>
                )}
              </Box>
            ) : (
              <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                {row.detail && (
                  <Box sx={{ fontSize: 11, fontWeight: 500, color: t.fgSubtle }}>
                    {row.detail}
                  </Box>
                )}
                {row.label}
              </Box>
            )}
            {row.trailing}
            <ChevronRightIcon
              sx={{ fontSize: 14, color: selected ? t.accent : t.borderEdge }}
            />
          </Box>
        );
      })}
    </>
  );
};

export const Column = ({
  title,
  heading,
  rows,
  selectedKey,
  selectedLabel,
  alsoKey,
  footer,
  folded,
  onToggleFold,
  state = 'ready',
  emptyText,
  children,
  testId,
}: ColumnProps) => {
  if (folded) {
    return (
      <Box
        component='button'
        type='button'
        onClick={onToggleFold}
        aria-label={`Show ${title}`}
        data-testid={`${testId}-rail`}
        sx={{
          all: 'unset',
          boxSizing: 'border-box',
          flex: '0 0 30px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '8px',
          pt: '9px',
          borderRight: `1px solid ${t.borderDefault}`,
          background: t.bgSubtle,
          cursor: 'pointer',
          color: t.fgMuted,
          '&:hover': { background: t.bgInset, color: t.fgDefault },
          '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}`, outlineOffset: -2 },
        }}
      >
        <ChevronRightIcon sx={{ fontSize: 16 }} />
        <Box
          sx={{
            writingMode: 'vertical-rl',
            fontFamily: t.fontSans,
            fontSize: 12,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            minHeight: 0,
          }}
        >
          <Box component='span' sx={{ color: t.fgSubtle, fontWeight: 500 }}>
            {title}
          </Box>
          {selectedLabel ? ` · ${selectedLabel}` : ''}
        </Box>
      </Box>
    );
  }

  return (
    <Box
      data-testid={testId}
      sx={{
        flex: '0 0 auto',
        width: 'clamp(160px, 15vw, 230px)',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        borderRight: `1px solid ${t.borderDefault}`,
        background: t.bgDefault,
      }}
    >
      <Box
        sx={{
          flex: `0 0 ${HEAD_HEIGHT}px`,
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          pl: '12px',
          pr: '4px',
          borderBottom: `1px solid ${t.borderMuted}`,
          fontFamily: t.fontSans,
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          color: t.fgSubtle,
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>{heading ?? title}</Box>
        <Box
          component='button'
          type='button'
          onClick={onToggleFold}
          aria-label={`Fold ${title}`}
          sx={{
            all: 'unset',
            display: 'flex',
            p: '3px',
            borderRadius: `${t.radiusSm}px`,
            cursor: 'pointer',
            color: t.fgSubtle,
            '&:hover': { background: t.bgInset, color: t.fgDefault },
          }}
        >
          <ChevronLeftIcon sx={{ fontSize: 16 }} />
        </Box>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', py: '4px' }}>
        {children ??
          (state === 'loading' ? (
            <ColumnNote>Loading…</ColumnNote>
          ) : state === 'error' ? (
            <ColumnNote tone='error'>Could not load {title.toLowerCase()}.</ColumnNote>
          ) : rows.length === 0 ? (
            <ColumnNote>{emptyText}</ColumnNote>
          ) : (
            <ColumnRows
              rows={rows}
              selectedKey={selectedKey}
              alsoKey={alsoKey}
              testId={testId}
            />
          ))}
        {footer}
      </Box>
    </Box>
  );
};

export const ColumnNote = ({ children, tone }: { children: ReactNode; tone?: 'error' }) => (
  <Box
    sx={{
      px: '12px',
      py: '8px',
      fontFamily: t.fontSans,
      fontSize: 12,
      color: tone === 'error' ? t.danger : t.fgSubtle,
    }}
  >
    {children}
  </Box>
);

interface PanelProps {
  title: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  /** A control at the end of the header, outside the toggle. */
  action?: ReactNode;
  children: ReactNode;
  testId: string;
}

/** One of the stacked panels of the first pane: a header that opens and closes it, and its list. */
export const Panel = ({
  title,
  count,
  open,
  onToggle,
  action,
  children,
  testId,
}: PanelProps) => (
  <Box
    data-testid={testId}
    sx={{
      // The open panels share the pane's height evenly.
      flex: open ? '1 1 0' : '0 0 auto',
      display: 'flex',
      flexDirection: 'column',
      minHeight: open ? 68 : 'auto',
      borderBottom: `1px solid ${t.borderDefault}`,
    }}
  >
    <Box
      sx={{ flex: `0 0 ${HEAD_HEIGHT}px`, display: 'flex', alignItems: 'center', pr: '4px' }}
    >
      <Box
        component='button'
        type='button'
        aria-expanded={open}
        onClick={onToggle}
        data-testid={`${testId}-toggle`}
        sx={{
          all: 'unset',
          boxSizing: 'border-box',
          flex: 1,
          minWidth: 0,
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          pl: '8px',
          pr: '8px',
          cursor: 'pointer',
          fontFamily: t.fontSans,
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
          color: open ? t.fgMuted : t.fgSubtle,
          '&:hover': { color: t.fgDefault },
          '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}`, outlineOffset: -2 },
        }}
      >
        <ChevronRightIcon sx={{ fontSize: 16, transform: open ? 'rotate(90deg)' : 'none' }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>{title}</Box>
        {count !== undefined && <Box sx={{ fontWeight: 500 }}>{count}</Box>}
      </Box>
      {action}
    </Box>
    {open && (
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {children}
      </Box>
    )}
  </Box>
);
