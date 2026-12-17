// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import type { Page } from '@playwright/test';
import type { Column } from '@confighub/rtk-query';

import { ApiHelper } from './api-helper';
import { applyCpuThrottling } from './slow-mode';
import { expect, hubApi } from './test';
import { RandomSlugGenerator } from './utils/random-slug-generator';

/**
 * Data for the View Explorer specs: a Space of its own (a random slug, so
 * specs never see each other's rows) with Units that carry `app` and `tier`
 * labels and a Deployment whose replica count differs per Unit, and helpers
 * to save Views over it the way the explorer does (a Filter plus a View).
 */

export interface SeedUnit {
  id: string;
  slug: string;
  app: string;
  tier: string;
  replicas: number;
}

export interface SeedView {
  viewId: string;
  filterId: string;
  spaceId: string;
  slug: string;
  name: string;
}

export interface ExplorerSeed {
  /** Delete the Space, its Units, and every View and Filter in it. */
  remove(): Promise<void>;
  spaceId: string;
  spaceSlug: string;
  units: SeedUnit[];
  /** A Unit View over this Space; `where` defaults to every Unit of the Space. */
  createView(options: {
    name: string;
    where?: string;
    columns?: Column[];
    annotations?: Record<string, string>;
    filterId?: string;
    /** The View's GroupBy, comma-separated as stored. */
    groupBy?: string;
  }): Promise<SeedView>;
}

const deployment = (name: string, replicas: number) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${name}
spec:
  replicas: ${replicas}
  template:
    spec:
      containers:
        - name: ${name}
          image: nginx:1.25
`;

const UNITS: ReadonlyArray<Omit<SeedUnit, 'id'>> = [
  { slug: 'alpha', app: 'checkout', tier: 'web', replicas: 2 },
  { slug: 'beta', app: 'checkout', tier: 'api', replicas: 3 },
  { slug: 'gamma', app: 'payments', tier: 'api', replicas: 4 },
];

export async function seedExplorer(page: Page): Promise<ExplorerSeed> {
  const api = new ApiHelper(page);
  const spaceSlug = `vx-spec-${RandomSlugGenerator.randomSlugName()}`;
  const space = await api.createSpace({ space: { Slug: spaceSlug } });
  const spaceId = space.SpaceID!;

  const units: SeedUnit[] = [];
  for (const u of UNITS) {
    const created = await api.createUnit({
      spaceId,
      unit: { Slug: u.slug, ToolchainType: 'Kubernetes/YAML', Labels: { app: u.app, tier: u.tier } },
    });
    await api.uploadUnitData({ spaceId, unitId: created.UnitID!, body: deployment(u.slug, u.replicas) });
    units.push({ ...u, id: created.UnitID! });
  }

  const createView: ExplorerSeed['createView'] = async ({ name, where, columns, annotations, filterId, groupBy }) => {
    const slug = `vx-spec-${RandomSlugGenerator.randomSlugName()}`;
    let fid = filterId;
    if (!fid) {
      const filterResponse = await hubApi.post(`/api/space/${spaceId}/filter`, {
        data: { Slug: `${slug}-filter`, From: 'Unit', Where: where ?? `Space.Slug = '${spaceSlug}'` },
      });
      expect(filterResponse.ok(), await filterResponse.text()).toBeTruthy();
      fid = (await filterResponse.json()).FilterID as string;
    }
    const viewResponse = await hubApi.post(`/api/space/${spaceId}/view`, {
      data: {
        Slug: slug,
        DisplayName: name,
        FilterID: fid,
        Of: 'Unit',
        Columns: columns ?? [{ Name: 'Slug' }, { Name: 'Space' }, { Name: 'Labels.app' }],
        Annotations: annotations,
        GroupBy: groupBy,
      },
    });
    expect(viewResponse.ok(), await viewResponse.text()).toBeTruthy();
    const view = await viewResponse.json();
    return { viewId: view.ViewID, filterId: fid, spaceId, slug, name };
  };

  const remove = async () => {
    for (const kind of ['view', 'filter', 'unit'] as const) {
      const list = await hubApi.get(`/api/space/${spaceId}/${kind}`);
      if (!list.ok()) continue;
      for (const item of (await list.json()) as Array<Record<string, Record<string, string>>>) {
        const entity = item[kind === 'view' ? 'View' : kind === 'filter' ? 'Filter' : 'Unit'];
        const id = entity?.[kind === 'view' ? 'ViewID' : kind === 'filter' ? 'FilterID' : 'UnitID'];
        if (id) await hubApi.delete(`/api/space/${spaceId}/${kind}/${id}`);
      }
    }
    await hubApi.delete(`/api/space/${spaceId}`);
  };

  return { remove, spaceId, spaceSlug, units, createView };
}

/** A View as the server has it now, with its Filter. */
export async function readView(spaceId: string, viewId: string) {
  const response = await hubApi.get(`/api/space/${spaceId}/view/${viewId}`, { params: { include: 'FilterID' } });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

/** Every View in the organization whose DisplayName is `name`. */
export async function viewsNamed(name: string) {
  const response = await hubApi.get('/api/view', { params: { where: `DisplayName = '${name}'`, include: 'FilterID' } });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()) as Array<{ View: { ViewID: string; SpaceID: string; FilterID?: string }; Filter?: { FilterID: string; Where?: string } }>;
}

/**
 * How long the first load of the explorer may take. On CI the app needs about
 * four seconds to boot before it even asks for rows (four test workers share a
 * runner with the server, the database and the UI), so Playwright's default
 * five-second wait fails while the page is still fine.
 */
export const FIRST_LOAD_TIMEOUT = 20_000;

/**
 * The longest main-thread task a responsiveness test accepts. One scroll step of
 * the 5,000-row table costs about 20 ms of rendering on a fast machine, 100-120 ms
 * at a 6x CPU throttle and 170-220 ms at 10x; a shared CI runner with four
 * workers has measured 318-340 ms. A real freeze (rendering every row instead of
 * a window) costs seconds, so CI's budget sits above runner noise and far below that.
 */
export const LONG_TASK_BUDGET_MS = process.env.CI ? 500 : 100;

/** What `recordTyping` keeps in the page: each long task's duration, and how many edits were typed. */
interface TypingRecord {
  tasks: number[];
  edits: number;
}

/**
 * Start to record, in `page`, the main thread's long tasks and the edits typed
 * into its inputs. `expectTypingResponsive` checks them. A second call starts a
 * new record, so each part of the typing can be checked on its own.
 */
export async function recordTyping(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __typing?: TypingRecord };
    const first = !w.__typing;
    w.__typing = { tasks: [], edits: 0 };
    if (!first) return;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__typing?.tasks.push(e.duration);
    }).observe({ type: 'longtask' });
    document.addEventListener(
      'input',
      () => {
        if (w.__typing) w.__typing.edits += 1;
      },
      true,
    );
  });
}

/**
 * Typing since `recordTyping` stayed responsive: no task froze the page for
 * four budgets, and there were fewer long tasks of LONG_TASK_BUDGET_MS or more
 * than half the edits. Every long task counts, also one that no edit caused.
 *
 * A slowdown in what an edit runs costs on every edit, so most edits make a
 * slow task. A busy CI runner makes one or two slow tasks at random: one run
 * recorded tasks of 57-465 ms and one of 982 ms, and the same code passed on a
 * rerun. The single worst task cannot tell the two apart; the share of slow
 * tasks can. The ceiling still fails one edit that freezes the page.
 *
 * On a laptop that is doing other work, the add box's usual edits over 5,000
 * Units can cost 110-150 ms themselves, so the local check can fail there.
 */
export async function expectTypingResponsive(page: Page): Promise<void> {
  const { tasks, edits } = await page.evaluate(
    () => (window as unknown as { __typing: TypingRecord }).__typing,
  );
  const ms = tasks.map(Math.round);
  const detail = `${edits} edits; long tasks: ${ms.join(', ')} ms`;
  expect(edits, 'edits typed while recording').toBeGreaterThan(0);
  expect(Math.max(0, ...ms), `the longest task (${detail})`).toBeLessThan(
    4 * LONG_TASK_BUDGET_MS,
  );
  expect(
    ms.filter((d) => d >= LONG_TASK_BUDGET_MS).length,
    `tasks of ${LONG_TASK_BUDGET_MS} ms or more, against half the edits (${detail})`,
  ).toBeLessThan(edits / 2);
}

/**
 * Wait until the explorer has loaded the rows it counts over: the toolbar
 * count names a total ("3 of 6 units"), or the text a test expects there.
 */
export async function waitForExplorer(page: Page, expected: string | RegExp = /of [1-9]/): Promise<void> {
  await expect(page.getByTestId('vx-count')).toContainText(expected, { timeout: FIRST_LOAD_TIMEOUT });
}

/** Open the explorer at `path` and wait for its first load (see `waitForExplorer`). */
export async function openExplorer(
  page: Page,
  path = '/x/view-explorer',
  expected?: string | RegExp,
): Promise<void> {
  // SLOW_MODE=6 throttles the CPU the way a CI runner is slow (a no-op without it).
  await applyCpuThrottling(page);
  await page.goto(path);
  await waitForExplorer(page, expected);
}

/**
 * A closed menu, popover or dialog is gone from the page, not only out of
 * sight. Under a slow CPU, one whose exit transition never finished stays
 * mounted, invisible, and takes every click meant for the page.
 */
export async function expectOverlaysGone(page: Page): Promise<void> {
  // A closed overlay kept mounted on purpose has MuiModal-hidden and takes no clicks; one stuck mid-exit has not.
  const live = page.locator('.MuiPopover-root:not(.MuiModal-hidden), .MuiDialog-root:not(.MuiModal-hidden)');
  await expect
    .poll(
      () =>
        live.evaluateAll((els) =>
          els.map((el) => `${el.className.split(' ').filter((c) => c.startsWith('Mui')).join('.')} "${(el.textContent ?? '').trim().slice(0, 60)}"`),
        ),
      { timeout: 3000, message: 'every closed menu, popover and dialog is gone from the page' },
    )
    .toEqual([]);
}

/** Reload the explorer and wait for it to load again. */
export async function reloadExplorer(page: Page, expected?: string | RegExp): Promise<void> {
  await page.reload();
  await waitForExplorer(page, expected);
}

/**
 * Start as a viewer who opened the filter column before. The column starts shut until a viewer
 * opens it, and that choice is kept per organization in the browser; a spec that works in the
 * column stores the choice before the page loads. A choice the test makes itself (fold, then
 * reload) is kept. Below 1360 px the column still starts folded, as for every viewer.
 */
export async function withColumnOpen(page: Page): Promise<void> {
  const me = (await (await hubApi.get('/api/me')).json()) as { ExternalOrganizationID?: string; OrganizationID?: string };
  const key = `confighub:view-explorer:${me.ExternalOrganizationID || me.OrganizationID || 'default'}:v1:column`;
  await page.addInitScript((k) => {
    if (window.localStorage.getItem(k) === null) window.localStorage.setItem(k, JSON.stringify({ chosen: true, collapsed: false }));
  }, key);
}

/** The toolbar's View menu button. Its name says the layout and the kind of row: "View: Table, Units". */
export const viewMenu = (page: Page) => page.getByTestId('vx-view-menu');

/** Choose how the rows are drawn, in the View menu. The menu closes. */
export async function chooseLayout(page: Page, layout: 'table' | 'board' | 'matrix'): Promise<void> {
  await viewMenu(page).click();
  await page.getByTestId(`vx-layout-${layout}`).click();
  await expect(page.getByTestId('vx-view-menu-panel')).toHaveCount(0);
}

/** Choose the kind of row, in the View menu. The menu closes. */
export async function chooseRows(page: Page, entity: 'Unit' | 'Space' | 'Resource'): Promise<void> {
  await viewMenu(page).click();
  await page.getByTestId(`vx-entity-${entity}`).click();
  await expect(page.getByTestId('vx-view-menu-panel')).toHaveCount(0);
}

/**
 * Turn Fold up to date off in a Spaces table, so every Variant is a row, up to date or not. A spec
 * about something else does this: on a server where every Space is up to date, the fold holds them all.
 */
export async function showEveryVariant(page: Page): Promise<void> {
  await viewMenu(page).click();
  const fold = page.getByTestId('vx-fold-quiet');
  if ((await fold.getAttribute('aria-checked')) === 'true') await fold.click();
  else await page.keyboard.press('Escape');
  await expect(page.getByTestId('vx-view-menu-panel')).toHaveCount(0);
}
