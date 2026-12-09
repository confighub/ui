// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The Space page's verdict line: one status word, one sentence, one button. Pure: the header reads
 * the Space's summary counts and, when one Unit is gated, that Unit, and passes them in.
 *
 * It agrees with the View explorer's Variant verdict (`verdictOf` and `causesOf` in
 * `x/view-explorer/variant-panel/VariantSummary.tsx`): the same order (a gate, then unreleased
 * changes, then Stale), the same rule that a Space with no release Target has no unreleased
 * changes to release, the same cause words ("fails a gate", "have unreleased changes", "are behind
 * <upstream>") and the same buttons ("See gates", "Release", "Preview upgrade"). It leaves out the
 * View explorer's "of N Units", because the page does not show a Unit count as a headline figure
 * (CONTEXT.md). Warnings do not block a Release, so the verdict does not count them.
 */
import { validationUnitHref } from '@/pages/change-orders/releaseValidation';
import { AWAITING_TRIGGERS_GATE } from '@/pages/change-orders/stage/stageFailure';
import { componentsHref } from '@/pages/x/view-explorer/unit-panel/links';
import { parseGateName } from '@/utility/name-format-functions';
import type { ExtendedSpaceRead } from '@confighub/rtk-query';

import { NEED_WORD, UP_TO_DATE, type UnitNeed } from './statusWords';

/** The Space's Unit counts from its summary read (`summary: true`). */
export interface SpaceVerdictCounts {
  units: number;
  gated: number;
  unreleased: number;
  stale: number;
}

/** The one gated Unit, read when the counts say exactly one Unit is gated. */
export interface GatedUnitFacts {
  unitId: string;
  slug: string;
  /** Its gate names, the keys of its `ValidationErrors`. */
  gates: readonly string[];
}

export interface SpaceVerdictInput {
  spaceId: string;
  /** `null` while the counts are not read, or when the read did not give them. */
  counts: SpaceVerdictCounts | null;
  /** The Space has no release Target: it is never released, so unreleased changes are no need. */
  base: boolean;
  /** The slug of the Space's Component. Release and upgrade are done on its Components page. */
  componentSlug?: string;
  /** The upstream Space, by name. */
  upstreamName?: string;
  /** The gated Unit, when exactly one is gated and it is read. */
  gatedUnit?: GatedUnitFacts;
  /** The name a reader sees for a gate's Trigger (its DisplayName), when it is known. */
  triggerNameOf?: (gate: string) => string | undefined;
}

export type SpaceVerdictState = 'reading' | 'empty' | 'gated' | 'unreleased' | 'stale' | 'ok';

/** A run of the sentence. A `code` run is a name (a slug), set in mono. */
export interface VerdictRun {
  text: string;
  code?: boolean;
}

/** One cause of the verdict, as runs. The line puts a dot between causes. */
export type VerdictPart = readonly VerdictRun[];

/**
 * The verdict's one button. `link` goes to another page; `show-need` filters this page's Units
 * tab. `promote` is the purple of Release and Upgrade; `primary` is the rust main action.
 */
export type VerdictAction =
  | { kind: 'link'; label: string; href: string; color: 'primary' | 'promote' }
  | { kind: 'show-need'; label: string; need: UnitNeed; color: 'primary' };

export interface SpaceVerdict {
  state: SpaceVerdictState;
  /** The status word. Empty while the counts are read. */
  word: string;
  parts: readonly VerdictPart[];
  action: VerdictAction | null;
}

/** The word of an empty Space. */
export const EMPTY_WORD = 'Empty';

export const VERDICT_LABEL = {
  seeGates: 'See gates',
  release: 'Release',
  previewUpgrade: 'Preview upgrade',
  /** A Space with no Component has no Release or upgrade flow: the button shows the Units. */
  seeUnreleased: 'See unreleased Units',
  seeStale: 'See Stale Units',
} as const;

/** The counts the summary read gives, or `null` when it gave none (it was read without `summary`). */
export function verdictCounts(
  extended: Pick<
    ExtendedSpaceRead,
    'TotalUnitCount' | 'GatedUnitCount' | 'UnreleasedUnitCount' | 'UpgradableUnitCount'
  >,
): SpaceVerdictCounts | null {
  if (extended.TotalUnitCount === undefined) return null;
  return {
    units: extended.TotalUnitCount,
    gated: extended.GatedUnitCount ?? 0,
    unreleased: extended.UnreleasedUnitCount ?? 0,
    stale: extended.UpgradableUnitCount ?? 0,
  };
}

const text = (t: string): VerdictRun => ({ text: t });
const code = (t: string): VerdictRun => ({ text: t, code: true });

/**
 * The names of a Unit's gates, one per Trigger: the Trigger's DisplayName when known (in text),
 * else its slug from the gate name (in mono). The gate that waits for the Triggers to run has no
 * Trigger and no name.
 */
function triggerRuns(
  gates: readonly string[],
  triggerNameOf: (gate: string) => string | undefined,
): VerdictRun[] {
  const seen = new Set<string>();
  const runs: VerdictRun[] = [];
  for (const gate of gates) {
    if (gate === AWAITING_TRIGGERS_GATE) continue;
    const shown = triggerNameOf(gate)?.trim();
    const run = shown ? text(shown) : code(parseGateName(gate).triggerSlug || gate);
    if (seen.has(run.text)) continue;
    seen.add(run.text);
    runs.push(run);
  }
  return runs;
}

/** "api fails require-limits", "api fails a and b", "api fails 3 gates", "api waits for its Triggers to run". */
function oneGatedPart(
  unit: GatedUnitFacts,
  triggerNameOf: (gate: string) => string | undefined,
): VerdictPart {
  const names = triggerRuns(unit.gates, triggerNameOf);
  const slug = code(unit.slug);
  if (names.length === 0) return [slug, text(' waits for its Triggers to run')];
  if (names.length === 1) return [slug, text(' fails '), names[0]];
  if (names.length === 2) return [slug, text(' fails '), names[0], text(' and '), names[1]];
  return [slug, text(` fails ${names.length} gates`)];
}

/**
 * The verdict of a Space. `parts` say every cause the Space has, worst first; the word and the
 * button are those of the worst.
 */
export function spaceVerdict(input: SpaceVerdictInput): SpaceVerdict {
  const { counts, base, componentSlug, upstreamName, spaceId } = input;
  const triggerNameOf = input.triggerNameOf ?? (() => undefined);
  if (!counts) return { state: 'reading', word: '', parts: [], action: null };
  if (counts.units === 0)
    return {
      state: 'empty',
      word: EMPTY_WORD,
      parts: [[text('No Units yet. A new Space holds nothing until you add a Unit.')]],
      action: null,
    };

  const unreleased = base ? 0 : counts.unreleased;
  // The first count names its noun ("4 Units have …"); the others lean on it ("2 are …").
  let named = false;
  const units = (n: number) => {
    const noun = named ? '' : n === 1 ? ' Unit' : ' Units';
    named = true;
    return `${n}${noun}`;
  };

  const parts: VerdictPart[] = [];
  const oneGated =
    counts.gated === 1 && input.gatedUnit !== undefined ? input.gatedUnit : undefined;
  if (oneGated) parts.push(oneGatedPart(oneGated, triggerNameOf));
  else if (counts.gated > 0)
    parts.push([
      text(`${units(counts.gated)} ${counts.gated === 1 ? 'fails' : 'fail'} a gate`),
    ]);
  if (unreleased > 0)
    parts.push([
      text(`${units(unreleased)} ${unreleased === 1 ? 'has' : 'have'} unreleased changes`),
    ]);
  if (counts.stale > 0) {
    const verb = `${units(counts.stale)} ${counts.stale === 1 ? 'is' : 'are'} behind `;
    parts.push(
      upstreamName ? [text(verb), code(upstreamName)] : [text(`${verb}its upstream`)],
    );
  }

  if (counts.gated > 0)
    return {
      state: 'gated',
      word: NEED_WORD.gated,
      parts,
      action: oneGated
        ? {
            kind: 'link',
            label: VERDICT_LABEL.seeGates,
            href: validationUnitHref({
              spaceId,
              unitId: oneGated.unitId,
              gates: [...oneGated.gates].sort(),
            }),
            color: 'primary',
          }
        : {
            kind: 'show-need',
            label: VERDICT_LABEL.seeGates,
            need: 'gated',
            color: 'primary',
          },
    };
  if (unreleased > 0)
    return {
      state: 'unreleased',
      word: NEED_WORD.unreleased,
      parts,
      action: componentSlug
        ? {
            kind: 'link',
            label: VERDICT_LABEL.release,
            href: componentsHref(componentSlug, spaceId),
            color: 'promote',
          }
        : {
            kind: 'show-need',
            label: VERDICT_LABEL.seeUnreleased,
            need: 'unreleased',
            color: 'primary',
          },
    };
  if (counts.stale > 0)
    return {
      state: 'stale',
      word: NEED_WORD.stale,
      parts,
      action: componentSlug
        ? {
            kind: 'link',
            label: VERDICT_LABEL.previewUpgrade,
            href: componentsHref(componentSlug, spaceId),
            color: 'promote',
          }
        : {
            kind: 'show-need',
            label: VERDICT_LABEL.seeStale,
            need: 'stale',
            color: 'primary',
          },
    };
  return {
    state: 'ok',
    word: UP_TO_DATE,
    parts: [[text(calmSentence(base, !!upstreamName))]],
    action: null,
  };
}

/** What a Space that needs nothing says: only what is true of it. */
function calmSentence(base: boolean, hasUpstream: boolean): string {
  if (!base)
    return hasUpstream
      ? 'Every Unit is released and current with its upstream.'
      : 'Every Unit is released.';
  return hasUpstream ? 'Every Unit is current with its upstream.' : 'No Unit fails a gate.';
}

/** The sentence as plain text, with the dot between causes. */
export function verdictSentence(verdict: Pick<SpaceVerdict, 'parts'>): string {
  return verdict.parts.map((part) => part.map((run) => run.text).join('')).join(' · ');
}
