import { useEffect, useRef, type CompositionEvent as ReactCompositionEvent, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

import { findStudioLayerTypeahead, selectStudioLayerKeyboardRange, type StudioLayerKeyboardRow, type StudioLayerTypeaheadState } from "./studio-layer-keyboard-navigation";
import { reduceStudioLayerSelection, type StudioLayerNavigatorResult, type StudioLayerSelectionMode } from "./studio-layer-navigator";
import type { LayerGroup } from "./layers";

export type StudioLayerFocusTarget =
  | { key: string; kind: "item"; entry: StudioLayerNavigatorResult }
  | {
      key: string;
      kind: "group";
      group: LayerGroup;
      itemIds: readonly string[];
      expanded: boolean;
    };

export interface StudioLayerSelectionSnapshot {
  readonly selectedIds: readonly string[];
  readonly selectedIdSet: ReadonlySet<string>;
  readonly selectionAnchorId: string | null;
  readonly visibleItemIds: readonly string[];
  readonly resultIds: readonly string[];
  readonly resultIdSet: ReadonlySet<string>;
  readonly focusTargets: readonly StudioLayerFocusTarget[];
  readonly focusKeySet: ReadonlySet<string>;
  readonly mutationDisabled: boolean;
  readonly buildKeyboardRows: () => StudioLayerKeyboardRow[];
}

interface UseStudioLayerNavigatorSelectionOptions {
  readonly pageKey: string;
  readonly selectedIds: readonly string[];
  readonly rowRefs: MutableRefObject<Map<string, HTMLElement>>;
  readonly setFocusedKey: Dispatch<SetStateAction<string | null>>;
  readonly setSelectionAnchorId: Dispatch<SetStateAction<string | null>>;
  readonly onSelectionChange: (ids: readonly string[], options?: { readonly keepTool?: boolean }) => void;
  readonly onActivateGroup: (groupId: string) => void;
}

/**
 * Coordinates pointer/keyboard/IME layer selection, range anchoring, and external selection sync.
 */
export function useStudioLayerNavigatorSelection({
  pageKey,
  selectedIds,
  rowRefs,
  setFocusedKey,
  setSelectionAnchorId,
  onSelectionChange,
  onActivateGroup,
}: UseStudioLayerNavigatorSelectionOptions) {
  const keyboardRangeRef = useRef<{ readonly anchorKey: string; readonly baselineIds: readonly string[]; readonly additive: boolean } | null>(null);
  const clickedExpandedGroupRef = useRef<{ readonly groupId: string; readonly itemIds: readonly string[] } | null>(null);
  const expectedSelectionKeyRef = useRef<string | null>(null);
  const selectedKey = selectedIds.join("\u0000");
  const prevSelectedKeyRef = useRef(selectedKey);
  const typeaheadRef = useRef<StudioLayerTypeaheadState | null>(null);
  const snapshotRef = useRef<StudioLayerSelectionSnapshot | null>(null);

  useEffect(() => {
    void pageKey;
    keyboardRangeRef.current = null;
    clickedExpandedGroupRef.current = null;
    typeaheadRef.current = null;
  }, [pageKey]);

  useEffect(() => {
    const prevKey = prevSelectedKeyRef.current;
    prevSelectedKeyRef.current = selectedKey;
    const expected = expectedSelectionKeyRef.current;
    expectedSelectionKeyRef.current = null;
    if (selectedKey === expected || selectedKey === prevKey) return;
    keyboardRangeRef.current = null;
    clickedExpandedGroupRef.current = null;
    typeaheadRef.current = null;
    if (selectedKey.length === 0) {
      setSelectionAnchorId(null);
      return;
    }
    const ids = selectedKey.split("\u0000");
    const resultIdSet = snapshotRef.current?.resultIdSet;
    setSelectionAnchorId(ids.find((id) => resultIdSet?.has(id)) ?? ids[0] ?? null);
  }, [selectedKey, setSelectionAnchorId]);

  function commitSelectionChange(nextIds: readonly string[], options?: { readonly keepTool?: boolean }) {
    expectedSelectionKeyRef.current = nextIds.join("\u0000");
    if (options === undefined) onSelectionChange(nextIds);
    else onSelectionChange(nextIds, options);
  }

  function clearTracking({ clearRange = false, clearExpanded = false, clearTypeahead = false } = {}) {
    if (clearRange) keyboardRangeRef.current = null;
    if (clearExpanded) clickedExpandedGroupRef.current = null;
    if (clearTypeahead) typeaheadRef.current = null;
  }

  function focusRow(key: string) {
    setFocusedKey(key);
    rowRefs.current.get(key)?.focus();
  }

  function applyItemSelection(targetId: string, mode: StudioLayerSelectionMode) {
    const snap = snapshotRef.current;
    if (!snap) return;
    clearTracking({ clearRange: true, clearExpanded: true, clearTypeahead: true });
    const next = reduceStudioLayerSelection({
      orderedVisibleIds: snap.visibleItemIds,
      currentIds: snap.selectedIds,
      anchorId: snap.selectionAnchorId,
      targetId,
      mode,
      maximum: 500,
    });
    setSelectionAnchorId(next.anchorId);
    commitSelectionChange(next.selectedIds);
  }

  function selectGroupItems(itemIds: readonly string[]) {
    const snap = snapshotRef.current;
    if (!snap) return;
    clearTracking({ clearRange: true, clearExpanded: true, clearTypeahead: true });
    if (itemIds.length === 0) return;
    if (itemIds.every((id) => snap.selectedIdSet.has(id))) {
      const groupSet = new Set(itemIds);
      commitSelectionChange([...new Set(snap.selectedIds)].filter((id) => !groupSet.has(id)));
      return;
    }
    commitSelectionChange([...new Set([...snap.selectedIds, ...itemIds])].slice(0, 500));
    setSelectionAnchorId(itemIds[0] ?? null);
  }

  function replaceWithGroupItems(itemIds: readonly string[], groupId?: string) {
    clearTracking({ clearRange: true, clearTypeahead: true });
    if (itemIds.length === 0) return;
    const next = [...new Set(itemIds)].slice(0, 500);
    clickedExpandedGroupRef.current = groupId ? { groupId, itemIds: next } : null;
    commitSelectionChange(next);
    setSelectionAnchorId(itemIds[0] ?? null);
  }

  function pickDrawingLayer(group: LayerGroup) {
    const snap = snapshotRef.current;
    clearTracking({ clearRange: true, clearExpanded: true, clearTypeahead: true });
    if (snap && !snap.mutationDisabled) onActivateGroup(group.id);
    commitSelectionChange([], { keepTool: true });
    setSelectionAnchorId(null);
  }

  function extendKeyboardSelection(currentKey: string, targetKey: string, additive: boolean) {
    const snap = snapshotRef.current;
    if (!snap) return;
    clickedExpandedGroupRef.current = null;
    const stored = keyboardRangeRef.current;
    const anchorKey = stored && snap.focusKeySet.has(stored.anchorKey)
      ? stored.anchorKey
      : snap.focusTargets.find((target) => target.kind === "item" && target.entry.item.id === snap.selectionAnchorId)?.key
        ?? currentKey;
    const baselineIds = stored && stored.additive === additive ? stored.baselineIds : snap.selectedIds;
    keyboardRangeRef.current = { anchorKey, baselineIds, additive };
    commitSelectionChange(selectStudioLayerKeyboardRange({
      rows: snap.buildKeyboardRows(),
      anchorKey,
      targetKey,
      selectedIds: snap.selectedIds,
      baselineIds,
      additive,
    }));
  }

  function moveRowFocus(
    currentKey: string,
    key: "ArrowUp" | "ArrowDown" | "Home" | "End",
    extend: boolean,
    additive: boolean,
  ) {
    const snap = snapshotRef.current;
    if (!snap || snap.focusTargets.length === 0) return;
    clickedExpandedGroupRef.current = null;
    const currentIndex = Math.max(0, snap.focusTargets.findIndex((target) => target.key === currentKey));
    const nextIndex = key === "ArrowUp"
      ? Math.max(0, currentIndex - 1)
      : key === "ArrowDown"
        ? Math.min(snap.focusTargets.length - 1, currentIndex + 1)
        : key === "Home"
          ? 0
          : snap.focusTargets.length - 1;
    const next = snap.focusTargets[nextIndex];
    if (next) {
      if (extend) extendKeyboardSelection(currentKey, next.key, additive);
      else keyboardRangeRef.current = null;
      focusRow(next.key);
    }
  }

  function runLayerTypeahead(currentKey: string, rawKey: string, now: number) {
    const snap = snapshotRef.current;
    if (!snap) return;
    clearTracking({ clearRange: true, clearExpanded: true });
    const match = findStudioLayerTypeahead({
      rows: snap.buildKeyboardRows(),
      currentKey,
      key: rawKey,
      previous: typeaheadRef.current,
      now,
    });
    typeaheadRef.current = match.state;
    if (match.key) focusRow(match.key);
  }

  function handleTreeItemCompositionEnd(
    event: ReactCompositionEvent<HTMLElement>,
    target: StudioLayerFocusTarget,
  ) {
    if (event.target !== event.currentTarget) return;
    const tag = event.target instanceof HTMLElement ? event.target.tagName : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
    const text = event.data.trim();
    if (text.length === 0 || !/^[\p{L}\p{N}]+$/u.test(text)) return;
    runLayerTypeahead(target.key, text, event.timeStamp);
  }

  function handleShiftSpaceOnGroup(target: Extract<StudioLayerFocusTarget, { kind: "group" }>, additive: boolean): boolean {
    const snap = snapshotRef.current;
    if (
      !snap
      || keyboardRangeRef.current
      || !target.expanded
      || target.itemIds.length === 0
      || (clickedExpandedGroupRef.current?.groupId !== target.group.id && !target.itemIds.every((id) => snap.selectedIdSet.has(id)))
    ) {
      return false;
    }
    const groupSelection = additive
      ? [...new Set([...snap.selectedIds, ...target.itemIds])].slice(0, 500)
      : [...new Set(target.itemIds)].slice(0, 500);
    commitSelectionChange(groupSelection);
    setSelectionAnchorId(target.itemIds[0] ?? null);
    return true;
  }

  return {
    snapshotRef,
    commitSelectionChange,
    clearTracking,
    focusRow,
    applyItemSelection,
    selectGroupItems,
    replaceWithGroupItems,
    pickDrawingLayer,
    extendKeyboardSelection,
    moveRowFocus,
    runLayerTypeahead,
    handleTreeItemCompositionEnd,
    handleShiftSpaceOnGroup,
  };
}
