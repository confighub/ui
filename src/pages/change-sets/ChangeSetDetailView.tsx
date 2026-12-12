// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * One ChangeSet: what it is (its Description, Space and authors), what it changed
 * (the image summary and the diff of each Unit), who reviewed it, and the
 * ChangeOrders that carry it. While it is open, Close ChangeSet ends it, with the
 * reviews beside the button. When a ChangeWorkflow governs it, closing it is gated:
 * Close is disabled while a gate does not hold, the Close gates section says which
 * and where, and Force close… closes it anyway with a reason it records.
 *
 * Validation says whether what a Release of it would bundle has ValidationErrors,
 * which refuse a Release with or without a ChangeWorkflow. When a Space it changed
 * has a release Target, Release publishes a Release of it there once it is closed.
 *
 * Built from the ChangeOrder page's parts: the summary card and its facts, the
 * image summary, the full diff and its Unit rows.
 */

import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import DataObjectOutlinedIcon from '@mui/icons-material/DataObjectOutlined';
import HourglassEmptyOutlinedIcon from '@mui/icons-material/HourglassEmptyOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';

import { useBulkPatchUnitsMutation } from '@confighub/rtk-query';
import { getApiErrorMessage } from '@/utility/error-functions';
import { DiffFoldsContext, type DiffFolds } from '@/components/config-diff/diffFolds';

import { changeOrderPath } from '../change-orders/changeOrderAddress';
import {
  changeOrderAction,
  changeOrderFontMono,
  changeOrderInk,
  changeOrderStatus,
  changeOrderType,
} from '../change-orders/changeOrdersTokens';
import { FullDiffDisclosure, ImageChangeSummary } from '../change-orders/components/ImageChangeHero';
import { Fact, OpenedAt, StateChip, SummaryCard, SummaryTitle } from '../change-orders/components/SummaryFacts';
import { UnitDiffRow } from '../change-orders/components/UnitDiffRow';
import { ReviewCommentsProvider } from '../change-orders/review-comments/ReviewCommentsProvider';
import { ReviewConversation } from '../change-orders/review-comments/ReviewConversation';
import { useChangeSetReviewComments } from '../change-orders/review-comments/useChangeOrderReviewComments';
import { useReviewDiffComments } from '../change-orders/review-comments/useReviewDiffComments';
import { AnnounceContext } from '../change-orders/reviews/announceContext';
import { onlyChangesHint, type ImageChangeSubject } from '../change-orders/imageChangeCopy';
import { useSharedDiffColumns } from '../change-orders/useSharedDiffColumns';
import { ChangeSetGatesSection, ForceCloseChangeSetDialog } from './ChangeSetGatesSection';
import { ChangeSetReleaseSection, ChangeSetValidationSection, ReleaseChangeSetDialog } from './ChangeSetReleaseSection';
import { ChangeSetReviews } from './ChangeSetReviews';
import { closeGatesSummaryText, type ChangeSetCloseGates } from './changeSetCloseGates';
import { validationSummaryText } from '../change-orders/releaseValidation';
import { releasableSpaces, releaseSummaryText, type ReleaseSpace } from './changeSetRelease';
import { CHANGE_SETS_PATH, changeSetStateTone } from './changeSetAddress';
import { reviewStatusText } from './changeSetReviewModel';
import type { ChangeSetDetail } from './useChangeSetDetail';
import { useChangeSetCloseGates } from './useChangeSetCloseGates';
import { useChangeSetRelease } from './useChangeSetRelease';
import { useChangeSetReviews } from './useChangeSetReviews';

const CHANGE_SET_IMAGE_SUBJECT: ImageChangeSubject = { noun: 'ChangeSet', unitsWhere: '', idPrefix: 'change-set' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function SectionCard({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return (
    <Box sx={{ marginTop: '16px' }}>
      <SummaryCard label={label}>
        <Box sx={{ padding: '16px 20px 18px' }}>
          <Box
            component="h2"
            sx={{ margin: '0 0 12px', fontSize: changeOrderType.size.lead, lineHeight: changeOrderType.lineHeight.heading, fontWeight: changeOrderType.weight.strong }}
          >
            {title}
          </Box>
          {children}
        </Box>
      </SummaryCard>
    </Box>
  );
}

function CloseChangeSetDialog({
  slug,
  unitCount,
  spaceCount,
  reviewStatus,
  gatesStatus,
  error,
  closing,
  onCancel,
  onConfirm,
}: {
  slug: string;
  unitCount: number;
  spaceCount: number;
  reviewStatus: string;
  /** What the close gates say, when a ChangeWorkflow governs the ChangeSet. */
  gatesStatus?: string;
  error?: string;
  closing: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open onClose={closing ? undefined : onCancel} maxWidth="xs" fullWidth data-testid="change-set-close-dialog">
      <DialogTitle sx={{ fontSize: 16 }}>Close ChangeSet {slug}?</DialogTitle>
      <DialogContent>
        <Box sx={{ fontSize: changeOrderType.size.prose, marginBottom: '8px' }}>
          It is open on {plural(unitCount, 'Unit')}
          {spaceCount > 1 ? ` in ${plural(spaceCount, 'Space')}` : ''}. Closing it takes all of them out of it and marks where it ends.
        </Box>
        <Box sx={{ fontSize: changeOrderType.size.body, color: changeOrderInk.muted, marginBottom: '8px' }}>
          Its change can then be promoted to the variants downstream. Changes made to these Units afterwards are not part of it.
        </Box>
        <Box sx={{ fontSize: changeOrderType.size.body }}>Reviews: {reviewStatus}</Box>
        {gatesStatus !== undefined ? <Box sx={{ fontSize: changeOrderType.size.body }}>Gates: {gatesStatus}</Box> : null}
        {error !== undefined ? (
          <Box role="alert" sx={{ marginTop: '10px', fontSize: changeOrderType.size.body, color: changeOrderStatus.danger }}>
            {error}
          </Box>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button size="small" variant="outlined" onClick={onCancel} disabled={closing}>
          Cancel
        </Button>
        <Button size="small" variant="contained" disabled={closing} onClick={onConfirm} data-testid="change-set-close-confirm">
          {closing ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : 'Close ChangeSet'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function ChangeSetDetailView({ detail, onNotice }: { detail: ChangeSetDetail; onNotice: (message: string) => void }) {
  const changeSet = detail.changeSet;
  const reviews = useChangeSetReviews(detail);
  const columns = useSharedDiffColumns();
  const [diffOpen, setDiffOpen] = useState<boolean | undefined>(undefined);
  // What the reader folded in the full diff: Units by id, and resources under them.
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const diffFolds = useMemo<DiffFolds>(
    () => ({
      folded: (key) => folded.has(key),
      toggle: (key) =>
        setFolded((current) => {
          const next = new Set(current);
          if (!next.delete(key)) next.add(key);
          return next;
        }),
    }),
    [folded],
  );
  // A review thread's row has to be drawn to be shown, so revealing opens every fold too.
  const revealDiffs = useCallback(() => {
    setDiffOpen(true);
    setFolded(new Set());
  }, []);
  const [closeDialog, setCloseDialog] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState<string | undefined>(undefined);
  const [forceDialog, setForceDialog] = useState(false);
  const [bulkPatchUnits] = useBulkPatchUnitsMutation();
  // What the gates read: the Revisions the ChangeSet made, the approvals of them, and the
  // Units it is open on.
  const gatesKey = useMemo(
    () =>
      [
        ...(detail.revisions ?? []).map((entry) => `${entry.Revision?.RevisionID ?? ''}:${entry.Attestations?.length ?? 0}`),
        ...detail.openUnitIds,
      ].join(','),
    [detail.revisions, detail.openUnitIds],
  );
  const closeGates = useChangeSetCloseGates({ changeSet, open: detail.open, refreshKey: gatesKey });
  const releaseReads = useChangeSetRelease({ changeSet, open: detail.open, refreshKey: gatesKey });
  const [releaseDialog, setReleaseDialog] = useState<ReleaseSpace[] | undefined>(undefined);
  const [releaseError, setReleaseError] = useState<string | undefined>(undefined);

  // Review comments, as on a ChangeOrder's page: on the rows of each Unit's diff, and all of them
  // in the conversation. A Unit's diff shows its last Revision in the ChangeSet, which a new
  // thread is anchored to and an older one is Outdated against.
  const revisionIds = useMemo(
    () => detail.revisions?.flatMap((entry) => (entry.Revision?.RevisionID ? [entry.Revision.RevisionID] : [])),
    [detail.revisions],
  );
  const reviewComments = useChangeSetReviewComments(revisionIds);
  const revisionNumByUnitId = useMemo(() => {
    const latest = new Map<string, number>();
    for (const entry of detail.revisions ?? []) {
      const unitId = entry.Revision?.UnitID;
      const num = entry.Revision?.RevisionNum;
      if (unitId !== undefined && num !== undefined && num > (latest.get(unitId) ?? 0)) latest.set(unitId, num);
    }
    return latest;
  }, [detail.revisions]);
  const slugByUnitId = useMemo(() => new Map(detail.diff.rows.map((row) => [row.unit.unitId, row.unit.slug])), [detail.diff.rows]);
  const diffCommentsFor = useReviewDiffComments(changeSet !== undefined);
  const noVariant = useCallback(() => undefined, []);

  if (changeSet === undefined) return null;
  const slug = changeSet.Slug;
  const changeSetId = changeSet.ChangeSetID ?? '';
  const { imageChanges, diff } = detail;
  const imagesOnly = imageChanges.status === 'some' && imageChanges.fieldChanges.count === 0;
  const expanded = diffOpen ?? !imagesOnly;
  const status = reviewStatusText(reviews.summary);
  const allUnitsFolded = diff.rows.length > 0 && diff.rows.every((row) => folded.has(row.unit.unitId));

  const governed = changeSet.ChangeWorkflowID !== undefined;
  const gates: ChangeSetCloseGates = closeGates.gates;
  const held = gates.status === 'held';
  const gatesStatus = governed ? closeGatesSummaryText(gates) : undefined;
  const { validation, release } = releaseReads;
  const releaseReady = releasableSpaces(release);
  const releaseStatus = releaseSummaryText(release);
  const validationFailing = validation.status === 'read' && validation.failures.length > 0;

  const publishRelease = async () => {
    setReleaseError(undefined);
    const outcome = await releaseReads.publish();
    if (outcome.ok) {
      setReleaseDialog(undefined);
      onNotice(outcome.message);
    } else {
      setReleaseError(outcome.message);
    }
  };

  const close = async (forceReason?: string) => {
    setClosing(true);
    setCloseError(undefined);
    try {
      await bulkPatchUnits({
        where: `ChangeSetID = '${changeSetId}'`,
        changeSetId,
        ...(forceReason !== undefined ? { forceClose: true, forceReason } : {}),
        // @ts-expect-error RTK Query merge-patch+json content type requires pre-stringified body
        body: JSON.stringify({ ChangeSetID: null }),
      }).unwrap();
      setCloseDialog(false);
      setForceDialog(false);
      onNotice(forceReason !== undefined ? `ChangeSet ${slug} forced closed.` : `ChangeSet ${slug} closed.`);
      detail.refetch();
    } catch (error: unknown) {
      setCloseError(getApiErrorMessage(error));
      closeGates.refresh();
    } finally {
      setClosing(false);
    }
  };

  return (
    <ReviewCommentsProvider reviews={reviewComments} revisionNumByUnitId={revisionNumByUnitId} variantNameOf={noVariant}>
    <AnnounceContext.Provider value={onNotice}>
      <SummaryCard label="ChangeSet summary">
        <Box sx={{ padding: '18px 20px', display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 220px', gap: '0 32px' }}>
          <Box sx={{ minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <SummaryTitle
                testId="change-set-title"
                slug={slug}
                space={{ spaceId: changeSet.SpaceID, slug: changeSet.SpaceSlug }}
              />
              {changeSet.State ? <StateChip label={changeSet.State} tone={changeSetStateTone(changeSet.State)} /> : null}
            </Box>
            {changeSet.Description?.trim() ? (
              <Box
                data-testid="change-set-description"
                sx={{
                  fontSize: changeOrderType.size.prose,
                  lineHeight: changeOrderType.lineHeight.body,
                  color: changeOrderInk.muted,
                  margin: '6px 0 0',
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                }}
              >
                {changeSet.Description}
              </Box>
            ) : null}
            <Box
              component="dl"
              sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '14px', margin: '16px 0 0' }}
            >
              <Fact term="Units" icon={DataObjectOutlinedIcon}>
                <span data-testid="change-set-unit-count">
                  {detail.revisions === undefined ? '—' : `${detail.changedUnitIds.length} changed`}
                  {detail.open ? `, open on ${detail.openUnitIds.length}` : ''}
                </span>
              </Fact>
              <Fact term="Created by" icon={PersonOutlineOutlinedIcon}>
                <span data-testid="change-set-creator">{reviews.creator?.name ?? '—'}</span>
              </Fact>
              <Fact term="Authors" icon={PersonOutlineOutlinedIcon}>
                {reviews.summary.authors.length === 0 ? '—' : reviews.summary.authors.map((a) => a.name).join(', ')}
              </Fact>
              <Fact term="Opened" icon={CalendarTodayOutlinedIcon}>
                <OpenedAt value={changeSet.CreatedAt} />
              </Fact>
              {detail.open && changeSet.CloseWhenSettled ? (
                <Fact term="Closes" icon={HourglassEmptyOutlinedIcon} wide>
                  <span data-testid="change-set-close-when-settled">
                    By itself, once its Triggers and Link resolves finish
                  </span>
                </Fact>
              ) : null}
            </Box>
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'stretch' }}>
            {detail.open ? (
              <Button
                variant="contained"
                size="small"
                data-testid="change-set-close"
                disabled={held}
                onClick={() => {
                  setCloseError(undefined);
                  setCloseDialog(true);
                }}
              >
                Close ChangeSet
              </Button>
            ) : null}
            {detail.open && held ? (
              <Button
                variant="outlined"
                size="small"
                color="error"
                data-testid="change-set-force-close"
                onClick={() => {
                  setCloseError(undefined);
                  setForceDialog(true);
                }}
              >
                Force close…
              </Button>
            ) : null}
            {release.status !== 'none' ? (
              <Button
                variant={detail.open ? 'outlined' : 'contained'}
                size="small"
                data-testid="change-set-release-button"
                disabled={releaseReady.length === 0 || releaseReads.releasing}
                onClick={() => {
                  setReleaseError(undefined);
                  setReleaseDialog(releaseReady);
                }}
              >
                Release
              </Button>
            ) : null}
            <Box sx={{ fontSize: changeOrderType.size.body, color: changeOrderInk.muted }}>Reviews: {status}</Box>
            <Box
              data-testid="change-set-validation-status"
              sx={{ fontSize: changeOrderType.size.body, color: validationFailing ? changeOrderStatus.danger : changeOrderInk.muted }}
            >
              Validation: {validationSummaryText(validation)}
            </Box>
            {detail.open && gatesStatus !== undefined ? (
              <Box
                data-testid="change-set-gates-status"
                sx={{ fontSize: changeOrderType.size.body, color: held ? changeOrderStatus.warn : changeOrderInk.muted }}
              >
                {gatesStatus}
              </Box>
            ) : null}
            {releaseStatus !== undefined ? (
              <Box data-testid="change-set-release-status" sx={{ fontSize: changeOrderType.size.body, color: changeOrderInk.muted }}>
                {releaseStatus}
              </Box>
            ) : null}
          </Box>
          <Box sx={{ gridColumn: '1 / -1' }}>
            <ImageChangeSummary changes={imageChanges} stageNames={[]} subject={CHANGE_SET_IMAGE_SUBJECT} />
            {diff.status === 'failed' ? (
              <Box sx={{ marginTop: '14px', fontSize: changeOrderType.size.body, color: changeOrderStatus.danger }}>
                The ChangeSet's diff could not be read.
              </Box>
            ) : null}
            {diff.status === 'resolved' && diff.rows.length === 0 ? (
              <Box data-testid="change-set-no-change" sx={{ marginTop: '14px', fontSize: changeOrderType.size.body, color: changeOrderInk.muted }}>
                No Unit has changed in this ChangeSet yet.
              </Box>
            ) : null}
            {diff.rows.length > 0 ? (
              <FullDiffDisclosure
                idPrefix={CHANGE_SET_IMAGE_SUBJECT.idPrefix}
                changeCount={diff.changeCount}
                unitCount={diff.rows.length}
                imagesOnly={imagesOnly}
                hintText={onlyChangesHint(imageChanges.images)}
                expanded={expanded}
                onToggle={() => setDiffOpen(!expanded)}
                renderBody={() => (
                  <DiffFoldsContext.Provider value={diffFolds}>
                  <Box sx={{ marginTop: '12px' }}>
                    {diff.rows.length > 1 ? (
                      <Box sx={{ display: 'flex', justifyContent: 'flex-end', padding: '0 12px 6px' }}>
                        <Button
                          size="small"
                          variant="text"
                          data-testid="change-set-diff-fold-all"
                          onClick={() => setFolded(allUnitsFolded ? new Set() : new Set(diff.rows.map((row) => row.unit.unitId)))}
                        >
                          {allUnitsFolded ? 'Expand all' : 'Collapse all'}
                        </Button>
                      </Box>
                    ) : null}
                    {diff.rows.map((row) => (
                      <UnitDiffRow
                        key={row.unit.unitId}
                        unitId={row.unit.unitId}
                        spaceId={row.unit.spaceId}
                        slug={row.unit.slug}
                        resourceKind={row.resourceKind}
                        spaceName={row.unit.spaceSlug}
                        spaceHref={`/spaces/${row.unit.spaceId}`}
                        changed
                        diff={row.diff}
                        columns={columns.columns}
                        comments={diffCommentsFor({ unitId: row.unit.unitId, spaceId: row.unit.spaceId })}
                      />
                    ))}
                    {diff.unchangedCount > 0 ? (
                      <Box sx={{ fontSize: changeOrderType.size.body, color: changeOrderInk.muted, padding: '4px 12px' }}>
                        {plural(diff.unchangedCount, 'other Unit')} in the ChangeSet {diff.unchangedCount === 1 ? 'has' : 'have'} no field that differs.
                      </Box>
                    ) : null}
                    {diff.droppedCount > 0 ? (
                      <Box sx={{ fontSize: changeOrderType.size.body, color: changeOrderStatus.warn, padding: '4px 12px' }}>
                        What the ChangeSet did to {plural(diff.droppedCount, 'Unit')} could not be read.
                      </Box>
                    ) : null}
                  </Box>
                  </DiffFoldsContext.Provider>
                )}
              />
            ) : null}
          </Box>
        </Box>
      </SummaryCard>

      {governed ? (
        <SectionCard label="ChangeSet close gates" title="Close gates">
          <ChangeSetGatesSection changeSet={changeSet} open={detail.open} gates={gates} closedBy={reviews.closedBy} />
        </SectionCard>
      ) : null}

      <SectionCard label="ChangeSet validation" title="Validation">
        <ChangeSetValidationSection validation={validation} open={detail.open} />
      </SectionCard>

      {release.status !== 'none' ? (
        <SectionCard label="ChangeSet release" title="Release">
          <ChangeSetReleaseSection release={release} />
        </SectionCard>
      ) : null}

      <SectionCard label="ChangeSet reviews" title="Reviews">
        <ChangeSetReviews
          reviews={reviews}
          changeSetSlug={slug}
          unitCount={detail.changedUnitIds.length}
          spaceCount={detail.changedSpaceIds.length}
          onNotice={onNotice}
        />
      </SectionCard>

      <ReviewConversation slugOf={(unitId) => slugByUnitId.get(unitId)} revealDiffs={revealDiffs} />

      {detail.changeOrders.length > 0 ? (
        <SectionCard label="ChangeOrders carrying this change" title="ChangeOrders carrying this change">
          <Box component="ul" data-testid="change-set-change-orders" sx={{ margin: 0, paddingLeft: '18px', fontSize: changeOrderType.size.prose }}>
            {detail.changeOrders.map((order) => (
              <li key={order.changeOrderId}>
                <Box component={RouterLink} to={changeOrderPath(order.spaceSlug, order.slug)} sx={{ fontFamily: changeOrderFontMono, color: changeOrderAction.ink }}>
                  {order.spaceSlug ? `${order.spaceSlug}/${order.slug}` : order.slug}
                </Box>
              </li>
            ))}
          </Box>
        </SectionCard>
      ) : null}

      {closeDialog ? (
        <CloseChangeSetDialog
          slug={slug}
          unitCount={detail.openUnitIds.length}
          spaceCount={detail.openSpaceIds.length}
          reviewStatus={status}
          gatesStatus={gatesStatus}
          error={closeError}
          closing={closing}
          onCancel={() => setCloseDialog(false)}
          onConfirm={() => void close()}
        />
      ) : null}

      {releaseDialog !== undefined ? (
        <ReleaseChangeSetDialog
          slug={slug}
          spaces={releaseDialog}
          releasing={releaseReads.releasing}
          error={releaseError}
          onCancel={() => setReleaseDialog(undefined)}
          onConfirm={() => void publishRelease()}
        />
      ) : null}

      {forceDialog && held ? (
        <ForceCloseChangeSetDialog
          slug={slug}
          gates={gates.gates}
          error={closeError}
          closing={closing}
          onCancel={() => setForceDialog(false)}
          onConfirm={(reason) => void close(reason)}
        />
      ) : null}
    </AnnounceContext.Provider>
    </ReviewCommentsProvider>
  );
}

/** The back link the detail view sits under. */
export function AllChangeSetsLink() {
  return (
    <Box sx={{ marginBottom: '12px' }}>
      <Box component={RouterLink} to={CHANGE_SETS_PATH} sx={{ fontSize: changeOrderType.size.prose, color: changeOrderInk.muted, textDecoration: 'none' }}>
        ← All ChangeSets
      </Box>
    </Box>
  );
}
