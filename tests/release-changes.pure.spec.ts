// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { expect, test } from '@playwright/test';

import {
  agentMark,
  attentionFirst,
  quotedUpstream,
  revisionAuthor,
  revisionDescription,
  revisionLines,
  unitSpan,
} from '../src/pages/releases/releaseChanges';

test.describe('releaseChanges', () => {
  test('agentMark reads the mark from a User-Agent', () => {
    expect(agentMark('cub/v0.11 (darwin) (agent: claude-code)')).toBe('(agent: claude-code)');
    expect(agentMark('cub/v0.11 (agent)')).toBe('(agent)');
    expect(agentMark('cub/v0.11 (darwin)')).toBe('');
    expect(agentMark(undefined)).toBe('');
  });

  test('revisionAuthor names the user and the agent, or automation', () => {
    const names = { u1: 'alice' };
    expect(revisionAuthor({ UserID: 'u1', UserAgent: 'cub (agent: bot)' }, names)).toBe(
      'alice (agent: bot)',
    );
    expect(revisionAuthor({ UserID: 'u1' }, names)).toBe('alice');
    expect(revisionAuthor({}, names)).toBe('automation');
  });

  test('revisionDescription says when a change was not described', () => {
    expect(revisionDescription({ Description: 'UpdateUnit', Undescribed: true })).toBe(
      '(no description)',
    );
    expect(revisionDescription({ Description: 'raise replicas' })).toBe('raise replicas');
  });

  test('revisionLines folds alike runs and counts automated revisions', () => {
    const lines = revisionLines([
      { RevisionNum: 2, Description: 'tune', UserID: 'u1' },
      { RevisionNum: 3, Description: 'tune', UserID: 'u1' },
      { RevisionNum: 4, Automated: true, Source: 'Resolve' },
      { RevisionNum: 5, Description: 'other', UserID: 'u1' },
      { RevisionNum: 6, Automated: true, Source: 'Trigger' },
    ]);
    expect(lines).toEqual([
      {
        kind: 'revisions',
        first: { RevisionNum: 2, Description: 'tune', UserID: 'u1' },
        last: { RevisionNum: 3, Description: 'tune', UserID: 'u1' },
      },
      {
        kind: 'revisions',
        first: { RevisionNum: 5, Description: 'other', UserID: 'u1' },
        last: { RevisionNum: 5, Description: 'other', UserID: 'u1' },
      },
      { kind: 'automated', count: 2, sources: ['Resolve', 'Trigger'] },
    ]);
  });

  test('quotedUpstream finds the one upstream Revision a promotion replayed', () => {
    const upstream = {
      FromRevisionNum: 2,
      ToRevisionNum: 3,
      Revisions: [{ RevisionNum: 3, Description: 'run three' }],
    };
    expect(
      quotedUpstream({ Description: 'Replayed revision 3 of base/web: run three' }, upstream)
        ?.RevisionNum,
    ).toBe(3);
    expect(quotedUpstream({ Description: 'merge from base' }, upstream)).toBeUndefined();
  });

  test('unitSpan says which Revisions a change spans, and that a Unit was deleted', () => {
    expect(unitSpan({ UnitID: 'u', Change: 'Added', ToRevisionNum: 2 })).toBe('at revision 2');
    expect(
      unitSpan({ UnitID: 'u', Change: 'Changed', FromRevisionNum: 2, ToRevisionNum: 4 }),
    ).toBe('revisions 2 to 4');
    expect(unitSpan({ UnitID: 'u', Change: 'Removed', FromRevisionNum: 3 })).toBe(
      'last released at revision 3',
    );
    expect(unitSpan({ Change: 'Changed', FromRevisionNum: 2, ToRevisionNum: 4 })).toBe(
      'revisions 2 to 4, since deleted',
    );
    expect(unitSpan({ Change: 'Emptied', FromRevisionNum: 4 })).toBe('since deleted');
  });

  test('attentionFirst lists the Units a Release deletes resources of first', () => {
    const order = attentionFirst([
      { UnitSlug: 'a', Change: 'Added' },
      { UnitSlug: 'b', Change: 'Changed' },
      { UnitSlug: 'c', Change: 'Removed' },
      { UnitSlug: 'd', Change: 'Changed' },
      { UnitSlug: 'e', Change: 'Emptied' },
    ]).map((unit) => unit.UnitSlug);
    expect(order).toEqual(['c', 'e', 'b', 'd', 'a']);
  });
});
