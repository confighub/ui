// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import AccountTreeOutlined from '@mui/icons-material/AccountTreeOutlined';
import BusinessOutlined from '@mui/icons-material/BusinessOutlined';
import CalendarTodayOutlined from '@mui/icons-material/CalendarTodayOutlined';
import CategoryOutlined from '@mui/icons-material/CategoryOutlined';
import ChangeHistoryOutlined from '@mui/icons-material/ChangeHistoryOutlined';
import CheckBoxOutlined from '@mui/icons-material/CheckBoxOutlined';
import CodeOutlined from '@mui/icons-material/CodeOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import FactCheckOutlined from '@mui/icons-material/FactCheckOutlined';
import FilterAltOutlined from '@mui/icons-material/FilterAltOutlined';
import FlashOnOutlined from '@mui/icons-material/FlashOnOutlined';
import FolderOutlined from '@mui/icons-material/FolderOutlined';
import FunctionsOutlined from '@mui/icons-material/FunctionsOutlined';
import HistoryOutlined from '@mui/icons-material/HistoryOutlined';
import LabelOutlined from '@mui/icons-material/LabelOutlined';
import LayersOutlined from '@mui/icons-material/LayersOutlined';
import LocalOfferOutlined from '@mui/icons-material/LocalOfferOutlined';
import NumbersOutlined from '@mui/icons-material/NumbersOutlined';
import PersonOutlineOutlined from '@mui/icons-material/PersonOutlineOutlined';
import PublicOutlined from '@mui/icons-material/PublicOutlined';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import StorageOutlined from '@mui/icons-material/StorageOutlined';
import TrackChangesOutlined from '@mui/icons-material/TrackChangesOutlined';
import TrendingUpOutlined from '@mui/icons-material/TrendingUpOutlined';
import UpdateOutlined from '@mui/icons-material/UpdateOutlined';
import VerifiedUserOutlined from '@mui/icons-material/VerifiedUserOutlined';
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined';
import WarningAmberOutlined from '@mui/icons-material/WarningAmberOutlined';
import WidgetsOutlined from '@mui/icons-material/WidgetsOutlined';

import type { FilterFieldType } from './types';

/**
 * Icon-only keys — not real filterable field types, so kept out of
 * `FilterFieldType` itself (which drives exhaustive `Record`s of actual
 * filter config, e.g. `FIELD_CONFIGS`/`FIELD_DESCRIPTIONS` in `operators.ts`,
 * that a non-filterable label key has nothing meaningful to fill in for).
 * Label keys the Components page singles out for their own icon
 * instead of the generic 'labels' one (`componentGroupFields.ts`'s
 * `SPECIAL_LABEL_ICONS`) — a later icon-selector UI replaces this fixed set.
 */
export type SpecialLabelIconKey = 'owner' | 'stage' | 'region' | 'department';

/**
 * Icon-only keys for the Components page's grouping levels that are not
 * filter fields either (`componentGroupFields.ts`'s `COMPONENT_ICON_MAP`).
 */
export type ComponentLevelIconKey = 'warnings' | 'changeWorkflow' | 'changeTracking' | 'upstreamComponent';

/** Every key `FIELD_ICONS`/`getChipIcon`'s `iconMap` can resolve. */
export type FieldIconKey = FilterFieldType | SpecialLabelIconKey | ComponentLevelIconKey;

/**
 * Icons for each filter field type, plus the icon-only keys above.
 */
export const FIELD_ICONS: Record<FieldIconKey, React.ReactNode> = {
  // Common fields
  space: <FolderOutlined fontSize="small" />,
  slug: <LabelOutlined fontSize="small" />,
  createdAt: <CalendarTodayOutlined fontSize="small" />,
  updatedAt: <UpdateOutlined fontSize="small" />,
  labels: <LocalOfferOutlined fontSize="small" />,
  annotations: <DescriptionOutlined fontSize="small" />,
  // Unit-specific fields
  toolchainType: <SettingsOutlined fontSize="small" />,
  target: <TrackChangesOutlined fontSize="small" />,
  unitId: <NumbersOutlined fontSize="small" />,
  headRevisionNum: <NumbersOutlined fontSize="small" />,
  lastReleasedRevisionNum: <NumbersOutlined fontSize="small" />,
  lastChangeDescription: <DescriptionOutlined fontSize="small" />,
  hiddenReason: <VisibilityOffOutlined fontSize="small" />,
  where: <CodeOutlined fontSize="small" />,
  whereData: <StorageOutlined fontSize="small" />,
  resourceType: <CategoryOutlined fontSize="small" />,
  // Computed Unit fields
  upgradeNeeded: <TrendingUpOutlined fontSize="small" />,
  unreleasedChanges: <ChangeHistoryOutlined fontSize="small" />,
  validationErrorsCount: <VerifiedUserOutlined fontSize="small" />,
  checkResult: <FactCheckOutlined fontSize="small" />,
  // Target-specific fields
  targetId: <TrackChangesOutlined fontSize="small" />,
  // Trigger-specific fields
  event: <FlashOnOutlined fontSize="small" />,
  functionName: <FunctionsOutlined fontSize="small" />,
  disabled: <CheckBoxOutlined fontSize="small" />,
  validating: <CheckBoxOutlined fontSize="small" />,
  triggerId: <FlashOnOutlined fontSize="small" />,
  // Space-specific fields
  spaceId: <NumbersOutlined fontSize="small" />,
  releaseTarget: <TrackChangesOutlined fontSize="small" />,
  component: <WidgetsOutlined fontSize="small" />,
  triggerFilter: <FilterAltOutlined fontSize="small" />,
  upstreamSpace: <FolderOutlined fontSize="small" />,
  // Link-specific fields
  updateType: <SettingsOutlined fontSize="small" />,
  autoUpdate: <CheckBoxOutlined fontSize="small" />,
  stale: <ChangeHistoryOutlined fontSize="small" />,
  toSpace: <FolderOutlined fontSize="small" />,
  // Special Space label keys (Components page only)
  owner: <PersonOutlineOutlined fontSize="small" />,
  stage: <LayersOutlined fontSize="small" />,
  region: <PublicOutlined fontSize="small" />,
  department: <BusinessOutlined fontSize="small" />,
  // Components grouping levels
  warnings: <WarningAmberOutlined fontSize="small" />,
  changeWorkflow: <AccountTreeOutlined fontSize="small" />,
  changeTracking: <HistoryOutlined fontSize="small" />,
  upstreamComponent: <ContentCopyOutlined fontSize="small" />,
  // Saved filter selection
};
