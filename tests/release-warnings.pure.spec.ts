// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// How the Release details drawer lists the Warn Release Triggers that failed on a Release: each
// linked to its Trigger, with the Units it found something in, named as `space/unit`.
import { expect, test } from '@playwright/test';

import {
  releaseWarnings,
  warningTrigger,
  warningTriggerSlugs,
  warningUnits,
} from '../src/pages/releases/releaseFields';

test('a Release with no warnings lists none', () => {
  expect(releaseWarnings(undefined)).toEqual([]);
  expect(releaseWarnings({})).toEqual([]);
  expect(releaseWarnings({ ValidationWarnings: { 'pol/off/vet-cel': false } })).toEqual([]);
});

test('each failed gate is listed in order, with the Units it found something in', () => {
  expect(
    releaseWarnings({
      ValidationWarnings: {
        'pol/pdb-covered/vet-cel': true,
        'pol/image-pinned/vet-cel': true,
        'pol/replicas-set/vet-cel': true,
      },
      ValidationFailedUnitIDs: {
        'pol/pdb-covered/vet-cel': ['u1', 'u2'],
        'pol/image-pinned/vet-cel': ['u3'],
      },
    }),
  ).toEqual([
    { gate: 'pol/image-pinned/vet-cel', unitIds: ['u3'] },
    { gate: 'pol/pdb-covered/vet-cel', unitIds: ['u1', 'u2'] },
    { gate: 'pol/replicas-set/vet-cel', unitIds: [] },
  ]);
});

test('the Triggers are read by the slugs the gate names hold, each once', () => {
  expect(
    warningTriggerSlugs([
      { gate: 'pol/pdb-covered/vet-cel', unitIds: [] },
      { gate: 'pol/pdb-covered/vet-cel:2', unitIds: [] },
      { gate: 'other/has-service/vet-cel', unitIds: [] },
    ]),
  ).toEqual(['has-service', 'pdb-covered']);
});

test("a warning's Trigger is the one with the Space and slug its gate name holds", () => {
  const triggers = [
    {
      TriggerID: 't-other',
      Slug: 'pdb-covered',
      SpaceSlug: 'other',
      Event: 'Release',
      FunctionName: 'vet-cel',
      ToolchainType: 'Kubernetes/YAML',
    },
    {
      TriggerID: 't-pol',
      Slug: 'pdb-covered',
      SpaceSlug: 'pol',
      Event: 'Release',
      FunctionName: 'vet-cel',
      ToolchainType: 'Kubernetes/YAML',
    },
  ];
  expect(warningTrigger('pol/pdb-covered/vet-cel', triggers)?.TriggerID).toBe('t-pol');
  // Renamed or deleted since: no Trigger to link to.
  expect(warningTrigger('pol/gone/vet-cel', triggers)).toBeUndefined();
  // A name without a Space slug names no single Trigger.
  expect(warningTrigger('pdb-covered/vet-cel', triggers)).toBeUndefined();
});

test('the Units are named space/unit, in name order, and those not read back are counted', () => {
  const slugById = new Map([
    ['u1', 'web-10'],
    ['u2', 'web-9'],
    ['u3', 'api'],
  ]);
  expect(warningUnits(['u1', 'u2', 'u3', 'u4', 'u1'], slugById, 'shop')).toEqual({
    units: [
      { unitId: 'u3', name: 'shop/api' },
      { unitId: 'u2', name: 'shop/web-9' },
      { unitId: 'u1', name: 'shop/web-10' },
    ],
    missing: 1,
  });
});
