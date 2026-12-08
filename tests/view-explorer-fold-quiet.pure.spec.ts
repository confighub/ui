// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { expect, test } from '@playwright/test';

import { defaultViewDef } from '../src/pages/x/view-explorer/model/fields';
import {
  type GroupNode,
  type TableItem,
  buildGroupTree,
  flattenGroups,
  foldQuiet,
  quietKey,
} from '../src/pages/x/view-explorer/model/grouping';
import type { ViewDef } from '../src/pages/x/view-explorer/model/types';
import {
  decodeDraftParam,
  diffViewDefs,
  encodeDraftParam,
  foldsQuiet,
  viewDefsEqual,
} from '../src/pages/x/view-explorer/model/view-codec';
import { referencedFields } from '../src/pages/x/view-explorer/queries/useUniverseRows';

interface Row {
  id: string;
  group: string;
  quiet: boolean;
}

const r = (id: string, group: string, quiet: boolean): Row => ({ id, group, quiet });
const isQuiet = (row: Row) => row.quiet;
const describe = (items: readonly TableItem<Row>[]) =>
  items.map((i) =>
    i.type === 'group' ? `group ${i.node.value}` : i.type === 'quiet' ? `fold ${i.rows.length}${i.open ? ' open' : ''}` : i.row.id,
  );

test.describe('folding the up-to-date Variants', () => {
  const rows = [r('a', 'cart', false), r('b', 'cart', true), r('c', 'cart', true), r('d', 'cart', false), r('e', 'web', true)];
  const tree: GroupNode<Row>[] = buildGroupTree(rows, [{ field: 'Component', value: (x) => x.group }]);

  test('each group\'s quiet rows become one line after the others, in their order', () => {
    const items = foldQuiet(flattenGroups(rows, tree, new Set()), isQuiet, new Set());
    // One quiet row (web) is left as it is: a fold of one hides nothing.
    expect(describe(items)).toEqual(['group cart', 'a', 'd', 'fold 2', 'group web', 'e']);
  });

  test('an open fold shows its rows after the line; a folded group hides it all', () => {
    const open = new Set([quietKey('Component=cart')]);
    expect(describe(foldQuiet(flattenGroups(rows, tree, new Set()), isQuiet, open))).toEqual([
      'group cart',
      'a',
      'd',
      'fold 2 open',
      'b',
      'c',
      'group web',
      'e',
    ]);
    expect(describe(foldQuiet(flattenGroups(rows, tree, new Set(['Component=cart'])), isQuiet, new Set()))).toEqual([
      'group cart',
      'group web',
      'e',
    ]);
  });

  test('without groups the whole list has one fold', () => {
    const items = foldQuiet(flattenGroups(rows, [], new Set()), isQuiet, new Set());
    expect(describe(items)).toEqual(['a', 'd', 'fold 3']);
    expect(items.find((i) => i.type === 'quiet')).toMatchObject({ key: quietKey('') });
  });

  test('a Spaces view folds unless it turns folding off; the change list names the toggle', () => {
    const base = defaultViewDef('Space');
    expect(foldsQuiet(base)).toBe(true);
    expect(foldsQuiet({ ...base, foldQuiet: false })).toBe(false);
    expect(foldsQuiet(defaultViewDef('Unit'))).toBe(false);
    expect(diffViewDefs(base, { ...base, foldQuiet: false })).toEqual(['Shows every Variant']);
    expect(diffViewDefs({ ...base, foldQuiet: false }, base)).toEqual(['Folds the up-to-date Variants']);
  });

  test('a link made when folding was off by default, with foldQuiet true, opens as on with no key', () => {
    const base = defaultViewDef('Space');
    const old = decodeDraftParam(encodeDraftParam({ ...base, foldQuiet: true } as unknown as ViewDef));
    expect(old).not.toBeNull();
    expect(old && 'foldQuiet' in old).toBe(false);
    expect(old && viewDefsEqual(old, base)).toBe(true);
    const off = decodeDraftParam(encodeDraftParam({ ...base, foldQuiet: false }));
    expect(off?.foldQuiet).toBe(false);
  });

  test('folding reads the status, so the Space list asks for the counts even with no Status column', () => {
    const view = { ...defaultViewDef('Space'), columns: [{ name: 'Slug' }] };
    expect(referencedFields({ ...view, foldQuiet: false })).not.toContain('Status');
    expect(referencedFields(view)).toContain('Status');
  });
});
