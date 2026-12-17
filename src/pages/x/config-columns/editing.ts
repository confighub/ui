// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/** What editing a value in the document needs to decide, kept apart from the page that draws it. */
import { guardsNotClearedByDefault } from '@/utility/clearance-functions';
import type { BlameField, WithheldGuard } from '@confighub/rtk-query';
import { parseAllDocuments } from 'yaml';

import { type LineTokens, tokenizeLine } from './docModel';

/**
 * Whether a line's value is edited here, and if not, why:
 * - `value`: a value written on this line, which an edit replaces.
 * - `link`: a Link writes it from another Unit, and would write it again over any edit, so it
 *   is changed at its source.
 * - `trigger`: a Trigger writes it, likewise.
 * - `none`: the line holds no single value, such as a key that opens a map.
 */
export type EditKind = 'value' | 'link' | 'trigger' | 'none';

export function editKind(field: BlameField | undefined, tokens: LineTokens): EditKind {
  if (!field?.Path || tokens.comment) return 'none';
  const value = tokens.value.trim();
  // A block scalar's text is on the lines after it, which one line's edit does not reach.
  if (!value || /^[|>][+-]?\d*$/.test(value)) return 'none';
  const flags = field.Flags ?? [];
  if (flags.includes('SetByLink')) return 'link';
  if (flags.includes('SetByTrigger')) return 'trigger';
  return 'value';
}

/** The guards on a field that a plain edit is not cleared for, and so has to be unlocked past. */
export function lockingGuards(field: BlameField | undefined): WithheldGuard[] {
  return guardsNotClearedByDefault(
    Object.entries(field?.Guards ?? {}).map(([Key, Value]) => ({ Key, Value })),
  );
}

/** A line's value as it is typed: what follows the key, without the space after the colon. */
export function valueText(lineText: string): string {
  return tokenizeLine(lineText).value.trimStart();
}

/** The configuration with each edited line's value replaced. Lines are numbered from 1. */
export function applyEdits(text: string, edits: ReadonlyMap<number, string>): string {
  if (edits.size === 0) return text;
  const lines = text.split('\n');
  for (const [line, value] of edits) {
    const at = line - 1;
    if (at < 0 || at >= lines.length) continue;
    const tokens = tokenizeLine(lines[at]);
    lines[at] =
      `${tokens.indent}${tokens.dash}${tokens.key}${tokens.colon}${tokens.key ? ' ' : ''}${value}`;
  }
  return lines.join('\n');
}

/** What is wrong with the text as YAML, or undefined when it parses. */
export function yamlProblem(text: string): string | undefined {
  for (const document of parseAllDocuments(text)) {
    const error = document.errors[0];
    if (error) return error.message.split('\n')[0];
  }
  return undefined;
}
