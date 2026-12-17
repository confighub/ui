// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * A Unit's configuration as the document view draws it: the stored text line by line, the
 * resources it holds, and what the Unit's Blame says about each line. Pure, so it can be checked
 * without a page.
 */
import {
  type GuardOnLine,
  type StreamDocument,
  guardOnLineText,
  guardedLines,
  pathOffset,
  streamDocument,
} from '@/utility/guard-line-functions';
import { sameKubernetesResourceType } from '@/utility/resource-type-functions';
import type { BlameField, BlameOrigin, PathAnnotationList } from '@confighub/rtk-query';
import { LineCounter, isMap, parseAllDocuments } from 'yaml';

import { type DiffOp, diffLines } from './lineDiff';

/** Past this size the text is shown plain: no resources, marks or diff. */
export const DOC_MODEL_MAX_LENGTH = 512 * 1024;

/** One resource of the document, with the lines (1-based, inclusive) it spans. */
export interface DocResource {
  /** `<type>/<name>`, which names the resource in the address. */
  key: string;
  type: string;
  kind: string;
  name: string;
  firstLine: number;
  lastLine: number;
  /** In a comparison, how it differs from the other side. */
  differs?: DiffCounts;
}

export interface DocModel {
  lines: string[];
  resources: DocResource[];
  /** Kept for placing paths on lines; one per resource, in the same order. */
  documents: StreamDocument[];
  lineCounter: LineCounter;
  /** True when the text was too large, or did not parse, and is shown plain. */
  plain: boolean;
}

export function buildDocModel(text: string): DocModel {
  const lines = text.replace(/\n$/, '').split('\n');
  const lineCounter = new LineCounter();
  const plain: DocModel = { lines, resources: [], documents: [], lineCounter, plain: true };
  if (text.length > DOC_MODEL_MAX_LENGTH) return plain;

  let documents: StreamDocument[];
  try {
    documents = parseAllDocuments(text, { lineCounter, uniqueKeys: false })
      .filter((doc) => isMap(doc.contents))
      .map(streamDocument);
  } catch {
    return plain;
  }

  const starts = documents.map(
    (d) => lineCounter.linePos(d.doc.contents?.range?.[0] ?? 0).line,
  );
  const resources = documents.map((d, i): DocResource => {
    const type = d.resourceType ?? '';
    const name = d.name ?? '';
    // A resource ends before the `---` that starts the next one.
    let lastLine = i + 1 < starts.length ? starts[i + 1] - 1 : lines.length;
    while (lastLine > starts[i] && /^(---.*|\s*)$/.test(lines[lastLine - 1])) lastLine--;
    return {
      key: `${type}/${name}`,
      type,
      kind: type.split('/').pop() ?? type,
      name,
      firstLine: starts[i],
      lastLine,
    };
  });
  return { lines, resources, documents, lineCounter, plain: false };
}

/** What the Blame says at one line: the fields whose key is on it. Almost always one. */
export type LineFields = Map<number, BlameField[]>;

/**
 * Each Blame field on the line of its key. A field about a resource as a whole (empty Path) is on
 * the resource's first line. A field the document does not hold, or whose resource cannot be told
 * apart, is on no line.
 */
export function placeFields(model: DocModel, fields: readonly BlameField[]): LineFields {
  const placed: LineFields = new Map();
  if (model.plain) return placed;
  const documentOf = (field: BlameField): number => {
    // A file that is not a set of named resources, such as an AppConfig Unit's, is one document
    // the server records under a placeholder type and name: every field is in it.
    if (
      model.documents.length === 1 &&
      (!field.ResourceType || !model.documents[0].resourceType)
    ) {
      return 0;
    }
    const matches = model.documents.flatMap((d, i) =>
      !!field.ResourceType &&
      !!d.resourceType &&
      sameKubernetesResourceType(field.ResourceType, d.resourceType) &&
      (d.resourceName === field.ResourceName || d.name === field.ResourceNameWithoutScope)
        ? [i]
        : [],
    );
    return matches.length === 1 ? matches[0] : -1;
  };
  for (const field of fields) {
    if (field.Absent || field.Deleted) continue;
    const index = documentOf(field);
    if (index < 0) continue;
    let line: number;
    if (!field.Path) {
      line = model.resources[index].firstLine;
    } else {
      const offset = pathOffset(model.documents[index].doc, field.Path);
      if (offset === undefined) continue;
      line = model.lineCounter.linePos(offset).line;
    }
    const list = placed.get(line);
    if (list) list.push(field);
    else placed.set(line, [field]);
  }
  return placed;
}

/** The field a line is about: its own value's, ahead of the row about its resource as a whole. */
export function primaryField(
  fields: readonly BlameField[] | undefined,
): BlameField | undefined {
  return fields?.find((f) => !!f.Path) ?? fields?.[0];
}

/** The change that put a field's value in this Unit: the first hop of its chain. */
export function localOrigin(field: BlameField | undefined): BlameOrigin | undefined {
  return field?.Chain?.[0];
}

/**
 * Where a field's value was set, when that is another Unit: the last hop of its chain. Undefined
 * for a value set in this Unit.
 */
export function upstreamOrigin(field: BlameField | undefined): BlameOrigin | undefined {
  const chain = field?.Chain ?? [];
  if (chain.length < 2) return undefined;
  const last = chain[chain.length - 1];
  return last.UnitID && last.UnitID !== field?.UnitID ? last : undefined;
}

/** A path as a person reads it: merge keys as `[name]`, escaped dots put back. */
export function readablePath(path: string): string {
  return path
    .split('.')
    .map((segment) => {
      if (segment.startsWith('?')) {
        const body = segment.slice(1).replace(/;@\d+$/, '');
        const eq = body.indexOf('=');
        return `[${(eq < 0 ? body : body.slice(eq + 1)).split('~1').join('.')}]`;
      }
      return segment.split('~1').join('.');
    })
    .join('.')
    .replace(/\.\[/g, '[');
}

/** A row of the document view: a line of the current text, or one only the older text has. */
export type DocRow =
  | { kind: 'line'; line: number; text: string; change: 'none' | 'added' }
  | {
      kind: 'removed';
      key: string;
      text: string;
      /** The line it comes before. */ before: number;
    };

export interface DocChanges {
  /** Lines of the current text the older text does not have. */
  added: Set<number>;
  /** Lines of the current text that follow lines only the older text has. */
  removedBefore: Set<number>;
  /** How many lines only the older text has, in all. */
  removedCount: number;
  ops: DiffOp[];
}

/** What changed from `older` to the model's text, or undefined when it could not be worked out. */
export function docChanges(model: DocModel, older: string): DocChanges | undefined {
  const ops = diffLines(older.replace(/\n$/, '').split('\n'), model.lines);
  if (!ops) return undefined;
  const added = new Set<number>();
  const removedBefore = new Set<number>();
  let removedCount = 0;
  let pendingRemoved = false;
  let next = 1;
  for (const op of ops) {
    if (op.kind === 'removed') {
      removedCount++;
      pendingRemoved = true;
      continue;
    }
    next = op.newIndex + 1;
    if (pendingRemoved) removedBefore.add(next);
    pendingRemoved = false;
    if (op.kind === 'added') added.add(next);
  }
  if (pendingRemoved) removedBefore.add(model.lines.length + 1);
  return { added, removedBefore, removedCount, ops };
}

/** How two configurations differ, in lines. */
export interface DiffCounts {
  /** Lines only the shown side has, and lines only the other has; guarded ones are left out when they are hidden. */
  added: number;
  removed: number;
  /** Differing lines that a guard on either side covers: differences that are meant to be. */
  guarded: number;
}

/**
 * The lines (1-based) of `text` that a guard covers, by the guards of either side of a
 * comparison: a field one Variant guards is one the two are meant to differ in, whichever of
 * them holds the guard. A guarded map or list covers the lines under it.
 */
export function guardedLineSet(
  text: string,
  own: PathAnnotationList | null | undefined,
  other: PathAnnotationList | null | undefined,
): Set<number> {
  const covered = new Set<number>();
  const marked = guardedLines(text, [...(own ?? []), ...(other ?? [])]);
  if (marked.length === 0) return covered;
  const lines = text.split('\n');
  const indentOf = (line: string) => line.length - line.trimStart().length;
  for (const { line } of marked) {
    covered.add(line);
    const first = lines[line - 1] ?? '';
    // A whole resource is marked on its first line, which nothing is under.
    if (indentOf(first) === 0 && !first.trimStart().startsWith('- ')) {
      const value = first.slice(first.indexOf(':') + 1).trim();
      if (value !== '' || !first.includes(':')) continue;
    }
    const indent = indentOf(first);
    for (let next = line + 1; next <= lines.length; next++) {
      const below = lines[next - 1];
      if (below.trim() === '') continue;
      const belowIndent = indentOf(below);
      const item = below.trimStart().startsWith('- ');
      if (
        belowIndent > indent ||
        (belowIndent === indent && item && !first.trimStart().startsWith('- '))
      )
        covered.add(next);
      else break;
    }
  }
  return covered;
}

/** A comparison's differing lines that guards cover, on each side, by line number. */
export function guardedDifferences(
  changes: DocChanges,
  guardedShown: ReadonlySet<number>,
  guardedBase: ReadonlySet<number>,
): { added: Set<number>; removedBase: Set<number> } {
  const added = new Set([...changes.added].filter((line) => guardedShown.has(line)));
  const removedBase = new Set<number>();
  for (const op of changes.ops) {
    if (op.kind === 'removed' && guardedBase.has(op.oldIndex + 1))
      removedBase.add(op.oldIndex + 1);
  }
  return { added, removedBase };
}

/** How the shown configuration differs from the base; undefined when it cannot be worked out. */
export function countDifferences(
  shown: string,
  base: string,
  shownGuards?: PathAnnotationList | null,
  baseGuards?: PathAnnotationList | null,
  /** Leave the guarded differences out of the counts of lines. */
  hideGuarded = true,
): DiffCounts | undefined {
  if (shown === base) return { added: 0, removed: 0, guarded: 0 };
  const changes = docChanges(buildDocModel(shown), base);
  if (!changes) return undefined;
  const guarded = guardedDifferences(
    changes,
    guardedLineSet(shown, shownGuards, baseGuards),
    guardedLineSet(base, baseGuards, shownGuards),
  );
  return {
    added: changes.added.size - (hideGuarded ? guarded.added.size : 0),
    removed: changes.removedCount - (hideGuarded ? guarded.removedBase.size : 0),
    guarded: guarded.added.size + guarded.removedBase.size,
  };
}

/** The rows to draw: every line, and with `showRemoved` the older text's lines in their places. */
export function docRows(
  model: DocModel,
  changes: DocChanges | undefined,
  older: string | undefined,
  showRemoved: boolean,
): DocRow[] {
  if (!changes || !showRemoved || older === undefined) {
    return model.lines.map((text, i) => ({
      kind: 'line',
      line: i + 1,
      text,
      change: changes?.added.has(i + 1) ? 'added' : 'none',
    }));
  }
  const olderLines = older.replace(/\n$/, '').split('\n');
  const rows = changes.ops.map((op): DocRow => {
    if (op.kind === 'removed') {
      return {
        kind: 'removed',
        key: `removed-${op.oldIndex}`,
        text: olderLines[op.oldIndex],
        before: 0,
      };
    }
    return {
      kind: 'line',
      line: op.newIndex + 1,
      text: model.lines[op.newIndex],
      change: op.kind === 'added' ? 'added' : 'none',
    };
  });
  let next = model.lines.length + 1;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.kind === 'line') next = row.line;
    else row.before = next;
  }
  return rows;
}

/** A guard one Revision has on a line and the other does not. */
export interface GuardChange {
  guard: GuardOnLine;
  change: 'added' | 'removed';
}

/**
 * The guards that differ between two Revisions, by the line of `text` each is recorded on. A
 * guard on a path `text` does not have is on no line, and is left out.
 */
export function guardChanges(
  text: string,
  now: PathAnnotationList | null | undefined,
  before: PathAnnotationList | null | undefined,
): Map<number, GuardChange[]> {
  const byLine = (annotations: PathAnnotationList | null | undefined) =>
    new Map(guardedLines(text, annotations).map((entry) => [entry.line, entry.guards]));
  const nowLines = byLine(now);
  const beforeLines = byLine(before);
  const missingFrom = (list: GuardOnLine[]) => {
    const texts = new Set(list.map(guardOnLineText));
    return (guard: GuardOnLine) => !texts.has(guardOnLineText(guard));
  };
  const changed = new Map<number, GuardChange[]>();
  for (const line of new Set([...nowLines.keys(), ...beforeLines.keys()])) {
    const nowGuards = nowLines.get(line) ?? [];
    const beforeGuards = beforeLines.get(line) ?? [];
    const list: GuardChange[] = [
      ...nowGuards
        .filter(missingFrom(beforeGuards))
        .map((guard) => ({ guard, change: 'added' as const })),
      ...beforeGuards
        .filter(missingFrom(nowGuards))
        .map((guard) => ({ guard, change: 'removed' as const })),
    ];
    if (list.length > 0) changed.set(line, list);
  }
  return changed;
}

/** A Revision's guards as one text, which is the same for two Revisions with the same guards. */
export function guardSignature(annotations: PathAnnotationList | null | undefined): string {
  const parts: string[] = [];
  for (const entry of annotations ?? []) {
    const resource = `${entry.Resource?.ResourceType ?? ''}/${entry.Resource?.ResourceName ?? ''}`;
    const add = (
      path: string,
      at: { Guard?: object; GuardInherited?: object } | undefined,
    ) => {
      for (const [key, value] of Object.entries(at?.Guard ?? {})) {
        parts.push(
          `${resource}|${path}|${key}=${String(value)}|${key in (at?.GuardInherited ?? {})}`,
        );
      }
    };
    add('', entry.ResourceAnnotations);
    for (const [path, at] of Object.entries(entry.PathAnnotationMap ?? {})) add(path, at);
  }
  return parts.sort().join('\n');
}

/** A line of YAML split for colouring. `value` is what marks attach to. */
export interface LineTokens {
  indent: string;
  dash: string;
  key: string;
  colon: string;
  value: string;
  comment: string;
}

const KEYED = /^(\s*)((?:- )*)([^\s#'"-][^#]*?|"[^"]*"|'[^']*')(:)(?=\s|$)(.*)$/;
const BARE = /^(\s*)((?:- )*)(.*)$/;

export function tokenizeLine(text: string): LineTokens {
  if (/^\s*#/.test(text) || /^---/.test(text)) {
    return { indent: '', dash: '', key: '', colon: '', value: '', comment: text };
  }
  const keyed = KEYED.exec(text);
  if (keyed) {
    return {
      indent: keyed[1],
      dash: keyed[2],
      key: keyed[3],
      colon: keyed[4],
      value: keyed[5],
      comment: '',
    };
  }
  const bare = BARE.exec(text);
  return {
    indent: bare?.[1] ?? '',
    dash: bare?.[2] ?? '',
    key: '',
    colon: '',
    value: bare?.[3] ?? text,
    comment: '',
  };
}
