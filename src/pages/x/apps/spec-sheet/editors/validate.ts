// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

// What kind of value a field holds, for its editor and its check. An invalid value keeps the
// editor open with a short error.

import { parseImageRef } from '../../imageRef';

export type EditorKind = 'image' | 'quantity' | 'integer' | 'boolean' | 'line' | 'multiline';

const QUANTITY_PATH = /(^|\.)resources\.(requests|limits)\.[^.]+$/;
const INTEGER_KEYS = new Set([
  'replicas',
  'containerPort',
  'hostPort',
  'port',
  'targetPort',
  'nodePort',
  'initialDelaySeconds',
  'periodSeconds',
  'timeoutSeconds',
  'failureThreshold',
  'successThreshold',
  'terminationGracePeriodSeconds',
  'revisionHistoryLimit',
  'minReadySeconds',
  'progressDeadlineSeconds',
  'runAsUser',
  'runAsGroup',
  'fsGroup',
]);

/** The editor a field gets, from its path and its current value. */
export function editorKindOf(path: string, value: unknown): EditorKind {
  const last = path.split('.').pop() ?? '';
  if (last === 'image' && /(^|\.)(containers|initContainers)\.\d+\.image$/.test(path)) return 'image';
  if (QUANTITY_PATH.test(path)) return 'quantity';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number' && Number.isInteger(value)) return 'integer';
  if (INTEGER_KEYS.has(last) && (typeof value === 'number' || value === undefined)) return 'integer';
  if (typeof value === 'string' && value.includes('\n')) return 'multiline';
  return 'line';
}

const QUANTITY = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+|Ki|Mi|Gi|Ti|Pi|Ei|n|u|m|k|M|G|T|P|E)?$/;
// A full image reference: an optional registry host, the repository path, then an optional image
// tag and an optional digest.
const IMAGE_PATH_PART = '[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*';
const IMAGE_REF = new RegExp(
  `^(?:[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*(?::\\d+)?/)?${IMAGE_PATH_PART}(?:/${IMAGE_PATH_PART})*` +
    '(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?' +
    '(?:@[A-Za-z][A-Za-z0-9]*(?:[-_+.][A-Za-z][A-Za-z0-9]*)*:[0-9a-fA-F]{32,})?$',
);

/** The short error of an invalid value, or undefined when it is valid. */
export function validateValue(kind: EditorKind, text: string): string | undefined {
  switch (kind) {
    case 'quantity':
      return QUANTITY.test(text.trim()) ? undefined : 'Not a quantity: try 4Gi';
    case 'integer':
      return /^-?\d+$/.test(text.trim()) ? undefined : 'Not a whole number';
    case 'boolean':
      return text === 'true' || text === 'false' ? undefined : 'Not true or false';
    case 'image':
      return IMAGE_REF.test(text) ? undefined : 'Not an image reference';
    default:
      return undefined;
  }
}

/** Where an image's tag (or digest) starts and ends, for the editor to select it; null when it has neither. */
export function imageTagRange(image: string): [number, number] | null {
  const ref = parseImageRef(image);
  if (ref?.digest) return [image.length - ref.digest.length, image.length];
  if (ref?.tag) return [image.length - ref.tag.length, image.length];
  return null;
}
