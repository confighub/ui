// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { ApiHelper } from './fixtures/api-helper';
import { expect, hubApi, newAuthorizedContext, test } from './fixtures/test';
import { RandomSlugGenerator } from './fixtures/utils/random-slug-generator';

// The Release details drawer lists what a Release ships: each Unit it changes and the Revisions
// in between, with their descriptions, as `cub release changes` prints them. The spec publishes
// two Releases of its own Space, through an OCI Target the server delivers itself.

const spaceSlug = `e2e-relchg-${RandomSlugGenerator.randomSlugName()}`;

function configMap(replicas: string): string {
  return [
    'apiVersion: v1',
    'kind: ConfigMap',
    'metadata:',
    '  name: settings',
    'data:',
    `  replicas: "${replicas}"`,
  ].join('\n');
}

test.describe('release details drawer: changes', () => {
  test.use({ storageState: 'authentication.json' });
  test.describe.configure({ mode: 'serial' });

  let spaceId: string;
  let firstNum: number;
  let secondNum: number;

  test.beforeAll(async ({ browser }) => {
    const context = await newAuthorizedContext(browser);
    const page = await context.newPage();
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/space') && r.request().method() === 'GET' && r.ok(),
    );
    const api = new ApiHelper(page);

    const space = await api.createSpace({ space: { Slug: spaceSlug } });
    spaceId = (space as { SpaceID: string }).SpaceID;
    const target = await api.createTarget({ spaceId, slug: `${spaceSlug}-oci` });
    await api.updateSpace({ spaceId, space: { ReleaseTargetID: target.TargetID } });

    const createUnit = async (slug: string) => {
      const created = await hubApi.post(`/api/space/${spaceId}/unit`, {
        data: { Slug: slug, ToolchainType: 'Kubernetes/YAML' },
      });
      if (!created.ok())
        throw new Error(`Failed to create unit: ${created.status()} ${await created.text()}`);
      return ((await created.json()) as { Unit: { UnitID: string } }).Unit.UnitID;
    };
    const write = async (unitId: string, replicas: string, description: string) => {
      const response = await hubApi.put(`/api/space/${spaceId}/unit/${unitId}/data`, {
        params: { last_change_description: description },
        data: configMap(replicas),
      });
      if (!response.ok())
        throw new Error(
          `Failed to upload unit data: ${response.status()} ${await response.text()}`,
        );
      // A Unit awaiting its Triggers is not released until they have run.
      for (let i = 0; i < 100; i++) {
        const unit = await hubApi.get(`/api/space/${spaceId}/unit/${unitId}`);
        if (unit.ok() && !(await unit.text()).includes('awaiting/triggers')) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };

    // More Units than the drawer names before its "+N more" button, all added by the first Release.
    const settings = await createUnit('settings');
    await write(settings, '1', 'add the settings');
    for (const slug of ['extra-1', 'extra-2', 'extra-3', 'extra-4']) {
      await write(await createUnit(slug), '1', `add ${slug}`);
    }
    firstNum = (await api.publishRelease({ spaceId })).ReleaseNum ?? 0;
    await write(settings, '3', 'run three replicas');
    await write(settings, '3\n  level: debug', 'log at debug');
    secondNum = (await api.publishRelease({ spaceId })).ReleaseNum ?? 0;

    await context.close();
  });

  test.afterAll(async ({ browser }) => {
    const context = await newAuthorizedContext(browser);
    const page = await context.newPage();
    await page.goto('/');
    await page.waitForResponse(
      (r) => r.url().includes('/api/space') && r.request().method() === 'GET' && r.ok(),
    );
    // A released Unit holds a delete gate, which only a forced delete goes past.
    if (spaceId) await new ApiHelper(page).deleteSpace(spaceId, true, { force: true });
    await context.close();
  });

  test('lists the Units a Release changes and the Revisions in between', async ({ page }) => {
    await page.goto(`/releases?space=${encodeURIComponent(spaceSlug)}`);
    await page.getByTestId(`release-details-${spaceSlug}-${secondNum}`).click();

    const changes = page.getByTestId('release-details-drawer').getByTestId('release-changes');
    await expect(changes).toContainText(`Since release ${firstNum}.`);
    const unit = changes.getByTestId('release-unit-change');
    await expect(unit).toHaveCount(1);
    await expect(unit).toContainText('Changed');
    await expect(unit).toContainText(`${spaceSlug}/settings`);
    await expect(unit).toContainText('run three replicas');
    await expect(unit).toContainText('log at debug');
    await expect(unit).not.toContainText('add the settings');
  });

  test('the first Release of a Target adds its Units', async ({ page }) => {
    await page.goto(`/releases?space=${encodeURIComponent(spaceSlug)}`);
    await page.getByTestId(`release-details-${spaceSlug}-${firstNum}`).click();

    const changes = page.getByTestId('release-details-drawer').getByTestId('release-changes');
    await expect(changes).toContainText('The first release of its Target: it adds 5 units.');
    const units = changes.getByTestId('release-unit-change');
    await expect(units).toHaveCount(3);
    await expect(units.first()).toContainText('Added');
    await expect(changes).not.toContainText('add the settings');

    await changes.getByTestId('rows-more').click();
    await expect(units).toHaveCount(5);
    await expect(changes.getByTestId('rows-more')).toHaveCount(0);
    await expect(units.last()).toContainText(`${spaceSlug}/settings`);
    await expect(units.last()).toContainText('add the settings');
  });
});
