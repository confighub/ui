// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The cells of a Rules row, the group row and the note row. A row's name is its link, stretched
 * over the row; every other link and every peek in the row sits above it.
 */
import type { MouseEvent, ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';

import { When } from '@/components/console-detail/ConsoleDetail';
import { InfoPeekTooltip } from '@/components/info-peek/InfoPeek';
import { TRIGGER_SELECTION_STATUS_DISPLAY } from '@/components/trigger-selection/useTriggerSelection';
import {
  ABOVE_ROW_LINK_SX,
  ROW_LINK_SX,
  consoleTokens as T,
  controlSx,
} from '@/pages/change-orders/consoleStyle';
import type { TriggerRowStatus } from '@/pages/space-detail/model/spaceRules';
import { NEED_TONE, NEED_WORD } from '@/pages/space-detail/model/statusWords';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import { CUT } from './ruleStyle';
import type { RuleGroup, RuleItem, RuleNote, RulePart } from './useSpaceRules';

const GREY = { color: T.ink2, background: T.idleSoft };

function Mark({ word, tone }: { word: string; tone: { color: string; background: string } }) {
  return (
    <Box
      component='span'
      sx={{
        ...tone,
        fontSize: 11.5,
        lineHeight: T.lh,
        fontWeight: 600,
        padding: '1px 8px',
        borderRadius: '999px',
        whiteSpace: 'nowrap',
        flex: 'none',
      }}
    >
      {word}
    </Box>
  );
}

const Code = ({ children }: { children: string }) => (
  <Box
    component='span'
    sx={{ fontFamily: T.mono, fontVariantLigatures: 'none', fontSize: 12, color: T.ink2 }}
  >
    {children}
  </Box>
);

const partsText = (parts: readonly RulePart[]) =>
  parts.map((p) => (typeof p === 'string' ? p : p.code)).join('');

/** The row's name: its link where it has one, then the slug after a display name. */
export function NameCell({
  item,
  editHref,
  onEditTrigger,
}: {
  item: RuleItem;
  editHref: (triggerId: string) => string;
  onEditTrigger: (triggerId: string) => void;
}) {
  const nameSx = item.mono
    ? { fontFamily: T.mono, fontVariantLigatures: 'none', fontSize: 13, fontWeight: 500 }
    : { fontSize: 12.5, fontWeight: 500 };
  const sx = {
    ...nameSx,
    lineHeight: T.lh,
    color: T.ink,
    display: 'block',
    minWidth: 0,
    ...CUT,
  };
  const to = item.editTriggerId ? editHref(item.editTriggerId) : item.href;
  const triggerId = item.editTriggerId;
  // A plain click opens the drawer in place; the other clicks keep the link's own meaning.
  const onClick = triggerId
    ? (event: MouseEvent) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        event.preventDefault();
        onEditTrigger(triggerId);
      }
    : undefined;
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '8px', minWidth: 0 }}>
      {to ? (
        <Typography
          component={RouterLink}
          to={to}
          onClick={onClick}
          title={item.name}
          data-testid='space-rules-row-link'
          sx={{
            ...ROW_LINK_SX,
            ...sx,
            flex: '0 1 auto',
            '&:hover': { textDecoration: 'underline' },
          }}
        >
          {item.name}
        </Typography>
      ) : (
        <Typography component='span' title={item.name} sx={{ ...sx, flex: '0 1 auto' }}>
          {item.name}
        </Typography>
      )}
      {item.slug && (
        <Box
          component='span'
          sx={{
            fontFamily: T.mono,
            fontVariantLigatures: 'none',
            fontSize: 12,
            lineHeight: T.lh,
            color: T.ink3,
            minWidth: 0,
            ...CUT,
          }}
        >
          {item.slug}
        </Box>
      )}
    </Box>
  );
}

/** What the rule does, cut to its column, with the whole of it on hover. */
export function WhatCell({ parts }: { parts: readonly RulePart[] }) {
  return (
    <Typography
      component='span'
      title={partsText(parts)}
      sx={{
        ...ABOVE_ROW_LINK_SX,
        fontSize: 12.5,
        lineHeight: T.lh,
        color: T.ink2,
        display: 'block',
        ...CUT,
      }}
    >
      {parts.map((part, i) =>
        typeof part === 'string' ? part : <Code key={i}>{part.code}</Code>,
      )}
    </Typography>
  );
}

/** The Space the rule resides in: this one, or a link to the other. */
export function FromCell({ from, pending }: { from: RuleItem['from']; pending: boolean }) {
  const text = { fontSize: 12.5, lineHeight: T.lh, ...CUT, display: 'block' } as const;
  if (!from) return <Typography sx={{ ...text, color: T.ink2 }}>This Space</Typography>;
  if (!from.slug) {
    return (
      <Typography sx={{ ...text, color: T.ink3 }}>
        {pending ? '' : 'A Space you cannot see'}
      </Typography>
    );
  }
  return (
    <Typography
      component={RouterLink}
      to={`/spaces/${from.spaceId}`}
      title={from.slug}
      sx={{
        ...ABOVE_ROW_LINK_SX,
        ...text,
        fontFamily: T.mono,
        fontVariantLigatures: 'none',
        fontSize: 12,
        color: T.ink2,
        textDecoration: 'none',
        '&:hover': { color: T.ink, textDecoration: 'underline' },
      }}
    >
      {from.slug}
    </Typography>
  );
}

const SELECTION = TRIGGER_SELECTION_STATUS_DISPLAY;
const STANDING: Record<
  Exclude<TriggerRowStatus, 'gated' | 'warning'>,
  { word: string; description: string; manage: boolean }
> = {
  notApplied: {
    word: SELECTION.notApplied.label,
    description: SELECTION.notApplied.description,
    manage: true,
  },
  noLongerSelected: {
    word: SELECTION.noLongerSelected.label,
    description: SELECTION.noLongerSelected.description,
    manage: true,
  },
  notSelected: {
    word: 'Not selected',
    description:
      "In this Space, but the Space's Where Trigger and Trigger Filter do not select it, so it does not run on the Space's Units",
    manage: false,
  },
  disabled: {
    word: 'Disabled',
    description: 'It does not run until it is enabled',
    manage: false,
  },
};

const UnitLink = ({
  spaceId,
  unitId,
  slug,
}: {
  spaceId: string;
  unitId: string;
  slug: string;
}) => (
  <Typography
    component={RouterLink}
    to={`/units/${spaceId}/${unitId}`}
    title={slug}
    sx={{
      ...ABOVE_ROW_LINK_SX,
      fontFamily: T.mono,
      fontVariantLigatures: 'none',
      fontSize: 12,
      lineHeight: T.lh,
      color: T.ink,
      textDecoration: 'none',
      minWidth: 0,
      ...CUT,
      '&:hover': { textDecoration: 'underline' },
    }}
  >
    {slug}
  </Typography>
);

/** The row's status: the Trigger's gate or warning with the Units it fails, or how it stands with the Space. */
export function StatusCell({
  item,
  spaceId,
  onManageTriggers,
}: {
  item: RuleItem;
  spaceId: string;
  onManageTriggers: () => void;
}) {
  if (item.need) {
    return <Mark word={NEED_WORD[item.need]} tone={NEED_TONE[item.need]} />;
  }
  const row = item.trigger;
  if (!row?.status) {
    return item.mark ? <Mark word={item.mark} tone={GREY} /> : null;
  }
  const { status } = row;
  if (status === 'gated' || status === 'warning') {
    const units = status === 'gated' ? row.failures.gated : row.failures.warned;
    const [first, ...rest] = units;
    const tone = NEED_TONE[status];
    const mark = <Mark word={NEED_WORD[status]} tone={tone} />;
    return (
      <Box
        sx={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}
        data-testid='space-rules-status'
      >
        {row.trigger.Description ? (
          <InfoPeekTooltip
            color={tone.color}
            sans
            spec={{ eyebrow: NEED_WORD[status], lines: [row.trigger.Description] }}
            maxWidth={360}
          >
            <Box
              component='span'
              sx={{ ...ABOVE_ROW_LINK_SX, display: 'inline-flex', flex: 'none' }}
            >
              {mark}
            </Box>
          </InfoPeekTooltip>
        ) : (
          mark
        )}
        {first && <UnitLink spaceId={spaceId} unitId={first.unitId} slug={first.slug} />}
        {rest.length > 0 && (
          <InfoPeekTooltip
            color={tone.color}
            sans
            spec={{ eyebrow: `${units.length} Units`, lines: units.map((u) => u.slug) }}
          >
            <Box
              component='span'
              sx={{
                ...ABOVE_ROW_LINK_SX,
                flex: 'none',
                fontSize: 12.5,
                lineHeight: T.lh,
                fontWeight: 500,
                color: T.ink3,
              }}
            >
              +{rest.length}
            </Box>
          </InfoPeekTooltip>
        )}
      </Box>
    );
  }
  const standing = STANDING[status];
  return (
    <InfoPeekTooltip
      color={T.ink2}
      sans
      maxWidth={360}
      spec={{
        eyebrow: standing.word,
        lines: [`${standing.description}.`],
        action: standing.manage ? 'Manage Triggers' : undefined,
      }}
      onAction={standing.manage ? onManageTriggers : undefined}
    >
      <Box
        component='span'
        sx={{ ...ABOVE_ROW_LINK_SX, display: 'inline-flex' }}
        data-testid='space-rules-status'
      >
        <Mark word={standing.word} tone={GREY} />
      </Box>
    </InfoPeekTooltip>
  );
}

export function UpdatedCell({ value }: { value: string | undefined }) {
  return (
    <Typography
      component='span'
      sx={{
        ...ABOVE_ROW_LINK_SX,
        fontSize: 12.5,
        lineHeight: T.lh,
        color: T.ink3,
        marginLeft: 'auto',
        display: 'block',
        ...CUT,
      }}
    >
      <When value={value} never='' />
    </Typography>
  );
}

/** The row that heads a group: its name, its count, and for the Triggers the selector and Manage Triggers. */
export function GroupRow({
  group,
  onManageTriggers,
}: {
  group: RuleGroup;
  onManageTriggers?: () => void;
}) {
  return (
    <Box
      data-testid={`space-rules-group-${group.key}`}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        minHeight: 30,
        padding: '4px 14px',
        background: T.surfaceSunk,
        borderBottom: `1px solid ${T.line}`,
        minWidth: 0,
      }}
    >
      <Box
        component='h3'
        sx={{
          margin: 0,
          fontSize: 11.5,
          lineHeight: T.lh,
          fontWeight: 600,
          color: T.ink2,
          flex: 'none',
        }}
      >
        {group.label}
      </Box>
      <Box
        component='span'
        sx={{
          fontSize: 11.5,
          lineHeight: T.lh,
          fontWeight: 500,
          color: T.ink3,
          flex: 'none',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {group.countText}
      </Box>
      <Box sx={{ flex: 1 }} />
      {group.aside && (
        <Box
          component='span'
          title={group.aside}
          sx={{
            fontFamily: T.mono,
            fontVariantLigatures: 'none',
            fontSize: 11.5,
            lineHeight: T.lh,
            color: T.ink3,
            minWidth: 0,
            ...CUT,
          }}
        >
          {group.aside}
        </Box>
      )}
      {onManageTriggers && (
        <Box
          component='button'
          type='button'
          onClick={onManageTriggers}
          data-testid='space-rules-manage-triggers'
          sx={{
            all: 'unset',
            flex: 'none',
            marginLeft: '12px',
            cursor: 'pointer',
            fontSize: 11.5,
            lineHeight: T.lh,
            fontWeight: 600,
            color: T.action,
            '&:hover': { textDecoration: 'underline' },
            '&:focus-visible': {
              outline: `2px solid ${T.focus}`,
              outlineOffset: 2,
              borderRadius: '3px',
            },
          }}
        >
          Manage Triggers
        </Box>
      )}
    </Box>
  );
}

/** A line inside a group: loading, empty, a read that failed, or "Show all". */
export function NoteRow({
  note,
  action,
}: {
  note: Pick<RuleNote, 'text' | 'tone' | 'onRetry'>;
  action?: { label: string; onClick: () => void };
}) {
  const button: ReactNode = note.onRetry ? (
    <Box component='button' type='button' onClick={note.onRetry} sx={controlSx('quiet', true)}>
      Retry
    </Box>
  ) : action ? (
    <Box
      component='button'
      type='button'
      onClick={action.onClick}
      sx={controlSx('quiet', true)}
    >
      {action.label}
    </Box>
  ) : null;
  return (
    <Box
      role={note.tone === 'bad' ? 'alert' : undefined}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: '9px 14px',
        borderBottom: `1px solid ${T.line}`,
      }}
    >
      <Typography
        sx={{ fontSize: 12.5, lineHeight: T.lh, color: note.tone === 'bad' ? T.bad : T.ink3 }}
      >
        {note.text}
      </Typography>
      {button}
    </Box>
  );
}
