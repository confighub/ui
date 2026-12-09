// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The words and colours the Space page uses for a Unit's state, in the order of need. Every tab and
 * the header take them from here, so "Gated" or "Stale" looks the same wherever it shows. The words
 * are those of CONTEXT.md and the View explorer; the colour always repeats a word, it is never the
 * only signal.
 */
import { componentTheme } from '@/pages/x/apps/componentTheme';
import { consoleTokens as T } from '@/pages/change-orders/consoleStyle';

/** A Unit's states that need someone, worst first. A Unit can have more than one. */
export type UnitNeed = 'gated' | 'unreleased' | 'stale' | 'warning';

export const NEED_ORDER: readonly UnitNeed[] = ['gated', 'unreleased', 'stale', 'warning'];

/** The word on the chip. */
export const NEED_WORD: Record<UnitNeed, string> = {
  gated: 'Gated',
  unreleased: 'Unreleased changes',
  stale: 'Stale',
  warning: 'Warning',
};

/** Ink and ground of the chip. Gated is red (a gate blocks the Release); Warning is amber (it does not). */
export const NEED_TONE: Record<UnitNeed, { color: string; background: string }> = {
  gated: { color: T.bad, background: T.badSoft },
  unreleased: { color: T.progressInk, background: T.progressSoft },
  stale: { color: componentTheme.upgradeInk, background: componentTheme.upgradeMuted },
  warning: { color: T.wait, background: T.waitSoft },
};

/** The word for a Unit that needs nothing. Shown only where a status must be said, never in a row. */
export const UP_TO_DATE = 'Up to date';
