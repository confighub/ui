// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// The experimental config browser (/x/config): it opens from the Explorers menu, and its columns
// lead from a Component to a Unit's configuration.
import { ApiHelper } from './fixtures/api-helper';
import { expect, newAuthorizedContext, test } from './fixtures/test';
import { RandomSlugGenerator } from './fixtures/utils/random-slug-generator';

const COMPONENT = `e2e-browser-${RandomSlugGenerator.randomSlugName()}`;
const SPACE = `${COMPONENT}-dev`;
const DATA = `apiVersion: v1
kind: ConfigMap
metadata:
  name: settings
  namespace: demo
data:
  color: blue
`;

test.describe('Config browser', () => {
  test.use({ storageState: 'authentication.json' });

  let componentId = '';
  let spaceId = '';

  test.beforeAll(async ({ browser }) => {
    const context = await newAuthorizedContext(browser);
    const page = await context.newPage();
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/space') && r.request().method() === 'GET' && r.ok(),
    );
    const api = new ApiHelper(page);
    componentId = (await api.createComponent(COMPONENT)).ComponentID as string;
    spaceId = (
      await api.createSpace({
        space: { Slug: SPACE, ComponentID: componentId, Labels: { Variant: 'dev' } },
      })
    ).SpaceID;
    const unit = await api.createUnit({
      spaceId,
      unit: { Slug: 'settings', ToolchainType: 'Kubernetes/YAML' },
    });
    await api.uploadUnitData({ spaceId, unitId: unit.UnitID as string, body: DATA });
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
    const warn = (what: string) => (error: unknown) =>
      console.warn(`cleanup: ${what}: ${error}`);
    if (spaceId) await api.deleteSpace(spaceId, true).catch(warn(`Space ${spaceId}`));
    if (componentId) {
      await api.deleteComponent(componentId).catch(warn(`Component ${componentId}`));
    }
    await context.close();
  });

  test('opens from the last item of the Explorers menu', async ({ page }) => {
    await page.goto('/components');
    await page.getByRole('button', { name: 'Explorers' }).click();
    const item = page.getByRole('menuitem').last();
    await expect(item).toHaveText('Config browser');
    await item.click();
    await expect(page).toHaveURL(/\/x\/config$/);
    await expect(page.getByTestId('config-columns')).toBeVisible();
  });

  test('a Component leads to its Variant, its Unit and the configuration', async ({
    page,
  }) => {
    await page.goto(`/x/config?component=${COMPONENT}`);
    const columns = page.getByTestId('config-columns');
    await columns.getByRole('link', { name: /dev/ }).first().click();
    await expect(page).toHaveURL(new RegExp(`space=${SPACE}`));
    await columns
      .getByRole('link', { name: /settings/ })
      .first()
      .click();
    await expect(page).toHaveURL(/unit=settings/);
    await expect(page.getByTestId('document-lines')).toContainText('color: blue');
  });
});
