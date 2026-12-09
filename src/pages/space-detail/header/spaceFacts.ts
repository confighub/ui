// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The words of the Space header above the verdict: the description and the live words. Pure, so the
 * pure spec checks them with the verdict.
 */
import {
  type LiveStatus,
  type VitalTone,
  deriveHealthPresentation,
  deriveSyncPresentation,
} from '@/pages/x/apps/liveStatus';
import { readmeBody } from '@/pages/x/apps/readme';

const HEADING = /^#{1,6}\s/;
const ONLY_URL = /^<?https?:\/\/\S+>?$/;
const IMAGE = /^!\[/;
const HTML_BLOCK = /^<[!/a-zA-Z]/;

/** A paragraph's Markdown marks removed: links keep their text, emphasis and code lose their marks. */
function plainText(paragraph: string): string {
  return paragraph
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The Space's description: the first paragraph of its `Readme` annotation, as plain text. A heading,
 * an image, an HTML block or a bare URL is not a description, so the first paragraph of prose is
 * taken. `undefined` when the annotation has none.
 */
export function readmeDescription(readme: string | undefined): string | undefined {
  if (!readme) return undefined;
  const paragraphs = readmeBody(readme)
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/);
  for (const raw of paragraphs) {
    const lines = raw
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !HEADING.test(line));
    if (lines.length === 0) continue;
    const first = lines[0];
    if (
      IMAGE.test(first) ||
      HTML_BLOCK.test(first) ||
      /^(```|~~~|---|\*\*\*|>|[-*+]\s|\d+\.\s)/.test(first)
    )
      continue;
    if (lines.length === 1 && ONLY_URL.test(first)) continue;
    const plain = plainText(lines.join(' '));
    if (plain !== '') return plain;
  }
  return undefined;
}

/** One live word and the tone its colour says. */
export interface LiveWord {
  word: string;
  tone: VitalTone;
}

const STATE_WORD: Record<string, string> = { OutOfSync: 'Out of sync' };

/**
 * What the deploying tool reports about the Release the Space runs: whether it is synced and
 * whether it is healthy, each on its own. `null` when the tool has reported nothing on it.
 */
export function liveWords(status: LiveStatus | null | undefined): LiveWord[] | null {
  const sync = deriveSyncPresentation(status);
  const health = deriveHealthPresentation(status);
  if (!sync && !health) return null;
  return [sync, health]
    .filter((v): v is NonNullable<typeof v> => v !== null)
    .map((v) => ({ word: STATE_WORD[v.state] ?? v.state, tone: v.tone }));
}

/**
 * The labels the facts line shows. A Space in a Component has its `Variant` label in the title, so
 * the line leaves it out.
 */
export function headerLabels(
  labels: Readonly<Record<string, string>> | undefined,
  variantInTitle: boolean,
): [string, string][] {
  return Object.entries(labels ?? {}).filter(
    ([key]) => !(variantInTitle && key === 'Variant'),
  );
}

/** The title: `Component › Variant` for a Space in a Component, else the Space's slug. */
export function headerTitle(
  space: { Slug: string; Labels?: Readonly<Record<string, string>> },
  componentSlug: string | undefined,
): { component?: string; name: string } {
  if (!componentSlug) return { name: space.Slug };
  return { component: componentSlug, name: space.Labels?.Variant || space.Slug };
}
