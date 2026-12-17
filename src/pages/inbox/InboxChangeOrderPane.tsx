// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useCallback, useMemo, useRef, useState } from 'react';

import type { InboxItem } from '@confighub/rtk-query';
import { Alert, Box, Skeleton, Typography } from '@mui/material';

import { changeOrderPath } from '../change-orders/changeOrderAddress';
import { SpaceLabelsContext } from '../change-orders/components/spaceLabelsContext';
import { ReviewCommentsProvider } from '../change-orders/review-comments/ReviewCommentsProvider';
import { useChangeOrderReviewComments } from '../change-orders/review-comments/useChangeOrderReviewComments';
import { useReviewDiffComments } from '../change-orders/review-comments/useReviewDiffComments';
import { AnnounceContext } from '../change-orders/reviews/announceContext';
import type {
  ReviewChoice,
  SubmitReviewOutcome,
} from '../change-orders/reviews/changeOrderReviewTypes';
import { useChangeOrderReviews } from '../change-orders/reviews/useStageReviews';
import { StageSection } from '../change-orders/stage/StageSection';
import { useChangeOrderConsoleChanges } from '../change-orders/useChangeOrderConsoleChanges';
import { useChangeOrderDetail } from '../change-orders/useChangeOrderDetail';
import { useChangeOrderHistory } from '../change-orders/useChangeOrderHistory';
import {
  changeWorkflowHref,
  changeWorkflowLabel,
  useChangeWorkflowNames,
} from '../change-orders/useChangeWorkflowNames';
import { useSharedDiffColumns } from '../change-orders/useSharedDiffColumns';
import { unitLinksHref } from '../unit-detail/unitDetailHrefs';
import { InboxAboutCard } from './InboxAboutCard';

export interface InboxChangeOrderPaneProps {
  item: InboxItem;
  askerName: string | undefined;
  /** A decision was recorded: the inbox reads its list again. */
  onRecorded: (result: ReviewChoice) => void;
  onNotice: (message: string) => void;
}

/**
 * A ChangeOrder review that waits for the caller: what the change is and why, then the Stage card
 * of the Stage whose gate waits, with its diff and its review, as the ChangeOrder page draws it.
 */
export function InboxChangeOrderPane({
  item,
  askerName,
  onRecorded,
  onNotice,
}: InboxChangeOrderPaneProps) {
  const detail = useChangeOrderDetail({
    space: item.SubjectSpaceSlug,
    slug: item.SubjectSlug,
    stage: item.Stage || undefined,
  });
  const history = useChangeOrderHistory(detail);
  const workflowNames = useChangeWorkflowNames();
  const workflowId = detail.consoleRow?.changeWorkflowId;
  const workflowHref = changeWorkflowHref(workflowId, workflowNames);
  const hrefForStage = useCallback(
    (stageId: string) => changeOrderPath(detail.spaceSlug, detail.slug, stageId),
    [detail.spaceSlug, detail.slug],
  );
  /*
   * A promotion review is on the card of the Stage it gates; a release review on the card of its
   * Stage. A sign-off (Final) is on no Stage card: its Stage is the last one, whose card would offer
   * another gate's review, so the pane sends it to the Complete step.
   */
  const isFinal = item.WaitsOn === 'Final';
  const stage = useMemo(
    () => (isFinal ? undefined : detail.stageStates.find((s) => s.stageId === item.Stage)),
    [isFinal, detail.stageStates, item.Stage],
  );
  const coReviews = useChangeOrderReviews(detail, { poll: true });
  const resolvedSpaceIds = useMemo(
    () => new Set(detail.progress.resolvedSpaceIds ?? []),
    [detail.progress.resolvedSpaceIds],
  );
  const changes = useChangeOrderConsoleChanges({
    changeOrderId: detail.changeOrderId,
    originSpaceIds: detail.originSpaceIds,
    fanOutSource: detail.fanOutSource,
    runsInvocation: detail.invocationSource !== undefined,
    inScopeSpaceIds: detail.inScopeSpaceIds,
    stages: detail.sequence.stages,
    selectedStageId: stage?.stageId ?? null,
    scopedSpaces: detail.scopedSpaces,
    resolvedSpaceIds,
    skip: !detail.found,
    invocationVersion: detail.invocation?.Version,
    updateType: detail.updateType,
  });
  const { columns: diffColumns, columnStyle } = useSharedDiffColumns();
  const unitLinksHrefFor = useCallback(
    (unit: { spaceId: string; unitId: string }, direction: 'from' | 'to') =>
      detail.updateType === 'Invoke'
        ? undefined
        : unitLinksHref(unit.spaceId, unit.unitId, {
            // An absent UpdateType is the server's default.
            updateType: detail.updateType || 'UpgradeUnit',
            otherSpacesOnly: true,
            direction,
          }),
    [detail.updateType],
  );
  const reviewComments = useChangeOrderReviewComments(
    detail.found ? detail.changeOrderId : undefined,
  );
  const diffCommentsFor = useReviewDiffComments(detail.found);
  const variantNameOf = useCallback(
    (unitId: string) => {
      const spaceId = changes.spaceIdByUnitId.get(unitId);
      return spaceId === undefined ? undefined : changes.spaceNameBySpaceId.get(spaceId);
    },
    [changes.spaceIdByUnitId, changes.spaceNameBySpaceId],
  );
  const rowKeyByUnitId = changes.matrix?.rowKeyByUnitId;
  const unitIdsByRowKey = useMemo(() => {
    const index = new Map<string, string[]>();
    for (const [unitId, key] of rowKeyByUnitId ?? [])
      index.set(key, [...(index.get(key) ?? []), unitId]);
    return index;
  }, [rowKeyByUnitId]);
  const approveRef = useRef<HTMLButtonElement>(null);
  const [announcement, setAnnouncement] = useState('');
  const onReviewRecorded = useCallback(
    (
      _outcome: Extract<SubmitReviewOutcome, { ok: true }>,
      _summary: unknown,
      result: ReviewChoice,
    ) => onRecorded(result),
    [onRecorded],
  );
  const onStageActed = useCallback(() => undefined, []);
  const now = Date.now();

  if (!detail.found) {
    if (detail.isLoading)
      return <Skeleton variant='rounded' height={240} data-testid='inbox-pane-loading' />;
    return (
      <Alert severity='error' data-testid='inbox-pane-error'>
        Could not read the ChangeOrder {item.SubjectSlug}.
      </Alert>
    );
  }

  return (
    <ReviewCommentsProvider
      reviews={reviewComments}
      revisionNumByUnitId={changes.reviewRevisionNumByUnitId}
      variantNameOf={variantNameOf}
    >
      <AnnounceContext.Provider value={setAnnouncement}>
        <SpaceLabelsContext.Provider value={detail.spaceLabelsOf}>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <InboxAboutCard
              item={item}
              askerName={askerName}
              description={detail.description}
              creatorUserId={detail.creatorUserId}
              createdAt={detail.createdAt}
            />
            {stage ? (
              <StageSection
                detail={detail}
                stage={stage}
                changes={changes}
                coReviews={coReviews}
                history={history}
                workflow={{
                  href: workflowHref,
                  label: changeWorkflowLabel(workflowId, workflowNames),
                }}
                hrefForStage={hrefForStage}
                hasComplete={false}
                diffDeps={{
                  unitLinksHrefFor,
                  diffColumns,
                  fallbackColumnStyle: columnStyle,
                  diffCommentsFor,
                  unitIdsByRowKey,
                }}
                approveRef={approveRef}
                now={now}
                announce={setAnnouncement}
                onReviewRecorded={onReviewRecorded}
                onNotice={onNotice}
                onStageActed={onStageActed}
              />
            ) : (
              <Typography
                variant='body2'
                color='text.secondary'
                data-testid='inbox-pane-no-stage'
              >
                {isFinal
                  ? 'Decide this sign-off on the Complete step of the ChangeOrder.'
                  : 'This review is not on a Stage card. Open the ChangeOrder to decide.'}
              </Typography>
            )}
          </Box>
          <Box role='status' aria-live='polite' sx={{ position: 'absolute', left: -9999 }}>
            {announcement}
          </Box>
        </SpaceLabelsContext.Provider>
      </AnnounceContext.Provider>
    </ReviewCommentsProvider>
  );
}
