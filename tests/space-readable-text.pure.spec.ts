// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// Space ids in text the server writes for people, named by their Space or left out. No page and
// no server.
import { expect, test } from '@playwright/test';

import { idsInTexts, nameIds } from '../src/pages/space-detail/model/readableText';

const A = 'fd007201-7154-4262-b681-2609ed003eb5';
const B = '754E11A7-E6A1-4122-8602-DD765386B983';

test('finds each id once, in lower case', () => {
  expect(idsInTexts([`Cloned from ${A}/worker`, undefined, `Cloned from ${A}/app`, `x ${B}`])).toEqual([
    A,
    B.toLowerCase(),
  ]);
  expect(idsInTexts(['Replayed revision 3 of checkout-dev/app', undefined])).toEqual([]);
});

test('names an id by its Space', () => {
  const names = new Map([[A, 'checkout-prod']]);
  expect(nameIds(`Cloned from ${A}/worker`, names)).toBe('Cloned from checkout-prod/worker');
  expect(nameIds(`Copied ${A}`, names)).toBe('Copied checkout-prod');
});

test('leaves out an id that has no name, and never shows it', () => {
  const text = nameIds(`Cloned from ${B}/api`, new Map());
  expect(text).toBe('Cloned from api');
  expect(nameIds(`From ${B}`, new Map())).toBe('From another Space');
});

test('leaves text with no id as it is', () => {
  expect(nameIds('maxReplicas 10 → 14', new Map())).toBe('maxReplicas 10 → 14');
  expect(nameIds(undefined, new Map())).toBeUndefined();
  expect(nameIds('', new Map())).toBe('');
});
