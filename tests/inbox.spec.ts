// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// The Inbox page against a server. A ChangeOrder whose next Stage waits on the signed-in user's
// approval is listed, opens in the pane with its Stage card, and leaves the list once the user
// approves it there. A decision made on the ChangeOrder page reads the top-bar count again. The
// empty, error and gone states come from stubbed reads, because on a shared server the test
// user's inbox is never known to be empty.
import type { InboxItem, InboxResponse } from '@confighub/rtk-query';
import { type Page } from '@playwright/test';

import {
  type ChangeOrderFixture,
  REVIEW_PREREQUISITE,
  buildChangeOrderFixture,
} from './fixtures/change-order-fixture';
import { expect, hubApi, newAuthorizedContext, test } from './fixtures/test';

/** The items `GET /me/inbox_item` lists for the signed-in user now. */
async function inboxItems(): Promise<InboxItem[]> {
  const response = await hubApi.get('/api/me/inbox_item');
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as InboxResponse).Items ?? [];
}

/** The fixture's own item, found by its ChangeOrder, since other specs' items share the inbox. */
const itemOf = (items: InboxItem[], fx: ChangeOrderFixture) =>
  items.find(
    (item) => item.SubjectType === 'ChangeOrder' && item.SubjectSlug === fx.changeOrderSlug,
  );

const rowOf = (page: Page, slug: string) =>
  page
    .getByTestId('inbox-row')
    .filter({ has: page.getByTestId('row-title').getByText(slug, { exact: true }) });

test.describe('Inbox — a review that waits for you', () => {
  test.use({ storageState: 'authentication.json' });

  let fx: ChangeOrderFixture;
  let fixturePage: Page;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    const fixtureContext = await newAuthorizedContext(browser);
    fixturePage = await fixtureContext.newPage();
    fx = await buildChangeOrderFixture(fixturePage, {
      resources: 'minimal',
      releasable: false,
      workflow: 'review',
    });
    // With the change in dev, the gate into staging waits on the user's approval.
    await fx.promoteStage('dev');
  });

  test.afterAll(async () => {
    try {
      if (fx) await fx.teardown();
    } finally {
      if (fixturePage) await fixturePage.context().close();
    }
  });

  test('listed, opened with its Stage card, and gone once approved', async ({ page }) => {
    await expect
      .poll(async () => itemOf(await inboxItems(), fx)?.Stage, { timeout: 60_000 })
      .toBe('staging');

    await page.goto('/inbox');
    const entry = page.getByTestId('inbox-entry');
    await expect(entry).toHaveAttribute('aria-label', /^Inbox, \d+ needs? you$/, {
      timeout: 30_000,
    });
    await expect(entry.getByTestId('inbox-entry-count')).toHaveText(/^\d+$/);

    const row = rowOf(page, fx.changeOrderSlug);
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(row.getByTestId('row-facts')).toHaveText(
      `Review into staging, 1 Space, named in ${REVIEW_PREREQUISITE}`,
    );

    await row.click();
    await expect(page).toHaveURL(/\/inbox\?item=[^&]+$/);
    // "Waiting" names the Spaces with the shared list, each a link to its Space.
    const waitingSpace = itemOf(await inboxItems(), fx)?.Spaces?.[0]?.Slug ?? '';
    expect(waitingSpace).not.toBe('');
    await expect(
      page.getByTestId('review-waiting').getByTestId('space-name-list').getByRole('link'),
    ).toHaveText([waitingSpace]);
    await expect(row).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('pane-question')).toHaveText(
      `Approve the promotion of ${fx.changeOrderSlug} into staging?`,
    );
    await expect(page.getByTestId('decide-open-link')).toHaveAttribute(
      'href',
      new RegExp(`/${fx.changeOrderSlug}/staging$`),
    );

    // The Stage card in the pane asks for the user's review, and records it in place.
    const review = page.getByTestId('detail-pane').getByTestId('open-review');
    await expect(review).toBeVisible({ timeout: 45_000 });
    await review.getByTestId('review-approve').click();
    const form = review.getByTestId('review-form');
    await expect(form).toBeVisible();
    await form.getByTestId('review-reason').fill('Checked the change in dev.');

    /*
     * The inbox is not read again until the decision is complete, with its verdicts in: a list
     * read before then drops the review from under the pane before it says what was recorded.
     * The verdict reads that follow the approval wait here until the reads are counted.
     */
    let attestSent = false;
    let inboxReadsBeforeVerdicts = 0;
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (
        request.method() === 'POST' &&
        url.pathname.endsWith('/api/attest') &&
        !url.searchParams.has('dry_run')
      )
        attestSent = true;
      else if (attestSent && url.pathname.endsWith('/me/inbox_item'))
        inboxReadsBeforeVerdicts += 1;
    });
    let verdictsAsked: () => void = () => undefined;
    const verdictRead = new Promise<void>((resolve) => (verdictsAsked = resolve));
    let counted: () => void = () => undefined;
    const readsCounted = new Promise<void>((resolve) => (counted = resolve));
    await page.route('**/api/promote*', async (route) => {
      if (attestSent) {
        verdictsAsked();
        await readsCounted;
      }
      await route.continue();
    });
    await form.getByTestId('review-submit').click();
    await verdictRead;
    try {
      expect(inboxReadsBeforeVerdicts).toBe(0);
    } finally {
      counted();
    }

    await expect(page.getByTestId('toast')).toHaveText('Approval recorded.');
    await expect(page.getByTestId('gone-notice')).toHaveCount(0);
    await expect(row).toHaveCount(0, { timeout: 30_000 });
    expect(itemOf(await inboxItems(), fx)).toBeUndefined();
  });
});

test.describe('Inbox — nothing to show', () => {
  test.use({ storageState: 'authentication.json' });

  const answer = (page: Page, reply: () => { status: number; json: unknown }) =>
    page.route('**/me/inbox_item', (route) => route.fulfill(reply()));

  test('empty: "Nothing needs you", and the top bar shows no number', async ({ page }) => {
    await answer(page, () => ({ status: 200, json: { Items: [] } }));
    await page.goto('/inbox');
    await expect(page.getByTestId('empty-state')).toHaveText('Nothing needs you', {
      timeout: 30_000,
    });
    await expect(page.getByTestId('inbox-entry')).toHaveAttribute('aria-label', 'Inbox');
    await expect(page.getByTestId('inbox-entry-count')).toHaveCount(0);
    await expect(page.getByTestId('inbox-row')).toHaveCount(0);
  });

  test('a failed read says so, shows no number, and Try again reads again', async ({
    page,
  }) => {
    let fail = true;
    await answer(page, () =>
      fail
        ? { status: 500, json: { Message: 'The inbox could not be read.' } }
        : { status: 200, json: { Items: [] } },
    );
    await page.goto('/inbox');
    const error = page.getByTestId('error-state');
    await expect(error).toContainText('Could not load your inbox.', { timeout: 30_000 });
    await expect(page.getByTestId('empty-state')).toHaveCount(0);
    await expect(page.getByTestId('inbox-entry-count')).toHaveCount(0);

    fail = false;
    await error.getByTestId('error-retry').click();
    await expect(page.getByTestId('empty-state')).toHaveText('Nothing needs you');
  });

  test('a link to a review that no longer waits says so', async ({ page }) => {
    await answer(page, () => ({ status: 200, json: { Items: [] } }));
    await page.goto('/inbox?item=decided-before-you-came');
    await expect(page.getByTestId('gone-notice')).toHaveText(
      'That review no longer waits for you.',
      { timeout: 30_000 },
    );
    await expect(page.getByTestId('empty-state')).toHaveText('Nothing needs you');
  });
});

test.describe('Inbox — a decision made on the ChangeOrder page', () => {
  test.use({ storageState: 'authentication.json' });

  let fx: ChangeOrderFixture;
  let fixturePage: Page;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    const fixtureContext = await newAuthorizedContext(browser);
    fixturePage = await fixtureContext.newPage();
    fx = await buildChangeOrderFixture(fixturePage, {
      resources: 'minimal',
      releasable: false,
      workflow: 'review',
    });
    await fx.promoteStage('dev');
  });

  test.afterAll(async () => {
    try {
      if (fx) await fx.teardown();
    } finally {
      if (fixturePage) await fixturePage.context().close();
    }
  });

  test('reads the top-bar count again at once, not at the next poll', async ({ page }) => {
    /*
     * The inbox reads are stubbed: one review waits until the approval is sent, none after. Other
     * specs share the server's inbox, so its real count could change on its own. The count polls
     * every 60 seconds, so only a read the decision makes clears it within the timeout below.
     */
    let attested = false;
    const waiting: InboxItem = {
      InboxItemID: 'top-bar-count',
      Reason: 'ReviewWaiting',
      SubjectType: 'ChangeOrder',
      SubjectSlug: fx.changeOrderSlug,
      SubjectSpaceSlug: 'its-space',
      WaitsOn: 'Prerequisites',
      Stage: 'staging',
    };
    await page.route('**/me/inbox_item', (route) =>
      route.fulfill({ status: 200, json: { Items: attested ? [] : [waiting] } }),
    );
    // The decision itself, not its dry runs (`/api/attest?dry_run=true`).
    const isDecision = (url: URL) =>
      url.pathname.endsWith('/api/attest') && !url.searchParams.has('dry_run');
    await page.route(isDecision, async (route) => {
      const response = await route.fetch();
      attested = true;
      await route.fulfill({ response });
    });

    await page.goto(`${fx.changeOrderPath}/staging`);
    await expect(page.getByTestId('inbox-entry-count')).toHaveText('1', { timeout: 30_000 });
    await page.getByTestId('review-approve').click({ timeout: 45_000 });
    const form = page.getByTestId('stage-status').getByTestId('review-form');
    await form.getByTestId('review-reason').fill('Checked the change in dev.');
    await form.getByTestId('review-submit').click();
    await expect.poll(() => attested, { timeout: 15_000 }).toBe(true);

    await expect(page.getByTestId('inbox-entry-count')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId('inbox-entry')).toHaveAttribute('aria-label', 'Inbox');
  });
});
