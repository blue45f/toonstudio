import {
  Check, CircleDot, CornerDownRight, Droplets, Eye, EyeOff,
  GripVertical, HelpCircle, Lock, LockOpen, MoreHorizontal, Users,
} from "lucide-react";
import { memo, useRef, useState } from "react";

import {
  LayerAlphaLockIcon,
  LayerClipMaskIcon,
  LayerReferenceIcon,
} from "../components/StudioDrawingConceptIcons";
import { StudioInlineScrubber } from "../workspace/StudioInlineScrubber";
import {
  evaluateLayerRowTrioToggle,
  finishLayerRowTouchEnd,
  startLayerRowTouchGesture,
  stepLayerRowTouchMove,
  type LayerRowTouchGestureSession,
  type LayerRowTouchPoint,
} from "./studio-layer-row-trio-gestures";

import {
  describeStudioLayerExpressionColorSummary,
  evaluateLayerExpressionColor,
  isIdentityStudioLayerExpressionColorSettings,
  normalizeStudioLayerExpressionColorSettings,
  STUDIO_LAYER_EXPRESSION_MODE_BADGES,
  STUDIO_LAYER_EXPRESSION_MODE_EN,
} from "./studio-layer-expression-color";
import { studioLayerColorName, studioLayerRoleName, studioLayerSemanticKindName, studioLayerStatusName } from "./studio-layer-names";
import {
  STUDIO_LAYER_COLOR_DOT_CLASS as COLOR_DOT_CLASS,
  STUDIO_LAYER_NAVIGATOR_COARSE_TARGET,
  STUDIO_LAYER_NAVIGATOR_FOCUS_RING,
  STUDIO_LAYER_NAVIGATOR_KIND_ICONS,
  STUDIO_LAYER_STATUS_CLASSES as STATUS_CLASSES,
  STUDIO_LAYER_STATUS_ICONS as STATUS_ICONS,
  STUDIO_LAYER_THUMBNAIL_FRAME_CLASS,
  STUDIO_LAYER_TRIO_BUTTON_ACTIVE_CLASSES as TRIO_BUTTON_ACTIVE_CLASSES,
  STUDIO_LAYER_TRIO_BUTTON_BASE_CLASS as TRIO_BUTTON_BASE_CLASS,
  STUDIO_LAYER_TRIO_BUTTON_INACTIVE_CLASS as TRIO_BUTTON_INACTIVE_CLASS,
  studioLayerRowSurfaceClass,
} from "./studio-layer-navigator-row-ui";
import "./studio-layer-navigator-depth.css";
import {
  buildStudioLayerPaletteStatuses,
  resolveStudioLayerSemanticKind,
  STUDIO_LAYER_SEMANTIC_KIND_CLASSES,
  visibleStudioLayerPaletteStatuses,
} from "./studio-layer-palette-visual";

import type { LayerSelectionDropSide } from "./layers";
import { studioLiveOwnerName, studioLiveOwnershipStatus } from "../live/studio-live-layer-ownership";
import type { StudioLiveLayerOwnership } from "../live/studio-live-layer-ownership";
import type { StudioLayerExpressionColorSettings } from "./studio-layer-expression-color";
import type { StudioLayerKind, StudioLayerNavigatorItem } from "./studio-layer-navigator";
import type {
  CompositionEvent as ReactCompositionEvent,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactNode,
  TouchEvent as ReactTouchEvent,
} from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export interface LayerNavigatorRowHandlers {
  onRowFocus: (key: string) => void;
  onRowKeyDown: (event: ReactKeyboardEvent<HTMLElement>, key: string) => void;
  onRowCompositionEnd?: (
    event: ReactCompositionEvent<HTMLElement>,
    key: string
  ) => void;
  onRowClick: (event: ReactMouseEvent<HTMLElement>, itemId: string) => void;
  onRowDoubleClick: (
    event: ReactMouseEvent<HTMLElement>,
    itemId: string,
    label: string
  ) => void;
  onToggleItemHidden: (itemId: string, hidden: boolean) => void;
  onToggleItemLocked: (itemId: string, locked: boolean) => void;
  /** `opacity` is 0–1. */
  onSetItemOpacity: (itemId: string, opacity: number) => void;
  /** `opacity` is 0–1. Mid-scrub sample: apply to the canvas now, coalesce into one undo step. */
  onPreviewItemOpacity: (itemId: string, opacity: number) => void;
  onOpenItemActionMenu: (
    event: ReactMouseEvent<HTMLButtonElement>,
    itemId: string
  ) => void;
  /** 화면에서만 파란 선으로 보기. 주지 않으면 단추도 없다. */
  onToggleItemLayerColorTint?: (itemId: string, enabled: boolean) => void;
  /** T9 레이어 트리오(클리핑 마스크 · 알파 잠금 · 참조 레이어) 빠른 토글. */
  onToggleItemClipBelow?: (itemId: string, clipBelow: boolean) => void;
  onToggleItemAlphaLock?: (itemId: string, alphaLocked: boolean) => void;
  onToggleItemReference?: (itemId: string, fillReference: boolean) => void;
  /** T9 우측 스와이프 다중 선택 토글 / 핀치 병합. */
  onToggleItemMultiSelect?: (itemId: string) => void;
  onPinchMergeItem?: (itemId: string) => void;
  onItemDragStart?: (event: ReactDragEvent<HTMLElement>, itemId: string, key: string) => void;
  onItemDragEnd?: () => void;
  onItemDragOver?: (event: ReactDragEvent<HTMLElement>, itemId: string, key: string) => void;
  onItemDragLeave?: (event: ReactDragEvent<HTMLElement>, key: string) => void;
  onItemDrop?: (event: ReactDragEvent<HTMLElement>) => void;
  registerRowRef: (key: string, node: HTMLElement | null) => void;
}

export type StudioLayerExpressionColorProp = Parameters<
  typeof normalizeStudioLayerExpressionColorSettings
>[0];

export interface StudioLayerNavigatorItemWithExpression
  extends StudioLayerNavigatorItem {
  readonly expressionColor?: StudioLayerExpressionColorProp;
}

export interface StudioLayerNavigatorItemRowProps {
  item: StudioLayerNavigatorItemWithExpression;
  rowKey: string;
  level: number;
  kind: Exclude<StudioLayerKind, "all">;
  groupName: string | null;
  effectivelyHidden: boolean;
  locallyHidden: boolean;
  effectivelyLocked: boolean;
  statusLabel: string;
  selected: boolean;
  current: boolean;
  selectionCount: number;
  tabStop: boolean;
  renameInput: ReactNode | null;
  mobileMultiSelect: boolean;
  readOnly: boolean;
  hiddenByGroup: boolean;
  lockedByGroup: boolean;
  actionOpen: boolean;
  actionPopoverId: string;
  stableHandlers: LayerNavigatorRowHandlers;
  /**
   * CSP 레이어 속성(표현색·레이어 컬러·수채 경계) 투영. 생략 시 `item.expressionColor`를 읽는다.
   * evidence_id: ev_af42bc7907f5e98eacfcb3b02c9c7f14cbf6c06dd0234d34033ff0059556946b
   */
  expressionColor?: StudioLayerExpressionColorProp;
  /**
   * Live collaboration ownership for this layer. Null/undefined when free or offline.
   * Peer ownership blocks local opacity/lock controls until the lease ends.
   */
  liveOwnership?: StudioLiveLayerOwnership | null;
  dragEnabled?: boolean;
  dropSide?: LayerSelectionDropSide | null;
  /** 중앙 40% 클리핑 슬롯 드롭 활성 상태. */
  dropClipTarget?: boolean;
  dragHelpId?: string;
  /** 최하단(zIndex === 0)이 아닐 때 true. false면 클리핑 마스크·핀치 병합 불가. */
  canClipBelow?: boolean;
}

/**
 * A row stays memoized even when the parent rebuilds its result list. The parent passes only the
 * stable item reference, primitive projections, and an identity-stable handler bridge so a settled
 * document commit rerenders the rows that actually changed.
 */
export const StudioLayerNavigatorItemRow = memo(
  function StudioLayerNavigatorItemRow({
    item,
    rowKey,
    level,
    kind,
    groupName,
    effectivelyHidden,
    locallyHidden,
    effectivelyLocked,
    statusLabel,
    selected,
    current,
    selectionCount,
    tabStop,
    renameInput,
    mobileMultiSelect,
    readOnly,
    hiddenByGroup,
    lockedByGroup,
    actionOpen,
    actionPopoverId,
    stableHandlers,
    expressionColor,
    liveOwnership = null,
    dragEnabled = false,
    dropSide = null,
    dropClipTarget = false,
    dragHelpId,
    canClipBelow = item.zIndex > 0,
  }: StudioLayerNavigatorItemRowProps) {
    const bt = useBilingual("studio.layerRow");
    const named = (ko: string, en: string) => formatI18nTemplate(bt(ko, en), { name: item.label });
    const touchGestureRef = useRef<LayerRowTouchGestureSession | null>(null);
    const Icon = STUDIO_LAYER_NAVIGATOR_KIND_ICONS[kind];
    const peerBlocked = liveOwnership?.blocksLocalEdit === true;
    const rawExpressionColor = expressionColor ?? item.expressionColor;
    const normalizedExpression: StudioLayerExpressionColorSettings | null =
      rawExpressionColor && !isIdentityStudioLayerExpressionColorSettings(rawExpressionColor)
        ? normalizeStudioLayerExpressionColorSettings(rawExpressionColor)
        : null;
    const previewSwatchRgb = normalizedExpression
      ? (() => {
          const sample = evaluateLayerExpressionColor(
            { width: 2, height: 1, data: new Uint8ClampedArray([16, 16, 16, 255, 240, 240, 240, 255]) },
            normalizedExpression,
          );
          return `rgb(${sample.data[0]}, ${sample.data[1]}, ${sample.data[2]})`;
        })()
      : null;
    const expressionSummary = describeStudioLayerExpressionColorSummary(rawExpressionColor, bt);
    const liveStatusLabel = liveOwnership ? studioLiveOwnershipStatus(liveOwnership, bt) : null;
    const displayedStatusLabel = [
      statusLabel || null,
      liveStatusLabel,
      locallyHidden ? bt("나만 숨김", "hidden for me") : null,
    ]
      .filter(Boolean)
      .join(", ");
    const semanticKind = resolveStudioLayerSemanticKind(item);
    const colorLabel = item.color ? `${bt("색 라벨", "color label")} ${studioLayerColorName(bt, item.color)}` : undefined;
    const accessibleMetadata = [
      current ? bt("현재 작업 레이어", "current layer") : selected ? bt("다중 선택됨", "multi-selected") : null,
      studioLayerSemanticKindName(bt, semanticKind),
      groupName ? `${bt("그룹", "group")} ${groupName}` : null,
      item.role ? `${bt("역할", "role")} ${studioLayerRoleName(bt, item.role)}` : null,
      item.color ? colorLabel : null,
      expressionSummary,
      displayedStatusLabel || null,
    ]
      .filter(Boolean)
      .join(", ");
    const visuallyHidden = effectivelyHidden || locallyHidden;
    const isNested = level > 1;
    const isClipped = item.clipBelow === true;
    const depthRailKind = isNested && isClipped ? "folder-clip" : isClipped ? "clip" : isNested ? "folder" : null;
    const multipleSelection = selectionCount > 1;
    const showSelectionMarker = current || selected || mobileMultiSelect || multipleSelection;
    const selectionState = current ? "current" : selected ? "selected" : "none";
    const statuses = buildStudioLayerPaletteStatuses({
      effectivelyHidden,
      locallyHidden,
      effectivelyLocked,
      fillReference: item.fillReference,
      masked: item.masked,
      maskEnabled: item.maskEnabled,
      clipBelow: item.clipBelow,
      alphaLocked: item.alphaLocked,
      aiGenerated: item.aiGenerated,
      animated: item.animated,
    });
    const visibleStatuses = visibleStudioLayerPaletteStatuses(statuses);
    const statusSummary = [
      ...statuses.map((status) => studioLayerStatusName(bt, status)),
      liveStatusLabel,
    ]
      .filter(Boolean)
      .join(", ");
    const committedOpacityPercent = Math.round(
      Math.min(1, Math.max(0, item.opacity ?? 1)) * 100
    );
    const liveOwnerInitial =
      (liveOwnership?.ownerDisplayName?.trim() && studioLiveOwnerName(liveOwnership.ownerDisplayName, bt).trim().charAt(0)) ||
      (liveOwnership?.kind === "self" ? bt("나", "Me") : "·");
    const showLiveOwnershipBadge =
      liveOwnership != null && liveOwnership.kind !== "free";
    // One scrub gesture must be one undo step — and the canvas must follow the pointer while it
    // happens. Mid-scrub samples go to the document as `live` previews that the editor coalesces
    // under one history key, so the pixels move in real time and ⌘Z still rewinds the whole
    // gesture at once. The draft is kept because a rejected preview (locked page, save in flight)
    // never comes back as `item.opacity`, and the row must still track the pointer.
    const [opacityDraft, setOpacityDraft] = useState<number | null>(null);
    const [trioGuideOpen, setTrioGuideOpen] = useState(false);
    // 알파 잠금과 채우기 참조는 이미지 레이어의 픽셀만 읽는다. 다른 레이어에 적으면 저장이 거절되거나 아무 일도 하지 않는다.
    const hasPixels = item.type === "image";
    const [gestureFeedback, setGestureFeedback] = useState<string | null>(null);
    const flashGesture = (msg: string) => { setGestureFeedback(msg); globalThis.setTimeout(() => setGestureFeedback((cur) => (cur === msg ? null : cur)), 1300); };
    const opacityPercent = opacityDraft ?? committedOpacityPercent;
    const toTouchPoints = (list: ReactTouchEvent<HTMLElement>["touches"]): LayerRowTouchPoint[] =>
      Array.from({ length: list.length }, (_, idx) => {
        const pt = typeof list.item === "function" ? list.item(idx) : (list as unknown as readonly Touch[])[idx];
        return pt ? { identifier: pt.identifier, clientX: pt.clientX, clientY: pt.clientY } : null;
      }).filter((pt): pt is LayerRowTouchPoint => pt !== null);
    const trioDisabled = readOnly || effectivelyLocked || peerBlocked;
    const handleTrioToggle = (flag: "clippingMask" | "alphaLock" | "reference") => {
      const nextValue = evaluateLayerRowTrioToggle({
        id: item.id, label: item.label, locked: trioDisabled, selected, opacity: committedOpacityPercent / 100,
        clipBelow: item.clipBelow, alphaLocked: item.alphaLocked, fillReference: item.fillReference, flag,
        canClipBelow: canClipBelow || item.clipBelow === true,
      });
      if (nextValue === null) return;
      if (flag === "clippingMask") stableHandlers.onToggleItemClipBelow?.(item.id, nextValue);
      else if (flag === "alphaLock") stableHandlers.onToggleItemAlphaLock?.(item.id, nextValue);
      else stableHandlers.onToggleItemReference?.(item.id, nextValue);
    };
    const handleRowTouchStart = (event: ReactTouchEvent<HTMLElement>) => {
      if (readOnly || peerBlocked) return;
      touchGestureRef.current = startLayerRowTouchGesture(toTouchPoints(event.touches), committedOpacityPercent / 100);
    };
    const handleRowTouchMove = (event: ReactTouchEvent<HTMLElement>) => {
      const session = touchGestureRef.current;
      if (!session || readOnly || peerBlocked) return;
      const result = stepLayerRowTouchMove(session, toTouchPoints(event.touches), {
        id: item.id, label: item.label, locked: effectivelyLocked, selected, canMergeDown: canClipBelow,
      });
      if (result.kind === "merged") { stableHandlers.onPinchMergeItem?.(item.id); flashGesture(bt("아래 레이어와 합침", "Merged with layer below")); }
      else if (result.kind === "opacity-changed") {
        const pct = Math.round(result.opacity * 100);
        setOpacityDraft(pct);
        stableHandlers.onPreviewItemOpacity(item.id, result.opacity);
        flashGesture(`${bt("불투명도", "Opacity")} ${pct}%`);
      }
    };
    const handleRowTouchEnd = (event: ReactTouchEvent<HTMLElement>) => {
      const session = touchGestureRef.current;
      if (!session) return;
      if (event.touches.length > 0) return;
      touchGestureRef.current = null;
      const changed = toTouchPoints(event.changedTouches)[0];
      const result = finishLayerRowTouchEnd(session, changed, { id: item.id, label: item.label, locked: effectivelyLocked, selected });
      if (result.kind === "opacity-changed") { setOpacityDraft(null); stableHandlers.onSetItemOpacity(item.id, result.opacity); }
      else if (result.kind === "toggled-lock" && !lockedByGroup) { stableHandlers.onToggleItemLocked(item.id, result.locked); flashGesture(result.locked ? bt("레이어 잠금", "Layer locked") : bt("잠금 해제", "Unlocked")); }
      else if (result.kind === "toggled-select") { stableHandlers.onToggleItemMultiSelect?.(item.id); flashGesture(bt("다중 선택 전환", "Selection changed")); }
    };

    const hasTrioHandlers = Boolean(
      stableHandlers.onToggleItemClipBelow ||
      stableHandlers.onToggleItemAlphaLock ||
      stableHandlers.onToggleItemReference
    );
    const showTrioControls = hasTrioHandlers && (current || selected);
    // 눌러도 캔버스가 달라지지 않는 레이어에는 내지 않는다.
    const showColorTintToggle = stableHandlers.onToggleItemLayerColorTint !== undefined && item.canShowColor !== false
      && (current || selected || normalizedExpression?.layerColorTint.enabled === true || !hasTrioHandlers);
    const showAuxBar = showTrioControls || showColorTintToggle || gestureFeedback !== null;
    const trioEntries = showTrioControls
      ? ([
          stableHandlers.onToggleItemClipBelow && {
            flag: "clippingMask" as const, active: item.clipBelow === true,
            disabled: trioDisabled || (!item.clipBelow && (!canClipBelow || item.type === "frame")),
            label: bt("클리핑", "Clip"), icon: LayerClipMaskIcon, iconActiveClass: "text-fg",
            ariaLabel: item.clipBelow
              ? named("{name} 아래 모양에 가두기 해제 (클리핑 마스크)", "{name}: stop clipping (clipping mask)")
              : named("{name} 아래 모양에 가두기 (클리핑 마스크)", "{name}: clip to layer below (clipping mask)"),
            title: item.type === "frame"
              ? bt("컷은 다른 레이어를 담는 틀이라 아래 레이어에 클리핑할 수 없어요", "A panel holds other layers, so it can't be clipped to the layer below")
              : canClipBelow
                ? bt("클리핑: 아래 레이어의 그림 모양 안에만 얹혀 보여요", "Clip: shows only inside what's drawn on the layer below")
                : bt("맨 아래 레이어는 아래 기준 레이어가 없어 클리핑할 수 없어요", "The bottom layer can't be clipped because nothing is below it"),
          },
          stableHandlers.onToggleItemAlphaLock && {
            flag: "alphaLock" as const, active: item.alphaLocked === true, disabled: trioDisabled || (!hasPixels && !item.alphaLocked),
            label: bt("알파 잠금", "Alpha lock"), icon: LayerAlphaLockIcon, iconActiveClass: "text-accent",
            ariaLabel: item.alphaLocked
              ? named("{name} 칠한 안쪽만 잠금 해제 (알파 잠금)", "{name}: paint anywhere again (turn off alpha lock)")
              : named("{name} 칠한 안쪽만 잠금 (알파 잠금)", "{name}: paint only over what's there (alpha lock)"),
            title: hasPixels ? bt("알파 잠금: 이미 칠한 선·면 안쪽에만 덧칠되고 투명 바깥은 보호돼요", "Alpha lock: paints only over lines and fills that are already there; transparent areas stay clean")
              : bt("알파 잠금은 픽셀이 있는 이미지 레이어에서만 쓸 수 있어요", "Alpha lock works only on image layers, which have pixels"),
          },
          stableHandlers.onToggleItemReference && {
            flag: "reference" as const, active: item.fillReference === true, disabled: trioDisabled || !hasPixels,
            label: bt("참조", "Reference"), icon: LayerReferenceIcon, iconActiveClass: "text-cool",
            ariaLabel: item.fillReference
              ? named("{name} 채우기 경계 기준 해제 (참조 레이어)", "{name}: stop using as the fill boundary (reference layer)")
              : named("{name} 채우기 경계 기준 (참조 레이어)", "{name}: use as the fill boundary (reference layer)"),
            title: hasPixels ? bt("참조: 다른 레이어에서 채우기·자동 명암 시 경계선 기준으로 삼아요", "Reference: fills and auto shading on other layers stop at these lines")
              : bt("참조로 쓸 수 있는 것은 이미지 레이어예요", "Only image layers can be a fill reference"),
          },
        ] as const).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
      : [];

    return (
      <li role="none">
        <div
          id={`studio-layer-${item.id}`}
          ref={(node) => stableHandlers.registerRowRef(rowKey, node)}
          role="treeitem"
          aria-level={level}
          aria-selected={selected}
          aria-current={current ? "true" : undefined}
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home End Shift+ArrowUp Shift+ArrowDown Shift+Home Shift+End Shift+Space Enter Space F2 Shift+F10 Control+A Meta+A Control+G Meta+G Shift+Control+G Shift+Meta+G Control+Alt+G Meta+Alt+G Control+] Meta+] Shift+Control+] Shift+Meta+] Control+[ Meta+[ Shift+Control+[ Shift+Meta+[ Alt+ArrowUp Alt+ArrowDown Shift+Alt+ArrowUp Shift+Alt+ArrowDown"
          aria-label={`${item.label}, ${accessibleMetadata}`}
          tabIndex={tabStop ? 0 : -1}
          onFocus={() => stableHandlers.onRowFocus(rowKey)}
          onKeyDown={(event) => stableHandlers.onRowKeyDown(event, rowKey)}
          onCompositionEnd={(event) => stableHandlers.onRowCompositionEnd?.(event, rowKey)}
          onClick={(event) => stableHandlers.onRowClick(event, item.id)}
          onDoubleClick={(event) => stableHandlers.onRowDoubleClick(event, item.id, item.label)}
          onDragOver={(event) => stableHandlers.onItemDragOver?.(event, item.id, rowKey)}
          onDragLeave={(event) => stableHandlers.onItemDragLeave?.(event, rowKey)}
          onDrop={(event) => stableHandlers.onItemDrop?.(event)}
          onTouchStart={handleRowTouchStart}
          onTouchMove={handleRowTouchMove}
          onTouchEnd={handleRowTouchEnd}
          onTouchCancel={() => { touchGestureRef.current = null; setOpacityDraft(null); }}
          className={cn(
            "@container/layerrow group/layer relative flex min-h-11 min-w-0 flex-col gap-1 rounded-lg border px-1 py-0.5 text-left transition-[border-color,background-color,opacity,translate,scale] duration-150 [contain-intrinsic-size:44px] [content-visibility:auto] motion-reduce:transition-none max-lg:py-1 pointer-coarse:min-h-11 pointer-coarse:py-1 pointer-coarse:select-none [-webkit-touch-callout:none]",
            // 잡은 행: 2% 커지며 들리고 그림자가 생긴다(그림자는 가상요소 opacity만 바꾼다). 모션을 줄이면 훅이 표시를 달지 않는다.
            "after:pointer-events-none after:absolute after:inset-0 after:rounded-lg after:opacity-0 after:shadow-lg after:transition-opacity after:duration-150 data-[studio-layer-lifted=true]:z-10 data-[studio-layer-lifted=true]:scale-[1.02] data-[studio-layer-lifted=true]:bg-raised data-[studio-layer-lifted=true]:after:opacity-100 data-[studio-layer-touch-lifted=true]:bg-raised data-[studio-layer-lifted=true]:[content-visibility:visible]",
            studioLayerRowSurfaceClass({ current, selected, isNested, isClipped, visuallyHidden, effectivelyLocked }),
            dropClipTarget && "ring-2 ring-accent/80 bg-accent-soft/45",
            STUDIO_LAYER_NAVIGATOR_FOCUS_RING
          )}
          data-studio-layer-row="true"
          data-studio-layer-depth={level}
          data-studio-layer-clipped={isClipped ? "true" : "false"}
          data-studio-layer-hidden={visuallyHidden ? "true" : "false"}
          data-studio-layer-locked={effectivelyLocked ? "true" : "false"}
          data-studio-layer-selected={selected ? "true" : "false"}
          data-studio-layer-selection-state={selectionState}
          data-studio-layer-local-hidden={locallyHidden ? "true" : "false"}
          data-studio-live-ownership={showLiveOwnershipBadge ? liveOwnership!.kind : "free"}
          data-studio-live-ownership-blocked={peerBlocked ? "true" : "false"}
          data-studio-layer-drop-side={dropSide ?? undefined}
          data-studio-layer-drop-zone={dropClipTarget ? "clip-to-target" : dropSide === "front" ? "before" : dropSide === "back" ? "after" : undefined}
          data-studio-layer-expression-mode={normalizedExpression?.expressionMode ?? undefined}
          data-studio-layer-color-tint={normalizedExpression?.layerColorTint.enabled ? "true" : undefined}
        >
          {depthRailKind ? (
            <span
              aria-hidden
              data-studio-layer-depth-rail={depthRailKind}
              className={cn(
                "pointer-events-none absolute inset-y-1 left-1.5 flex items-stretch gap-1",
                depthRailKind === "folder" && "w-px rounded-full bg-line-strong/65",
                depthRailKind === "clip" && "w-0.5 rounded-full bg-accent/80",
              )}
            >
              {depthRailKind === "folder-clip" ? (
                <><span data-studio-layer-depth-rail-segment="folder" className="w-px rounded-full bg-line-strong/65" /><span data-studio-layer-depth-rail-segment="clip" className="w-0.5 rounded-full bg-accent/80" /></>
              ) : null}
            </span>
          ) : null}
          {dropSide ? (
            <span
              aria-hidden
              data-studio-layer-drop-indicator={dropSide}
              className={cn(
                // 행 안쪽에 긋는다: 행은 content-visibility(페인트 격리)라 바깥으로 나간 선은 잘려 보이지 않는다.
                "pointer-events-none absolute inset-x-0.5 z-20 h-1 rounded-full bg-accent ring-1 ring-panel",
                dropSide === "front" ? "top-0" : "bottom-0"
              )}
            />
          ) : dropClipTarget ? (
            <span aria-hidden data-studio-layer-drop-indicator="clip-to-target" className="pointer-events-none absolute right-2 top-1/2 z-20 inline-flex -translate-y-1/2 items-center gap-1 rounded-md bg-accent px-2 py-0.5 text-xs font-bold text-on-accent">
              <CornerDownRight size={11} aria-hidden />{bt("클리핑 연결", "Clip here")}
            </span>
          ) : null}
          <div
            data-studio-layer-row-primary="true"
            // 좁은 행에서는 간격·선택 표시·딱지부터 접어 이름 폭(5rem)을 지킨다.
            // 끄는 동안 비켜 주는 4px 때문에 포인터 밑 요소가 바뀌면 놓기가 취소된다. 그동안은 행만 포인터를 받는다.
            className="in-data-[studio-layer-reorder-motion=on]:pointer-events-none flex min-h-11 min-w-0 items-center gap-1 @max-[23rem]/layerrow:gap-0 [@media(pointer:fine)]:@max-[21.5rem]/layerrow:flex-wrap transition-[translate] duration-[var(--motion-fast)] motion-reduce:transition-none in-data-[studio-layer-reorder-motion=on]:group-data-[studio-layer-drop-side=front]/layer:translate-y-1 in-data-[studio-layer-reorder-motion=on]:group-data-[studio-layer-drop-side=back]/layer:-translate-y-1"
          >
            <span
              aria-hidden
              data-studio-layer-selection-marker={selectionState}
              className={cn(
                "grid size-5 shrink-0 place-items-center rounded-md border transition-colors duration-150 motion-reduce:transition-none @max-[23rem]/layerrow:mx-0.5",
                // 좁은 행에서는 선택 표시와 종류 그림이 한 자리를 나눠 쓴다(종류는 이름 아래 글자로 남는다).
                !showSelectionMarker && "@max-[23rem]/layerrow:hidden",
                current
                  ? "border-accent bg-accent text-on-accent shadow-sm"
                  : selected
                    ? "border-accent/80 bg-accent-soft text-accent"
                    : mobileMultiSelect || multipleSelection
                      ? "border-line-strong bg-card text-transparent"
                      : "border-transparent bg-transparent text-transparent group-hover/layer:border-line"
              )}
            >
              {current ? <CircleDot size={13} strokeWidth={2.25} /> : selected ? <Check size={13} strokeWidth={2.5} /> : null}
            </span>
            <button
              type="button"
              tabIndex={-1}
              draggable={dragEnabled}
              disabled={!dragEnabled}
              data-layer-row-control
              data-studio-layer-drag-handle="item"
              onClick={(event) => event.stopPropagation()}
              onDragStart={(event) => {
                // 끌기 그림을 손잡이 아이콘이 아니라 행 전체로 — 무엇을 잡았는지 보이게.
                const row = event.currentTarget.closest<HTMLElement>("[data-studio-layer-row]");
                if (row) event.dataTransfer?.setDragImage?.(row, 16, Math.min(22, row.offsetHeight / 2));
                stableHandlers.onItemDragStart?.(event, item.id, rowKey);
              }}
              onDragEnd={() => stableHandlers.onItemDragEnd?.()}
              aria-label={named("{name} 레이어 끌어 순서 변경", "Drag {name} to reorder")}
              aria-describedby={dragHelpId}
              title={dragEnabled ? bt("끌어서 순서를 바꾸거나 그룹으로 이동", "Drag to reorder or move into a group") : undefined}
              className={cn(
                "hidden min-h-11 min-w-11 shrink-0 cursor-grab place-items-center rounded text-fg-2 hover:bg-raised hover:text-fg active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-45 [@media(pointer:fine)]:grid",
                STUDIO_LAYER_NAVIGATOR_FOCUS_RING
              )}
            >
              <GripVertical size={13} aria-hidden />
            </button>
            {item.color ? (
              <span
                aria-label={colorLabel}
                className={cn("h-5 w-1.5 shrink-0 rounded-full shadow-sm @max-[23rem]/layerrow:absolute @max-[23rem]/layerrow:inset-y-2 @max-[23rem]/layerrow:left-0 @max-[23rem]/layerrow:h-auto @max-[23rem]/layerrow:w-1", COLOR_DOT_CLASS[item.color])}
              />
            ) : null}
            {isClipped ? (
              <CornerDownRight size={11} strokeWidth={2.25} aria-hidden data-studio-layer-clip-indicator="true" className="shrink-0 text-accent @max-[23rem]/layerrow:hidden" />
            ) : null}
            <span
              data-studio-layer-thumbnail="true"
              className={cn(
                "grid size-7 shrink-0 place-items-center rounded-lg bg-raised/90 text-fg-2 @max-[23rem]/layerrow:size-6",
                STUDIO_LAYER_THUMBNAIL_FRAME_CLASS,
                showSelectionMarker && "@max-[23rem]/layerrow:hidden",
                (visuallyHidden || effectivelyLocked) && !selected && "bg-panel text-fg-2",
                selected && "bg-accent-soft/45 text-accent outline-accent/55 dark:outline-accent/65"
              )}
              aria-hidden
            >
              <Icon size={13} strokeWidth={1.75} />
            </span>
            <span className="flex min-w-0 flex-1 items-center gap-1 px-0.5">
              <span data-studio-layer-name-cell="true" className="min-w-20 flex-1">
                {renameInput ?? (
                  <span
                    className={cn(
                      "block truncate text-xs font-semibold",
                      selected ? "text-fg" : "text-fg-2",
                      visuallyHidden && "line-through decoration-fg-2/80"
                    )}
                  >
                    {item.label}
                  </span>
                )}
                <span className={cn(
                  "flex min-w-0 items-center gap-1 overflow-hidden text-xs lg:text-xs",
                  selected ? "text-fg" : "text-fg-2"
                )}>
                  <span
                    data-studio-layer-kind-badge={semanticKind}
                    className={cn(
                      "inline-flex h-4 shrink-0 items-center rounded border px-1 text-xs font-bold leading-none",
                      STUDIO_LAYER_SEMANTIC_KIND_CLASSES[semanticKind]
                    )}
                  >
                    {studioLayerSemanticKindName(bt, semanticKind)}
                  </span>
                  {groupName ? <span className="truncate">{groupName}</span> : null}
                  {item.role ? (
                    <span className="shrink-0 rounded bg-raised px-1 py-0.5">{studioLayerRoleName(bt, item.role)}</span>
                  ) : null}
                  {normalizedExpression && normalizedExpression.expressionMode !== "color" ? (
                    <span
                      data-studio-layer-expression-badge={normalizedExpression.expressionMode}
                      className="shrink-0 rounded border border-line-strong bg-card px-1 py-0.5 font-semibold tabular-nums [word-break:keep-all]"
                    >
                      {bt(STUDIO_LAYER_EXPRESSION_MODE_BADGES[normalizedExpression.expressionMode], STUDIO_LAYER_EXPRESSION_MODE_EN[normalizedExpression.expressionMode])}
                    </span>
                  ) : null}
                  {normalizedExpression?.layerColorTint.enabled ? (
                    <span
                      data-studio-layer-color-tint-badge="true"
                      data-studio-layer-expression-preview-rgb={previewSwatchRgb ?? undefined}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-cool/35 bg-cool/10 px-1 py-0.5 text-cool [word-break:keep-all]"
                    >
                      <span
                        aria-hidden
                        className="size-2 rounded-full border border-on-scrim/25"
                        style={{ backgroundColor: previewSwatchRgb ?? normalizedExpression.layerColorTint.mainColor }}
                      />
                      {bt("컬러", "Color")}
                    </span>
                  ) : null}
                  {normalizedExpression?.watercolorEdge.enabled &&
                  normalizedExpression.watercolorEdge.opacity > 0 &&
                  normalizedExpression.watercolorEdge.darkness > 0 ? (
                    <span
                      data-studio-layer-watercolor-edge-badge="true"
                      className="inline-flex shrink-0 items-center gap-0.5 rounded border border-accent/35 bg-accent-soft/35 px-1 py-0.5 text-accent [word-break:keep-all]"
                    >
                      <Droplets size={9} aria-hidden />
                      {bt("수채", "Watercolor")}
                    </span>
                  ) : null}
                  {visibleStatuses.visible.length > 0 ? (
                    <span
                      data-studio-layer-status-strip="true"
                      aria-label={statusSummary}
                      title={statusSummary}
                      className="inline-flex max-w-[4.25rem] shrink-0 items-center gap-0.5 overflow-hidden"
                    >
                      {visibleStatuses.visible.map((status) => {
                        const StatusIcon = STATUS_ICONS[status.kind];
                        return (
                          <span
                            key={status.kind}
                            data-studio-layer-status={status.kind}
                            aria-hidden
                            className={cn("grid size-4 shrink-0 place-items-center rounded border", STATUS_CLASSES[status.kind])}
                          >
                            <StatusIcon size={10} strokeWidth={2} />
                          </span>
                        );
                      })}
                      {visibleStatuses.hiddenCount > 0 ? (
                        <span
                          aria-hidden
                          data-studio-layer-status-overflow={visibleStatuses.hiddenCount}
                          className="inline-flex h-4 shrink-0 items-center rounded border border-line bg-card px-1 text-xs font-bold tabular-nums text-fg-2"
                        >
                          +{visibleStatuses.hiddenCount}
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </span>
              </span>
            </span>
            {showLiveOwnershipBadge ? (
              <span
                data-studio-live-ownership-badge={liveOwnership!.kind}
                title={liveStatusLabel ?? undefined}
                aria-label={liveStatusLabel ?? bt("협업 편집 상태", "Live editing status")}
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full border text-xs font-bold leading-none text-on-scrim shadow-sm @max-[23rem]/layerrow:absolute @max-[23rem]/layerrow:left-0 @max-[23rem]/layerrow:top-0 @max-[23rem]/layerrow:size-4",
                  peerBlocked ? "border-on-scrim/25 ring-1 ring-bad/40" : "border-on-scrim/20 ring-1 ring-good/35"
                )}
                style={{ backgroundColor: liveOwnership!.ownerColor ?? "var(--color-fg-3)" }}
              >
                <span aria-hidden>{liveOwnerInitial}</span>
              </span>
            ) : null}
            {/* 마우스용 44px 손잡이가 있는 좁은 행만 작업 버튼을 두 번째 줄로 내려 이름과 조작 영역을 모두 보존한다. 모바일은 기존 1행을 유지한다. */}
            <span className="flex shrink-0 items-center gap-0.5 @max-[23rem]/layerrow:gap-0 [@media(pointer:fine)]:@max-[21.5rem]/layerrow:basis-full [@media(pointer:fine)]:@max-[21.5rem]/layerrow:justify-end">
              <button
                type="button"
                tabIndex={-1}
                data-layer-row-control
                data-studio-layer-row-action="visibility"
                onClick={(event) => {
                  event.stopPropagation();
                  stableHandlers.onToggleItemHidden(item.id, !item.hidden);
                }}
                disabled={readOnly || hiddenByGroup}
                aria-pressed={!effectivelyHidden}
                className={cn(
                  "grid size-11 shrink-0 place-items-center rounded text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:opacity-65",
                  effectivelyHidden && "bg-panel/80 text-fg-2",
                  STUDIO_LAYER_NAVIGATOR_COARSE_TARGET,
                  STUDIO_LAYER_NAVIGATOR_FOCUS_RING
                )}
                aria-label={
                  hiddenByGroup
                    ? named("{name}, 그룹에서 숨김", "{name}, hidden by its group")
                    : item.hidden
                      ? named("{name} 표시", "Show {name}")
                      : named("{name} 숨김", "Hide {name}")
                }
              >
                {effectivelyHidden ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
              <button
                type="button"
                tabIndex={-1}
                data-layer-row-control
                data-studio-layer-row-action="lock"
                onClick={(event) => {
                  event.stopPropagation();
                  stableHandlers.onToggleItemLocked(item.id, !item.locked);
                }}
                disabled={readOnly || lockedByGroup || peerBlocked}
                aria-pressed={effectivelyLocked}
                className={cn(
                  "grid size-11 shrink-0 place-items-center rounded transition-colors hover:bg-raised hover:text-fg disabled:opacity-75",
                  peerBlocked ? "text-bad" : effectivelyLocked ? "bg-accent-soft/35 text-accent" : "text-fg-2",
                  STUDIO_LAYER_NAVIGATOR_COARSE_TARGET,
                  STUDIO_LAYER_NAVIGATOR_FOCUS_RING
                )}
                aria-label={
                  peerBlocked
                    ? `${item.label}, ${liveStatusLabel ?? bt("다른 참가자가 편집 중", "someone else is editing")}`
                    : lockedByGroup
                      ? named("{name}, 그룹에서 잠김", "{name}, locked by its group")
                      : item.locked
                        ? named("{name} 잠금 해제", "Unlock {name}")
                        : named("{name} 잠금", "Lock {name}")
                }
              >
                {peerBlocked ? <Users size={13} /> : effectivelyLocked ? <Lock size={13} /> : <LockOpen size={13} />}
              </button>
              <StudioInlineScrubber
                surface="layer-opacity"
                rowAction="opacity"
                tabIndex={-1}
                label={named("{name} 불투명도", "{name} opacity")}
                value={opacityPercent}
                min={0}
                max={100}
                step={1}
                valueText={`${opacityPercent}%`}
                disabled={readOnly || effectivelyLocked || peerBlocked}
                onChange={(next) => {
                  setOpacityDraft(next);
                  if (next === (opacityDraft ?? committedOpacityPercent)) return;
                  stableHandlers.onPreviewItemOpacity(item.id, next / 100);
                }}
                onCommit={(next) => {
                  // Clearing the draft in the same batch as the mutation means a rejected commit
                  // (read-only page, save in flight) snaps back to the truth instead of lying.
                  const scrubbed = opacityDraft !== null;
                  setOpacityDraft(null);
                  // Settling commit closes the undo coalesce chain even when value matches preview.
                  if (!scrubbed && next === committedOpacityPercent) return;
                  stableHandlers.onSetItemOpacity(item.id, next / 100);
                }}
                className={cn(
                  "grid h-11 min-w-11 shrink-0 place-items-center rounded px-1 text-xs font-bold tabular-nums text-fg-2 transition-colors hover:bg-raised hover:text-fg",
                  (readOnly || effectivelyLocked || peerBlocked) && "opacity-75",
                  // 불투명도 숫자는 '선택 항목' 탭에도 있어, 이름이 잘릴 만큼 좁으면 먼저 접는다.
                  "@max-[20.25rem]/layerrow:hidden",
                  STUDIO_LAYER_NAVIGATOR_COARSE_TARGET,
                  STUDIO_LAYER_NAVIGATOR_FOCUS_RING
                )}
              >
                <span aria-hidden data-studio-layer-opacity-value="true" className="tabular-nums">{opacityPercent}%</span>
              </StudioInlineScrubber>
              <button type="button" tabIndex={-1} data-layer-row-control data-studio-layer-row-action="menu" onClick={(event) => { event.stopPropagation(); stableHandlers.onOpenItemActionMenu(event, item.id); }} aria-haspopup="dialog" aria-expanded={actionOpen} aria-controls={actionPopoverId} aria-label={named("{name} 레이어 작업", "Actions for {name}")}
                className={cn("grid size-11 shrink-0 place-items-center rounded text-fg-2 transition-colors hover:bg-raised hover:text-fg", STUDIO_LAYER_NAVIGATOR_COARSE_TARGET, STUDIO_LAYER_NAVIGATOR_FOCUS_RING)}
              >
                <MoreHorizontal size={15} />
              </button>
            </span>
          </div>
          {showAuxBar ? (
            <div data-studio-layer-trio-bar="true" className="flex min-w-0 flex-wrap items-center gap-1 border-t border-line/40 pt-1">
              {trioEntries.length > 0 ? (
                <span className="flex min-w-0 flex-wrap items-center gap-1" role="group" aria-label={named("{name} 레이어 트리오", "Clip, alpha lock, and reference for {name}")} data-studio-layer-trio-controls="true">
                  {trioEntries.map((entry) => {
                    const TrioIcon = entry.icon;
                    return (
                      <button key={entry.flag} type="button" tabIndex={-1} data-layer-row-control data-studio-layer-trio-action={entry.flag} disabled={entry.disabled} aria-pressed={entry.active} aria-label={entry.ariaLabel} title={entry.title}
                        onClick={(event) => { event.stopPropagation(); handleTrioToggle(entry.flag); }} onDoubleClick={(event) => event.stopPropagation()}
                        className={cn(TRIO_BUTTON_BASE_CLASS, entry.active ? TRIO_BUTTON_ACTIVE_CLASSES[entry.flag] : TRIO_BUTTON_INACTIVE_CLASS, STUDIO_LAYER_NAVIGATOR_COARSE_TARGET, STUDIO_LAYER_NAVIGATOR_FOCUS_RING)}
                      >
                        <TrioIcon className={cn("size-3.5 shrink-0", entry.active ? entry.iconActiveClass : undefined)} />
                        <span>{entry.label}</span>
                      </button>
                    );
                  })}
                  <button type="button" tabIndex={-1} data-layer-row-control aria-expanded={trioGuideOpen} aria-label={bt("클리핑·알파 잠금·참조 차이 설명", "How clip, alpha lock, and reference differ")} title={bt("세 가지 제한 모드 차이 보기", "See how the three modes differ")}
                    onClick={(event) => { event.stopPropagation(); setTrioGuideOpen((prev) => !prev); }} onDoubleClick={(event) => event.stopPropagation()}
                    className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded border border-line/70 bg-card text-fg-3 hover:bg-raised hover:text-fg", trioGuideOpen && "border-accent/50 bg-accent-soft/45 text-accent", STUDIO_LAYER_NAVIGATOR_COARSE_TARGET, STUDIO_LAYER_NAVIGATOR_FOCUS_RING)}
                  >
                    <HelpCircle size={12} aria-hidden />
                  </button>
                </span>
              ) : null}
              {showColorTintToggle ? (
                <button type="button" tabIndex={-1} data-studio-layer-color-tint-toggle="true"
                  aria-pressed={normalizedExpression?.layerColorTint.enabled === true} aria-label={normalizedExpression?.layerColorTint.enabled ? named("{name} 레이어 컬러 끄기", "Turn off layer color for {name}") : named("{name} 레이어 컬러 켜기", "Turn on layer color for {name}")} title={bt("화면에서만 파란 선으로 보여요. 원고와 내보내는 그림의 색은 그대로예요.", "Shows this layer as blue lines on screen only. Your page and exports keep their own colors.")}
                  onClick={(event) => { event.stopPropagation(); stableHandlers.onToggleItemLayerColorTint?.(item.id, normalizedExpression?.layerColorTint.enabled !== true); }}
                  onDoubleClick={(event) => event.stopPropagation()}
                  className={cn(TRIO_BUTTON_BASE_CLASS, normalizedExpression?.layerColorTint.enabled ? TRIO_BUTTON_ACTIVE_CLASSES.colorTint : TRIO_BUTTON_INACTIVE_CLASS, STUDIO_LAYER_NAVIGATOR_COARSE_TARGET, STUDIO_LAYER_NAVIGATOR_FOCUS_RING)}
                >
                  <span aria-hidden className="size-2.5 shrink-0 rounded-full border border-current" style={previewSwatchRgb ? { backgroundColor: previewSwatchRgb } : undefined} />
                  <span>{bt("컬러", "Color")}</span>
                </button>
              ) : null}
              {gestureFeedback ? (
                <span role="status" data-studio-layer-gesture-feedback="true" className="shrink-0 rounded-full border border-accent/45 bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent transition-[transform,opacity] duration-150 motion-reduce:transition-none">
                  {gestureFeedback}
                </span>
              ) : null}
              {trioGuideOpen ? (
                <div role="note" className="mt-1 grid w-full grid-cols-1 gap-1 rounded-lg border border-line/80 bg-card px-2 py-1.5 text-xs text-fg-2 [word-break:keep-all]">
                  <div className="flex items-center gap-1.5"><LayerClipMaskIcon className="size-3.5 shrink-0 text-fg" /><span><strong className="text-fg">{bt("클리핑", "Clip")}</strong>: {bt("아래 모양에 가두기 (새 레이어에 명암 얹기)", "stays inside the shape below (add shading on a new layer)")}</span></div>
                  <div className="flex items-center gap-1.5"><LayerAlphaLockIcon className="size-3.5 shrink-0 text-accent" /><span><strong className="text-fg">{bt("알파 잠금", "Alpha lock")}</strong>: {bt("칠한 안쪽만 잠금 (선 색 바꾸기)", "paints only over what's there (recolor lines)")}</span></div>
                  <div className="flex items-center gap-1.5"><LayerReferenceIcon className="size-3.5 shrink-0 text-cool" /><span><strong className="text-fg">{bt("참조", "Reference")}</strong>: {bt("채우기 경계 기준 (선화 지정)", "sets where fills stop (use your line art)")}</span></div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </li>
    );
  }
);
