// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * The reader's place in a Variant's Configuration, by what it is, never by position: the Unit (its
 * slug, the same in every Variant of a Component), the resource (kind and name, as the sheet ids
 * its sections) and the field's path. Another Variant is opened at the same place, or at the
 * nearest part of it that the Variant has.
 */
export interface SheetPlace {
  unit: string | null;
  resource: string | null;
  path: string | null;
  /** How far below the top of the list the line was, in px. */
  offset: number;
}

const RESOURCE = 'section[data-testid^="res-"]';

/** The first line at the top of the list: a field, else a resource, else a Unit. */
export function capturePlace(scroller: HTMLElement): SheetPlace | null {
  const top = scroller.getBoundingClientRect().top;
  const below = (el: Element) => el.getBoundingClientRect().bottom > top + 4;
  const field = [...scroller.querySelectorAll<HTMLElement>('[data-path]')].find(below);
  const target =
    field ??
    [...scroller.querySelectorAll<HTMLElement>(`${RESOURCE}, [data-unit-slug]`)].find(below);
  if (!target) return null;
  const unit = target.closest<HTMLElement>('[data-unit-slug]')?.dataset.unitSlug ?? null;
  const resource = target.closest<HTMLElement>(RESOURCE)?.dataset.testid ?? null;
  return {
    unit,
    resource,
    path: field?.dataset.path ?? null,
    offset: target.getBoundingClientRect().top - top,
  };
}

/** Scroll the list to the place; says how close it got, or null when the Unit is not there (yet). */
export function restorePlace(
  scroller: HTMLElement,
  place: SheetPlace,
): 'field' | 'resource' | 'unit' | null {
  const unit = place.unit
    ? scroller.querySelector<HTMLElement>(`[data-unit-slug="${CSS.escape(place.unit)}"]`)
    : null;
  if (!unit) return null;
  const resource = place.resource
    ? unit.querySelector<HTMLElement>(`section[data-testid="${CSS.escape(place.resource)}"]`)
    : null;
  const field =
    resource && place.path
      ? resource.querySelector<HTMLElement>(`[data-path="${CSS.escape(place.path)}"]`)
      : null;
  const el = field ?? resource ?? unit;
  scroller.scrollTop +=
    el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - place.offset;
  return field ? 'field' : resource ? 'resource' : 'unit';
}

/** A field as a pin names it: the Unit's slug, the resource's kind and name, the path. */
export interface FieldRef {
  unit: string;
  kind: string;
  name: string;
  path: string;
}

/** The resource section a line is in, by its kind and name as its head shows them. */
function inResource(el: Element, kind: string, name: string): boolean {
  const section = el.closest(RESOURCE);
  if (!section) return false;
  const text = (sel: string) => section.querySelector(sel)?.textContent?.trim() ?? '';
  return text('[data-testid^="res-kind-"]') === kind && text('[data-testid^="res-name-"]') === name;
}

/**
 * One step towards showing a field in the list: open its Unit, bring its part near the screen (parts
 * mount as they come near), open a fold that may hold it, then scroll the field a third of the way
 * down and mark it for a moment. Says 'shown' when done, 'opening' when it needs another step, null
 * when the Unit is not there. A field that never draws leaves the list at its resource.
 */
export function revealField(scroller: HTMLElement, field: FieldRef): 'shown' | 'opening' | null {
  const unit = scroller.querySelector<HTMLElement>(`[data-unit-slug="${CSS.escape(field.unit)}"]`);
  if (!unit) return null;
  const toggle = unit.querySelector<HTMLElement>('[aria-expanded]');
  if (toggle?.getAttribute('aria-expanded') === 'false') {
    toggle.click();
    return 'opening';
  }
  const hits = [...unit.querySelectorAll<HTMLElement>(`[data-path="${CSS.escape(field.path)}"]`)];
  const hit = hits.find((el) => inResource(el, field.kind, field.name)) ?? hits[0];
  if (!hit) {
    // The field may be in a part folded as quiet, or among the quiet Kubernetes defaults, which are
    // not drawn: open those of its resource (of the Unit, when the resource is not found), once each.
    const scope = [...unit.querySelectorAll<HTMLElement>(RESOURCE)].find((s) => inResource(s, field.kind, field.name)) ?? unit;
    const closed = [
      ...scope.querySelectorAll<HTMLElement>('[data-testid^="part-fold-"], [data-testid^="defaults-fold-"][aria-expanded="false"]'),
    ].filter((el) => !el.dataset.vxRevealOpened);
    closed.forEach((el) => {
      el.dataset.vxRevealOpened = 'true';
      el.click();
    });
    scroller.scrollTop += scope.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    return 'opening';
  }
  scroller.scrollTop +=
    hit.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight / 3;
  hit.animate?.([{ backgroundColor: 'rgba(186, 61, 3, 0.18)' }, { backgroundColor: 'transparent' }], {
    duration: 1600,
    easing: 'ease-out',
  });
  return 'shown';
}

const LINEAGE_KEY = 'confighub:view-explorer:lineage-map';

/** The lineage map is folded to one line until the viewer opens it; the choice is kept in this browser. */
export function readLineageOpen(): boolean {
  try {
    return window.localStorage.getItem(LINEAGE_KEY) === 'open';
  } catch {
    return false;
  }
}

export function writeLineageOpen(open: boolean): void {
  try {
    window.localStorage.setItem(LINEAGE_KEY, open ? 'open' : 'folded');
  } catch {
    // A browser that keeps nothing shows the map folded next time.
  }
}
