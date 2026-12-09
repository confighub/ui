// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Space page's header: what the Space is (its Component and Variant, its description and one
 * line of facts), then, under a hairline, the verdict line: whether it needs you, with one button.
 */
import { type ReactNode, useMemo } from 'react';
import { Link as RouterLink } from 'react-router-dom';

import { When } from '@/components/console-detail/ConsoleDetail';
import { SPACE_PARAM } from '@/hooks/useSpaceParam';
import { consoleTokens as T } from '@/pages/change-orders/consoleStyle';
import { triggerNamesByGate } from '@/pages/change-orders/stage/stageFailure';
import { targetsHref } from '@/pages/change-orders/stage/stageLinks';
import type { VitalTone } from '@/pages/x/apps/liveStatus';
import { useRunningReleases } from '@/pages/x/apps/useRunningReleases';
import { componentsHref } from '@/pages/x/view-explorer/unit-panel/links';
import { FILTER_URL_PARAMS } from '@/utility/constants/url-params';
import {
  type ExtendedSpaceRead,
  useListSpacesQuery,
  useListUnitsQuery,
} from '@confighub/rtk-query';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import { visuallyHidden } from '@mui/utils';

import {
  type GatedUnitFacts,
  type SpaceVerdict,
  type SpaceVerdictState,
  spaceVerdict,
  verdictCounts,
} from '../model/spaceVerdict';
import { NEED_TONE, type UnitNeed } from '../model/statusWords';
import { headerLabels, headerTitle, liveWords, readmeDescription } from './spaceFacts';

export interface SpaceHeaderProps {
  /** The Space read with `summary: true` and `include` of ComponentID, ReleaseTargetID, UpstreamSpaceID and TriggerIDs. */
  extendedSpace: ExtendedSpaceRead;
  /** Show the Units tab filtered to one need: the verdict's button when several Units are gated. */
  onShowNeed: (need: UnitNeed) => void;
}

/** How often the live status of the running Release is read again. */
const LIVE_POLL_MS = 30_000;
const GATED_WHERE = 'LEN(ValidationErrors) > 0';
const GATED_SELECT = 'UnitID,Slug,SpaceID,ValidationErrors,ValidationTriggerIDs';

const LIVE_TONE_INK: Record<VitalTone, string> = {
  ok: T.ok,
  neutral: T.ink3,
  progress: T.progressInk,
  attention: T.wait,
  danger: T.bad,
};

const MARK_TONE: Record<
  Exclude<SpaceVerdictState, 'reading'>,
  { color: string; background: string }
> = {
  gated: NEED_TONE.gated,
  unreleased: NEED_TONE.unreleased,
  stale: NEED_TONE.stale,
  ok: { color: T.ok, background: T.okSoft },
  empty: { color: T.ink2, background: T.idleSoft },
};

const LINK_SX = {
  color: T.ink,
  textDecoration: 'none',
  '&:hover': { textDecoration: 'underline' },
  '&:focus-visible': {
    outline: `2px solid ${T.focus}`,
    outlineOffset: 2,
    borderRadius: '3px',
  },
} as const;
const MONO_SX = { fontFamily: T.mono, fontVariantLigatures: 'none' } as const;
const DIM_SX = { color: T.ink3, fontWeight: 400 } as const;

const quoted = (value: string) => `'${value.replace(/'/g, "''")}'`;

function FactLink({
  to,
  mono,
  children,
}: {
  to: string;
  mono?: boolean;
  children: ReactNode;
}) {
  return (
    <Box component={RouterLink} to={to} sx={{ ...LINK_SX, ...(mono ? MONO_SX : {}) }}>
      {children}
    </Box>
  );
}

/** One fact: its name, then its value. */
function Fact({
  name,
  testId,
  children,
}: {
  name: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <Box
      data-testid={testId}
      sx={{ display: 'inline-flex', alignItems: 'baseline', gap: '8px', minWidth: 0 }}
    >
      <Box component='dt' sx={{ color: T.ink3 }}>
        {name}
      </Box>
      <Box
        component='dd'
        sx={{
          m: 0,
          color: T.ink,
          fontWeight: 500,
          display: 'inline-flex',
          alignItems: 'baseline',
          gap: '8px',
          flexWrap: 'wrap',
          minWidth: 0,
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

const None = () => (
  <Box component='span' sx={DIM_SX}>
    None
  </Box>
);
const NotRead = () => (
  <Box component='span' sx={DIM_SX}>
    Not read
  </Box>
);
const Reading = ({ width }: { width: number }) => (
  <Skeleton
    variant='rounded'
    width={width}
    height={12}
    sx={{ bgcolor: T.idleSoft, alignSelf: 'center' }}
  />
);

function VerdictLine({
  verdict,
  onShowNeed,
}: {
  verdict: SpaceVerdict;
  onShowNeed: (need: UnitNeed) => void;
}) {
  const lineSx = {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '8px 10px',
    mt: '12px',
    py: '10px',
    minHeight: 48,
    borderTop: `1px solid ${T.line}`,
  } as const;
  if (verdict.state === 'reading')
    return (
      <Box
        data-testid='space-verdict'
        data-state='reading'
        role='status'
        aria-busy='true'
        sx={lineSx}
      >
        <Box component='span' sx={visuallyHidden}>
          Reading the Space…
        </Box>
        <Reading width={70} />
        <Reading width={360} />
      </Box>
    );
  const tone = MARK_TONE[verdict.state];
  const { action } = verdict;
  return (
    <Box data-testid='space-verdict' data-state={verdict.state} role='status' sx={lineSx}>
      <Box
        component='span'
        data-testid='space-verdict-word'
        sx={{
          fontSize: 12,
          fontWeight: 600,
          lineHeight: 1.45,
          px: '9px',
          py: '2px',
          borderRadius: 'var(--r-pill)',
          color: tone.color,
          bgcolor: tone.background,
          whiteSpace: 'nowrap',
        }}
      >
        {verdict.word}
      </Box>
      <Box
        component='span'
        data-testid='space-verdict-sentence'
        sx={{ fontSize: 13.5, color: T.ink, minWidth: 0 }}
      >
        {verdict.parts.map((part, i) => (
          <Box component='span' key={i}>
            {i > 0 && (
              <Box component='span' aria-hidden='true' sx={{ color: 'var(--t3)', mx: '7px' }}>
                ·
              </Box>
            )}
            {part.map((run, j) =>
              run.code ? (
                <Box
                  component='span'
                  key={j}
                  sx={{ ...MONO_SX, fontSize: 13, fontWeight: 500 }}
                >
                  {run.text}
                </Box>
              ) : (
                <span key={j}>{run.text}</span>
              ),
            )}
          </Box>
        ))}
      </Box>
      {action && (
        <Box sx={{ ml: '14px' }}>
          {action.kind === 'link' ? (
            <Button
              variant='contained'
              color={action.color === 'promote' ? 'secondary' : 'primary'}
              component={RouterLink}
              to={action.href}
              data-testid='space-verdict-action'
            >
              {action.label}
            </Button>
          ) : (
            <Button
              variant='contained'
              color='primary'
              onClick={() => onShowNeed(action.need)}
              data-testid='space-verdict-action'
            >
              {action.label}
            </Button>
          )}
        </Box>
      )}
    </Box>
  );
}

export function SpaceHeader({ extendedSpace, onShowNeed }: SpaceHeaderProps) {
  const space = extendedSpace.Space;
  const spaceId = space?.SpaceID ?? '';
  const releaseTargetId = space?.ReleaseTargetID;
  const base = !releaseTargetId;
  const counts = verdictCounts(extendedSpace);
  const empty = counts?.units === 0;
  const componentSlug = extendedSpace.Component?.Slug;
  const upstream = extendedSpace.UpstreamSpace;

  const releaseSpaces = useMemo(
    () => (spaceId && releaseTargetId ? [{ spaceId, releaseTargetId }] : []),
    [spaceId, releaseTargetId],
  );
  const live = useRunningReleases(releaseSpaces, { pollIntervalMs: LIVE_POLL_MS });
  const running = live.bySpaceId.get(spaceId);

  // The one gated Unit, named in the verdict and opened by its button. Several are shown in the
  // Units tab, so they are not read here.
  const oneGated = counts?.gated === 1;
  const gatedRead = useListUnitsQuery(
    { spaceId, where: GATED_WHERE, select: GATED_SELECT, limit: 2 },
    { skip: !oneGated || !spaceId },
  );
  const gatedUnitRead = gatedRead.data?.length === 1 ? gatedRead.data[0]?.Unit : undefined;
  const gatedUnit: GatedUnitFacts | undefined =
    gatedUnitRead?.UnitID && gatedUnitRead.Slug
      ? {
          unitId: gatedUnitRead.UnitID,
          slug: gatedUnitRead.Slug,
          gates: Object.keys(gatedUnitRead.ValidationErrors ?? {}),
        }
      : undefined;
  const triggerNames = useMemo(
    () =>
      triggerNamesByGate(gatedUnitRead ? [gatedUnitRead] : [], extendedSpace.Triggers ?? []),
    [gatedUnitRead, extendedSpace.Triggers],
  );

  // How many Spaces take from a Space that is never released.
  const downstreamWhere = `UpstreamSpaceID = ${quoted(spaceId)}`;
  const downstreamRead = useListSpacesQuery(
    { where: downstreamWhere, select: 'SpaceID,Slug' },
    { skip: !base || empty || !spaceId },
  );

  if (!space) return null;

  const verdict = spaceVerdict({
    spaceId,
    // Until the gated Unit is read the line waits, so it does not change its words under the reader.
    counts: oneGated && gatedRead.isLoading ? null : counts,
    base,
    componentSlug,
    upstreamName: upstream?.Slug,
    gatedUnit,
    triggerNameOf: (gate) => triggerNames.get(gate),
  });

  const title = headerTitle(space, componentSlug);
  const description = readmeDescription(space.Annotations?.Readme);
  const labels = headerLabels(space.Labels, title.component !== undefined);
  const target = extendedSpace.ReleaseTarget;

  const upstreamFact = upstream?.SpaceID ? (
    <Fact name='Upstream' testId='space-fact-upstream'>
      <FactLink to={`/spaces/${upstream.SpaceID}`} mono>
        {upstream.Slug}
      </FactLink>
    </Fact>
  ) : null;

  const labelsFact =
    labels.length > 0 ? (
      <Fact name='Labels' testId='space-fact-labels'>
        {labels.map(([key, value]) => (
          <Box
            component='span'
            key={key}
            sx={{ ...MONO_SX, fontSize: 12, fontWeight: 400, color: T.ink2 }}
          >
            {key}={value}
          </Box>
        ))}
      </Fact>
    ) : null;

  const targetValue = target?.Slug ? (
    <FactLink to={targetsHref([releaseTargetId ?? '']) ?? '/targets'} mono>
      {target.Slug}
    </FactLink>
  ) : (
    <NotRead />
  );

  let facts: ReactNode;
  if (empty) {
    facts = (
      <>
        <Fact name='Made' testId='space-fact-made'>
          <When value={space.CreatedAt} never='Not known' />
        </Fact>
        {!componentSlug && (
          <Fact name='Component' testId='space-fact-component'>
            <None />
          </Fact>
        )}
        <Fact name='Target' testId='space-fact-target'>
          {releaseTargetId ? targetValue : <None />}
        </Fact>
        {upstreamFact ?? (
          <Fact name='Upstream' testId='space-fact-upstream'>
            {space.UpstreamSpaceID ? <NotRead /> : <None />}
          </Fact>
        )}
        {labelsFact}
      </>
    );
  } else if (releaseTargetId) {
    const words = liveWords(running?.liveStatus);
    facts = (
      <>
        <Fact name='Target' testId='space-fact-target'>
          {targetValue}
        </Fact>
        <Fact name='Live' testId='space-fact-live'>
          {running ? (
            <>
              <FactLink
                to={`/releases?${new URLSearchParams({ [SPACE_PARAM]: space.Slug }).toString()}`}
              >
                Release {running.releaseNum}
              </FactLink>
              {words ? (
                words.map((w) => (
                  <Box
                    component='span'
                    key={w.word}
                    sx={{ color: LIVE_TONE_INK[w.tone], fontWeight: 600 }}
                  >
                    {w.word}
                  </Box>
                ))
              ) : (
                <Box component='span' sx={DIM_SX}>
                  Not reported
                </Box>
              )}
            </>
          ) : live.error ? (
            <NotRead />
          ) : !live.loaded ? (
            <Reading width={160} />
          ) : (
            <Box component='span' sx={DIM_SX}>
              Not released yet
            </Box>
          )}
        </Fact>
        {upstreamFact}
        {labelsFact}
      </>
    );
  } else {
    const downstream = downstreamRead.data?.length ?? 0;
    facts = (
      <>
        {componentSlug ? (
          <Fact name='Base' testId='space-fact-base'>
            <Box component='span' sx={{ fontWeight: 400 }}>
              No Target, never released
            </Box>
          </Fact>
        ) : (
          <Fact name='Target' testId='space-fact-target'>
            <None />
          </Fact>
        )}
        {upstreamFact}
        {downstreamRead.isError ? (
          <Fact name='Downstream' testId='space-fact-downstream'>
            <NotRead />
          </Fact>
        ) : downstreamRead.isLoading ? (
          <Fact name='Downstream' testId='space-fact-downstream'>
            <Reading width={70} />
          </Fact>
        ) : downstream > 0 ? (
          <Fact name='Downstream' testId='space-fact-downstream'>
            <FactLink
              to={`/spaces?${new URLSearchParams({ [FILTER_URL_PARAMS.WHERE]: downstreamWhere }).toString()}`}
            >
              {downstream}{' '}
              {componentSlug
                ? downstream === 1
                  ? 'Variant'
                  : 'Variants'
                : downstream === 1
                  ? 'Space'
                  : 'Spaces'}
            </FactLink>
          </Fact>
        ) : null}
        {labelsFact}
      </>
    );
  }

  return (
    <Box
      component='header'
      data-testid='space-header'
      sx={{ bgcolor: T.surface, px: '28px', pt: 2, fontFamily: T.sans, lineHeight: T.lh }}
    >
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, minWidth: 0 }}>
        {title.component && (
          <>
            <Box
              component={RouterLink}
              to={componentsHref(title.component, spaceId)}
              title='Open the Component'
              data-testid='space-header-component'
              sx={{
                ...LINK_SX,
                fontSize: 15,
                fontWeight: 500,
                color: T.ink2,
                whiteSpace: 'nowrap',
                '&:hover': { color: T.ink, textDecoration: 'underline' },
              }}
            >
              {title.component}
            </Box>
            <Box component='span' aria-hidden='true' sx={{ color: 'var(--t4)', fontSize: 15 }}>
              ›
            </Box>
          </>
        )}
        <Typography
          component='h1'
          data-testid='space-header-title'
          sx={{
            m: 0,
            fontSize: title.component ? 20 : 19,
            lineHeight: 1.25,
            fontWeight: 600,
            letterSpacing: '-0.01em',
            color: T.ink,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            minWidth: 0,
            ...(title.component ? {} : MONO_SX),
          }}
        >
          {title.name}
        </Typography>
      </Box>
      {description && (
        <Typography
          component='p'
          data-testid='space-header-description'
          sx={{
            m: 0,
            mt: '4px',
            fontSize: 13.5,
            color: T.ink2,
            maxWidth: '72ch',
            textWrap: 'pretty',
          }}
        >
          {description}
        </Typography>
      )}
      <Box
        component='dl'
        data-testid='space-header-facts'
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '6px 28px',
          m: 0,
          mt: '10px',
          p: 0,
          fontSize: 12.5,
        }}
      >
        {facts}
      </Box>
      <VerdictLine verdict={verdict} onShowNeed={onShowNeed} />
    </Box>
  );
}
