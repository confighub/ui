// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import { buildColumns } from '@/components/data-grid/cells';
import { KeyValueListCell } from '@/components/entity-data-grid';
import { ColumnGroup, DynamicGroupConfig } from '@/components/entity-data-grid/column-groups-types';
import { CenteredTableCell } from '@/components/styled';
import {
  TRIGGER_SELECTION_STATUS_DISPLAY,
  type TriggerSelectionStatus,
} from '@/components/trigger-selection/useTriggerSelection';
import {
  PRIORITY_COLORS,
  formatControls,
  TRIGGER_PRIORITIES,
  type TriggerPriority,
} from '@/utility/triggerEnforcement';
import { ExtendedTriggerRead } from '@confighub/rtk-query';
import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';

export const TRIGGER_COLUMN_GROUPS: ColumnGroup[] = [
  {
    header: 'Core Identity',
    columns: ['Slug', 'TriggerID', 'Space', 'SpaceID', 'HiddenReason'],
  },
  {
    header: 'Selection',
    columns: ['Selection'],
  },
  {
    header: 'Configuration',
    columns: ['FunctionName', 'ToolchainType', 'Event'],
  },
  {
    header: 'Function Details',
    columns: ['Arguments'],
  },
  {
    header: 'Applies To',
    columns: ['WhereUnit', 'UnitFilter', 'WhereResource'],
  },
  {
    header: 'Other Data',
    columns: ['OtherUnits', 'OtherUnitSelections'],
  },
  {
    header: 'Infrastructure',
    columns: ['ChannelSlug', 'ChannelID'],
  },
  {
    header: 'Status',
    columns: ['Validating', 'Disabled', 'Warn', 'Priority', 'Controls'],
  },
  {
    header: 'Timestamps',
    columns: ['CreatedAt', 'UpdatedAt'],
  },
];

export const TRIGGER_DYNAMIC_GROUPS: DynamicGroupConfig[] = [
  {
    name: 'Labels',
    columnPrefix: 'Labels.',
  },
];

export interface TriggerSelectionCell {
  key: string;
  where?: string;
  filter?: string;
  whereResource?: string;
}

/** A selection as one line of text, as the grid searches and sorts it. */
const selectionText = (selection: TriggerSelectionCell): string =>
  [
    selection.where && `Where ${selection.where}`,
    selection.filter && `Filter ${selection.filter}`,
    selection.whereResource && `WhereResource ${selection.whereResource}`,
  ]
    .filter(Boolean)
    .join('; ');

export interface TriggerRowItem {
  id: string;
  Slug: string;
  TriggerID: string;
  SpaceID: string;
  Space: string;
  /** Where the name links: the edit drawer, on the page of the Space the Trigger is in */
  EditLink: string;
  /** Whether the Space or Target lists the Trigger, and whether it still selects it */
  Selection?: TriggerSelectionStatus;
  FunctionName: string;
  ToolchainType: string;
  Event: string;
  Arguments: string;
  ChannelSlug: string;
  ChannelID: string;
  Validating: boolean;
  Disabled: boolean;
  Warn: boolean;
  /** The priority of a validating Trigger's policy; none for another Trigger */
  Priority?: TriggerPriority;
  /** The controls a validating Trigger's policy covers, in full */
  Controls: string[];
  HiddenReason: string;
  CreatedAt: string;
  UpdatedAt: string;
  Labels: {
    [key: string]: string;
  };
  WhereUnit: string;
  /** The Unit Filter, named space/filter */
  UnitFilter: string;
  WhereResource: string;
  /** The Units the Trigger passes its function, as key=space/unit, comma-separated */
  OtherUnits: string;
  /** The selections each Space selecting the Trigger evaluates, by key, the filter named */
  OtherUnitSelections: TriggerSelectionCell[];
  _extendedTrigger?: ExtendedTriggerRead; // Store original for edit callback
}

export const createTriggerStaticColumns = () =>
  buildColumns<TriggerRowItem>({
    Slug: {
      type: 'link',
      headerName: 'Name',
      minWidth: 150,
      flex: 1.5,
      linkTo: (row) => row.EditLink,
      getText: (row) => row.Slug,
    },

    Selection: {
      type: 'custom',
      headerName: 'Selection',
      minWidth: 150,
      flex: 1,
      valueGetter: (row) => (row.Selection ? TRIGGER_SELECTION_STATUS_DISPLAY[row.Selection].label : ''),
      renderCell: (params) => {
        if (!params.row.Selection) return null;
        const display = TRIGGER_SELECTION_STATUS_DISPLAY[params.row.Selection];
        return (
          <CenteredTableCell>
            <Tooltip title={display.description} arrow>
              <Chip size='small' variant='outlined' color={display.color} label={display.label} />
            </Tooltip>
          </CenteredTableCell>
        );
      },
    },

    TriggerID: {
      type: 'uuid',
      headerName: 'Trigger ID',
      minWidth: 300,
      flex: 1.5,
    },

    Space: {
      type: 'link',
      headerName: 'Space',
      minWidth: 150,
      flex: 1,
      linkTo: (row) => `/spaces/${row.SpaceID}?tab=rules`,
      getText: (row) => row.Space,
    },

    SpaceID: {
      type: 'uuid',
      headerName: 'Space ID',
      minWidth: 300,
      flex: 1.5,
    },

    FunctionName: {
      type: 'string',
      headerName: 'Function Name',
      minWidth: 180,
      flex: 1.5,
    },

    ToolchainType: {
      type: 'string',
      headerName: 'Type',
      minWidth: 120,
      flex: 1,
    },

    ChannelSlug: {
      type: 'string',
      headerName: 'Channel',
      minWidth: 120,
      flex: 1,
    },

    ChannelID: {
      type: 'uuid',
      headerName: 'Channel ID',
      minWidth: 300,
      flex: 1.5,
    },

    Arguments: {
      type: 'custom',
      headerName: 'Arguments',
      minWidth: 150,
      flex: 1.5,
      valueGetter: (row) => row.Arguments,
      renderCell: (params) => (
        <CenteredTableCell>
          <KeyValueListCell value={params.row.Arguments} />
        </CenteredTableCell>
      ),
    },

    WhereUnit: {
      type: 'string',
      headerName: 'Where Unit',
      minWidth: 180,
      flex: 1.5,
    },

    UnitFilter: {
      type: 'string',
      headerName: 'Unit Filter',
      minWidth: 150,
      flex: 1,
    },

    WhereResource: {
      type: 'string',
      headerName: 'Where Resource',
      minWidth: 180,
      flex: 1.5,
    },

    OtherUnits: {
      type: 'custom',
      headerName: 'Other Units',
      minWidth: 180,
      flex: 1.5,
      valueGetter: (row) => row.OtherUnits,
      renderCell: (params) => (
        <CenteredTableCell>
          <KeyValueListCell value={params.row.OtherUnits} />
        </CenteredTableCell>
      ),
    },

    OtherUnitSelections: {
      type: 'custom',
      headerName: 'Other Unit Selections',
      minWidth: 180,
      flex: 1.5,
      valueGetter: (row) =>
        row.OtherUnitSelections.map((selection) => `${selection.key}: ${selectionText(selection)}`).join(', '),
      renderCell: (params) => (
        <CenteredTableCell sx={{ gap: 0.5, overflow: 'hidden' }}>
          {params.row.OtherUnitSelections.map((selection) => (
            <Tooltip key={selection.key} arrow title={selectionText(selection)}>
              <Chip size='small' variant='outlined' label={selection.key} />
            </Tooltip>
          ))}
        </CenteredTableCell>
      ),
    },

    Event: {
      type: 'string',
      headerName: 'Event',
      minWidth: 180,
      flex: 1,
    },

    Validating: {
      type: 'boolean',
      headerName: 'Validating',
      minWidth: 100,
      flex: 1,
    },

    Disabled: {
      type: 'boolean',
      headerName: 'Disabled',
      minWidth: 100,
      flex: 1,
      display: {
        true: () => <Chip size="small" color="error" label="Disabled" />,
        false: () => <Chip size="small" color="success" label="Enabled" />,
      },
    },

    Warn: {
      type: 'boolean',
      headerName: 'Warn',
      minWidth: 100,
      flex: 1,
      display: {
        true: () => <Chip size="small" color="warning" label="Warn" />,
        false: () => <Chip size="small" color="primary" label="Blocking" />,
      },
    },

    Priority: {
      type: 'custom',
      headerName: 'Priority',
      minWidth: 110,
      flex: 0.8,
      // Sorted most urgent first, with Unspecified, then non-validating Triggers, last.
      valueGetter: (row) => (row.Priority ? TRIGGER_PRIORITIES.indexOf(row.Priority) : TRIGGER_PRIORITIES.length),
      renderCell: (params) => {
        const priority = params.row.Priority;
        if (!priority || priority === 'Unspecified') return null;
        const colors = PRIORITY_COLORS[priority];
        return (
          <CenteredTableCell>
            <Chip size='small' label={priority} sx={{ bgcolor: colors.bg, color: colors.color, fontWeight: 600 }} />
          </CenteredTableCell>
        );
      },
    },

    Controls: {
      type: 'custom',
      headerName: 'Controls',
      minWidth: 120,
      flex: 1,
      // Every control, so that the grid's search finds one inside a run the cell shortens.
      valueGetter: (row) => row.Controls.join(','),
      renderCell: (params) => (
        <CenteredTableCell>{formatControls(params.row.Controls)}</CenteredTableCell>
      ),
    },

    CreatedAt: {
      type: 'dateTime',
      headerName: 'Created At',
      valueGetter: (row) => (row.CreatedAt ? new Date(row.CreatedAt) : null),
      minWidth: 120,
      flex: 1,
    },

    UpdatedAt: {
      type: 'dateTime',
      headerName: 'Updated At',
      valueGetter: (row) => (row.UpdatedAt ? new Date(row.UpdatedAt) : null),
      minWidth: 120,
      flex: 1,
    },
  });
