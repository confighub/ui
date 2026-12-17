// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet, Link as RouterLink, useLocation } from 'react-router-dom';
import { visuallyHidden } from '@mui/utils';

import { ConfigHubIcon } from '@/components/icons/ConfigHubIcon';
import { DiscordIcon } from '@/components/icons/DiscordIcon';
import { fadeIn } from '@/components/styled';
import { useAppDispatch, useAppSelector } from '@/hooks/useApp';
import { useInvokerSidebar } from '@/hooks/useInvokerSidebar';
import { ActiveChangeProvider } from '@/components/change-panel/ActiveChangeProvider';
import { OPEN_CHANGE_PANEL_EVENT } from '@/components/change-panel/activeChange';
import { closeAlert, selectAlert } from '@/state/slices/alert';
import { selectInvokerOpenSeq, selectInvokerRequestSeq } from '@/state/slices/invokerRequest';
import { removeAllSelectedUnits, selectSelectedUnits, setSelectedUnits } from '@/state/slices/selectedUnits';
import { selectTourId, selectTourStatus } from '@/state/slices/tourSlice';
import { TOP_NAV_HEIGHT } from '@/utility/constants';
import { InboxEntry } from '@/components/inbox-entry/InboxEntry';
import { UserSection } from '@/components/user-section/UserSection';
import { useUserInfo } from '@/components/authenticated-context/AuthenticatedContext';
import { LeaveGuardProvider } from '@/components/trail/LeaveGuard';
import { TrailBar } from '@/components/trail/TrailBar';
import { TrailProvider } from '@/components/trail/TrailProvider';
import { useSameTabLinks } from '@/components/trail/useSameTabLinks';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import DataObjectIcon from '@mui/icons-material/DataObject';
import DeviceHubIcon from '@mui/icons-material/DeviceHub';
import DifferenceIcon from '@mui/icons-material/Difference';
import ExploreIcon from '@mui/icons-material/Explore';
import FlashOnOutlinedIcon from '@mui/icons-material/FlashOnOutlined';
import LinkIcon from '@mui/icons-material/Link';
import FolderCopyIcon from '@mui/icons-material/FolderCopy';
import LocalLibraryIcon from '@mui/icons-material/LocalLibrary';
import PolicyIcon from '@mui/icons-material/Policy';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import RocketLaunchIcon from '@mui/icons-material/RocketLaunch';
import SchemaIcon from '@mui/icons-material/Schema';
import SearchIcon from '@mui/icons-material/Search';
import Storage from '@mui/icons-material/Storage';
import TravelExploreIcon from '@mui/icons-material/TravelExplore';
import ViewColumnOutlinedIcon from '@mui/icons-material/ViewColumnOutlined';
import ViewListIcon from '@mui/icons-material/ViewList';
import WorkspacesIcon from '@mui/icons-material/Workspaces';
import Alert from '@mui/material/Alert';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ClickAwayListener from '@mui/material/ClickAwayListener';
import Divider from '@mui/material/Divider';
import ListSubheader from '@mui/material/ListSubheader';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Popper from '@mui/material/Popper';
import Slide, { SlideProps } from '@mui/material/Slide';
import Snackbar from '@mui/material/Snackbar';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import { styled, useTheme } from '@mui/material/styles';

import { InvokerSidebar } from '@/components/right-sidebar';
import { GettingStartedSection } from './GettingStartedSection';
import { INavItem } from './NavGroup';

// ============================================================================
// CONSTANTS
// ============================================================================

const RUST = '#ba3d03';

// ============================================================================
// STYLED COMPONENTS
// ============================================================================

const Container = styled('div')`
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
  background-color: ${RUST};
`;

const ContentRow = styled('div')`
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  border-top-left-radius: 6px;
  border-top-right-radius: 6px;
  background-color: rgb(249, 250, 251);
`;

const MainContent = styled('main')(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minWidth: 0,
  width: '100%',
  animation: `${fadeIn} 1.5s ease-in`,
  height: '100%',
  backgroundColor: 'rgb(249, 250, 251)',
  transition: theme.transitions.create(['width', 'margin'], {
    easing: theme.transitions.easing.sharp,
    duration: theme.transitions.duration.leavingScreen,
  }),
  overflow: 'hidden',
}));

const ContentArea = styled(Box)({
  flex: 1,
  display: 'flex',
  width: '100%',
  minHeight: 0,
  overflow: 'auto',
});

// ============================================================================
// TOP NAV ITEM COMPONENTS
// ============================================================================

/**
 * Horizontal nav button for top AppBar — handles local routes, external links,
 * and onClick actions. Active route gets a subtle highlight.
 */
/**
 * Below `width` px a top-bar label is hidden from view and kept for screen readers, so the bar's
 * right end (the inbox entry and the account) stays on screen; the icon and its title remain.
 */
const labelHiddenBelow = (width: number) => ({
  [`@media (max-width: ${width - 0.02}px)`]: {
    minWidth: 0,
    px: 1,
    '& .MuiButton-startIcon': { mx: 0 },
    '& [data-label]': visuallyHidden,
  },
});

const TopNavButton = memo(({ item, iconOnlyBelow }: { item: INavItem; iconOnlyBelow?: number }) => {
  const location = useLocation();

  const isActive =
    !!item.navigate &&
    !item.external &&
    (location.pathname === item.navigate ||
      location.pathname.startsWith(item.navigate + '/'));

  const buttonProps = {
    color: 'inherit' as const,
    size: 'small' as const,
    startIcon: item.component,
    sx: {
      textTransform: 'none',
      fontWeight: isActive ? 600 : 400,
      bgcolor: isActive ? 'rgba(255,255,255,0.15)' : 'transparent',
      borderRadius: 1,
      px: 1.5,
      py: 0.75,
      whiteSpace: 'nowrap',
      flexShrink: 0,
      '&:hover': {
        bgcolor: isActive ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.1)',
      },
      ...(iconOnlyBelow === undefined ? {} : labelHiddenBelow(iconOnlyBelow)),
    },
    ...(iconOnlyBelow === undefined ? {} : { title: item.text }),
  };
  const label =
    iconOnlyBelow === undefined ? (
      item.text
    ) : (
      <Box component='span' data-label>
        {item.text}
      </Box>
    );

  if (!item.onClick && item.navigate && item.external) {
    return (
      <Button {...buttonProps} href={item.navigate} target='_blank' rel='noopener noreferrer'>
        {label}
      </Button>
    );
  }
  if (!item.onClick && item.navigate) {
    return (
      <Button {...buttonProps} component={RouterLink} to={item.navigate}>
        {label}
      </Button>
    );
  }
  return (
    <Button {...buttonProps} onClick={item.onClick}>
      {label}
    </Button>
  );
});

TopNavButton.displayName = 'TopNavButton';

/**
 * Dropdown button ("Changes", "Explorers") — opens an MUI Menu listing sub-items.
 * Highlights when the current route matches any child route.
 */
const TopNavMenuButton = memo(({ item }: { item: INavItem }) => {
  const location = useLocation();
  const [anchor, setAnchor] = useState<null | HTMLElement>(null);

  const hasActiveChild = item.subItems?.some(
    (sub) =>
      !!sub.navigate &&
      (location.pathname === sub.navigate ||
        location.pathname.startsWith(sub.navigate + '/')),
  );

  const handleOpen = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    setAnchor(e.currentTarget);
  }, []);

  const handleClose = useCallback(() => {
    setAnchor(null);
  }, []);

  return (
    <>
      <Button
        color='inherit'
        size='small'
        startIcon={item.component}
        endIcon={<ArrowDropDownIcon />}
        onClick={handleOpen}
        sx={{
          textTransform: 'none',
          fontWeight: hasActiveChild ? 600 : 400,
          bgcolor: hasActiveChild
            ? 'rgba(255,255,255,0.15)'
            : anchor
              ? 'rgba(255,255,255,0.1)'
              : 'transparent',
          borderRadius: 1,
          px: 1.5,
          py: 0.75,
          whiteSpace: 'nowrap',
          flexShrink: 0,
          '&:hover': {
            bgcolor: 'rgba(255,255,255,0.1)',
          },
        }}
      >
        {item.text}
      </Button>
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={handleClose}
        slotProps={{
          paper: {
            elevation: 4,
            sx: { mt: 0.5, minWidth: 210, borderRadius: 1 },
          },
        }}
        transformOrigin={{ horizontal: 'left', vertical: 'top' }}
        anchorOrigin={{ horizontal: 'left', vertical: 'bottom' }}
      >
        {/* A flat list, not fragments: MenuList moves focus only over its direct children, and
            skips the headings, which have no tabindex. A heading is not a menu item, so it has
            role="presentation". */}
        {item.subItems?.flatMap((sub, index) => {
          const isSubActive =
            !!sub.navigate &&
            (location.pathname === sub.navigate ||
              location.pathname.startsWith(sub.navigate + '/'));
          const startsGroup = sub.group !== undefined && sub.group !== item.subItems?.[index - 1]?.group;

          return [
            ...(startsGroup
              ? [
                  <ListSubheader
                    key={`group-${index}-${sub.group}`}
                    role='presentation'
                    disableSticky
                    sx={{ fontSize: 11.5, fontWeight: 700, lineHeight: '28px', color: 'text.secondary', mt: index === 0 ? 0 : 0.5 }}
                  >
                    {sub.group}
                  </ListSubheader>,
                ]
              : []),
            <MenuItem
              key={sub.text}
              component={RouterLink}
              to={sub.navigate ?? ''}
              onClick={handleClose}
              selected={isSubActive}
              sx={{ gap: 1.5, py: 1, minHeight: 40, color: 'text.secondary' }}
            >
              {sub.component}
              <Typography
                variant='body2'
                sx={{ fontWeight: isSubActive ? 600 : 400, color: 'text.primary' }}
              >
                {sub.text}
              </Typography>
            </MenuItem>,
          ];
        })}
      </Menu>
    </>
  );
});

TopNavMenuButton.displayName = 'TopNavMenuButton';

// ============================================================================
// NAVIGATION CONFIGURATION
// ============================================================================

/**
 * Whether the ChangeOrders nav entry is shown.
 *
 * ON, by an explicit product decision taken with the limitation in view. The
 * console is covered by `ui/tests/change-orders-console.spec.ts`, which also
 * checks this entry, but on a server that does not return `InScopeSpaceIDs`
 * every row reports "Not reported" rather than its stages. That was the reason
 * this stayed off — the first impression it gives someone without context. The
 * user has seen that state and the populated-render evidence, and asked for the
 * entry anyway.
 *
 * Kept as a flag rather than inlined so it can go back to `false` in one
 * character if the data gap turns out to be longer-lived than expected.
 */
const SHOW_CHANGE_ORDERS_NAV = true;

const ConfigurationItems: INavItem[] = [
  {
    text: 'Components',
    component: <AccountTreeIcon sx={{ color: 'white' }} />,
    navigate: `/components`,
    disable: false,
  },
  {
    text: 'Targets',
    component: <Storage sx={{ color: 'white' }} />,
    navigate: `/target-overview`,
    disable: false,
  },
  {
    text: 'Releases',
    component: <CalendarMonthIcon sx={{ color: 'white' }} />,
    navigate: `/releases`,
    disable: false,
  },
  {
    text: 'Validation',
    component: <PolicyIcon sx={{ color: 'white' }} />,
    navigate: `/validation`,
    disable: false,
  },
  {
    text: 'Changes',
    component: <WorkspacesIcon sx={{ color: 'white' }} />,
    disable: false,
    subItems: [
      ...(SHOW_CHANGE_ORDERS_NAV
        ? [
            {
              text: 'ChangeOrders',
              component: <RocketLaunchIcon sx={{ fontSize: 18 }} />,
              navigate: `/change-orders`,
              disable: false,
            },
          ]
        : []),
      {
        text: 'ChangeSets',
        component: <DifferenceIcon sx={{ fontSize: 18 }} />,
        navigate: `/change-sets`,
        disable: false,
      },
      {
        // Authoring a ChangeWorkflow. Runs on local fixtures, not the API yet.
        text: 'ChangeWorkflows',
        component: <SchemaIcon sx={{ fontSize: 18 }} />,
        navigate: `/change-workflows`,
        disable: false,
      },
    ],
  },
  {
    text: 'Explorers',
    component: <TravelExploreIcon sx={{ color: 'white' }} />,
    disable: false,
    subItems: [
      {
        text: 'Views',
        component: <SearchIcon sx={{ fontSize: 18 }} />,
        navigate: `/x/view-explorer`,
        disable: false,
      },
      {
        text: 'Resources',
        component: <ViewListIcon sx={{ fontSize: 18 }} />,
        navigate: `/x/resource-explorer`,
        disable: false,
      },
      {
        text: 'GitOps',
        component: <DeviceHubIcon sx={{ fontSize: 18 }} />,
        navigate: `/gitops`,
        disable: false,
      },
      {
        text: 'Units',
        group: 'Configuration',
        component: <DataObjectIcon sx={{ fontSize: 18 }} />,
        navigate: `/units`,
        disable: false,
      },
      {
        text: 'Spaces',
        group: 'Configuration',
        component: <FolderCopyIcon sx={{ fontSize: 18 }} />,
        navigate: `/spaces`,
        disable: false,
      },
      {
        text: 'Targets',
        group: 'Configuration',
        component: <Storage sx={{ fontSize: 18 }} />,
        navigate: `/targets`,
        disable: false,
      },
      {
        text: 'Triggers',
        group: 'Configuration',
        component: <FlashOnOutlinedIcon sx={{ fontSize: 18 }} />,
        navigate: `/triggers`,
        disable: false,
      },
      {
        text: 'Links',
        group: 'Configuration',
        component: <LinkIcon sx={{ fontSize: 18 }} />,
        navigate: `/links`,
        disable: false,
      },
      {
        text: 'Channels',
        group: 'Configuration',
        component: <ForumOutlinedIcon sx={{ fontSize: 18 }} />,
        navigate: `/channels`,
        disable: false,
      },
      {
        text: 'Service accounts',
        group: 'Organization',
        component: <SmartToyOutlinedIcon sx={{ fontSize: 18 }} />,
        navigate: `/service-accounts`,
        disable: false,
      },
      {
        text: 'Audit log',
        group: 'Organization',
        component: <ReceiptLongOutlinedIcon sx={{ fontSize: 18 }} />,
        navigate: `/audit-log`,
        disable: false,
      },
      {
        text: 'Config browser',
        group: 'Experimental',
        component: <ViewColumnOutlinedIcon sx={{ fontSize: 18 }} />,
        navigate: `/x/config`,
        disable: false,
      },
    ],
  },
];

const supportItems: INavItem[] = [
  {
    text: 'Discord',
    component: <DiscordIcon color='white' />,
    navigate: `https://discord-auth.confighub.net/discord/join`,
    disable: false,
    external: true,
  },
  {
    text: 'Docs',
    component: <LocalLibraryIcon sx={{ color: 'white' }} />,
    navigate: `https://docs.confighub.com`,
    disable: false,
    external: true,
  },
];

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

const SlideTransition = (props: SlideProps) => {
  return <Slide {...props} direction='up' />;
};

// ============================================================================
// MAIN LAYOUT COMPONENT
// ============================================================================

/**
 * Main Layout Component
 * Manages the overall application layout with a fixed top AppBar (rust background)
 * replacing the former left sidebar drawer.
 */
export const Layout = memo(() => {
  const theme = useTheme();
  const dispatch = useAppDispatch();
  const { userInfo } = useUserInfo();
  useSameTabLinks();
  const { message, isOpen: snackBarIsOpen, type: severity } = useAppSelector(selectAlert);
  const [gettingStartedAnchor, setGettingStartedAnchor] = useState<null | HTMLElement>(null);
  const activeTourId = useAppSelector(selectTourId);
  const tourStatus = useAppSelector(selectTourStatus);
  // `completeTour` (and an interrupted tour left mid-run) never clears
  // `tourId` — only `exitTour` does — so a bare tourId check would hide this
  // popover forever after the user's very first tour, including a full,
  // successful completion. 'running' and 'finished' are the only states
  // where a second, unrelated overlay genuinely shouldn't compete with the
  // tour — 'finished' still has its own completion screen on screen, even
  // though the tour itself is no longer advancing steps.
  const isGettingStartedOpen =
    Boolean(gettingStartedAnchor) &&
    !(activeTourId && (tourStatus === 'running' || tourStatus === 'finished'));

  // Invoker sidebar — no left nav offset needed in the top-nav layout
  const invoker = useInvokerSidebar(0);

  // A page asked for the invoker, e.g. to create a Trigger in its Space.
  const invokerRequestSeq = useAppSelector(selectInvokerRequestSeq);
  const openInvoker = invoker.open;
  useEffect(() => {
    if (invokerRequestSeq > 0) openInvoker();
  }, [invokerRequestSeq, openInvoker]);
  // A page asked for the invoker as it is, e.g. for the Units it has selected.
  const invokerOpenSeq = useAppSelector(selectInvokerOpenSeq);
  useEffect(() => {
    if (invokerOpenSeq > 0) openInvoker();
  }, [invokerOpenSeq, openInvoker]);
  // A page asked for the change panel ("Show in sidebar" on the ChangeSet page, Start in the hint).
  const openSidebarPanel = invoker.openPanel;
  useEffect(() => {
    const onOpenChange = () => openSidebarPanel('change');
    window.addEventListener(OPEN_CHANGE_PANEL_EVENT, onOpenChange);
    return () => window.removeEventListener(OPEN_CHANGE_PANEL_EVENT, onOpenChange);
  }, [openSidebarPanel]);

  // Feed the global Invoker sidebar the units currently selected anywhere
  // in the app (populated by each page via the selectedUnits slice).
  const reduxSelectedUnits = useAppSelector(selectSelectedUnits);
  const invokerSelectedUnits = useMemo(
    () =>
      (reduxSelectedUnits ?? [])
        .filter(
          (u) => u.Unit?.UnitID && u.Unit?.Slug && u.Unit?.ToolchainType && u.Unit?.SpaceID,
        )
        .map((u) => ({
          id: u.Unit!.UnitID!,
          name: u.Unit!.Slug,
          toolchainType: u.Unit!.ToolchainType,
          spaceId: u.Unit!.SpaceID!,
          spaceName: u.Space?.Slug,
        })),
    [reduxSelectedUnits],
  );

  const handleInvokerRemoveUnit = useCallback(
    (unitId: string) => {
      dispatch(
        setSelectedUnits({
          units: (reduxSelectedUnits ?? []).filter((u) => u.Unit?.UnitID !== unitId),
        }),
      );
    },
    [dispatch, reduxSelectedUnits],
  );

  const handleInvokerRemoveAllUnits = useCallback(() => {
    dispatch(removeAllSelectedUnits());
  }, [dispatch]);

  const handleCloseAlert = useCallback(() => {
    dispatch(closeAlert());
  }, [dispatch]);

  return (
    <Container>
      {/* ── Top Navigation AppBar ─────────────────────────────────────── */}
      <AppBar
        data-testid='app-bar'
        position='fixed'
        elevation={0}
        sx={{
          bgcolor: RUST,
          color: 'white',
          height: TOP_NAV_HEIGHT,
          zIndex: theme.zIndex.drawer + 1,
          boxShadow: 'none',
          borderRadius: 0,
        }}
      >
        <Toolbar
          variant='dense'
          sx={{
            minHeight: `${TOP_NAV_HEIGHT}px !important`,
            height: TOP_NAV_HEIGHT,
            px: { xs: 1, sm: 2 },
            gap: 0.5,
            color: 'white',
            '& .MuiButton-root': { color: 'white' },
            '& .MuiIconButton-root': { color: 'white' },
            '& .MuiTypography-root': { color: 'white' },
            '& .MuiSvgIcon-root': { color: 'white' },
          }}
        >
          {/* Logo */}
          <Box data-testid='brand' sx={{ display: 'flex', alignItems: 'center', mr: 1.5, flexShrink: 0 }}>
            <ConfigHubIcon color='white' height='28px' width='28px' />
            <Typography
              color='white'
              variant='subtitle2'
              fontWeight={700}
              sx={{
                ml: 1,
                letterSpacing: '-0.01em',
                whiteSpace: 'nowrap',
                '@media (max-width: 1279.98px)': visuallyHidden,
              }}
            >
              ConfigHub
            </Typography>
          </Box>

          <Divider
            orientation='vertical'
            flexItem
            sx={{ borderColor: 'rgba(255,255,255,0.25)', mx: 0.5 }}
          />

          {/* Primary nav items */}
          {ConfigurationItems.map((item) =>
            item.subItems ? (
              <TopNavMenuButton key={item.text} item={item} />
            ) : (
              <TopNavButton key={item.text} item={item} />
            ),
          )}

          {/* Flexible spacer */}
          <Box sx={{ flex: 1 }} />

          {/* Get started — right-aligned, before support items */}
          <Button
            data-testid='get-started-nav-button'
            color='inherit'
            size='small'
            title='Get started'
            startIcon={<ExploreIcon sx={{ color: 'white' }} />}
            onClick={(e) =>
              setGettingStartedAnchor((prev) => (prev ? null : e.currentTarget))
            }
            sx={{
              textTransform: 'none',
              fontWeight: 400,
              bgcolor: isGettingStartedOpen ? 'rgba(255,255,255,0.15)' : 'transparent',
              borderRadius: 1,
              px: 1.5,
              py: 0.75,
              whiteSpace: 'nowrap',
              flexShrink: 0,
              '&:hover': { bgcolor: 'rgba(255,255,255,0.1)' },
              ...labelHiddenBelow(1280),
            }}
          >
            <Box component='span' data-label>
              Get started
            </Box>
          </Button>
          <Popper
            open={isGettingStartedOpen}
            anchorEl={gettingStartedAnchor}
            placement='bottom-end'
            sx={{ zIndex: theme.zIndex.drawer + 2 }}
            modifiers={[{ name: 'offset', options: { offset: [0, 8] } }]}
          >
            <ClickAwayListener onClickAway={() => setGettingStartedAnchor(null)}>
              {/* The panel supplies its own surface, border and shadow — this
                  wrapper only sets the dropdown width and its scroll bound. */}
              <Box sx={{ width: 336, maxHeight: 'calc(100vh - 72px)', overflowY: 'auto' }}>
                <GettingStartedSection isNavOpen />
              </Box>
            </ClickAwayListener>
          </Popper>

          {/* Support items — right-aligned */}
          {supportItems.map((item) => (
            <TopNavButton key={item.text} item={item} iconOnlyBelow={1440} />
          ))}

          <Divider
            orientation='vertical'
            flexItem
            sx={{ borderColor: 'rgba(255,255,255,0.25)', mx: 0.5 }}
          />

          <InboxEntry />

          {/* Account */}
          <Box sx={{ display: 'flex', alignItems: 'center', mx: 0.5 }}>
            <UserSection />
          </Box>
        </Toolbar>
      </AppBar>

      {/* Spacer — pushes content below the fixed AppBar */}
      <Box sx={{ height: `${TOP_NAV_HEIGHT}px`, flexShrink: 0 }} />

      {/* ── Content row: MainContent + Invoker sidebar ───────────────── */}
      <TrailProvider orgId={userInfo.ExternalOrganizationID || ''}>
      <ActiveChangeProvider>
      <ContentRow>
        <MainContent>
          <TrailBar />
          <ContentArea>
            <LeaveGuardProvider>
              <Outlet />
            </LeaveGuardProvider>
          </ContentArea>
        </MainContent>

        {/* Global Invoker Sidebar — flex sibling of the content */}
        <InvokerSidebar
          selectedUnits={invokerSelectedUnits.length > 0 ? invokerSelectedUnits : undefined}
          onRemoveUnit={handleInvokerRemoveUnit}
          onRemoveAllUnits={handleInvokerRemoveAllUnits}
          totalVisibleUnits={invokerSelectedUnits.length}
          isOpen={invoker.isOpen}
          panel={invoker.panel}
          onTogglePanel={invoker.togglePanel}
          panelWidth={invoker.panelWidth}
          isResizing={invoker.isResizing}
          onToggle={invoker.toggle}
          onOpen={invoker.open}
          onClose={invoker.close}
          onResizeStart={invoker.handleResizeStart}
        />
      </ContentRow>
      </ActiveChangeProvider>
      </TrailProvider>

      {/* Global Alert Snackbar */}
      <Snackbar
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        open={snackBarIsOpen}
        onClose={handleCloseAlert}
        TransitionComponent={SlideTransition}
        key='slideTransition'
      >
        <Alert
          onClose={handleCloseAlert}
          severity={severity}
          variant='filled'
          sx={{ width: '100%' }}
        >
          {message}
        </Alert>
      </Snackbar>
    </Container>
  );
});

Layout.displayName = 'Layout';
