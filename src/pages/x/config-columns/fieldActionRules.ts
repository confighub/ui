// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/** Which actions the field panel offers. Kept free of React so it can be checked without a page. */
import { blameActionApplies } from '@/pages/unit-detail/components/blame/blameFields';
import type { BlameField, PathAnnotationList } from '@confighub/rtk-query';

/** What every action on the open Unit needs to know. */
export interface UnitActionContext {
  spaceId: string;
  unitId: string;
  hasUpstream: boolean;
  /** The Unit's guards; unset until it is read. */
  annotations?: PathAnnotationList;
  /** The ChangeSet a write names, when one is open on the Unit. */
  changeSetId?: string;
  /** Why nothing can be written now, such as a ChangeSet not yet confirmed. */
  blocked?: string;
}

/**
 * Whether Keep on merge is offered: on a Unit with an upstream, for a field not kept already. A
 * value a Link sets is kept by the Link's own guard.
 */
export const canKeepOnMerge = (field: BlameField, context: UnitActionContext): boolean =>
  context.hasUpstream &&
  !!context.annotations &&
  !!field.Path &&
  !field.Deleted &&
  !(field.Flags ?? []).includes('SetByLink') &&
  blameActionApplies.keep([field]);

/** Whether the panel has anything to say or offer about a field's guards. */
export const hasGuardSection = (field: BlameField, context: UnitActionContext): boolean =>
  Object.keys(field.Guards ?? {}).length > 0 || canKeepOnMerge(field, context);
