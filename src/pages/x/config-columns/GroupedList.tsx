// Copyright (C) ConfigHub, Inc.
// SPDX-License-Identifier: MIT

/**
 * A list of things the first pane offers, grouped by the fields the person picks. Components,
 * Targets and Spaces all use it, so the three panels group and read the same way.
 */
import { useCallback, useMemo } from 'react';

import {
  type GroupNavItemProps,
  type GroupNavLeafOptions,
  type GroupNavNodeContext,
  GroupNavPanel,
  type GroupableFieldCatalog,
} from '@/components/group-nav';
import { EMPTY_GROUP_VALUE } from '@/components/group-nav/groupOrder';
import type { FieldIconKey } from '@/components/query-builder/field-icons';

export interface GroupedListProps<T> {
  items: T[];
  /** What names an item: its row's label, and what `onOpen` is given. */
  getId: (item: T) => string;
  /** What an item's row shows when that differs from what names it. */
  getLabel?: (item: T) => string;
  getCount?: (item: T) => number;
  /** An item's value for a grouping field; a label is asked for as `Labels.<key>`. */
  getValue: (item: T, field: string) => string;
  levels: string[];
  onEditLevels: (levels: string[]) => void;
  labelKeys: string[];
  labelKeyCounts: Record<string, number>;
  catalog: GroupableFieldCatalog;
  iconMap?: Partial<Record<string, FieldIconKey>>;
  /** The field whose icon the items carry. */
  leafIconField: string;
  selectedId?: string;
  onOpen: (id: string) => void;
  onAll: () => void;
  allLabel: string;
  isLoading?: boolean;
  testId: string;
}

export function GroupedList<T>({
  items,
  getId,
  getLabel,
  getCount,
  getValue,
  levels,
  onEditLevels,
  labelKeys,
  labelKeyCounts,
  catalog,
  iconMap,
  leafIconField,
  selectedId,
  onOpen,
  onAll,
  allLabel,
  isLoading = false,
  testId,
}: GroupedListProps<T>) {
  const leaf = useMemo(
    (): GroupNavLeafOptions<T> => ({ getId, getLabel, getCount, iconField: leafIconField }),
    [getId, getLabel, getCount, leafIconField],
  );
  const pathOf = useCallback(
    (item: T) => [
      ...levels.map((level) => getValue(item, level) || EMPTY_GROUP_VALUE),
      getId(item),
    ],
    [levels, getValue, getId],
  );
  const selectedGroups = useMemo(() => {
    const selected = selectedId ? items.find((item) => getId(item) === selectedId) : undefined;
    return selected ? pathOf(selected) : null;
  }, [selectedId, items, getId, pathOf]);

  const handleSelect = useCallback(
    (path: string[]) => {
      if (path.length === 0) return onAll();
      if (path.length === levels.length + 1) return onOpen(path[path.length - 1]);
      // A group that holds one item opens it; a larger one only unfolds.
      const inGroup = items.filter((item) =>
        path.every((value, i) => pathOf(item)[i] === value),
      );
      if (inGroup.length === 1) onOpen(getId(inGroup[0]));
    },
    [items, levels.length, onAll, onOpen, pathOf, getId],
  );
  const getItemProps = useCallback(
    ({ isLeaf }: GroupNavNodeContext): GroupNavItemProps => ({
      'data-testid': isLeaf ? `${testId}-item` : `${testId}-group`,
    }),
    [testId],
  );

  return (
    <GroupNavPanel<T>
      groupByColumns={levels}
      items={isLoading ? [] : items}
      getValue={getValue}
      leaf={leaf}
      isLoading={isLoading}
      selectedGroups={selectedGroups}
      onSelectGroups={handleSelect}
      allLabel={allLabel}
      onEditLevels={onEditLevels}
      availableLabelKeys={labelKeys}
      availableLabelKeyCounts={labelKeyCounts}
      catalog={catalog}
      fieldLabels={catalog.fieldLabels}
      iconMap={iconMap}
      getItemProps={getItemProps}
      expansionTrigger='iconContainer'
      fillContainer
    />
  );
}
