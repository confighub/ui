// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Space page's Settings tab, read first: the fields of the settings form as a table of keys
 * and values. "Edit settings" opens the form. Delete Space is the last row, and while the Space
 * has delete gates its button is disabled and says why.
 */
import type { ReactNode } from 'react';
import { Link as RouterLink, useLocation } from 'react-router-dom';

import { BackingUnitLink } from '@/components/backing-unit/BackingUnitLink';
import { CopyToClipboard } from '@/components/copy-to-clipboard/CopyToClipboard';
import { R_SURFACE, consoleTokens as T } from '@/pages/change-orders/consoleStyle';
import { componentHref } from '@/pages/delivery/deliveryView';
import { formatAbsolute } from '@/utility/date-format';
import { type ExtendedSpaceRead, useGetSpaceQuery } from '@confighub/rtk-query';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';

export interface SpaceSettingsViewProps {
  /** The Space, read with `include` naming the entities its settings name (`SPACE_SETTINGS_INCLUDE`) */
  extendedSpace: ExtendedSpaceRead;
  /** Opens the settings form */
  onEdit: () => void;
  /** Asks to delete or archive the Space */
  onDelete: () => void;
}

const MONO = {
  fontFamily: T.mono,
  fontVariantLigatures: 'none',
  fontSize: 12,
  color: T.ink,
} as const;
const LINK = {
  ...MONO,
  textDecoration: 'none',
  '&:hover': { textDecoration: 'underline' },
} as const;

const Mono = ({ children }: { children: ReactNode }) => (
  <Box component='span' sx={MONO}>
    {children}
  </Box>
);
const Dim = ({ children }: { children: ReactNode }) => (
  <Box component='span' sx={{ color: T.ink3 }}>
    {children}
  </Box>
);
const Link = ({ to, children }: { to: string; children: ReactNode }) => (
  <Box component={RouterLink} to={to} sx={LINK}>
    {children}
  </Box>
);

/** key=value entries, wrapping as the row grows. */
function Entries({
  map,
  testId,
}: {
  map: Record<string, string> | undefined;
  testId: string;
}) {
  const entries = Object.entries(map ?? {});
  if (entries.length === 0) return <Dim>None</Dim>;
  return (
    <Box data-testid={testId} sx={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
      {entries.map(([key, value]) => (
        <Box
          key={key}
          component='span'
          sx={{ ...MONO, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}
        >
          {key}={value}
        </Box>
      ))}
    </Box>
  );
}

function Group({ label }: { label: string }) {
  return (
    <Box component='tr'>
      <Box
        component='th'
        colSpan={2}
        scope='colgroup'
        sx={{
          height: 28,
          padding: '0 12px',
          textAlign: 'left',
          background: T.surfaceSunk,
          borderTop: `1px solid ${T.line}`,
          fontSize: 11.5,
          lineHeight: T.lh,
          fontWeight: 600,
          color: T.ink2,
        }}
      >
        {label}
      </Box>
    </Box>
  );
}

function Row({
  label,
  children,
  testId,
}: {
  label: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <Box component='tr' data-testid={testId}>
      <Box
        component='th'
        scope='row'
        sx={{
          width: 220,
          padding: '9px 12px',
          textAlign: 'left',
          verticalAlign: 'top',
          borderTop: `1px solid ${T.line}`,
          fontSize: 12.5,
          lineHeight: T.lh,
          fontWeight: 400,
          color: T.ink3,
        }}
      >
        {label}
      </Box>
      <Box
        component='td'
        sx={{
          padding: '9px 12px',
          verticalAlign: 'top',
          borderTop: `1px solid ${T.line}`,
          fontSize: 12.5,
          lineHeight: T.lh,
          color: T.ink,
          overflowWrap: 'anywhere',
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

/** A value with a copy button beside it. */
const Copyable = ({ text, what }: { text: string; what: string }) => (
  <Box
    component='span'
    sx={{ display: 'inline-flex', alignItems: 'center', maxWidth: '100%' }}
  >
    <Mono>{text}</Mono>
    <CopyToClipboard
      text={text}
      title={`Copy ${what}`}
      sx={{ marginTop: '-4px', marginBottom: '-4px' }}
    />
  </Box>
);

const notSet = (also?: string) => <Dim>{also ? `Not set. ${also}` : 'Not set'}</Dim>;

/** The Space this one takes its configuration from, with its Variant, and whether it is a Base. */
function UpstreamValue({ extendedSpace }: { extendedSpace: ExtendedSpaceRead }) {
  const upstreamId = extendedSpace.Space?.UpstreamSpaceID;
  // The page's read may not include the upstream Space, so it is read here when it does not.
  const { data, isLoading, isError } = useGetSpaceQuery(
    { spaceId: upstreamId ?? '' },
    { skip: !upstreamId || !!extendedSpace.UpstreamSpace },
  );
  if (!upstreamId) return <Dim>None</Dim>;
  const upstream = extendedSpace.UpstreamSpace ?? data?.Space;
  if (!upstream) {
    if (isLoading) return <Dim>Reading…</Dim>;
    return <Dim>{isError ? 'A Space you cannot see' : 'None'}</Dim>;
  }
  const variant = upstream.Labels?.Variant;
  const about = [variant && `Variant ${variant}`, !upstream.ReleaseTargetID && 'a Base']
    .filter(Boolean)
    .join(', ');
  return (
    <>
      <Link to={`/spaces/${upstreamId}`}>{upstream.Slug}</Link>
      {about && <Dim> · {about}</Dim>}
    </>
  );
}

/** "Remove the delete gate `x` first." */
function DeleteReason({ id, gates }: { id: string; gates: string[] }) {
  return (
    <Box
      id={id}
      component='span'
      data-testid='space-settings-delete-reason'
      sx={{ marginLeft: '12px', color: T.ink2 }}
    >
      Remove the delete {gates.length === 1 ? 'gate' : 'gates'}{' '}
      {gates.map((gate, i) => (
        <Box key={gate} component='span'>
          {i > 0 && ', '}
          <Mono>{gate}</Mono>
        </Box>
      ))}{' '}
      first.
    </Box>
  );
}

export function SpaceSettingsView({
  extendedSpace,
  onEdit,
  onDelete,
}: SpaceSettingsViewProps) {
  const location = useLocation();
  const space = extendedSpace.Space;
  if (!space?.SpaceID) return null;

  const component = extendedSpace.Component;
  const target = extendedSpace.ReleaseTarget;
  const deleteGates = Object.keys(space.DeleteGates ?? {}).sort();
  const appliedCount = space.TriggerIDs?.length ?? 0;
  const hasTriggerSelector = !!space.WhereTrigger || !!space.TriggerFilterID;
  const hasAttributeSelector = !!space.WhereAttribute || !!space.AttributeFilterID;
  const reasonId = 'space-settings-delete-reason';

  return (
    <Box data-testid='space-settings-view' sx={{ padding: '12px 16px 14px', minWidth: 0 }}>
      <Stack
        direction='row'
        justifyContent='flex-end'
        sx={{ marginBottom: '8px', minHeight: 32 }}
      >
        <Button variant='outlined' color='inherit' onClick={onEdit} data-testid='space-settings-edit'>
          Edit settings
        </Button>
      </Stack>
      <Box
        sx={{
          background: T.surface,
          border: `1px solid ${T.line}`,
          borderRadius: R_SURFACE,
          boxShadow: T.shadow,
          overflow: 'hidden',
          minWidth: 0,
        }}
      >
        <Box
          component='table'
          sx={{
            width: '100%',
            borderCollapse: 'collapse',
            // The first group row has no rule above it: the card's border is there.
            '& tbody tr:first-of-type > th': { borderTop: 0 },
          }}
        >
          <Box
            component='caption'
            sx={{
              position: 'absolute',
              width: 1,
              height: 1,
              overflow: 'hidden',
              clip: 'rect(0 0 0 0)',
            }}
          >
            Settings of this Space
          </Box>
          <tbody>
            <Group label='Identity' />
            <Row label='Name'>
              <Mono>{space.Slug}</Mono>
            </Row>
            <Row label='Display name'>{space.DisplayName || notSet('The name shows.')}</Row>
            <Row label='Component'>
              {component?.Slug ? (
                <Link to={componentHref(component.Slug, space.SpaceID)}>{component.Slug}</Link>
              ) : space.ComponentID ? (
                <Dim>A Component you cannot see</Dim>
              ) : (
                <Dim>None</Dim>
              )}
            </Row>
            <Row label='Upstream'>
              <UpstreamValue extendedSpace={extendedSpace} />
            </Row>
            <Row label='Labels'>
              <Entries map={space.Labels} testId='space-settings-labels' />
            </Row>
            <Row label='Annotations'>
              <Entries map={space.Annotations} testId='space-settings-annotations' />
            </Row>
            <Row label='Backing Unit'>
              {space.BackingUnitID ? (
                <BackingUnitLink backingUnitId={space.BackingUnitID} />
              ) : (
                <Dim>None</Dim>
              )}
            </Row>

            <Group label='Release' />
            <Row label='Release Target'>
              {target?.Slug && space.ReleaseTargetID ? (
                <Link to={`/targets?edit=${space.ReleaseTargetID}`}>
                  {target.SpaceSlug ? `${target.SpaceSlug}/${target.Slug}` : target.Slug}
                </Link>
              ) : space.ReleaseTargetID ? (
                <Dim>A Target you cannot see</Dim>
              ) : (
                notSet()
              )}
            </Row>
            {space.OCIRepositoryURL && (
              <Row label='OCI repository'>
                <Copyable text={space.OCIRepositoryURL} what='the OCI repository' />
              </Row>
            )}

            <Group label='Rules' />
            <Row label='Where Trigger'>
              {space.WhereTrigger ? (
                <Mono>{space.WhereTrigger}</Mono>
              ) : (
                notSet(hasTriggerSelector ? undefined : 'The Triggers in this Space apply.')
              )}
            </Row>
            <Row label='Trigger Filter'>
              {extendedSpace.TriggerFilter?.Slug ? (
                <Mono>{extendedSpace.TriggerFilter.Slug}</Mono>
              ) : space.TriggerFilterID ? (
                <Dim>A Filter you cannot see</Dim>
              ) : (
                notSet()
              )}
            </Row>
            <Row label='Applied Triggers' testId='space-settings-applied-triggers'>
              {appliedCount === 0 ? (
                <Dim>None</Dim>
              ) : (
                <Box
                  component={RouterLink}
                  to={`${location.pathname}?tab=rules`}
                  sx={{
                    color: T.ink,
                    textDecoration: 'none',
                    '&:hover': { textDecoration: 'underline' },
                  }}
                >
                  {appliedCount === 1 ? '1 Trigger' : `${appliedCount} Triggers`}
                </Box>
              )}
            </Row>
            <Row label='Where Attribute'>
              {space.WhereAttribute ? (
                <Mono>{space.WhereAttribute}</Mono>
              ) : (
                notSet(
                  hasAttributeSelector ? undefined : 'The Attributes in this Space are used.',
                )
              )}
            </Row>
            <Row label='Attribute Filter'>
              {extendedSpace.AttributeFilter?.Slug ? (
                <Mono>{extendedSpace.AttributeFilter.Slug}</Mono>
              ) : space.AttributeFilterID ? (
                <Dim>A Filter you cannot see</Dim>
              ) : (
                notSet()
              )}
            </Row>
            <Row label='Delete gates'>
              {deleteGates.length > 0 ? (
                <Mono>{deleteGates.join(', ')}</Mono>
              ) : (
                <Dim>None</Dim>
              )}
            </Row>

            <Group label='Record' />
            <Row label='Created'>
              {formatAbsolute(space.CreatedAt) || <Dim>Not known</Dim>}
            </Row>
            <Row label='Updated'>
              {formatAbsolute(space.UpdatedAt) || <Dim>Not known</Dim>}
            </Row>
            <Row label='Space ID'>
              <Copyable text={space.SpaceID} what='the Space ID' />
            </Row>
            {space.OrganizationID && (
              <Row label='Organization ID'>
                <Copyable text={space.OrganizationID} what='the Organization ID' />
              </Row>
            )}

            <Group label='Delete' />
            <Row label='This Space'>
              <Box
                sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', rowGap: '6px' }}
              >
                <Button
                  variant='outlined'
                  size='small'
                  onClick={onDelete}
                  disabled={deleteGates.length > 0}
                  aria-describedby={deleteGates.length > 0 ? reasonId : undefined}
                  data-testid='space-settings-delete'
                >
                  Delete Space…
                </Button>
                {deleteGates.length > 0 && <DeleteReason id={reasonId} gates={deleteGates} />}
              </Box>
            </Row>
          </tbody>
        </Box>
      </Box>
    </Box>
  );
}

export default SpaceSettingsView;
