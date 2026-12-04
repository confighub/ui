// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * THE ISSUES UNDER THE PROMOTION STAGES SAY WHAT THEY BLOCK, AS THE SERVER DOES.
 *
 * The server passes over a Stage that selects no Space, so an empty Stage is reported only when
 * no Stage selects a Space, and then nothing can be promoted. No workflow blocks nothing (the
 * server promotes into the ChangeOrder's own scope, with no gates). The sentence names Stages as
 * the list does: `Stage "prod"`.
 */
import { expect, test } from '@playwright/test';

import { buildChangeOrderSequence, previousStageOf } from '../src/pages/x/apps/change-order/changeOrderStages';
import {
  describeSequenceProblem,
  sequenceProblemsBlock,
  sequenceProblemsCopy,
} from '../src/pages/change-orders/components/sequenceProblem';
import type { ChangeOrderSequenceProblem } from '../src/pages/x/apps/change-order/changeOrderTypes';

const empty = (...names: string[]): ChangeOrderSequenceProblem[] =>
  names.map((stageName) => ({ kind: 'stage-selects-nothing', stageName }));

const space = (id: string) => ({ Space: { SpaceID: id } }) as Parameters<typeof buildChangeOrderSequence>[1][string][number];
const workflow = { Stages: [{ Name: 'dev' }, { Name: 'staging' }, { Name: 'prod' }] } as Parameters<typeof buildChangeOrderSequence>[0];

test('no Stage selects a Space: every Stage is reported, and nothing can be promoted', () => {
  const sequence = buildChangeOrderSequence(workflow, {}, ['base']);
  expect(sequence.problems).toEqual(empty('dev', 'staging', 'prod'));
  expect(sequenceProblemsBlock(sequence.problems)).toBe(sequenceProblemsCopy.blocksAll);
});

test('a Stage that selects no Space beside one that does is passed over, not reported', () => {
  const sequence = buildChangeOrderSequence(workflow, { prod: [space('prod-1')] }, ['base']);
  expect(sequence.problems).toEqual([]);
  expect(sequenceProblemsBlock(sequence.problems)).toBeUndefined();
  const prod = sequence.stages.find((stage) => stage.id === 'prod');
  // Every Stage before it is passed over, so it is entered from the Origins, as the first is.
  expect(prod?.isFirst).toBe(true);
});

test('the Stage after one that selects no Space is entered from the Stage with Spaces before it', () => {
  const sequence = buildChangeOrderSequence(workflow, { dev: [space('dev-1')], prod: [space('prod-1')] }, ['base']);
  expect(sequence.problems).toEqual([]);
  const prod = sequence.stages.find((stage) => stage.id === 'prod');
  expect(prod?.previousStageId).toBe('dev');
  expect(prod?.isFirst).toBe(false);
  expect(prod === undefined ? undefined : previousStageOf(sequence, prod)?.id).toBe('dev');
});

test('no workflow blocks nothing', () => {
  expect(sequenceProblemsBlock([{ kind: 'no-workflow' }])).toBeUndefined();
});

test('the list and the sentence name a Stage the same way', () => {
  expect(describeSequenceProblem({ kind: 'stage-selects-nothing', stageName: 'qa' })).toBe('Stage "qa" selects no Space.');
});

test('the title counts the issues', () => {
  expect(sequenceProblemsCopy.title(1)).toBe('1 issue');
  expect(sequenceProblemsCopy.title(3)).toBe('3 issues');
});
