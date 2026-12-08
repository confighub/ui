// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type { ConsoleMessage, Page } from '@playwright/test';

import { defaultViewDef } from '../src/pages/x/view-explorer/model/fields';
import type { ViewDef } from '../src/pages/x/view-explorer/model/types';
import { encodeDraftParam } from '../src/pages/x/view-explorer/model/view-codec';
import { ApiHelper } from './fixtures/api-helper';
import { expect, hubApi, test } from './fixtures/test';
import { RandomSlugGenerator } from './fixtures/utils/random-slug-generator';
import { openExplorer } from './fixtures/view-explorer-seed';

/**
 * Compare mode for Space rows: in a Spaces view, picked Spaces open side by
 * side in the Components grid, a column per Space named by its Variant and a
 * row per Unit slug. Picked Spaces never reach the Functions panel, which
 * lists Units. Back and Esc return to the table, and to the Variant open in
 * the panel.
 *
 * The seed: a Component with three Variants (dev, staging, prod), each a
 * Space holding a Unit `web`; prod runs 3 replicas where the others run 1.
 */

const deployment = (replicas: number) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: ${replicas}
  template:
    spec:
      containers:
        - name: web
          image: nginx:1.25
`;

interface Variant {
  id: string;
  slug: string;
  variant: string;
  /** The replicas of its Unit web, as the grid prints them. */
  replicas: string;
}

interface Seed {
  componentSlug: string;
  dev: Variant;
  prod: Variant;
  staging: Variant;
  remove: () => Promise<void>;
}

async function seed(page: Page): Promise<Seed> {
  const api = new ApiHelper(page);
  const base = `vx-scmp-${RandomSlugGenerator.randomSlugName()}`;
  const spaces: string[] = [];
  let componentId: string | undefined;
  const remove = async () => {
    const failed: string[] = [];
    for (const id of spaces) {
      const response = await hubApi.delete(`/api/space/${id}`, {
        params: { recursive: 'true' },
      });
      if (!response.ok())
        failed.push(`Space ${id}: ${response.status()} ${await response.text()}`);
    }
    if (componentId) {
      const response = await hubApi.delete(`/api/component/${componentId}`);
      if (!response.ok())
        failed.push(`Component ${componentId}: ${response.status()} ${await response.text()}`);
    }
    if (failed.length)
      throw new Error(`the seed ${base} was not removed:\n${failed.join('\n')}`);
  };
  try {
    const componentSlug = `${base}-c`;
    componentId = (await api.createComponent(componentSlug)).ComponentID!;
    const variant = async (variant: string, replicas: number): Promise<Variant> => {
      const slug = `${base}-${variant}`;
      const space = await api.createSpace({
        space: { Slug: slug, ComponentID: componentId, Labels: { Variant: variant } },
      });
      spaces.push(space.SpaceID!);
      const unit = await api.createUnit({
        spaceId: space.SpaceID!,
        unit: { Slug: 'web', ToolchainType: 'Kubernetes/YAML' },
      });
      await api.uploadUnitData({
        spaceId: space.SpaceID!,
        unitId: unit.UnitID!,
        body: deployment(replicas),
      });
      return { id: space.SpaceID!, slug, variant, replicas: String(replicas) };
    };
    const dev = await variant('dev', 1);
    const prod = await variant('prod', 3);
    const staging = await variant('staging', 1);
    return { componentSlug, dev, prod, staging, remove };
  } catch (e) {
    await remove().catch((cleanup: unknown) => console.warn(String(cleanup)));
    throw e;
  }
}

/** A Spaces view of the seed's Component, as a link. */
const spacesView = (componentSlug: string) => {
  const def: ViewDef = {
    ...defaultViewDef('Space'),
    lenses: [
      {
        id: 'component',
        enabled: true,
        kind: 'field',
        field: 'Component',
        op: 'is',
        values: [componentSlug],
      },
    ],
    // Every Variant shown: the tests pick up-to-date ones too.
    foldQuiet: false,
  };
  return `/x/view-explorer?view=new&d=${encodeDraftParam(def)}`;
};

const row = (page: Page, v: Variant) =>
  page.locator(`[data-testid="vx-row"][data-row-id="${v.id}"]`);
/** The given Variants in the table's order, which is the server's, not by slug. */
const inTableOrder = async (page: Page, variants: Variant[]) => {
  const ids = await page
    .getByTestId('vx-row')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.rowId ?? ''));
  return [...variants].sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id));
};
const pick = (page: Page, v: Variant) => row(page, v).getByTestId('vx-row-pick').click();
const compare = (page: Page) => page.getByTestId('vx-compare');
const panel = (page: Page) => page.getByTestId('vx-row-panel');
const railSpace = (page: Page, v: Variant) =>
  page.locator(`[data-testid="vx-rail-space"][data-space-id="${v.id}"]`);
const slotIds = (page: Page) =>
  page
    .locator('[data-testid^="space-slot-"][data-space-id]')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.spaceId));
const urlIds = (page: Page) =>
  (new URL(page.url()).searchParams.get('compare') ?? '').split(',').filter(Boolean);
const replicas = (page: Page) =>
  page.locator(
    '[data-testid="compare-leaf-row"][data-identity-path$="replicas"] [data-column]',
  );
/** The Functions panel's count of Units, in its Context header. */
const panelCount = (page: Page) =>
  page
    .getByTestId('invoker-sidebar')
    .locator('[role="button"][aria-expanded]:has-text("Context")')
    .locator('text=/^\\d+ units?$/');

test.describe('view explorer compare mode for Spaces', () => {
  test.use({ storageState: 'authentication.json' });

  let data: Seed;
  let problems: string[];

  test.beforeEach(async ({ page }) => {
    problems = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m: ConsoleMessage) => {
      if (m.type() === 'error' || (m.type() === 'warning' && /^Warning:/.test(m.text())))
        problems.push(`${m.type()}: ${m.text()}`);
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    data = await seed(page);
  });

  test.afterEach(async () => {
    await data.remove();
    expect(problems, 'no console errors or React warnings').toEqual([]);
  });

  test('two picked Spaces open side by side: a column per Variant, what differs, the rail, and Back', async ({
    page,
  }) => {
    await openExplorer(page, spacesView(data.componentSlug), '3 of');
    await pick(page, data.dev);
    await pick(page, data.prod);

    // The bar speaks of Spaces, and offers no Functions: they run on Units.
    await expect(page.getByTestId('vx-selection-count')).toHaveText('2 of 3 selected');
    await expect(page.getByTestId('vx-selection-count')).toHaveAccessibleName(
      '2 of 3 Spaces selected',
    );
    await expect(page.getByTestId('vx-selection-compare')).toHaveAccessibleName(
      'Compare 2 selected Spaces',
    );
    await expect(page.getByTestId('vx-selection-functions')).toHaveCount(0);
    await expect(
      page.getByRole('checkbox', { name: 'Select all 3 Spaces', exact: true }),
    ).toBeVisible();
    // The picked Spaces are not Units: the Functions panel gets none.
    await page.keyboard.press('f');
    await expect(panelCount(page)).toHaveText('0 units');
    await page.keyboard.press('f');

    await page.getByTestId('vx-selection-compare').click();
    await expect(compare(page)).toBeVisible();
    await expect(page.getByTestId('vx-compare-title')).toHaveText('Compare 2 Spaces');
    await expect(page.getByTestId('vx-compare-crumb')).toHaveText(
      `· 2 Variants of ${data.componentSlug}`,
    );
    await expect(page.getByTestId('vx-results-layout')).toHaveAttribute('aria-hidden', 'true');

    // Slots in table order, named by Variant; the URL holds the SpaceIDs.
    const [a, b] = await inTableOrder(page, [data.dev, data.prod]);
    await expect.poll(() => slotIds(page)).toEqual([a.id, b.id]);
    await expect(page.getByTestId('space-slot-label-a')).toHaveText(a.variant);
    await expect(page.getByTestId('space-slot-label-b')).toHaveText(b.variant);
    await expect(page.getByTestId('space-slot-meta-b')).toHaveText(
      `${b.slug} · ${data.componentSlug} · 1 Unit`,
    );
    await expect.poll(() => urlIds(page)).toEqual([a.id, b.id]);

    // A column per Space, named by its Variant; the Unit web's replicas differ.
    await expect(page.getByTestId('compare-column-a')).toContainText(a.variant);
    await expect(page.getByTestId('compare-column-b')).toContainText(b.variant);
    await expect(page.getByTestId('compare-column-c')).toHaveCount(0);
    await expect(replicas(page)).toHaveText([a.replicas, b.replicas]);
    await expect(page.getByTestId('vx-compare-mismatch')).toHaveCount(0);

    // The rail lists the view's Spaces and marks the slots; a click adds a Space, a second takes it out.
    await expect(page.getByTestId('vx-rail-space')).toHaveCount(3);
    await expect(railSpace(page, a)).toHaveAttribute('data-slot', 'A');
    await expect(railSpace(page, b)).toHaveAttribute('data-slot', 'B');
    await railSpace(page, data.staging).click();
    await expect(page.getByTestId('space-slot-label-c')).toHaveText('staging');
    await expect(replicas(page)).toHaveText([a.replicas, b.replicas, data.staging.replicas]);
    await expect(page.getByTestId('vx-compare-title')).toHaveText('Compare 3 Spaces');
    await railSpace(page, data.staging).click();
    await expect(page.getByTestId('space-slot-label-c')).toHaveCount(0);
    await expect(replicas(page)).toHaveText([a.replicas, b.replicas]);

    // Back: the table again, the same rows picked, and no comparison in the URL.
    await page.getByTestId('vx-compare-back').click();
    await expect(compare(page)).toHaveCount(0);
    await expect(page.getByTestId('vx-selection-count')).toHaveText('2 of 3 selected');
    await expect(row(page, data.dev)).toHaveAttribute('data-picked', 'true');
    await expect.poll(() => urlIds(page)).toEqual([]);
  });

  test('compare covers an open Variant, and Esc returns to the rail and the Variant', async ({
    page,
  }) => {
    await openExplorer(page, spacesView(data.componentSlug), '3 of');
    await row(page, data.dev).locator('[data-column="Slug"]').click();
    await expect(panel(page).getByTestId('component-side-pane')).toBeVisible();
    await expect(page.getByTestId('vx-results-main')).toHaveAttribute('data-rail', 'true');

    // Picked in the rail; `c` compares them.
    await pick(page, data.dev);
    await pick(page, data.prod);
    await page.keyboard.press('c');
    await expect(compare(page)).toBeVisible();
    const [a, b] = await inTableOrder(page, [data.dev, data.prod]);
    await expect.poll(() => slotIds(page)).toEqual([a.id, b.id]);
    await expect(replicas(page)).toHaveText([a.replicas, b.replicas]);
    await expect(page.getByTestId('vx-results-layout')).toHaveAttribute('aria-hidden', 'true');
    // The lens column stays folded: the compare has its own rail as its list.
    await expect(page.getByTestId('vx-lens-rail')).toBeVisible();
    await expect
      .poll(async () => (await page.getByTestId('vx-lens-column').boundingBox())?.width ?? 0)
      .toBeLessThan(80);

    await page.keyboard.press('Escape');
    await expect(compare(page)).toHaveCount(0);
    // The Variant is still open beside the rail, as before.
    await expect(panel(page).getByTestId('component-side-pane')).toBeVisible();
    await expect(page.getByTestId('vx-results-main')).toHaveAttribute('data-rail', 'true');
    await expect(row(page, data.dev)).toHaveAttribute('data-selected', 'true');
    await expect(page.getByTestId('vx-selection-count')).toHaveText('2 of 3 selected');
  });
});
