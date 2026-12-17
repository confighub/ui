// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * What can be done about a field besides typing a new value in it: keeping it on merge, taking a
 * guard off it, and settling an upstream change a merge held back. Each sits with the record it
 * is about in the field's panel.
 */
import { type ReactNode, useState } from 'react';

import {
  conflictGuardsToClear,
  conflictSelectors,
  guardEditGuardsToClear,
  guardRemoveRequest,
  guardSetChanges,
  overrideGuardRequest,
  ownGuards,
} from '@/pages/unit-detail/components/blame/blameFields';
import {
  clearanceCovering,
  guardText,
  nonMergeClearance,
  withheldGuards,
} from '@/utility/clearance-functions';
import { getApiErrorMessage } from '@/utility/error-functions';
import {
  LINK_GUARD_KEY,
  OVERRIDE_GUARD_KEY,
  TRIGGER_GUARD_KEY,
  overrideGuardValue,
} from '@/utility/override-guard';
import {
  type BlameField,
  type MutationConflict,
  useResolveUnitConflictsMutation,
  useSetUnitGuardMutation,
} from '@confighub/rtk-query';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import Box from '@mui/material/Box';

import { componentTheme as t } from '../apps/componentTheme';
import { type UnitActionContext, canKeepOnMerge } from './fieldActionRules';

const smallButtonSx = {
  all: 'unset' as const,
  boxSizing: 'border-box' as const,
  flex: '0 0 auto',
  height: 22,
  px: '8px',
  display: 'inline-flex',
  alignItems: 'center',
  borderRadius: `${t.radiusSm}px`,
  border: `1px solid ${t.borderDefault}`,
  background: t.bgDefault,
  color: t.fgMuted,
  fontFamily: t.fontSans,
  fontSize: 11,
  fontWeight: 600,
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  '&:hover': { background: t.bgInset, color: t.fgDefault },
  '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}` },
  '&:disabled': { opacity: 0.45, cursor: 'default' },
};

interface Asked {
  /** What was asked for, to show the question where it was. */
  key: string;
  question: string;
  confirm: string;
  run: () => Promise<unknown>;
}

/** Runs one action at a time, asking first where the action says so, and keeps what failed. */
function useActions() {
  const [asked, setAsked] = useState<Asked>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      setAsked(undefined);
    } catch (err) {
      setError(getApiErrorMessage(err, 'The change was not saved.'));
    } finally {
      setBusy(false);
    }
  };
  const ask = (next: Asked) => {
    setError('');
    setAsked(next);
  };
  const question = (key: string): ReactNode =>
    asked?.key === key && (
      <Box
        data-testid='field-action-question'
        sx={{ my: '6px', p: '8px', background: t.bgSubtle, borderRadius: `${t.radiusSm}px` }}
      >
        <Box sx={{ fontSize: 12, color: t.fgDefault, overflowWrap: 'anywhere' }}>
          {asked.question}
        </Box>
        <Box sx={{ display: 'flex', gap: '6px', mt: '6px' }}>
          <Box
            component='button'
            type='button'
            disabled={busy}
            onClick={() => void run(asked.run)}
            data-testid='field-action-confirm'
            sx={{ ...smallButtonSx, color: t.fgDefault, borderColor: t.borderEdge }}
          >
            {busy ? 'Saving…' : asked.confirm}
          </Box>
          <Box
            component='button'
            type='button'
            disabled={busy}
            onClick={() => setAsked(undefined)}
            sx={smallButtonSx}
          >
            Cancel
          </Box>
        </Box>
      </Box>
    );
  const failure: ReactNode = error && (
    <Box
      role='alert'
      sx={{ mt: '6px', fontSize: 12, color: t.danger, overflowWrap: 'anywhere' }}
    >
      {error}
    </Box>
  );
  return { ask, run, busy, question, failure };
}

/** The guards on a field, with the ones of its own offered for removal. */
export const FieldGuards = ({
  field,
  context,
}: {
  field: BlameField;
  context: UnitActionContext;
}) => {
  const { spaceId, unitId, annotations, changeSetId, blocked, hasUpstream } = context;
  const [setGuard] = useSetUnitGuardMutation();
  const { ask, run, busy, question, failure } = useActions();
  const guards = Object.entries(field.Guards ?? {});
  const inherited = new Set(field.InheritedGuards ?? []);
  const own = ownGuards(annotations, field)?.guards ?? {};
  const overrideValue = overrideGuardValue(hasUpstream);
  const canKeep = canKeepOnMerge(field, context);

  const keep = () =>
    setGuard({
      spaceId,
      unitId,
      unitGuardRequest: {
        ResourceGuards: overrideGuardRequest([field], true, overrideValue, annotations),
        Clearance: nonMergeClearance(
          undefined,
          clearanceCovering(
            guardEditGuardsToClear(
              [field],
              annotations,
              guardSetChanges(OVERRIDE_GUARD_KEY, overrideValue, false),
            ),
          ),
        ),
        ChangeSetID: changeSetId,
      },
    }).unwrap();
  const remove = (key: string) =>
    setGuard({
      spaceId,
      unitId,
      unitGuardRequest: {
        ResourceGuards: guardRemoveRequest([field], key),
        Clearance: nonMergeClearance(
          undefined,
          clearanceCovering(guardEditGuardsToClear([field], annotations, () => true)),
        ),
        ChangeSetID: changeSetId,
      },
    }).unwrap();

  return (
    <>
      {guards.map(([key, value]) => {
        // What a Link or a Trigger records comes back when it next runs, so it is not offered.
        const removable =
          own[key] !== undefined && key !== LINK_GUARD_KEY && key !== TRIGGER_GUARD_KEY;
        return (
          <Box key={key}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px', color: t.heldInk }}>
              {key === OVERRIDE_GUARD_KEY ? (
                <PushPinOutlinedIcon sx={{ fontSize: 14 }} />
              ) : (
                <LockOutlinedIcon sx={{ fontSize: 14 }} />
              )}
              <Box
                title={key === OVERRIDE_GUARD_KEY ? `${key}=${value}` : undefined}
                sx={
                  key === OVERRIDE_GUARD_KEY
                    ? { fontSize: 12, fontWeight: 600 }
                    : { fontFamily: t.fontMono, fontSize: 12, overflowWrap: 'anywhere' }
                }
              >
                {key === OVERRIDE_GUARD_KEY ? 'Kept on merge' : `${key}=${value}`}
              </Box>
              {inherited.has(key) && (
                <Box sx={{ fontSize: 12, color: t.fgSubtle }}>inherited</Box>
              )}
              <Box sx={{ flex: 1 }} />
              {removable && (
                <Box
                  component='button'
                  type='button'
                  disabled={busy || !!blocked}
                  title={blocked}
                  onClick={() =>
                    ask({
                      key,
                      question:
                        key === OVERRIDE_GUARD_KEY
                          ? 'Stop keeping this value? An upgrade can then write over it.'
                          : `Remove ${key}=${value}? Changes it held back can then write over this value.`,
                      confirm: 'Remove',
                      run: () => remove(key),
                    })
                  }
                  data-testid='field-guard-remove'
                  sx={smallButtonSx}
                >
                  Remove
                </Box>
              )}
            </Box>
            {question(key)}
          </Box>
        );
      })}
      {canKeep && (
        <Box
          component='button'
          type='button'
          disabled={busy || !!blocked}
          title={blocked ?? 'An upgrade from the upstream then leaves this value alone'}
          onClick={() => void run(keep)}
          data-testid='field-guard-keep'
          sx={{ ...smallButtonSx, gap: '4px', mt: guards.length > 0 ? '6px' : 0 }}
        >
          <PushPinOutlinedIcon sx={{ fontSize: 13 }} /> {busy ? 'Saving…' : 'Keep on merge'}
        </Box>
      )}
      {failure}
    </>
  );
};

/** Why a merge left an upstream change out, in words. */
function conflictText(conflict: MutationConflict): string {
  const guards = withheldGuards([conflict]);
  const keptOnMerge = guards.length > 0 && guards.every((g) => g.Key === OVERRIDE_GUARD_KEY);
  switch (conflict.Reason) {
    case 'Guarded':
      return keptOnMerge
        ? 'The upstream changed this. It was left out because the value here is kept on merge.'
        : `The upstream changed this. It was left out because of the guard ${guards.map(guardText).join(', ')}.`;
    case 'GuardWithheld':
      return 'The upstream changed the guards here. That was left out because of the guards this Unit has.';
    case 'Subtracted':
    case 'ProtectedPath':
      return 'The upstream changed this. It was left out because this Unit has its own value.';
    case 'UnresolvedPath':
      return 'The upstream changed this, and this Unit does not have it.';
    case 'DeleteShadowed':
      return 'The upstream removed something this Unit had changed.';
    default:
      return (
        conflict.Details ||
        `The upstream changed this and it was left out (${conflict.Reason}).`
      );
  }
}

/** The upstream changes a merge held back from a field, to apply or to drop. */
export const FieldConflicts = ({
  field,
  context,
}: {
  field: BlameField;
  context: UnitActionContext;
}) => {
  const { spaceId, unitId, changeSetId, blocked } = context;
  const [resolve] = useResolveUnitConflictsMutation();
  const { ask, busy, question, failure } = useActions();
  const conflicts = field.Conflicts ?? [];
  const guards = conflictGuardsToClear([field]);
  const pastGuards = guards.filter((g) => g.Key !== OVERRIDE_GUARD_KEY);
  const settle = (action: 'Apply' | 'Dismiss') =>
    resolve({
      spaceId,
      unitId,
      unitConflictsRequest: {
        Action: action,
        Select: conflictSelectors([field]),
        Clearance:
          action === 'Apply' && guards.length > 0 ? clearanceCovering(guards) : undefined,
        ChangeSetID: changeSetId,
      },
    }).unwrap();
  return (
    <>
      {conflicts.map((conflict, i) => (
        <Box key={i} sx={{ mb: '6px' }}>
          <Box sx={{ color: t.fgMuted, overflowWrap: 'anywhere' }}>
            {conflictText(conflict)}
          </Box>
          {conflict.Reason !== 'GuardWithheld' &&
          conflict.Source?.MutationType === 'Delete' ? (
            <Box sx={{ color: t.danger }}>The upstream removed it.</Box>
          ) : (
            conflict.Reason !== 'GuardWithheld' &&
            !!conflict.Source?.Value?.trim() && (
              <Box
                data-testid='field-conflict-value'
                sx={{
                  fontFamily: t.fontMono,
                  fontSize: 12,
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                }}
              >
                {conflict.Source.Value.trim()}
              </Box>
            )
          )}
        </Box>
      ))}
      <Box sx={{ display: 'flex', gap: '6px' }}>
        <Box
          component='button'
          type='button'
          disabled={busy || !!blocked}
          title={blocked}
          onClick={() =>
            ask({
              key: 'settle',
              question: `Make the upstream's change here?${
                pastGuards.length > 0
                  ? ` This writes past ${pastGuards.map(guardText).join(', ')}.`
                  : ''
              }`,
              confirm: 'Take it',
              run: () => settle('Apply'),
            })
          }
          data-testid='field-conflict-apply'
          sx={smallButtonSx}
        >
          Take the upstream’s
        </Box>
        <Box
          component='button'
          type='button'
          disabled={busy || !!blocked}
          title={blocked}
          onClick={() =>
            ask({
              key: 'settle',
              question: 'Leave this Unit as it is and drop the conflict?',
              confirm: 'Dismiss',
              run: () => settle('Dismiss'),
            })
          }
          data-testid='field-conflict-dismiss'
          sx={smallButtonSx}
        >
          Dismiss
        </Box>
      </Box>
      {question('settle')}
      {failure}
    </>
  );
};
