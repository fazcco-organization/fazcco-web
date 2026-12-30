"use client";

import { useCallback, useMemo, useState } from "react";

/**
 * Reusable page-scoped bulk selection hook.
 * Automatically reconciles selection when `visibleIds` changes (e.g. pagination or filter updates)
 * so invisible/unloaded items never remain selected.
 */
export function useBulkSelection<T extends string>(visibleIds: readonly T[]) {
  const visibleKey = visibleIds.join("\u0000");
  const [selectionState, setSelectionState] = useState<{ key: string; set: Set<T> }>(() => ({
    key: visibleKey,
    set: new Set<T>(),
  }));

  const activeSet = useMemo(() => {
    if (selectionState.key === visibleKey) {
      return selectionState.set;
    }
    const visibleLookup = new Set(visibleIds);
    const reconciled = new Set<T>();
    for (const id of selectionState.set) {
      if (visibleLookup.has(id)) {
        reconciled.add(id);
      }
    }
    return reconciled;
  }, [selectionState, visibleKey, visibleIds]);

  const toggleOne = useCallback(
    (id: T) => {
      setSelectionState((prev) => {
        const visibleLookup = new Set(visibleIds);
        const base = prev.key === visibleKey ? prev.set : new Set([...prev.set].filter((x) => visibleLookup.has(x)));
        const next = new Set(base);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return { key: visibleKey, set: next };
      });
    },
    [visibleIds, visibleKey],
  );

  const selectedIds = useMemo(
    () => visibleIds.filter((id) => activeSet.has(id)),
    [visibleIds, activeSet],
  );

  const selectedCount = selectedIds.length;
  const allVisibleSelected = visibleIds.length > 0 && selectedCount === visibleIds.length;
  const someVisibleSelected = selectedCount > 0 && !allVisibleSelected;

  const toggleAllVisible = useCallback(() => {
    setSelectionState((prev) => {
      const visibleLookup = new Set(visibleIds);
      const base = prev.key === visibleKey ? prev.set : new Set([...prev.set].filter((x) => visibleLookup.has(x)));
      const allSelected = visibleIds.length > 0 && visibleIds.every((id) => base.has(id));
      return {
        key: visibleKey,
        set: allSelected ? new Set() : new Set(visibleIds),
      };
    });
  }, [visibleIds, visibleKey]);

  const clearSelection = useCallback(() => {
    setSelectionState({ key: visibleKey, set: new Set() });
  }, [visibleKey]);

  const isSelected = useCallback((id: T) => activeSet.has(id), [activeSet]);

  return {
    selectedIds,
    selectedCount,
    allVisibleSelected,
    someVisibleSelected,
    isSelected,
    toggleOne,
    toggleAllVisible,
    clearSelection,
  };
}
