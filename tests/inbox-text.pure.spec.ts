// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The words of the Inbox page, from the item `GET /me/inbox_item` returns: the row's phrase, the
 * question the pane asks, "Why you" and "Waiting", and the top-bar entry's name. The wording is the
 * approved design's (design-handoff section 8).
 */
import type { InboxItem } from '@confighub/rtk-query';
import { expect, test } from '@playwright/test';

import {
  inboxEntryLabel,
  inboxItemHref,
  inboxOpenHref,
  inboxOpenLabel,
  inboxQuestion,
  inboxRowFacts,
  inboxWaitingText,
  inboxWhyYou,
} from '../src/pages/inbox/inboxText';

const entryGate: InboxItem = {
  InboxItemID: 'a',
  Reason: 'ReviewWaiting',
  SubjectType: 'ChangeOrder',
  SubjectSlug: 'release-v0.11.3',
  SubjectSpaceSlug: 'confighub-app-base',
  WaitsOn: 'Prerequisites',
  Stage: 'Public',
  Prerequisite: 'prod-approval',
  SpaceCount: 1,
  Spaces: [{ Slug: 'confighub-app-staging' }],
};

const releaseGate: InboxItem = {
  ...entryGate,
  SubjectSlug: 'pin-chart-v1-16-2',
  WaitsOn: 'ReleasePrerequisites',
  Stage: 'prod',
  SpaceCount: 12,
  RequestedByUserID: 'u-jesper',
};

const changeSet: InboxItem = {
  ...entryGate,
  SubjectType: 'ChangeSet',
  SubjectSlug: 'raise-model-timeout',
  SubjectSpaceSlug: 'fraud-scoring-base',
  WaitsOn: 'Final',
  Stage: '',
  Prerequisite: 'peer-review',
  RequestedByUserID: 'u-brian',
};

test('a row says what waits, where, and why you', () => {
  expect(inboxRowFacts(entryGate, undefined)).toBe(
    'Review into Public, 1 Space, named in prod-approval',
  );
  expect(inboxRowFacts(releaseGate, 'Jesper Joergensen')).toBe(
    'Release review in prod, 12 Spaces, asked by Jesper Joergensen',
  );
  expect(inboxRowFacts(changeSet, 'Brian Grant')).toBe(
    'ChangeSet review in fraud-scoring-base, asked by Brian Grant',
  );
});

test('a request whose asker is not read yet falls back to the gate, never an ID', () => {
  expect(inboxRowFacts(releaseGate, undefined)).toBe(
    'Release review in prod, 12 Spaces, named in prod-approval',
  );
  expect(inboxWhyYou(releaseGate, undefined, undefined)).toBe('Named in prod-approval');
});

test('the pane asks the question the item asks', () => {
  expect(inboxQuestion(entryGate)).toBe(
    'Approve the promotion of release-v0.11.3 into Public?',
  );
  expect(inboxQuestion(releaseGate)).toBe('Approve the release of pin-chart-v1-16-2 to prod?');
  expect(inboxQuestion(changeSet)).toBe('Approve the ChangeSet raise-model-timeout?');
});

test('Why you and Waiting', () => {
  expect(inboxWhyYou(releaseGate, 'Jesper Joergensen', '26 Nov, 19:05')).toBe(
    'Asked by Jesper Joergensen, 26 Nov, 19:05',
  );
  expect(inboxWhyYou(entryGate, undefined, undefined)).toBe('Named in prod-approval');
  expect(inboxWaitingText(releaseGate)).toBe('12 Spaces in prod:');
  expect(inboxWaitingText({ ...entryGate, SpaceCount: 0 })).toBeUndefined();
});

test('the top-bar entry counts only what needs you, and says nothing while it does not know', () => {
  expect(inboxEntryLabel(undefined)).toBe('Inbox');
  expect(inboxEntryLabel(0)).toBe('Inbox');
  expect(inboxEntryLabel(1)).toBe('Inbox, 1 needs you');
  expect(inboxEntryLabel(3)).toBe('Inbox, 3 need you');
});

test('an item has an address of its own', () => {
  expect(inboxItemHref('050bbfa9-8180-501b-82d8-0f8de5f78cb8')).toBe(
    '/inbox?item=050bbfa9-8180-501b-82d8-0f8de5f78cb8',
  );
});

test('the way out goes where the item is decided', () => {
  expect(inboxOpenHref(entryGate)).toBe(
    '/change-orders/confighub-app-base/release-v0.11.3/Public',
  );
  expect(inboxOpenLabel(entryGate)).toBe('Open in the Stage card');
  // A sign-off waits on the last Stage, but is decided on the Complete step, not that Stage's card.
  const signOff: InboxItem = { ...entryGate, WaitsOn: 'Final', Stage: 'Public' };
  expect(inboxOpenHref(signOff)).toBe(
    '/change-orders/confighub-app-base/release-v0.11.3/__change_order_complete__',
  );
  expect(inboxOpenLabel(signOff)).toBe('Open the Complete step');
  expect(inboxOpenLabel(changeSet)).toBe('Open the ChangeSet');
  expect(inboxOpenLabel({ ...entryGate, WaitsOn: 'ReviewRequests', Stage: '' })).toBe(
    'Open the ChangeOrder',
  );
});
