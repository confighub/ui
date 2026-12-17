// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import type { APIResponse } from '@playwright/test';

import { unitBlameHref } from '../src/pages/unit-detail/unitDetailHrefs';
import { expect, hubApi, test } from './fixtures/test';

const MERGE_PATCH = { 'Content-Type': 'application/merge-patch+json' };

const deployment = (replicas: number) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: default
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
          image: nginx:1.27
`;

const body = async <T>(response: APIResponse, what: string): Promise<T> => {
  if (!response.ok())
    throw new Error(`${what}: ${response.status()} ${await response.text()}`);
  return (await response.json()) as T;
};

type UnitResponse = {
  Unit: {
    UnitID: string;
    ValidationErrors?: Record<string, boolean>;
    HeadRevisionNum: number;
    Conflicts?: { Reason: string; Path?: string }[];
  };
};

test.describe('Blame tab: dismissing a conflict', () => {
  let spaceId = '';
  let baseId = '';
  let variantId = '';

  // A write queues a trigger pass, which can cut a Revision of its own; the next write waits for
  // it, or it races it and is refused for a stale head.
  const settled = async (unitId: string) =>
    expect
      .poll(async () => {
        const unit = await body<UnitResponse>(
          await hubApi.get(`/api/space/${spaceId}/unit/${unitId}`),
          'unit',
        );
        return Object.keys(unit.Unit.ValidationErrors ?? {}).includes('awaiting/triggers');
      })
      .toBe(false);
  const setData = async (unitId: string, replicas: number, protect = false) => {
    await body(
      await hubApi.put(`/api/space/${spaceId}/unit/${unitId}/data`, {
        params: protect ? { protect: 'true' } : {},
        data: deployment(replicas),
      }),
      'unit data',
    );
    await settled(unitId);
  };
  const upgrade = async () => {
    await body(
      await hubApi.patch(`/api/space/${spaceId}/unit/${variantId}`, {
        headers: MERGE_PATCH,
        params: { upgrade: 'true' },
        data: {},
      }),
      'upgrade',
    );
    await settled(variantId);
  };
  const variant = async () =>
    body<UnitResponse>(await hubApi.get(`/api/space/${spaceId}/unit/${variantId}`), 'unit');

  test.beforeAll(async () => {
    const slug = `blame-dismiss-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    spaceId = (
      await body<{ SpaceID: string }>(
        await hubApi.post('/api/space', { data: { Slug: slug, Labels: { Owner: 'E2E' } } }),
        'space',
      )
    ).SpaceID;
    baseId = (
      await body<UnitResponse>(
        await hubApi.post(`/api/space/${spaceId}/unit`, {
          data: { Slug: 'base', ToolchainType: 'Kubernetes/YAML' },
        }),
        'base unit',
      )
    ).Unit.UnitID;
    await setData(baseId, 2);
    variantId = (
      await body<UnitResponse>(
        await hubApi.post(`/api/space/${spaceId}/unit`, {
          params: { upstream_space_id: spaceId, upstream_unit_id: baseId },
          data: { Slug: 'variant', ToolchainType: 'Kubernetes/YAML' },
        }),
        'variant unit',
      )
    ).Unit.UnitID;
    // The variant keeps its own replica count, so the upgrade withholds the base's.
    await setData(variantId, 7, true);
    await setData(baseId, 9);
    await upgrade();
    const conflicts = (await variant()).Unit.Conflicts ?? [];
    expect(conflicts.map((conflict) => conflict.Path)).toEqual(['spec.replicas']);
  });

  test.afterAll(async () => {
    if (spaceId) {
      await hubApi
        .delete(`/api/space/${spaceId}`, { params: { recursive: 'true' } })
        .catch(() => undefined);
    }
  });

  test('a dismissed conflict leaves the outstanding set, and the next merge reports it again', async ({
    page,
  }) => {
    await page.goto(unitBlameHref(spaceId, variantId, 'spec.replicas'));
    const blame = page.getByTestId('blame-tab');
    const row = blame.getByRole('row').filter({ hasText: 'spec.replicas' });
    // The first page a busy CI worker opens can take longer to start and load the blame than an
    // assertion waits by default.
    await expect(row).toHaveCount(1, { timeout: 20000 });
    await row.getByRole('checkbox').check();
    // A row click also opens the field's drawer, which is not what this test is about.
    await page.keyboard.press('Escape');

    await blame.getByRole('button', { name: 'Dismiss conflicts', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Dismiss conflicts' });
    await expect(dialog.getByTestId('dismiss-conflicts-list')).toContainText('spec.replicas');
    await dialog.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect(page.getByText('Dismissed 1 conflict', { exact: true })).toBeVisible();

    const before = (await variant()).Unit;
    expect(before.Conflicts ?? []).toEqual([]);

    // Dismissing is about the conflicts outstanding now: the next merge that withholds the
    // base's replica count reports it again.
    await setData(baseId, 11);
    await upgrade();
    const unit = (await variant()).Unit;
    expect((unit.Conflicts ?? []).map((conflict) => conflict.Path)).toEqual(['spec.replicas']);
  });
});
