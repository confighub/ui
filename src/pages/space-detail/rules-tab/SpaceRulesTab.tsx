// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Space page's Rules tab: one table in groups. Triggers first (those in the Space and those
 * that apply to it, failing first, with the Units they gate or warn), then Filters, Views, Tags
 * and the other entities the Space holds. The types it holds none of are named on one line.
 *
 * A Trigger row opens the edit drawer. "Manage Triggers" on the Triggers group opens the full
 * Triggers table, with selection, bulk edit, delete and the applied view; the page owns it.
 */
import { useCallback, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

import {
  ConsoleTable,
  type ConsoleTableColumn,
  ConsoleTableRow,
} from '@/components/console-table/ConsoleTable';
import { ConsoleEmpty } from '@/pages/change-orders/components/ConsoleParts';
import { R_SURFACE, consoleTokens as T, controlSx } from '@/pages/change-orders/consoleStyle';
import { type RuleGroupKey, matchesRuleFind } from '@/pages/space-detail/model/spaceRules';
import { getApiErrorMessage } from '@/utility/error-functions';
import type { ExtendedSpaceRead } from '@confighub/rtk-query';
import SearchIcon from '@mui/icons-material/Search';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import {
  FromCell,
  GroupRow,
  NameCell,
  NoteRow,
  StatusCell,
  UpdatedCell,
  WhatCell,
} from './RuleRowParts';
import { RULES_GRID, UPDATED_SX, WHAT_SX } from './ruleStyle';
import { type RuleGroup, type RuleItem, type RuleNote, useSpaceRules } from './useSpaceRules';

export interface SpaceRulesTabProps {
  /** The Space, read with `summary=true` and with `include` naming TriggerIDs and TriggerFilterID */
  extendedSpace: ExtendedSpaceRead;
  /** Opens the edit drawer of a Trigger that resides in this Space */
  onEditTrigger: (triggerId: string) => void;
  onCreateTrigger: () => void;
  /** Shows the full Triggers table: selection, bulk edit, delete and the applied view */
  onManageTriggers: () => void;
  /** The groups the table shows: `RULES_TAB_GROUPS` on Rules, `GOVERN_TAB_GROUPS` on Govern. */
  groups?: readonly RuleGroupKey[];
  /** The table's name for a screen reader. */
  label?: string;
  /**
   * A heading in place of the find field and Create Trigger, for a table of a few groups beside
   * other tables, such as the Tags on Release. Such a table shows nothing when its groups are empty.
   */
  title?: string;
}

type TableRow =
  | { kind: 'group'; id: string; group: RuleGroup }
  | { kind: 'item'; id: string; item: RuleItem }
  | {
      kind: 'note';
      id: string;
      note: Pick<RuleNote, 'text' | 'tone' | 'onRetry'>;
      action?: { label: string; onClick: () => void };
    };

// The table draws its own rows, so the columns give only the heads.
const COLUMNS: ConsoleTableColumn<TableRow>[] = [
  { id: 'name', header: 'Name' },
  { id: 'what', header: 'What It Does', sx: WHAT_SX },
  { id: 'from', header: 'From' },
  { id: 'status', header: 'Status' },
  { id: 'updated', header: 'Updated', sx: UPDATED_SX },
];

function FindField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <Box
      component='label'
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        height: 32,
        width: 280,
        maxWidth: '100%',
        padding: '0 8px 0 9px',
        border: `1px solid ${T.lineStrong}`,
        borderRadius: '5px',
        background: T.surface,
        color: T.ink3,
        '&:focus-within': {
          borderColor: T.action,
          outline: `2px solid ${T.focus}`,
          outlineOffset: -1,
        },
      }}
    >
      <SearchIcon aria-hidden='true' sx={{ fontSize: 16 }} />
      <Box
        component='input'
        type='search'
        value={value}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
        placeholder='Find a rule…'
        aria-label='Find a rule'
        autoComplete='off'
        spellCheck={false}
        data-testid='space-rules-find'
        sx={{
          flex: 1,
          minWidth: 0,
          height: 30,
          border: 0,
          outline: 0,
          background: 'none',
          font: 'inherit',
          fontSize: 13.5,
          color: T.ink,
          '&::placeholder': { color: T.ink3, opacity: 1 },
        }}
      />
    </Box>
  );
}

export function SpaceRulesTab({
  extendedSpace,
  onEditTrigger,
  onCreateTrigger,
  onManageTriggers,
  groups: shown,
  label = 'Rules of this Space',
  title,
}: SpaceRulesTabProps) {
  const location = useLocation();
  const [find, setFind] = useState('');
  const [expanded, setExpanded] = useState<ReadonlySet<RuleGroupKey>>(new Set());
  const finding = find.trim() !== '';
  const { groups, none, spaceSlugsPending } = useSpaceRules({
    extendedSpace,
    expanded,
    finding,
    shown,
  });
  const spaceId = extendedSpace.Space?.SpaceID ?? '';

  // The drawer is in the address, so a Trigger's link is this page with its `edit` set.
  const editHref = useCallback(
    (triggerId: string) => {
      const params = new URLSearchParams(location.search);
      params.set('edit', triggerId);
      return `${location.pathname}?${params.toString()}`;
    },
    [location.pathname, location.search],
  );

  const rows = useMemo(() => {
    const out: TableRow[] = [];
    for (const group of groups) {
      const items = group.items.filter((item) => matchesRuleFind(item.find, find));
      const busy = group.isLoading || !!group.error;
      // A find shows only the groups it matches in, and the groups it cannot search yet.
      if (finding && items.length === 0 && !busy) continue;
      out.push({ kind: 'group', id: `group:${group.key}`, group });
      if (group.isLoading) {
        out.push({
          kind: 'note',
          id: `loading:${group.key}`,
          note: { text: `Reading the ${group.label}…`, tone: 'quiet' },
        });
        continue;
      }
      if (group.error) {
        out.push({
          kind: 'note',
          id: `error:${group.key}`,
          note: {
            text: getApiErrorMessage(group.error, `The ${group.label} could not be read.`),
            tone: 'bad',
            onRetry: group.onRetry,
          },
        });
        continue;
      }
      for (const note of group.notes)
        out.push({ kind: 'note', id: `note:${group.key}:${note.key}`, note });
      for (const item of items) out.push({ kind: 'item', id: item.key, item });
      if (group.items.length === 0) {
        out.push({
          kind: 'note',
          id: `empty:${group.key}`,
          note: { text: group.emptyText, tone: 'quiet' },
        });
      }
      if (group.truncated && !finding) {
        out.push({
          kind: 'note',
          id: `more:${group.key}`,
          note: {
            text: `${group.items.length} of ${group.total ?? 'more'} shown.`,
            tone: 'quiet',
          },
          action: {
            label: `Show all ${group.label}`,
            onClick: () => setExpanded((prev) => new Set(prev).add(group.key)),
          },
        });
      }
    }
    return out;
  }, [groups, find, finding]);

  const renderRow = (row: TableRow) => {
    if (row.kind === 'group') {
      return (
        <GroupRow
          group={row.group}
          onManageTriggers={row.group.key === 'triggers' ? onManageTriggers : undefined}
        />
      );
    }
    if (row.kind === 'note') return <NoteRow note={row.note} action={row.action} />;
    const { item } = row;
    return (
      <ConsoleTableRow
        grid={RULES_GRID}
        attributes={{ 'data-testid': 'space-rules-row', 'data-rule-key': item.key }}
      >
        <Box sx={{ minWidth: 0 }}>
          <NameCell item={item} editHref={editHref} onEditTrigger={onEditTrigger} />
        </Box>
        <Box sx={{ minWidth: 0, ...WHAT_SX }}>
          <WhatCell parts={item.what} />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <FromCell from={item.from} pending={spaceSlugsPending} />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <StatusCell item={item} spaceId={spaceId} onManageTriggers={onManageTriggers} />
        </Box>
        <Box sx={{ minWidth: 0, ...UPDATED_SX }}>
          <UpdatedCell value={item.updatedAt} />
        </Box>
      </ConsoleTableRow>
    );
  };

  if (!spaceId) return null;
  if (title && groups.length === 0) return null;

  return (
    <Box
      data-testid={title ? 'space-rules-section' : 'space-rules-tab'}
      sx={{ padding: '12px 16px 14px', minWidth: 0 }}
    >
      <Stack
        direction='row'
        alignItems='center'
        sx={{ gap: '10px', marginBottom: '8px', minHeight: 32 }}
      >
        {title ? (
          <Typography
            component='h2'
            sx={{ margin: 0, fontSize: 13.5, lineHeight: T.lh, fontWeight: 600, color: T.ink }}
          >
            {title}
          </Typography>
        ) : (
          <>
            <FindField value={find} onChange={setFind} />
            <Box sx={{ flex: 1 }} />
            <Button
              variant='outlined'
              color='inherit'
              onClick={onCreateTrigger}
              data-testid='space-rules-create-trigger'
            >
              Create Trigger
            </Button>
          </>
        )}
      </Stack>
      {/* The table stands alone, not under a filter bar, so all four corners are round. */}
      <Box sx={{ '& > section': { borderRadius: R_SURFACE, overflow: 'hidden' } }}>
        <ConsoleTable
          label={label}
          data={rows}
          columns={COLUMNS}
          grid={RULES_GRID}
          getRowId={(row) => row.id}
          renderRow={renderRow}
          empty={
            <ConsoleEmpty
              message={`No rule matches “${find.trim()}”.`}
              action={
                <Box
                  component='button'
                  type='button'
                  onClick={() => setFind('')}
                  sx={controlSx('quiet', true)}
                >
                  Clear the find
                </Box>
              }
            />
          }
        />
      </Box>
      {!title && none.length > 0 && (
        <Typography
          data-testid='space-rules-none'
          sx={{ marginTop: '10px', fontSize: 12.5, lineHeight: T.lh, color: T.ink3 }}
        >
          None in this Space:{' '}
          <Box component='span' sx={{ fontWeight: 500, color: T.ink2 }}>
            {none.join(', ')}
          </Box>
        </Typography>
      )}
    </Box>
  );
}

export default SpaceRulesTab;
