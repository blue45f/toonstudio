import { ArrowDown, ArrowUp, Crosshair, Eye, EyeOff, FolderMinus, FolderPlus, Ghost, Grid2X2, GripVertical, Layers3, ListChecks, Lock, LockOpen, Palette, ScanLine, Search, SlidersHorizontal, Tags, Trash2, Type as TypeIcon, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";

import { useStudioLivePresence } from "../live/studio-live-collaboration-context";
import {
  reuseOrBuildStudioLiveLayerOwnershipByItemId,
  studioLiveSelectionEditGate,
  summarizeStudioLiveSelectionOwnership,
  type StudioLiveLayerOwnership,
} from "../live/studio-live-layer-ownership";
import { useStudioStableHandlers } from "../workspace/stable-handlers";
import { frozenStatus3Text } from "../studio-authoring-tools-status-i18n";
import { findStudioLayerTypeahead, selectStudioLayerKeyboardRange, type StudioLayerTypeaheadState } from "./studio-layer-keyboard-navigation";
import { studioLayerColorName, studioLayerFlagName, studioLayerKindName, studioLayerRoleName } from "./studio-layer-names";
import { DEFAULT_STUDIO_LAYER_NAVIGATOR_FILTERS, buildStudioLayerNavigatorNodes, countActiveStudioLayerFilters, countStudioLayerSelectionOutsideResults, filterStudioLayerNavigatorItems, reduceStudioLayerSelection, summarizeStudioLayerNavigator, type StudioLayerNavigatorFilters, type StudioLayerNavigatorItem, type StudioLayerNavigatorResult, type StudioLayerSelectionMode } from "./studio-layer-navigator";
import { STUDIO_LAYER_COLORS, STUDIO_LAYER_ROLES, type StudioLayerColor, type StudioLayerRole } from "./studio-layer-role-color";
import {
  STUDIO_LAYER_NAVIGATOR_COARSE_TARGET as coarseTarget,
  STUDIO_LAYER_NAVIGATOR_FOCUS_RING as focusRing,
  studioLayerNavigatorItemStatusLabel as itemStatusLabel,
} from "./studio-layer-navigator-row-ui";
import {
  STUDIO_LAYER_NAVIGATOR_INITIAL_RENDER_LIMIT,
  STUDIO_LAYER_NAVIGATOR_MAX_RENDER_LIMIT,
  STUDIO_LAYER_NAVIGATOR_RENDER_STEP,
  windowStudioLayerNavigatorNodes,
} from "./studio-layer-navigator-window";
import {
  isStudioLayerClipToggleShortcut,
  resolveStudioLayerGroupDropIntent,
  resolveStudioLayerItemDropIntent,
  studioLayerDragSourceGroup,
  studioLayerDropIntentEqual,
  studioLayerDropSideFromPointer,
  studioLayerOrderDirectionLabel,
  studioLayerOrderShortcutDirection,
  type StudioLayerDragPayload,
  type StudioLayerDropIntent,
} from "./studio-layer-drag";
import { StudioDraftLayersToggle } from "./StudioDraftLayersToggle";
import { StudioLayerGroupCompositeControls } from "./StudioLayerGroupCompositeControls";
import { StudioLayerNavigatorBatchBar } from "./StudioLayerNavigatorBatchBar";
import { StudioLayerNavigatorFilterPanel } from "./StudioLayerNavigatorFilterPanel";
import {
  StudioLayerNavigatorItemRow as LayerNavigatorItemRow,
  type LayerNavigatorRowHandlers,
} from "./StudioLayerNavigatorItemRow";
import { StudioLayerNavigatorTree } from "./StudioLayerNavigatorTree";
import { StudioLayerMaintenancePanel } from "./StudioLayerTrashList";
import { StudioLayerQuickCreateBar } from "./StudioLayerQuickCreateBar";
import { useCreatedStudioLayerReveal } from "./use-created-studio-layer-reveal";
import { getStudioActiveDrawingGroupId, subscribeStudioActiveDrawingGroupId } from "./studio-active-layer-target-store";
import { studioLayerReorderBlockedMessage, studioLayerReorderEdges } from "./studio-layer-reorder-edges";
import { focusTopStudioLayerRow, keepStudioLayerRowFocus } from "./studio-layer-row-focus";
import { STUDIO_LAYER_VIEW_COLOR_SETTINGS } from "./studio-layer-expression-color";
import { colorStudioLayerRows, getStudioColoredLayers, isStudioLayerColored, subscribeStudioColoredLayers } from "./studio-layer-view-color";
import { EMPTY_STUDIO_LAYER_SOLO_STATE, applyLayerSoloToggle, commonLayerFieldValue, computeMergeGroupFallbackNote, createRecentlyDeletedLedger, isLayerRowControlTarget, layerSelectionModeFromPointer, purgeRecentlyDeletedEntry, recordRecentlyDeletedEntry, resolveStudioLayerMaintenanceView, restoreRecentlyDeletedEntry, stableFrontToBackItems, uniqueLayerGroups, type LayerMaintenanceItem, type RecentlyDeletedLedger, type RecentlyDeletedTrashEntry, type StudioLayerSoloState } from "./studio-layer-quick-maintenance";
import { StudioLayerMoveButtons, StudioLayerReorderIdleHint } from "./StudioLayerReorderControls";
import { useStudioLayerRowReorderMotion } from "./useStudioLayerRowReorderMotion";
import { currentStudioShortcut } from "../shortcuts/studio-command-shortcut";
import type { LayerGroup, LayerItemReorderDirection, LayerSelectionDropSide } from "./layers";
import type { StudioCompositeChange } from "./studio-composite-folders";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const EMPTY_LIVE_LAYER_OWNERSHIP_BY_ITEM_ID: ReadonlyMap<
  string,
  StudioLiveLayerOwnership
> = new Map();

type LiveOwnershipCache = {
  fingerprint: string;
  pageId: string;
  selfSessionId: string;
  elementKey: string;
  map: ReadonlyMap<string, StudioLiveLayerOwnership>;
};
export type StudioLayerNavigatorItemFlag = "alphaLocked" | "fillReference" | "maskEnabled" | "clipBelow";

export type StudioLayerNavigatorAction =
  | { type: "group-selection" }
  | { type: "ungroup-selection" }
  | { type: "create-group"; seedIds: readonly string[]; name?: string; activateForDrawing?: boolean }
  | { type: "activate-group"; groupId: string | null }
  /**
   * CSP-class frame folder seed: bind selected layers under a contiguous group for a frame cut,
   * forcing panel clip (`noClip: false`). Shared-gutter edit topology is not included.
   */
  | { type: "create-frame-folder"; frameId: string; seedIds: readonly string[] }
  | { type: "rename-item"; id: string; name: string }
  | { type: "rename-group"; groupId: string; name: string }
  | {
      type: "set-group-flag";
      groupId: string;
      flag: "collapsed" | "hidden" | "locked";
      value: boolean;
    }
  /** 그룹을 담은 폴더(null이면 새로 만든다)를 한 장으로 합쳐 얹는 방법을 바꾼다. change가 null이면 통과 폴더로 되돌린다. */
  | { type: "set-group-composite"; groupId: string; folderId: string | null; change: StudioCompositeChange | null }
  | { type: "settle-strokes" } // 방금 그은 획을 원고에 먼저 넣기만 한다. 새 목록을 보고 할 일을 정하는 단추가 앞서 보낸다.
  | { type: "set-items-hidden"; ids: readonly string[]; hidden: boolean }
  | { type: "set-items-locked"; ids: readonly string[]; locked: boolean }
  /**
   * 0–1. Emitted by the row's inline opacity scrubber (V5 §15 레이어 행 동작 120px).
   *
   * `live`는 아직 포인터를 놓지 않은 **드래그 중 프리뷰** 표본이다. 수신자는 이 표본도 실제
   * 문서에 적용해 캔버스가 즉시 따라오게 하되, 한 제스처가 undo 한 번으로 남도록 같은 키로
   * 합쳐야 한다. 마지막(놓는 순간) 표본은 `live` 없이 와서 합치기 체인을 끊는다.
   */
  | { type: "set-items-opacity"; ids: readonly string[]; opacity: number; live?: boolean }
  | { type: "set-item-flag"; id: string; flag: StudioLayerNavigatorItemFlag; value: boolean }
  | { type: "assign-items-to-group"; ids: readonly string[]; groupId?: string }
  | { type: "set-items-role"; ids: readonly string[]; role?: StudioLayerRole }
  | { type: "set-items-color"; ids: readonly string[]; color?: StudioLayerColor }
  | { type: "reorder-items"; ids: readonly string[]; direction: LayerItemReorderDirection }
  | {
      type: "drop-items";
      ids: readonly string[];
      targetId: string;
      side: LayerSelectionDropSide;
      mode: "units" | "to-root";
    }
  | {
      type: "drop-items";
      ids: readonly string[];
      targetId: string;
      side: LayerSelectionDropSide;
      mode: "within-group" | "into-group";
      groupId: string;
    }
  /** 드래그한 레이어들을 대상 레이어 바로 위로 옮겨 클리핑 마스크로 연결한다. */
  | {
      type: "clip-items-to-target";
      ids: readonly string[];
      targetId: string;
      targetGroupId: string | null;
    }
  /** up=FRONT/높은 z 쪽, down=BACK/낮은 z 쪽. 필터 활성 중에는 UI가 명령을 내보내지 않는다. */
  | { type: "move-item"; id: string; direction: "up" | "down" }
  | { type: "move-group"; groupId: string; direction: "up" | "down" }
  | { type: "ungroup"; groupId: string }
  /** 선택 ID 집합 전체를 하나의 삭제 의도로 전달한다. 잠금·히스토리·선택 정리는 상위 문서 어댑터 책임이다. */
  | { type: "delete-items"; ids: readonly string[]; keepGroups?: boolean }
  /** Merge selected layer with the one below (toward BACK). */
  | { type: "merge-down"; id: string }
  /** Merge all selected layers (2+). */
  | { type: "merge-selected"; ids: readonly string[] }
  /** Flatten all visible unlocked layers into one group plan (non-destructive group until raster bake). */
  | { type: "flatten-visible" };

export interface StudioLayerNavigatorProps {
  /** 문서의 BACK→FRONT 레이어. zIndex를 기준으로 FRONT→BACK 표시 순서를 안정적으로 만든다. */
  items: readonly StudioLayerNavigatorItem[];
  groups: readonly LayerGroup[];
  /** 단일·다중을 통합한 현재 선택. 내비게이터는 결과 순서의 고유 ID 최대 500개를 반환한다. */
  selectedIds: readonly string[];
  /** 현재 새 획이 삽입될 활성 그리기 레이어 그룹 ID. 생략 시 런타임 스토어와 자동 동기화된다. */
  activeGroupId?: string | null;
  /** 페이지가 바뀔 때 포커스·범위 anchor·임시 편집만 초기화한다. 검색 필터는 작업공간 상태로 유지한다. */
  pageKey: string;
  /**
   * Active page id for live collaboration lock projection. When omitted (or room idle),
   * ownership badges stay off so solo editing stays allocation-light.
   */
  livePageId?: string | null;
  readOnly?: boolean;
  /** 마스터 레이어처럼 그룹 데이터 모델을 지원하지 않는 작업면에서 그룹 생성·배정·해제·이동만 잠근다. */
  groupingDisabled?: boolean;
  /** 문서(CRDT)에 반영되지 않는, 이 클라이언트에서만 켜진 "나만 숨기기" 대상. */
  localHiddenIds: ReadonlySet<string>;
  onToggleLocalHidden: (id: string) => void;
  /**
   * CSP-class solo: temporary local view of one layer (others hidden only on this client).
   * Null when solo is off.
   */
  soloLayerId?: string | null;
  onToggleLayerSolo?: (id: string) => void;
  blendModeById?: Readonly<Record<string, string>>;
  onPreviewBlendMode?: (ids: readonly string[], mode: string | null) => void;
  onCommitBlendMode?: (ids: readonly string[], mode: string) => void;
  recentlyDeletedEntries?: readonly RecentlyDeletedTrashEntry[];
  onRestoreDeletedEntry?: (entry: RecentlyDeletedTrashEntry) => void;
  onPurgeDeletedEntry?: (entryId: string) => void;
  /** 펜을 들고 있으면 레이어 행 누름은 그리기 대상만 옮긴다(`keepTool`). */
  drawingToolActive?: boolean;
  onSelectionChange: (ids: readonly string[], options?: { readonly keepTool?: boolean }) => void;
  onAction: (action: StudioLayerNavigatorAction) => void;
}

type RenameTarget = { kind: "item" | "group"; id: string; value: string };
type ActionTarget =
  | { kind: "item" | "group"; id: string }
  | { kind: "batch"; id: "selection" };
export type FocusTarget =
  | { key: string; kind: "item"; entry: StudioLayerNavigatorResult }
  | {
      key: string;
      kind: "group";
      group: LayerGroup;
      itemIds: readonly string[];
      expanded: boolean;
    };

const compactControl = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 [word-break:keep-all] active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none hover:bg-raised disabled:cursor-not-allowed disabled:opacity-40",
  coarseTarget,
  focusRing
);

const actionSelectClass = cn("mt-1 min-h-11 w-full rounded-md border border-line bg-card px-2 text-xs text-fg", focusRing);

export function StudioLayerNavigator({
  items,
  groups,
  selectedIds,
  activeGroupId,
  pageKey,
  livePageId = null,
  readOnly = false,
  groupingDisabled = false,
  localHiddenIds,
  onToggleLocalHidden,
  soloLayerId = null,
  onToggleLayerSolo,
  blendModeById, onPreviewBlendMode, onCommitBlendMode, recentlyDeletedEntries, onRestoreDeletedEntry, onPurgeDeletedEntry,
  drawingToolActive = false,
  onSelectionChange,
  onAction,
}: StudioLayerNavigatorProps) {
  const bt = useBilingual("studio.layerNavigator");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const live = useStudioLivePresence();
  const liveOwnershipCacheRef = useRef<LiveOwnershipCache | null>(null);
  let liveOwnershipByItemId = EMPTY_LIVE_LAYER_OWNERSHIP_BY_ITEM_ID;
  if (live.room && livePageId) {
    const next = reuseOrBuildStudioLiveLayerOwnershipByItemId({ pageId: livePageId, elementIds: items.map((item) => item.id), locks: live.locks, selfSessionId: live.room.participant.sessionId, previous: liveOwnershipCacheRef.current });
    liveOwnershipCacheRef.current = { fingerprint: next.fingerprint, pageId: next.pageId, selfSessionId: next.selfSessionId, elementKey: next.elementKey, map: next.map };
    liveOwnershipByItemId = next.map;
  } else {
    liveOwnershipCacheRef.current = null;
  }
  const selectionOwnership = summarizeStudioLiveSelectionOwnership({ selectedIds, ownershipByItemId: liveOwnershipByItemId }, bt);
  const selectionEditGate = studioLiveSelectionEditGate({ selectedIds, ownershipByItemId: liveOwnershipByItemId }, bt);
  const liveSelectionBlocked = selectionEditGate.allowed === false;
  /** Document read-only or peer-held selection — blocks batch and item mutations. */
  const mutationDisabled = readOnly || liveSelectionBlocked;
  const filterPanelId = useId();
  const actionPopoverId = useId();
  const resultStatusId = useId();
  const mergeFallbackNoteId = useId();
  const flattenFallbackNoteId = useId();
  const mergeDownFallbackNoteId = useId();
  const dragHelpId = useId();
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<StudioLayerNavigatorFilters>(() => ({
    ...DEFAULT_STUDIO_LAYER_NAVIGATOR_FILTERS,
    flags: [],
  }));
  const [filterOpen, setFilterOpen] = useState(false);
  const [mobileMultiSelect, setMobileMultiSelect] = useState(false);
  const [soloFallback, setSoloFallback] = useState<{ solo: StudioLayerSoloState; hiddenIds: ReadonlySet<string> | null }>({ solo: EMPTY_STUDIO_LAYER_SOLO_STATE, hiddenIds: null });
  const [trashLedger, setTrashLedger] = useState<RecentlyDeletedLedger>(() => createRecentlyDeletedLedger());
  const [localBlendById, setLocalBlendById] = useState<Readonly<Record<string, string>>>({});
  const [previewedBlendMode, setPreviewedBlendMode] = useState<string | null>(null);
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [pendingMergeKey, setPendingMergeKey] = useState<string | null>(null);
  const [actionTarget, setActionTarget] = useState<ActionTarget | null>(null);
  const [readOnlyCollapsed, setReadOnlyCollapsed] = useState<Record<string, boolean>>({});
  const [draggingLabel, setDraggingLabel] = useState<string | null>(null);
  const [dragAnnouncement, setDragAnnouncement] = useState("");
  const [dropIntent, setDropIntent] = useState<StudioLayerDropIntent | null>(null);
  const [renderLimit, setRenderLimit] = useState(STUDIO_LAYER_NAVIGATOR_INITIAL_RENDER_LIMIT);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const filterPanelRef = useRef<HTMLDivElement>(null);
  const actionTriggerRef = useRef<HTMLElement | null>(null);
  const actionPopoverRef = useRef<HTMLDivElement>(null);
  const actionFallbackKeyRef = useRef<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const expectCreatedLayer = useCreatedStudioLayerReveal({ groups, pageKey, rowRefs });
  const keyboardRangeRef = useRef<{ readonly anchorKey: string; readonly baselineIds: readonly string[]; readonly additive: boolean } | null>(null);
  const typeaheadRef = useRef<StudioLayerTypeaheadState | null>(null);
  const dragPayloadRef = useRef<StudioLayerDragPayload | null>(null);
  const dropIntentRef = useRef<StudioLayerDropIntent | null>(null), dragSelectOnDropRef = useRef<(() => void) | null>(null);

  const displayItems = stableFrontToBackItems(items);
  const displayItemById = new Map(displayItems.map((item) => [item.id, item]));
  const availableGroups = uniqueLayerGroups(groups).map((group) =>
    readOnly && Object.hasOwn(readOnlyCollapsed, group.id)
      ? { ...group, collapsed: readOnlyCollapsed[group.id] }
      : group
  );
  const stats = summarizeStudioLayerNavigator(displayItems, availableGroups);
  const activeFilterCount = countActiveStudioLayerFilters(filters);
  const filterActive = query.trim().length > 0 || activeFilterCount > 0;
  const results = filterStudioLayerNavigatorItems(displayItems, availableGroups, query, filters);
  const resultIds = [...new Set(results.map((entry) => entry.item.id))];
  const resultIdSet = new Set(resultIds);
  const nodes = buildStudioLayerNavigatorNodes(results, availableGroups, { filterActive, includeEmptyGroups: true });
  const renderWindow = windowStudioLayerNavigatorNodes(nodes, renderLimit);
  const renderedNodes = renderWindow.nodes;
  const hiddenRenderedRowCount = Math.max(0, renderWindow.availableRowCount - renderWindow.renderedRowCount);
  const selectedIdSet = new Set(selectedIds);
  const selectionCount = selectedIdSet.size;
  const outsideSelectionCount = countStudioLayerSelectionOutsideResults(selectedIds, resultIds);
  const batchSelectedIds = [...new Set(filterActive ? selectedIds.filter((id) => resultIdSet.has(id)) : selectedIds)].slice(0, 500);
  const batchSelectedIdSet = new Set(batchSelectedIds);
  const batchSelectedItems = displayItems.filter((item) => batchSelectedIdSet.has(item.id));
  const availableGroupById = new Map(availableGroups.map((group) => [group.id, group]));
  const storeActiveGroupId = useSyncExternalStore(subscribeStudioActiveDrawingGroupId, getStudioActiveDrawingGroupId, () => null);
  const coloredLayers = useSyncExternalStore(subscribeStudioColoredLayers, getStudioColoredLayers, getStudioColoredLayers);
  const rawActiveGroupId = activeGroupId !== undefined ? activeGroupId : storeActiveGroupId;
  const effectiveActiveGroupId = rawActiveGroupId && availableGroupById.has(rawActiveGroupId) ? rawActiveGroupId : null;
  const batchShowIds = batchSelectedItems.filter((item) => !item.groupId || availableGroupById.get(item.groupId)?.hidden !== true).map((item) => item.id);
  const batchUnlockIds = batchSelectedItems.filter((item) => !item.groupId || availableGroupById.get(item.groupId)?.locked !== true).map((item) => item.id);
  const batchShowBlockedCount = batchSelectedIds.length - batchShowIds.length;
  const batchUnlockBlockedCount = batchSelectedIds.length - batchUnlockIds.length;
  const commonSelectedGroup = commonLayerFieldValue(batchSelectedItems.map((item) => item.groupId));
  const selectionContainsGroupedItems = batchSelectedItems.some((item) => item.groupId !== undefined);
  const createGroupUnavailableReason = readOnly
    ? frozenStatus3Text("studio.frozenStatus3.layer.createGroupReadOnly", "읽기 전용 작업공간에서는 그룹을 만들 수 없어요.")
    : groupingDisabled
      ? frozenStatus3Text("studio.frozenStatus3.layer.groupUnsupported", "현재 작업면은 레이어 그룹을 지원하지 않아요.")
      : filterActive
        ? frozenStatus3Text("studio.frozenStatus3.layer.createGroupFilterFirst", "검색·필터를 지운 뒤 그룹을 만들 수 있어요.")
        : selectionContainsGroupedItems
          ? frozenStatus3Text("studio.frozenStatus3.layer.createGroupAlreadyGrouped", "기존 그룹이 포함되어 있어요. 먼저 그룹을 해제해 주세요.")
          : liveSelectionBlocked
            ? (selectionEditGate.reason ?? frozenStatus3Text("studio.frozenStatus3.layer.otherEditingLayer", "다른 참가자가 편집 중인 레이어예요."))
            : undefined;
  const selectLayerFirst = batchSelectedIds.length === 0 ? bt("먼저 레이어를 선택하세요.", "Select a layer first.") : undefined;
  const unavailable = (reason: string | undefined) => (reason ? `, ${bt("사용 불가", "unavailable")}: ${reason}` : "");
  const commonSelectedRole = commonLayerFieldValue(batchSelectedItems.map((item) => item.role));
  const commonSelectedColor = commonLayerFieldValue(batchSelectedItems.map((item) => item.color));

  const batchMergeFallbackNote = computeMergeGroupFallbackNote(batchSelectedItems);
  const effectivelyVisibleItems = displayItems.filter(
    (item) =>
      item.hidden !== true &&
      (!item.groupId || availableGroupById.get(item.groupId)?.hidden !== true)
  );
  const flattenVisibleFallbackNote = computeMergeGroupFallbackNote(effectivelyVisibleItems);
  function mergeDownFallbackNote(itemId: string): string | null {
    const index = displayItems.findIndex((item) => item.id === itemId);
    const below = index < 0 ? undefined : displayItems[index + 1];
    return below ? computeMergeGroupFallbackNote([below, displayItems[index]!]) : null;
  }
  const { effectiveSoloLayerId, effectiveLocalHiddenIds, emptyLayerIds, activeBlendMode } = resolveStudioLayerMaintenanceView({ items: displayItems as readonly LayerMaintenanceItem[], soloLayerId, internalSoloState: soloFallback.solo, internalSoloHiddenIds: soloFallback.hiddenIds, localHiddenIds, hasExternalSolo: Boolean(onToggleLayerSolo), primarySelectedId: batchSelectedIds[0] ?? selectedIds[0] ?? null, previewedBlendMode, blendModeById, localBlendById });
  const effectiveTrashEntries = recentlyDeletedEntries ?? trashLedger.entries;
  const handleToggleSolo = (targetId: string) => onToggleLayerSolo ? onToggleLayerSolo(targetId) : setSoloFallback((prev) => { const next = applyLayerSoloToggle(prev.solo, targetId, displayItems, prev.hiddenIds ?? localHiddenIds); return { solo: next.state, hiddenIds: next.state.soloId ? next.localHiddenIds : null }; });
  const handleDeleteWithTrash = (ids: readonly string[], label?: string) => { const deleted = ids.map((id) => displayItemById.get(id)).filter((item): item is StudioLayerNavigatorItem => Boolean(item)); if (deleted.length > 0 && !recentlyDeletedEntries) setTrashLedger((prev) => recordRecentlyDeletedEntry(prev, { kind: "layer", pageKey, items: deleted, label })); onAction({ type: "delete-items", ids }); };
  const handlePreviewBlend = (mode: string | null) => { setPreviewedBlendMode(mode); onPreviewBlendMode?.(batchSelectedIds, mode); };
  const handleCommitBlend = (mode: string) => { setPreviewedBlendMode(null); if (!onCommitBlendMode && batchSelectedIds.length > 0) setLocalBlendById((prev) => ({ ...prev, ...Object.fromEntries(batchSelectedIds.map((id) => [id, mode])) })); onCommitBlendMode?.(batchSelectedIds, mode); };
  const handleRestoreTrash = (entryId: string) => { const entry = effectiveTrashEntries.find((item) => item.entryId === entryId); if (!entry) return; if (!recentlyDeletedEntries) setTrashLedger((prev) => restoreRecentlyDeletedEntry(prev, entryId).nextLedger); if (onRestoreDeletedEntry) { onRestoreDeletedEntry(entry); return; } onAction({ type: "create-group", seedIds: [], name: entry.label, activateForDrawing: true }); };
  const handlePurgeTrash = (entryId: string) => { if (!recentlyDeletedEntries) setTrashLedger((prev) => purgeRecentlyDeletedEntry(prev, entryId)); onPurgeDeletedEntry?.(entryId); };
  const groupOrderLocked = bt("검색·필터를 지우면 그룹 블록 순서를 바꿀 수 있어요", "Clear the search and filters to reorder groups");
  const flattenHint = bt("표시 중인 레이어를 한 장으로 구워요", "Merges every visible layer into one");
  const flattenPending = pendingMergeKey === "flatten-visible";
  const flattenShortLabel = flattenVisibleFallbackNote ? bt("표시 묶기", "Group visible") : flattenPending ? bt("병합 확정", "Merge now") : bt("표시 병합", "Merge visible");
  const flattenLabel = flattenVisibleFallbackNote
    ? bt("표시 묶기, 병합 보류", "Group visible, not merged")
    : flattenPending
      ? say("표시 레이어 {count}개 병합 확정", "Merge now: {count} visible layers", { count: effectivelyVisibleItems.length })
      : effectivelyVisibleItems.length < 2
        ? bt("표시 레이어 병합, 표시 중인 레이어가 두 개 이상 필요해요", "Merge visible, needs two or more visible layers")
        : say("표시 레이어 {count}개 병합", "Merge visible ({count})", { count: effectivelyVisibleItems.length });
  const mergeWarning = bt("병합하면 원본 레이어를 따로 편집할 수 없어요. 확정 버튼을 한 번 더 눌러 주세요.", "After merging, the original layers can't be edited separately. Press the confirm button once more.");
  const requestMerge = (key: string, action: StudioLayerNavigatorAction, fallbackNote: string | null) => {
    if (!fallbackNote && pendingMergeKey !== key) {
      setPendingMergeKey(key);
      setDragAnnouncement(mergeWarning);
      return;
    }
    setPendingMergeKey(null);
    onAction(action);
    setActionTarget(null);
  };

  const focusTargets: FocusTarget[] = [];
  for (const node of renderedNodes) {
    if (node.kind === "item") {
      focusTargets.push({ key: node.key, kind: "item", entry: node.entry });
      continue;
    }
    focusTargets.push({
      key: node.key,
      kind: "group",
      group: node.group,
      itemIds: node.entries.map((entry) => entry.item.id),
      expanded: node.expanded,
    });
    if (!node.expanded) continue;
    for (const entry of node.renderedEntries ?? node.entries) {
      focusTargets.push({
        key: `${node.key}:item:${entry.item.id}`,
        kind: "item",
        entry,
      });
    }
  }
  const visibleItemIds = focusTargets.flatMap((target) =>
    target.kind === "item" ? [target.entry.item.id] : []
  );
  const renderedItemIdSet = new Set(visibleItemIds);
  const hiddenSelectedItemCount = selectedIds.filter(
    (id) => resultIdSet.has(id) && !renderedItemIdSet.has(id),
  ).length;
  function buildKeyboardRows() {
    return focusTargets.map((target) => ({
      key: target.key,
      label: target.kind === "item" ? target.entry.item.label : target.group.name,
      // Expanded descendants participate through their own displayed rows. Including all of
      // them on the header would select siblings beyond the keyboard range's endpoint.
      itemIds: target.kind === "item" ? [target.entry.item.id] : target.expanded ? [] : target.itemIds,
    }));
  }
  const focusKeySet = new Set(focusTargets.map((target) => target.key));
  const selectedFocusTarget = focusTargets.find(
    (target) => target.kind === "item" && selectedIdSet.has(target.entry.item.id)
  );
  const tabStopKey = focusedKey && focusKeySet.has(focusedKey)
    ? focusedKey
    : (selectedFocusTarget?.key ?? focusTargets[0]?.key ?? null);

  const activeItem = actionTarget?.kind === "item"
    ? displayItems.find((item) => item.id === actionTarget.id) ?? null
    : null;
  const activeGroup = actionTarget?.kind === "group"
    ? availableGroups.find((group) => group.id === actionTarget.id) ?? null
    : null;
  const actionTargetKind = actionTarget?.kind ?? null;
  const actionTargetId = actionTarget?.id ?? null;
  const actionTargetExists =
    actionTargetKind === "batch" || activeItem !== null || activeGroup !== null;
  const activeGroupItemIds = activeGroup
    ? displayItems.filter((item) => item.groupId === activeGroup.id).map((item) => item.id)
    : [];
  const activeGroupAllSelected =
    activeGroupItemIds.length > 0 &&
    activeGroupItemIds.every((id) => selectedIdSet.has(id));
  const activeItemGroup = activeItem?.groupId
    ? (availableGroups.find((group) => group.id === activeItem.groupId) ?? null)
    : null;
  const activeItemHiddenByGroup = activeItemGroup?.hidden === true && activeItem?.hidden !== true;
  const activeItemLockedByGroup = activeItemGroup?.locked === true && activeItem?.locked !== true;
  const activeItemEffectivelyLocked = activeItem?.locked === true || activeItemGroup?.locked === true;
  const activeItemLocallyHidden = activeItem ? effectiveLocalHiddenIds.has(activeItem.id) : false;
  const activeItemMergeDownFallbackNote = activeItem ? mergeDownFallbackNote(activeItem.id) : null;

  useEffect(() => {
    void pageKey;
    keyboardRangeRef.current = null;
    typeaheadRef.current = null;
    setSelectionAnchorId(null);
    setFocusedKey(null);
    setRenameTarget(null);
    setActionTarget(null);
    setFilterOpen(false);
    setMobileMultiSelect(false);
    setReadOnlyCollapsed({});
    dragPayloadRef.current = null;
    dropIntentRef.current = null;
    setDraggingLabel(null);
    setDragAnnouncement("");
    setDropIntent(null);
    setRenderLimit(STUDIO_LAYER_NAVIGATOR_INITIAL_RENDER_LIMIT);
    actionFallbackKeyRef.current = null;
  }, [pageKey]);

  useEffect(() => {
    setRenderLimit(STUDIO_LAYER_NAVIGATOR_INITIAL_RENDER_LIMIT);
  }, [filters.color, filters.flags, filters.kind, filters.lock, filters.role, filters.smart, filters.visibility, query]);

  useEffect(() => {
    if (!filterOpen && !actionTarget) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (
        filterOpen &&
        !filterPanelRef.current?.contains(target) &&
        !filterTriggerRef.current?.contains(target)
      ) {
        setFilterOpen(false);
      }
      if (
        actionTarget &&
        !actionPopoverRef.current?.contains(target) &&
        !actionTriggerRef.current?.contains(target)
      ) {
        setActionTarget(null);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || renameTarget) return;
      if (actionTarget) {
        event.preventDefault();
        event.stopPropagation();
        setActionTarget(null);
        actionTriggerRef.current?.focus();
      } else if (filterOpen) {
        event.preventDefault();
        event.stopPropagation();
        setFilterOpen(false);
        filterTriggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [actionTarget, filterOpen, renameTarget]);

  useEffect(() => {
    if (!filterOpen) return;
    globalThis.requestAnimationFrame?.(() => filterPanelRef.current?.focus());
  }, [filterOpen]);

  useEffect(() => {
    if (!actionTargetKind) return;
    if (actionTargetExists) {
      globalThis.requestAnimationFrame?.(() => actionPopoverRef.current?.focus());
      return;
    }
    const fallbackKey = actionFallbackKeyRef.current;
    setActionTarget(null);
    globalThis.requestAnimationFrame?.(() => {
      const fallback = fallbackKey ? rowRefs.current.get(fallbackKey) : null;
      if (fallback) {
        setFocusedKey(fallbackKey);
        fallback.focus();
      } else focusTopStudioLayerRow(rowRefs.current);
    });
  }, [
    actionTargetId,
    actionTargetKind,
    actionTargetExists,
  ]);

  function applyItemSelection(targetId: string, mode: StudioLayerSelectionMode) {
    keyboardRangeRef.current = null;
    typeaheadRef.current = null;
    const next = reduceStudioLayerSelection({
      orderedVisibleIds: visibleItemIds,
      currentIds: selectedIds,
      anchorId: selectionAnchorId,
      targetId,
      mode,
      maximum: 500,
    });
    setSelectionAnchorId(next.anchorId);
    onSelectionChange(next.selectedIds);
  }

  function selectGroupItems(itemIds: readonly string[]) {
    keyboardRangeRef.current = null;
    typeaheadRef.current = null;
    if (itemIds.length === 0) return;
    const allSelected = itemIds.every((id) => selectedIdSet.has(id));
    if (allSelected) {
      const groupSet = new Set(itemIds);
      onSelectionChange([...new Set(selectedIds)].filter((id) => !groupSet.has(id)));
      return;
    }
    onSelectionChange([...new Set([...selectedIds, ...itemIds])].slice(0, 500));
    setSelectionAnchorId(itemIds[0] ?? null);
  }

  function replaceWithGroupItems(itemIds: readonly string[]) {
    keyboardRangeRef.current = null;
    typeaheadRef.current = null;
    if (itemIds.length === 0) return;
    onSelectionChange([...new Set(itemIds)].slice(0, 500));
    setSelectionAnchorId(itemIds[0] ?? null);
  }

  function pickDrawingLayer(group: LayerGroup) {
    keyboardRangeRef.current = typeaheadRef.current = null;
    if (!mutationDisabled) onAction({ type: "activate-group", groupId: group.id });
    onSelectionChange([], { keepTool: true });
    setSelectionAnchorId(null);
  }

  function focusRow(key: string) {
    setFocusedKey(key);
    rowRefs.current.get(key)?.focus();
  }

  function extendKeyboardSelection(currentKey: string, targetKey: string, additive: boolean) {
    const stored = keyboardRangeRef.current;
    const anchorKey = stored && focusKeySet.has(stored.anchorKey)
      ? stored.anchorKey
      : focusTargets.find((target) => target.kind === "item" && target.entry.item.id === selectionAnchorId)?.key
        ?? currentKey;
    const baselineIds = stored && stored.additive === additive ? stored.baselineIds : selectedIds;
    keyboardRangeRef.current = { anchorKey, baselineIds, additive };
    onSelectionChange(selectStudioLayerKeyboardRange({ rows: buildKeyboardRows(), anchorKey, targetKey, selectedIds, baselineIds, additive }));
  }

  function moveRowFocus(
    currentKey: string,
    key: "ArrowUp" | "ArrowDown" | "Home" | "End",
    extend: boolean,
    additive: boolean,
  ) {
    if (focusTargets.length === 0) return;
    const currentIndex = Math.max(0, focusTargets.findIndex((target) => target.key === currentKey));
    const nextIndex = key === "ArrowUp"
      ? Math.max(0, currentIndex - 1)
      : key === "ArrowDown"
        ? Math.min(focusTargets.length - 1, currentIndex + 1)
        : key === "Home"
          ? 0
          : focusTargets.length - 1;
    const next = focusTargets[nextIndex];
    if (next) {
      if (extend) extendKeyboardSelection(currentKey, next.key, additive);
      else keyboardRangeRef.current = null;
      focusRow(next.key);
    }
  }

  function beginRename(kind: RenameTarget["kind"], id: string, value: string) {
    if (readOnly) return;
    setRenameTarget({ kind, id, value });
    setActionTarget(null);
    globalThis.requestAnimationFrame?.(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
  }

  function commitRename(fromBlur = false): boolean {
    if (!renameTarget) return true;
    const value = renameTarget.value.trim();
    if (!value) {
      setDragAnnouncement(bt("이름을 입력해 주세요. 비워 두면 원래 이름을 유지해요.", "Type a name. If you leave it empty, the old name stays."));
      if (!fromBlur) return false;
      setRenameTarget(null);
      return true;
    }
    onAction(
      renameTarget.kind === "item"
        ? { type: "rename-item", id: renameTarget.id, name: value }
        : { type: "rename-group", groupId: renameTarget.id, name: value }
    );
    setRenameTarget(null);
    return true;
  }

  function cancelRename(focusKey?: string) {
    setRenameTarget(null);
    if (focusKey) globalThis.requestAnimationFrame?.(() => focusRow(focusKey));
  }

  function handleRenameKeyDown(event: ReactKeyboardEvent<HTMLInputElement>, focusKey: string) {
    event.stopPropagation();
    if (event.nativeEvent.isComposing || event.key === "Process") return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (commitRename()) globalThis.requestAnimationFrame?.(() => focusRow(focusKey));
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancelRename(focusKey);
    }
  }

  function setGroupCollapsed(groupId: string, collapsed: boolean) {
    if (filterActive) return;
    if (readOnly) {
      setReadOnlyCollapsed((current) => ({ ...current, [groupId]: collapsed }));
      return;
    }
    onAction({ type: "set-group-flag", groupId, flag: "collapsed", value: collapsed });
  }

  function actionFallbackForKey(key: string): string | null {
    const index = focusTargets.findIndex((target) => target.key === key);
    if (index < 0) return null;
    return focusTargets[index + 1]?.key ?? focusTargets[index - 1]?.key ?? null;
  }

  function openActionTarget(trigger: HTMLElement, target: ActionTarget, focusKey?: string) {
    actionTriggerRef.current = trigger;
    actionFallbackKeyRef.current = focusKey ? actionFallbackForKey(focusKey) : null;
    setFilterOpen(false);
    setActionTarget((current) =>
      current?.kind === target.kind && current.id === target.id ? null : target
    );
  }

  /** 키보드(⌘[ ]·Alt+↑↓)·행 메뉴 공용 재정렬. 순서가 바뀔 때만 '이동했어요'를 낭독. "item"=메뉴 한 항목(move-item, 그룹 자식은 그룹 안 한 칸). */
  function reorderLayerTargets(reorderIds: readonly string[], reorderDirection: LayerItemReorderDirection, animate: boolean, mode: "item" | "selection" = "selection") {
    if (filterActive) {
      setDragAnnouncement(frozenStatus3Text("studio.frozenStatus3.layer.reorderFilterFirst", "검색·필터를 지운 뒤 레이어 순서를 바꿀 수 있어요."));
      return;
    }
    const reorderGate = studioLiveSelectionEditGate({ selectedIds: reorderIds, ownershipByItemId: liveOwnershipByItemId }, bt);
    if (readOnly || reorderGate.allowed === false || reorderIds.length === 0) {
      setDragAnnouncement(reorderGate.reason ?? frozenStatus3Text("studio.frozenStatus3.layer.reorderFallback", "현재 상태에서는 레이어 순서를 바꿀 수 없어요."));
      return;
    }
    const edgeMessage = studioLayerReorderBlockedMessage(displayItems, reorderIds, reorderDirection, mode);
    if (edgeMessage && animate) return void setDragAnnouncement(edgeMessage); // 메뉴(animate)는 멈추고, 키보드는 기존대로 보내되 사실만 낭독
    if (animate) reorderMotion.capture();
    onAction(mode === "item" ? { type: "move-item", id: reorderIds[0]!, direction: reorderDirection === "forward" ? "up" : "down" } : { type: "reorder-items", ids: [...reorderIds], direction: reorderDirection });
    const moved = { count: reorderIds.length, direction: studioLayerOrderDirectionLabel(reorderDirection) };
    setDragAnnouncement(edgeMessage ?? (moved.count === 1 ? say("{count}개 레이어를 {direction} 이동했어요.", "Moved the layer {direction}.", moved) : frozenStatus3Text("studio.frozenStatus3.layer.reorderMoved", moved, "{count}개 레이어를 {direction} 이동했어요.")));
  }

  function handleTreeItemKeyDown(event: ReactKeyboardEvent<HTMLElement>, target: FocusTarget) {
    if (event.target !== event.currentTarget) return;
    const tag = event.target instanceof HTMLElement ? event.target.tagName : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
    if (event.nativeEvent.isComposing || event.key === "Process") return;
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      (event.code === "KeyG" || event.key.toLocaleLowerCase() === "g") &&
      // 묶기 키를 옮겼으면 그 키는 편집기가 받는다. 묶기 풀기(⇧)는 바꿀 수 없는 키다.
      (event.shiftKey || currentStudioShortcut("layer.group", "⌘G") === "⌘G")
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (mutationDisabled || groupingDisabled || filterActive
        || (!event.shiftKey && createGroupUnavailableReason !== undefined)) {
        setDragAnnouncement(readOnly
          ? frozenStatus3Text("studio.frozenStatus3.layer.changeGroupReadOnly", "읽기 전용 작업공간에서는 그룹을 바꿀 수 없어요.")
          : groupingDisabled
            ? frozenStatus3Text("studio.frozenStatus3.layer.groupUnsupported", "현재 작업면은 레이어 그룹을 지원하지 않아요.")
            : filterActive
              ? frozenStatus3Text("studio.frozenStatus3.layer.createGroupFilterFirst", "검색·필터를 지운 뒤 그룹을 만들 수 있어요.")
              : selectionEditGate.reason ?? createGroupUnavailableReason ?? frozenStatus3Text("studio.frozenStatus3.layer.changeGroupFallback", "현재 선택의 그룹을 바꿀 수 없어요."));
        return;
      }
      onAction({
        type: event.shiftKey ? "ungroup-selection" : "group-selection",
      }); keepStudioLayerRowFocus(rowRefs.current);
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "a") {
      event.preventDefault();
      event.stopPropagation();
      onSelectionChange(resultIds.slice(0, 500));
      setSelectionAnchorId(resultIds[0] ?? null);
      keyboardRangeRef.current = null;
      return;
    }
    if (isStudioLayerClipToggleShortcut(event)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || target.kind !== "item") return;
      const item = target.entry.item;
      const clipGate = studioLiveSelectionEditGate({ selectedIds: [item.id], ownershipByItemId: liveOwnershipByItemId }, bt);
      if (readOnly || target.entry.effectivelyLocked || clipGate.allowed === false || (!item.clipBelow && (item.type === "frame" || item.zIndex <= 0))) {
        setDragAnnouncement(clipGate.reason ?? (item.zIndex <= 0 ? bt("맨 아래 레이어에는 클리핑 마스크를 적용할 수 없어요.", "The bottom layer can't have a clipping mask.") : bt("이 레이어의 클리핑 마스크를 바꿀 수 없어요.", "This layer's clipping mask can't be changed.")));
        return;
      }
      const nextClip = item.clipBelow !== true;
      onAction({ type: "set-item-flag", id: item.id, flag: "clipBelow", value: nextClip });
      setDragAnnouncement(nextClip ? say("{name} 아래 레이어에 맞춰 넣기를 켰어요.", "Clipped {name} to the layer below.", { name: item.label }) : say("{name} 아래 레이어에 맞춰 넣기를 해제했어요.", "Stopped clipping {name}.", { name: item.label }));
      return;
    }
    const reorderDirection = studioLayerOrderShortcutDirection(event);
    if (reorderDirection) {
      event.preventDefault();
      event.stopPropagation();
      reorderLayerTargets(target.kind === "group" ? target.itemIds : selectedIdSet.has(target.entry.item.id) ? selectedIds : [target.entry.item.id], reorderDirection, false);
      return;
    }
    if ((event.shiftKey && event.key === "F10") || event.key === "ContextMenu") {
      event.preventDefault();
      event.stopPropagation();
      openActionTarget(
        event.currentTarget,
        target.kind === "item"
          ? { kind: "item", id: target.entry.item.id }
          : { kind: "group", id: target.group.id },
        target.key
      );
      return;
    }
    if (
      event.key === "ArrowUp" ||
      event.key === "ArrowDown" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      event.preventDefault();
      event.stopPropagation();
      typeaheadRef.current = null;
      moveRowFocus(target.key, event.key, event.shiftKey, event.metaKey || event.ctrlKey);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      typeaheadRef.current = null;
      keyboardRangeRef.current = null;
      if (target.kind === "group") {
        if (target.itemIds.length === 0) return;
        const expanded = target.expanded;
        if (event.key === "ArrowRight") {
          if (!expanded) setGroupCollapsed(target.group.id, false);
          else {
            const index = focusTargets.findIndex((candidate) => candidate.key === target.key);
            const child = focusTargets[index + 1];
            if (child?.kind === "item") focusRow(child.key);
          }
        } else if (expanded) {
          setGroupCollapsed(target.group.id, true);
        }
      } else if (event.key === "ArrowLeft") {
        const marker = target.key.indexOf(":item:");
        if (marker > 0) focusRow(target.key.slice(0, marker));
      }
      return;
    }
    if (event.key === "F2") {
      event.preventDefault();
      event.stopPropagation();
      if (target.kind === "item") beginRename("item", target.entry.item.id, target.entry.item.label);
      else beginRename("group", target.group.id, target.group.name);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (drawingToolActive && target.kind === "group") pickDrawingLayer(target.group);
      else if (target.kind === "item") applyItemSelection(target.entry.item.id, "replace");
      else if (target.itemIds.length > 0) setGroupCollapsed(target.group.id, target.expanded);
      return;
    }
    if (event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) {
        extendKeyboardSelection(target.key, target.key, event.metaKey || event.ctrlKey);
        return;
      }
      if (target.kind === "item") applyItemSelection(target.entry.item.id, "toggle");
      else if (drawingToolActive && !event.metaKey && !event.ctrlKey) pickDrawingLayer(target.group);
      else selectGroupItems(target.itemIds);
      return;
    }
    if (!event.metaKey && !event.ctrlKey && !event.altKey && /^[\p{L}\p{N}]$/u.test(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      keyboardRangeRef.current = null;
      const match = findStudioLayerTypeahead({
        rows: buildKeyboardRows(), currentKey: target.key, key: event.key,
        previous: typeaheadRef.current, now: event.timeStamp,
      });
      typeaheadRef.current = match.state;
      if (match.key) focusRow(match.key);
    }
  }

  function openActionMenu(event: ReactMouseEvent<HTMLButtonElement>, target: ActionTarget) {
    event.stopPropagation();
    const row = event.currentTarget.closest<HTMLElement>("[role='treeitem']");
    const focusKey = row
      ? [...rowRefs.current.entries()].find(([, element]) => element === row)?.[0]
      : undefined;
    openActionTarget(event.currentTarget, target, focusKey);
  }

  function resetFilters() {
    setQuery("");
    setFilters({ ...DEFAULT_STUDIO_LAYER_NAVIGATOR_FILTERS, flags: [] });
  }

  function setSelectedRole(value: string, ids = selectedIds) {
    if (value === "__mixed__") return;
    onAction({
      type: "set-items-role",
      ids: [...ids],
      role: value === "" ? undefined : (value as StudioLayerRole),
    });
  }

  function setSelectedColor(value: string, ids = selectedIds) {
    if (value === "__mixed__") return;
    onAction({
      type: "set-items-color",
      ids: [...ids],
      color: value === "" ? undefined : (value as StudioLayerColor),
    });
  }

  function setSelectedGroup(value: string, ids = selectedIds) {
    if (value === "__mixed__") return;
    onAction({
      type: "assign-items-to-group",
      ids: [...ids],
      groupId: value || undefined,
    });
  }


  function dragSelectOnDrop(select: () => void) { dragSelectOnDropRef.current = select; }
  function updateLayerDropIntent(next: StudioLayerDropIntent | null) {
    dropIntentRef.current = next;
    setDropIntent((current) => (studioLayerDropIntentEqual(current, next) ? current : next));
  }

  function finishLayerDrag() {
    dragPayloadRef.current = dragSelectOnDropRef.current = null;
    reorderMotion.settle();
    setDraggingLabel(null);
    updateLayerDropIntent(null);
  }

  function seedNativeLayerDrag(
    event: ReactDragEvent<HTMLElement>,
    payload: StudioLayerDragPayload
  ) {
    dragPayloadRef.current = payload;
    reorderMotion.lift(payload.ids);
    setDraggingLabel(payload.label);
    updateLayerDropIntent(null);
    event.dataTransfer.effectAllowed = "move";
    try {
      event.dataTransfer.setData("application/x-toonstudio-layer", JSON.stringify(payload.ids));
      event.dataTransfer.setData("text/plain", payload.label);
    } catch {
      // Some embedded WebViews restrict custom data types; the in-memory payload remains canonical.
    }
  }

  function beginItemLayerDrag(
    event: ReactDragEvent<HTMLElement>,
    itemId: string
  ) {
    const item = displayItemById.get(itemId);
    if (!item || filterActive || readOnly) {
      event.preventDefault();
      return;
    }
    const ids = selectedIdSet.has(itemId)
      ? [...new Set(selectedIds)].filter((id) => displayItemById.has(id)).slice(0, 500)
      : [itemId];
    if (ids.length === 0) {
      event.preventDefault();
      return;
    }
    const gate = studioLiveSelectionEditGate({
      selectedIds: ids,
      ownershipByItemId: liveOwnershipByItemId,
    }, bt);
    if (gate.allowed === false) {
      event.preventDefault();
      setDragAnnouncement(gate.reason ?? frozenStatus3Text("studio.frozenStatus3.layer.otherEditingLayer", "다른 참가자가 편집 중인 레이어예요."));
      return;
    }
    // 선택은 놓은 뒤에 바꾼다: 끌기 시작에 선택하면 행·일괄 막대가 커져 목록이 포인터 아래에서 밀려난다.
    if (!selectedIdSet.has(itemId)) dragSelectOnDrop(() => { onSelectionChange(ids); setSelectionAnchorId(itemId); });
    seedNativeLayerDrag(event, {
      kind: "items",
      ids,
      sourceGroupId: studioLayerDragSourceGroup(displayItems, ids),
      label: ids.length > 1 ? say("선택 레이어 {count}개", "{count} selected layers", { count: ids.length }) : item.label,
    });
  }

  function beginGroupLayerDrag(
    event: ReactDragEvent<HTMLElement>,
    groupId: string,
    groupName: string,
    itemIds: readonly string[]
  ) {
    if (filterActive || readOnly || itemIds.length === 0) {
      event.preventDefault();
      return;
    }
    const gate = studioLiveSelectionEditGate({
      selectedIds: itemIds,
      ownershipByItemId: liveOwnershipByItemId,
    }, bt);
    if (gate.allowed === false) {
      event.preventDefault();
      setDragAnnouncement(gate.reason ?? frozenStatus3Text("studio.frozenStatus3.layer.otherEditingGroup", "다른 참가자가 편집 중인 그룹이에요."));
      return;
    }
    const deferGroupSelection = !itemIds.every((id) => selectedIdSet.has(id));
    seedNativeLayerDrag(event, {
      kind: "group",
      ids: [...itemIds],
      groupId,
      sourceGroupId: groupId,
      label: say("{name} 그룹 · {count}개", "group {name} ({count})", { name: groupName, count: itemIds.length }),
    });
    if (deferGroupSelection) dragSelectOnDrop(() => replaceWithGroupItems(itemIds));
  }

  function updateItemLayerDrop(
    event: ReactDragEvent<HTMLElement>,
    itemId: string,
    targetKey: string
  ) {
    const payload = dragPayloadRef.current;
    const item = displayItemById.get(itemId);
    if (!payload || !item || filterActive || readOnly) {
      updateLayerDropIntent(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const intent = resolveStudioLayerItemDropIntent({
      payload,
      targetKey,
      targetId: itemId,
      targetGroupId: item.groupId ?? null,
      side: studioLayerDropSideFromPointer(event.clientY, rect.top, rect.height),
      relativeY: (event.clientY - rect.top) / Math.max(1, rect.height),
      canClipToTarget: item.type !== "frame",
    });
    if (!intent) {
      event.dataTransfer.dropEffect = "none";
      updateLayerDropIntent(null);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    updateLayerDropIntent(intent);
  }

  function updateGroupLayerDrop(event: ReactDragEvent<HTMLElement>, groupId: string, targetKey: string, itemIds: readonly string[]) {
    const payload = dragPayloadRef.current;
    if (!payload || filterActive || readOnly) { updateLayerDropIntent(null); return; }
    const rect = event.currentTarget.getBoundingClientRect();
    const intent = resolveStudioLayerGroupDropIntent({ payload, targetKey, targetGroupId: groupId, targetId: itemIds[0] ?? null, relativeY: (event.clientY - rect.top) / Math.max(1, rect.height) });
    if (!intent) { event.dataTransfer.dropEffect = "none"; updateLayerDropIntent(null); return; }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    updateLayerDropIntent(intent);
  }

  function leaveLayerDropTarget(event: ReactDragEvent<HTMLElement>, targetKey: string) {
    const related = event.relatedTarget;
    if (related instanceof Node && event.currentTarget.contains(related)) return;
    if (dropIntentRef.current?.targetKey === targetKey) updateLayerDropIntent(null);
  }

  function commitLayerDrop(event: ReactDragEvent<HTMLElement>) {
    const payload = dragPayloadRef.current;
    const intent = dropIntentRef.current;
    if (!payload || !intent) {
      finishLayerDrag();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    reorderMotion.capture();
    if (!drawingToolActive) dragSelectOnDropRef.current?.(); // 펜을 든 채 끌면 차례만 바꾸고 도구·대상·선택은 그대로 둔다.
    if (intent.kind === "into-group") {
      onAction({ type: "assign-items-to-group", ids: [...payload.ids], groupId: intent.groupId });
      setDragAnnouncement(frozenStatus3Text("studio.frozenStatus3.layer.movedIntoGroup", { label: payload.label }, "{label}를 그룹 안으로 이동했어요."));
    } else if (intent.kind === "clip-to-target") {
      onAction({ type: "clip-items-to-target", ids: [...payload.ids], targetId: intent.targetId, targetGroupId: intent.targetGroupId });
      const targetLabel = displayItemById.get(intent.targetId)?.label ?? bt("대상 레이어", "the target layer");
      setDragAnnouncement(say("{name}을(를) {target}에 클리핑 마스크로 연결했어요.", "Clipped {name} to {target}.", { name: payload.label, target: targetLabel }));
    } else if (intent.mode === "within-group" || intent.mode === "into-group") {
      onAction({
        type: "drop-items",
        ids: [...payload.ids],
        targetId: intent.targetId,
        side: intent.side,
        mode: intent.mode,
        groupId: intent.groupId,
      });
      setDragAnnouncement(frozenStatus3Text("studio.frozenStatus3.layer.reorderedInGroup", { label: payload.label }, "{label}의 그룹 내 순서를 변경했어요."));
    } else {
      onAction({
        type: "drop-items",
        ids: [...payload.ids],
        targetId: intent.targetId,
        side: intent.side,
        mode: intent.mode,
      });
      setDragAnnouncement(intent.mode === "to-root" ? say("{name}을(를) 그룹 밖으로 이동했어요.", "Moved {name} out of the group.", { name: payload.label }) : say("{name}의 레이어 순서를 변경했어요.", "Changed the layer order of {name}.", { name: payload.label }));
    }
    finishLayerDrag();
  }

  // 터치 길게 눌러 끌기도 마우스와 같은 드래그 경로(시작 → 놓일 자리 → 놓기)를 탄다.
  const reorderMotion = useStudioLayerRowReorderMotion(rowRefs, {
    enabled: !readOnly && !filterActive && renameTarget === null,
    begin: (key, event) => { const t = focusTargets.find((c) => c.key === key); if (t?.kind === "item") beginItemLayerDrag(event, t.entry.item.id); else if (t) beginGroupLayerDrag(event, t.group.id, t.group.name, t.itemIds); else event.preventDefault(); },
    over: (key, event) => { const t = focusTargets.find((c) => c.key === key); if (t?.kind === "item") updateItemLayerDrop(event, t.entry.item.id, key); else if (t) updateGroupLayerDrop(event, t.group.id, key, t.itemIds); },
    drop: commitLayerDrop,
    cancel: finishLayerDrag,
  });
  // 행 memo 를 깨지 않는 identity-stable 이벤트 브리지 — 이벤트 시점에 최신 클로저를 읽는다.
  const rowHandlers = useStudioStableHandlers<LayerNavigatorRowHandlers>({
    onRowFocus: (key) => setFocusedKey(key),
    onRowKeyDown: (event, key) => {
      const target = focusTargets.find((candidate) => candidate.key === key);
      if (target) handleTreeItemKeyDown(event, target);
    },
    onRowClick: (event, itemId) => {
      if (isLayerRowControlTarget(event.target)) return;
      if (event.altKey) { handleToggleSolo(itemId); return; }
      applyItemSelection(itemId, layerSelectionModeFromPointer(event, mobileMultiSelect));
    },
    onRowDoubleClick: (event, itemId, label) => {
      if (isLayerRowControlTarget(event.target)) return;
      beginRename("item", itemId, label);
    },
    onToggleItemHidden: (itemId, hidden) => { onAction({ type: "set-items-hidden", ids: [itemId], hidden }); },
    onToggleItemLocked: (itemId, locked) => { onAction({ type: "set-items-locked", ids: [itemId], locked }); },
    onSetItemOpacity: (itemId, opacity) => { onAction({ type: "set-items-opacity", ids: [itemId], opacity }); },
    onPreviewItemOpacity: (itemId, opacity) => { onAction({ type: "set-items-opacity", ids: [itemId], opacity, live: true }); },
    onToggleItemClipBelow: (itemId, value) => { onAction({ type: "set-item-flag", id: itemId, flag: "clipBelow", value }); },
    onToggleItemAlphaLock: (itemId, value) => { onAction({ type: "set-item-flag", id: itemId, flag: "alphaLocked", value }); },
    onToggleItemReference: (itemId, value) => { onAction({ type: "set-item-flag", id: itemId, flag: "fillReference", value }); },
    onToggleItemLayerColorTint: (itemId, on) => colorStudioLayerRows(selectedIdSet.has(itemId) ? selectedIds : [itemId], on, items),
    onToggleItemMultiSelect: (itemId) => { applyItemSelection(itemId, "toggle"); },
    onPinchMergeItem: (itemId) => {
      if (selectedIds.length >= 2 && selectedIdSet.has(itemId)) onAction({ type: "merge-selected", ids: selectedIds });
      else onAction({ type: "merge-down", id: itemId });
    },
    onOpenItemActionMenu: (event, itemId) => { openActionMenu(event, { kind: "item", id: itemId }); },
    onItemDragStart: (event, itemId) => beginItemLayerDrag(event, itemId),
    onItemDragEnd: finishLayerDrag,
    onItemDragOver: (event, itemId, key) => updateItemLayerDrop(event, itemId, key),
    onItemDragLeave: (event, key) => leaveLayerDropTarget(event, key),
    onItemDrop: commitLayerDrop,
    registerRowRef: (key, node) => {
      if (node) rowRefs.current.set(key, node);
      else rowRefs.current.delete(key);
    },
  });

  function renderRenameInput(target: RenameTarget, focusKey: string) {
    return (
      <input
        ref={renameInputRef}
        value={target.value}
        maxLength={160}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => setRenameTarget({ ...target, value: event.target.value })}
        onKeyDown={(event) => handleRenameKeyDown(event, focusKey)}
        onBlur={() => commitRename(true)}
        className={cn(
          "min-h-11 min-w-0 flex-1 rounded-md border border-accent bg-card px-2.5 text-base font-semibold text-fg sm:text-xs",
          focusRing
        )}
        aria-label={target.kind === "item" ? bt("레이어 이름 편집, 최대 160자", "Layer name, up to 160 characters") : bt("그룹 이름 편집, 최대 160자", "Group name, up to 160 characters")}
        data-studio-escape-scope="true"
      />
    );
  }

  function renderItemRow(entry: StudioLayerNavigatorResult, key: string, level: number) {
    const item = entry.item;
    const editing = renameTarget?.kind === "item" && renameTarget.id === item.id;
    const liveOwnership = liveOwnershipByItemId.get(item.id) ?? null;
    const rowDragIds = selectedIdSet.has(item.id) ? selectedIds : [item.id];
    const rowDragGate = studioLiveSelectionEditGate({
      selectedIds: rowDragIds,
      ownershipByItemId: liveOwnershipByItemId,
    });
    const rowDropSide = dropIntent?.kind === "around" && dropIntent.targetKey === key ? dropIntent.side : null;
    const rowDropClipTarget = dropIntent?.kind === "clip-to-target" && dropIntent.targetKey === key;
    return (
      <LayerNavigatorItemRow
        key={key}
        rowKey={key}
        item={item}
        level={level}
        kind={entry.kind}
        groupName={entry.group?.name ?? null}
        effectivelyHidden={entry.effectivelyHidden}
        locallyHidden={effectiveLocalHiddenIds.has(item.id)}
        effectivelyLocked={entry.effectivelyLocked}
        statusLabel={itemStatusLabel(entry, bt)}
        selected={selectedIdSet.has(item.id)}
        current={selectionCount === 1 && selectedIdSet.has(item.id)}
        selectionCount={selectionCount}
        tabStop={tabStopKey === key}
        renameInput={editing && renameTarget ? renderRenameInput(renameTarget, key) : null}
        mobileMultiSelect={mobileMultiSelect}
        readOnly={readOnly}
        hiddenByGroup={entry.group?.hidden === true && item.hidden !== true}
        lockedByGroup={entry.group?.locked === true && item.locked !== true}
        actionOpen={actionTarget?.kind === "item" && actionTarget.id === item.id}
        actionPopoverId={actionPopoverId}
        stableHandlers={rowHandlers}
        expressionColor={isStudioLayerColored(coloredLayers, item) && item.canShowColor !== false ? STUDIO_LAYER_VIEW_COLOR_SETTINGS : undefined}
        liveOwnership={liveOwnership}
        dragEnabled={!editing && !filterActive && !readOnly && rowDragGate.allowed !== false}
        dropSide={rowDropSide}
        dropClipTarget={rowDropClipTarget}
        dragHelpId={dragHelpId}
      />
    );
  }

  return (
    <section
      className="relative flex min-h-full flex-col rounded-xl border border-line bg-panel/50 shadow-[inset_0_1px_0_oklch(0.95_0.01_85/0.03)]"
      aria-label={bt("전문 레이어 내비게이터", "Layer navigator")}
      data-page-key={pageKey}
      data-studio-shortcut-boundary="true"
      data-studio-layer-dragging={draggingLabel ? "true" : "false"}
      data-studio-layer-rendered-count={renderWindow.renderedItemCount}
      data-studio-layer-available-count={renderWindow.availableItemCount}
      data-studio-layer-rendered-row-count={renderWindow.renderedRowCount}
      data-studio-layer-available-row-count={renderWindow.availableRowCount}
    >
      {/* The icon-only merge doors keep a stable accessible name; the caveat rides along as a
          description so a screen-reader user hears "그룹으로 묶인다" before activating them. */}
      {batchMergeFallbackNote ? (
        <span id={mergeFallbackNoteId} className="sr-only">{batchMergeFallbackNote}</span>
      ) : null}
      {flattenVisibleFallbackNote ? (
        <span id={flattenFallbackNoteId} className="sr-only">{flattenVisibleFallbackNote}</span>
      ) : null}
      {activeItemMergeDownFallbackNote ? (
        <span id={mergeDownFallbackNoteId} className="sr-only">{activeItemMergeDownFallbackNote}</span>
      ) : null}
      {/* 패널 폭(도킹·분리·모바일 시트)에 맞춰 버튼 라벨을 접는다. 뷰포트 폭으로는 좁은 도킹 패널을 알 수 없다. */}
      <div data-studio-layer-list-header="true" className="@container border-b border-line/70 bg-panel/70 p-2.5">
        <div className="flex items-center gap-2" data-studio-layer-list-summary>
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent ring-1 ring-accent/15" aria-hidden>
            <Layers3 size={16} />
          </span>
          <div className="min-w-0 flex-1" data-studio-layer-list-stats={filterActive || filterOpen || mobileMultiSelect || selectionCount > 1 ? "active" : "idle"}>
            <div className="flex items-baseline gap-x-1.5">
              <h3 className="shrink-0 whitespace-nowrap text-xs font-bold tracking-tight text-fg">
                {bt("레이어", "Layers")} {stats.total.toLocaleString("ko-KR")}
              </h3>
              <span id={resultStatusId} role="status" aria-live="polite" className="min-w-0 truncate rounded-full bg-raised px-1.5 py-0.5 text-xs font-semibold tabular-nums text-fg-3">
                {selectionCount > 0 ? <><span className={filterActive ? undefined : "sr-only"}>{bt("결과", "Results")} {results.length.toLocaleString("ko-KR")} · </span>{bt("선택", "Selected")} {selectionCount.toLocaleString("ko-KR")}</> : <>{bt("결과", "Results")} {results.length.toLocaleString("ko-KR")}</>}
              </span>
            </div>
            <p className="truncate text-xs text-fg-3 lg:text-xs">
              {bt("표시", "Shown")} {stats.visible.toLocaleString("ko-KR")} · {bt("숨김", "Hidden")} {stats.hidden.toLocaleString("ko-KR")} · {bt("잠금", "Locked")} {stats.locked.toLocaleString("ko-KR")}
              {outsideSelectionCount > 0 ? ` · ${say("선택 {count}개는 필터 밖", "{count} selected outside the filter", { count: outsideSelectionCount.toLocaleString("ko-KR") })}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileMultiSelect((current) => !current)}
            aria-pressed={mobileMultiSelect}
            aria-label={bt("다중 선택", "Multi-select")}
            className={cn(compactControl, "min-w-11 shrink-0", mobileMultiSelect && "border-accent bg-accent-soft text-accent")}
            title={bt("터치에서도 여러 레이어를 선택할 수 있어요", "Select several layers, even by touch")}
          >
            <ListChecks size={13} aria-hidden />
            <span className="hidden @xs:inline" aria-hidden>{bt("다중 선택", "Multi-select")}</span>
          </button>
          <button
            type="button"
            onClick={() => { onAction({ type: "create-group", seedIds: [...selectedIds] }); keepStudioLayerRowFocus(rowRefs.current); }}
            disabled={createGroupUnavailableReason !== undefined}
            className={cn(compactControl, "min-w-11 shrink-0")}
            aria-label={`${bt("새 레이어 그룹", "New layer group")}${unavailable(createGroupUnavailableReason)}`}
            title={createGroupUnavailableReason ?? bt("선택 레이어로 새 그룹 만들기", "Make a new group from the selected layers")}
          >
            <FolderPlus size={13} aria-hidden />
            <span className="hidden @xs:inline" aria-hidden>{bt("그룹", "Group")}</span>
          </button>
        </div>

        <StudioLayerQuickCreateBar
          groups={availableGroups}
          disabled={readOnly || groupingDisabled || filterActive}
          onCreateLayer={(name) => { expectCreatedLayer(name); onAction({ type: "create-group", seedIds: [], name, activateForDrawing: true }); }}
          onLeaveLayer={availableGroups.some((group) => group.id === effectiveActiveGroupId && !group.locked) ? () => onAction({ type: "activate-group", groupId: null }) : undefined}
        />
        {livePageId ? <StudioDraftLayersToggle key={livePageId} items={items} groups={groups} pageId={livePageId} disabled={readOnly} onAction={onAction} /> : null}

        {selectionOwnership.bannerLabel ? (
          <p
            role="status"
            data-studio-live-selection-ownership={
              selectionOwnership.primaryKind ?? "free"
            }
            data-studio-live-selection-blocked={
              selectionOwnership.blocksLocalEdit ? "true" : "false"
            }
            className={cn(
              "mt-2 truncate rounded-md border px-2 py-1 text-xs font-semibold",
              selectionOwnership.blocksLocalEdit
                ? "border-bad/35 bg-bad/10 text-bad"
                : "border-good/30 bg-good/10 text-good"
            )}
            title={selectionOwnership.bannerLabel}
          >
            {selectionOwnership.bannerLabel}
          </p>
        ) : null}

        <div className="mt-2 flex items-center gap-1.5">
          <label className="relative min-w-0 flex-1">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Backspace" || event.key === "Delete") {
                  event.stopPropagation();
                  return;
                }
                if (event.key === "Escape" && query) {
                  event.preventDefault();
                  setQuery("");
                } else if (event.key === "Enter") {
                  const firstItem = focusTargets.find((target) => target.kind === "item");
                  if (firstItem) {
                    event.preventDefault();
                    focusRow(firstItem.key);
                  }
                }
              }}
              maxLength={512}
              aria-label={bt("레이어 이름, 텍스트, 그룹 검색", "Search layer names, text, and groups")}
              aria-describedby={resultStatusId}
              placeholder={bt("이름, 대사, 종류, 그룹 검색", "Search name, text, type, group")}
              className={cn(
                "min-h-11 w-full rounded-lg border border-line bg-card py-2 pl-8 pr-11 text-base text-fg placeholder:text-fg-3 sm:text-xs",
                focusRing
              )}
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className={cn(
                  "absolute right-0 top-1/2 grid min-h-11 min-w-11 -translate-y-1/2 place-items-center rounded text-fg-3 hover:text-fg active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none",
                  coarseTarget,
                  focusRing
                )}
                aria-label={bt("레이어 검색어 지우기", "Clear layer search")}
              >
                <X size={13} />
              </button>
            ) : null}
          </label>
          <button
            ref={filterTriggerRef}
            type="button"
            onClick={() => {
              setActionTarget(null);
              setFilterOpen((current) => !current);
            }}
            aria-haspopup="dialog"
            aria-expanded={filterOpen}
            aria-controls={filterPanelId}
            className={cn(
              compactControl,
              (activeFilterCount > 0 || query) && "border-accent bg-accent-soft text-accent"
            )}
          >
            <SlidersHorizontal size={13} />
            {bt("필터", "Filter")}
            {activeFilterCount > 0 ? (
              <span className="rounded-full bg-accent px-1.5 py-0.5 text-xs text-on-accent">
                {activeFilterCount}
              </span>
            ) : null}
          </button>
        </div>

        {filterActive ? (
          <div className="mt-1.5 flex max-w-full items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <span className="shrink-0 text-xs font-semibold text-accent">
              {results.length}/{stats.total}
            </span>
            {query ? <span className="shrink-0 rounded bg-raised px-1.5 py-0.5 text-xs text-fg-2">“{query}”</span> : null}
            {filters.kind !== "all" ? <span className="shrink-0 rounded bg-raised px-1.5 py-0.5 text-xs">{studioLayerKindName(bt, filters.kind)}</span> : null}
            {filters.visibility !== "all" ? (
              <span className="shrink-0 rounded bg-raised px-1.5 py-0.5 text-xs">
                {filters.visibility === "visible" ? bt("표시만", "Shown only") : bt("숨김만", "Hidden only")}
              </span>
            ) : null}
            {filters.lock !== "all" ? (
              <span className="shrink-0 rounded bg-raised px-1.5 py-0.5 text-xs">
                {filters.lock === "locked" ? bt("잠김만", "Locked only") : bt("잠금 해제만", "Unlocked only")}
              </span>
            ) : null}
            {filters.role !== "all" ? (
              <span className="shrink-0 rounded bg-raised px-1.5 py-0.5 text-xs">
                {filters.role === "unassigned" ? bt("역할 없음", "No role") : studioLayerRoleName(bt, filters.role)}
              </span>
            ) : null}
            {filters.color !== "all" ? (
              <span className="shrink-0 rounded bg-raised px-1.5 py-0.5 text-xs">
                {filters.color === "none" ? bt("색 없음", "No color") : studioLayerColorName(bt, filters.color)}
              </span>
            ) : null}
            {filters.flags.map((flag) => (
              <span key={flag} className="shrink-0 rounded bg-raised px-1.5 py-0.5 text-xs">
                {studioLayerFlagName(bt, flag)}
              </span>
            ))}
            <button
              type="button"
              onClick={resetFilters}
              className={cn(
                "ml-auto min-h-11 shrink-0 rounded-md px-2.5 text-xs font-semibold text-fg-3 hover:bg-raised hover:text-fg active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none",
                coarseTarget,
                focusRing,
              )}
            >
              {bt("모두 지우기", "Clear all")}
            </button>
          </div>
        ) : null}
        <details
          data-testid="layer-navigator-help-details"
          data-studio-layer-help={filterActive ? "active" : "idle" /* 끌기 중엔 'idle' 유지: 좁은 화면에서 안내가 나타나 목록이 손가락 아래로 밀리지 않게 */}
          className="mt-1.5 rounded-lg border border-line/60 bg-card/60"
        >
          <summary
            className={cn(
              "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2.5 text-xs font-semibold select-none hover:bg-raised hover:text-fg active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none",
              filterActive ? "text-warning" : draggingLabel ? "text-accent" : "text-fg-3",
              focusRing,
            )}
          >
            <span className="inline-flex min-w-0 items-center gap-1.5 [word-break:keep-all]">
              <GripVertical size={12} aria-hidden />
              <span className="truncate">
                {filterActive ? bt("작업 도움말 · 필터 중 순서 이동 잠김", "Tips · no reordering while filtering") : draggingLabel ? say("작업 도움말 · {name} 이동 중", "Tips · moving {name}", { name: draggingLabel }) : bt("작업 도움말", "Tips")}
              </span>
            </span>
            <kbd className="shrink-0 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-xs [@media(pointer:coarse)]:hidden">
              ⌘[ / ⌘]
            </kbd>
          </summary>
          <div className="space-y-1 border-t border-line/50 px-2.5 py-2 text-xs leading-relaxed text-fg-3">
            <p id={dragHelpId} className={cn(filterActive ? "text-warning" : draggingLabel ? "text-accent" : "text-fg-3")}>
              {filterActive
                ? bt("검색·필터를 지우면 끌어서 순서를 바꿀 수 있어요", "Clear the search and filters to reorder by dragging")
                : draggingLabel
                  ? say("{name} 이동 중 · 위·아래 선은 순서, 레이어 중앙은 아래 레이어에 맞춰 넣기", "Moving {name} · drop on a line to reorder, or on a layer's middle to clip to it", { name: draggingLabel })
                  : <StudioLayerReorderIdleHint />}
            </p>
            <p data-studio-layer-keyboard-help="true">
              {bt("Shift+↑↓ 범위 선택 · F2 이름 변경 · Shift+F10 메뉴 · 이름을 입력해 레이어로 이동", "Shift+↑↓ select a range · F2 rename · Shift+F10 menu · type a name to jump to a layer")}
            </p>
          </div>
        </details>
        <StudioLayerMaintenancePanel entries={effectiveTrashEntries} mutationDisabled={mutationDisabled} onRestore={handleRestoreTrash} onPurge={handlePurgeTrash} emptyCount={emptyLayerIds.length} soloActive={Boolean(effectiveSoloLayerId)} onCleanup={() => handleDeleteWithTrash(emptyLayerIds, say("빈 레이어 {count}개", "Empty layers ({count})", { count: emptyLayerIds.length }))} onExitSolo={() => { if (effectiveSoloLayerId) handleToggleSolo(effectiveSoloLayerId); }} />
        <p aria-live="polite" aria-atomic="true" className="sr-only">
          {dragAnnouncement}
        </p>
      </div>

      <StudioLayerNavigatorFilterPanel
        id={filterPanelId}
        panelRef={filterPanelRef}
        triggerRef={filterTriggerRef}
        open={filterOpen}
        onOpenChange={setFilterOpen}
        filters={filters}
        setFilters={setFilters}
        onReset={resetFilters}
        filterActive={filterActive}
        stats={stats}
      />

      <div className="flex min-h-56 flex-[1_1_0px] flex-col overflow-y-auto p-1.5 overscroll-contain [scrollbar-gutter:stable]">
        <StudioLayerNavigatorTree
          nodes={renderedNodes}
          activeGroupId={effectiveActiveGroupId}
          filterActive={filterActive}
          selectedIdSet={selectedIdSet}
          tabStopKey={tabStopKey}
          mutationDisabled={mutationDisabled}
          mobileMultiSelect={mobileMultiSelect}
          dragEnabled={!readOnly && !filterActive}
          dragHelpId={dragHelpId}
          dropIntent={dropIntent}
          isGroupDragBlocked={(itemIds) => studioLiveSelectionEditGate({ selectedIds: itemIds, ownershipByItemId: liveOwnershipByItemId }).allowed === false}
          onGroupDragStart={(event, group, itemIds) => beginGroupLayerDrag(event, group.id, group.name, itemIds)}
          onGroupDragEnd={finishLayerDrag}
          onGroupDragOver={(event, group, key, itemIds) => updateGroupLayerDrop(event, group.id, key, itemIds)}
          onGroupDragLeave={leaveLayerDropTarget}
          onGroupDrop={commitLayerDrop} onItemDragOver={updateItemLayerDrop}
          getGroupItemIds={(groupId) => displayItems.filter((item) => item.groupId === groupId).map((item) => item.id)}
          rowRefs={rowRefs}
          renameTarget={renameTarget}
          actionTargetKind={actionTarget?.kind ?? null}
          actionTargetId={actionTarget?.id ?? null}
          actionPopoverId={actionPopoverId}
          onSelectionChange={onSelectionChange}
          visibleItemIds={resultIds}
          setFocusedKey={setFocusedKey}
          handleTreeItemKeyDown={handleTreeItemKeyDown}
          selectGroupItems={selectGroupItems}
          replaceWithGroupItems={replaceWithGroupItems}
          drawingToolActive={drawingToolActive} pickDrawingLayer={pickDrawingLayer}
          beginRename={beginRename}
          renderRenameInput={renderRenameInput}
          setGroupCollapsed={setGroupCollapsed}
          onAction={onAction}
          openActionMenu={openActionMenu}
          renderItemRow={renderItemRow}
          resetFilters={resetFilters}
        />
        {hiddenRenderedRowCount > 0 ? (
          <div
            role="status"
            data-studio-layer-render-window="true"
            className="sticky bottom-0 mt-1 rounded-lg border border-line bg-panel/95 p-2 shadow-lg"
          >
            <p className="text-xs leading-relaxed text-fg-3">
              {say("장시간 작업 보호 · {shown}/{total}개 행 표시", "Showing {shown} of {total} rows to stay fast", { shown: renderWindow.renderedRowCount.toLocaleString("ko-KR"), total: renderWindow.availableRowCount.toLocaleString("ko-KR") })}
              {hiddenSelectedItemCount > 0 ? ` · ${say("선택 {count}개는 아래 범위에 있어요", "{count} selected further down", { count: hiddenSelectedItemCount })}` : ""}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {renderWindow.renderedRowCount < Math.min(
                renderWindow.availableRowCount,
                STUDIO_LAYER_NAVIGATOR_MAX_RENDER_LIMIT,
              ) ? (
                <button
                  type="button"
                  data-studio-layer-render-more="true"
                  onClick={() => setRenderLimit((current) => Math.min(
                    renderWindow.availableRowCount,
                    STUDIO_LAYER_NAVIGATOR_MAX_RENDER_LIMIT,
                    current + STUDIO_LAYER_NAVIGATOR_RENDER_STEP,
                  ))}
                  className={cn(compactControl, "flex-1")}
                >
                  {say("다음 {count}개 행 표시", "Show {count} more rows", { count: Math.min(
                    STUDIO_LAYER_NAVIGATOR_RENDER_STEP,
                    hiddenRenderedRowCount,
                    STUDIO_LAYER_NAVIGATOR_MAX_RENDER_LIMIT - renderWindow.renderedRowCount,
                  ).toLocaleString("ko-KR") })}
                </button>
              ) : (
                <span
                  data-studio-layer-render-cap="true"
                  className="text-xs font-semibold text-warning"
                >
                  {say("안정성 상한 {count}개 · 검색으로 전체 문서 탐색", "Limit: {count} rows · search to reach the rest", { count: STUDIO_LAYER_NAVIGATOR_MAX_RENDER_LIMIT.toLocaleString("ko-KR") })}
                </span>
              )}
              {renderLimit > STUDIO_LAYER_NAVIGATOR_INITIAL_RENDER_LIMIT ? (
                <button
                  type="button"
                  data-studio-layer-render-reset="true"
                  onClick={() => setRenderLimit(STUDIO_LAYER_NAVIGATOR_INITIAL_RENDER_LIMIT)}
                  className={compactControl}
                >
                  {bt("기본 범위로 접기", "Show fewer")}
                </button>
              ) : null}
              <span className="text-xs text-fg-3">{bt("검색·필터는 전체 문서에 적용돼요", "Search and filters cover the whole document")}</span>
            </div>
          </div>
        ) : null}
      </div>

      {selectedIds.length > 0 ? (
        <StudioLayerNavigatorBatchBar
          selectedIds={selectedIds}
          outsideSelectionCount={outsideSelectionCount}
          batchSelectedIds={batchSelectedIds}
          batchShowIds={batchShowIds}
          batchUnlockIds={batchUnlockIds}
          batchShowBlockedCount={batchShowBlockedCount}
          batchUnlockBlockedCount={batchUnlockBlockedCount}
          mutationDisabled={mutationDisabled}
          readOnly={readOnly}
          reorderDisabled={mutationDisabled || filterActive || batchSelectedIds.length === 0}
          reorderUnavailableReason={readOnly ? frozenStatus3Text("studio.frozenStatus3.layer.reorderReadOnly", "읽기 전용 작업공간에서는 레이어 순서를 바꿀 수 없어요.") : filterActive ? frozenStatus3Text("studio.frozenStatus3.layer.reorderAllFilterFirst", "검색·필터를 지운 뒤 전체 레이어 순서를 바꿀 수 있어요.") : liveSelectionBlocked ? selectionEditGate.reason ?? undefined : batchSelectedIds.length === 0 ? frozenStatus3Text("studio.frozenStatus3.layer.selectLayerFirst", "먼저 레이어를 선택하세요.") : undefined}
          batchMergeFallbackNote={batchMergeFallbackNote}
          flattenVisibleFallbackNote={flattenVisibleFallbackNote}
          mergeFallbackNoteId={mergeFallbackNoteId}
          flattenFallbackNoteId={flattenFallbackNoteId}
          actionPopoverId={actionPopoverId}
          actionTargetKind={actionTarget?.kind ?? null}
          onAction={onAction}
          onOpenActionMenu={openActionMenu}
          emptyLayerCount={emptyLayerIds.length} onDeleteEmptyLayers={() => handleDeleteWithTrash(emptyLayerIds, say("빈 레이어 {count}개", "Empty layers ({count})", { count: emptyLayerIds.length }))}
          soloLayerId={effectiveSoloLayerId} onToggleLayerSolo={handleToggleSolo} activeBlendMode={activeBlendMode}
          onPreviewBlendMode={handlePreviewBlend} onCommitBlendMode={handleCommitBlend}
          recentlyDeletedEntries={effectiveTrashEntries} onRestoreDeletedEntry={handleRestoreTrash} onPurgeDeletedEntry={handlePurgeTrash}
        />
      ) : null}

      {actionTarget && (actionTarget.kind === "batch" || activeItem || activeGroup) ? (
        <div
          id={actionPopoverId}
          ref={actionPopoverRef}
          role="dialog"
          aria-modal="false"
          aria-label={
            actionTarget.kind === "batch"
              ? bt("선택 레이어 일괄 작업", "Actions for selected layers")
              : activeItem
                ? say("{name} 레이어 작업", "Actions for {name}", { name: activeItem.label })
                : say("{name} 그룹 작업", "Actions for group {name}", { name: activeGroup?.name ?? bt("그룹", "Group") })
          }
          tabIndex={-1}
          className="absolute inset-x-2 bottom-2 z-40 max-h-[min(28rem,68dvh)] overflow-y-auto rounded-xl border border-line bg-panel p-3 shadow-2xl"
        >
          <div className="flex items-start justify-between gap-2 border-b border-line pb-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-fg">
                {actionTarget.kind === "batch" ? say("선택 {count}개", "{count} selected", { count: batchSelectedIds.length }) : activeItem?.label ?? activeGroup?.name}
              </p>
              <p className="text-xs text-fg-3 lg:text-xs">
                {actionTarget.kind === "batch"
                  ? outsideSelectionCount > 0
                    ? say("현재 결과만 적용 · 필터 밖 {count}개 제외", "Current results only · {count} outside the filter left out", { count: outsideSelectionCount })
                    : bt("그룹, 역할, 색, 삭제", "Group, role, color, delete")
                  : activeItem
                    ? bt("레이어 작업", "Layer actions")
                    : say("그룹 작업 · {count}개", "Group actions · layers: {count}", { count: activeGroupItemIds.length })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setActionTarget(null);
                actionTriggerRef.current?.focus();
              }}
              className={cn("grid min-h-11 min-w-11 place-items-center rounded text-fg-3 hover:bg-raised hover:text-fg active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none", coarseTarget, focusRing)}
              aria-label={bt("레이어 작업 닫기", "Close layer actions")}
            >
              <X size={14} />
            </button>
          </div>

          {actionTarget.kind === "batch" ? (
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {outsideSelectionCount > 0 ? (
                <p className="col-span-2 rounded-md border border-warning/35 bg-warning-soft/20 px-2 py-2 text-xs leading-relaxed text-warning">
                  {say("화면에 보이는 선택 {count}개에만 적용해요. 필터 밖 선택 {outside}개는 변경하거나 삭제하지 않아요.", "Applies only to the {count} selected layers you can see. The {outside} outside the filter won't be changed or deleted.", { count: batchSelectedIds.length, outside: outsideSelectionCount })}
                </p>
              ) : null}
              <label className="col-span-2 text-xs font-semibold text-fg-3">
                {bt("그룹", "Group")}
                <select
                  value={commonSelectedGroup ?? ""}
                  disabled={mutationDisabled || groupingDisabled || filterActive || batchSelectedIds.length === 0}
                  onChange={(event) => setSelectedGroup(event.target.value, batchSelectedIds)}
                  aria-label={bt("선택 레이어 그룹", "Group of selected layers")}
                  title={groupingDisabled ? frozenStatus3Text("studio.frozenStatus3.layer.groupUnsupportedBare", "현재 작업면은 레이어 그룹을 지원하지 않아요") : filterActive ? frozenStatus3Text("studio.frozenStatus3.layer.groupTitleFilterFirst", "검색·필터를 지운 뒤 그룹을 바꿀 수 있어요") : undefined}
                  className={actionSelectClass}
                >
                  {commonSelectedGroup === "__mixed__" ? <option value="__mixed__" disabled>{bt("여러 그룹", "Several groups")}</option> : null}
                  <option value="">{bt("그룹 없음", "No group")}</option>
                  {availableGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-fg-3">
                {bt("작업 역할", "Role")}
                <select
                  value={commonSelectedRole ?? ""}
                  disabled={mutationDisabled || batchSelectedIds.length === 0}
                  onChange={(event) => setSelectedRole(event.target.value, batchSelectedIds)}
                  aria-label={bt("선택 레이어 역할", "Role of selected layers")}
                  className={actionSelectClass}
                >
                  {commonSelectedRole === "__mixed__" ? <option value="__mixed__" disabled>{bt("여러 역할", "Several roles")}</option> : null}
                  <option value="">{bt("역할 없음", "No role")}</option>
                  {STUDIO_LAYER_ROLES.map((role) => <option key={role} value={role}>{studioLayerRoleName(bt, role)}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-fg-3">
                {bt("색 라벨", "Color label")}
                <select
                  value={commonSelectedColor ?? ""}
                  disabled={mutationDisabled || batchSelectedIds.length === 0}
                  onChange={(event) => setSelectedColor(event.target.value, batchSelectedIds)}
                  aria-label={bt("선택 레이어 색 라벨", "Color label of selected layers")}
                  className={actionSelectClass}
                >
                  {commonSelectedColor === "__mixed__" ? <option value="__mixed__" disabled>{bt("여러 색", "Several colors")}</option> : null}
                  <option value="">{bt("색 없음", "No color")}</option>
                  {STUDIO_LAYER_COLORS.map((color) => <option key={color} value={color}>{studioLayerColorName(bt, color)}</option>)}
                </select>
              </label>
              <button
                type="button"
                disabled={
                  createGroupUnavailableReason !== undefined ||
                  batchSelectedIds.length === 0
                }
                onClick={() => { onAction({ type: "create-group", seedIds: batchSelectedIds }); keepStudioLayerRowFocus(rowRefs.current); }}
                className={compactControl}
                aria-label={`${bt("새 그룹으로 묶기", "Put in a new group")}${unavailable(createGroupUnavailableReason ?? selectLayerFirst)}`}
                title={createGroupUnavailableReason ?? selectLayerFirst ?? bt("선택 레이어를 새 그룹으로 묶기", "Put the selected layers in a new group")}
              >
                <FolderPlus size={13} /> {bt("새 그룹으로 묶기", "Put in a new group")}
              </button>
              <button
                type="button"
                disabled={mutationDisabled || batchSelectedIds.length < 2}
                onClick={() => requestMerge(`selected:${batchSelectedIds.join(",")}`, { type: "merge-selected", ids: batchSelectedIds }, batchMergeFallbackNote)}
                className={pendingMergeKey === `selected:${batchSelectedIds.join(",")}` ? cn(compactControl, "border-warning/60 bg-warning/10 text-warning") : compactControl}
                title={batchMergeFallbackNote ?? bt("선택한 레이어를 한 장으로 합쳐요. 원본은 따로 편집할 수 없어요.", "Merges the selected layers into one. The originals can't be edited separately afterwards.")}
                aria-label={batchMergeFallbackNote ? bt("선택 묶기, 병합 보류", "Group selection, not merged") : pendingMergeKey === `selected:${batchSelectedIds.join(",")}` ? say("선택 레이어 {count}개 병합 확정", "Merge now: {count} selected layers", { count: batchSelectedIds.length }) : say("선택 레이어 {count}개 병합", "Merge selection ({count})", { count: batchSelectedIds.length })}
                aria-describedby={batchMergeFallbackNote ? mergeFallbackNoteId : undefined}
              >
                <Layers3 size={13} /> {batchMergeFallbackNote ? bt("선택 묶기", "Group selection") : pendingMergeKey === `selected:${batchSelectedIds.join(",")}` ? bt("병합 확정", "Merge now") : bt("선택 병합", "Merge selection")}
              </button>
              <button
                type="button"
                disabled={mutationDisabled || effectivelyVisibleItems.length < 2}
                onClick={() => requestMerge("flatten-visible", { type: "flatten-visible" }, flattenVisibleFallbackNote)}
                className={pendingMergeKey === "flatten-visible" ? cn(compactControl, "border-warning/60 bg-warning/10 text-warning") : compactControl}
                title={flattenVisibleFallbackNote ?? flattenHint}
                aria-label={flattenLabel}
                aria-describedby={flattenVisibleFallbackNote ? flattenFallbackNoteId : undefined}
              >
                <Grid2X2 size={13} /> {flattenShortLabel}
              </button>
              {batchMergeFallbackNote || flattenVisibleFallbackNote ? (
                <p className="col-span-2 rounded-md bg-warning-soft/20 px-2 py-1.5 text-xs leading-relaxed text-warning">
                  {batchMergeFallbackNote ?? flattenVisibleFallbackNote}
                </p>
              ) : pendingMergeKey ? (
                <p role="status" className="col-span-2 rounded-md bg-warning/10 px-2 py-1.5 text-xs leading-relaxed text-fg">
                  {mergeWarning}
                </p>
              ) : null}
              <button
                type="button"
                disabled={mutationDisabled || batchSelectedIds.length === 0}
                onClick={() => {
                  handleDeleteWithTrash(batchSelectedIds);
                  setActionTarget(null);
                  globalThis.requestAnimationFrame?.(() => focusTopStudioLayerRow(rowRefs.current));
                }}
                className={cn(compactControl, "text-bad")}
              >
                <Trash2 size={13} /> {bt("현재 결과 삭제", "Delete selected")}
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelectionChange([]);
                  setActionTarget(null);
                  globalThis.requestAnimationFrame?.(() => focusTopStudioLayerRow(rowRefs.current));
                }}
                className={cn(compactControl, "col-span-2")}
              >
                {bt("선택 전체 해제", "Deselect all")}
              </button>
            </div>
          ) : activeItem ? (
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <button type="button" disabled={mutationDisabled} onClick={() => beginRename("item", activeItem.id, activeItem.label)} className={compactControl}>
                <TypeIcon size={13} /> {bt("이름 변경", "Rename")}
              </button>
              {activeItem.type === "frame" ? (
                <button
                  type="button"
                  disabled={
                    readOnly
                    || groupingDisabled
                    || selectedIds.filter((id) => id !== activeItem.id).length === 0
                  }
                  onClick={() =>
                    onAction({
                      type: "create-frame-folder",
                      frameId: activeItem.id,
                      seedIds: selectedIds,
                    })
                  }
                  className={compactControl}
                  title={bt("선택한 다른 레이어를 이 컷의 폴더로 묶고 패널 클립을 켜요 (공유 거터 편집은 후속)", "Puts the other selected layers in this cut's folder and clips them to the cut (shared gutters can't be edited yet)")}
                >
                  <FolderPlus size={13} /> {bt("컷 폴더로 묶기", "Put in cut folder")}
                </button>
              ) : null}
              <button
                type="button"
                disabled={mutationDisabled || activeItemHiddenByGroup}
                onClick={() => onAction({ type: "set-items-hidden", ids: [activeItem.id], hidden: !activeItem.hidden })}
                className={compactControl}
                title={activeItemHiddenByGroup ? bt("상위 그룹이 숨겨져 있어 그룹을 먼저 표시해야 해요", "Its group is hidden. Show the group first.") : undefined}
              >
                {activeItem.hidden ? <Eye size={13} /> : <EyeOff size={13} />}
                {activeItemHiddenByGroup ? bt("그룹에서 숨김", "Hidden by group") : activeItem.hidden ? bt("표시", "Show") : bt("숨김", "Hide")}
              </button>
              <button
                type="button"
                onClick={() => onToggleLocalHidden(activeItem.id)}
                className={compactControl}
                title={bt("내 화면에서만 숨겨요. 다른 협업자에게는 그대로 보이고, 내보내거나 저장한 그림에도 들어가요", "Hides it on your screen only. Collaborators still see it, and it stays in exported and saved pictures")}
              >
                <Ghost size={13} /> {activeItemLocallyHidden ? bt("나만 숨기기 해제", "Show for me") : bt("나만 숨기기", "Hide for me")}
              </button>
              {onToggleLayerSolo ? (
                <button
                  type="button"
                  onClick={() => handleToggleSolo(activeItem.id)}
                  className={cn(
                    compactControl,
                    effectiveSoloLayerId === activeItem.id && "border-accent/40 bg-accent-soft/50 text-accent"
                  )}
                  title={bt("이 레이어만 내 화면에 남기고 나머지는 임시로 숨겨요 (협업 문서에는 반영되지 않고, 내보내거나 저장하면 모두 들어가요)", "Shows only this layer on your screen for now (the shared document doesn't change, and every layer is exported and saved)")}
                  aria-pressed={effectiveSoloLayerId === activeItem.id}
                >
                  <Crosshair size={13} />
                  {effectiveSoloLayerId === activeItem.id ? bt("이 레이어만 보기 해제", "Turn off solo") : bt("이 레이어만 보기", "Solo this layer")}
                </button>
              ) : null}
              <button
                type="button"
                disabled={mutationDisabled || activeItemLockedByGroup}
                onClick={() => onAction({ type: "set-items-locked", ids: [activeItem.id], locked: !activeItem.locked })}
                className={compactControl}
                title={activeItemLockedByGroup ? bt("상위 그룹이 잠겨 있어 그룹 잠금을 먼저 해제해야 해요", "Its group is locked. Unlock the group first.") : undefined}
              >
                {activeItem.locked ? <LockOpen size={13} /> : <Lock size={13} />}
                {activeItemLockedByGroup ? bt("그룹에서 잠김", "Locked by group") : activeItem.locked ? bt("잠금 해제", "Unlock") : bt("잠금", "Lock")}
              </button>
              {activeItem.type === "image" ? (
                <>
                  <button type="button" disabled={mutationDisabled || activeItemEffectivelyLocked} onClick={() => onAction({ type: "set-item-flag", id: activeItem.id, flag: "alphaLocked", value: !activeItem.alphaLocked })} className={compactControl}>
                    <Grid2X2 size={13} /> {activeItem.alphaLocked ? bt("칠한 부분 보호 해제", "Turn off alpha lock") : bt("칠한 부분 보호", "Alpha lock")}
                  </button>
                  <button type="button" disabled={mutationDisabled} onClick={() => onAction({ type: "set-item-flag", id: activeItem.id, flag: "fillReference", value: !activeItem.fillReference })} className={compactControl}>
                    <ScanLine size={13} /> {activeItem.fillReference ? bt("참조 해제", "Stop as reference") : bt("채우기 참조", "Fill reference")}
                  </button>
                  {activeItem.masked ? (
                    <button type="button" disabled={mutationDisabled || activeItemEffectivelyLocked} onClick={() => onAction({ type: "set-item-flag", id: activeItem.id, flag: "maskEnabled", value: activeItem.maskEnabled === false })} className={compactControl}>
                      <Layers3 size={13} /> {activeItem.maskEnabled === false ? bt("마스크 켜기", "Turn mask on") : bt("마스크 끄기", "Turn mask off")}
                    </button>
                  ) : null}
                </>
              ) : null}
              <StudioLayerMoveButtons
                label={activeItem.label}
                edges={selectedIdSet.has(activeItem.id) && selectionCount > 1 ? studioLayerReorderEdges(displayItems, selectedIds, "selection") : studioLayerReorderEdges(displayItems, [activeItem.id], "item")}
                disabled={mutationDisabled || filterActive}
                disabledReason={filterActive ? bt("검색·필터를 지우면 전체 레이어 순서를 바꿀 수 있어요", "Clear the search and filters to reorder layers") : undefined}
                className={compactControl}
                onMove={(direction) => selectedIdSet.has(activeItem.id) && selectionCount > 1 ? reorderLayerTargets(selectedIds, direction, true) : reorderLayerTargets([activeItem.id], direction, true, "item")}
              />

              {filterActive ? (
                <p className="col-span-2 rounded-md bg-warning-soft/20 px-2 py-1.5 text-xs leading-relaxed text-warning">
                  {bt("필터된 목록에서는 보이지 않는 레이어와 순서가 섞이지 않도록 재정렬을 잠가요.", "Reordering is off in a filtered list so hidden layers don't get mixed up.")}
                </p>
              ) : null}

              <label className="col-span-2 text-xs font-semibold text-fg-3">
                {bt("그룹", "Group")}
                <select
                  value={availableGroups.some((group) => group.id === activeItem.groupId) ? activeItem.groupId : ""}
                  disabled={mutationDisabled || groupingDisabled || filterActive}
                  onChange={(event) => setSelectedGroup(event.target.value, [activeItem.id])}
                  title={groupingDisabled ? frozenStatus3Text("studio.frozenStatus3.layer.groupUnsupportedBare", "현재 작업면은 레이어 그룹을 지원하지 않아요") : filterActive ? frozenStatus3Text("studio.frozenStatus3.layer.groupTitleFilterFirst", "검색·필터를 지운 뒤 그룹을 바꿀 수 있어요") : undefined}
                  className={actionSelectClass}
                >
                  <option value="">{bt("그룹 없음", "No group")}</option>
                  {availableGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-fg-3">
                <span className="inline-flex items-center gap-1"><Tags size={11} /> {bt("작업 역할", "Role")}</span>
                <select
                  value={activeItem.role ?? ""}
                  disabled={mutationDisabled}
                  onChange={(event) => setSelectedRole(event.target.value, [activeItem.id])}
                  className={actionSelectClass}
                >
                  <option value="">{bt("역할 없음", "No role")}</option>
                  {STUDIO_LAYER_ROLES.map((role) => <option key={role} value={role}>{studioLayerRoleName(bt, role)}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-fg-3">
                <span className="inline-flex items-center gap-1"><Palette size={11} /> {bt("색 라벨", "Color label")}</span>
                <select
                  value={activeItem.color ?? ""}
                  disabled={mutationDisabled}
                  onChange={(event) => setSelectedColor(event.target.value, [activeItem.id])}
                  className={actionSelectClass}
                >
                  <option value="">{bt("색 없음", "No color")}</option>
                  {STUDIO_LAYER_COLORS.map((color) => <option key={color} value={color}>{studioLayerColorName(bt, color)}</option>)}
                </select>
              </label>
              <button
                type="button"
                disabled={mutationDisabled || displayItems.findIndex((item) => item.id === activeItem.id) >= displayItems.length - 1}
                onClick={() => requestMerge(`merge-down:${activeItem.id}`, { type: "merge-down", id: activeItem.id }, activeItemMergeDownFallbackNote)}
                className={pendingMergeKey === `merge-down:${activeItem.id}` ? cn(compactControl, "border-warning/60 bg-warning/10 text-warning") : compactControl}
                title={activeItemMergeDownFallbackNote ?? bt("아래 레이어와 한 장으로 구워요 (레이어 1장이 줄어요)", "Merges with the layer below into one (one layer fewer)")}
                aria-label={activeItemMergeDownFallbackNote ? bt("아래와 묶기, 병합 보류", "Group with below, not merged") : pendingMergeKey === `merge-down:${activeItem.id}` ? bt("아래 레이어와 병합 확정", "Merge now with the layer below") : displayItems.findIndex((item) => item.id === activeItem.id) >= displayItems.length - 1 ? bt("아래로 병합, 맨 아래 레이어라 합칠 아래 레이어가 없어요", "Merge down, but this is the bottom layer, so there's nothing below to merge with") : bt("아래로 병합", "Merge down")}
                aria-describedby={activeItemMergeDownFallbackNote ? mergeDownFallbackNoteId : undefined}
              >
                <Layers3 size={13} />
                {activeItemMergeDownFallbackNote ? bt("아래와 묶기", "Group with below") : pendingMergeKey === `merge-down:${activeItem.id}` ? bt("병합 확정", "Merge now") : bt("아래로 병합", "Merge down")}
              </button>
              <button
                type="button"
                disabled={mutationDisabled || effectivelyVisibleItems.length < 2}
                onClick={() => requestMerge("flatten-visible", { type: "flatten-visible" }, flattenVisibleFallbackNote)}
                className={pendingMergeKey === "flatten-visible" ? cn(compactControl, "border-warning/60 bg-warning/10 text-warning") : compactControl}
                title={flattenVisibleFallbackNote ?? flattenHint}
                aria-label={flattenLabel}
                aria-describedby={flattenVisibleFallbackNote ? flattenFallbackNoteId : undefined}
              >
                <Grid2X2 size={13} />
                {flattenShortLabel}
              </button>
              {activeItemMergeDownFallbackNote || flattenVisibleFallbackNote ? (
                <p className="col-span-2 rounded-md bg-warning-soft/20 px-2 py-1.5 text-xs leading-relaxed text-warning">
                  {activeItemMergeDownFallbackNote ?? flattenVisibleFallbackNote}
                </p>
              ) : pendingMergeKey ? (
                <p role="status" className="col-span-2 rounded-md bg-warning/10 px-2 py-1.5 text-xs leading-relaxed text-fg">
                  {mergeWarning}
                </p>
              ) : null}
              <button
                type="button"
                disabled={mutationDisabled}
                onClick={() => { handleDeleteWithTrash([activeItem.id]); keepStudioLayerRowFocus(rowRefs.current); }}
                className={cn(compactControl, "col-span-2 text-bad")}
              >
                <Trash2 size={13} /> {bt("레이어 삭제", "Delete layer")}
              </button>
            </div>
          ) : activeGroup ? (
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <button type="button" disabled={mutationDisabled} onClick={() => beginRename("group", activeGroup.id, activeGroup.name)} className={compactControl}>
                <TypeIcon size={13} /> {bt("이름 변경", "Rename")}
              </button>
              <button
                type="button"
                onClick={() => selectGroupItems(activeGroupItemIds)}
                aria-label={
                  activeGroupAllSelected
                    ? say("{name} 그룹 선택 해제", "Deselect group {name}", { name: activeGroup.name })
                    : say("{name} 그룹 모두 선택", "Select all in group {name}", { name: activeGroup.name })
                }
                aria-pressed={activeGroupAllSelected}
                className={compactControl}
              >
                <ListChecks size={13} />
                {activeGroupAllSelected ? bt("그룹 선택 해제", "Deselect group") : bt("모두 선택", "Select all")}
              </button>
              <button type="button" disabled={mutationDisabled} onClick={() => onAction({ type: "set-group-flag", groupId: activeGroup.id, flag: "hidden", value: !activeGroup.hidden })} className={compactControl}>
                {activeGroup.hidden ? <Eye size={13} /> : <EyeOff size={13} />}
                {activeGroup.hidden ? bt("그룹 표시", "Show group") : bt("그룹 숨김", "Hide group")}
              </button>
              <button type="button" disabled={mutationDisabled} onClick={() => onAction({ type: "set-group-flag", groupId: activeGroup.id, flag: "locked", value: !activeGroup.locked })} className={compactControl}>
                {activeGroup.locked ? <LockOpen size={13} /> : <Lock size={13} />}
                {activeGroup.locked ? bt("잠금 해제", "Unlock") : bt("그룹 잠금", "Lock group")}
              </button>
              <StudioLayerGroupCompositeControls key={activeGroup.id} group={activeGroup} groups={groups} disabled={mutationDisabled} controlClassName={compactControl} selectClassName={actionSelectClass} onChange={(folderId, change) => onAction({ type: "set-group-composite", groupId: activeGroup.id, folderId, change })} />
              <button
                type="button"
                disabled={mutationDisabled || groupingDisabled || filterActive || activeGroupItemIds.length === 0}
                onClick={() => onAction({ type: "move-group", groupId: activeGroup.id, direction: "up" })}
                className={compactControl}
                title={filterActive ? groupOrderLocked : bt("그룹 블록을 앞으로 이동", "Move the whole group forward")}
              >
                <ArrowUp size={13} /> {bt("그룹 앞으로", "Group forward")}
              </button>
              <button
                type="button"
                disabled={mutationDisabled || groupingDisabled || filterActive || activeGroupItemIds.length === 0}
                onClick={() => onAction({ type: "move-group", groupId: activeGroup.id, direction: "down" })}
                className={compactControl}
                title={filterActive ? groupOrderLocked : bt("그룹 블록을 뒤로 이동", "Move the whole group backward")}
              >
                <ArrowDown size={13} /> {bt("그룹 뒤로", "Group backward")}
              </button>
              {filterActive ? (
                <p className="col-span-2 rounded-md bg-warning-soft/20 px-2 py-1.5 text-xs leading-relaxed text-warning">
                  {bt("필터된 목록에서는 그룹 밖 레이어와 순서가 섞이지 않도록 그룹 이동을 잠가요.", "Moving groups is off in a filtered list so the order doesn't get mixed up with layers outside them.")}
                </p>
              ) : null}
              <button
                type="button"
                disabled={mutationDisabled || groupingDisabled || filterActive}
                onClick={() => { onAction({ type: "ungroup", groupId: activeGroup.id }); keepStudioLayerRowFocus(rowRefs.current); }}
                className={cn(compactControl, "col-span-2")}
                title={groupingDisabled ? frozenStatus3Text("studio.frozenStatus3.layer.groupUnsupportedBare", "현재 작업면은 레이어 그룹을 지원하지 않아요") : filterActive ? frozenStatus3Text("studio.frozenStatus3.layer.ungroupTitleFilterFirst", "검색·필터를 지운 뒤 그룹을 해제할 수 있어요") : undefined}
              >
                <FolderMinus size={13} /> {bt("그룹 해제 · 레이어 보존", "Ungroup · keep layers")}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
