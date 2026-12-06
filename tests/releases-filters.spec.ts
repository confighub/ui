// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { ApiHelper } from './fixtures/api-helper';
import { expect, hubApi, newAuthorizedContext, test } from './fixtures/test';
import { RandomSlugGenerator } from './fixtures/utils/random-slug-generator';

// The Releases page's filters narrow a Component's Releases, such as to one of its Spaces. The spec
// publishes a Release in each of two Spaces of its own Component, through OCI Targets the server
// delivers itself.

const componentSlug = `e2e-relflt-${RandomSlugGenerator.randomSlugName()}`;
const spaceSlugs = [`${componentSlug}-a`, `${componentSlug}-b`] as const;

test.describe('releases page filters', () => {
  test.use({ storageState: 'authentication.json' });
  test.describe.configure({ mode: 'serial' });

  let componentId: string;
  const spaceIds: string[] = [];
  const releaseNums: number[] = [];

  test.beforeAll(async ({ browser }) => {
    const context = await newAuthorizedContext(browser);
    const page = await context.newPage();
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/space') && r.request().method() === 'GET' && r.ok(),
    );
    const api = new ApiHelper(page);
    componentId = (await api.createComponent(componentSlug)).ComponentID as string;

    for (const slug of spaceSlugs) {
      const space = await api.createSpace({
        space: { Slug: slug, ComponentID: componentId } as never,
      });
      const spaceId = (space as { SpaceID: string }).SpaceID;
      spaceIds.push(spaceId);
      const target = await api.createTarget({ spaceId, slug: `${slug}-oci` });
      await api.updateSpace({ spaceId, space: { ReleaseTargetID: target.TargetID } });

      const created = await hubApi.post(`/api/space/${spaceId}/unit`, {
        data: { Slug: 'settings', ToolchainType: 'Kubernetes/YAML' },
      });
      if (!created.ok())
        throw new Error(`Failed to create unit: ${created.status()} ${await created.text()}`);
      const unitId = ((await created.json()) as { Unit: { UnitID: string } }).Unit.UnitID;
      const written = await hubApi.put(`/api/space/${spaceId}/unit/${unitId}/data`, {
        data: 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: settings\ndata:\n  replicas: "1"\n',
      });
      if (!written.ok())
        throw new Error(
          `Failed to upload unit data: ${written.status()} ${await written.text()}`,
        );
      // A Unit awaiting its Triggers is not released until they have run.
      for (let i = 0; i < 100; i++) {
        const unit = await hubApi.get(`/api/space/${spaceId}/unit/${unitId}`);
        if (unit.ok() && !(await unit.text()).includes('awaiting/triggers')) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      releaseNums.push((await api.publishRelease({ spaceId })).ReleaseNum ?? 0);
    }

    await context.close();
  });

  test.afterAll(async ({ browser }) => {
    const context = await newAuthorizedContext(browser);
    const page = await context.newPage();
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/space') && r.request().method() === 'GET' && r.ok(),
    );
    const api = new ApiHelper(page);
    // A released Unit holds a delete gate, which only a forced delete goes past.
    for (const spaceId of spaceIds) await api.deleteSpace(spaceId, true, { force: true });
    if (componentId) await api.deleteComponent(componentId);
    await context.close();
  });

  test("a Space filter lists only that Space's Releases, and selecting a Component clears it", async ({
    page,
  }) => {
    const [a, b] = spaceSlugs;
    const rowOf = (slug: string, index: number) =>
      page.getByTestId(`release-details-${slug}-${releaseNums[index]}`);

    await page.goto(`/releases?component=${encodeURIComponent(componentSlug)}`);
    await expect(rowOf(a, 0)).toBeVisible({ timeout: 20000 });
    await expect(rowOf(b, 1)).toBeVisible();

    const filters = page.getByTestId('releases-filters');
    await filters.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.locator('[role="menuitem"][data-field="space"]').click();
    await page.getByRole('menuitem', { name: a, exact: true }).click();
    await page.keyboard.press('Escape');

    await expect(rowOf(b, 1)).toHaveCount(0);
    await expect(rowOf(a, 0)).toBeVisible();
    expect(new URL(page.url()).searchParams.get('filterWhere')).toContain(spaceIds[0]);

    // A link to the filtered page opens it filtered.
    await page.reload();
    await expect(rowOf(a, 0)).toBeVisible({ timeout: 20000 });
    await expect(rowOf(b, 1)).toHaveCount(0);

    // Closing the Component takes its filters with it.
    await page.getByRole('button', { name: 'Show every Component' }).click();
    await expect.poll(() => new URL(page.url()).searchParams.has('filterWhere')).toBe(false);
    await expect(page.getByTestId('component-releases')).toHaveCount(0);
  });

  test('a filter that matches no Release offers to clear it', async ({ page }) => {
    const where = `SpaceID = '${spaceIds[0]}' AND SpaceID = '${spaceIds[1]}'`;
    await page.goto(
      `/releases?${new URLSearchParams({ component: componentSlug, filterWhere: where }).toString()}`,
    );
    await expect(page.getByText('No matching Releases')).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Clear all filters' }).click();
    await expect(
      page.getByTestId(`release-details-${spaceSlugs[1]}-${releaseNums[1]}`),
    ).toBeVisible({
      timeout: 20000,
    });
  });

  test('a filter the server refuses says why, and keeps the filters to change it', async ({
    page,
  }) => {
    // Releases have no Slug.
    await page.goto(
      `/releases?${new URLSearchParams({ component: componentSlug, filterWhere: "Slug = 'x'" }).toString()}`,
    );
    await expect(page.getByTestId('releases-filter-error')).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('No matching Releases')).toHaveCount(0);
    await expect(page.getByTestId('releases-filters')).toBeVisible();
    await page.getByRole('button', { name: 'Clear all' }).click();
    await expect(
      page.getByTestId(`release-details-${spaceSlugs[0]}-${releaseNums[0]}`),
    ).toBeVisible({
      timeout: 20000,
    });
  });
});
