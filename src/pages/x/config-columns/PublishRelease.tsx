// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * Publishing a Variant's next Release, in two steps. The first asks the server what a publish
 * would ship, as a dry run, and shows it; nothing is published until the second is confirmed.
 */
import { useEffect, useRef } from 'react';

import { getApiErrorMessage } from '@/utility/error-functions';
import { usePublishReleaseMutation } from '@confighub/rtk-query';
import { Box } from '@mui/material';

import { componentTheme as t } from '../apps/componentTheme';

interface PublishReleaseProps {
  spaceId: string;
  /** The Variant, as the row names it. */
  variantLabel: string;
  onClose: () => void;
  /** Called once a Release is out, to read again what a publish changes elsewhere. */
  onPublished: () => void;
}

const buttonSx = (primary: boolean) => ({
  all: 'unset' as const,
  boxSizing: 'border-box' as const,
  display: 'inline-flex',
  alignItems: 'center',
  height: 26,
  px: '10px',
  borderRadius: `${t.radiusSm}px`,
  border: `1px solid ${primary ? t.accent : t.borderDefault}`,
  background: primary ? t.accent : t.bgDefault,
  color: primary ? '#fff' : t.fgDefault,
  fontFamily: t.fontSans,
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  '&:hover': { background: primary ? t.accentEmphasis : t.bgSubtle },
  '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}`, outlineOffset: 1 },
  '&:disabled': { opacity: 0.55, cursor: 'default' },
});

/** The button on a row that opens the publish steps. */
export const PublishButton = ({
  onClick,
  active,
}: {
  onClick: () => void;
  active: boolean;
}) => (
  <Box
    component='button'
    type='button'
    onClick={onClick}
    aria-pressed={active}
    data-testid='publish-release-open'
    sx={{ ...buttonSx(!active), flex: '0 0 auto', height: 22 }}
  >
    Publish…
  </Box>
);

export const PublishRelease = ({
  spaceId,
  variantLabel,
  onClose,
  onPublished,
}: PublishReleaseProps) => {
  const [preview, previewState] = usePublishReleaseMutation();
  const [publish, publishState] = usePublishReleaseMutation();

  // The dry run is asked for once, when the steps open.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void preview({
      spaceId,
      include: 'Changes',
      releasePublishRequest: { DryRun: true },
    });
  }, [preview, spaceId]);

  const would = previewState.data;
  const units = would?.Changes?.Units ?? [];
  const target = would?.Changes?.Names?.[would.Release?.TargetID ?? ''];
  const heldBack = would?.HeldBack ?? [];
  const failedGates = (would?.Gates ?? []).filter((gate) => gate.Satisfied === false);
  const refusal = would?.Error?.Message ?? (units.length === 0 ? would?.Message : undefined);
  const canPublish = !!would && !would.Error && units.length > 0;

  const done = publishState.data;
  const published = done && !done.Error && done.Release?.ReleaseNum && !done.Message;

  return (
    <Box
      data-testid='publish-release'
      sx={{
        mx: '38px',
        my: '6px',
        p: '10px 12px',
        border: `1px solid ${t.borderDefault}`,
        borderRadius: `${t.radiusSm}px`,
        background: t.bgSubtle,
        fontFamily: t.fontSans,
        fontSize: 12.5,
        lineHeight: 1.5,
        color: t.fgDefault,
      }}
    >
      {published ? (
        <>
          <Box sx={{ fontWeight: 600, color: t.success }} data-testid='publish-release-done'>
            Release {done.Release?.ReleaseNum} of {variantLabel} is published.
          </Box>
          <Box sx={{ mt: '8px' }}>
            <Box component='button' type='button' onClick={onClose} sx={buttonSx(false)}>
              Close
            </Box>
          </Box>
        </>
      ) : (
        <>
          <Box sx={{ fontWeight: 600 }}>
            Publish a Release of {variantLabel}
            {target ? ` to ${target}` : ''}
          </Box>
          {previewState.isError ? (
            <Box sx={{ color: t.danger }}>
              Could not check what it would ship: {getApiErrorMessage(previewState.error)}
            </Box>
          ) : !would ? (
            <Box sx={{ color: t.fgSubtle }}>Checking what it would ship…</Box>
          ) : (
            <>
              {refusal && (
                <Box sx={{ color: would.Error ? t.danger : t.fgMuted }}>{refusal}</Box>
              )}
              {units.length > 0 && (
                <Box sx={{ mt: '4px' }}>
                  It would ship {units.length === 1 ? '1 Unit' : `${units.length} Units`}:
                  <Box component='ul' sx={{ m: 0, pl: '18px' }}>
                    {units.map((unit) => (
                      <li key={unit.UnitSlug}>
                        <Box component='span' sx={{ fontFamily: t.fontMono, fontSize: 12 }}>
                          {unit.UnitSlug}
                        </Box>{' '}
                        <Box component='span' sx={{ color: t.fgMuted }}>
                          {unit.Change === 'Changed'
                            ? `Revision ${unit.FromRevisionNum} to ${unit.ToRevisionNum}`
                            : unit.Change === 'Added'
                              ? `added at Revision ${unit.ToRevisionNum}`
                              : unit.Change?.toLowerCase()}
                          {unit.Revisions?.length
                            ? `, ${unit.Revisions.length === 1 ? '1 change' : `${unit.Revisions.length} changes`}`
                            : ''}
                        </Box>
                      </li>
                    ))}
                  </Box>
                </Box>
              )}
              {heldBack.length > 0 && (
                <Box sx={{ mt: '4px', color: t.attention }}>
                  Held back, because a ChangeSet on them is not finished:{' '}
                  {heldBack
                    .map(
                      (unit) =>
                        `${unit.UnitSlug}${unit.ChangeSetSlug ? ` (${unit.ChangeSetSlug})` : ''}`,
                    )
                    .join(', ')}
                </Box>
              )}
              {failedGates.map((gate) => (
                <Box key={`${gate.Prerequisite}:${gate.SpaceID}`} sx={{ color: t.danger }}>
                  {gate.Prerequisite}: {gate.Message ?? 'not satisfied'}
                </Box>
              ))}
            </>
          )}
          {publishState.isError && (
            <Box sx={{ mt: '4px', color: t.danger }} data-testid='publish-release-failed'>
              Not published: {getApiErrorMessage(publishState.error)}
            </Box>
          )}
          {done && !published && (
            <Box sx={{ mt: '4px', color: t.danger }} data-testid='publish-release-failed'>
              Not published:{' '}
              {done.Error?.Message ?? done.Message ?? 'the server did not say why.'}
            </Box>
          )}
          <Box sx={{ mt: '8px', display: 'flex', gap: '8px' }}>
            <Box
              component='button'
              type='button'
              disabled={!canPublish || publishState.isLoading}
              onClick={() =>
                void publish({ spaceId, releasePublishRequest: {} })
                  .unwrap()
                  .then((result) => {
                    if (result.Release && !result.Error) onPublished();
                  })
                  // The failure is shown from the mutation's own state.
                  .catch(() => undefined)
              }
              data-testid='publish-release-confirm'
              sx={buttonSx(true)}
            >
              {publishState.isLoading ? 'Publishing…' : 'Publish Release'}
            </Box>
            <Box component='button' type='button' onClick={onClose} sx={buttonSx(false)}>
              Cancel
            </Box>
          </Box>
        </>
      )}
    </Box>
  );
};
