// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type { InboxItem } from '@confighub/rtk-query';
import { Alert, Skeleton } from '@mui/material';

import { ChangeSetDetailView } from '../change-sets/ChangeSetDetailView';
import { useChangeSetDetail } from '../change-sets/useChangeSetDetail';

/**
 * A ChangeSet review that waits for the caller: the ChangeSet page's view, with its description,
 * its Full diff and its review, so the caller decides in place.
 */
export function InboxChangeSetPane({
  item,
  onNotice,
}: {
  item: InboxItem;
  onNotice: (message: string) => void;
}) {
  const detail = useChangeSetDetail({ space: item.SubjectSpaceSlug, slug: item.SubjectSlug });
  if (detail.status === 'loading')
    return <Skeleton variant='rounded' height={240} data-testid='inbox-pane-loading' />;
  if (detail.status !== 'found') {
    return (
      <Alert severity='error' data-testid='inbox-pane-error'>
        Could not read the ChangeSet {item.SubjectSlug}.
      </Alert>
    );
  }
  return <ChangeSetDetailView detail={detail} onNotice={onNotice} />;
}
