// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * A Unit's configuration as text, with what ConfigHub knows about each line drawn on it: what
 * changed since an earlier Revision, which change set each value, where a value came from when
 * that is another Unit, and which values are guarded. Read only.
 */
import {
  type ReactNode,
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { useActiveChange } from '@/components/change-panel/ActiveChangeProvider';
import { useChangeSetLock } from '@/components/change-set-lock/useChangeSetLock';
import { guardedChanges, withheldSummary } from '@/components/guarded-write/guardedWrite';
import { useGuardedWrite } from '@/components/guarded-write/useGuardedWrite';
import { useLeaveGuard } from '@/components/trail/LeaveGuard';
import { useAppDispatch } from '@/hooks/useApp';
import { useEditableUnitData, useRevisionData, useUploadUnitData } from '@/hooks/useUnitData';
import { unitBlameHref, unitConfigHref } from '@/pages/unit-detail/unitDetailHrefs';
import { setAlert } from '@/state/slices/alert';
import {
  clearanceCovering,
  guardText,
  nonMergeClearanceParam,
  unitHasGuards,
  withheldGuards,
} from '@/utility/clearance-functions';
import { formatRelative } from '@/utility/date-format';
import { getApiErrorMessage } from '@/utility/error-functions';
import { guardOnLineText } from '@/utility/guard-line-functions';
import {
  type BlameField,
  type BlameOrigin,
  type WithheldGuard,
  useGetUnitBlameQuery,
  useGetUnitQuery,
  useListAllReleasesQuery,
  useListExtendedRevisionsQuery,
  useUpdateUnitMutation,
} from '@confighub/rtk-query';
import BoltIcon from '@mui/icons-material/Bolt';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import LinkIcon from '@mui/icons-material/Link';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import Box from '@mui/material/Box';

import { componentTheme as t } from '../apps/componentTheme';
import { FieldConflicts, FieldGuards } from './FieldActions';
import {
  type DocResource,
  type GuardChange,
  buildDocModel,
  docChanges,
  docRows,
  guardChanges,
  guardSignature,
  localOrigin,
  placeFields,
  primaryField,
  readablePath,
  tokenizeLine,
  upstreamOrigin,
} from './docModel';
import { applyEdits, editKind, lockingGuards, valueText, yamlProblem } from './editing';
import { excerpt } from './excerpt';
import { type UnitActionContext, hasGuardSection } from './fieldActionRules';
import { type ColumnsSelection, columnsHref } from './hrefs';
import { diffLines } from './lineDiff';
import { useRefetchAfterWrite } from './useRefetchAfterWrite';

const LINE_HEIGHT = 20;
const ADDED_GROUND = 'rgba(22,163,74,0.09)';
const REMOVED_GROUND = 'rgba(220,38,38,0.07)';
const SELECTED_GROUND = 'rgba(234,179,8,0.16)';
const FOUND_GROUND = 'rgba(234,179,8,0.45)';

export interface DocumentViewProps {
  spaceId: string;
  unitId: string;
  spaceSlug: string;
  unitSlug: string;
  /** Whether the Unit has an upstream, whose upgrades can write over what is edited here. */
  hasUpstream: boolean;
  /** The page's selection, which the document's own links keep. */
  selection: ColumnsSelection;
  /** The address of a Unit in this browser, or undefined for one that is in no Component. */
  unitHref: (unit: {
    spaceSlug: string;
    unitSlug: string;
    path?: string;
    pathResource?: string;
  }) => string | undefined;
  onResources: (resources: DocResource[]) => void;
}

/** How many fields with a held-back change are named before the rest are counted. */
const SHOWN_CONFLICTS = 4;

/** A quiet line under the header, about the Unit as a whole. */
const stripSx = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '4px 10px',
  px: '14px',
  py: '5px',
  fontFamily: t.fontSans,
  fontSize: 12,
  color: t.fgMuted,
  background: t.bgSubtle,
  borderBottom: `1px solid ${t.borderMuted}`,
};

const toggleSx = (on: boolean) => ({
  all: 'unset' as const,
  boxSizing: 'border-box' as const,
  display: 'inline-flex',
  flex: '0 0 auto',
  alignItems: 'center',
  gap: '6px',
  height: 26,
  px: '10px',
  borderRadius: `${t.radiusSm}px`,
  border: `1px solid ${on ? t.borderEdge : t.borderDefault}`,
  background: on ? t.bgInset : t.bgDefault,
  color: on ? t.fgDefault : t.fgMuted,
  fontFamily: t.fontSans,
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  '&:hover': { background: t.bgInset, color: t.fgDefault },
  '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}` },
  '&:disabled': { opacity: 0.45, cursor: 'default' },
});

const Key = ({ children }: { children: string }) => (
  <Box
    component='kbd'
    sx={{ fontFamily: t.fontMono, fontSize: 10, color: t.fgSubtle, fontWeight: 500 }}
  >
    {children}
  </Box>
);

/** A place a source link was followed from: a Unit, and the field whose source was followed. */
interface FollowedHop {
  label: string;
  field: string;
  href: string;
}

interface FollowState {
  followed: FollowedHop[];
}

/** The hops a navigation carries, read from what the router kept with the address. */
function readFollowed(state: unknown): FollowedHop[] {
  const followed = (state as Partial<FollowState> | null)?.followed;
  if (!Array.isArray(followed)) return [];
  return followed.filter(
    (hop): hop is FollowedHop =>
      typeof hop?.label === 'string' &&
      typeof hop?.href === 'string' &&
      typeof hop?.field === 'string',
  );
}

/** What a link to a field's source carries, so the page it opens can show the way back. */
const FollowContext = createContext<(field: BlameField) => FollowState | undefined>(
  () => undefined,
);

const fieldResource = (field: BlameField): string =>
  `${field.ResourceType ?? ''}/${field.ResourceNameWithoutScope ?? ''}`;

export const DocumentView = memo(
  ({
    spaceId,
    unitId,
    spaceSlug,
    unitSlug,
    hasUpstream,
    selection,
    unitHref,
    onResources,
  }: DocumentViewProps) => {
    const navigate = useNavigate();
    const location = useLocation();
    const followed = useMemo(() => readFollowed(location.state), [location.state]);
    const followFrom = useCallback(
      (field: BlameField): FollowState => ({
        followed: [
          ...followed,
          {
            label: `${spaceSlug}/${unitSlug}`,
            field:
              readablePath(field.Path ?? '')
                .split('.')
                .pop() ?? '',
            // Back lands on the field that was left.
            href: columnsHref({
              ...selection,
              path: field.Path || undefined,
              pathResource: field.Path ? fieldResource(field) : undefined,
            }),
          },
        ],
      }),
      [followed, spaceSlug, unitSlug, selection],
    );
    const [showBlame, setShowBlame] = useState(false);
    // Whether the comparison is drawn in full, old lines beside new; unset, it follows the
    // Revision shown.
    const [chosenChanges, setChosenChanges] = useState<boolean>();
    // The Revision shown, as its place in the list, newest first: 0 is the current one.
    // Unset, it is the Revision the address names.
    const [chosenIndex, setShownIndex] = useState<number>();
    // The Revision compared with, by the same count; unset, the one before the Revision shown.
    const [chosenBack, setBack] = useState<number>();
    // A new Revision in the address is a new request, which a step made before it does not outlive.
    const asked = `${selection.rev ?? ''}:${selection.since ?? ''}`;
    const [askedRev, setAskedRev] = useState(asked);
    if (askedRev !== asked) {
      setAskedRev(asked);
      setShownIndex(undefined);
      setChosenChanges(undefined);
      setBack(undefined);
    }

    const {
      data: headText,
      etag,
      isLoaded,
      error: textError,
    } = useEditableUnitData(spaceId, unitId);
    const blame = useGetUnitBlameQuery({ spaceId, unitId });
    const revisionsQuery = useListExtendedRevisionsQuery({ spaceId, unitId });
    // When the last write from here finished.
    const [writtenAt, setWrittenAt] = useState<number>();
    useRefetchAfterWrite(blame, writtenAt);
    useRefetchAfterWrite(revisionsQuery, writtenAt);

    const revisions = useMemo(
      () =>
        (revisionsQuery.currentData ?? [])
          .flatMap((r) => (r.Revision ? [r.Revision] : []))
          .sort((a, b) => (b.RevisionNum ?? 0) - (a.RevisionNum ?? 0)),
      [revisionsQuery.currentData],
    );
    const askedIndex = selection.rev
      ? revisions.findIndex((r) => r.RevisionNum === selection.rev)
      : -1;
    const shownIndex = chosenIndex ?? Math.max(askedIndex, 0);
    const shownAt = Math.min(shownIndex, Math.max(revisions.length - 1, 0));
    const atHead = shownAt === 0;
    const shown = revisions[shownAt];
    // On an earlier Revision the question is what that Revision did, so the comparison opens.
    // So does one the address asked for by number, the current one included.
    const showRemoved = chosenChanges ?? (!atHead || !!selection.rev);
    const oldest = revisions.length - 1;
    // Until the person steps, compare with the newest earlier Revision whose configuration or
    // guards differ: one that changed only labels has nothing to show.
    const back = useMemo(() => {
      if (chosenBack !== undefined && chosenBack > shownAt)
        return Math.min(chosenBack, oldest);
      const askedBack = selection.since
        ? revisions.findIndex((r) => r.RevisionNum === selection.since)
        : -1;
      if (chosenIndex === undefined && askedBack > shownAt) return askedBack;
      const shownGuards = guardSignature(shown?.PathAnnotations);
      const differs = revisions.findIndex(
        (r, i) =>
          i > shownAt &&
          (r.DataHash !== shown?.DataHash ||
            guardSignature(r.PathAnnotations) !== shownGuards),
      );
      return differs > 0 ? differs : shownAt + 1;
    }, [chosenBack, chosenIndex, selection.since, revisions, shown, shownAt, oldest]);
    const canCompare = shownAt < oldest;
    const base = canCompare ? revisions[Math.min(back, oldest)] : undefined;
    const baseData = useRevisionData(spaceId, unitId, base?.RevisionID);
    const older = base && !baseData.isFetching && !baseData.error ? baseData.data : undefined;

    // An earlier Revision's text is fetched when it is stepped to; until it arrives the text
    // already on the page stays, so a step does not blank the document.
    const shownData = useRevisionData(spaceId, unitId, atHead ? undefined : shown?.RevisionID);
    const shownReady = atHead || (!shownData.isFetching && !shownData.error);
    const [heldText, setHeldText] = useState<string>();
    const arrived = atHead ? headText : shownData.data;
    if (shownReady && isLoaded && heldText !== arrived) setHeldText(arrived);
    const text = shownReady ? arrived : (heldText ?? headText);
    const stepShown = useCallback(
      (index: number) => {
        setShownIndex(Math.max(0, Math.min(index, oldest)));
        setBack(undefined);
      },
      [oldest],
    );

    const model = useMemo(() => buildDocModel(text), [text]);

    // The newest Revision a Release bundled: what the Targets have of this Unit.
    const releasedAt = revisions.findIndex((r) => Object.keys(r.Releases ?? {}).length > 0);
    const released = releasedAt >= 0 ? revisions[releasedAt] : undefined;
    // On an earlier Revision newer than that one, what differs from it has not been released.
    // The current Revision has this from the server, field by field.
    const pendingEarlier = !atHead && shownReady && releasedAt > shownAt;
    const releasedData = useRevisionData(
      spaceId,
      unitId,
      pendingEarlier ? released?.RevisionID : undefined,
    );
    const releasedText =
      pendingEarlier && !releasedData.isFetching && !releasedData.error && releasedData.data
        ? releasedData.data
        : undefined;
    const unreleasedLines = useMemo(
      () =>
        releasedText === undefined || model.plain
          ? undefined
          : docChanges(model, releasedText)?.added,
      [model, releasedText],
    );
    const releasesQuery = useListAllReleasesQuery(
      {
        where: `SpaceID = '${spaceId}'`,
        orderBy: 'DESC:CreatedAt',
        // Every Release, where the default is each Space's latest only.
        distinctOn: 'Off',
        limit: 100,
      },
      { skip: releasedAt < 0 },
    );
    // What Releases have to do with the Revision shown; nothing for a Unit never released.
    const releaseNote = useMemo(() => {
      if (!shown || releasedAt < 0) return undefined;
      const numById = new Map<string, number>();
      for (const entry of releasesQuery.currentData ?? []) {
        if (entry.Release?.ReleaseID && entry.Release.ReleaseNum)
          numById.set(entry.Release.ReleaseID, entry.Release.ReleaseNum);
      }
      const numsOf = (revision: (typeof revisions)[number]) =>
        Object.keys(revision.Releases ?? {})
          .flatMap((id) => numById.get(id) ?? [])
          .sort((a, b) => a - b);
      if (Object.keys(shown.Releases ?? {}).length > 0) {
        const nums = numsOf(shown);
        return {
          pending: false,
          text:
            nums.length === 0
              ? 'released'
              : nums.length === 1
                ? `Release ${nums[0]}`
                : `Releases ${nums[0]} to ${nums[nums.length - 1]}`,
        };
      }
      if (shownAt < releasedAt) return { pending: true, text: 'unreleased' };
      // Between two released Revisions, or before the first: the next Release took a later one.
      const next = revisions
        .slice(0, shownAt)
        .reverse()
        .find((r) => Object.keys(r.Releases ?? {}).length > 0);
      const nextNum = next ? numsOf(next)[0] : undefined;
      return {
        pending: false,
        text:
          nextNum === undefined
            ? 'never released'
            : `never released · superseded by Release ${nextNum}`,
      };
    }, [shown, shownAt, releasedAt, revisions, releasesQuery.currentData]);
    useEffect(() => {
      if (isLoaded) onResources(model.resources);
    }, [isLoaded, model, onResources]);

    const lineFields = useMemo(
      // What is recorded about each field is about the current Revision's values.
      () => placeFields(model, atHead ? (blame.currentData?.Fields ?? []) : []),
      [model, blame.currentData, atHead],
    );
    const changes = useMemo(
      () => (older === undefined || model.plain ? undefined : docChanges(model, older)),
      [model, older],
    );

    // Guards the Revision shown has and the one compared with does not, or the other way round.
    const guardDiff = useMemo(
      () =>
        base && shown && !model.plain
          ? guardChanges(text, shown.PathAnnotations, base.PathAnnotations)
          : new Map<number, GuardChange[]>(),
      [base, shown, model.plain, text],
    );

    // The Unit most of the values were merged from: said once in the header, and not on each line.
    const inherited = useMemo(() => {
      const fields = blame.currentData?.Fields ?? [];
      const counts = new Map<string, { origin: BlameOrigin; count: number }>();
      for (const field of fields) {
        const origin = mergedFrom(field);
        if (!origin?.UnitID) continue;
        const entry = counts.get(origin.UnitID);
        if (entry) entry.count++;
        else counts.set(origin.UnitID, { origin, count: 1 });
      }
      const top = [...counts.values()].sort((a, b) => b.count - a.count)[0];
      return top && top.count * 2 > fields.length ? top.origin : undefined;
    }, [blame.currentData]);
    // A Unit that was never released has the mark on every line, where it tells nothing apart.
    const quietUnreleased = useMemo(() => {
      const fields = blame.currentData?.Fields ?? [];
      return fields.length > 0 && fields.every((field) => field.Flags?.includes('Unreleased'));
    }, [blame.currentData]);
    const inheritedHref = inherited
      ? unitHref({ spaceSlug: inherited.SpaceSlug ?? '', unitSlug: inherited.UnitSlug ?? '' })
      : undefined;

    const resource = model.resources.find((r) => r.key === selection.resource);
    const rows = useMemo(() => {
      const all = docRows(model, changes, older, showRemoved);
      if (!resource) return all;
      return all.filter((row) => {
        const line = row.kind === 'line' ? row.line : row.before;
        return line >= resource.firstLine && line <= resource.lastLine;
      });
    }, [model, changes, older, showRemoved, resource]);

    // What narrows the document to excerpts: text to find, or only what changed.
    const [query, setQuery] = useState('');
    const find = query.trim().toLowerCase();
    const findRef = useRef<HTMLInputElement>(null);
    const [chosenOnlyChanges, setChosenOnlyChanges] = useState<boolean>();
    // A document opened at a Revision is opened for what that Revision did.
    const onlyChanges = showRemoved && (chosenOnlyChanges ?? !!selection.rev);
    const [openedGaps, setOpenedGaps] = useState<ReadonlySet<number>>(new Set());
    const narrowedBy = find ? `find:${find}` : onlyChanges ? 'changes' : '';
    const [gapsFor, setGapsFor] = useState(narrowedBy);
    if (gapsFor !== narrowedBy) {
      setGapsFor(narrowedBy);
      setOpenedGaps(new Set());
    }
    const items = useMemo(() => {
      if (!find && !onlyChanges) return rows.map((row) => ({ kind: 'row' as const, row }));
      return excerpt(
        rows,
        find
          ? (row) => row.text.toLowerCase().includes(find)
          : (row) =>
              row.kind === 'removed' || row.change === 'added' || guardDiff.has(row.line),
        { context: find ? 0 : 3, textOf: (row) => row.text, opened: openedGaps },
      );
    }, [rows, find, onlyChanges, openedGaps, guardDiff]);
    const found = useMemo(
      () => (find ? rows.filter((row) => row.text.toLowerCase().includes(find)).length : 0),
      [rows, find],
    );

    // The line the address names, by its path and resource.
    const selectedLine = useMemo(() => {
      if (!selection.path) return undefined;
      for (const [line, fields] of lineFields) {
        if (
          fields.some(
            (f) =>
              f.Path === selection.path &&
              (!selection.pathResource || fieldResource(f) === selection.pathResource),
          )
        ) {
          return line;
        }
      }
      return undefined;
    }, [lineFields, selection.path, selection.pathResource]);
    // A field the Unit does not have is on no line, and is still opened when a conflict names it.
    const selectedField = selectedLine
      ? lineFields.get(selectedLine)?.find((f) => f.Path === selection.path)
      : atHead && selection.path
        ? blame.currentData?.Fields?.find(
            (f) =>
              f.Path === selection.path &&
              (f.Conflicts?.length ?? 0) > 0 &&
              (!selection.pathResource || fieldResource(f) === selection.pathResource),
          )
        : undefined;
    const conflicted = useMemo(
      () => (blame.currentData?.Fields ?? []).filter((f) => (f.Conflicts?.length ?? 0) > 0),
      [blame.currentData],
    );

    // The Unit as it is now: its guards, and the ChangeSet that may be open on it.
    const unitQuery = useGetUnitQuery({ spaceId, unitId });
    useRefetchAfterWrite(unitQuery, writtenAt);
    const unitRead = unitQuery.currentData?.Unit;
    const heldBy = unitRead?.ChangeSetID;
    // A ChangeSet locks its Units: a write has to name it, and becomes part of it. It is named
    // once the person says so, here or by having it as their active change.
    const lock = useChangeSetLock(
      useMemo(() => [{ unitId, changeSetId: heldBy }], [unitId, heldBy]),
    );
    const activeChange = useActiveChange();
    const inActiveChange = !!heldBy && activeChange?.ref?.id === heldBy;
    const changeSetId = inActiveChange ? heldBy : lock.changeSetFor(unitId);
    const locked = !!heldBy && !changeSetId;

    // Edits are made on the current Revision, a value at a time, and saved together.
    const canEdit = atHead && isLoaded && !model.plain;
    const [edits, setEdits] = useState<ReadonlyMap<number, string>>(new Map());
    const [editingLine, setEditingLine] = useState<number>();
    const [unlocked, setUnlocked] = useState<ReadonlySet<number>>(new Set());
    const [description, setDescription] = useState('');
    // Whether the edited values are guarded, so that an upgrade from the upstream leaves them.
    const [keepOnMerge, setKeepOnMerge] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState('');
    // The whole configuration as typed text, while it is edited that way instead of by value.
    const [freeText, setFreeText] = useState<string>();
    // Guards a dry run found in the way, which saving again clears the write for.
    const [guardsInTheWay, setGuardsInTheWay] = useState<WithheldGuard[]>([]);
    const headLines = useMemo(() => headText.split('\n'), [headText]);
    const stage = useCallback(
      (line: number, value: string | undefined) => {
        setEditingLine(undefined);
        setSaveError('');
        setEdits((prev) => {
          const next = new Map(prev);
          if (value === undefined || value === valueText(headLines[line - 1] ?? ''))
            next.delete(line);
          else next.set(line, value);
          return next;
        });
      },
      [headLines],
    );
    const unlock = useCallback(
      (line: number) => setUnlocked((prev) => new Set(prev).add(line)),
      [],
    );
    // Whether E opens the selected line: a value of its own, with no guard still locking it.
    const selectedEditable =
      !!selectedLine &&
      editKind(selectedField, tokenizeLine(headLines[selectedLine - 1] ?? '')) === 'value' &&
      (lockingGuards(selectedField).length === 0 || unlocked.has(selectedLine));
    const edited = useMemo(
      () => freeText ?? applyEdits(headText, edits),
      [freeText, headText, edits],
    );
    const dirty = freeText !== undefined ? freeText !== headText : edits.size > 0;
    // Typed text can change what a Link or a Trigger writes, which the next resolve writes back.
    const overwritten = useMemo(() => {
      if (freeText === undefined || freeText === headText) return [];
      const ops = diffLines(headLines, freeText.split('\n'));
      const paths = new Set<string>();
      for (const op of ops ?? []) {
        if (op.kind !== 'removed') continue;
        for (const field of lineFields.get(op.oldIndex + 1) ?? []) {
          const flags = field.Flags ?? [];
          if (field.Path && (flags.includes('SetByLink') || flags.includes('SetByTrigger')))
            paths.add(readablePath(field.Path));
        }
      }
      return [...paths];
    }, [freeText, headText, headLines, lineFields]);
    const editProblem = useMemo(
      () => (dirty ? yamlProblem(edited) : undefined),
      [dirty, edited],
    );
    useLeaveGuard(dirty);
    const actionContext: UnitActionContext = {
      spaceId,
      unitId,
      hasUpstream,
      annotations: unitRead ? (unitRead.PathAnnotations ?? []) : undefined,
      changeSetId,
      blocked: dirty
        ? 'Save or discard your edits first'
        : locked
          ? 'This Unit is in a ChangeSet: confirm above that your changes join it'
          : undefined,
    };

    // Restoring an earlier Revision makes a new one with its configuration and guards.
    const dispatch = useAppDispatch();
    const guardedRestore = useGuardedWrite('Restore');
    const [updateUnit] = useUpdateUnitMutation();
    const [previewUpdateUnit] = useUpdateUnitMutation();
    const [askRestore, setAskRestore] = useState<number>();
    const [restoreError, setRestoreError] = useState('');
    const restore = async (revisionId: string, revisionNum: number) => {
      if (!unitRead) return;
      setRestoreError('');
      try {
        const result = await guardedRestore.start({
          guarded: unitHasGuards(unitRead.PathAnnotations),
          run: async ({ dryRun, clearance }) => {
            const response = await (dryRun ? previewUpdateUnit : updateUnit)({
              spaceId,
              unitId,
              unit: {
                ...unitRead,
                LastChangeDescription: `Restore Revision ${revisionNum}`,
              },
              revisionId,
              dryRun: dryRun || undefined,
              clearance: nonMergeClearanceParam(undefined, clearance),
              changeSetId,
            }).unwrap();
            return guardedChanges(response.Conflicts, unitSlug, { spaceId, unitId });
          },
        });
        if (result.status === 'cancelled') return;
        setWrittenAt(Date.now());
        setAskRestore(undefined);
        dispatch(
          setAlert({
            isOpen: true,
            type: result.withheld.length > 0 ? 'warning' : 'success',
            message: `Revision ${revisionNum} restored${
              result.withheld.length > 0 ? `. ${withheldSummary(result.withheld)}.` : ''
            }`,
          }),
        );
        // Back on the current Revision, which is the one just made.
        setShownIndex(undefined);
        setBack(undefined);
        navigate(columnsHref({ ...selection, rev: undefined, since: undefined }));
      } catch (error) {
        setRestoreError(`Not restored. ${getApiErrorMessage(error)}`);
      }
    };
    const [upload] = useUploadUnitData();
    // Dry runs have their own instance, so that one's result is never read as the write's.
    const [previewUpload] = useUploadUnitData();
    const discardEdits = () => {
      setEdits(new Map());
      setEditingLine(undefined);
      setFreeText(undefined);
      setGuardsInTheWay([]);
      setSaveError('');
    };
    // The text starts from the values already edited, which it then holds.
    const editAsText = () => {
      setFreeText(edited);
      setEdits(new Map());
      setEditingLine(undefined);
    };
    const saveEdits = async (pastGuards = false) => {
      setSaving(true);
      setSaveError('');
      // What the person unlocked is what the write is cleared for, and no more.
      const acknowledged = clearanceCovering([
        ...[...edits.keys()]
          .filter((line) => unlocked.has(line))
          .flatMap((line) => lockingGuards(primaryField(lineFields.get(line)))),
        ...(pastGuards ? guardsInTheWay : []),
      ]);
      const request = {
        spaceId,
        unitId,
        body: edited,
        lastChangeDescription: description.trim() || undefined,
        'If-Match': etag || undefined,
        clearance: nonMergeClearanceParam(undefined, acknowledged),
        // Recorded on the paths this write changes, and on no others.
        guards:
          hasUpstream && keepOnMerge ? JSON.stringify({ Override: 'Upstream' }) : undefined,
        changeSetId,
      };
      try {
        // A guard does not refuse a write: the write lands without the guarded value. A dry run
        // finds that first, so that nothing is saved in part.
        const dry = await previewUpload({ ...request, dryRun: true }).unwrap();
        const withheld = dry.Conflicts ?? [];
        if (withheld.length > 0) {
          const guards = withheldGuards(withheld).map(guardText).join(', ');
          setSaveError(
            `Not saved. ${withheld.length === 1 ? 'One edit is' : `${withheld.length} edits are`} held by a guard${guards ? ` (${guards})` : ''}: ${withheld
              .map((conflict) => readablePath(conflict.Path ?? ''))
              .join(', ')}.`,
          );
          // Typed text has no line to unlock, so the guards found are offered to save past.
          setGuardsInTheWay(freeText !== undefined ? withheldGuards(withheld) : []);
          return;
        }
        await upload(request).unwrap();
        setWrittenAt(Date.now());
        setFreeText(undefined);
        setGuardsInTheWay([]);
        setEdits(new Map());
        setUnlocked(new Set());
        setDescription('');
        setKeepOnMerge(true);
      } catch (error) {
        setSaveError(
          typeof error === 'object' && error && 'status' in error && error.status === 409
            ? 'Not saved. The configuration changed after it was loaded: discard the edits to see it, then make them again.'
            : `Not saved. ${getApiErrorMessage(error)}`,
        );
      } finally {
        setSaving(false);
      }
    };

    const scrollerRef = useRef<HTMLDivElement>(null);
    const scrolledFor = useRef('');
    useEffect(() => {
      const target = `${unitId}:${selection.path ?? ''}:${selection.pathResource ?? ''}`;
      if (!selectedLine || scrolledFor.current === target) return;
      scrolledFor.current = target;
      scrollerRef.current
        ?.querySelector(`[data-line="${selectedLine}"]`)
        ?.scrollIntoView({ block: 'center' });
    }, [selectedLine, unitId, selection.path, selection.pathResource]);

    const selectLine = useCallback(
      (field: BlameField | undefined) => {
        navigate(
          columnsHref({
            ...selection,
            path: field?.Path || undefined,
            pathResource: field?.Path ? fieldResource(field) : undefined,
          }),
          { replace: true, state: location.state },
        );
      },
      [navigate, selection, location.state],
    );

    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        const el = e.target as HTMLElement | null;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))
          return;
        if (e.key === '/') findRef.current?.focus();
        else if (e.key === 'b') setShowBlame((v) => !v);
        else if (e.key === 'd' && canCompare) setChosenChanges(!showRemoved);
        else if (e.key === '[') stepShown(shownAt + 1);
        else if (e.key === ']') stepShown(shownAt - 1);
        else if (
          e.key === 'e' &&
          canEdit &&
          freeText === undefined &&
          selectedLine &&
          selectedEditable
        )
          setEditingLine(selectedLine);
        else if (e.key === 'Escape' && selection.path) selectLine(undefined);
        else return;
        e.preventDefault();
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [
      canCompare,
      showRemoved,
      shownAt,
      stepShown,
      selection.path,
      selectLine,
      canEdit,
      freeText,
      selectedLine,
      selectedEditable,
    ]);

    // The first line of each run of lines the same Revision set, which carries the run's label.
    const blameRunStarts = useMemo(() => {
      const starts = new Set<number>();
      let previous: number | undefined;
      for (const row of rows) {
        if (row.kind !== 'line') continue;
        const origin = localOrigin(primaryField(lineFields.get(row.line)));
        if (!origin) continue;
        if (origin.RevisionNum !== previous) starts.add(row.line);
        previous = origin.RevisionNum;
      }
      return starts;
    }, [rows, lineFields]);

    if (!isLoaded) {
      return (
        <Note>
          {textError ? 'Could not load the configuration.' : 'Loading configuration…'}
        </Note>
      );
    }

    // Whether the comparison is drawn: it is asked for and there is a Revision to compare with.
    const comparing = showRemoved && !!base;
    const addedCount = changes ? [...changes.added].length : 0;
    const wholeUnitHref = columnsHref({ ...selection, resource: undefined, path: undefined });

    return (
      <FollowContext.Provider value={followFrom}>
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            background: t.bgDefault,
          }}
        >
          {/* Two rows that never wrap: what is shown, then the controls, each in a fixed place. */}
          <Box
            sx={{
              flex: '0 0 auto',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              px: '14px',
              fontFamily: t.fontSans,
              fontSize: 13,
              whiteSpace: 'nowrap',
              pt: '6px',
              pb: '2px',
              minHeight: 30,
            }}
          >
            <Box
              title={`${spaceSlug}/${unitSlug}`}
              sx={{
                flex: '0 1 auto',
                minWidth: 60,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                fontWeight: 700,
                color: t.fgDefault,
              }}
              data-testid='document-title'
            >
              {spaceSlug}/{unitSlug}
            </Box>
            {resource && (
              <Box
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  color: t.fgMuted,
                }}
              >
                <ChevronRightIcon sx={{ fontSize: 14, color: t.borderEdge }} />
                {resource.kind} {resource.name}
                <Box
                  component={Link}
                  to={wholeUnitHref}
                  state={location.state}
                  aria-label='Show the whole Unit'
                  sx={{
                    display: 'flex',
                    color: t.fgSubtle,
                    '&:hover': { color: t.fgDefault },
                  }}
                >
                  <CloseIcon sx={{ fontSize: 14 }} />
                </Box>
              </Box>
            )}
            {shown && (
              <Box
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '2px',
                  color: atHead ? t.fgMuted : t.fgDefault,
                  fontSize: 12,
                  fontWeight: atHead ? 500 : 700,
                }}
              >
                <Box
                  component='button'
                  type='button'
                  aria-label='Show the Revision before'
                  disabled={shownAt >= oldest}
                  onClick={() => stepShown(shownAt + 1)}
                  sx={{ ...toggleSx(false), px: '3px', border: 'none' }}
                  data-testid='document-revision-older'
                >
                  <ChevronLeftIcon sx={{ fontSize: 16 }} />
                </Box>
                <Box data-testid='document-revision' sx={{ whiteSpace: 'nowrap' }}>
                  Revision {shown.RevisionNum}
                  {atHead ? ' · current' : ''}
                  {shown.CreatedAt ? ` · ${formatRelative(shown.CreatedAt)}` : ''}
                  {releaseNote && (
                    <Box
                      component='span'
                      data-testid='document-revision-release'
                      sx={{
                        fontWeight: 500,
                        color: releaseNote.pending ? t.attention : t.fgMuted,
                      }}
                    >
                      {' · '}
                      {releaseNote.text}
                    </Box>
                  )}
                </Box>
                <Box
                  component='button'
                  type='button'
                  aria-label='Show the Revision after'
                  disabled={atHead}
                  onClick={() => stepShown(shownAt - 1)}
                  sx={{ ...toggleSx(false), px: '3px', border: 'none' }}
                  data-testid='document-revision-newer'
                >
                  <ChevronRightIcon sx={{ fontSize: 16 }} />
                </Box>
                <Key>[ ]</Key>
              </Box>
            )}
            {canCompare && base && (
              <Box
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '2px',
                  color: t.fgMuted,
                  fontSize: 12,
                }}
              >
                <Box
                  component='button'
                  type='button'
                  aria-label='Compare with an older Revision'
                  disabled={back >= oldest}
                  onClick={() => setBack(Math.min(back + 1, oldest))}
                  sx={{ ...toggleSx(false), px: '3px', border: 'none' }}
                >
                  <ChevronLeftIcon sx={{ fontSize: 16 }} />
                </Box>
                <Box data-testid='document-compare' sx={{ whiteSpace: 'nowrap' }}>
                  since Revision {base.RevisionNum}
                  {changes &&
                    !(guardDiff.size > 0 && addedCount + changes.removedCount === 0) && (
                      <Box
                        component='span'
                        sx={{ ml: '6px', fontFamily: t.fontMono, fontSize: 11 }}
                      >
                        <Box component='span' sx={{ color: t.success }}>
                          +{addedCount}
                        </Box>{' '}
                        <Box component='span' sx={{ color: t.danger }}>
                          −{changes.removedCount}
                        </Box>
                      </Box>
                    )}
                  {guardDiff.size > 0 && (
                    <Box
                      component='span'
                      data-testid='document-guards-changed'
                      sx={{ ml: '8px', color: t.heldInk, fontWeight: 600 }}
                    >
                      {addedCount === 0 && changes?.removedCount === 0
                        ? 'only guards changed'
                        : guardDiff.size === 1
                          ? '1 guard changed'
                          : `${guardDiff.size} guards changed`}
                    </Box>
                  )}
                </Box>
                <Box
                  component='button'
                  type='button'
                  aria-label='Compare with a newer Revision'
                  disabled={back <= shownAt + 1}
                  onClick={() => setBack(Math.max(back - 1, shownAt + 1))}
                  sx={{ ...toggleSx(false), px: '3px', border: 'none' }}
                >
                  <ChevronRightIcon sx={{ fontSize: 16 }} />
                </Box>
              </Box>
            )}
            <Box sx={{ flex: 1 }} />
            {atHead && inherited && (
              <Box
                sx={{
                  flex: '0 1 auto',
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  fontSize: 12,
                  color: t.fgMuted,
                }}
                data-testid='document-inherits'
              >
                From{' '}
                {inheritedHref ? (
                  <Box component={Link} to={inheritedHref} sx={{ color: t.upgradeInk }}>
                    {inherited.SpaceSlug}/{inherited.UnitSlug}
                  </Box>
                ) : (
                  `${inherited.SpaceSlug}/${inherited.UnitSlug}`
                )}
                {' · '}
                <Box component='span' sx={{ fontWeight: 700, color: t.fgDefault }}>
                  bold
                </Box>{' '}
                is set here
              </Box>
            )}
          </Box>
          <Box
            sx={{
              flex: '0 0 auto',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              px: '14px',
              fontFamily: t.fontSans,
              fontSize: 13,
              whiteSpace: 'nowrap',
              pt: '2px',
              pb: '6px',
              overflowX: 'auto',
              borderBottom: `1px solid ${t.borderDefault}`,
            }}
          >
            <Box
              component='button'
              type='button'
              aria-pressed={comparing}
              disabled={!base}
              onClick={() => setChosenChanges(!showRemoved)}
              sx={toggleSx(comparing)}
              data-testid='document-toggle-changes'
            >
              Changes <Key>D</Key>
            </Box>
            <Box
              component='button'
              type='button'
              aria-pressed={comparing && onlyChanges}
              disabled={!comparing}
              onClick={() => setChosenOnlyChanges(!onlyChanges)}
              sx={toggleSx(comparing && onlyChanges)}
              data-testid='document-toggle-only-changes'
            >
              Only changes
            </Box>
            <Box
              component='button'
              type='button'
              aria-pressed={showBlame && atHead}
              disabled={!atHead}
              onClick={() => setShowBlame((v) => !v)}
              sx={toggleSx(showBlame && atHead)}
              data-testid='document-toggle-blame'
            >
              Blame <Key>B</Key>
            </Box>
            <Box
              component='button'
              type='button'
              aria-pressed={freeText !== undefined}
              disabled={!canEdit || freeText !== undefined}
              onClick={editAsText}
              sx={toggleSx(freeText !== undefined)}
              data-testid='document-edit-as-text'
            >
              Edit as text
            </Box>
            {freeText === undefined && (
              <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Box
                  component='input'
                  ref={findRef}
                  value={query}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setQuery(e.target.value)
                  }
                  onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                    if (e.key !== 'Escape') return;
                    setQuery('');
                    e.currentTarget.blur();
                    e.stopPropagation();
                  }}
                  placeholder='Find  /'
                  aria-label='Find in this configuration'
                  data-testid='document-find'
                  sx={{
                    width: 150,
                    height: 26,
                    px: '8px',
                    fontFamily: t.fontSans,
                    fontSize: 12,
                    border: `1px solid ${find ? t.accent : t.borderDefault}`,
                    borderRadius: `${t.radiusSm}px`,
                    background: t.bgDefault,
                    outline: 'none',
                    '&:focus': { borderColor: t.accent },
                  }}
                />
                {find && (
                  <Box sx={{ fontSize: 12, color: t.fgMuted }} data-testid='document-found'>
                    {found === 1 ? '1 line' : `${found} lines`}
                  </Box>
                )}
              </Box>
            )}
            <Box sx={{ flex: 1 }} />
            <Box
              component={Link}
              to={unitConfigHref(spaceId, unitId)}
              sx={{ fontSize: 12, color: t.fgMuted }}
            >
              Unit page
            </Box>
          </Box>
          {followed.length > 0 && (
            <Box
              data-testid='document-followed'
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '6px',
                px: '14px',
                py: '5px',
                fontFamily: t.fontSans,
                fontSize: 12,
                color: t.upgradeEmphasis,
                background: t.upgradeMuted,
                borderBottom: `1px solid ${t.upgradeEdge}`,
              }}
            >
              <Box
                component={Link}
                to={followed[followed.length - 1].href}
                state={{ followed: followed.slice(0, -1) }}
                data-testid='document-followed-back'
                sx={{ ...toggleSx(false), color: t.upgradeEmphasis, textDecoration: 'none' }}
              >
                <ChevronLeftIcon sx={{ fontSize: 16, ml: '-4px' }} /> Back
              </Box>
              {followed.map((hop, i) => (
                <Box
                  key={`${hop.href}-${i}`}
                  sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Box
                    component={Link}
                    to={hop.href}
                    state={{ followed: followed.slice(0, i) }}
                    sx={{ color: t.upgradeInk, overflowWrap: 'anywhere' }}
                  >
                    {hop.label}
                    {hop.field ? ` · ${hop.field}` : ''}
                  </Box>
                  <Box aria-hidden>→</Box>
                </Box>
              ))}
              <Box sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>
                {spaceSlug}/{unitSlug}
              </Box>
            </Box>
          )}
          {heldBy && (
            <Box data-testid='document-change-set' sx={stripSx}>
              {inActiveChange ? (
                'This Unit is in your active ChangeSet. Changes made here join it.'
              ) : (
                <>
                  <Box sx={{ overflowWrap: 'anywhere' }}>
                    This Unit is in{' '}
                    {lock.changeSets[0] && lock.changeSets[0].label !== heldBy ? (
                      <>
                        the ChangeSet <b>{lock.changeSets[0].label}</b>
                      </>
                    ) : (
                      'a ChangeSet'
                    )}
                    , which locks it.
                  </Box>
                  <Box
                    component='label'
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      cursor: 'pointer',
                    }}
                  >
                    <Box
                      component='input'
                      type='checkbox'
                      checked={lock.acknowledged.has(heldBy)}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                        lock.onToggle(heldBy, e.target.checked)
                      }
                      data-testid='document-change-set-join'
                      sx={{ m: 0, accentColor: t.accent }}
                    />
                    Add my changes to it
                  </Box>
                </>
              )}
            </Box>
          )}
          {atHead && conflicted.length > 0 && (
            <Box data-testid='document-conflicts' sx={stripSx}>
              <WarningAmberIcon sx={{ fontSize: 15, color: t.attention }} />
              <Box>
                {conflicted.length === 1
                  ? 'An upstream change was held back:'
                  : 'Upstream changes were held back:'}
              </Box>
              {conflicted.slice(0, SHOWN_CONFLICTS).map((f) => (
                <Box
                  key={`${fieldResource(f)}:${f.Path ?? ''}`}
                  component={Link}
                  // The resource as a whole has no line to open, so the Unit page shows it.
                  to={
                    f.Path
                      ? columnsHref({
                          ...selection,
                          rev: undefined,
                          since: undefined,
                          resource: undefined,
                          path: f.Path,
                          pathResource: fieldResource(f),
                        })
                      : unitBlameHref(spaceId, unitId, '')
                  }
                  title={`${f.ResourceNameWithoutScope ?? ''} ${readablePath(f.Path ?? '')}`}
                  data-testid='document-conflict-link'
                  sx={{ color: t.fgDefault, fontFamily: t.fontMono, fontSize: 11 }}
                >
                  {f.Path
                    ? readablePath(f.Path).split('.').slice(-2).join('.')
                    : f.ResourceNameWithoutScope}
                </Box>
              ))}
              {conflicted.length > SHOWN_CONFLICTS && (
                <Box
                  component={Link}
                  to={unitBlameHref(spaceId, unitId, '')}
                  sx={{ color: t.fgMuted }}
                >
                  and {conflicted.length - SHOWN_CONFLICTS} more
                </Box>
              )}
            </Box>
          )}
          {(dirty || freeText !== undefined) && (
            <Box
              data-testid='document-edits'
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '10px',
                px: '14px',
                py: '6px',
                fontFamily: t.fontSans,
                fontSize: 12,
                color: t.fgDefault,
                background: t.attentionMuted,
                borderBottom: `1px solid ${t.borderMuted}`,
              }}
            >
              <Box sx={{ fontWeight: 700 }}>
                {freeText !== undefined
                  ? dirty
                    ? 'Unsaved text edits'
                    : 'Editing as text'
                  : edits.size === 1
                    ? '1 unsaved edit'
                    : `${edits.size} unsaved edits`}
              </Box>
              <Box
                component='input'
                value={description}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                  setDescription(e.target.value)
                }
                placeholder='Describe the change'
                aria-label='Describe the change'
                data-testid='document-edits-description'
                sx={{
                  flex: '1 1 220px',
                  minWidth: 0,
                  height: 26,
                  px: '8px',
                  font: 'inherit',
                  border: `1px solid ${t.borderDefault}`,
                  borderRadius: `${t.radiusSm}px`,
                  background: t.bgDefault,
                }}
              />
              {hasUpstream && (
                <Box
                  component='label'
                  title='Guards the edited values, so an upgrade from the upstream does not overwrite them'
                  sx={{
                    flex: '0 0 auto',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    cursor: 'pointer',
                  }}
                >
                  <Box
                    component='input'
                    type='checkbox'
                    checked={keepOnMerge}
                    disabled={saving}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setKeepOnMerge(e.target.checked)
                    }
                    data-testid='document-edits-keep'
                    sx={{ m: 0, accentColor: t.accent }}
                  />
                  Keep on merge
                </Box>
              )}
              <Box
                component='button'
                type='button'
                disabled={saving || !!editProblem || !dirty || locked}
                title={
                  locked ? 'Confirm above that your changes join the ChangeSet' : undefined
                }
                onClick={() => void saveEdits()}
                data-testid='document-edits-save'
                sx={{
                  ...toggleSx(false),
                  fontWeight: 700,
                  color: '#fff',
                  background: t.accent,
                  borderColor: t.accent,
                  '&:disabled': { opacity: 0.55, cursor: 'default' },
                }}
              >
                {saving ? 'Saving…' : 'Save'}
              </Box>
              <Box
                component='button'
                type='button'
                disabled={saving}
                onClick={discardEdits}
                data-testid='document-edits-discard'
                sx={toggleSx(false)}
              >
                {dirty ? 'Discard' : 'Close'}
              </Box>
              {overwritten.length > 0 && (
                <Box
                  data-testid='document-edits-overwritten'
                  sx={{
                    flex: '1 0 100%',
                    color: t.attentionEmphasis,
                    overflowWrap: 'anywhere',
                  }}
                >
                  A Link or a Trigger sets {overwritten.join(', ')}. What you typed there is
                  written back over when it next runs; change it at its source to make it last.
                </Box>
              )}
              {guardsInTheWay.length > 0 && !editProblem && (
                <Box sx={{ flex: '1 0 100%' }}>
                  <Box
                    component='button'
                    type='button'
                    disabled={saving}
                    onClick={() => void saveEdits(true)}
                    data-testid='document-edits-save-past'
                    sx={toggleSx(false)}
                  >
                    Save past {guardsInTheWay.map(guardText).join(', ')}
                  </Box>
                </Box>
              )}
              {(editProblem || saveError) && (
                <Box
                  data-testid='document-edits-error'
                  sx={{ flex: '1 0 100%', color: t.danger, overflowWrap: 'anywhere' }}
                >
                  {editProblem ? `This would not be valid YAML: ${editProblem}` : saveError}
                </Box>
              )}
            </Box>
          )}
          {!atHead && shown && (
            <Box
              data-testid='document-earlier'
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '10px',
                px: '14px',
                py: '5px',
                fontFamily: t.fontSans,
                fontSize: 12,
                color: t.attentionEmphasis,
                background: t.attentionMuted,
                borderBottom: `1px solid ${t.borderMuted}`,
              }}
            >
              <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                An earlier Revision{shown.Description ? `: ${shown.Description}` : ''}. Sources
                and blame are shown on the current Revision only, and of the guards only those
                that changed.
              </Box>
              <Box
                component='button'
                type='button'
                onClick={() => stepShown(0)}
                sx={toggleSx(false)}
              >
                Back to current
              </Box>
              {/* The first Revision is the empty one every Unit starts with. */}
              {shown.RevisionID &&
                (shown.RevisionNum ?? 0) > 1 &&
                (askRestore === shown.RevisionNum ? (
                  <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    Make this the current configuration, as a new Revision?
                    <Box
                      component='button'
                      type='button'
                      disabled={guardedRestore.busy}
                      onClick={() =>
                        void restore(shown.RevisionID ?? '', shown.RevisionNum ?? 0)
                      }
                      data-testid='document-restore-confirm'
                      sx={toggleSx(true)}
                    >
                      {guardedRestore.busy ? 'Restoring…' : 'Restore'}
                    </Box>
                    <Box
                      component='button'
                      type='button'
                      disabled={guardedRestore.busy}
                      onClick={() => setAskRestore(undefined)}
                      sx={toggleSx(false)}
                    >
                      Cancel
                    </Box>
                  </Box>
                ) : (
                  <Box
                    component='button'
                    type='button'
                    disabled={!unitRead || !!actionContext.blocked}
                    title={actionContext.blocked}
                    onClick={() => {
                      setRestoreError('');
                      setAskRestore(shown.RevisionNum);
                    }}
                    data-testid='document-restore'
                    sx={toggleSx(false)}
                  >
                    Restore…
                  </Box>
                ))}
              {restoreError && (
                <Box role='alert' sx={{ flex: '1 0 100%', color: t.danger }}>
                  {restoreError}
                </Box>
              )}
              {guardedRestore.dialog}
            </Box>
          )}
          {base?.RevisionNum !== undefined && shown && showRemoved && (
            <Box
              sx={{
                px: '14px',
                py: '4px',
                fontFamily: t.fontSans,
                fontSize: 12,
                color: t.fgMuted,
                borderBottom: `1px solid ${t.borderMuted}`,
                background: t.bgSubtle,
              }}
            >
              {revisions
                .filter(
                  (r) =>
                    (r.RevisionNum ?? 0) > (base.RevisionNum ?? 0) &&
                    (r.RevisionNum ?? 0) <= (shown.RevisionNum ?? 0),
                )
                .map(
                  (r) => `${r.RevisionNum}: ${r.Description || r.Source || 'no description'}`,
                )
                .join('  ·  ')}
            </Box>
          )}
          <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
            {freeText !== undefined && (
              <Box
                component='textarea'
                autoFocus
                spellCheck={false}
                value={freeText}
                aria-label='Configuration'
                data-testid='document-text'
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
                  setFreeText(e.target.value);
                  setSaveError('');
                  setGuardsInTheWay([]);
                }}
                sx={{
                  flex: '1 1 0',
                  minWidth: 0,
                  resize: 'none',
                  border: 'none',
                  outline: 'none',
                  p: '8px 16px 8px 52px',
                  fontFamily: t.fontMono,
                  fontSize: 12.5,
                  lineHeight: `${LINE_HEIGHT}px`,
                  color: t.fgDefault,
                  background: t.bgDefault,
                  whiteSpace: 'pre',
                  tabSize: 2,
                }}
              />
            )}
            <Box
              ref={scrollerRef}
              data-testid='document-lines'
              sx={{
                display: freeText !== undefined ? 'none' : 'block',
                flex: '1 1 0',
                minWidth: 'min(420px, 60%)',
                overflow: 'auto',
                py: '8px',
                fontFamily: t.fontMono,
                fontSize: 12.5,
                lineHeight: `${LINE_HEIGHT}px`,
                color: t.fgDefault,
              }}
            >
              {model.plain && (
                <Note>
                  This configuration is shown as plain text: it is too large, or it is not
                  YAML.
                </Note>
              )}
              {blame.isError && (
                <Note>Could not read what set each value, so the lines carry no marks.</Note>
              )}
              {find && found === 0 && <Note>Nothing here holds “{query.trim()}”.</Note>}
              {items.map((item) => {
                if (item.kind === 'gap') {
                  return (
                    <Box
                      key={`gap-${item.key}`}
                      component='button'
                      type='button'
                      onClick={() => setOpenedGaps((prev) => new Set(prev).add(item.key))}
                      data-testid='document-gap'
                      sx={{
                        all: 'unset',
                        boxSizing: 'border-box',
                        display: 'block',
                        width: '100%',
                        pl: '64px',
                        my: '2px',
                        fontFamily: t.fontSans,
                        fontSize: 11,
                        lineHeight: '18px',
                        color: t.fgSubtle,
                        background: t.bgSubtle,
                        cursor: 'pointer',
                        '&:hover': { color: t.fgDefault, background: t.bgInset },
                        '&:focus-visible': {
                          outline: `2px solid ${t.accentFocusRing}`,
                          outlineOffset: -2,
                        },
                      }}
                    >
                      ⋯ {item.count === 1 ? '1 line' : `${item.count} lines`}
                    </Box>
                  );
                }
                const row = item.row;
                if (row.kind === 'removed') {
                  return (
                    <Box
                      key={row.key}
                      sx={{
                        display: 'flex',
                        background: REMOVED_GROUND,
                        minWidth: 'fit-content',
                      }}
                    >
                      <Gutter bar={t.danger} number='−' />
                      {showBlame && atHead && (
                        <Box
                          sx={{
                            flex: '0 0 200px',
                            mr: '12px',
                            borderRight: `1px solid ${t.borderMuted}`,
                          }}
                        />
                      )}
                      <Box sx={{ whiteSpace: 'pre', color: t.fgMuted, pr: '24px' }}>
                        {row.text || ' '}
                      </Box>
                    </Box>
                  );
                }
                const fields = lineFields.get(row.line);
                const field = primaryField(fields);
                const selected = row.line === selectedLine;
                return (
                  <DocLine
                    key={row.line}
                    line={row.line}
                    text={row.text}
                    added={row.change === 'added'}
                    tintAdded={showRemoved}
                    removedBefore={!showRemoved && !!changes?.removedBefore.has(row.line)}
                    guardChanges={guardDiff.get(row.line)}
                    unreleased={!!unreleasedLines?.has(row.line)}
                    field={field}
                    resourceField={fields?.find((f) => !f.Path)}
                    selected={selected}
                    showBlame={showBlame && atHead}
                    blameLabel={blameRunStarts.has(row.line)}
                    sinceBase={base?.RevisionNum}
                    quietUnitId={inherited?.UnitID}
                    quietUnreleased={quietUnreleased}
                    unitHref={unitHref}
                    onSelect={selectLine}
                    canEdit={canEdit && freeText === undefined}
                    find={find}
                    staged={edits.get(row.line)}
                    editing={canEdit && editingLine === row.line}
                    unlocked={unlocked.has(row.line)}
                    onEdit={setEditingLine}
                    onStage={stage}
                    onUnlock={unlock}
                  />
                );
              })}
            </Box>
            {selectedField && freeText === undefined && (
              <Inspector
                // What was asked or failed about one field is not about the next.
                key={`${fieldResource(selectedField)}:${selectedField.Path ?? ''}`}
                field={selectedField}
                context={actionContext}
                unitHref={unitHref}
                blameHref={unitBlameHref(spaceId, unitId, selectedField.Path ?? '')}
                closeHref={columnsHref({ ...selection, path: undefined })}
              />
            )}
          </Box>
        </Box>
      </FollowContext.Provider>
    );
  },
);
DocumentView.displayName = 'DocumentView';

const Note = ({ children }: { children: ReactNode }) => (
  <Box
    sx={{ px: '16px', py: '10px', fontFamily: t.fontSans, fontSize: 13, color: t.fgSubtle }}
  >
    {children}
  </Box>
);

const Gutter = ({
  bar,
  number,
  notch,
}: {
  bar?: string;
  number: string | number;
  notch?: boolean;
}) => (
  <Box
    aria-hidden
    sx={{
      flex: '0 0 52px',
      position: 'sticky',
      left: 0,
      zIndex: 1,
      display: 'flex',
      background: 'inherit',
      userSelect: 'none',
    }}
  >
    <Box sx={{ flex: '0 0 3px', background: bar ?? 'transparent', position: 'relative' }}>
      {notch && (
        <Box
          sx={{
            position: 'absolute',
            top: -2,
            left: 0,
            width: 9,
            height: 4,
            borderRadius: '0 2px 2px 0',
            background: t.danger,
          }}
        />
      )}
    </Box>
    <Box sx={{ flex: 1, textAlign: 'right', pr: '12px', color: t.fgSubtle, fontSize: 11 }}>
      {number}
    </Box>
  </Box>
);

interface DocLineProps {
  line: number;
  text: string;
  added: boolean;
  /** Tint an added line's whole row, as the comparison does; otherwise only its gutter is marked. */
  tintAdded: boolean;
  /** Lines only the older Revision has come before this one, and are not drawn. */
  removedBefore: boolean;
  /** Guards this line has and the Revision compared with does not, or the other way round. */
  guardChanges?: GuardChange[];
  field?: BlameField;
  /** The row about the resource as a whole, on the resource's first line. */
  resourceField?: BlameField;
  selected: boolean;
  showBlame: boolean;
  blameLabel: boolean;
  sinceBase?: number;
  /** The Unit whose values carry no mark of their own, because the header names it. */
  quietUnitId?: string;
  quietUnreleased?: boolean;
  /** On an earlier Revision: the line differs from what was last released. */
  unreleased?: boolean;
  unitHref: DocumentViewProps['unitHref'];
  onSelect: (field: BlameField | undefined) => void;
  /** Whether values can be edited at all: on the current Revision of a document that parsed. */
  canEdit: boolean;
  /** Text being looked for, in lower case, which the line marks where it holds it. */
  find: string;
  /** The value this line is to be saved with, when it has been edited. */
  staged?: string;
  editing: boolean;
  /** Whether the guards locking this line's value have been unlocked. */
  unlocked: boolean;
  onEdit: (line: number | undefined) => void;
  onStage: (line: number, value: string | undefined) => void;
  onUnlock: (line: number) => void;
}

const DocLine = memo(
  ({
    line,
    text,
    added,
    tintAdded,
    removedBefore,
    guardChanges: guardsChanged,
    field,
    resourceField,
    selected,
    showBlame,
    blameLabel,
    sinceBase,
    quietUnitId,
    quietUnreleased,
    unreleased,
    unitHref,
    onSelect,
    canEdit,
    find,
    staged,
    editing,
    unlocked,
    onEdit,
    onStage,
    onUnlock,
  }: DocLineProps) => {
    const tokens = tokenizeLine(text);
    const origin = localOrigin(field);
    const clickable = !!field?.Path;
    // A value a Link or a Trigger wrote was not set here, however short its chain is.
    const setHere =
      !!quietUnitId &&
      !!field?.Path &&
      (field.Chain?.length ?? 0) === 1 &&
      !(field.Flags ?? []).some((flag) => flag === 'SetByLink' || flag === 'SetByTrigger');
    return (
      <Box
        data-line={line}
        data-selected={selected || undefined}
        onClick={clickable ? () => onSelect(selected ? undefined : field) : undefined}
        sx={{
          display: 'flex',
          minWidth: 'fit-content',
          background: selected
            ? SELECTED_GROUND
            : added && tintAdded
              ? ADDED_GROUND
              : t.bgDefault,
          cursor: clickable ? 'pointer' : 'default',
          contentVisibility: 'auto',
          containIntrinsicSize: `auto ${LINE_HEIGHT}px`,
          '&:hover':
            clickable && !selected
              ? { background: added && tintAdded ? 'rgba(22,163,74,0.14)' : t.bgSubtle }
              : undefined,
          '&:hover .doc-quiet': { opacity: 1 },
        }}
      >
        <Gutter
          bar={added ? t.success : guardsChanged ? t.heldInk : undefined}
          number={line}
          notch={removedBefore}
        />
        {showBlame && (
          <Box
            sx={{
              flex: '0 0 200px',
              display: 'flex',
              gap: '8px',
              pr: '12px',
              mr: '12px',
              borderRight: `1px solid ${t.borderMuted}`,
              borderTop: blameLabel ? `1px solid ${t.borderMuted}` : 'none',
              fontFamily: t.fontSans,
              fontSize: 11,
              color: t.fgMuted,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
            }}
          >
            {origin && blameLabel && (
              <>
                <Box
                  sx={{
                    flex: '0 0 auto',
                    fontFamily: t.fontMono,
                    color:
                      sinceBase !== undefined && (origin.RevisionNum ?? 0) > sinceBase
                        ? t.success
                        : t.fgSubtle,
                  }}
                >
                  {origin.RevisionNum}
                </Box>
                <Box
                  sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}
                >
                  {origin.SetBy}
                </Box>
                <Box sx={{ flex: '0 0 auto', color: t.fgSubtle }}>{shortAge(origin.When)}</Box>
              </>
            )}
          </Box>
        )}
        <Box sx={{ whiteSpace: 'pre', pr: '24px' }}>
          {tokens.comment ? (
            <Box component='span' sx={{ color: t.fgSubtle }}>
              {tokens.comment}
            </Box>
          ) : (
            <>
              {tokens.indent}
              <Box component='span' sx={{ color: t.fgSubtle }}>
                {tokens.dash}
              </Box>
              <Box component='span' sx={{ color: t.variationEmphasis }}>
                <Found text={tokens.key} find={find} />
              </Box>
              <Box component='span' sx={{ color: t.fgSubtle }}>
                {tokens.colon}
              </Box>
              {editing ? (
                <>
                  {tokens.key ? ' ' : ''}
                  <ValueInput
                    initial={staged ?? tokens.value.trimStart()}
                    onDone={(value) => onStage(line, value)}
                    onCancel={() => onEdit(undefined)}
                  />
                </>
              ) : staged !== undefined ? (
                <>
                  {tokens.key ? ' ' : ''}
                  <Box
                    component='span'
                    data-testid='doc-staged'
                    sx={{ fontWeight: 700, color: t.attentionEmphasis }}
                  >
                    {staged}
                  </Box>
                  <Box
                    component='span'
                    sx={{ ml: '10px', color: t.fgSubtle, textDecoration: 'line-through' }}
                  >
                    {tokens.value.trimStart()}
                  </Box>
                </>
              ) : (
                <Box component='span' sx={{ fontWeight: setHere ? 700 : 400 }}>
                  <Found text={tokens.value} find={find} />
                </Box>
              )}
            </>
          )}
          {tintAdded &&
            guardsChanged?.map(({ guard, change }) => (
              <GuardChangeMark key={`${change}:${guard.key}`} guard={guard} change={change} />
            ))}
          {field && (
            <Marks
              field={field}
              skipGuards={tintAdded ? addedGuardKeys(guardsChanged) : undefined}
              quietUnitId={quietUnitId}
              quietUnreleased={quietUnreleased}
              unitHref={unitHref}
            />
          )}
          {resourceField && resourceField !== field && (
            <Marks
              field={resourceField}
              skipGuards={tintAdded ? addedGuardKeys(guardsChanged) : undefined}
              quietUnitId={quietUnitId}
              quietUnreleased={quietUnreleased}
              unitHref={unitHref}
              wholeResource
            />
          )}
          {unreleased && <UnreleasedMark />}
          {canEdit && selected && !editing && field && (
            <EditControls
              kind={editKind(field, tokens)}
              locks={unlocked ? [] : lockingGuards(field)}
              staged={staged !== undefined}
              source={linkSource(field)}
              field={field}
              unitHref={unitHref}
              onEdit={() => onEdit(line)}
              onUndo={() => onStage(line, undefined)}
              onUnlock={() => onUnlock(line)}
            />
          )}
        </Box>
      </Box>
    );
  },
);
DocLine.displayName = 'DocLine';

/** Text with each place it holds what is looked for marked. */
const Found = ({ text, find }: { text: string; find: string }) => {
  if (!find) return <>{text}</>;
  const lower = text.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  for (let at = lower.indexOf(find); at >= 0; at = lower.indexOf(find, from)) {
    parts.push(text.slice(from, at));
    parts.push(
      <Box
        key={at}
        component='mark'
        sx={{ background: FOUND_GROUND, color: 'inherit', borderRadius: '2px' }}
      >
        {text.slice(at, at + find.length)}
      </Box>,
    );
    from = at + find.length;
  }
  parts.push(text.slice(from));
  return <>{parts}</>;
};

/** The field a value is typed in, as wide as what it holds. Enter keeps it; Escape leaves it. */
const ValueInput = ({
  initial,
  onDone,
  onCancel,
}: {
  initial: string;
  onDone: (value: string) => void;
  onCancel: () => void;
}) => {
  const [value, setValue] = useState(initial);
  return (
    <Box
      component='input'
      autoFocus
      spellCheck={false}
      value={value}
      aria-label='Value'
      data-testid='doc-value-input'
      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value)}
      onClick={(e: React.MouseEvent) => e.stopPropagation()}
      onBlur={() => onDone(value)}
      onKeyDown={(e: React.KeyboardEvent) => {
        if (e.key === 'Enter') onDone(value);
        else if (e.key === 'Escape') onCancel();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      sx={{
        font: 'inherit',
        color: t.fgDefault,
        width: `${Math.max(value.length + 2, 14)}ch`,
        height: LINE_HEIGHT - 2,
        px: '4px',
        mx: '-5px',
        border: `1px solid ${t.accent}`,
        borderRadius: `${t.radiusSm}px`,
        background: t.bgDefault,
        outline: 'none',
      }}
    />
  );
};

const editButtonSx = {
  all: 'unset' as const,
  ml: '14px',
  px: '7px',
  borderRadius: `${t.radiusSm}px`,
  border: `1px solid ${t.borderDefault}`,
  background: t.bgDefault,
  fontFamily: t.fontSans,
  fontSize: 11,
  fontWeight: 600,
  color: t.fgDefault,
  cursor: 'pointer',
  '&:hover': { background: t.bgSubtle },
  '&:focus-visible': { outline: `2px solid ${t.accentFocusRing}` },
};

/** What the selected line offers for changing its value, or why it is not changed here. */
const EditControls = ({
  kind,
  locks,
  staged,
  source,
  field,
  unitHref,
  onEdit,
  onUndo,
  onUnlock,
}: {
  kind: ReturnType<typeof editKind>;
  /** The guards still locking the value. */
  locks: ReturnType<typeof lockingGuards>;
  staged: boolean;
  source: BlameOrigin | undefined;
  field: BlameField;
  unitHref: DocumentViewProps['unitHref'];
  onEdit: () => void;
  onUndo: () => void;
  onUnlock: () => void;
}) => {
  const act = (run: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    run();
  };
  if (kind === 'none') return null;
  if (kind === 'link') {
    return (
      <Box
        component='span'
        data-testid='doc-edit-locked'
        sx={{ ml: '14px', fontFamily: t.fontSans, fontSize: 11, color: t.fgMuted }}
      >
        A Link sets this value, so it is changed at its source.
        {source && (
          <SourceLink
            origin={source}
            field={field}
            samePath={false}
            unitHref={unitHref}
            onClick={(e) => e.stopPropagation()}
          >
            Edit at the source
          </SourceLink>
        )}
      </Box>
    );
  }
  if (kind === 'trigger') {
    return (
      <Box
        component='span'
        data-testid='doc-edit-locked'
        sx={{ ml: '14px', fontFamily: t.fontSans, fontSize: 11, color: t.fgMuted }}
      >
        A Trigger sets this value, so it is not edited here.
      </Box>
    );
  }
  if (locks.length > 0) {
    return (
      <Box
        component='button'
        type='button'
        onClick={act(onUnlock)}
        title={`Guarded by ${locks.map(guardText).join(', ')}`}
        data-testid='doc-unlock'
        sx={editButtonSx}
      >
        Unlock to edit
      </Box>
    );
  }
  return (
    <>
      <Box
        component='button'
        type='button'
        onClick={act(onEdit)}
        data-testid='doc-edit'
        sx={editButtonSx}
      >
        Edit{' '}
        <Box
          component='span'
          sx={{ fontFamily: t.fontMono, fontWeight: 500, color: t.fgSubtle }}
        >
          E
        </Box>
      </Box>
      {staged && (
        <Box
          component='button'
          type='button'
          onClick={act(onUndo)}
          data-testid='doc-edit-undo'
          sx={{ ...editButtonSx, ml: '6px' }}
        >
          Undo
        </Box>
      )}
    </>
  );
};

function shortAge(when: string | undefined): string {
  return when
    ? formatRelative(when)
        .replace(/^an? /, '1 ')
        .replace(' ago', '')
        .replace(/ (second|minute|hour|day|month|year)s?/, (_, unit: string) =>
          unit === 'month' ? 'mo' : unit[0],
        )
    : '';
}

const markSx = (color: string) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '3px',
  ml: '14px',
  verticalAlign: 'top',
  height: LINE_HEIGHT,
  fontFamily: t.fontSans,
  fontSize: 11,
  fontWeight: 500,
  color,
  textDecoration: 'none',
  whiteSpace: 'nowrap' as const,
});

/** The Unit a field's value was merged from, when a merge and not a Link brought it here. */
function mergedFrom(field: BlameField): BlameOrigin | undefined {
  return (field.Flags ?? []).includes('SetByLink') ? undefined : upstreamOrigin(field);
}

/**
 * The Unit a Link read a field's value from, as the first hop names it: `space/unit`, or `unit`
 * alone for one in the field's own Space.
 */
function linkSource(field: BlameField): BlameOrigin | undefined {
  const first = field.Chain?.[0];
  if (!first?.LinkUpstream) return undefined;
  const slash = first.LinkUpstream.indexOf('/');
  const sameSpace = slash < 0;
  const next = field.Chain?.[1];
  return {
    SpaceSlug: sameSpace ? field.SpaceSlug : first.LinkUpstream.slice(0, slash),
    UnitSlug: first.LinkUpstream.slice(slash + 1),
    UnitID: first.LinkUpstreamUnitID,
    SpaceID: sameSpace
      ? field.SpaceID
      : next?.UnitID === first.LinkUpstreamUnitID
        ? next?.SpaceID
        : undefined,
  };
}

/** What is drawn after a line's value: where it came from, what holds it, and what is wrong with it. */
const Marks = ({
  field,
  quietUnitId,
  quietUnreleased,
  unitHref,
  wholeResource,
  skipGuards,
}: {
  field: BlameField;
  /** Guards a mark beside this one already shows as added. */
  skipGuards?: ReadonlySet<string>;
  quietUnitId?: string;
  quietUnreleased?: boolean;
  unitHref: DocumentViewProps['unitHref'];
  /** The row about a resource as a whole, whose origin its first line does not repeat. */
  wholeResource?: boolean;
}) => {
  const local = localOrigin(field);
  const flags = new Set(field.Flags ?? []);
  const byLink = flags.has('SetByLink');
  // A merged value is shown with the Unit that set it, the last hop. A Link's value is shown with
  // the Unit the Link read, which the first hop names whether or not the chain goes on into it: a
  // value the Link computed, such as a hash, has no field there to follow.
  const source = byLink ? linkSource(field) : mergedFrom(field);
  const showSource = !!source && !wholeResource && (byLink || source.UnitID !== quietUnitId);
  // A Link's own guard on the value it maintains says what the Link mark already says.
  const guards = Object.entries(field.Guards ?? {}).filter(
    ([key]) => !(byLink && key === 'Link') && !skipGuards?.has(key),
  );
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <>
      {showSource && source && (
        <SourceLink
          origin={source}
          field={field}
          samePath={!byLink}
          unitHref={unitHref}
          onClick={stop}
        >
          {byLink ? <LinkIcon sx={{ fontSize: 13 }} /> : '←'} {source.SpaceSlug}/
          {source.UnitSlug}
        </SourceLink>
      )}
      {byLink && !source && (
        <Box component='span' sx={markSx(t.upgradeInk)}>
          <LinkIcon sx={{ fontSize: 13 }} /> Link
        </Box>
      )}
      {flags.has('SetByTrigger') && (
        <Box component='span' sx={markSx(t.fgMuted)}>
          <BoltIcon sx={{ fontSize: 13 }} /> {local?.Trigger}
        </Box>
      )}
      {guards.map(([key, value]) =>
        key === 'Override' ? (
          <Box
            key={key}
            component='span'
            sx={markSx(t.heldInk)}
            title={`Kept on merge (Override=${value})`}
          >
            <PushPinOutlinedIcon sx={{ fontSize: 13 }} /> kept on merge
          </Box>
        ) : (
          <Box
            key={key}
            component='span'
            sx={markSx(t.heldInk)}
            title='Guarded: a change has to be cleared for this reason'
          >
            <LockOutlinedIcon sx={{ fontSize: 13 }} /> {key}={value}
          </Box>
        ),
      )}
      {(flags.has('Conflict') || flags.has('Finding')) && (
        <Box component='span' sx={markSx(t.attention)}>
          <WarningAmberIcon sx={{ fontSize: 13 }} />{' '}
          {flags.has('Conflict') ? 'conflict' : 'link finding'}
        </Box>
      )}
      {flags.has('ValidationError') && (
        <Box component='span' sx={markSx(t.danger)}>
          <ErrorOutlineIcon sx={{ fontSize: 13 }} />{' '}
          {field.Validation?.[0]?.Function ?? 'fails a check'}
        </Box>
      )}
      {flags.has('ValidationWarning') && !flags.has('ValidationError') && (
        <Box component='span' sx={markSx(t.attention)}>
          <WarningAmberIcon sx={{ fontSize: 13 }} />{' '}
          {field.Validation?.[0]?.Function ?? 'warning'}
        </Box>
      )}
      {flags.has('Unreleased') && !quietUnreleased && <UnreleasedMark />}
    </>
  );
};

/** A value no Release has taken yet. */
const UnreleasedMark = () => (
  <Box
    component='span'
    className='doc-quiet'
    data-testid='doc-unreleased'
    sx={{ ...markSx(t.fgSubtle), opacity: 0.75 }}
  >
    ● unreleased
  </Box>
);

const addedGuardKeys = (changes: GuardChange[] | undefined): ReadonlySet<string> | undefined =>
  changes && new Set(changes.filter((c) => c.change === 'added').map((c) => c.guard.key));

/** A guard the comparison found added or removed on a line. */
const GuardChangeMark = ({ guard, change }: GuardChange) => {
  const pin = guard.key === 'Override';
  const what = pin ? 'kept on merge' : `${guard.key}=${guard.value}`;
  return (
    <Box
      component='span'
      data-testid='doc-guard-change'
      title={
        change === 'added'
          ? `Guard added (${guardOnLineText(guard)})`
          : `Guard removed (${guardOnLineText(guard)})`
      }
      sx={{
        ...markSx(t.heldInk),
        boxSizing: 'border-box',
        px: '6px',
        borderRadius: `${t.radiusSm}px`,
        border: `1px solid ${t.heldInk}`,
        fontWeight: 600,
      }}
    >
      {pin ? (
        <PushPinOutlinedIcon sx={{ fontSize: 13 }} />
      ) : (
        <LockOutlinedIcon sx={{ fontSize: 13 }} />
      )}{' '}
      {change === 'added' ? 'guard added: ' : 'guard removed: '}
      <Box
        component='span'
        sx={{ textDecoration: change === 'removed' ? 'line-through' : 'none' }}
      >
        {what}
      </Box>
    </Box>
  );
};

const SourceLink = ({
  origin,
  field,
  samePath,
  unitHref,
  onClick,
  children,
}: {
  origin: BlameOrigin;
  field: BlameField;
  /** True for a merged value, which is at the same path in the other Unit; a Link's is not. */
  samePath: boolean;
  unitHref: DocumentViewProps['unitHref'];
  onClick?: (e: React.MouseEvent) => void;
  children: ReactNode;
}) => {
  const href =
    unitHref({
      spaceSlug: origin.SpaceSlug ?? '',
      unitSlug: origin.UnitSlug ?? '',
      path: samePath ? field.Path : undefined,
      pathResource: samePath ? fieldResource(field) : undefined,
    }) ??
    (origin.SpaceID && origin.UnitID
      ? unitConfigHref(origin.SpaceID, origin.UnitID)
      : undefined);
  const followFrom = useContext(FollowContext);
  if (!href)
    return (
      <Box component='span' sx={markSx(t.upgradeInk)}>
        {children}
      </Box>
    );
  return (
    <Box
      component={Link}
      to={href}
      state={followFrom(field)}
      onClick={onClick}
      data-testid='document-source-link'
      sx={{ ...markSx(t.upgradeInk), '&:hover': { textDecoration: 'underline' } }}
    >
      {children}
    </Box>
  );
};

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <Box sx={{ px: '14px', py: '10px', borderTop: `1px solid ${t.borderMuted}` }}>
    <Box
      sx={{
        fontSize: 11,
        fontWeight: 600,
        letterSpacing: '0.04em',
        textTransform: 'uppercase',
        color: t.fgSubtle,
        mb: '6px',
      }}
    >
      {title}
    </Box>
    {children}
  </Box>
);

/** Everything recorded about the selected field, with links to where its value came from. */
const Inspector = ({
  field,
  context,
  unitHref,
  blameHref,
  closeHref,
}: {
  field: BlameField;
  context: UnitActionContext;
  unitHref: DocumentViewProps['unitHref'];
  blameHref: string;
  closeHref: string;
}) => {
  const chain = field.Chain ?? [];
  const followFrom = useContext(FollowContext);
  const location = useLocation();
  const byLink = (field.Flags ?? []).includes('SetByLink');
  return (
    <Box
      data-testid='document-inspector'
      sx={{
        flex: '0 1 340px',
        minWidth: 240,
        overflowY: 'auto',
        borderLeft: `1px solid ${t.borderDefault}`,
        background: t.bgDefault,
        fontFamily: t.fontSans,
        fontSize: 13,
        color: t.fgDefault,
      }}
    >
      <Box sx={{ px: '14px', py: '10px', display: 'flex', gap: '8px' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ fontSize: 11, color: t.fgSubtle }}>
            {(field.ResourceType ?? '').split('/').pop()} {field.ResourceNameWithoutScope}
          </Box>
          <Box
            sx={{
              fontFamily: t.fontMono,
              fontSize: 12,
              fontWeight: 600,
              overflowWrap: 'anywhere',
            }}
          >
            {readablePath(field.Path ?? '')}
          </Box>
          <Box
            sx={{
              mt: '6px',
              fontFamily: t.fontMono,
              fontSize: 12,
              overflowWrap: 'anywhere',
              whiteSpace: 'pre-wrap',
            }}
          >
            {(field.Value ?? '').trim()}
          </Box>
        </Box>
        <Box
          component={Link}
          to={closeHref}
          state={location.state}
          replace
          aria-label='Close'
          sx={{
            display: 'flex',
            alignSelf: 'flex-start',
            color: t.fgSubtle,
            '&:hover': { color: t.fgDefault },
          }}
        >
          <CloseIcon sx={{ fontSize: 16 }} />
        </Box>
      </Box>
      <Section title='How the value got here'>
        {chain.length === 0 && <Box sx={{ color: t.fgSubtle }}>Nothing is recorded.</Box>}
        {chain.map((hop, i) => {
          const href =
            i === 0
              ? undefined
              : unitHref({
                  spaceSlug: hop.SpaceSlug ?? '',
                  unitSlug: hop.UnitSlug ?? '',
                  path: byLink ? undefined : field.Path,
                  pathResource: byLink ? undefined : fieldResource(field),
                });
          return (
            <Box key={`${hop.RevisionID}-${i}`} sx={{ display: 'flex', gap: '10px' }}>
              <Box
                sx={{
                  flex: '0 0 9px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                }}
              >
                <Box
                  sx={{
                    mt: '5px',
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    border: `2px solid ${i === chain.length - 1 ? t.upgradeInk : t.borderEdge}`,
                    background: i === chain.length - 1 ? t.upgradeInk : t.bgDefault,
                  }}
                />
                {i < chain.length - 1 && (
                  <Box sx={{ flex: 1, width: '1px', background: t.borderEdge }} />
                )}
              </Box>
              <Box sx={{ flex: 1, minWidth: 0, pb: '10px' }}>
                <Box sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                  {href ? (
                    <Box
                      component={Link}
                      to={href}
                      state={followFrom(field)}
                      data-testid='inspector-hop-link'
                      sx={{ color: t.upgradeInk }}
                    >
                      {hop.SpaceSlug}/{hop.UnitSlug}
                    </Box>
                  ) : (
                    <>
                      {hop.SpaceSlug}/{hop.UnitSlug}
                    </>
                  )}{' '}
                  <Box component='span' sx={{ fontWeight: 500, color: t.fgMuted }}>
                    Revision {hop.RevisionNum}
                  </Box>
                </Box>
                <Box sx={{ color: t.fgMuted, overflowWrap: 'anywhere' }}>{hop.SetBy}</Box>
                {hop.Description && (
                  <Box sx={{ color: t.fgDefault, overflowWrap: 'anywhere' }}>
                    “{hop.Description}”
                  </Box>
                )}
                <Box sx={{ fontSize: 12, color: t.fgSubtle, overflowWrap: 'anywhere' }}>
                  {[
                    hop.User,
                    formatRelative(hop.When),
                    ...(hop.ChangeOrders ?? []),
                    ...(hop.Releases ?? []).map((r) => `Release ${r}`),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Box>
              </Box>
            </Box>
          );
        })}
      </Section>
      {(field.Conflicts?.length ?? 0) > 0 && (
        <Section title='Held back'>
          <FieldConflicts field={field} context={context} />
        </Section>
      )}
      {hasGuardSection(field, context) && (
        <Section title='Guards'>
          <FieldGuards field={field} context={context} />
        </Section>
      )}
      {(field.Needed?.length ?? 0) > 0 && (
        <Section title='Needed'>
          {field.Needed?.map((n, i) => (
            <Box key={i} sx={{ color: t.fgMuted, overflowWrap: 'anywhere' }}>
              {n.AttributeName}
              {n.BoundLink ? ` · Link ${n.BoundLink}` : ' · not bound to a Link'}
            </Box>
          ))}
        </Section>
      )}
      {(field.Validation?.length ?? 0) > 0 && (
        <Section title='Failed checks'>
          {field.Validation?.map((v, i) => (
            <Box
              key={i}
              sx={{ color: v.Warning ? t.attention : t.danger, overflowWrap: 'anywhere' }}
            >
              {v.Function}
              {v.Details?.length ? `: ${v.Details.join(' ')}` : ''}
            </Box>
          ))}
        </Section>
      )}
      <Section title='More'>
        <Box component={Link} to={blameHref} sx={{ color: t.fgMuted }}>
          Full record of this field
        </Box>
      </Section>
    </Box>
  );
};
