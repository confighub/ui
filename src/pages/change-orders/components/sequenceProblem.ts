// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import type { ChangeOrderSequenceProblem } from '../../x/apps/change-order/changeOrderTypes';

/**
 * A sequence problem, said plainly.
 *
 * `changeOrderStages.ts` degrades to "not in the sequence" and REPORTS rather than
 * guessing, on the stated grounds that a ChangeOrder view which quietly invents an
 * order is worse than one admitting it cannot find one. Carrying that answer to
 * the screen is the whole point; rounding it off here would undo it.
 */
export function describeSequenceProblem(problem: ChangeOrderSequenceProblem): string {
  switch (problem.kind) {
    case 'no-workflow':
      return 'No ChangeWorkflow governs this ChangeOrder.';
    case 'stage-selects-nothing':
      return `${stageName(problem.stageName)} selects no Space.`;
  }
}

const stageName = (name: string) => `Stage "${name}"`;

export const sequenceProblemsCopy = {
  title: (n: number) => (n === 1 ? '1 issue' : `${n} issues`),
  blocksAll: 'Nothing can be promoted.',
} as const;

/**
 * What the problems block, in a few words, or `undefined` when they block nothing. The server
 * passes over a Stage that selects no Space, so the sequence reports one only when no Stage
 * selects a Space, and then nothing can be promoted. No workflow blocks nothing: the server then
 * promotes into the ChangeOrder's own scope, with no gates.
 */
export function sequenceProblemsBlock(problems: readonly ChangeOrderSequenceProblem[]): string | undefined {
  return problems.some((p) => p.kind === 'stage-selects-nothing') ? sequenceProblemsCopy.blocksAll : undefined;
}
