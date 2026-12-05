// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useId } from 'react';

import type { PaneGoal, PaneSummaryApi } from '@/pages/x/apps/ComponentSidePane';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';

import { type DetailLine, DetailsList, type PinnedLine } from '../components/DetailsList';
import type { Pin } from '../model/pins';
import type { Tone } from '../unit-panel/tones';
import { tint } from '../unit-panel/view/colors';
import { Dot, Section } from '../unit-panel/view/parts';

/** The Variant's Unit counts, from the Component's summary; null until it answers. */
export interface VariantCounts {
  units: number;
  gated: number;
  unreleased: number;
  stale: number;
}

interface Props {
  /** A Base has no release Target: it is never released. */
  base: boolean;
  counts: VariantCounts | null;
  /** The Variant it takes from, by name. */
  upstreamName: string | null;
  /** How many Variants take from this one. */
  downstream: number;
  pinned: readonly PinnedLine[];
  details: readonly DetailLine[];
  pane: PaneSummaryApi;
  /** A pinned field's name shows the field in Configuration. */
  onShowPin: (pin: Pin) => void;
}

interface Verdict {
  tone: Tone;
  headline: string;
  detail: string;
  primary: { label: string; to: PaneGoal } | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One column in a narrow pane; in a wide one the status and details on the left, the actions on the right. */
const SUMMARY_GRID = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gridTemplateAreas: '"status" "actions" "details"',
  '@container (min-width: 760px)': {
    gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 1fr)',
    gridTemplateAreas: '"status actions" "details actions"',
    alignItems: 'start',
  },
} as const;
const ACTIONS_AREA = {
  gridArea: 'actions',
  '@container (min-width: 760px)': {
    alignSelf: 'stretch',
    borderLeft: 1,
    borderColor: 'grey.200',
  },
} as const;

function verdictOf(
  { base, counts, upstreamName, downstream }: Props,
  target: string | undefined,
): Verdict {
  const upstream = upstreamName ?? 'its upstream';
  const to = target ? ` to ${target}` : '';
  if (!counts)
    return { tone: 'muted', headline: 'Reading its status', detail: '', primary: null };
  if (counts.gated > 0)
    return {
      tone: 'gated',
      headline: 'Gated',
      detail: `The Release${to} waits until its gates pass.`,
      primary: { label: 'See gates', to: 'gates' },
    };
  if (counts.unreleased > 0 && !base)
    return {
      tone: 'attention',
      headline: `Ready to release${to}`,
      detail: 'It has changes that are not released.',
      primary: { label: `Release${to}`, to: 'releases' },
    };
  if (counts.stale > 0)
    return {
      tone: 'upgrade',
      headline: `Upgrade available from ${upstream}`,
      detail: `${upstream} has changes this Variant has not taken.`,
      primary: { label: 'Preview upgrade', to: 'incoming' },
    };
  if (base)
    return {
      tone: 'muted',
      headline: 'Base: never released',
      detail:
        downstream > 0
          ? `${plural(downstream, 'Variant takes', 'Variants take')} changes from it.`
          : '',
      primary: null,
    };
  return {
    tone: 'ok',
    headline: 'Nothing to do: released and up to date',
    detail: upstreamName
      ? `Up to date with ${upstreamName}${target ? ` and released to ${target}` : ''}.`
      : '',
    primary: null,
  };
}

/** One cause of the verdict, with the way to deal with it. */
interface Cause {
  key: string;
  tone: Tone;
  text: string;
  link: { label: string; to: PaneGoal } | null;
}

function causesOf({ counts, upstreamName, base }: Props): Cause[] {
  if (!counts) return [];
  const of = (n: number) => `${n} of ${counts.units} Units`;
  const out: Cause[] = [];
  if (counts.gated > 0)
    out.push({
      key: 'gated',
      tone: 'gated',
      text: `${of(counts.gated)} ${counts.gated === 1 ? 'fails' : 'fail'} a gate`,
      link: { label: 'See gates', to: 'gates' },
    });
  if (counts.unreleased > 0 && !base)
    out.push({
      key: 'unreleased',
      tone: 'attention',
      text: `${of(counts.unreleased)} ${counts.unreleased === 1 ? 'has' : 'have'} unreleased changes`,
      link: { label: 'See releases', to: 'releases' },
    });
  if (counts.stale > 0)
    out.push({
      key: 'stale',
      tone: 'upgrade',
      text: `${of(counts.stale)} ${counts.stale === 1 ? 'is' : 'are'} behind ${upstreamName ?? 'its upstream'}`,
      link: { label: 'Preview upgrade', to: 'incoming' },
    });
  return out;
}

function ActionItem({
  label,
  hint,
  reason,
  onRun,
  testId,
}: {
  label: string;
  hint: string;
  reason?: string;
  onRun: () => void;
  testId: string;
}) {
  const reasonId = useId();
  const off = !!reason;
  return (
    <Box
      component='li'
      sx={{ borderBottom: 1, borderColor: 'grey.100', '&:last-of-type': { borderBottom: 0 } }}
    >
      <ButtonBase
        aria-disabled={off || undefined}
        aria-describedby={off ? reasonId : undefined}
        onClick={off ? undefined : onRun}
        data-testid={testId}
        sx={{
          width: 'calc(100% + 12px)',
          mx: '-6px',
          px: '6px',
          py: '7px',
          borderRadius: 'var(--r-sm)',
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) auto',
          gap: 1.25,
          alignItems: 'baseline',
          textAlign: 'left',
          cursor: off ? 'not-allowed' : 'pointer',
          '&:hover': { bgcolor: off ? undefined : 'grey.100' },
          '&.Mui-focusVisible': {
            outline: 2,
            outlineColor: 'primary.main',
            outlineOffset: -2,
          },
        }}
      >
        <Box
          component='span'
          sx={{
            fontWeight: 600,
            fontSize: 13,
            color: off ? 'text.disabled' : 'text.primary',
            minWidth: 0,
          }}
        >
          {label}
          <Box
            component='small'
            sx={{
              display: 'block',
              color: 'text.disabled',
              fontWeight: 500,
              fontSize: 11.5,
              mt: '1px',
            }}
          >
            {hint}
          </Box>
        </Box>
        {off ? (
          <Box
            component='span'
            id={reasonId}
            sx={{ color: 'text.secondary', fontWeight: 600, fontSize: 11 }}
          >
            {reason}
          </Box>
        ) : (
          <span />
        )}
      </ButtonBase>
    </Box>
  );
}

/**
 * A Variant's Summary: what state it is in and the one thing to do about it, its other actions,
 * and its details (the pinned fields first, then the view's columns, then the other facts). Each
 * action goes to the tab that does it: the gates, the Releases, or Configuration's Incoming scope.
 */
export function VariantSummary(props: Props) {
  const { pane, counts, base, upstreamName, pinned, details } = props;
  const target = pane.targetName;
  const verdict = verdictOf(props, target);
  const causes = causesOf(props);
  const primary = verdict.primary && pane.has(verdict.primary.to) ? verdict.primary : null;
  const actions = [
    !base && {
      id: 'release',
      label: `Release${target ? ` to ${target}` : ''}`,
      hint: 'Pick the Units and release them',
      to: 'releases' as const,
      reason: !pane.has('releases')
        ? 'No release Target'
        : counts && counts.gated > 0
          ? 'A gate fails'
          : counts && counts.unreleased === 0
            ? 'Nothing to release'
            : undefined,
    },
    upstreamName && {
      id: 'upgrade',
      label: `Upgrade from ${upstreamName}`,
      hint: 'See what it brings, then upgrade',
      to: 'incoming' as const,
      reason: counts && counts.stale === 0 ? `Up to date with ${upstreamName}` : undefined,
    },
    pane.has('gates') && {
      id: 'gates',
      label: 'See its gates',
      hint: 'What each gate found, and where to fix it',
      to: 'gates' as const,
      reason: undefined,
    },
    {
      id: 'settings',
      label: 'Edit its settings',
      hint: 'Its Variant name, labels and release Target',
      to: 'settings' as const,
      reason: undefined,
    },
  ].filter((a): a is Exclude<typeof a, false | null | ''> => !!a && a.to !== primary?.to);
  const create = pane.createVariant;

  return (
    <Box data-testid='vx-variant-summary' sx={{ containerType: 'inline-size' }}>
      <Box sx={SUMMARY_GRID}>
        <Box sx={{ gridArea: 'status' }}>
          <Section title='Status' ranked={!!primary} testId='vx-variant-status'>
            <Box
              data-testid='vx-variant-verdict'
              data-tone={verdict.tone}
              sx={{
                border: 1,
                borderRadius: 'var(--r-md)',
                px: 1.5,
                py: 1.25,
                borderColor: (t) => tint(t, verdict.tone, 'border'),
                bgcolor: (t) => tint(t, verdict.tone, 'bg'),
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Dot tone={verdict.tone} />
                <Typography
                  component='p'
                  data-testid='vx-variant-headline'
                  sx={{ fontSize: 13.5, fontWeight: 600, m: 0, minWidth: 0 }}
                >
                  {verdict.headline}
                </Typography>
              </Box>
              {verdict.detail && (
                <Typography
                  component='p'
                  sx={{
                    m: 0,
                    mt: 0.5,
                    ml: '15px',
                    fontSize: 12.5,
                    color: 'text.secondary',
                    lineHeight: 1.5,
                  }}
                >
                  {verdict.detail}
                </Typography>
              )}
            </Box>
            {causes.length > 0 && (
              <Box
                component='ul'
                data-testid='vx-variant-causes'
                sx={{ listStyle: 'none', m: 0, mt: 1, p: 0 }}
              >
                {causes.map((c) => (
                  <Box
                    component='li'
                    key={c.key}
                    data-cause={c.key}
                    sx={{
                      display: 'flex',
                      alignItems: 'baseline',
                      gap: 1,
                      py: 0.5,
                      fontSize: 12.5,
                    }}
                  >
                    <Box component='span' sx={{ alignSelf: 'center', display: 'inline-flex' }}>
                      <Dot tone={c.tone} />
                    </Box>
                    <Box component='span' sx={{ flex: 1, minWidth: 0 }}>
                      {c.text}
                    </Box>
                    {c.link && pane.has(c.link.to) && (
                      <ButtonBase
                        onClick={() => pane.go(c.link!.to)}
                        sx={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: 'primary.main',
                          whiteSpace: 'nowrap',
                          '&:hover': { textDecoration: 'underline' },
                        }}
                      >
                        {c.link.label}
                      </ButtonBase>
                    )}
                  </Box>
                ))}
              </Box>
            )}
            {primary && (
              <Box sx={{ mt: 1.25 }}>
                <Button
                  variant='contained'
                  size='small'
                  data-testid='vx-variant-primary'
                  onClick={() => pane.go(primary.to)}
                >
                  {primary.label}
                </Button>
              </Box>
            )}
          </Section>
        </Box>
        <Box sx={ACTIONS_AREA}>
          <Section title={primary ? 'Other actions' : 'Actions'} testId='vx-variant-actions'>
            <Box component='ul' sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {actions.map((a) => (
                <ActionItem
                  key={a.id}
                  label={a.label}
                  hint={a.hint}
                  reason={a.reason}
                  onRun={() => pane.go(a.to)}
                  testId={`vx-variant-action-${a.id}`}
                />
              ))}
              {create && (
                <ActionItem
                  label='Create a Variant from this one'
                  hint='A new Variant that takes its changes from this one'
                  onRun={create}
                  testId='vx-variant-action-create'
                />
              )}
            </Box>
          </Section>
        </Box>
        <Box sx={{ gridArea: 'details' }}>
          <Section title='Details' testId='vx-variant-details'>
            <DetailsList pinned={pinned} lines={details} onShowPin={props.onShowPin} />
          </Section>
        </Box>
      </Box>
    </Box>
  );
}
