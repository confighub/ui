// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/** What the config browser's address selects, one level per column. */
export interface ColumnsSelection {
  /** Component slug. */
  component?: string;
  /** A Target, as `<its Space's slug>/<its slug>`, when browsing what is released to it. */
  target?: string;
  /** Space slug of the Variant. */
  space?: string;
  /** Space slug of a second Variant, which the first is compared with. */
  with?: string;
  /** Unit slug. */
  unit?: string;
  /** `<type>/<name>` of a resource, which narrows the document to it. */
  resource?: string;
  /** A field's path, which the document scrolls to and opens. */
  path?: string;
  /** `<type>/<name>` of the resource the path is in. */
  pathResource?: string;
  /** The number of the Revision the document opens at; unset, the current one. */
  rev?: number;
  /** The number of the earlier Revision the one shown is compared with; unset, the one before it. */
  since?: number;
  /**
   * Which way the page is on, where the layout has two: `releases` for a Variant's Releases in
   * place of its Units, `config` for the configuration in place of the Releases.
   */
  track?: 'releases' | 'config';
}

export const CONFIG_COLUMNS_PATH = '/x/config';

export function readSelection(params: URLSearchParams): ColumnsSelection {
  const get = (key: string) => params.get(key) || undefined;
  return {
    component: get('component'),
    target: get('target'),
    space: get('space'),
    with: get('space') ? get('with') : undefined,
    unit: get('unit'),
    resource: get('resource'),
    path: get('path'),
    pathResource: get('in'),
    rev: Number(get('rev')) || undefined,
    since: Number(get('since')) || undefined,
    track:
      get('track') === 'releases'
        ? 'releases'
        : get('track') === 'config'
          ? 'config'
          : undefined,
  };
}

export function columnsHref(selection: ColumnsSelection): string {
  const params = new URLSearchParams();
  const set = (key: string, value: string | undefined) => {
    if (value) params.set(key, value);
  };
  set('component', selection.component);
  set('target', selection.target);
  set('space', selection.space);
  set(
    'with',
    selection.space && selection.with !== selection.space ? selection.with : undefined,
  );
  set('track', selection.track);
  set('unit', selection.unit);
  set('resource', selection.resource);
  set('path', selection.path);
  set('in', selection.path ? selection.pathResource : undefined);
  set('rev', selection.unit && selection.rev ? String(selection.rev) : undefined);
  set(
    'since',
    selection.unit && selection.rev && selection.since ? String(selection.since) : undefined,
  );
  const query = params.toString();
  return query ? `${CONFIG_COLUMNS_PATH}?${query}` : CONFIG_COLUMNS_PATH;
}
