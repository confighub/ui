// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * Text the server writes for people can hold a Space's id: a cloned Unit's description says
 * "Cloned from <space id>/<unit>". The page never shows an id, so each one is named by its Space's
 * slug when the page can read it, and left out, with the separator after it, when it cannot.
 */

const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** The ids in the texts, each once, in first-seen order. */
export function idsInTexts(texts: Iterable<string | undefined>): string[] {
  const seen = new Set<string>();
  for (const text of texts) {
    for (const match of text?.match(ID) ?? []) seen.add(match.toLowerCase());
  }
  return [...seen];
}

/** The text with each id named by `names` (id to slug), or left out when it has no name. */
export function nameIds(text: string, names: ReadonlyMap<string, string>): string;
export function nameIds(text: string | undefined, names: ReadonlyMap<string, string>): string | undefined;
export function nameIds(text: string | undefined, names: ReadonlyMap<string, string>): string | undefined {
  if (!text) return text;
  return text
    .replace(new RegExp(`(${ID.source})/`, 'gi'), (_, id: string) => {
      const name = names.get(id.toLowerCase());
      return name ? `${name}/` : '';
    })
    .replace(ID, (id) => names.get(id.toLowerCase()) ?? 'another Space');
}
