// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type { Page } from '@playwright/test';

import { defaultViewDef } from '../src/pages/x/view-explorer/model/fields';
import type { ViewDef } from '../src/pages/x/view-explorer/model/types';
import { encodeDraftParam } from '../src/pages/x/view-explorer/model/view-codec';
import { ApiHelper } from './fixtures/api-helper';
import { expect, newAuthorizedPage, test } from './fixtures/test';
import { RandomSlugGenerator } from './fixtures/utils/random-slug-generator';
import { openExplorer, viewMenu, withColumnOpen } from './fixtures/view-explorer-seed';

/**
 * A Space row that is a Variant: the rail, the Components view's pane in the row panel, the
 * lineage map, the same place on the next Variant, and a field pinned as a column.
 *
 * The seed is one Component: base → prod → two Variants (east, west), and dev from base, each
 * with a Unit `web` whose replicas differ: base 1, prod 2, east 2 (the same as prod), west 5 (set
 * here), dev 1. Its 40 settings make the list long enough to scroll.
 */

const deployment = (replicas: number) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: shop
  labels:
    app: web
    tier: front
spec:
  replicas: ${replicas}
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: nginx:1.25
          ports:
            - containerPort: 8080
          env:
${Array.from({ length: 40 }, (_, i) => `            - name: SETTING_${i}\n              value: value-${i}`).join('\n')}
`;

interface Seed {
  component: string;
  componentId: string;
  spaces: Record<'base' | 'prod' | 'east' | 'west' | 'dev', { id: string; slug: string }>;
  remove: () => Promise<void>;
}

async function seedVariants(page: Page): Promise<Seed> {
  const api = new ApiHelper(page);
  const name = `vxv-${RandomSlugGenerator.randomSlugName()}`;
  const componentId = (await api.createComponent(`${name}-c`)).ComponentID!;
  const made: string[] = [];
  const space = async (key: string, upstream: string | undefined, replicas: number) => {
    const slug = `${name}-${key}`;
    const created = await api.createSpace({
      space: {
        Slug: slug,
        ComponentID: componentId,
        UpstreamSpaceID: upstream,
        Labels: { Variant: key },
      },
    });
    made.push(created.SpaceID!);
    const unit = await api.createUnit({
      spaceId: created.SpaceID!,
      unit: { Slug: 'web', ToolchainType: 'Kubernetes/YAML' },
    });
    await api.uploadUnitData({
      spaceId: created.SpaceID!,
      unitId: unit.UnitID!,
      body: deployment(replicas),
    });
    return { id: created.SpaceID!, slug };
  };
  const base = await space('base', undefined, 1);
  const prod = await space('prod', base.id, 2);
  const east = await space('east', prod.id, 2);
  const west = await space('west', prod.id, 5);
  const dev = await space('dev', base.id, 1);
  return {
    component: `${name}-c`,
    componentId,
    spaces: { base, prod, east, west, dev },
    remove: async () => {
      for (const id of made.reverse()) await api.deleteSpace(id, true).catch(() => undefined);
      await api.deleteComponent(componentId).catch(() => undefined);
    },
  };
}

/** A Spaces view of the seed's Component only, its Variants in name order. */
function viewOf(seed: Seed): ViewDef {
  return {
    ...defaultViewDef('Space'),
    lenses: [
      {
        id: 'c',
        enabled: true,
        kind: 'field',
        field: 'Component',
        op: 'is',
        values: [seed.component],
      },
    ],
    sort: { column: 'Slug', dir: 'ASC' },
    // Every Variant shown, up to date or not: these tests open each by name. The fold has its own test.
    foldQuiet: false,
  };
}

const panel = (page: Page) => page.getByTestId('vx-row-panel');
const pane = (page: Page) => panel(page).getByTestId('component-side-pane');
// One Component's Variants go by their Variant names, each with its slug on hover.
const rowOf = (page: Page, slug: string) =>
  page.getByTestId('vx-row').filter({
    has: page
      .locator('[data-column="Slug"]')
      .locator(`[title="${slug}"]`)
      .or(page.locator('[data-column="Slug"]').getByText(slug, { exact: true })),
  });
const lineage = (page: Page) => panel(page).getByTestId('vx-lineage');

async function openVariant(page: Page, seed: Seed, key: keyof Seed['spaces']) {
  await rowOf(page, seed.spaces[key].slug).locator('[data-column="Slug"]').click();
  await expect(pane(page)).toHaveAttribute('data-space-id', seed.spaces[key].id);
}

/** The Unit `web` open in Configuration, so its fields are on screen. */
async function openWeb(page: Page) {
  const config = pane(page).getByTestId('component-pane-tab-config');
  if ((await config.getAttribute('aria-selected')) !== 'true') await config.click();
  const toggle = pane(page).locator('[data-unit-slug="web"] [aria-expanded]').first();
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(
    pane(page).locator('[data-unit-slug="web"] [data-path="spec.replicas"]').first(),
  ).toBeVisible();
}

test.describe('a Variant in the View explorer', () => {
  test.describe.configure({ mode: 'serial' });
  test.use({ storageState: 'authentication.json' });

  let seed: Seed;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    const page = await newAuthorizedPage(browser);
    try {
      seed = await seedVariants(page);
    } finally {
      await page.context().close();
    }
  });

  test.afterAll(async ({ browser }) => {
    if (!seed) return;
    const page = await newAuthorizedPage(browser);
    try {
      await seed.remove();
    } finally {
      await page.context().close();
    }
  });

  test.beforeEach(async ({ page }) => {
    await withColumnOpen(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openExplorer(
      page,
      `/x/view-explorer?view=new&d=${encodeDraftParam(viewOf(seed))}`,
      /^5 of \d+ spaces$/,
    );
  });

  test('a Variant opens its Component pane beside the rail, on its Summary, with the lineage map', async ({
    page,
  }) => {
    await openVariant(page, seed, 'east');
    await expect(page.getByTestId('vx-results-main')).toHaveAttribute('data-rail', 'true');
    await expect(pane(page).getByTestId('component-pane-tab-summary')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // The Summary's details: the view's columns, each marked as one, then the labels.
    const details = pane(page).getByTestId('vx-variant-details');
    const space = details.locator('[data-testid="vx-detail"][data-label="Space"]');
    await expect(space).toHaveAttribute('data-kind', 'column');
    await expect(space.getByTestId('vx-detail-hint-column')).toBeVisible();
    await expect(space).toContainText(seed.spaces.east.slug);
    const label = details.locator('[data-testid="vx-detail"][data-label="Variant"]');
    await expect(label).toHaveAttribute('data-kind', 'fact');
    await expect(label).toContainText('east');
    await expect(label.getByTestId('vx-detail-hint-column')).toHaveCount(0);
    // A wide panel puts the actions beside the status, as h1 does; Create a Variant is one of them.
    const status = await pane(page).getByTestId('vx-variant-status').boundingBox();
    const actions = await pane(page).getByTestId('vx-variant-actions').boundingBox();
    expect(actions!.x).toBeGreaterThan(status!.x + status!.width - 2);
    await expect(pane(page).getByTestId('vx-variant-action-create')).toBeVisible();
    // One way to compare: rows picked in the table, beside the rail. The pane has no Compare of its own.
    await expect(pane(page).getByTestId('component-compare-toggle')).toHaveCount(0);
    // The map starts folded to one line with the chain; m shows it whole, and does not switch to the Matrix.
    await expect(lineage(page)).toHaveAttribute('data-open', 'false');
    await expect(lineage(page)).toContainText('base');
    await expect(lineage(page)).toContainText('prod');
    await panel(page).focus();
    await page.keyboard.press('m');
    // The map: base, then dev (taken from base directly) and prod with its two Variants; this one ringed.
    await expect(lineage(page)).toHaveAttribute('data-open', 'true');
    await expect(lineage(page).getByTestId('vx-lineage-root')).toHaveText('base');
    await expect(lineage(page).getByTestId('vx-lineage-head')).toHaveText(['prod']);
    await expect(lineage(page).getByTestId('vx-lineage-mark')).toHaveCount(3);
    await expect(
      lineage(page).locator(
        `[data-testid="vx-lineage-mark"][data-space-id="${seed.spaces.east.id}"]`,
      ),
    ).toHaveAttribute('data-here', 'true');
    await expect(lineage(page).getByTestId('vx-lineage-place')).toHaveText(
      '1 of 2 under prod',
    );

    await expect(page.getByTestId('vx-results-main')).toHaveAttribute('data-rail', 'true');
    await panel(page).focus();

    // → steps along the map, and the rail follows.
    await page.keyboard.press('ArrowRight');
    await expect(pane(page)).toHaveAttribute('data-space-id', seed.spaces.west.id);
    await expect(rowOf(page, seed.spaces.west.slug)).toHaveAttribute('data-selected', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(pane(page)).toHaveAttribute('data-space-id', seed.spaces.east.id);

    // A click on a mark opens that Variant.
    await lineage(page)
      .locator(`[data-testid="vx-lineage-mark"][data-space-id="${seed.spaces.dev.id}"]`)
      .click();
    await expect(pane(page)).toHaveAttribute('data-space-id', seed.spaces.dev.id);
  });

  test('the next Variant opens at the same place: the same field at the same height, its Unit open', async ({
    page,
  }) => {
    await openVariant(page, seed, 'east');
    // The map shown whole, so the list is short enough to scroll the seed's small Deployment.
    await panel(page).focus();
    await page.keyboard.press('m');
    await expect(lineage(page)).toHaveAttribute('data-open', 'true');
    await openWeb(page);
    const list = pane(page).locator('[data-chrome-scroll]');
    // Scroll the image field to the top of the list.
    await list.evaluate((el) => {
      const f = el.querySelector<HTMLElement>(
        '[data-unit-slug="web"] [data-path="spec.template.spec.containers.0.image"]',
      )!;
      el.scrollTop += f.getBoundingClientRect().top - el.getBoundingClientRect().top - 2;
    });
    // The line the panel keeps as the reader's place, once the list rests.
    const variantPanel = panel(page).getByTestId('vx-variant-panel');
    await expect(variantPanel).toHaveAttribute('data-place', /^spec\./);
    const path = (await variantPanel.getAttribute('data-place'))!;
    const field = () =>
      pane(page).locator(`[data-unit-slug="web"] [data-path="${path}"]`).first();
    const before = (await field().boundingBox())!.y;

    // ↓ on the rail: the next Variant, with the same line at the same height and its Unit open.
    await rowOf(page, seed.spaces.east.slug).focus();
    await page.keyboard.press('ArrowDown');
    await expect(pane(page)).not.toHaveAttribute('data-space-id', seed.spaces.east.id);
    await expect(
      pane(page).locator('[data-unit-slug="web"] [aria-expanded]').first(),
    ).toHaveAttribute('aria-expanded', 'true');
    await expect
      .poll(async () => Math.abs(((await field().boundingBox())?.y ?? -999) - before), {
        timeout: 5_000,
      })
      .toBeLessThan(4);
  });

  test('a field pinned from its hover card is a column of every Variant; set here is marked; unpin', async ({
    page,
  }) => {
    await openVariant(page, seed, 'east');
    await openWeb(page);
    const value = pane(page)
      .locator('[data-unit-slug="web"] [data-path="spec.replicas"]')
      .first();
    await value.hover();
    await page.getByTestId('field-action-pin').click();

    // In the rail: a head that names it, and each Variant's value; west sets its own (prod has 2).
    await expect(
      page.getByTestId('vx-rail-pin-head').getByTestId('vx-pin-header'),
    ).toContainText('replicas');
    const cell = (key: keyof Seed['spaces']) =>
      rowOf(page, seed.spaces[key].slug).getByTestId('vx-pin-value');
    await expect(cell('west')).toHaveText('5');
    await expect(cell('west')).toHaveAttribute('data-state', 'override');
    await expect(cell('east')).toHaveText('2');
    await expect(cell('east')).toHaveAttribute('data-state', 'same');
    await expect(cell('prod')).toHaveAttribute('data-state', 'override');
    await expect(cell('base')).toHaveText('1');

    // The column's menu: how the values spread over the Variants shown.
    await page.getByTestId('vx-rail-pin-head').getByTestId('vx-pin-menu-open').click();
    await expect(page.getByTestId('vx-pin-spread')).toContainText('3 values in 5 Variants, set in 2');
    await page.keyboard.press('Escape');

    // In Configuration: the field carries a pin, and the pinned fields are at the top of the list.
    await expect(pane(page).locator('[data-testid^="field-pinned-"]')).toHaveCount(1);
    const top = pane(page).getByTestId('vx-pinned-fields');
    await expect(top.locator('[data-testid="vx-detail"][data-kind="pin"]')).toHaveCount(1);
    await expect(top).toContainText('replicas');
    await expect(top).toContainText('2');

    // A click on a value in the rail opens that Variant on Configuration, at the field.
    await pane(page).getByTestId('component-pane-tab-summary').click();
    await cell('dev').click();
    await expect(pane(page)).toHaveAttribute('data-space-id', seed.spaces.dev.id);
    await expect(pane(page).getByTestId('component-pane-tab-config')).toHaveAttribute('aria-selected', 'true');
    await expect(
      pane(page).locator('[data-unit-slug="web"] [data-path="spec.replicas"]').first(),
    ).toBeInViewport();

    // Closed and opened again, the panel starts on its Summary: the request from the click is not acted on twice.
    await panel(page).focus();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);

    // In the Summary: the pinned field first in the details, here as set on west (prod has 2).
    await rowOf(page, seed.spaces.west.slug).locator('[data-column="Slug"]').click();
    await expect(pane(page)).toHaveAttribute('data-space-id', seed.spaces.west.id);
    await expect(pane(page).getByTestId('component-pane-tab-summary')).toHaveAttribute('aria-selected', 'true');
    const first = pane(page)
      .getByTestId('vx-variant-details')
      .getByTestId('vx-detail')
      .first();
    await expect(first).toHaveAttribute('data-kind', 'pin');
    await expect(first).toHaveAttribute('data-label', 'replicas');
    await expect(first.locator('[data-state="override"]')).toHaveText('5');
    await expect(first).toContainText('prod has 2');
    // Its name shows the field in Configuration.
    await first.getByTestId('vx-detail-show').click();
    await expect(pane(page).getByTestId('component-pane-tab-config')).toHaveAttribute('aria-selected', 'true');
    await expect(
      pane(page).locator('[data-unit-slug="web"] [data-path="spec.replicas"]').first(),
    ).toBeInViewport();

    // The whole table (t) has the column after the name; unpin takes it away.
    await panel(page).focus();
    await page.keyboard.press('t');
    await expect(page.getByTestId('vx-panel-strip')).toBeVisible();
    const header = page.getByTestId('vx-pin-header');
    await expect(header).toHaveCount(1);
    // The lens column lists the pin under Sort, with its resource.
    const listed = page.getByTestId('vx-pinned-section').getByTestId('vx-pinned-item');
    await expect(listed).toHaveCount(1);
    await expect(listed).toContainText('replicas');
    await expect(listed).toContainText('Deployment web');
    // Unpin is in the pin's menu; the head has no × of its own.
    await header.getByTestId('vx-pin-menu-open').click();
    await page.getByTestId('vx-pin-menu-unpin').click();
    await expect(page.getByTestId('vx-pin-header')).toHaveCount(0);
    await expect(page.getByTestId('vx-pin-value')).toHaveCount(0);
    await expect(page.getByTestId('vx-pinned-section')).toHaveCount(0);
  });

  test('a pinned value filters the Variants from the pin\'s menu, and the lens column lists and clears it', async ({
    page,
  }) => {
    const view: ViewDef = {
      ...viewOf(seed),
      fieldPins: [
        {
          id: 'p1',
          componentId: seed.componentId,
          unit: 'web',
          kind: 'Deployment',
          name: 'web',
          path: 'spec.replicas',
          label: 'replicas',
        },
      ],
    };
    await openExplorer(page, `/x/view-explorer?view=new&d=${encodeDraftParam(view)}`, /^5 of \d+ spaces$/);
    const rows = page.getByTestId('vx-row');
    // Each row's slug: one Component's Variants show their Variant name, with the slug on hover.
    const slugs = () =>
      rows
        .locator('[data-column="Slug"]')
        .evaluateAll((cells) =>
          cells.map((c) => (c.querySelector('[data-testid="vx-variant-name"]')?.getAttribute('title') ?? c.textContent ?? '').trim()).sort(),
        );
    const header = page.getByTestId('vx-pin-header');
    const menuValue = (v: string) => page.locator(`[data-testid="vx-pin-filter-value"][data-value="${v}"]`);
    await expect(page.getByTestId('vx-pin-value').first()).toBeVisible();

    // A value: the Variants with replicas 2 (prod, and east, which takes it from prod).
    await header.getByTestId('vx-pin-menu-open').click();
    await menuValue('2').click();
    await expect(rows).toHaveCount(2);
    expect(await slugs()).toEqual([seed.spaces.east.slug, seed.spaces.prod.slug].sort());
    await expect(header).toHaveAttribute('data-filtered', 'true');
    const filterRow = page.getByTestId('vx-pin-filter');
    await expect(filterRow).toContainText('replicas is 2');
    await expect(filterRow.getByTestId('vx-pin-filter-count')).toHaveText('2');
    await expect(page.getByTestId('vx-pinned-item-filter')).toHaveText('Filters: replicas is 2');

    // The menu still lists every value; set here as well leaves prod (east is the same as prod).
    await header.getByTestId('vx-pin-menu-open').click();
    await expect(page.getByTestId('vx-pin-filter-value')).toHaveCount(3);
    await expect(menuValue('2')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('vx-pin-filter-set-here').click();
    await expect(rows).toHaveCount(1);
    expect(await slugs()).toEqual([seed.spaces.prod.slug]);
    await expect(filterRow).toContainText('replicas is 2, set here');

    // Set here alone: prod and west, which set their own.
    await header.getByTestId('vx-pin-menu-open').click();
    await menuValue('2').click();
    await expect(rows).toHaveCount(2);
    expect(await slugs()).toEqual([seed.spaces.prod.slug, seed.spaces.west.slug].sort());

    // × in the lens column clears it: every Variant again.
    await filterRow.getByTestId('vx-pin-filter-clear-row').click();
    await expect(rows).toHaveCount(5);
    await expect(header).not.toHaveAttribute('data-filtered', 'true');
    await expect(page.getByTestId('vx-pin-filter')).toHaveCount(0);
  });

  test('rows group by a pinned value from the pin\'s menu; a group\'s value filters; unpinning ends the group', async ({
    page,
  }) => {
    const view: ViewDef = {
      ...viewOf(seed),
      fieldPins: [
        {
          id: 'p1',
          componentId: seed.componentId,
          unit: 'web',
          kind: 'Deployment',
          name: 'web',
          path: 'spec.replicas',
          label: 'replicas',
        },
      ],
    };
    await openExplorer(page, `/x/view-explorer?view=new&d=${encodeDraftParam(view)}`, /^5 of \d+ spaces$/);
    await expect(page.getByTestId('vx-pin-value').first()).toBeVisible();
    const header = page.getByTestId('vx-pin-header');
    await header.getByTestId('vx-pin-menu-open').click();
    await page.getByTestId('vx-pin-group').click();

    // One group per value, named by the field: 1 (base, dev), 2 (prod, east), 5 (west).
    const groups = page.getByTestId('vx-group-row');
    await expect(groups).toHaveCount(3);
    await expect(groups.getByTestId('vx-group-value')).toHaveText(['1', '2', '5']);
    await expect(groups.first()).toContainText('replicas');
    const level = page.getByTestId('vx-group-level');
    await expect(level).toHaveAttribute('data-field', 'vx:pin:p1');
    await expect(level).toContainText('replicas');
    await expect(level).toContainText('3 groups');
    await header.getByTestId('vx-pin-menu-open').click();
    await expect(page.getByTestId('vx-pin-group')).toHaveText('Stop grouping by replicas');
    await page.keyboard.press('Escape');

    // A group's value filters by it, as the menu does.
    await groups.nth(1).getByTestId('vx-group-value').click();
    await expect(page.getByTestId('vx-pin-filter')).toContainText('replicas is 2');
    await expect(page.getByTestId('vx-row')).toHaveCount(2);

    // Unpinned, the field's group and filter go with it.
    // Unpin is in the pin's menu; the head has no × of its own.
    await header.getByTestId('vx-pin-menu-open').click();
    await page.getByTestId('vx-pin-menu-unpin').click();
    await expect(page.getByTestId('vx-group-level')).toHaveCount(0);
    await expect(page.getByTestId('vx-group-row')).toHaveCount(0);
    await expect(page.getByTestId('vx-row')).toHaveCount(5);
  });

  test('the Status column names each Variant\'s worst condition, worst first, from its Units\' counts', async ({
    page,
  }) => {
    // West gets a release Target: its Unit is targeted and never released, so it has unreleased changes.
    const api = new ApiHelper(page);
    const target = await api.createTarget({ spaceId: seed.spaces.west.id, slug: `${seed.spaces.west.slug}-t` });
    await api.updateSpace({ spaceId: seed.spaces.west.id, space: { ReleaseTargetID: target.TargetID } });
    const view: ViewDef = { ...viewOf(seed), groupBy: ['Component'], sort: { column: 'Status', dir: 'ASC' } };
    await openExplorer(page, `/x/view-explorer?view=new&d=${encodeDraftParam(view)}`, /^5 of \d+ spaces$/);

    const status = (key: keyof Seed['spaces']) =>
      rowOf(page, seed.spaces[key].slug).locator('[data-column="Status"] [data-vx-space-status]');
    await expect(status('west')).toHaveAttribute('data-vx-space-status', 'Unreleased changes');
    await expect(status('west')).toHaveAttribute('title', /1 with unreleased changes/);
    await expect(status('east')).toHaveText('Up to date');
    // Worst first: west leads the table.
    await expect(page.getByTestId('vx-row').first()).toHaveAttribute('data-row-id', seed.spaces.west.id);
    await expect(page.getByTestId('vx-sort-section')).toContainText('Status worst first');
    // A group's count of unreleased Units is in the chip's colour: one palette in a Spaces table. One
    // Component has no group row, so the Variants are grouped by name for this.
    const chipColor = await status('west').locator('span').first().evaluate((el) => getComputedStyle(el).color);
    await openExplorer(page, `/x/view-explorer?view=new&d=${encodeDraftParam({ ...view, groupBy: ['Slug'] })}`, /^5 of \d+ spaces$/);
    await expect(page.getByTestId('vx-group-unreleased')).toHaveCSS('color', chipColor);
  });

  test('Fold up to date folds the up-to-date Variants into one row; a move onto one opens it', async ({
    page,
  }) => {
    // After the Status test, west has unreleased changes and the other four are up to date.
    const rows = page.getByTestId('vx-row');
    const fold = page.getByTestId('vx-quiet-row');
    await viewMenu(page).click();
    await page.getByTestId('vx-fold-quiet').click();
    await expect(page.getByTestId('vx-view-menu-panel')).toHaveCount(0);
    await viewMenu(page).click();
    await expect(page.getByTestId('vx-fold-quiet')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('vx-view-menu-panel')).toHaveCount(0);
    await expect(fold).toHaveText('4 up to date');
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveAttribute('data-row-id', seed.spaces.west.id);
    // The count is of every Variant shown: folding hides none from the filters.
    await expect(page.getByTestId('vx-count')).toContainText('5 of');

    await fold.getByTestId('vx-quiet-toggle').click();
    await expect(fold).toHaveAttribute('data-open', 'true');
    await expect(rows).toHaveCount(5);
    await fold.getByTestId('vx-quiet-toggle').click();
    await expect(rows).toHaveCount(1);

    // West open beside the rail; ↑ moves to prod, the row above it in the table's order, folded: its fold opens.
    await rowOf(page, seed.spaces.west.slug).locator('[data-column="Slug"]').click();
    await expect(pane(page)).toHaveAttribute('data-space-id', seed.spaces.west.id);
    await rowOf(page, seed.spaces.west.slug).focus();
    await page.keyboard.press('ArrowUp');
    await expect(pane(page)).toHaveAttribute('data-space-id', seed.spaces.prod.id);
    await expect(fold).toHaveAttribute('data-open', 'true');
    await expect(rowOf(page, seed.spaces.prod.slug)).toHaveAttribute('data-selected', 'true');
  });

  test('one Component reads quietly: Variant names, nothing repeated, status by exception, up to date folded', async ({
    page,
  }) => {
    // After the Status test, west has unreleased changes and the other four are up to date. The view
    // keeps the defaults: grouped by Component, folding on, no count or time columns.
    const view: ViewDef = { ...viewOf(seed), groupBy: ['Component'] };
    delete view.foldQuiet;
    await openExplorer(page, `/x/view-explorer?view=new&d=${encodeDraftParam(view)}`, /^5 of \d+ spaces$/);
    const rows = page.getByTestId('vx-row');
    const head = (column: string) => page.locator(`[role="columnheader"][data-column="${column}"]`);

    // The Component is said by the filter, not by a column or a group row in every line.
    await expect(head('Component')).toHaveCount(0);
    await expect(page.getByTestId('vx-group-row')).toHaveCount(0);
    await expect(head('TotalUnitCount')).toHaveCount(0);
    await expect(head('UpdatedAt')).toHaveCount(0);
    await expect(head('Slug')).toContainText('Variant');
    // Only west needs someone; the four up to date are one row at the end.
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId('vx-quiet-row')).toHaveText('4 up to date');
    const west = rowOf(page, seed.spaces.west.slug);
    await expect(west.getByTestId('vx-variant-name')).toHaveText('west');
    await expect(west.getByTestId('vx-variant-name')).toHaveAttribute('title', seed.spaces.west.slug);
    await expect(west.locator('[data-vx-space-status]')).toHaveAttribute('data-vx-space-status', 'Unreleased changes');

    // Opened, an up-to-date Variant says nothing in Status: the word is there for assistive technology only.
    await page.getByTestId('vx-quiet-toggle').click();
    await expect(rows).toHaveCount(5);
    const quiet = rowOf(page, seed.spaces.east.slug).locator('[data-vx-space-status]');
    await expect(quiet).toHaveText('Up to date');
    expect(await quiet.evaluate((el) => el.getBoundingClientRect().width)).toBeLessThan(2);

    // A row's checkbox shows on hover, and every checkbox once one is ticked.
    const pick = (slug: string) => rowOf(page, slug).getByTestId('vx-row-pick');
    await page.mouse.move(5, 5);
    await expect(pick(seed.spaces.east.slug)).toHaveCSS('opacity', '0');
    await rowOf(page, seed.spaces.east.slug).hover();
    await expect(pick(seed.spaces.east.slug)).toHaveCSS('opacity', '1');
    await pick(seed.spaces.east.slug).click();
    await page.mouse.move(5, 5);
    await expect(pick(seed.spaces.dev.slug)).toHaveCSS('opacity', '1');
    await page.keyboard.press('Escape');

    // The Component column comes back from Add a column, as one of this view's columns.
    await page.getByTestId('vx-add-column').click();
    await page.getByTestId('vx-add-column-list').getByRole('menuitem', { name: 'Component', exact: true }).click();
    await expect(head('Component')).toHaveCount(1);
  });
});
