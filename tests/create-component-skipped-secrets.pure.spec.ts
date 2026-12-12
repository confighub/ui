// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// The New component wizard skips the Secrets the server's upload skips
// (`k8skit.SecretHoldsValues`): a v1/Secret with an entry in `data` or
// `stringData`. A Secret with neither, which a controller fills in on the
// cluster, becomes a Unit like any other resource.

import { expect, test } from '@playwright/test';

import { secretHoldsValues } from '../src/pages/x/apps/secretHoldsValues';

const secret = (body: string) => `apiVersion: v1\nkind: Secret\nmetadata:\n  name: s\n  namespace: demo\n${body}`;

test('a Secret with values is skipped', () => {
  expect(secretHoldsValues('Secret', secret('data:\n  token: dG9rZW4=\n'))).toBe(true);
  expect(secretHoldsValues('Secret', secret('stringData:\n  token: token\n'))).toBe(true);
});

test('a Secret with no values is uploaded', () => {
  expect(secretHoldsValues('Secret', secret('type: kubernetes.io/tls\n'))).toBe(false);
  expect(secretHoldsValues('Secret', secret('data: {}\nstringData: {}\n'))).toBe(false);
});

test('a resource that is not a v1/Secret is uploaded', () => {
  expect(secretHoldsValues('ConfigMap', 'apiVersion: v1\nkind: ConfigMap\ndata:\n  a: b\n')).toBe(false);
  expect(secretHoldsValues('Secret', 'apiVersion: example.io/v1\nkind: Secret\ndata:\n  a: b\n')).toBe(false);
});

test('a Secret that does not parse is skipped', () => {
  expect(secretHoldsValues('Secret', 'kind: Secret\ndata: [unclosed\n')).toBe(true);
});
