import { ChevronDown, ChevronRight, Eye, EyeOff, Folder, GripVertical, Lock, LockOpen, MoreHorizontal, PenLine, Search, Layers3, Check, Minus } from "lucide-react";

import {
  STUDIO_LAYER_NAVIGATOR_COARSE_TARGET as coarseTarget,
  STUDIO_LAYER_NAVIGATOR_FOCUS_RING as focusRing,
  STUDIO_LAYER_THUMBNAIL_FRAME_CLASS,
} from "./studio-layer-navigator-row-ui";
import { studioLayerSyntheticDragEvent } from "./useStudioLayerRowReorderMotion";
import { studioCompositeFolderLabel, studioGroupCompositeFolder } from "./studio-composite-folders";
import { isStudioPlainEraseFolder } from "./studio-layer-erase-scope";

import type { LayerGroup } from "./layers";
import type { StudioLayerDropIntent } from "./studio-layer-drag";
import type { StudioLayerNavigatorNode, StudioLayerNavigatorResult } from "./studio-layer-navigator";
import type { FocusTarget, StudioLayerNavigatorAction } from "./StudioLayerNavigator";
import type { CompositionEvent as ReactCompositionEvent, DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";



import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { subStatusText } from "../status-i18n/studio-sub-status-i18n";

export interface StudioLayerNavigatorTreeProps {
  nodes: readonly StudioLayerNavigatorNode[];
  activeGroupId?: string | null;
  filterActive: boolean;
  selectedIdSet: ReadonlySet<string>;
  tabStopKey: string | null;
  mutationDisabled: boolean;
  mobileMultiSelect: boolean;
  dragEnabled?: boolean;
  dragHelpId?: string;
  dropIntent?: StudioLayerDropIntent | null;
  isGroupDragBlocked?: (itemIds: readonly string[]) => boolean;
  onGroupDragStart?: (
    event: ReactDragEvent<HTMLElement>,
    group: LayerGroup,
    itemIds: readonly string[]
  ) => void;
  onGroupDragEnd?: () => void;
  onGroupDragOver?: (
    event: ReactDragEvent<HTMLElement>,
    group: LayerGroup,
    key: string,
    itemIds: readonly string[]
  ) => void;
  onGroupDragLeave?: (event: ReactDragEvent<HTMLElement>, key: string) => void;
  onGroupDrop?: (event: ReactDragEvent<HTMLElement>) => void;
  onItemDragOver?: (event: ReactDragEvent<HTMLElement>, itemId: string, key: string) => void;
  getGroupItemIds: (groupId: string) => readonly string[];
  rowRefs: React.MutableRefObject<Map<string, HTMLElement>>;
  renameTarget: { kind: "item" | "group"; id: string; value: string } | null;
  actionTargetKind: string | null;
  actionTargetId: string | null;
  actionPopoverId: string;
  onSelectionChange: (ids: readonly string[]) => void;
  visibleItemIds: readonly string[];
  setFocusedKey: (key: string | null) => void;
  handleTreeItemKeyDown: (event: ReactKeyboardEvent<HTMLElement>, target: FocusTarget) => void;
  handleTreeItemCompositionEnd?: (event: ReactCompositionEvent<HTMLElement>, target: FocusTarget) => void;
  selectGroupItems: (itemIds: readonly string[]) => void;
  replaceWithGroupItems: (itemIds: readonly string[], groupId?: string) => void;
  drawingToolActive: boolean;
  pickDrawingLayer: (group: LayerGroup) => void;
  beginRename: (kind: "item" | "group", id: string, value: string) => void;
  renderRenameInput: (target: { kind: "item" | "group"; id: string; value: string }, focusKey: string) => ReactNode;
  setGroupCollapsed: (groupId: string, collapsed: boolean) => void;
  onAction: (action: StudioLayerNavigatorAction) => void;
  openActionMenu: (event: React.MouseEvent<HTMLButtonElement>, target: { kind: "group"; id: string }) => void;
  renderItemRow: (entry: StudioLayerNavigatorResult, key: string, level: number) => ReactNode;
  resetFilters: () => void;
}

function isLayerRowControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-layer-row-control]") !== null;
}

export function StudioLayerNavigatorTree({
  nodes,
  activeGroupId = null,
  filterActive,
  selectedIdSet,
  tabStopKey,
  mutationDisabled,
  mobileMultiSelect,
  dragEnabled = false,
  dragHelpId,
  dropIntent = null,
  isGroupDragBlocked,
  onGroupDragStart,
  onGroupDragEnd,
  onGroupDragOver,
  onGroupDragLeave,
  onGroupDrop,
  onItemDragOver,
  getGroupItemIds,
  rowRefs,
  renameTarget,
  actionTargetKind,
  actionTargetId,
  actionPopoverId,
  onSelectionChange,
  visibleItemIds,
  setFocusedKey,
  handleTreeItemKeyDown,
  handleTreeItemCompositionEnd,
  selectGroupItems,
  replaceWithGroupItems,
  drawingToolActive,
  pickDrawingLayer,
  beginRename,
  renderRenameInput,
  setGroupCollapsed,
  onAction,
  openActionMenu,
  renderItemRow,
  resetFilters,
}: StudioLayerNavigatorTreeProps) {
  const bt = useBilingual("studio.layerTree");
  const named = (ko: string, en: string, name: string) => formatI18nTemplate(bt(ko, en), { name });
  if (nodes.length === 0) {
    return (
      <div className="grid min-h-40 place-items-center px-4 py-8 text-center" role="status">
        <div>
          {filterActive ? (
            <Search size={22} className="mx-auto text-fg-3" aria-hidden />
          ) : (
            <Layers3 size={22} className="mx-auto text-fg-3" aria-hidden />
          )}
          <p className="mt-2 text-xs font-semibold text-fg-2">
            {filterActive ? subStatusText("studio.subStatus.tree.searchEmpty", "조건에 맞는 레이어가 없어요") : subStatusText("studio.subStatus.tree.noLayers", "아직 레이어가 없어요")}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-fg-3">
            {filterActive
              ? subStatusText("studio.subStatus.tree.searchEmptyDesc", "검색어나 필터를 지우고 다시 확인해 보세요.")
              : subStatusText("studio.subStatus.tree.noLayersDesc", "이미지, 말풍선, 텍스트 또는 선화를 추가하면 이곳에서 관리할 수 있어요.")}
          </p>
          {filterActive ? (
            <button
              type="button"
              onClick={resetFilters}
              className={cn(
                "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-line bg-card px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-40",
                coarseTarget,
                focusRing,
                "mt-3"
              )}
            >
              {bt("필터 지우기", "Clear filters")}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <ul
      role="tree"
      aria-label={bt("레이어 트리", "Layers")}
      aria-multiselectable="true"
      className="flex shrink-0 grow flex-col gap-0.5 pb-5"
      onDragOver={(event) => {
        // 목록 끝 아래 빈 곳은 맨 아래 줄 바로 뒤로 친다.
        const end = event.currentTarget.lastElementChild;
        const last = nodes.at(-1);
        if (!end || !last || event.target !== event.currentTarget) return;
        if (event.clientY < end.getBoundingClientRect().bottom) return;
        const dropAfter = (
          key: string,
          over: (past: ReactDragEvent<HTMLElement>) => void,
        ): boolean => {
          const row = rowRefs.current.get(key);
          if (!row) return false;
          const past = studioLayerSyntheticDragEvent(row, row.getBoundingClientRect().bottom);
          over(past);
          return past.defaultPrevented;
        };
        const lastEntry = last.kind === "item" ? last.entry : last.entries.at(-1);
        const accepted =
          (last.kind === "group" &&
            dropAfter(last.key, (past) =>
              onGroupDragOver?.(past, last.group, last.key, last.entries.map((entry) => entry.item.id)))) ||
          // 맨 아래 레이어의 자기 그림이면 그 레이어 안에서 맨 끝으로 간다.
          (lastEntry !== undefined &&
            dropAfter(
              last.kind === "item" ? last.key : `${last.key}:item:${lastEntry.item.id}`,
              (past) => onItemDragOver?.(
                past,
                lastEntry.item.id,
                last.kind === "item" ? last.key : `${last.key}:item:${lastEntry.item.id}`,
              ),
            ));
        if (!accepted) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDragLeave={(event) => {
        if (event.target === event.currentTarget && dropIntent) onGroupDragLeave?.(event, dropIntent.targetKey);
      }}
      onDrop={(event) => {
        if (event.target === event.currentTarget) onGroupDrop?.(event);
      }}
      onKeyDown={(event) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLocaleLowerCase() === "a" &&
          event.target === event.currentTarget
        ) {
          event.preventDefault();
          event.stopPropagation();
          onSelectionChange(visibleItemIds.slice(0, 500));
        }
      }}
    >
      {nodes.map((node) => {
        if (node.kind === "item") return renderItemRow(node.entry, node.key, 1);
        const key = node.key;
        const editing = renameTarget?.kind === "group" && renameTarget.id === node.group.id;
        const target = {
          key,
          kind: "group" as const,
          group: node.group,
          itemIds: node.entries.map((entry) => entry.item.id),
          expanded: node.expanded,
        };
        const selectedChildCount = target.itemIds.filter((id) => selectedIdSet.has(id)).length;
        const groupDropIntent = dropIntent?.targetKey === key ? dropIntent : null;
        const groupDropPosition =
          groupDropIntent?.kind === "into-group"
            ? "inside"
            : groupDropIntent?.kind === "around"
              ? groupDropIntent.side
              : null;
        const canDragGroup =
          dragEnabled &&
          !node.empty &&
          !(isGroupDragBlocked?.(target.itemIds) ?? false);
        const allChildrenSelected =
          target.itemIds.length > 0 && selectedChildCount === target.itemIds.length;
        const partiallySelected = selectedChildCount > 0 && !allChildrenSelected;
        const isActiveDrawingTarget = activeGroupId === node.group.id;
        const drawStrokeCount = node.entries.filter((entry) => entry.item.type === "draw").length;
        const count = node.entries.length;
        const itemCount = formatI18nTemplate(count === 1 ? bt("{count}개", "{count} item") : bt("{count}개", "{count} items"), { count });
        const strokeCount = formatI18nTemplate(
          drawStrokeCount === 1 ? bt("획 {count}개", "{count} stroke") : bt("획 {count}개", "{count} strokes"),
          { count: drawStrokeCount },
        );
        const memberCountLabel = node.empty
          ? subStatusText("studio.subStatus.tree.emptyGroup", "비어 있음")
          : drawStrokeCount === count
            ? strokeCount
            : drawStrokeCount > 0
              ? `${itemCount} · ${strokeCount}`
              : itemCount;
        const compositeFolder = studioGroupCompositeFolder(node.group);
        const compositeLabel = compositeFolder && !isStudioPlainEraseFolder(compositeFolder) ? studioCompositeFolderLabel(compositeFolder, bt) : null;
        const groupStatus = [
          isActiveDrawingTarget ? bt("그리기 대상", "drawing target") : null,
          compositeLabel ? named("폴더 합성 {name}", "folder blending {name}", compositeLabel) : null,
          node.group.hidden ? bt("숨김", "hidden") : null,
          node.group.locked ? bt("잠김", "locked") : null,
          selectedChildCount > 0 ? formatI18nTemplate(bt("{count}개 선택", "{count} selected"), { count: selectedChildCount }) : null,
        ]
          .filter(Boolean)
          .join(", ");
        return (
          <li
            key={key}
            role="none"
            className={cn(
              "relative rounded-lg border transition-[border-color,background-color] duration-150 motion-reduce:transition-none",
              allChildrenSelected
                ? "border-accent/55 bg-accent-soft/25"
                : partiallySelected
                  ? "border-cool/45 bg-cool/8"
                  : "border-line/80 bg-panel/75",
              // 그리기 대상은 왼쪽 강조선과 펜으로만 알린다. 바탕색은 «골라진 행»이 쓴다.
              isActiveDrawingTarget &&
                "before:pointer-events-none before:absolute before:inset-y-0 before:-left-px before:z-10 before:w-1 before:rounded-l-lg before:bg-accent"
            )}
            data-studio-layer-group-active-target={isActiveDrawingTarget ? "true" : undefined}
            data-studio-layer-group-hidden={node.group.hidden ? "true" : "false"}
            data-studio-layer-group-locked={node.group.locked ? "true" : "false"}
            data-studio-layer-group-selection={
              allChildrenSelected ? "all" : partiallySelected ? "partial" : "none"
            }
          >
            <div
              ref={(element) => {
                if (element) rowRefs.current.set(key, element);
                else rowRefs.current.delete(key);
              }}
              role="treeitem"
              aria-level={1}
              aria-selected={allChildrenSelected}
              aria-expanded={node.empty ? undefined : node.expanded}
              aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home End Shift+ArrowUp Shift+ArrowDown Shift+Home Shift+End Shift+Space Enter Space F2 Shift+F10 Control+A Meta+A Control+G Meta+G Shift+Control+G Shift+Meta+G Control+] Meta+] Shift+Control+] Shift+Meta+] Control+[ Meta+[ Shift+Control+[ Shift+Meta+[ Alt+ArrowUp Alt+ArrowDown Shift+Alt+ArrowUp Shift+Alt+ArrowDown"
              aria-label={`${formatI18nTemplate(
                count === 1 ? bt("{name}, 그룹, {count}개 레이어", "{name}, group, {count} layer") : bt("{name}, 그룹, {count}개 레이어", "{name}, group, {count} layers"),
                { name: node.group.name, count },
              )}${groupStatus ? `, ${groupStatus}` : ""}`}
              tabIndex={tabStopKey === key ? 0 : -1}
              onFocus={() => setFocusedKey(key)}
              onKeyDown={(event) => handleTreeItemKeyDown(event, target)}
              onCompositionEnd={(event) => handleTreeItemCompositionEnd?.(event, target)}
              onClick={(event) => {
                if (isLayerRowControl(event.target)) return;
                const additive =
                  event.shiftKey || event.metaKey || event.ctrlKey || mobileMultiSelect;
                if (drawingToolActive && !additive) {
                  pickDrawingLayer(node.group);
                  return;
                }
                if (!mutationDisabled && !node.group.locked) {
                  onAction({ type: "activate-group", groupId: node.group.id });
                }
                if (node.empty) return;
                const itemIds = getGroupItemIds(node.group.id);
                if (additive) selectGroupItems(itemIds);
                else replaceWithGroupItems(itemIds, node.group.id);
              }}
              onDoubleClick={(event) => {
                if (isLayerRowControl(event.target)) return;
                beginRename("group", node.group.id, node.group.name);
              }}
              onDragOver={(event) => onGroupDragOver?.(event, node.group, key, target.itemIds)}
              onDragLeave={(event) => onGroupDragLeave?.(event, key)}
              onDrop={(event) => onGroupDrop?.(event)}
              data-studio-layer-group-drop={groupDropPosition ?? undefined}
              className={cn(
                // 좁은 패널(데스크톱 271px)에서는 개수·선택 수 칩을 접어 '⋯'이 행 밖으로 밀리지 않게 한다.
                "@container/grouprow relative flex min-h-11 items-center gap-1 rounded-lg px-1 py-0.5 @max-[23rem]/grouprow:gap-0 [contain-intrinsic-size:44px] [content-visibility:auto] max-lg:min-h-11 pointer-coarse:min-h-11",
                allChildrenSelected
                  ? "bg-accent-soft/30 hover:bg-accent-soft/45"
                  : partiallySelected
                    ? "bg-cool/8 hover:bg-cool/15"
                    : "bg-card/75 hover:bg-raised/70",
                groupDropPosition === "inside" && "ring-2 ring-accent/80 bg-accent-soft/35",
                focusRing
              )}
            >
              {node.empty ? (
                <span className="grid size-7 shrink-0 place-items-center text-fg-3" aria-hidden>
                  <ChevronRight size={14} />
                </span>
              ) : (
                <button
                  type="button"
                  tabIndex={-1}
                  data-layer-row-control
                  onClick={(event) => {
                    event.stopPropagation();
                    setGroupCollapsed(node.group.id, node.expanded);
                  }}
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded text-fg-2 hover:bg-raised hover:text-fg",
                    coarseTarget,
                    focusRing
                  )}
                  aria-label={
                    node.expanded
                      ? named("{name} 그룹 접기", "Collapse group {name}", node.group.name)
                      : named("{name} 그룹 펼치기", "Expand group {name}", node.group.name)
                  }
                >
                  {node.expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
              )}
              {node.empty ? (
                // 빈 레이어는 끌 그림이 없다. 줄만 맞춘다.
                <span aria-hidden className="hidden size-6 shrink-0 [@media(pointer:fine)]:block" />
              ) : (
              <button
                type="button"
                tabIndex={-1}
                draggable={canDragGroup}
                disabled={!canDragGroup}
                data-layer-row-control
                data-studio-layer-drag-handle="group"
                onClick={(event) => event.stopPropagation()}
                onDragStart={(event) =>
                  onGroupDragStart?.(event, node.group, target.itemIds)
                }
                onDragEnd={() => onGroupDragEnd?.()}
                aria-label={named("{name} 그룹 끌어 순서 변경", "Drag group {name} to reorder", node.group.name)}
                aria-describedby={dragHelpId}
                title={canDragGroup ? bt("끌어서 그룹 블록 순서 변경", "Drag to reorder the whole group") : undefined}
                className={cn(
                  "hidden size-6 shrink-0 cursor-grab place-items-center rounded text-fg-2 hover:bg-raised hover:text-fg active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-45 [@media(pointer:fine)]:grid",
                  focusRing
                )}
              >
                <GripVertical size={13} aria-hidden />
              </button>
              )}
              <span
                aria-hidden
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-md border",
                  // 좁은 행에서는 선택 표시 · 그리기 대상 · 폴더 그림이 한 자리를 나눠 써 이름 폭을 지킨다.
                  !allChildrenSelected && !partiallySelected && "@max-[23rem]/grouprow:hidden",
                  allChildrenSelected
                    ? "border-accent bg-accent text-on-accent"
                    : partiallySelected
                      ? "border-cool/70 bg-cool/10 text-cool"
                      : "border-line/70 bg-card text-transparent"
                )}
              >
                {allChildrenSelected ? (
                  <Check size={12} strokeWidth={2.5} />
                ) : partiallySelected ? (
                  <Minus size={12} strokeWidth={2.5} />
                ) : null}
              </span>
              {node.group.locked && !isActiveDrawingTarget ? <Lock size={12} aria-hidden data-studio-layer-group-locked-mark="true" className="hidden shrink-0 text-accent @max-[20.25rem]/grouprow:block" /> : null}
              {isActiveDrawingTarget ? (
                // 폴더 자리를 펜이 대신해 이름 폭을 줄이지 않고, 좁은 행에서도 접히지 않는다. 잠겨서 못 그릴 때는 펜 대신 자물쇠를 보인다.
                <span
                  data-studio-layer-drawing-target-badge={node.group.locked ? "locked" : "true"}
                  data-studio-layer-folder-thumbnail="true"
                  title={node.group.locked ? bt("잠긴 그리기 대상", "Locked drawing target") : bt("그리기 대상", "Drawing target")}
                  className={cn("grid size-6 shrink-0 place-items-center rounded-md", STUDIO_LAYER_THUMBNAIL_FRAME_CLASS, node.group.locked ? "bg-panel text-accent" : "bg-accent text-on-accent")}
                >
                  {node.group.locked ? <Lock size={12} aria-hidden /> : <PenLine size={13} aria-hidden />}
                  <span className="sr-only">{node.group.locked ? bt("잠긴 그리기 대상", "Locked drawing target") : bt("그리기 대상", "Drawing target")}</span>
                </span>
              ) : (
                <span
                  data-studio-layer-folder-thumbnail="true"
                  aria-hidden
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-md bg-raised/90 text-accent",
                    STUDIO_LAYER_THUMBNAIL_FRAME_CLASS,
                    (allChildrenSelected || partiallySelected) && "@max-[23rem]/grouprow:hidden",
                  )}
                >
                  <Folder size={13} aria-hidden />
                </span>
              )}
              {editing && renameTarget ? (
                renderRenameInput(renameTarget, key)
              ) : (
                // The member count is its own chip, outside the truncating name. Inlined
                // and unitless it fused with the name — `병합 e6659cca` + `2` read as one
                // string, `병합 e6659cca2`.
                <>
                  <span
                    title={`${node.group.name} · ${memberCountLabel}`}
                    className={cn(
                      "min-w-20 flex-1 truncate px-1 text-xs font-bold",
                      selectedChildCount > 0 ? "text-fg" : "text-fg-2",
                      node.group.hidden && "line-through decoration-fg-2/80"
                    )}
                  >
                    {node.group.name}
                  </span>
                  <span
                    aria-hidden
                    data-studio-layer-group-count="true"
                    className="shrink-0 rounded bg-raised px-1 py-0.5 text-xs font-normal tabular-nums text-fg-2 @max-[22rem]/grouprow:hidden lg:text-xs"
                  >
                    {memberCountLabel}
                  </span>
                  {compositeLabel ? (
                    <span
                      aria-hidden
                      title={named("폴더를 한 장으로 합쳐 얹어요 · {name}", "The folder is flattened, then blended · {name}", compositeLabel)}
                      className="shrink-0 rounded border border-line/70 px-1 py-0.5 text-xs font-normal tabular-nums text-fg-2 [word-break:keep-all] @max-[22rem]/grouprow:hidden"
                    >
                      {compositeLabel}
                    </span>
                  ) : null}
                </>
              )}
              {selectedChildCount > 0 ? (
                <span
                  aria-hidden
                  className={cn(
                    "shrink-0 rounded-md px-1.5 py-0.5 text-xs font-bold tabular-nums @max-[22rem]/grouprow:hidden",
                    allChildrenSelected ? "bg-accent text-on-accent" : "bg-cool/15 text-cool"
                  )}
                >
                  {selectedChildCount}
                </span>
              ) : null}
              <button
                type="button"
                tabIndex={-1}
                data-layer-row-control
                onClick={(event) => {
                  event.stopPropagation();
                  onAction({
                    type: "set-group-flag",
                    groupId: node.group.id,
                    flag: "locked",
                    value: !node.group.locked,
                  });
                }}
                disabled={mutationDisabled}
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded transition-colors hover:bg-raised hover:text-fg disabled:opacity-70",
                  node.group.locked ? "bg-accent-soft/35 text-accent" : "text-fg-2",
                  coarseTarget,
                  // 잠금은 '⋯' 그룹 작업에도 있어 가장 좁은 행에서는 접고, 잠긴 상태는 작은 자물쇠로 남긴다.
                  "@max-[20.25rem]/grouprow:hidden",
                  focusRing
                )}
                aria-label={
                  node.group.locked
                    ? named("{name} 그룹 잠금 해제", "Unlock group {name}", node.group.name)
                    : named("{name} 그룹 잠금", "Lock group {name}", node.group.name)
                }
                aria-pressed={node.group.locked === true}
              >
                {node.group.locked ? <Lock size={13} /> : <LockOpen size={13} />}
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-layer-row-control
                onClick={(event) => {
                  event.stopPropagation();
                  onAction({
                    type: "set-group-flag",
                    groupId: node.group.id,
                    flag: "hidden",
                    value: !node.group.hidden,
                  });
                }}
                disabled={mutationDisabled}
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:opacity-70",
                  node.group.hidden && "bg-panel/80",
                  coarseTarget,
                  focusRing
                )}
                aria-label={
                  node.group.hidden
                    ? named("{name} 그룹 표시", "Show group {name}", node.group.name)
                    : named("{name} 그룹 숨김", "Hide group {name}", node.group.name)
                }
              >
                {node.group.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-layer-row-control
                onClick={(event) => openActionMenu(event, { kind: "group", id: node.group.id })}
                aria-haspopup="dialog"
                aria-expanded={
                  actionTargetKind === "group" && actionTargetId === node.group.id
                }
                aria-controls={actionPopoverId}
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded text-fg-2 transition-colors hover:bg-raised hover:text-fg",
                  coarseTarget,
                  focusRing
                )}
                aria-label={named("{name} 그룹 작업", "Actions for group {name}", node.group.name)}
              >
                <MoreHorizontal size={15} />
              </button>
            </div>
            {/* «뒤로»는 펼친 그룹의 식구까지 지난 자리다. 머리 줄이 아니라 묶음 전체의 끝에 긋는다. */}
            {groupDropPosition === "front" || groupDropPosition === "back" ? (
              <span
                aria-hidden
                data-studio-layer-drop-indicator={groupDropPosition}
                className={cn(
                  "pointer-events-none absolute inset-x-1 z-20 h-0.5 rounded-full bg-accent shadow-[0_0_0_1px_oklch(0.2_0.02_60),0_0_8px_oklch(0.72_0.18_42/0.75)]",
                  groupDropPosition === "front" ? "-top-0.5" : "-bottom-0.5"
                )}
              />
            ) : null}
            {node.expanded && node.entries.length > 0 ? (
              <ul
                role="group"
                aria-label={named("{name} 그룹 레이어", "Layers in group {name}", node.group.name)}
                data-studio-layer-depth-rail="folder"
                className={cn(
                  "relative flex flex-col gap-0.5 border-t border-line/75 bg-canvas/30 py-1 pr-1 pl-3",
                  "before:pointer-events-none before:absolute before:inset-y-1.5 before:left-1.5 before:w-px before:rounded-full",
                  isActiveDrawingTarget || allChildrenSelected
                    ? "before:bg-accent/70"
                    : partiallySelected
                      ? "before:bg-cool/65"
                      : "before:bg-line-strong/70"
                )}
              >
                {(node.renderedEntries ?? node.entries).map((entry) =>
                  renderItemRow(entry, `${node.key}:item:${entry.item.id}`, 2)
                )}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
