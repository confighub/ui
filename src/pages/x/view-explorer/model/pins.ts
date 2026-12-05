// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * Pins: a field of a Variant's configuration, pinned from its pane, shown as a column of a Spaces
 * view: the field's value in every Variant of that Component. A pin names the field by what it is,
 * never by position: the Unit's slug (the same in every Variant of a Component), the resource's
 * kind and name, and the field's path in that document.
 *
 * Pins are part of the view: a change makes a draft, a save keeps them (one annotation each).
 */

export interface Pin {
  id: string;
  componentId: string;
  /** The Unit's slug. */
  unit: string;
  kind: string;
  name: string;
  path: string;
  /** The field as the sheet labels it: the path's last part. */
  label: string;
  /** Show only the Variants whose value passes this, from the pin's menu. */
  filter?: PinFilter;
}

/**
 * A filter on a pinned field: the Variants with one of these values, or only those that set the
 * field themselves (it differs from their upstream), or both. Other Components' Spaces never pass.
 * It runs in the browser on the values the pin reads, so it is no part of the view's WHERE.
 */
export interface PinFilter {
  values?: string[];
  setHere?: boolean;
}

export const PIN_ANNOTATION_PREFIX = 'ui.confighub.io/field-pin-';
export const pinAnnotationKey = (n: number) => `${PIN_ANNOTATION_PREFIX}${n}`;
export const MAX_PINS = 8;
/** A pin's column, among the view's columns. Never saved in View.Columns: pins have their annotations. */
export const PIN_COLUMN_PREFIX = 'vx:pin:';

export const pinColumn = (pin: Pin): string => `${PIN_COLUMN_PREFIX}${pin.id}`;
export const pinIdOfColumn = (column: string): string | null =>
  column.startsWith(PIN_COLUMN_PREFIX) ? column.slice(PIN_COLUMN_PREFIX.length) : null;

/** The same field, whatever the pin's id. */
export const samePinField = (
  a: Omit<Pin, 'id' | 'label'>,
  b: Omit<Pin, 'id' | 'label'>,
): boolean =>
  a.componentId === b.componentId &&
  a.unit === b.unit &&
  a.kind === b.kind &&
  a.name === b.name &&
  a.path === b.path;

/** The label of a field: the last part of its path ("data.CURRENCY" is CURRENCY). */
export function pinLabel(path: string): string {
  const parts = path.split('.').filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i -= 1) if (!/^\d+$/.test(parts[i])) return parts[i];
  return path;
}

/** A pin as the annotation keeps it, with its filter when it has one. */
export function encodePin(pin: Pin): string {
  const f = pin.filter;
  return JSON.stringify({
    c: pin.componentId,
    u: pin.unit,
    k: pin.kind,
    n: pin.name,
    p: pin.path,
    ...(f && (f.values?.length || f.setHere)
      ? {
          f: {
            ...(f.values?.length ? { v: f.values } : {}),
            ...(f.setHere ? { h: true } : {}),
          },
        }
      : {}),
  });
}

/** A filter read back from a pin's annotation; undefined when it is missing or not one. */
function decodeFilter(o: unknown): PinFilter | undefined {
  if (typeof o !== 'object' || o === null) return undefined;
  const r = o as Record<string, unknown>;
  const values =
    Array.isArray(r.v) && r.v.every((x) => typeof x === 'string')
      ? (r.v as string[])
      : undefined;
  const setHere = r.h === true;
  if (!values?.length && !setHere) return undefined;
  return { ...(values?.length ? { values } : {}), ...(setHere ? { setHere } : {}) };
}

/** A pin read back from its annotation; null when the text is not one. */
export function decodePin(text: string, id: string): Pin | null {
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    const s = (k: string) => (typeof o[k] === 'string' ? (o[k] as string) : null);
    const [c, u, k, n, p] = [s('c'), s('u'), s('k'), s('n'), s('p')];
    if (!c || !u || !k || n === null || !p) return null;
    const filter = decodeFilter(o.f);
    return {
      id,
      componentId: c,
      unit: u,
      kind: k,
      name: n,
      path: p,
      label: pinLabel(p),
      ...(filter ? { filter } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * How a Variant's value stands against the Variant it takes from: the same, set here (an
 * override), not there at all, not read (the Space is of another Component, or its Unit lacks
 * the field's resource), or not compared (its upstream is not in the list, so its value is not known).
 */
export type PinState = 'same' | 'override' | 'absent' | 'none' | 'unknown';

export interface PinValue {
  value: string | undefined;
  state: PinState;
  /** The upstream Variant's value, when it differs. */
  upstream?: string;
  upstreamName?: string;
}

export function pinState(
  value: string | undefined,
  upstream: { value: string | undefined; name: string } | null,
  /** The Variant has an upstream, but its value was not read. */
  upstreamUnread = false,
): PinValue {
  if (value === undefined) return { value, state: 'absent' };
  if (upstreamUnread) return { value, state: 'unknown' };
  if (!upstream || upstream.value === undefined) return { value, state: 'same' };
  return upstream.value === value
    ? { value, state: 'same' }
    : { value, state: 'override', upstream: upstream.value, upstreamName: upstream.name };
}

/** The width of a pinned column in the rail: its label in 11.5px mono, with the pin, the menu's ▾ and ×. */
export function railPinWidth(pin: Pin): number {
  return Math.round(Math.min(190, Math.max(110, 86 + 7.2 * pin.label.length)));
}

/** The pins that fit in the rail beside the name, in pin order; the others show in the whole table. */
export function pinsThatFit(pins: readonly Pin[], room: number): Pin[] {
  const out: Pin[] = [];
  let used = 0;
  for (const pin of pins) {
    const w = railPinWidth(pin);
    if (used + w > room) break;
    out.push(pin);
    used += w;
  }
  return out;
}

/** The key of a pin's filter among the view's match sets (beside the lenses' and the server's). */
export const pinFilterKey = (pinId: string): string => `pin:${pinId}`;

/** A filter that lets everything through is no filter. */
export function isActiveFilter(filter: PinFilter | undefined): filter is PinFilter {
  return !!filter && (!!filter.values?.length || !!filter.setHere);
}

/** Whether a Variant's value of the pinned field passes the filter. A Variant without the field never does. */
export function pinFilterPasses(filter: PinFilter, value: PinValue | undefined): boolean {
  if (!value || value.value === undefined) return false;
  if (filter.values?.length && !filter.values.includes(value.value)) return false;
  // One whose upstream is not known may be set here: it is kept, not hidden.
  if (filter.setHere && value.state !== 'override' && value.state !== 'unknown') return false;
  return true;
}

/** The filter as one line: "CURRENCY is EUR", "CURRENCY is EUR or USD", "CURRENCY set here". */
export function pinFilterText(pin: Pin, filter: PinFilter): string {
  const parts: string[] = [];
  if (filter.values?.length) parts.push(`is ${filter.values.join(' or ')}`);
  if (filter.setHere) parts.push('set here');
  return `${pin.label} ${parts.join(', ')}`;
}

/** A click on a value in the pin's menu: that value alone, or, when it is the only value, none. */
export function toggleFilterValue(
  filter: PinFilter | undefined,
  value: string,
): PinFilter | undefined {
  const only = filter?.values?.length === 1 && filter.values[0] === value;
  const next: PinFilter = {
    ...(only ? {} : { values: [value] }),
    ...(filter?.setHere ? { setHere: true } : {}),
  };
  return isActiveFilter(next) ? next : undefined;
}

/** "Only where it differs from upstream", on or off. */
export function toggleFilterSetHere(filter: PinFilter | undefined): PinFilter | undefined {
  const next: PinFilter = {
    ...(filter?.values?.length ? { values: filter.values } : {}),
    ...(filter?.setHere ? {} : { setHere: true }),
  };
  return isActiveFilter(next) ? next : undefined;
}

/** The pin a column or group key names, among the view's pins. */
export function pinOfColumn(pins: readonly Pin[] | undefined, key: string): Pin | undefined {
  const id = pinIdOfColumn(key);
  return id ? pins?.find((p) => p.id === id) : undefined;
}

/**
 * A group key that names a pin, written by the pin's place: the id a saved View gives it
 * (`field-pin-N`). A pin added in this browser has an id of its own until the View is saved.
 */
export function positionalPinKey(key: string, pins: readonly Pin[]): string {
  const id = pinIdOfColumn(key);
  if (!id) return key;
  const n = pins.findIndex((p) => p.id === id);
  return n < 0 ? key : `${PIN_COLUMN_PREFIX}field-pin-${n + 1}`;
}
