// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
import { expect, test } from '@playwright/test';

import { defaultViewDef } from '../src/pages/x/view-explorer/model/fields';
import {
  type Pin,
  type PinValue,
  decodePin,
  encodePin,
  isActiveFilter,
  pinColumn,
  pinFilterPasses,
  pinFilterText,
  pinIdOfColumn,
  pinLabel,
  pinOfColumn,
  pinAnnotationKey,
  pinState,
  positionalPinKey,
  pinsThatFit,
  railPinWidth,
  samePinField,
  toggleFilterSetHere,
  toggleFilterValue,
} from '../src/pages/x/view-explorer/model/pins';
import { diffViewDefs, viewDefFromSaved, viewDefToSave, viewDefsEqual } from '../src/pages/x/view-explorer/model/view-codec';
import { GROUP_BY_ANNOTATION_KEY } from '../src/pages/x/view-explorer/model/annotations';
import { idGen } from './fixtures/view-explorer-model-views';

const pin = (over: Partial<Pin> = {}): Pin => ({
  id: 'p1',
  componentId: 'c-checkout',
  unit: 'config',
  kind: 'ConfigMap',
  name: 'checkout-config',
  path: 'data.CURRENCY',
  label: 'CURRENCY',
  ...over,
});

test.describe('pins', () => {
  test('a pin is kept in its annotation and read back the same, under its own id', () => {
    const p = pin();
    expect(decodePin(encodePin(p), 'p1')).toEqual(p);
    expect(decodePin(encodePin(p), 'p9')?.id).toBe('p9');
    // Short enough for one annotation (1,024 characters), even for a long path.
    expect(
      encodePin(
        pin({ path: 'spec.template.spec.containers.0.env.12.valueFrom.configMapKeyRef.name' }),
      ).length,
    ).toBeLessThan(1024);
  });

  test('an annotation that is not a pin reads as none', () => {
    expect(decodePin('not json', 'p1')).toBeNull();
    expect(decodePin('{"c":"x"}', 'p1')).toBeNull();
  });

  test('the label is the last part of the path that is not a list position', () => {
    expect(pinLabel('data.CURRENCY')).toBe('CURRENCY');
    expect(pinLabel('spec.template.spec.containers.0.image')).toBe('image');
    expect(pinLabel('spec.ports.0')).toBe('ports');
  });

  test('a pin column names its pin, and no other column does', () => {
    expect(pinIdOfColumn(pinColumn(pin()))).toBe('p1');
    expect(pinIdOfColumn('Slug')).toBeNull();
  });

  test('the same field is the same pin whatever its id or label', () => {
    expect(samePinField(pin(), pin({ id: 'p2', label: 'x' }))).toBe(true);
    expect(samePinField(pin(), pin({ name: 'other' }))).toBe(false);
  });

  test('a value is the same as upstream, set here, or not there', () => {
    expect(pinState('USD', { value: 'USD', name: 'prod' }).state).toBe('same');
    expect(pinState('EUR', { value: 'USD', name: 'prod' })).toEqual({
      value: 'EUR',
      state: 'override',
      upstream: 'USD',
      upstreamName: 'prod',
    });
    expect(pinState(undefined, { value: 'USD', name: 'prod' }).state).toBe('absent');
    // No upstream, or one without the field: nothing to differ from.
    expect(pinState('USD', null).state).toBe('same');
    expect(pinState('USD', { value: undefined, name: 'prod' }).state).toBe('same');
    // An upstream that was not read is not the same: the value is not compared.
    expect(pinState('USD', null, true)).toEqual({ value: 'USD', state: 'unknown' });
    expect(pinState(undefined, null, true).state).toBe('absent');
  });

  test('the rail takes the pins that fit, in order; the others are for the whole table', () => {
    const a = pin({ id: 'a', label: 'CURRENCY' });
    const b = pin({ id: 'b', label: 'PRICING_RULES' });
    const c = pin({ id: 'c', label: 'FEATURE_SPLIT_TENDER' });
    expect(pinsThatFit([a, b, c], railPinWidth(a) + railPinWidth(b)).map((p) => p.id)).toEqual(
      ['a', 'b'],
    );
    expect(pinsThatFit([a, b, c], 0)).toEqual([]);
  });

  test('a filter is kept in the pin\'s annotation, and one that lets all through is not kept', () => {
    const p = pin({ filter: { values: ['EUR'], setHere: true } });
    expect(decodePin(encodePin(p), 'p1')).toEqual(p);
    expect(decodePin(encodePin(pin({ filter: {} })), 'p1')?.filter).toBeUndefined();
    expect(decodePin('{"c":"c","u":"u","k":"K","n":"n","p":"a.b","f":{"v":[1]}}', 'p1')?.filter).toBeUndefined();
  });

  test('a filter passes a value it names, and only one set here when it asks for that', () => {
    const eur: PinValue = { value: 'EUR', state: 'override', upstream: 'USD', upstreamName: 'prod' };
    const usd: PinValue = { value: 'USD', state: 'same' };
    expect(pinFilterPasses({ values: ['EUR'] }, eur)).toBe(true);
    expect(pinFilterPasses({ values: ['EUR'] }, usd)).toBe(false);
    expect(pinFilterPasses({ setHere: true }, eur)).toBe(true);
    expect(pinFilterPasses({ setHere: true }, usd)).toBe(false);
    expect(pinFilterPasses({ values: ['USD'], setHere: true }, usd)).toBe(false);
    // A Variant without the field, or of another Component (no value), never passes.
    expect(pinFilterPasses({ setHere: true }, { value: undefined, state: 'absent' })).toBe(false);
    expect(pinFilterPasses({ values: ['EUR'] }, undefined)).toBe(false);
    // One whose upstream is not known may be set here, so "set here" keeps it; a value still filters it.
    const unknown: PinValue = { value: 'EUR', state: 'unknown' };
    expect(pinFilterPasses({ setHere: true }, unknown)).toBe(true);
    expect(pinFilterPasses({ values: ['USD'], setHere: true }, unknown)).toBe(false);
  });

  test('a value in the menu filters to it; a second click clears it; set here stays as it is', () => {
    expect(toggleFilterValue(undefined, 'EUR')).toEqual({ values: ['EUR'] });
    expect(toggleFilterValue({ values: ['EUR'] }, 'EUR')).toBeUndefined();
    expect(toggleFilterValue({ values: ['EUR'] }, 'USD')).toEqual({ values: ['USD'] });
    expect(toggleFilterValue({ values: ['EUR'], setHere: true }, 'EUR')).toEqual({ setHere: true });
    expect(toggleFilterSetHere({ values: ['EUR'] })).toEqual({ values: ['EUR'], setHere: true });
    expect(toggleFilterSetHere({ setHere: true })).toBeUndefined();
    expect(isActiveFilter({})).toBe(false);
  });

  test('a filter reads as one line', () => {
    expect(pinFilterText(pin(), { values: ['EUR'] })).toBe('CURRENCY is EUR');
    expect(pinFilterText(pin(), { values: ['EUR', 'USD'], setHere: true })).toBe('CURRENCY is EUR or USD, set here');
  });

  test('the change list names pins and their filters, matching pins by field', () => {
    const base = { ...defaultViewDef('Space'), fieldPins: [pin({ id: 'field-pin-1' })] };
    expect(diffViewDefs(base, { ...base, fieldPins: [pin({ id: 'x', filter: { values: ['EUR'] } })] })).toEqual([
      'Filter on a pinned field: CURRENCY is EUR',
    ]);
    expect(diffViewDefs({ ...base, fieldPins: [pin({ filter: { values: ['EUR'] } })] }, base)).toEqual([
      'Removed the filter on CURRENCY',
    ]);
    expect(diffViewDefs(defaultViewDef('Space'), base)).toEqual(['Pinned CURRENCY']);
    expect(diffViewDefs(base, defaultViewDef('Space'))).toEqual(['Unpinned CURRENCY']);
  });

  test('a group on a pin is written by the pin\'s place, the id a saved View gives it', () => {
    const pins = [pin({ id: 'field-pin-new-a' }), pin({ id: 'field-pin-new-b', path: 'data.X' })];
    expect(positionalPinKey(pinColumn(pins[1]), pins)).toBe('vx:pin:field-pin-2');
    expect(positionalPinKey('Component', pins)).toBe('Component');
    expect(pinOfColumn(pins, 'vx:pin:field-pin-new-a')?.id).toBe('field-pin-new-a');
    expect(pinOfColumn(pins, 'Component')).toBeUndefined();
  });

  test('a view grouped by a pin equals its saved copy, whose pins have new ids', () => {
    const work = {
      ...defaultViewDef('Space'),
      groupBy: ['Component', 'vx:pin:field-pin-new-a'],
      fieldPins: [pin({ id: 'field-pin-new-a' })],
    };
    const saved = { ...work, groupBy: ['Component', 'vx:pin:field-pin-1'], fieldPins: [pin({ id: 'field-pin-1' })] };
    expect(viewDefsEqual(work, saved)).toBe(true);
    expect(diffViewDefs(saved, work)).toEqual([]);
    expect(diffViewDefs({ ...work, groupBy: ['Component'] }, work)).toEqual(['Grouped by Component › CURRENCY']);
  });

  test('a pin that cannot be read leaves the others, and a group on one of them, as saved', () => {
    const second = pin({ id: 'x', path: 'data.REGION', label: 'REGION' });
    const loaded = viewDefFromSaved(
      {
        Slug: 'v',
        Annotations: {
          [pinAnnotationKey(1)]: 'not a pin',
          [pinAnnotationKey(2)]: encodePin(second),
          [GROUP_BY_ANNOTATION_KEY]: 'vx:pin:field-pin-2',
        },
      },
      { Slug: 'f', From: 'Space' },
      idGen(),
    ).def;
    expect(loaded.fieldPins?.map((p) => p.label)).toEqual(['REGION']);
    expect(pinOfColumn(loaded.fieldPins, loaded.groupBy[0])?.label).toBe('REGION');
    // Saved again, the pin takes the first place and the group follows it there.
    const saved = viewDefToSave(loaded);
    if (!saved.ok) throw new Error(saved.error);
    expect(saved.annotations[GROUP_BY_ANNOTATION_KEY]).toBe('vx:pin:field-pin-1');
    expect(saved.annotations[pinAnnotationKey(1)]).toBe(encodePin(second));
    expect(saved.annotations[pinAnnotationKey(2)]).toBeNull();
  });
});
