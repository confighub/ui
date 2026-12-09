// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//  https://playwright.dev/docs/pom
import { test, expect } from './fixtures/test';

import { SpaceDetailPage } from './fixtures/space-detail-page';
import { SpaceListPage } from './fixtures/space-list-page';
import { UnitListPage } from './fixtures/unit-list-page';
import { RandomSlugGenerator } from './fixtures/utils/random-slug-generator';

test.describe('space detail page', () => {
  // Apply this configuration to all tests and hooks within this describe block.
  // This tells Playwright to initialize contexts for this describe block
  // using the specified storageState.
  test.use({ storageState: 'authentication.json' });

  test('should show an error when trying to delete a space with units', async ({ page }) => {
    const spaceName = RandomSlugGenerator.randomSlugName();
    const spaceListPage = new SpaceListPage(page);
    const spaceDetailPage = new SpaceDetailPage(page);
    const unitListPage = new UnitListPage(page);

    await spaceListPage.goto();
    await spaceListPage.addSpace(spaceName);

    await unitListPage.goto();
    await unitListPage.createUnitViaAPI({
      unitType: 'crm-app',
      slug: RandomSlugGenerator.randomSlugName(),
      spaceSlug: spaceName,
    });

    await spaceListPage.goto();
    await spaceListPage.goToSpaceDetailPageByName(spaceName);

    await spaceDetailPage.deleteSpace();
    // A Space that still holds anything is refused before anything is deleted, with what it
    // holds: here, the one Unit.
    await spaceDetailPage.expectToBeVisibleByText('Error:');
    await spaceDetailPage.expectToBeVisibleByText(`Cannot delete Space ${spaceName}: it still contains 1 Unit.`);
  });

  test('opens on its Units tab, and a numbered link opens the tab it meant', async ({ page }) => {
    const spaceName = RandomSlugGenerator.randomSlugName();
    const unitSlug = RandomSlugGenerator.randomSlugName();
    const spaceListPage = new SpaceListPage(page);
    const unitListPage = new UnitListPage(page);

    await spaceListPage.goto();
    await spaceListPage.addSpace(spaceName);
    await unitListPage.goto();
    await unitListPage.createUnitViaAPI({ unitType: 'crm-app', slug: unitSlug, spaceSlug: spaceName });

    await spaceListPage.goto();
    await spaceListPage.goToSpaceDetailPageByName(spaceName);
    await expect(page.getByTestId('space-header')).toBeVisible();
    await expect(page.getByTestId('space-tab-units')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('link', { name: unitSlug, exact: true })).toBeVisible();

    const spacePath = new URL(page.url()).pathname;
    await page.goto(`${spacePath}?tab=1`);
    await expect(page.getByTestId('space-tab-rules')).toHaveAttribute('aria-selected', 'true');
    await page.goto(`${spacePath}?tab=2`);
    await expect(page.getByTestId('space-tab-settings')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('space-settings-edit')).toBeVisible();
  });

  test('groups its tabs by intent, keeps the choice, and opens the twin of a linked tab', async ({
    page,
  }) => {
    const spaceName = RandomSlugGenerator.randomSlugName();
    const unitSlug = RandomSlugGenerator.randomSlugName();
    const spaceListPage = new SpaceListPage(page);
    const unitListPage = new UnitListPage(page);

    await spaceListPage.goto();
    await spaceListPage.addSpace(spaceName);
    await unitListPage.goto();
    await unitListPage.createUnitViaAPI({ unitType: 'crm-app', slug: unitSlug, spaceSlug: spaceName });

    await spaceListPage.goto();
    await spaceListPage.goToSpaceDetailPageByName(spaceName);
    const spacePath = new URL(page.url()).pathname;
    await page.goto(`${spacePath}?tab=units`);
    await expect(page.getByTestId('space-tab-units')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('space-tab-grouping-content')).toHaveAttribute('aria-pressed', 'true');

    // The toggle opens the tab on the same subject: Units is Configure, which lists the Units,
    // then the ChangeSets.
    await page.getByTestId('space-tab-grouping-intent').click();
    await expect(page.getByTestId('space-tab-configure')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('space-tab-units')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('tab')).toBe('configure');
    await expect(page.getByRole('link', { name: unitSlug, exact: true })).toBeVisible();
    await expect(page.getByTestId('space-changes-changesets')).toBeVisible();

    // Release, and Changes beside it, which holds the whole history.
    await page.getByTestId('space-tab-release').click();
    await expect(page.getByTestId('space-release-tab')).toBeVisible();
    await expect(page.getByTestId('space-changes')).toHaveCount(0);
    await page.getByTestId('space-tab-changes').click();
    await expect(page.getByTestId('space-changes')).toBeVisible();

    // Govern holds the findings and the Triggers; Filters, Views and Tags are not its groups.
    await page.getByTestId('space-tab-govern').click();
    await expect(page.getByTestId('space-rules-group-triggers')).toBeVisible();
    await expect(page.getByTestId('space-rules-group-findings')).toHaveCount(0);
    await expect(page.getByTestId('space-rules-group-filters')).toHaveCount(0);

    // The browser keeps the choice, and a link to a Content tab opens its twin.
    await page.goto(`${spacePath}?tab=units`);
    await expect(page.getByTestId('space-tab-configure')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('space-tab-grouping-intent')).toHaveAttribute('aria-pressed', 'true');
    await page.goto(`${spacePath}?tab=rules`);
    await expect(page.getByTestId('space-tab-govern')).toHaveAttribute('aria-selected', 'true');

    await page.getByTestId('space-tab-grouping-content').click();
    await expect(page.getByTestId('space-tab-rules')).toHaveAttribute('aria-selected', 'true');
  });

  test('should display delete a space', async ({ page }) => {
    const spaceName = RandomSlugGenerator.randomSlugName();
    const spaceListPage = new SpaceListPage(page);
    const spaceDetailPage = new SpaceDetailPage(page);

    await spaceListPage.goto();
    await spaceListPage.addSpace(spaceName);

    await spaceListPage.goToSpaceDetailPageByName(spaceName);
    await spaceDetailPage.deleteSpace();

    await spaceListPage.expectToNotBeVisibleByRole('link', spaceName);
  });

  test('should edit a space', async ({ page }) => {
    const spaceName = RandomSlugGenerator.randomSlugName();
    const spaceListPage = new SpaceListPage(page);
    const spaceDetailPage = new SpaceDetailPage(page);

    await spaceListPage.goto();
    await spaceListPage.addSpace(spaceName);

    await spaceListPage.goToSpaceDetailPageByName(spaceName);
    await spaceDetailPage.editSpace(spaceName);

    await spaceDetailPage.expectToBeVisibleByLabel('Trail', spaceName);
  });

  test('should add a trigger', async ({ page }) => {
    test.setTimeout(60000);

    const spaceName = RandomSlugGenerator.randomSlugName();
    const triggerName = RandomSlugGenerator.randomSlugName();
    const spaceListPage = new SpaceListPage(page);
    const spaceDetailPage = new SpaceDetailPage(page);

    await spaceListPage.goto();
    await spaceListPage.addSpace(spaceName);

    await spaceListPage.goToSpaceDetailPageByName(spaceName);

    await spaceDetailPage.clickTriggersTab();

    const createResponse = page.waitForResponse(
      (response) => response.url().includes('/trigger') && response.request().method() === 'POST',
    );
    await spaceDetailPage.addCelTrigger(triggerName);
    expect((await createResponse).ok()).toBe(true);

    // The drawer closes on success; the table then refetches, which can take
    // longer than the default expect timeout under CI load.
    await expect(page.getByRole('button', { name: 'Create Trigger' })).toBeHidden({ timeout: 15000 });
    await expect(page.getByRole('link', { name: triggerName })).toBeVisible({ timeout: 15000 });
  });
});
