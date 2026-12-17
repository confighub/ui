// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * What changed in the part of the organization the columns are on, grouped by the Release that
 * shipped it, newest first. A group names the Units it changed; unfolded, it lists each change
 * made to them. Ahead of the Releases come the changes none has shipped yet. A Unit in a row
 * opens its document at that Revision, with the change drawn.
 */
import { type ReactNode, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { formatAbsolute, formatRelative } from '@/utility/date-format';
import {
  type ExtendedReleaseRead,
  type ExtendedRevisionRead,
  type ReleaseUnitChange,
  useGetReleaseChangesQuery,
  useListAllReleasesQuery,
  useListAllRevisionsQuery,
  useListAllUnitsQuery,
} from '@confighub/rtk-query';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { Box } from '@mui/material';

import { changeOrderPath } from '../../change-orders/changeOrderAddress';
import { changeSetPath } from '../../change-sets/changeSetAddress';
import { revisionAuthor } from '../../releases/releaseChanges';
import { componentTheme as t } from '../apps/componentTheme';
import { PublishButton, PublishRelease } from './PublishRelease';

/** How many Revisions and Releases the pane reads. */
const REVISION_LIMIT = 100;
const RELEASE_LIMIT = 15;
/** How many Units with changes waiting are read for, which keeps the filter under the server's length limit. */
const WAITING_UNIT_LIMIT = 150;
const WAITING_REVISION_LIMIT = 500;
/** Revisions this close in time, alike otherwise, are one change. */
const SAME_CHANGE_MS = 120_000;

export interface ChangesScope {
  /** What the changes are of, as the header says it. */
  label: string;
  /** The Spaces read; unset, every Space. */
  spaceIds?: string[];
  /** One Space: its Units are named without it. */
  oneSpace?: boolean;
  /** That Space's name, to say what has unreleased changes. */
  subject?: string;
  /** Variants with changes not yet released, and Units with an upgrade waiting; unset while unknown. */
  unreleased?: number;
  upgradable?: number;
  /** The Spaces counted in `unreleased`, whose waiting changes are read however old they are. */
  unreleasedSpaceIds?: string[];
}

interface ChangesPaneProps {
  /** Unset while what the columns are on is still loading. */
  scope?: ChangesScope;
  open: boolean;
  onToggle: () => void;
  /** A Unit's document at a Revision, compared with an earlier one when given. */
  unitHref: (
    spaceSlug: string,
    unitSlug: string,
    rev: number,
    since?: number,
    /** The Release the Unit is opened from: its number, or `pending` for what none has shipped. */
    release?: string,
  ) => string;
  /** Each Space's slug by its id, to name the Spaces a description gives by id. */
  spaceSlugById: ReadonlyMap<string, string>;
  /** How a Space is named in a row and where its name leads; unset for one that is unknown. */
  variantOf: (spaceSlug: string) => VariantCell | undefined;
  /** Called once a Release is published. */
  onPublished: () => void;
  /** The Revision the document is on. */
  shown?: { space?: string; unit?: string; rev?: number };
  /** Where the page puts the pane: above the columns, below them, or filling the detail area. */
  placement?: ReleasesPlacement;
  /** Drawn at the end of the header, outside its toggle. */
  headerEnd?: ReactNode;
  /** Drawn at the start of the header in place of the pane's name and its fold arrow. */
  heading?: ReactNode;
  /** What a link to a changed Unit carries, so the document it opens can show the way back. */
  linkState?: (spaceSlug: string, release?: string) => unknown;
}

export type ReleasesPlacement = 'top' | 'bottom' | 'detail';

export interface VariantCell {
  label: string;
  href: string;
  /** The mark that tells a base from a deployment. */
  mark: ReactNode;
}

interface NamedLink {
  name: string;
  href: string;
}

interface ChangedUnit {
  key: string;
  spaceSlug: string;
  unitSlug: string;
  /** Unset for a Unit a Release removed, which has no Revision to open. */
  rev?: number;
  since?: number;
  note?: string;
}

/** One Revision, as either source gives it. */
interface RevisionIn {
  id: string;
  at?: string;
  who: string;
  what: string;
  changeSetId?: string;
  context: NamedLink[];
  unit: ChangedUnit;
}

/** One change: a Revision, or several that one person made alike at once. */
interface Change {
  key: string;
  at?: string;
  atMs: number;
  who: string;
  what: string;
  context: NamedLink[];
  units: ChangedUnit[];
}

const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** A description as the server wrote it, with each id in it replaced by the Space it names or dropped. */
function withoutIds(text: string, spaceSlugById: ReadonlyMap<string, string>): string {
  return text
    .replace(ID, (id) => spaceSlugById.get(id) ?? '')
    .replace(/\s*\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** The Revisions as changes, newest first. */
function toChanges(revisions: RevisionIn[]): Change[] {
  const sorted = [...revisions].sort(
    (a, b) =>
      Date.parse(b.at ?? '') - Date.parse(a.at ?? '') || (b.unit.rev ?? 0) - (a.unit.rev ?? 0),
  );
  const changes: Change[] = [];
  for (const revision of sorted) {
    const atMs = revision.at ? Date.parse(revision.at) : 0;
    const sameAs = `${revision.changeSetId ?? ''}|${revision.who}|${
      revision.changeSetId ? '' : revision.what
    }`;
    const last = changes[changes.length - 1];
    if (last && last.key.endsWith(sameAs) && Math.abs(last.atMs - atMs) < SAME_CHANGE_MS) {
      last.units.push(revision.unit);
      last.atMs = atMs;
      continue;
    }
    changes.push({
      key: `${revision.id}:${sameAs}`,
      at: revision.at,
      atMs,
      who: revision.who,
      what: revision.what,
      context: revision.context,
      units: [revision.unit],
    });
  }
  return changes;
}

/** The Revision before the oldest of a Unit's listed, to compare its newest with. */
function beforeFirst(changes: Change[]): (unit: ChangedUnit) => number | undefined {
  const oldest = new Map<string, number>();
  for (const change of changes) {
    for (const unit of change.units) {
      const key = `${unit.spaceSlug}/${unit.unitSlug}`;
      if (unit.rev) oldest.set(key, Math.min(oldest.get(key) ?? unit.rev, unit.rev));
    }
  }
  return (unit) => {
    const first = oldest.get(`${unit.spaceSlug}/${unit.unitSlug}`);
    return first && first > 1 ? first - 1 : undefined;
  };
}

/** Each Unit once, at the newest of its Revisions listed. */
function unitsOf(changes: Change[], sinceOf: (unit: ChangedUnit) => number | undefined) {
  const seen = new Map<string, ChangedUnit>();
  for (const change of changes) {
    for (const unit of change.units) {
      const key = `${unit.spaceSlug}/${unit.unitSlug}`;
      if (!seen.has(key)) seen.set(key, { ...unit, key, since: sinceOf(unit) });
    }
  }
  return [...seen.values()];
}

const cell = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap' as const,
};

const contextLink = {
  color: t.accent,
  textDecoration: 'none',
  fontWeight: 500,
  '&:hover': { textDecoration: 'underline' },
};

const gridOf = (withVariant: boolean) =>
  `20px ${withVariant ? 'minmax(90px, 170px) ' : ''}96px minmax(90px, 150px) minmax(160px, 1fr) 2fr`;

interface RowContext {
  oneSpace: boolean;
  variantOf: ChangesPaneProps['variantOf'];
  unitHref: ChangesPaneProps['unitHref'];
  shown: ChangesPaneProps['shown'];
  linkState?: ChangesPaneProps['linkState'];
}

const UnitLinks = ({
  units,
  ctx,
  release,
}: {
  units: ChangedUnit[];
  ctx: RowContext;
  release?: string;
}) => (
  <Box sx={{ minWidth: 0, display: 'flex', flexWrap: 'wrap', gap: '2px 6px' }}>
    {units.map((unit) => {
      // A row is of one Variant, which it names, so its Units go by their own names.
      const name = unit.unitSlug;
      if (!unit.rev) {
        return (
          <Box
            key={unit.key}
            sx={{ px: '6px', fontFamily: t.fontMono, fontSize: 12, color: t.fgSubtle }}
          >
            {name}
            {unit.note ? ` (${unit.note})` : ''}
          </Box>
        );
      }
      const selected =
        ctx.shown?.space === unit.spaceSlug &&
        ctx.shown.unit === unit.unitSlug &&
        ctx.shown.rev === unit.rev;
      return (
        <Box
          key={unit.key}
          component={Link}
          to={ctx.unitHref(unit.spaceSlug, unit.unitSlug, unit.rev, unit.since, release)}
          state={ctx.linkState?.(unit.spaceSlug, release)}
          aria-current={selected ? 'true' : undefined}
          title={`${unit.spaceSlug}/${unit.unitSlug}, Revision ${unit.rev}${
            unit.since ? `, compared with Revision ${unit.since}` : ''
          }`}
          data-testid='changes-pane-unit'
          sx={{
            px: '6px',
            borderRadius: `${t.radiusSm}px`,
            textDecoration: 'none',
            fontFamily: t.fontMono,
            fontSize: 12,
            color: selected ? t.fgDefault : t.accent,
            fontWeight: selected ? 600 : 400,
            background: selected ? t.accentMuted : 'transparent',
            '&:hover': { background: selected ? t.accentMuted : t.bgInset },
          }}
        >
          {name}
          {unit.note ? ` (${unit.note})` : ''}
        </Box>
      );
    })}
  </Box>
);

const Context = ({ links }: { links: NamedLink[] }) => (
  <>
    {links.map((link) => (
      <span key={link.href}>
        {' · '}
        <Box component={Link} to={link.href} sx={contextLink}>
          {link.name}
        </Box>
      </span>
    ))}
  </>
);

const ChangeRows = ({
  changes,
  ctx,
  release,
}: {
  changes: Change[];
  ctx: RowContext;
  release?: string;
}) => (
  <>
    {changes.map((change) => (
      <Box
        key={change.key}
        data-testid='changes-pane-change'
        sx={{
          display: 'grid',
          gridTemplateColumns: gridOf(!ctx.oneSpace),
          columnGap: '10px',
          alignItems: 'baseline',
          px: '8px',
          py: '3px',
          fontSize: 12.5,
          lineHeight: 1.45,
          color: t.fgDefault,
          '&:hover': { background: t.bgSubtle },
        }}
      >
        <span />
        {!ctx.oneSpace && <span />}
        <Box sx={{ ...cell, color: t.fgSubtle }} title={formatAbsolute(change.at)}>
          {formatRelative(change.at)}
        </Box>
        <Box sx={cell} title={change.who}>
          {change.who}
        </Box>
        <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          {change.what}
          <Context links={change.context} />
        </Box>
        <UnitLinks units={change.units} ctx={ctx} release={release} />
      </Box>
    ))}
  </>
);

interface GroupProps {
  /** The Variant the row is of, shown when the list spans several. */
  variant?: VariantCell;
  title: ReactNode;
  at?: string;
  who?: string;
  context?: NamedLink[];
  /** The Units the group changed; unset while they are being read. */
  units?: ChangedUnit[];
  unitsNote?: string;
  /** A control at the row's end. */
  action?: ReactNode;
  /** The Release the row is, as the address names it. */
  release?: string;
  open: boolean;
  onToggle: () => void;
  ctx: RowContext;
  children: ReactNode;
}

/** One Release, or the changes outside any, with what it changed; unfolded, its changes. */
const Group = ({
  variant,
  title,
  at,
  who,
  context = [],
  units,
  unitsNote,
  action,
  release,
  open,
  onToggle,
  ctx,
  children,
}: GroupProps) => (
  <Box data-testid='changes-pane-group' sx={{ borderBottom: `1px solid ${t.borderMuted}` }}>
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: gridOf(!ctx.oneSpace),
        columnGap: '10px',
        alignItems: 'baseline',
        px: '8px',
        py: '5px',
        fontSize: 12.5,
        lineHeight: 1.45,
        color: t.fgDefault,
      }}
    >
      <Box
        component='button'
        type='button'
        aria-expanded={open}
        aria-label={open ? 'Hide its changes' : 'Show its changes'}
        onClick={onToggle}
        data-testid='changes-pane-group-toggle'
        sx={{
          all: 'unset',
          alignSelf: 'start',
          mt: '1px',
          display: 'flex',
          borderRadius: `${t.radiusSm}px`,
          cursor: 'pointer',
          color: t.fgSubtle,
          '&:hover': { background: t.bgInset, color: t.fgDefault },
          '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}` },
        }}
      >
        <ChevronRightIcon sx={{ fontSize: 16, transform: open ? 'rotate(90deg)' : 'none' }} />
      </Box>
      {!ctx.oneSpace &&
        (variant ? (
          <Box
            component={Link}
            to={variant.href}
            title={`Show only ${variant.label}`}
            data-testid='changes-pane-variant'
            sx={{
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              textDecoration: 'none',
              color: t.fgDefault,
              fontWeight: 600,
              '&:hover': { color: t.accent },
            }}
          >
            {variant.mark}
            <Box sx={cell}>{variant.label}</Box>
          </Box>
        ) : (
          <span />
        ))}
      <Box sx={{ ...cell, color: t.fgSubtle }} title={formatAbsolute(at)}>
        {formatRelative(at)}
      </Box>
      <Box sx={cell} title={who}>
        {who}
      </Box>
      <Box sx={{ minWidth: 0, overflowWrap: 'anywhere', fontWeight: 600 }}>
        {title}
        <Box component='span' sx={{ fontWeight: 400 }}>
          <Context links={context} />
        </Box>
      </Box>
      <Box sx={{ minWidth: 0, display: 'flex', alignItems: 'start', gap: '8px' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {units && units.length > 0 ? (
            <UnitLinks units={units} ctx={ctx} release={release} />
          ) : (
            <Box sx={{ color: t.fgSubtle }}>
              {unitsNote ?? (units ? 'No Unit changed.' : 'Loading…')}
            </Box>
          )}
        </Box>
        {action}
      </Box>
    </Box>
    {open && <Box sx={{ pb: '4px' }}>{children}</Box>}
  </Box>
);

/** The Units a Release's report lists, each at the Revision it bundles. */
function bundledUnits(units: ReleaseUnitChange[], spaceSlug: string): ChangedUnit[] {
  return units.flatMap((unit): ChangedUnit[] =>
    unit.UnitSlug
      ? [
          {
            key: unit.UnitSlug,
            spaceSlug,
            unitSlug: unit.UnitSlug,
            rev: unit.ToRevisionNum,
            since: unit.FromRevisionNum,
            note: unit.Change && unit.Change !== 'Changed' ? unit.Change.toLowerCase() : '',
          },
        ]
      : [],
  );
}

/** What a Release shipped: the Units it changed and each change made to them. */
function useReleaseReport(
  release: ExtendedReleaseRead | undefined,
  extra: RevisionIn[],
  spaceSlugById: ReadonlyMap<string, string>,
  unitHref: ChangesPaneProps['unitHref'],
) {
  const spaceId = release?.Release?.SpaceID ?? '';
  const releaseId = release?.Release?.ReleaseID ?? '';
  const spaceSlug = release?.Space?.Slug ?? release?.Release?.SpaceSlug ?? '';
  const query = useGetReleaseChangesQuery(
    { spaceId, releaseId },
    { skip: !spaceId || !releaseId },
  );
  const report = query.currentData;
  const units = useMemo(
    () =>
      report && [
        ...bundledUnits(report.Units ?? [], spaceSlug),
        ...unitsOf(toChanges(extra), beforeFirst(toChanges(extra))),
      ],
    [report, spaceSlug, extra],
  );
  const changes = useMemo(() => {
    if (!report) return [];
    const names = report.Names ?? {};
    const changeSets = new Map((report.ChangeSets ?? []).map((cs) => [cs.ChangeSetID, cs]));
    const changeOrders = new Map(
      (report.ChangeOrders ?? []).map((co) => [co.ChangeOrderID, co]),
    );
    const revisions: RevisionIn[] = [];
    for (const unit of report.Units ?? []) {
      const unitSlug = unit.UnitSlug;
      if (!unitSlug) continue;
      for (const revision of unit.Revisions ?? []) {
        if (!revision.RevisionID || !revision.RevisionNum) continue;
        const context: NamedLink[] = [];
        const changeSet = revision.ChangeSetID
          ? changeSets.get(revision.ChangeSetID)
          : undefined;
        if (changeSet?.Slug && changeSet.SpaceSlug) {
          context.push({
            name: `ChangeSet ${changeSet.DisplayName || changeSet.Slug}`,
            href: changeSetPath(changeSet.SpaceSlug, changeSet.Slug),
          });
        }
        for (const id of revision.ChangeOrderIDs ?? []) {
          const order = changeOrders.get(id);
          if (order) {
            context.push({
              name: `ChangeOrder ${order.DisplayName || order.Slug}`,
              href: changeOrderPath(order.SpaceSlug, order.Slug),
            });
          }
        }
        // What a merge brought in, with where it came from.
        for (const upstream of revision.Upstream ?? []) {
          const from = upstream.UnitID ? names[upstream.UnitID] : undefined;
          const [fromSpace, fromUnit] = from?.split('/') ?? [];
          if (fromSpace && fromUnit && upstream.ToRevisionNum) {
            context.push({
              name: `from ${fromSpace}/${fromUnit}`,
              href: unitHref(
                fromSpace,
                fromUnit,
                upstream.ToRevisionNum,
                upstream.FromRevisionNum,
              ),
            });
          }
        }
        const author = revisionAuthor(revision, names);
        revisions.push({
          id: revision.RevisionID,
          at: revision.CreatedAt,
          who: author === 'automation' ? 'Automation' : author,
          what:
            withoutIds(
              revision.Undescribed ? '' : (revision.Description ?? ''),
              spaceSlugById,
            ) ||
            revision.Source ||
            'Change',
          changeSetId: revision.ChangeSetID,
          context,
          unit: {
            key: revision.RevisionID,
            spaceSlug,
            unitSlug,
            rev: revision.RevisionNum,
          },
        });
      }
    }
    return toChanges([...revisions, ...extra]);
  }, [report, spaceSlug, spaceSlugById, unitHref, extra]);

  return { units, changes, loaded: !!report, isError: query.isError };
}

interface ReleaseGroupProps {
  release: ExtendedReleaseRead;
  open: boolean;
  onToggle: () => void;
  ctx: RowContext;
  spaceSlugById: ReadonlyMap<string, string>;
  /**
   * Changes to Units the Release does not bundle, made in its Space since the Release before
   * it. What such a Unit holds reaches the Target through the Units that read it, so its
   * changes are told with the Release that shipped theirs.
   */
  extra: RevisionIn[];
}

/** One Release: what it shipped is read when the row is drawn. */
const ReleaseGroup = ({
  release,
  open,
  onToggle,
  ctx,
  spaceSlugById,
  extra,
}: ReleaseGroupProps) => {
  const { units, changes, loaded, isError } = useReleaseReport(
    release,
    extra,
    spaceSlugById,
    ctx.unitHref,
  );
  const releaseKey = String(release.Release?.ReleaseNum ?? '');
  const spaceSlug = release.Space?.Slug ?? release.Release?.SpaceSlug ?? '';
  const order = release.ChangeOrder;
  const target = release.Target?.Slug;
  return (
    <Group
      variant={ctx.variantOf(spaceSlug)}
      title={
        <>
          Release {release.Release?.ReleaseNum}
          {target && (
            <Box component='span' sx={{ fontWeight: 400, color: t.fgSubtle }}>
              {' → '}
              {target}
            </Box>
          )}
          {release.Release?.Published === false && (
            <Box component='span' sx={{ fontWeight: 400, color: t.fgSubtle }}>
              {' · withdrawn'}
            </Box>
          )}
        </>
      }
      at={release.Release?.CreatedAt}
      who={release.User?.DisplayName || release.User?.Username || 'Automation'}
      context={
        order?.Slug
          ? [
              {
                name: `ChangeOrder ${order.DisplayName || order.Slug}`,
                href: changeOrderPath(order.SpaceSlug, order.Slug),
              },
            ]
          : []
      }
      units={units}
      unitsNote={isError ? 'Could not load what it changed.' : undefined}
      release={releaseKey}
      open={open}
      onToggle={onToggle}
      ctx={ctx}
    >
      {changes.length > 0 ? (
        <ChangeRows changes={changes} ctx={ctx} release={releaseKey} />
      ) : (
        <Note>{loaded ? 'No change is recorded for it.' : 'Loading…'}</Note>
      )}
    </Group>
  );
};

const NO_REVISIONS: ExtendedRevisionRead[] = [];
const NO_RELEASES: ExtendedReleaseRead[] = [];
const NO_EXTRA: RevisionIn[] = [];
const PENDING = 'pending';
/** How the address names the changes no Release has shipped. */
const PENDING_RELEASE = 'pending';
const OUTSIDE = 'outside';

/** The Releases of a scope and the changes none has shipped, as the pane and the columns list them. */
function useReleaseData(
  scope: ChangesScope | undefined,
  spaceSlugById: ReadonlyMap<string, string>,
) {
  const inSpaces = scope?.spaceIds
    ? `SpaceID IN (${scope.spaceIds.map((id) => `'${id}'`).join(', ')})`
    : undefined;
  const nothingToRead = scope?.spaceIds?.length === 0;
  const skip = !scope || nothingToRead;
  const revisionsQuery = useListAllRevisionsQuery(
    {
      // A Unit's first Revision is the empty one every Unit starts with, which is no change.
      where: ['RevisionNum > 1', ...(inSpaces ? [inSpaces] : [])].join(' AND '),
      include: 'UnitID,SpaceID,UserID,ChangeSetID,ChangeOrders',
      select: 'RevisionNum,Description,Source,CreatedAt,UserID,UnitID,SpaceID,ChangeSetID',
      orderBy: 'DESC:CreatedAt',
      distinctOn: 'Off',
      limit: REVISION_LIMIT,
    },
    { skip },
  );
  const releasesQuery = useListAllReleasesQuery(
    {
      // Listing every Release needs a filter, so with no Spaces to name it is one they all pass.
      where: inSpaces ?? 'ReleaseNum > 0',
      include: 'SpaceID,TargetID,UserID,ChangeOrderID',
      orderBy: 'DESC:CreatedAt',
      // Every Release, where the default is each Space's latest only.
      distinctOn: 'Off',
      limit: RELEASE_LIMIT,
    },
    { skip },
  );
  // A change that waits for a Release can be older than the recent Revisions read above, so the
  // Units with one are found by what the server records of them, and their Revisions read too.
  const waitingSpaces = scope?.unreleasedSpaceIds ?? [];
  const waitingUnitsQuery = useListAllUnitsQuery(
    {
      where: `HeadRevisionNum > LastReleasedRevisionNum AND SpaceID IN (${waitingSpaces
        .map((id) => `'${id}'`)
        .join(', ')})`,
    },
    { skip: skip || waitingSpaces.length === 0 },
  );
  const waitingUnits = useMemo(
    () =>
      (waitingUnitsQuery.currentData ?? [])
        .flatMap((u) => (u.Unit?.UnitID && !u.Unit.Unreleasable ? [u.Unit] : []))
        .slice(0, WAITING_UNIT_LIMIT),
    [waitingUnitsQuery.currentData],
  );
  const waitingSince = Math.max(
    1,
    Math.min(...waitingUnits.map((unit) => unit.LastReleasedRevisionNum ?? 0)),
  );
  const waitingQuery = useListAllRevisionsQuery(
    {
      where: `RevisionNum > ${waitingSince} AND UnitID IN (${waitingUnits
        .map((unit) => `'${unit.UnitID}'`)
        .join(', ')})`,
      include: 'UnitID,SpaceID,UserID,ChangeSetID,ChangeOrders',
      select: 'RevisionNum,Description,Source,CreatedAt,UserID,UnitID,SpaceID,ChangeSetID',
      orderBy: 'DESC:CreatedAt',
      distinctOn: 'Off',
      limit: WAITING_REVISION_LIMIT,
    },
    { skip: skip || waitingUnits.length === 0 },
  );
  const revisions = useMemo(() => {
    if (nothingToRead) return NO_REVISIONS;
    const recent = revisionsQuery.currentData;
    const waiting = waitingUnits.length > 0 ? waitingQuery.currentData : undefined;
    if (!recent || !waiting) return recent;
    const read = new Set(recent.map((entry) => entry.Revision?.RevisionID));
    return [
      ...recent,
      ...waiting.filter((entry) => !read.has(entry.Revision?.RevisionID)),
    ].sort(
      (a, b) =>
        Date.parse(b.Revision?.CreatedAt ?? '') - Date.parse(a.Revision?.CreatedAt ?? ''),
    );
  }, [nothingToRead, revisionsQuery.currentData, waitingQuery.currentData, waitingUnits]);
  const releases = nothingToRead ? NO_RELEASES : releasesQuery.currentData;

  // The Revisions no Release has shipped: those waiting for the next one, and those of Variants
  // and Units that are never released.
  // Each Space's Releases read, oldest first, to place the changes they do not bundle.
  const releasesOfSpace = useMemo(() => {
    const bySpace = new Map<string, { id: string; atMs: number }[]>();
    for (const entry of releases ?? []) {
      const slug = entry.Space?.Slug ?? entry.Release?.SpaceSlug;
      const id = entry.Release?.ReleaseID;
      if (!slug || !id) continue;
      const atMs = Date.parse(entry.Release?.CreatedAt ?? '');
      bySpace.set(slug, [...(bySpace.get(slug) ?? []), { id, atMs }]);
    }
    for (const list of bySpace.values()) list.sort((a, b) => a.atMs - b.atMs);
    return bySpace;
  }, [releases]);
  const releasesCut = (releases?.length ?? 0) >= RELEASE_LIMIT;

  const { pending, outside, extraOf, latest, lastReleased } = useMemo(() => {
    const extra = new Map<string, RevisionIn[]>();
    const waiting = new Map<string, RevisionIn[]>();
    const spaceIdOf = new Map<string, string>();
    const never = new Map<string, RevisionIn[]>();
    const released = new Map<string, number>();
    let newest: RevisionIn | undefined;
    for (const entry of revisions ?? []) {
      const revision = entry.Revision;
      const spaceSlug = entry.Space?.Slug;
      const unitSlug = entry.Unit?.Slug;
      if (!revision?.RevisionID || !revision.RevisionNum || !spaceSlug || !unitSlug) continue;
      const context: NamedLink[] = [];
      const changeSet = entry.ChangeSet;
      if (changeSet?.Slug && changeSet.SpaceSlug) {
        context.push({
          name: `ChangeSet ${changeSet.DisplayName || changeSet.Slug}`,
          href: changeSetPath(changeSet.SpaceSlug, changeSet.Slug),
        });
      }
      for (const order of entry.ChangeOrders ?? []) {
        context.push({
          name: `ChangeOrder ${order.DisplayName || order.Slug}`,
          href: changeOrderPath(order.SpaceSlug, order.Slug),
        });
      }
      const row: RevisionIn = {
        id: revision.RevisionID,
        at: revision.CreatedAt,
        who: entry.User?.DisplayName || entry.User?.Username || 'Automation',
        what:
          withoutIds(revision.Description || '', spaceSlugById) || revision.Source || 'Change',
        changeSetId: revision.ChangeSetID,
        context,
        unit: { key: revision.RevisionID, spaceSlug, unitSlug, rev: revision.RevisionNum },
      };
      newest ??= row;
      if (entry.Space?.SpaceID) spaceIdOf.set(spaceSlug, entry.Space.SpaceID);
      const lastNum = entry.Unit?.LastReleasedRevisionNum ?? 0;
      if (lastNum) released.set(`${spaceSlug}/${unitSlug}`, lastNum);
      if (!entry.Space?.ReleaseTargetID) {
        never.set(spaceSlug, [...(never.get(spaceSlug) ?? []), row]);
      } else if (entry.Unit?.Unreleasable) {
        // A Unit left out of Releases goes with the first Release of its Space made after the
        // change, or waits with the rest when there is none yet.
        const unbundled = { ...row, unit: { ...row.unit, note: 'not bundled' } };
        const made = Date.parse(revision.CreatedAt ?? '');
        const ofSpace = releasesOfSpace.get(spaceSlug) ?? [];
        const index = ofSpace.findIndex((release) => release.atMs >= made);
        if (index < 0) {
          waiting.set(spaceSlug, [...(waiting.get(spaceSlug) ?? []), unbundled]);
        } else if (index > 0 || !releasesCut) {
          const id = ofSpace[index].id;
          extra.set(id, [...(extra.get(id) ?? []), unbundled]);
        }
        // Otherwise the Release it went with may be one older than those read, so it is left out.
      } else if (revision.RevisionNum > lastNum) {
        waiting.set(spaceSlug, [...(waiting.get(spaceSlug) ?? []), row]);
      }
    }
    return {
      pending: [...waiting].map(([spaceSlug, rows]) => ({
        spaceSlug,
        spaceId: spaceIdOf.get(spaceSlug),
        // Only a change to a Unit the Release bundles gives it something to ship.
        shippable: rows.some((row) => !row.unit.note),
        changes: toChanges(rows),
      })),
      outside: [...never].map(([spaceSlug, rows]) => ({
        spaceSlug,
        changes: toChanges(rows),
      })),
      extraOf: extra,
      latest: newest,
      lastReleased: released,
    };
  }, [revisions, spaceSlugById, releasesOfSpace, releasesCut]);

  return {
    revisions,
    releases,
    pending,
    outside,
    extraOf,
    latest,
    lastReleased,
    failed:
      revisionsQuery.isError ||
      releasesQuery.isError ||
      waitingUnitsQuery.isError ||
      waitingQuery.isError,
    cut:
      (revisionsQuery.currentData?.length ?? 0) >= REVISION_LIMIT ||
      (releases?.length ?? 0) >= RELEASE_LIMIT,
  };
}

export const ChangesPane = ({
  scope,
  open,
  onToggle,
  unitHref,
  spaceSlugById,
  variantOf,
  onPublished,
  shown,
  placement = 'top',
  headerEnd,
  heading,
  linkState,
}: ChangesPaneProps) => {
  const { revisions, releases, pending, outside, extraOf, latest, lastReleased, failed } =
    useReleaseData(scope, spaceSlugById);

  // The Variant whose publish steps are open.
  const [publishing, setPublishing] = useState<string>();
  const [publishingId, setPublishingId] = useState<string>();
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
  const toggleGroup = (key: string) => () =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const oneSpace = !!scope?.oneSpace;
  const shownSpace = shown?.space;
  const shownUnit = shown?.unit;
  const shownRev = shown?.rev;
  const ctx = useMemo(
    (): RowContext => ({
      oneSpace,
      variantOf,
      unitHref,
      shown: { space: shownSpace, unit: shownUnit, rev: shownRev },
      linkState,
    }),
    [oneSpace, variantOf, unitHref, shownSpace, shownUnit, shownRev, linkState],
  );

  return (
    <Box
      data-testid='changes-pane'
      sx={{
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        background: t.bgDefault,
        fontFamily: t.fontSans,
        ...(placement === 'detail'
          ? {
              flex: open ? '1 1 0' : '0 0 auto',
              minHeight: 0,
              borderBottom: open ? 'none' : `1px solid ${t.borderDefault}`,
            }
          : {
              flex: '0 0 auto',
              maxHeight: 'min(36vh, 340px)',
              [placement === 'bottom' ? 'borderTop' : 'borderBottom']:
                `1px solid ${t.borderDefault}`,
            }),
      }}
    >
      <Box
        sx={{
          flex: '0 0 34px',
          display: 'flex',
          alignItems: 'center',
          borderBottom: open ? `1px solid ${t.borderMuted}` : 'none',
        }}
      >
        {heading && <Box sx={{ flex: '0 0 auto', pl: '10px' }}>{heading}</Box>}
        <Box
          component='button'
          type='button'
          aria-expanded={open}
          onClick={onToggle}
          data-testid='changes-pane-toggle'
          sx={{
            all: 'unset',
            boxSizing: 'border-box',
            flex: 1,
            minWidth: 0,
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            px: '8px',
            cursor: 'pointer',
            fontSize: 12,
            color: t.fgMuted,
            '&:hover': { color: t.fgDefault },
            '&:focus-visible': {
              outline: `2px solid ${t.accentFocusRing}`,
              outlineOffset: -2,
            },
          }}
        >
          {!heading && (
            <>
              <ChevronRightIcon
                sx={{ fontSize: 16, transform: open ? 'rotate(90deg)' : 'none' }}
              />
              <Box
                sx={{
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: '0.04em',
                  textTransform: 'uppercase',
                }}
              >
                Releases
              </Box>
            </>
          )}
          {scope && (
            <Box sx={{ ...cell, flex: '0 1 auto', color: t.fgSubtle }}>{scope.label}</Box>
          )}
          {!!scope?.unreleased && (
            <Box
              data-testid='changes-pane-alert'
              sx={{
                flex: '0 0 auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                px: '8px',
                py: '2px',
                borderRadius: `${t.radiusSm}px`,
                border: `1px solid ${t.attention}`,
                background: t.attentionMuted,
                color: t.attention,
                fontWeight: 600,
              }}
            >
              <PendingDot />
              {scope.oneSpace
                ? `${scope.subject ?? 'This Variant'} has unreleased changes`
                : scope.unreleased === 1
                  ? '1 Variant has unreleased changes'
                  : `${scope.unreleased} Variants have unreleased changes`}
            </Box>
          )}
          {!!scope?.upgradable && (
            <Box sx={{ flex: '0 0 auto', color: t.fgMuted }}>
              {scope.upgradable} to upgrade
            </Box>
          )}
          {!open && latest && (
            <Box sx={{ ...cell, flex: 1, color: t.fgSubtle }}>
              Latest {formatRelative(latest.at)} by {latest.who}: {latest.what}
            </Box>
          )}
        </Box>
        {headerEnd}
      </Box>
      {open && (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {!revisions || !releases ? (
            failed ? (
              <Note tone='error'>Could not load the Releases.</Note>
            ) : (
              <Note>Loading…</Note>
            )
          ) : pending.length === 0 && outside.length === 0 && releases.length === 0 ? (
            <Note>No Releases, and no changes waiting for one.</Note>
          ) : (
            <>
              {/* Above the rows, since the row it was opened from goes once the Release is out. */}
              {publishing && publishingId && (
                <PublishRelease
                  key={publishing}
                  spaceId={publishingId}
                  variantLabel={variantOf(publishing)?.label ?? publishing}
                  onClose={() => setPublishing(undefined)}
                  onPublished={onPublished}
                />
              )}
              {pending.map(({ spaceSlug, spaceId, shippable, changes }) => (
                <Group
                  key={spaceSlug}
                  variant={variantOf(spaceSlug)}
                  action={
                    spaceId && shippable ? (
                      <PublishButton
                        active={publishing === spaceSlug}
                        onClick={() => {
                          setPublishing(publishing === spaceSlug ? undefined : spaceSlug);
                          setPublishingId(spaceId);
                        }}
                      />
                    ) : undefined
                  }
                  title={
                    <Box
                      component='span'
                      sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    >
                      <PendingDot />
                      Not yet released
                    </Box>
                  }
                  at={changes[0]?.at}
                  units={unitsOf(
                    changes,
                    (unit) =>
                      lastReleased.get(`${unit.spaceSlug}/${unit.unitSlug}`) ??
                      beforeFirst(changes)(unit),
                  )}
                  release={PENDING_RELEASE}
                  open={openGroups.has(`${PENDING}:${spaceSlug}`)}
                  onToggle={toggleGroup(`${PENDING}:${spaceSlug}`)}
                  ctx={ctx}
                >
                  <ChangeRows changes={changes} ctx={ctx} release={PENDING_RELEASE} />
                </Group>
              ))}
              {outside.map(({ spaceSlug, changes }) => (
                <Group
                  key={spaceSlug}
                  variant={variantOf(spaceSlug)}
                  title={
                    <Box component='span' sx={{ fontWeight: 400, color: t.fgMuted }}>
                      A base, which is not released
                    </Box>
                  }
                  at={changes[0]?.at}
                  units={unitsOf(changes, () => undefined)}
                  open={openGroups.has(`${OUTSIDE}:${spaceSlug}`)}
                  onToggle={toggleGroup(`${OUTSIDE}:${spaceSlug}`)}
                  ctx={ctx}
                >
                  <ChangeRows changes={changes} ctx={ctx} />
                </Group>
              ))}
              {releases.map((release) => {
                const key = release.Release?.ReleaseID ?? '';
                return (
                  <ReleaseGroup
                    key={key}
                    release={release}
                    open={openGroups.has(key)}
                    onToggle={toggleGroup(key)}
                    ctx={ctx}
                    spaceSlugById={spaceSlugById}
                    extra={extraOf.get(key) ?? NO_EXTRA}
                  />
                );
              })}
              {(revisions.length >= REVISION_LIMIT || releases.length >= RELEASE_LIMIT) && (
                <Note>
                  The latest {RELEASE_LIMIT} Releases are shown, and what is not released from
                  the latest {REVISION_LIMIT} Revisions.
                </Note>
              )}
            </>
          )}
        </Box>
      )}
    </Box>
  );
};

/** The mark of changes waiting for a Release. */
const PendingDot = () => (
  <Box
    aria-hidden
    sx={{ flex: '0 0 8px', width: 8, height: 8, borderRadius: '50%', background: t.attention }}
  />
);

const Note = ({ children, tone }: { children: ReactNode; tone?: 'error' }) => (
  <Box
    sx={{
      px: '12px',
      py: '6px',
      fontSize: 12,
      color: tone === 'error' ? t.danger : t.fgSubtle,
    }}
  >
    {children}
  </Box>
);
