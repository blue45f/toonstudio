/**
 * 레이어 빠른 정리 · 블렌드 모드 호버 실시간 미리보기 · 솔로 모드 · 최근 삭제 복구 휴지통 순수 엔진.
 *
 * `StudioLayerNavigator.tsx`, `StudioLayerNavigatorBatchBar.tsx`, `StudioLayerEffectsStackPanel.tsx` 가
 * 공유하는 순수 로직을 분리해 컴포넌트 복잡도를 낮추고, `studio-blend-preview.ts` · `studio-layer-solo.ts` 를
 * 중복 없이 재사용한다.
 */

import {
  STUDIO_LAYER_BLEND_MODE_OPTIONS,
  studioLayerBlendModeLabel,
} from "../studio-blend-preview";
import type { LayerGroup, LayerSelectionDropSide } from "./layers";
import { frozenStatus3Text } from "../studio-authoring-tools-status-i18n";

import {
  clearStudioLayerSolo,
  EMPTY_STUDIO_LAYER_SOLO_STATE,
  toggleStudioLayerSolo,
  type StudioLayerSoloState,
} from "./studio-layer-solo";
import { studioLayerSourcesBakeToSingleLayer } from "./studio-layer-merge";
import type { StudioLayerNavigatorItem, StudioLayerSelectionMode } from "./studio-layer-navigator";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export {
  STUDIO_LAYER_BLEND_MODE_OPTIONS,
  studioLayerBlendModeLabel,
  EMPTY_STUDIO_LAYER_SOLO_STATE,
  clearStudioLayerSolo,
  toggleStudioLayerSolo,
  type StudioLayerSoloState,
};

export interface LayerMaintenanceItem extends StudioLayerNavigatorItem {
  readonly isEmpty?: boolean;
  readonly pixelCount?: number;
  readonly strokeCount?: number;
  readonly boundsArea?: number;
  readonly blendMode?: string;
}

export interface LayerBlendHoverPreviewState {
  readonly targetIds: readonly string[];
  readonly committedMode: string;
  readonly previewMode: string | null;
}

export interface RecentlyDeletedTrashEntry {
  readonly entryId: string;
  readonly kind: "layer" | "manuscript";
  readonly pageKey: string;
  readonly label: string;
  readonly deletedAtIso: string;
  readonly items: readonly StudioLayerNavigatorItem[];
  readonly manuscriptNote?: string;
}

export interface RecentlyDeletedLedger {
  readonly entries: readonly RecentlyDeletedTrashEntry[];
  readonly maxEntries: number;
}

export function uniqueLayerGroups(groups: readonly LayerGroup[]): readonly LayerGroup[] {
  const seen = new Set<string>();
  return groups.filter((group) => {
    if (seen.has(group.id)) return false;
    seen.add(group.id);
    return true;
  });
}

export function stableFrontToBackItems<T extends { readonly zIndex: number }>(items: readonly T[]): readonly T[] {
  return items
    .map((item, sourceIndex) => ({ item, sourceIndex }))
    .sort((left, right) => right.item.zIndex - left.item.zIndex || left.sourceIndex - right.sourceIndex)
    .map(({ item }) => item);
}

export function commonLayerFieldValue<Value extends string>(
  values: readonly (Value | undefined)[],
): Value | "__mixed__" | undefined {
  if (values.length === 0) return undefined;
  const first = values[0];
  return values.every((value) => value === first) ? first : "__mixed__";
}

export function layerSelectionModeFromPointer(
  event: { readonly metaKey: boolean; readonly ctrlKey: boolean; readonly shiftKey: boolean },
  mobileMultiSelect: boolean,
): StudioLayerSelectionMode {
  const modifier = event.metaKey || event.ctrlKey;
  if (event.shiftKey) return modifier ? "add-range" : "range";
  if (modifier || mobileMultiSelect) return "toggle";
  return "replace";
}

export function isLayerRowControlTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-layer-row-control]") !== null;
}

export function computeMergeGroupFallbackNote(sources: readonly StudioLayerNavigatorItem[]): string | null {
  if (sources.length < 2) return null;
  if (studioLayerSourcesBakeToSingleLayer(sources)) return null;
  const vectorCount = sources.filter((item) => item.type !== "image").length;
  return frozenStatus3Text(
    "studio.frozenStatus3.layer.mergeFallbackNote",
    { count: vectorCount },
    "이미지가 아닌 레이어 {count}개가 있어 한 장으로 굽지 못해요. 대신 원본을 지키는 그룹으로 묶여서 레이어 수는 줄지 않아요.",
  );
}

/** 1. 블렌드 모드 호버 실시간 미리보기 상태 전이 */
export function createLayerBlendHoverPreviewState(
  targetIds: readonly string[],
  committedMode = "source-over",
): LayerBlendHoverPreviewState {
  return { targetIds: [...targetIds], committedMode, previewMode: null };
}

export function beginLayerBlendHoverPreview(
  state: LayerBlendHoverPreviewState,
  hoverMode: string,
): LayerBlendHoverPreviewState {
  return state.previewMode === hoverMode ? state : { ...state, previewMode: hoverMode };
}

export function revertLayerBlendHoverPreview(state: LayerBlendHoverPreviewState): LayerBlendHoverPreviewState {
  return state.previewMode === null ? state : { ...state, previewMode: null };
}

export function commitLayerBlendHoverSelection(
  state: LayerBlendHoverPreviewState,
  nextMode: string,
): { readonly nextState: LayerBlendHoverPreviewState; readonly changed: boolean } {
  const changed = nextMode !== state.committedMode;
  return {
    nextState: { targetIds: state.targetIds, committedMode: nextMode, previewMode: null },
    changed,
  };
}

/** 2. 빈 레이어 판정 및 일괄 삭제 계획 */
export function isStudioLayerEmpty(item: LayerMaintenanceItem): boolean {
  if (item.locked === true || item.type === "frame") return false;
  if (item.isEmpty === true) return true;
  if (typeof item.pixelCount === "number" && item.pixelCount <= 0) return true;
  if (item.type === "draw" && typeof item.strokeCount === "number" && item.strokeCount <= 0) return true;
  if ((item.type === "text" || item.type === "bubble") && item.textContent !== undefined && item.textContent.trim() === "") {
    return true;
  }
  if (typeof item.boundsArea === "number" && item.boundsArea <= 0) return true;
  return false;
}

export function findEmptyLayerIds(items: readonly LayerMaintenanceItem[]): readonly string[] {
  return items.filter(isStudioLayerEmpty).map((item) => item.id);
}

export function planDeleteEmptyLayers(items: readonly LayerMaintenanceItem[]): {
  readonly emptyIds: readonly string[];
  readonly emptyItems: readonly LayerMaintenanceItem[];
} {
  const emptyItems = items.filter(isStudioLayerEmpty);
  return { emptyIds: emptyItems.map((item) => item.id), emptyItems };
}

/** 3. 솔로 모드 (Alt/클릭 토글) */
export function applyLayerSoloToggle(
  state: StudioLayerSoloState,
  targetId: string,
  items: readonly StudioLayerNavigatorItem[],
  currentLocalHidden: ReadonlySet<string>,
) {
  return toggleStudioLayerSolo({
    state,
    targetId,
    allItemIds: items.map((item) => item.id),
    currentLocalHidden,
  });
}

/** 4. 최근 삭제 레이어 / 원고 복구 휴지통 */
export function createRecentlyDeletedLedger(
  entries: readonly RecentlyDeletedTrashEntry[] = [],
  maxEntries = 24,
): RecentlyDeletedLedger {
  const safeMax = Math.max(1, Math.min(64, Math.floor(maxEntries)));
  return { entries: entries.slice(0, safeMax), maxEntries: safeMax };
}

let deletedEntrySeq = 0;

export function recordRecentlyDeletedEntry(
  ledger: RecentlyDeletedLedger,
  input: {
    readonly kind: "layer" | "manuscript";
    readonly pageKey: string;
    readonly items: readonly StudioLayerNavigatorItem[];
    readonly label?: string;
    readonly deletedAtIso?: string;
    readonly manuscriptNote?: string;
  },
): RecentlyDeletedLedger {
  if (input.items.length === 0 && input.kind === "layer") return ledger;
  deletedEntrySeq += 1;
  const label =
    input.label ??
    (input.items.length === 1
      ? input.items[0]!.label
      : formatI18nTemplate(translateBilingualPair("studio.layerTrash", "{name} 외 {count}개", "{name} and {count} more"), {
        name: input.items[0]?.label ?? translateBilingualPair("studio.layerTrash", "원고", "Manuscript"), count: Math.max(0, input.items.length - 1),
      }));
  const entry: RecentlyDeletedTrashEntry = {
    entryId: `trash-${deletedEntrySeq}-${input.pageKey}`,
    kind: input.kind,
    pageKey: input.pageKey,
    label,
    deletedAtIso: input.deletedAtIso ?? new Date().toISOString(),
    items: input.items.map((item) => ({ ...item })),
    manuscriptNote: input.manuscriptNote,
  };
  return {
    ...ledger,
    entries: [entry, ...ledger.entries].slice(0, ledger.maxEntries),
  };
}

export function restoreRecentlyDeletedEntry(
  ledger: RecentlyDeletedLedger,
  entryId: string,
): {
  readonly nextLedger: RecentlyDeletedLedger;
  readonly restored: RecentlyDeletedTrashEntry | null;
} {
  const restored = ledger.entries.find((entry) => entry.entryId === entryId) ?? null;
  if (!restored) return { nextLedger: ledger, restored: null };
  return {
    nextLedger: {
      ...ledger,
      entries: ledger.entries.filter((entry) => entry.entryId !== entryId),
    },
    restored,
  };
}

export function purgeRecentlyDeletedEntry(ledger: RecentlyDeletedLedger, entryId?: string): RecentlyDeletedLedger {
  if (!entryId) return { ...ledger, entries: [] };
  return {
    ...ledger,
    entries: ledger.entries.filter((entry) => entry.entryId !== entryId),
  };
}

export function resolveStudioLayerMaintenanceView(input: {
  readonly items: readonly LayerMaintenanceItem[];
  readonly soloLayerId: string | null;
  readonly internalSoloState: StudioLayerSoloState;
  readonly internalSoloHiddenIds: ReadonlySet<string> | null;
  readonly localHiddenIds: ReadonlySet<string>;
  readonly hasExternalSolo: boolean;
  readonly primarySelectedId: string | null;
  readonly previewedBlendMode: string | null;
  readonly blendModeById?: Readonly<Record<string, string>>;
  readonly localBlendById: Readonly<Record<string, string>>;
}): {
  readonly effectiveSoloLayerId: string | null;
  readonly effectiveLocalHiddenIds: ReadonlySet<string>;
  readonly emptyLayerIds: readonly string[];
  readonly activeBlendMode: string;
} {
  const effectiveSoloLayerId = input.hasExternalSolo ? input.soloLayerId : input.internalSoloState.soloId;
  const effectiveLocalHiddenIds =
    !input.hasExternalSolo && input.internalSoloState.soloId && input.internalSoloHiddenIds
      ? input.internalSoloHiddenIds
      : input.localHiddenIds;
  const committedMode = input.primarySelectedId
    ? (input.blendModeById?.[input.primarySelectedId] ?? input.localBlendById[input.primarySelectedId])
    : undefined;
  return {
    effectiveSoloLayerId,
    effectiveLocalHiddenIds,
    emptyLayerIds: findEmptyLayerIds(input.items),
    activeBlendMode: input.previewedBlendMode ?? committedMode ?? "source-over",
  };
}

export function collectLayerBlendModeMap(
  elements: readonly { readonly id: string; readonly blendMode?: string }[],
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    elements
      .filter((el) => typeof el.blendMode === "string" && el.blendMode.length > 0)
      .map((el) => [el.id, el.blendMode as string]),
  );
}

export function snapshotDeletedLayerElements<T extends { readonly id: string }>(
  cache: Map<string, T>,
  elements: readonly T[],
  ids: readonly string[],
  maxEntries = 48,
): void {
  for (const id of ids) {
    const found = elements.find((el) => el.id === id);
    if (!found) continue;
    cache.set(id, found);
    while (cache.size > maxEntries) {
      const oldestKey = cache.keys().next().value;
      if (!oldestKey) break;
      cache.delete(oldestKey);
    }
  }
}

export function resolveRestorableDeletedLayerElements<T extends { readonly id: string }>(
  cache: Map<string, T>,
  currentElements: readonly { readonly id: string }[],
  entry: RecentlyDeletedTrashEntry,
): readonly T[] {
  const existingIds = new Set(currentElements.map((el) => el.id));
  return entry.items
    .map((item) => cache.get(item.id))
    .filter((el): el is T => Boolean(el && !existingIds.has(el.id)));
}

export type LayerDropSideAlias = LayerSelectionDropSide;
