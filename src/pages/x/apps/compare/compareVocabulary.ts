// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * What one column of the comparison is called in the sentences the surface
 * says about it.
 *
 * Components compares one unit across the deployments of a Component; the
 * View explorer compares any Units, or any Spaces (a column per Space, a row
 * per Unit slug). The grid is the same, so the words are
 * the only part that differs, and they come from here. The default is
 * Components' wording, so a page that sets nothing reads as it always has.
 */

import { createContext, useContext } from 'react';

export type CompareNoun = 'deployment' | 'Unit' | 'Space';

export interface CompareVocabularyValue {
  noun: CompareNoun;
}

export const DEPLOYMENT_VOCABULARY: CompareVocabularyValue = { noun: 'deployment' };
export const UNIT_VOCABULARY: CompareVocabularyValue = { noun: 'Unit' };
export const SPACE_VOCABULARY: CompareVocabularyValue = { noun: 'Space' };

export const CompareVocabulary = createContext<CompareVocabularyValue>(DEPLOYMENT_VOCABULARY);

export function useCompareNoun(): CompareNoun {
  return useContext(CompareVocabulary).noun;
}

/** `deployments`, `Units`, `Spaces`. */
export function pluralNoun(noun: CompareNoun): string {
  return `${noun}s`;
}
