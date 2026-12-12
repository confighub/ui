// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT
//
// The editor of a spec sheet value: which editor a field gets, and the check of its value.

import { expect, test } from '@playwright/test';
import { editorKindOf, imageTagRange, validateValue } from '../src/pages/x/apps/spec-sheet/editors/validate';

test.describe('spec sheet editor', () => {
  test('a field gets the editor of its kind', () => {
    expect(editorKindOf('spec.template.spec.containers.0.image', 'ghcr.io/a/b:slim')).toBe('image');
    expect(editorKindOf('spec.template.spec.containers.0.resources.limits.memory', '4Gi')).toBe('quantity');
    expect(editorKindOf('spec.replicas', 2)).toBe('integer');
    expect(editorKindOf('spec.template.spec.automountServiceAccountToken', false)).toBe('boolean');
    expect(editorKindOf('spec.template.spec.containers.0.env.2.value', 'production')).toBe('line');
    expect(editorKindOf('data.note', 'a\nb')).toBe('multiline');
  });

  test('an invalid value has a short error', () => {
    expect(validateValue('quantity', '4 GB')).toBe('Not a quantity: try 4Gi');
    expect(validateValue('quantity', '6Gi')).toBeUndefined();
    expect(validateValue('quantity', '250m')).toBeUndefined();
    expect(validateValue('integer', '3')).toBeUndefined();
    expect(validateValue('integer', 'three')).toBe('Not a whole number');
    expect(validateValue('image', 'ghcr.io/openclaw/openclaw:2026.11.1-slim')).toBeUndefined();
    expect(validateValue('image', 'ghcr.io/openclaw/openclaw:bad tag')).toBe('Not an image reference');
    expect(validateValue('line', 'anything at all')).toBeUndefined();
  });

  test('the image editor selects the image tag or the digest', () => {
    expect(imageTagRange('ghcr.io/openclaw/openclaw:slim')).toEqual([26, 30]);
    expect(imageTagRange('localhost:5000/app@sha256:abc')).toEqual([19, 29]);
    expect(imageTagRange('localhost:5000/app')).toBeNull();
    expect(imageTagRange('nginx')).toBeNull();
  });

  test('the image editor takes a whole image reference', () => {
    const digest = 'sha256:0123456789abcdef0123456789abcdef';
    expect(validateValue('image', 'nginx')).toBeUndefined();
    expect(validateValue('image', 'nginx:1.25.3')).toBeUndefined();
    expect(validateValue('image', 'otel/opentelemetry-collector:0.110.0')).toBeUndefined();
    expect(validateValue('image', 'registry.example.com/team/app:v2')).toBeUndefined();
    expect(validateValue('image', 'localhost:5000/app')).toBeUndefined();
    expect(validateValue('image', `localhost:5000/app@${digest}`)).toBeUndefined();
    expect(validateValue('image', `nginx:1.25.3@${digest}`)).toBeUndefined();
    expect(validateValue('image', '')).toBe('Not an image reference');
    expect(validateValue('image', 'nginx@1.25.3')).toBe('Not an image reference');
    expect(validateValue('image', 'Nginx:1.25')).toBe('Not an image reference');
    expect(validateValue('image', ' nginx:1.25')).toBe('Not an image reference');
    expect(validateValue('image', 'nginx:')).toBe('Not an image reference');
  });
});
