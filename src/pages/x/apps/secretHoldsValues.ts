// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

import { parse as parseYaml } from 'yaml';

/**
 * Whether a resource document is a v1/Secret with an entry in `data` or
 * `stringData`, as the server's upload decides (`k8skit.SecretHoldsValues`).
 * Such a Secret is never authored as a Unit. A Secret with neither, which a
 * controller fills in on the cluster (a webhook's TLS certificates), is
 * authored like any other resource. A Secret that does not parse counts as
 * holding values, so it is never uploaded by mistake.
 */
export function secretHoldsValues(kind: string | null, yaml: string): boolean {
  if (kind !== 'Secret') return false;
  let doc: unknown;
  try {
    doc = parseYaml(yaml);
  } catch {
    return true;
  }
  if (typeof doc !== 'object' || doc === null) return true;
  const { apiVersion, data, stringData } = doc as { apiVersion?: unknown; data?: unknown; stringData?: unknown };
  if (apiVersion !== 'v1') return false;
  return hasEntries(data) || hasEntries(stringData);
}

function hasEntries(value: unknown): boolean {
  return typeof value === 'object' && value !== null && Object.keys(value).length > 0;
}
