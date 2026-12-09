// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { useCrumbName } from '@/components/trail/TrailProvider';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import {
  ActionButton,
  type EnablementRule,
  createEnablementRule,
} from '@/components/action-button/ActionButton';
import { DeleteOrArchiveDialog } from '@/components/delete-or-archive/DeleteOrArchiveDialog';
import { ErrorList } from '@/components/error-list/ErrorList';
import { Header } from '@/components/header/Header';
import { IncludeHiddenToggle } from '@/components/hidden-entities/IncludeHiddenToggle';
import { useLocalStorage } from '@/components/invoker/hooks/useLocalStorage';
import { bulkDeleteIncludeHidden, useIncludeHidden } from '@/components/hidden-entities/useIncludeHidden';
import { useQueryBuilder, extractLabelOptions } from '@/components/query-builder';
import { QueryErrorState } from '@/components/query-error-state/QueryErrorState';
import { Main } from '@/components/styled';
import { DetailsContainer } from '@/components/styled/index.tsx';
import { TriggerSelectionBar } from '@/components/trigger-selection/TriggerSelectionBar';
import { useTriggerSelection } from '@/components/trigger-selection/useTriggerSelection';
import { runChunkedBulkWrite } from '@/hooks/chunkedBulkWrite';
import { useApiErrorMessage } from '@/hooks/useApiErrorMessage';
import { useAppDispatch } from '@/hooks/useApp';
import { useEditDrawerUrl } from '@/hooks/useEditDrawerUrl';
import { AddTriggerDrawer } from '@/pages/space-detail/components/add-trigger-drawer/AddTriggerDrawer';
import { BulkEditTriggersDrawer } from '@/pages/space-detail/components/bulk-edit-triggers-drawer/BulkEditTriggersDrawer';
import { ConsoleLoading } from '@/pages/change-orders/components/ConsoleParts';
import { consoleTokens as T } from '@/pages/change-orders/consoleStyle';
import { requestTriggerCreation } from '@/state/slices/invokerRequest';
import { getApiErrorMessage } from '@/utility/error-functions';
import { sumMap } from '@/utility/object-functions';
import { SPACE_TRIGGER_VIEW_PARAM } from '@/utility/space-summary-counts';
import {
  type SpaceRead,
  type Trigger,
  type TriggerRead,
  useBulkDeleteTriggersMutation,
  useDeleteSpaceMutation,
  useGetSpaceQuery,
  useListAllTriggersQuery,
  useListSpacesQuery,
  usePatchSpaceMutation,
} from '@confighub/rtk-query';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';

import { AddUnitModal } from '../add-unit/AddUnitModal';
import { SpaceChangesTab } from './changes-tab/SpaceChangesTab';
import { SpaceConfigureTab } from './configure-tab/SpaceConfigureTab';
import { SpaceReleaseTab } from './release-tab/SpaceReleaseTab';
import {
  SPACE_SETTINGS_INCLUDE,
  SpaceSettingsForm,
} from './components/space-settings/SpaceSettingsForm';
import { CreateTriggerButton } from './components/create-trigger-button/CreateTriggerButton';
import { TriggersTable } from './components/triggers-table/TriggersTable';
import { SpaceHeader } from './header/SpaceHeader';
import { useModalStates } from './hooks/useModalStates';
import { GOVERN_TAB_GROUPS, RULES_TAB_GROUPS } from './model/spaceRules';
import { UNIT_NEED_PARAM, parseUnitNeed } from './model/unitNeeds';
import type { UnitNeed } from './model/statusWords';
import { SpaceRulesTab } from './rules-tab/SpaceRulesTab';
import { SpaceSettingsView } from './settings-tab/SpaceSettingsView';
import { TabGroupingToggle } from './TabGroupingToggle';
import {
  DEFAULT_TAB_GROUPING,
  SPACE_TABS,
  SPACE_TAB_PARAM,
  type SpaceTab,
  TAB_GROUPING_STORAGE_KEY,
  type TabGrouping,
  type TriggerManageView,
  isTriggersTab,
  parseSpaceTab,
  parseTabGrouping,
  parseTriggerManageView,
  tabIn,
  triggersTabOf,
  unitsTabOf,
  withSpaceTab,
} from './spaceTabs';
import { SpaceUnitsTab } from './units-tab/SpaceUnitsTab';

export interface ISpaceSettingsUpdateInput {
  Slug: string;
  Labels?: Record<string, string>;
  Annotations?: Record<string, string>;
}

/** The Space read: its settings' includes, and its upstream Space, which the header names. */
const SPACE_INCLUDE = `${SPACE_SETTINGS_INCLUDE},UpstreamSpaceID`;

const andWhere = (base: string, extra: string) => (extra ? `${base} AND ${extra}` : base);

/**
 * The Space page: what the Space is and whether it needs anyone (the header), then its tabs,
 * grouped by content or by intent as the reader picks (`spaceTabs.ts`).
 *
 * By content: Units lists every Unit, those that need someone first; Changes is its history;
 * Rules holds its Triggers, Filters, Views and Tags, and behind "Manage Triggers" the full Trigger
 * table; Settings shows its settings to read, then to edit.
 *
 * By intent: Configure lists the Units; Release holds what ships and what shipped; Govern holds
 * the Triggers, with the same full Trigger table behind "Manage Triggers"; Settings as above.
 * Only the open tab reads its data.
 */
export const SpaceDetailPage = () => {
  const { id = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const [storedGrouping, setStoredGrouping] = useLocalStorage<TabGrouping>(
    TAB_GROUPING_STORAGE_KEY,
    DEFAULT_TAB_GROUPING,
  );
  const grouping = parseTabGrouping(storedGrouping);
  const tab = parseSpaceTab(searchParams, grouping);
  const manageView: TriggerManageView | undefined = isTriggersTab(tab)
    ? parseTriggerManageView(searchParams)
    : undefined;
  const need = parseUnitNeed(searchParams.get(UNIT_NEED_PARAM));
  const [serverError, setServerError] = useState<Array<string>>([]);
  const [isEditingSettings, setIsEditingSettings] = useState(false);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  const { modalStates, updateModalState } = useModalStates();
  const [selectedTriggers, setSelectedTriggers] = useState<Array<string>>([]);
  // The selection's include_hidden for a bulk delete, from the selected Triggers the list holds.
  const [selectedTriggersIncludeHidden, setSelectedTriggersIncludeHidden] = useState<string | undefined>();
  const { editEntityId, isDrawerOpen, openEditDrawer, closeEditDrawer } = useEditDrawerUrl();
  const [isUnitAddOpen, setIsUnitAddOpen] = useState(false);

  const [bulkDeleteTrigger] = useBulkDeleteTriggersMutation();
  const [deleteSpace, { isSuccess: isDeleteSuccess, error: deleteError }] = useDeleteSpaceMutation();
  const [patchSpace, { isLoading: isRefreshingTriggers, error: refreshTriggersError }] =
    usePatchSpaceMutation();

  const { data, isLoading: isSpaceLoading, error: spaceError, refetch: refetchSpace } = useGetSpaceQuery({
    spaceId: id,
    summary: true,
    include: SPACE_INCLUDE,
  });
  const space = data?.Space;

  const formatError = (message: string) => setServerError([message]);

  useApiErrorMessage(deleteError, isDeleteSuccess, formatError, {
    onSuccess: () => navigate('/spaces'),
    onError: () => updateModalState('isDeleteSpaceModalOpen', false),
  });

  const changeGrouping = (next: TabGrouping) => {
    setStoredGrouping(next);
    if (searchParams.has(SPACE_TAB_PARAM)) {
      setSearchParams(withSpaceTab(searchParams, tabIn(tab, next)), { replace: true });
    }
  };

  // The address of this page with another tab open, as a real link.
  const tabHref = (next: SpaceTab) => `?${withSpaceTab(searchParams, next).toString()}`;
  const showNeed = (next: UnitNeed) => {
    const params = withSpaceTab(searchParams, unitsTabOf(grouping));
    params.set(UNIT_NEED_PARAM, next);
    setSearchParams(params);
  };

  // Deleted in chunks, as on the page of every Trigger. When any fails the selection stays, so
  // Delete can be tried again.
  const onTriggerDeleted = async (archive: boolean) => {
    const failures = await runChunkedBulkWrite(
      'TriggerID',
      selectedTriggers,
      (where) => bulkDeleteTrigger({ where, includeHidden: selectedTriggersIncludeHidden, archive }).unwrap(),
      (error) => getApiErrorMessage(error, `The Triggers could not be ${archive ? 'archived' : 'deleted'}.`),
    );
    updateModalState('isTriggerDeleteModalOpen', false);
    setServerError(failures);
    if (failures.length === 0) {
      setSelectedTriggers([]);
      setSelectedTriggersIncludeHidden(undefined);
    }
  };

  const onSpaceDeleted = (archive: boolean) => {
    deleteSpace({ spaceId: id, archive });
  };

  // The Triggers that reside in the Space, for the edit drawers and the filter's options
  const { includeHidden, setIncludeHidden, includeHiddenParam } = useIncludeHidden();
  const { data: allTriggersData, refetch: refetchTriggers } = useListAllTriggersQuery({
    where: `SpaceID = '${id}'`,
    include: 'SpaceID',
    includeHidden: includeHiddenParam,
  });

  // Creating, changing or deleting a Trigger in the Space re-lists the Triggers the Space applies,
  // so the Space is reread when its Triggers change.
  const ownTriggersKey = (allTriggersData || [])
    .map((t) => `${t.Trigger?.TriggerID}:${t.Trigger?.Version}`)
    .join(',');
  const lastOwnTriggersKey = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (allTriggersData === undefined) return;
    if (lastOwnTriggersKey.current !== undefined && lastOwnTriggersKey.current !== ownTriggersKey) {
      refetchSpace();
    }
    lastOwnTriggersKey.current = ownTriggersKey;
  }, [allTriggersData, ownTriggersKey, refetchSpace]);

  // How the Triggers the Space applies compare with those its selector matches now. Read only for
  // the full Trigger table, which shows it.
  const triggerSelection = useTriggerSelection({
    selector: space,
    ownSpaceId: id,
    skip: !space || manageView === undefined,
  });

  const refreshTriggers = async () => {
    await patchSpace({ spaceId: id, refreshTriggers: true, body: {} });
    refetchSpace();
    triggerSelection.refetch();
  };

  const triggerToEdit = useMemo(() => {
    if (!editEntityId) return undefined;
    return allTriggersData?.find((t) => t.Trigger?.TriggerID === editEntityId)?.Trigger;
  }, [editEntityId, allTriggersData]);

  const triggerLabelOptions = useMemo(
    () => extractLabelOptions((allTriggersData || []).map((t) => t.Trigger)),
    [allTriggersData],
  );
  const triggerAnnotationOptions = useMemo(
    () => extractLabelOptions((allTriggersData || []).map((t) => ({ Labels: t.Trigger?.Annotations }))),
    [allTriggersData],
  );

  // Applied Triggers may reside in any Space, so the Space filter offers them all. Read only for
  // the full Trigger table's filter.
  const { data: spacesData = [] } = useListSpacesQuery({}, { skip: manageView === undefined });
  const spacesForFilter = useMemo(
    () =>
      spacesData
        .filter((s) => s.Space?.SpaceID)
        .map((s) => ({ id: s.Space!.SpaceID!, name: s.Space!.Slug || '', labels: s.Space!.Labels })),
    [spacesData],
  );

  const triggerSlugOptions = useMemo(
    () =>
      (allTriggersData || [])
        .map((t) => ({ slug: t.Trigger?.Slug || '', spaceName: space?.DisplayName || space?.Slug || '' }))
        .filter((s) => s.slug),
    [allTriggersData, space?.DisplayName, space?.Slug],
  );

  const { QueryBuilderElement, whereClause: triggerFilter, clearFilters } = useQueryBuilder({
    entityType: 'Trigger',
    spaces: spacesForFilter,
    slugs: triggerSlugOptions,
    labelOptions: triggerLabelOptions,
    annotationOptions: triggerAnnotationOptions,
    syncToUrl: true,
  });

  const triggerListWhere =
    manageView === 'applied'
      ? andWhere(`TriggerID IN (${triggerSelection.allIds.map((tid) => `'${tid}'`).join(',')})`, triggerFilter)
      : andWhere(`SpaceID = '${id}'`, triggerFilter);

  /** Opens the full Trigger table on the Rules or Govern tab, or, with undefined, goes back to that tab's table. */
  const setManageView = (view: TriggerManageView | undefined) => {
    setSelectedTriggers([]);
    setSelectedTriggersIncludeHidden(undefined);
    const params = withSpaceTab(searchParams, triggersTabOf(grouping));
    if (view) params.set(SPACE_TRIGGER_VIEW_PARAM, view);
    else params.delete(SPACE_TRIGGER_VIEW_PARAM);
    setSearchParams(params);
    if (view === 'applied') triggerSelection.refetch();
  };

  // Triggers are made from the function invoker: a function, its arguments, saved as a Trigger.
  const openInvokerToCreateTrigger = () => {
    dispatch(requestTriggerCreation({ spaceId: id }));
  };

  const triggersToEdit = useMemo(
    () =>
      selectedTriggers
        .map((triggerId) => allTriggersData?.find((t) => t.Trigger?.TriggerID === triggerId)?.Trigger)
        .filter(Boolean) as TriggerRead[],
    [selectedTriggers, allTriggersData],
  );

  const deleteTriggerEnablementRule = useMemo<EnablementRule[]>(
    () => [createEnablementRule(selectedTriggers.length === 0, 'Select at least one trigger to delete.')],
    [selectedTriggers.length],
  );
  const editTriggerEnablementRule = useMemo<EnablementRule[]>(
    () => [createEnablementRule(selectedTriggers.length === 0, 'Select at least one trigger to update.')],
    [selectedTriggers.length],
  );

  useCrumbName(space?.Slug);

  const triggerCountInSpace = allTriggersData?.length ?? sumMap(data?.TriggerCountByEventType);

  // The Trigger Filter may reside in another Space, so it is named with its Space.
  const triggerFilterSpaceSlug = spacesForFilter.find((s) => s.id === data?.TriggerFilter?.SpaceID)?.name;
  const triggerFilterName = data?.TriggerFilter
    ? [triggerFilterSpaceSlug, data.TriggerFilter.Slug].filter(Boolean).join('/')
    : undefined;

  // The full Trigger table keeps its actions in the trail bar, as the Triggers tab had them. The
  // rest of the page has none: Delete Space is the last row of Settings.
  const triggerHeader =
    manageView !== undefined ? (
      <Header
        addButton={
          <CreateTriggerButton
            onCreateInInvoker={openInvokerToCreateTrigger}
            onCreateWithForm={() => updateModalState('isAddTriggerModalOpen', true)}
          />
        }
        editButton={
          manageView === 'space' ? (
            <ActionButton
              buttonText='Update'
              onButtonClick={() => updateModalState('isBulkEditTriggerModalOpen', true)}
              enablementRules={editTriggerEnablementRule}
            />
          ) : undefined
        }
        deleteButton={
          manageView === 'space' ? (
            <ActionButton
              buttonText='Delete Trigger'
              onButtonClick={() => updateModalState('isTriggerDeleteModalOpen', true)}
              enablementRules={deleteTriggerEnablementRule}
            />
          ) : undefined
        }
      />
    ) : null;

  const fullTriggerTable = (
    <>
      <Box sx={{ px: 2, pt: 1.5, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Box
          component={RouterLink}
          to={tabHref(triggersTabOf(grouping))}
          onClick={(event: React.MouseEvent) => {
            event.preventDefault();
            setManageView(undefined);
          }}
          data-testid='back-to-rules'
          sx={{ fontSize: 12.5, fontWeight: 600, color: 'primary.main', textDecoration: 'none' }}
        >
          ‹ {SPACE_TABS[grouping].find((t) => t.id === triggersTabOf(grouping))?.label}
        </Box>
        <ToggleButtonGroup
          size='small'
          exclusive
          color='primary'
          value={manageView}
          onChange={(_, view: TriggerManageView | null) => view && setManageView(view)}
        >
          <ToggleButton value='space' data-testid='triggers-in-space-toggle'>
            In this Space ({triggerCountInSpace})
          </ToggleButton>
          <ToggleButton value='applied' data-testid='triggers-applied-toggle'>
            Applied to this Space ({triggerSelection.appliedCount})
          </ToggleButton>
        </ToggleButtonGroup>
      </Box>
      {manageView === 'applied' && (
        <Box sx={{ px: 1.5, pt: 1 }}>
          <TriggerSelectionBar
            entityName='Space'
            whereTrigger={space?.WhereTrigger}
            triggerFilterName={triggerFilterName}
            selection={triggerSelection}
            onRefresh={refreshTriggers}
            isRefreshing={isRefreshingTriggers}
            refreshError={
              refreshTriggersError
                ? getApiErrorMessage(refreshTriggersError, 'The Triggers could not be refreshed.')
                : undefined
            }
          />
        </Box>
      )}
      <TriggersTable
        key={manageView}
        spaceID={id}
        where={triggerListWhere}
        skip={manageView === 'applied' && triggerSelection.allIds.length === 0}
        selectedRows={selectedTriggers}
        onRowSelected={
          manageView === 'space'
            ? (ids: Array<string>, triggers: Array<Trigger>) => {
                setSelectedTriggers(ids);
                setSelectedTriggersIncludeHidden(bulkDeleteIncludeHidden(triggers));
              }
            : undefined
        }
        onAddTrigger={manageView === 'space' ? openInvokerToCreateTrigger : undefined}
        isFiltered={!!triggerFilter}
        onClearFilter={clearFilters}
        filterElement={QueryBuilderElement}
        selectionStatusById={manageView === 'applied' ? triggerSelection.statusById : undefined}
        persistenceKey={manageView === 'applied' ? 'applied-triggers-table' : 'triggers-table'}
        // The applied Triggers are named by ID, which lists hidden ones anyway.
        includeHidden={manageView === 'space' ? includeHiddenParam : undefined}
        customToolbarActions={
          manageView === 'space' ? (
            <IncludeHiddenToggle includeHidden={includeHidden} onChange={setIncludeHidden} entities='triggers' />
          ) : undefined
        }
        emptyState={
          manageView === 'applied' ? (
            <Typography variant='body2' color='text.secondary' sx={{ px: 1.5, py: 1 }}>
              No Triggers apply to this Space.
            </Typography>
          ) : undefined
        }
      />
    </>
  );

  const settingsTab = isEditingSettings ? (
    <Box sx={{ p: 2 }}>
      <Button size='small' variant='text' onClick={() => setIsEditingSettings(false)} sx={{ mb: 1 }}>
        ‹ Back to settings
      </Button>
      {data && (
        <SpaceSettingsForm
          extendedSpace={data}
          setServerError={formatError}
          onSpaceUpdated={() => {
            refetchSpace();
            setIsEditingSettings(false);
          }}
          onShowAppliedTriggers={() => setManageView('applied')}
        />
      )}
    </Box>
  ) : data ? (
    <SpaceSettingsView
      extendedSpace={data}
      onEdit={() => setIsEditingSettings(true)}
      onDelete={() => updateModalState('isDeleteSpaceModalOpen', true)}
    />
  ) : null;

  return (
    <DetailsContainer>
      {triggerHeader}
      <Main>
        <ErrorList errors={serverError} onClose={() => setServerError([])} />
        {isSpaceLoading ? (
          <ConsoleLoading testId='space-page-loading' />
        ) : spaceError ? (
          <QueryErrorState error={spaceError} onRetry={refetchSpace} context='Space' endpoint='GET /space/{space_id}' />
        ) : data && space ? (
          <>
            <SpaceHeader extendedSpace={data} onShowNeed={showNeed} />
            <Box
              sx={{
                position: 'sticky',
                top: 0,
                zIndex: 2,
                display: 'flex',
                alignItems: 'flex-end',
                gap: 2,
                background: T.surface,
                borderBottom: `1px solid ${T.line}`,
                px: 2,
                pr: '28px',
              }}
            >
              <Box component='nav' aria-label='Space' sx={{ flex: 1, minWidth: 0 }}>
                <Tabs
                  value={tab}
                  variant='scrollable'
                  scrollButtons={false}
                  sx={{
                    minHeight: 40,
                    // The row draws the line, under the toggle too.
                    borderBottom: 0,
                    '& .MuiTab-root': { minHeight: 40, px: 1.5 },
                    // Tab names are read, so not the theme's pale t3.
                    '& .MuiTab-root:not(.Mui-selected)': { color: 'text.secondary' },
                  }}
                >
                  {SPACE_TABS[grouping].map((t) => (
                    <Tab
                      key={t.id}
                      value={t.id}
                      label={t.label}
                      component={RouterLink}
                      to={tabHref(t.id)}
                      data-testid={`space-tab-${t.id}`}
                    />
                  ))}
                </Tabs>
              </Box>
              <TabGroupingToggle value={grouping} onChange={changeGrouping} />
            </Box>
            {tab === 'units' && (
              <SpaceUnitsTab space={space} need={need} onAddUnit={() => setIsUnitAddOpen(true)} />
            )}
            {tab === 'configure' && (
              <SpaceConfigureTab
                extendedSpace={data}
                need={need}
                onAddUnit={() => setIsUnitAddOpen(true)}
              />
            )}
            {/* Changes is in both groupings. */}
            {tab === 'changes' && <SpaceChangesTab space={space} />}
            {tab === 'release' && (
              <SpaceReleaseTab
                extendedSpace={data}
                onEditTrigger={openEditDrawer}
                onCreateTrigger={openInvokerToCreateTrigger}
                onManageTriggers={() => setManageView('space')}
              />
            )}
            {isTriggersTab(tab) &&
              (manageView !== undefined ? (
                fullTriggerTable
              ) : (
                <SpaceRulesTab
                  key={tab}
                  extendedSpace={data}
                  groups={tab === 'govern' ? GOVERN_TAB_GROUPS : RULES_TAB_GROUPS}
                  label={tab === 'govern' ? 'What governs this Space' : 'Rules of this Space'}
                  onEditTrigger={openEditDrawer}
                  onCreateTrigger={openInvokerToCreateTrigger}
                  onManageTriggers={() => setManageView('space')}
                />
              ))}
            {tab === 'settings' && settingsTab}
          </>
        ) : null}
        <AddTriggerDrawer
          key={triggerToEdit?.TriggerID || 'new'}
          isOpen={(isDrawerOpen && !!triggerToEdit) || modalStates.isAddTriggerModalOpen}
          onClose={() => {
            closeEditDrawer();
            updateModalState('isAddTriggerModalOpen', false);
          }}
          onTriggerCreated={() => {
            closeEditDrawer();
            updateModalState('isAddTriggerModalOpen', false);
          }}
          onTriggerUpdated={() => {
            closeEditDrawer();
            updateModalState('isAddTriggerModalOpen', false);
          }}
          existingTrigger={triggerToEdit}
          orgID={space?.OrganizationID || ''}
          spaceId={id || ''}
        />
        <BulkEditTriggersDrawer
          isOpen={modalStates.isBulkEditTriggerModalOpen}
          onClose={() => updateModalState('isBulkEditTriggerModalOpen', false)}
          triggersToEdit={triggersToEdit}
          refresh={refetchTriggers}
        />
        <DeleteOrArchiveDialog
          open={modalStates.isTriggerDeleteModalOpen}
          onClose={() => updateModalState('isTriggerDeleteModalOpen', false)}
          onConfirm={onTriggerDeleted}
          description='Archive or permanently delete the selected Triggers?'
          title='Delete Triggers'
        />
        <DeleteOrArchiveDialog
          open={modalStates.isDeleteSpaceModalOpen}
          onClose={() => updateModalState('isDeleteSpaceModalOpen', false)}
          onConfirm={onSpaceDeleted}
          description={`Archive or permanently delete ${space?.DisplayName || space?.Slug}?`}
          title='Delete Space'
        />
        {space && (
          <AddUnitModal isOpen={isUnitAddOpen} onClose={() => setIsUnitAddOpen(false)} spaces={[space as SpaceRead]} />
        )}
      </Main>
    </DetailsContainer>
  );
};

export default SpaceDetailPage;
