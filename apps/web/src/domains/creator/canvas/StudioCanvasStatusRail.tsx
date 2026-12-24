import { ArrowDownToLine, ArrowUpToLine, AlignCenter, AlignCenterHorizontal, AlignEndHorizontal, AlignHorizontalDistributeCenter, AlignLeft, AlignRight, AlignStartHorizontal, AlignVerticalDistributeCenter, Combine, FlipHorizontal2, FlipVertical2, FolderMinus, FolderPlus, Lock, LockOpen, PaintBucket, ScanSearch, type LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { studioSelectionCommandsInOptionRow, useStudioDrawingClarity } from "../studio-cuttoon-editor/StudioDrawingClarityContext";
import { presentStudioAutosaveDocumentLeadership, type StudioAutosaveDocumentLeadershipBasis, type StudioAutosaveDocumentRole } from "../storage/autosave-document-leader";
import { StudioRecoveryNotice } from "./StudioRecoveryNotice";
import { observeStudioCanvasNoticePlacement } from "./studio-canvas-notice-placement";
import { useStudioRejectedStrokeStorageError } from "../workspace/use-studio-reliability-status";
import { StudioReliabilityStatusRail, StudioStrokeRecoveryReadNotice } from "../StudioReliabilityStatusRail";
import { StudioToolHintTarget } from "../inspector/StudioToolHint";
import { StudioObjectLassoToggle } from "../selection/StudioObjectLassoToggle";
import { cn } from "@/shared/lib/utils";
import { useIsMobile } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const SELECTION_LAYOUT_HINTS = {
  group: {
    id: "selection-layout-group",
    title: "선택 요소 그룹화", titleEn: "Group selection",
    description: "선택한 요소 2개 이상을 한 조작 단위로 묶고, 만든 그룹을 계속 선택한 상태로 둬요.", descriptionEn: "Groups two or more selected elements into one unit and keeps the new group selected.",
    preview: "selection-layout",
    previewVariant: "group",
    tip: "그룹은 함께 이동·변형되며 레이어 패널에서 한 번에 잠그거나 다시 해제할 수 있어요.", tipEn: "A group moves and transforms together, and you can lock or unlock it at once in the Layers panel.",
  },
  ungroup: {
    id: "selection-layout-ungroup",
    title: "그룹 해제", titleEn: "Ungroup",
    description: "선택한 그룹의 요소는 그대로 두고, 함께 묶인 관계만 해제해요.", descriptionEn: "Keeps the elements and removes only the grouping.",
    tip: "요소의 위치와 앞뒤 순서는 바뀌지 않으며 한 번에 실행 취소할 수 있어요.", tipEn: "Positions and stacking order stay the same, and one undo reverts it.",
  },
  lock: {
    id: "selection-layout-lock",
    title: "선택 잠금", titleEn: "Lock selection",
    description: "선택 요소를 실수로 이동하거나 변형하지 않도록 한 번에 잠가요.", descriptionEn: "Locks the selection so it can't be moved or transformed by accident.",
    tip: "그룹 전체를 선택했다면 그룹 잠금으로 저장되어 새 멤버에도 일관되게 적용돼요.", tipEn: "If a whole group is selected, it is saved as a group lock and covers new members too.",
  },
  unlock: {
    id: "selection-layout-unlock",
    title: "선택 잠금 해제", titleEn: "Unlock selection",
    description: "선택 요소 또는 그룹의 잠금을 한 번에 풀어 다시 편집할 수 있게 해요.", descriptionEn: "Unlocks the selected elements or group so you can edit them again.",
  },
  front: {
    id: "selection-layout-front",
    title: "맨 앞으로", titleEn: "Bring to front",
    description: "선택한 요소와 완전한 그룹을 상대 순서 그대로 문서 맨 앞으로 옮겨요.", descriptionEn: "Moves the selected elements and whole groups to the front, keeping their order.",
  },
  back: {
    id: "selection-layout-back",
    title: "맨 뒤로", titleEn: "Send to back",
    description: "선택한 요소와 완전한 그룹을 상대 순서 그대로 문서 맨 뒤로 옮겨요.", descriptionEn: "Moves the selected elements and whole groups to the back, keeping their order.",
  },
  left: {
    id: "selection-layout-align-left",
    title: "왼쪽 정렬", titleEn: "Align left",
    description:
      "하나만 선택하면 포함 패널(없으면 캔버스)의 왼쪽에, 여러 개면 선택 범위의 왼쪽 끝에 맞춰요.", descriptionEn: "One item aligns to the left of its panel (or the canvas); several align to the left edge of the selection.",
    preview: "selection-layout",
    previewVariant: "align-left",
  },
  hcenter: {
    id: "selection-layout-align-hcenter",
    title: "가로 가운데 정렬", titleEn: "Center horizontally",
    description:
      "하나만 선택하면 포함 패널(없으면 캔버스)의 가로 중앙에, 여러 개면 선택 범위의 가로 중앙에 맞춰요.", descriptionEn: "One item centers horizontally in its panel (or the canvas); several center on the selection.",
    preview: "selection-layout",
    previewVariant: "align-hcenter",
  },
  right: {
    id: "selection-layout-align-right",
    title: "오른쪽 정렬", titleEn: "Align right",
    description:
      "하나만 선택하면 포함 패널(없으면 캔버스)의 오른쪽에, 여러 개면 선택 범위의 오른쪽 끝에 맞춰요.", descriptionEn: "One item aligns to the right of its panel (or the canvas); several align to the right edge of the selection.",
    preview: "selection-layout",
    previewVariant: "align-right",
  },
  top: {
    id: "selection-layout-align-top",
    title: "위쪽 정렬", titleEn: "Align top",
    description:
      "하나만 선택하면 포함 패널(없으면 캔버스)의 위쪽에, 여러 개면 선택 범위의 위쪽 끝에 맞춰요.", descriptionEn: "One item aligns to the top of its panel (or the canvas); several align to the top edge of the selection.",
    preview: "selection-layout",
    previewVariant: "align-top",
  },
  vcenter: {
    id: "selection-layout-align-vcenter",
    title: "세로 가운데 정렬", titleEn: "Center vertically",
    description:
      "하나만 선택하면 포함 패널(없으면 캔버스)의 세로 중앙에, 여러 개면 선택 범위의 세로 중앙에 맞춰요.", descriptionEn: "One item centers vertically in its panel (or the canvas); several center on the selection.",
    preview: "selection-layout",
    previewVariant: "align-vcenter",
  },
  bottom: {
    id: "selection-layout-align-bottom",
    title: "아래쪽 정렬", titleEn: "Align bottom",
    description:
      "하나만 선택하면 포함 패널(없으면 캔버스)의 아래쪽에, 여러 개면 선택 범위의 아래쪽 끝에 맞춰요.", descriptionEn: "One item aligns to the bottom of its panel (or the canvas); several align to the bottom edge of the selection.",
    preview: "selection-layout",
    previewVariant: "align-bottom",
  },
  distributeH: {
    id: "selection-layout-distribute-horizontal",
    title: "가로 균등 분배", titleEn: "Distribute horizontally",
    description:
      "3개 이상 선택했을 때 양 끝 요소의 중심은 고정하고, 사이 요소의 중심을 같은 가로 간격으로 배치해요.", descriptionEn: "With three or more selected, the outer centers stay put and the ones between are spaced evenly across.",
    preview: "selection-layout",
    previewVariant: "distribute-horizontal",
  },
  distributeV: {
    id: "selection-layout-distribute-vertical",
    title: "세로 균등 분배", titleEn: "Distribute vertically",
    description:
      "3개 이상 선택했을 때 위·아래 끝 요소의 중심은 고정하고, 사이 요소의 중심을 같은 세로 간격으로 배치해요.", descriptionEn: "With three or more selected, the top and bottom centers stay put and the ones between are spaced evenly.",
    preview: "selection-layout",
    previewVariant: "distribute-vertical",
  },
  duplicate: {
    id: "selection-layout-duplicate",
    title: "선택 복제", titleEn: "Duplicate selection",
    description: "선택 항목을 복제해요. Alt/Option을 누른 채 드래그하면 복제와 배치를 한 번에 끝낼 수 있어요.", descriptionEn: "Duplicates the selection. Hold Alt/Option and drag to duplicate and place in one move.",
    tip: "⌘/Ctrl+J · Alt/⌥+드래그", tipEn: "⌘/Ctrl+J · Alt/⌥+drag",
  },
  zoomToSelection: {
    id: "selection-layout-zoom-to-selection",
    title: "선택 영역으로 확대", titleEn: "Zoom to selection",
    description:
      "선택 범위가 화면 대부분을 채우도록 확대해요. Figma의 Zoom to selection과 같은 빠른 포커스예요.", descriptionEn: "Zooms so the selection fills most of the screen, like Zoom to selection in Figma.",
    tip: "단축키 ⇧F", tipEn: "Shortcut ⇧F",
    preview: "zoom-view",
    previewVariant: "zoom-in",
  },
  flipH: {
    id: "selection-layout-flip-horizontal",
    title: "좌우 반전", titleEn: "Flip horizontal",
    description:
      "선택 범위 중심을 기준으로 좌우로 뒤집어요. 이미지는 그림까지 미러링되고, 여러 개를 골랐다면 배치가 뒤집혀요.", descriptionEn: "Flips left to right around the selection's center. Images are mirrored; with several items, the layout flips.",
    tip: "단축키 ⇧H", tipEn: "Shortcut ⇧H",
    preview: "selection-layout",
    previewVariant: "flip-horizontal",
  },
  flipV: {
    id: "selection-layout-flip-vertical",
    title: "상하 반전", titleEn: "Flip vertical",
    description:
      "선택 범위 중심을 기준으로 상하로 뒤집어요. 이미지는 그림까지 미러링되고, 여러 개를 골랐다면 배치가 뒤집혀요.", descriptionEn: "Flips top to bottom around the selection's center. Images are mirrored; with several items, the layout flips.",
    tip: "단축키 ⇧V", tipEn: "Shortcut ⇧V",
    preview: "selection-layout",
    previewVariant: "flip-vertical",
  },
} as const;

export type StudioCanvasSelectionAlignment =
  | "left"
  | "hcenter"
  | "right"
  | "top"
  | "vcenter"
  | "bottom"
  | "distributeH"
  | "distributeV";

type SelectionLayoutHint = (typeof SELECTION_LAYOUT_HINTS)[keyof typeof SELECTION_LAYOUT_HINTS];
export type StudioCanvasSelectionLockState = "locked" | "unlocked" | "mixed";

// Shared descriptors keep each command pair on one compiled render path.
const REORDER_SELECTION_ACTIONS = [
  ["front", "선택 요소 맨 앞으로", "Bring selection to front", SELECTION_LAYOUT_HINTS.front, ArrowUpToLine],
  ["back", "선택 요소 맨 뒤로", "Send selection to back", SELECTION_LAYOUT_HINTS.back, ArrowDownToLine],
] as const;

const FLIP_SELECTION_ACTIONS = [
  ["horizontal", "선택 좌우 반전", "Flip selection horizontally", SELECTION_LAYOUT_HINTS.flipH, FlipHorizontal2, "Shift+H"],
  ["vertical", "선택 상하 반전", "Flip selection vertically", SELECTION_LAYOUT_HINTS.flipV, FlipVertical2, "Shift+V"],
] as const;

const HORIZONTAL_ALIGNMENT_ACTIONS = [
  ["left", "선택 요소 왼쪽 정렬", "Align selection left", SELECTION_LAYOUT_HINTS.left, AlignLeft],
  ["hcenter", "선택 요소 가로 가운데 정렬", "Center selection horizontally", SELECTION_LAYOUT_HINTS.hcenter, AlignCenter],
  ["right", "선택 요소 오른쪽 정렬", "Align selection right", SELECTION_LAYOUT_HINTS.right, AlignRight],
] as const;

const VERTICAL_ALIGNMENT_ACTIONS = [
  ["top", "선택 요소 위쪽 정렬", "Align selection top", SELECTION_LAYOUT_HINTS.top, AlignStartHorizontal],
  ["vcenter", "선택 요소 세로 가운데 정렬", "Center selection vertically", SELECTION_LAYOUT_HINTS.vcenter, AlignCenterHorizontal],
  ["bottom", "선택 요소 아래쪽 정렬", "Align selection bottom", SELECTION_LAYOUT_HINTS.bottom, AlignEndHorizontal],
] as const;

const DISTRIBUTION_ACTIONS = [
  ["distributeH", "선택 요소 가로 균등 분배", "Distribute selection horizontally", SELECTION_LAYOUT_HINTS.distributeH, AlignHorizontalDistributeCenter],
  ["distributeV", "선택 요소 세로 균등 분배", "Distribute selection vertically", SELECTION_LAYOUT_HINTS.distributeV, AlignVerticalDistributeCenter],
] as const;

const ALIGNMENT_ACTION_GROUPS = [
  { label: "가로 정렬", labelEn: "Horizontal alignment", actions: HORIZONTAL_ALIGNMENT_ACTIONS, distribution: false },
  { label: "세로 정렬", labelEn: "Vertical alignment", actions: VERTICAL_ALIGNMENT_ACTIONS, distribution: false },
  { label: "균등 분배", labelEn: "Distribute", actions: DISTRIBUTION_ACTIONS, distribution: true },
] as const;

function SelectionLayoutAction({
  hint,
  label,
  onClick,
  className,
  ariaKeyShortcuts,
  disabled = false,
  unavailableReason,
  icon: Icon,
  children,
}: {
  hint: SelectionLayoutHint;
  label: string;
  onClick: () => void;
  className: string;
  ariaKeyShortcuts?: string;
  disabled?: boolean;
  unavailableReason?: string;
  icon?: LucideIcon;
  children?: ReactNode;
}) {
  const bt = useBilingual("studio.canvasStatusRail");
  // 표에는 한국어 원문과 영어 짝이 함께 있다. 힌트 말풍선에 넘기기 전에 화면 언어로 고른다.
  const shownHint = { ...hint, title: bt(hint.title, hint.titleEn), description: bt(hint.description, hint.descriptionEn), ...("tip" in hint ? { tip: bt(hint.tip, hint.tipEn) } : {}) };
  return (
    <StudioToolHintTarget
      hint={shownHint}
      disabled={disabled}
      unavailableReason={unavailableReason}
      preferredSide="top" className="shrink-0"
    >
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={cn(
          Icon && !children ? "grid place-items-center" : null,
          className,
          "min-h-6 min-w-6 max-lg:min-h-11 max-lg:min-w-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
          "disabled:cursor-not-allowed disabled:opacity-45"
        )}
        aria-label={label}
        aria-keyshortcuts={ariaKeyShortcuts}
      >
        {Icon ? <Icon size={13} aria-hidden /> : null}
        {children}
      </button>
    </StudioToolHintTarget>
  );
}

export interface StudioCanvasStatusRailProps {
  mobileImmersive: boolean;
  /** 선택 도구를 쓰는 중인지. */
  objectSelecting?: boolean;
  hasAutosave: boolean;
  autosaveRestoreBlockedReason:
    | "legacy-unversioned"
    | "work-mismatch"
    | "revision-mismatch"
    | null;
  selectionCount: number;
  advancedFillBusy: boolean;
  advancedFillPreviewMessage: string | null;
  advancedFillActive: boolean;
  /** 그룹 내부 편집 모드에서 지속적으로 표시할 현재 그룹 이름. */
  activeGroupName?: string | null;
  selectionGroupName?: string | null;
  selectionLockState?: StudioCanvasSelectionLockState;
  groupSelectionDisabledReason?: string | null;
  lockSelectionDisabledReason?: string | null;
  layoutSelectionDisabledReason?: string | null;
  alignmentSelectionDisabledReason?: string | null;
  onDownloadAutosaveBackup: () => void;
  onRestoreAutosave: () => void | Promise<void>;
  /**
   * 임시저장본 영구 삭제. 파괴 승인 다이얼로그를 지나므로 비동기다 — 승인 결과와 무관하게
   * 결정이 끝나면 안전한 기본 행동인 "복구하기"로 포커스를 되돌린다.
   */
  onClearAutosave: () => void | Promise<void>;
  /**
   * 이 탭이 문서 저장을 맡는지(leader) 아닌지(follower). 결정 전(`null`)에는 아무 고지도
   * 하지 않는다 — 아직 모르는 것을 단정하는 쪽이 더 나쁜 실패다.
   */
  autosaveLiveJam?: boolean;
  autosaveDocumentLeadership?: {
    readonly role: StudioAutosaveDocumentRole;
    readonly basis: StudioAutosaveDocumentLeadershipBasis;
  } | null;
  onGroupSelection: () => void;
  onUngroupSelection?: () => void;
  onToggleSelectionLock?: () => void;
  onReorderSelection?: (direction: "front" | "back") => void;
  onAlignSelection: (alignment: StudioCanvasSelectionAlignment) => void;
  /** Figma-like zoom-to-selection / flip affordances on the selection chip strip. */
  onZoomToSelection?: () => void;
  onFlipSelection?: (axis: "horizontal" | "vertical") => void;
  /** 다중 선택에 병합 가능한 말풍선(2개 이상)이 있어 "말풍선 병합" 액션을 노출할지. */
  showBubbleMerge?: boolean;
  /** 병합 비활성 사유(null이면 활성) — 혼합 선택·개수 범위 초과 시 툴팁으로 안내. */
  bubbleMergeDisabledReason?: string | null;
  onMergeBubbles?: () => void;
  onDuplicateSelection: () => void;
  onRemoveSelection: () => void;
  onClearSelection: () => void;
  onCancelAdvancedFillPreview: () => void;
  onApplyAdvancedFillPreview: () => void;
  onCancelAdvancedFillCalculation: () => void;
}

/** 기본 그리기의 선택 명령은 같은 44px 도구줄 안에서 브러시 옵션과 자리를 바꾼다. */
function SelectionCommandPosition({ count, children }: { count: number; children: ReactNode }) {
  const clarity = useStudioDrawingClarity();
  if (!clarity?.active) return children;
  return count > 0 && clarity.selectionHost ? createPortal(children, clarity.selectionHost) : null;
}

export function StudioCanvasStatusRail({
  mobileImmersive,
  objectSelecting = false,
  hasAutosave,
  autosaveRestoreBlockedReason,
  selectionCount,
  advancedFillBusy,
  advancedFillPreviewMessage,
  advancedFillActive,
  activeGroupName = null,
  selectionGroupName = null,
  selectionLockState = "unlocked",
  groupSelectionDisabledReason = null,
  lockSelectionDisabledReason = null,
  layoutSelectionDisabledReason = null,
  alignmentSelectionDisabledReason = null,
  onDownloadAutosaveBackup,
  onRestoreAutosave,
  onClearAutosave,
  autosaveLiveJam = false,
  autosaveDocumentLeadership = null,
  onGroupSelection,
  onUngroupSelection,
  onToggleSelectionLock,
  onReorderSelection,
  onAlignSelection,
  onZoomToSelection,
  onFlipSelection,
  showBubbleMerge = false,
  bubbleMergeDisabledReason = null,
  onMergeBubbles,
  onDuplicateSelection,
  onRemoveSelection,
  onClearSelection,
  onCancelAdvancedFillPreview,
  onApplyAdvancedFillPreview,
  onCancelAdvancedFillCalculation,
}: StudioCanvasStatusRailProps) {
  const bt = useBilingual("studio.canvasStatusRail");
  const hasAdvancedFillPreview = advancedFillPreviewMessage !== null;
  const normalizedActiveGroupName = activeGroupName?.trim() || null;
  const isMobile = useIsMobile();
  const clarity = useStudioDrawingClarity();
  const optionRowHoldsCommands = studioSelectionCommandsInOptionRow(clarity);
  // 폰의 선택 명령은 플로팅 도구가 맡는다. 데스크톱은 고정된 도구줄을 사용해
  // 드래그 도중 선택이 바뀌어도 캔버스의 입력 좌표가 밀리지 않게 한다.
  // 태블릿은 폭으로는 모바일이지만 상단 옵션 줄이 있어 그 줄에 보인다(엄지 막대는 닫힌 레이어 칸 안이라 보이지 않는다).
  const selectionCommandLaneMounted = !isMobile || optionRowHoldsCommands;
  const strokeReadError = useStudioRejectedStrokeStorageError();
  /**
   * 후발(follower) 탭에는 **복구 버튼이 뜨면 안 된다.** 누르면 선행 탭의 문서를 메모리에
   * 올려놓고 저장은 못 하는 최악의 상태가 된다 — 화면에는 작업이 있는데 어디에도 남지 않는다.
   * 그래서 복구 배너 자리를 읽기 전용 고지로 통째로 대체한다.
   */
  const followerNotice =
    autosaveDocumentLeadership && autosaveDocumentLeadership.role === "follower"
      ? presentStudioAutosaveDocumentLeadership(autosaveDocumentLeadership, {
          liveJam: autosaveLiveJam,
        })
      : null;

  // 모바일에서는 획 복구 목록도 상단 고지 띠에 모아 하단 보기 설정과 겹치지 않게 한다.
  const mobileNoticeStripFilled =
    followerNotice !== null
    || (isMobile && Boolean(strokeReadError))
    || hasAutosave
    || normalizedActiveGroupName !== null
    || !isMobile
    || advancedFillBusy
    || hasAdvancedFillPreview;

  const noticeRailRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!mobileNoticeStripFilled) return;
    const rail = noticeRailRef.current;
    if (!rail) return;
    return observeStudioCanvasNoticePlacement(rail, mobileImmersive);
  }, [mobileImmersive, mobileNoticeStripFilled]);

  return (
    <>
      {/*
       * 저장·GPU·저장소 상태와 Safe Mode 고지 — prop 없이 스토어를 직접 구독한다.
       * 레일 자신이 absolute 오버레이(캔버스 오른쪽 아래 HUD 줄)라 흐름 높이는 0 이다.
       * 여기서는 바닥 오프셋만 정해 준다: 모바일에는 떠 있는 편집 독이 있어 그만큼 띄운다.
       */}
      <div
        data-studio-reliability-overlay-anchor
        className="contents"
        style={
          isMobile
            ? ({
                "--studio-reliability-rail-bottom":
                  "calc(5.5rem + env(safe-area-inset-bottom))",
              } as CSSProperties)
            : undefined
        }
      >
        <StudioReliabilityStatusRail strokeReadNoticeInCanvas={isMobile} />
      </div>

      <div
        ref={noticeRailRef}
        data-studio-canvas-status-rail
        data-studio-canvas-status-rail-filled={mobileImmersive ? String(mobileNoticeStripFilled) : undefined}
        style={mobileImmersive && mobileNoticeStripFilled ? { top: "8rem" } : undefined}
        className={cn(
          mobileImmersive
            ? mobileNoticeStripFilled
              /*
               * 담을 게 생기면 **캔버스를 밀지 않고 덮는다.** 흐름 안에 있었다면 배너가
               * 붙는 순간 스테이지 원점이 통째로 내려가고, 이미 시작된 Konva 드래그·획이
               * 그만큼 튄다(선택 명령 레인이 상시 예약으로 막아 둔 것과 같은 결함).
               */
              // Measure the full collaboration band: quick controls and the dock can have
              // different heights. Notices follow it without moving the canvas origin.
              ? "absolute inset-x-0 z-20 max-h-[min(30dvh,12rem)] overflow-y-auto overscroll-contain px-2 [scrollbar-gutter:stable]"
              : "hidden"
            : "contents"
        )}
      >
      {isMobile && strokeReadError ? <StudioStrokeRecoveryReadNotice message={strokeReadError} /> : null}
      {followerNotice ? (
        <div
          data-studio-autosave-document-follower
          data-studio-autosave-live-jam={followerNotice.tone === "good" ? "true" : undefined}
          role="status"
          aria-live="polite"
          className={cn(
            "mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5 text-xs",
            followerNotice.tone === "good"
              ? "border-accent/30 bg-accent-soft/20 text-fg"
              : "border-warning/30 bg-warning-soft/20 text-warning",
          )}
        >
          <span className="min-w-0 flex-1 leading-relaxed">
            <strong className="block font-bold">
              {followerNotice.tone === "warn" ? "⚠️ " : null}
              {followerNotice.title}
            </strong>
            <span className="mt-0.5 block font-medium">{followerNotice.detail}</span>
          </span>
          {followerNotice.actionLabel ? (
            <button
              type="button"
              onClick={() => globalThis.location.reload()}
              className="ml-auto min-h-11 shrink-0 rounded-lg bg-accent/20 px-3 py-2 font-bold text-accent hover:bg-accent/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {followerNotice.actionLabel}
            </button>
          ) : null}
        </div>
      ) : null}

      {hasAutosave && !followerNotice && (
        <StudioRecoveryNotice
          blockedReason={autosaveRestoreBlockedReason}
          autoRestore={autosaveDocumentLeadership?.role === "leader"}
          onRestore={onRestoreAutosave}
          onBackup={onDownloadAutosaveBackup}
          onDelete={onClearAutosave}
        />
      )}

      {normalizedActiveGroupName ? (
        <div
          data-studio-group-internal-edit-status
          role="status"
          aria-live="polite"
          aria-atomic="true"
          aria-label={bt(`${normalizedActiveGroupName} 내부 편집 중. Esc로 그룹 전체 선택`, `Editing inside ${normalizedActiveGroupName}. Press Esc to select the whole group`)}
          className="mb-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-cool/35 bg-cool/10 px-2.5 py-1.5 text-xs text-cool"
        >
          <span className="flex min-w-0 max-w-full items-center gap-1.5 font-semibold">
            <span className="size-1.5 shrink-0 rounded-full bg-cool" aria-hidden />
            <span className="min-w-0 max-w-[min(12rem,58vw)] truncate">
              {normalizedActiveGroupName}
            </span>
            <span className="shrink-0 text-cool/60" aria-hidden>
              ·
            </span>
            <span className="shrink-0">{bt("내부 편집", "Editing inside")}</span>
          </span>
          <span className="ml-auto shrink-0 text-xs font-medium text-fg-3">
            <kbd className="mr-1 rounded border border-line bg-panel px-1.5 py-0.5 font-sans text-xs font-bold text-fg-2">
              Esc
            </kbd>
            {bt("로 그룹 전체 선택", "selects the whole group")}
          </span>
        </div>
      ) : null}

      {/* 개인 배치는 고정 레인을 예약하고, 기본 그리기는 상단 옵션 줄을 공유한다. */}
      {selectionCommandLaneMounted ? (
      <SelectionCommandPosition count={selectionCount}>
      <div
        data-studio-selection-command-lane="true"
        className="mb-2 flex h-[2.6875rem] shrink-0 gap-1.5 *:last:min-w-0 *:last:flex-1"
      >
      {objectSelecting && !clarity?.active ? <StudioObjectLassoToggle /> : null}
      {selectionCount > 0 ? (
        <div className="flex h-full min-w-0 items-center gap-2 rounded-xl border border-accent/40 bg-accent-soft/30 px-2.5 py-1.5 text-xs shadow-sm">
          <span className="flex shrink-0 items-center gap-1.5 font-semibold text-accent">
            <span>{bt(`${selectionCount}개 선택`, `${selectionCount} selected`)}</span>
            {selectionGroupName ? (
              <span className="max-w-28 truncate rounded-full bg-accent/12 px-2 py-0.5 text-xs text-accent">
                {selectionGroupName}
              </span>
            ) : null}
          </span>
          <span data-studio-selection-hint="true" className="hidden min-w-0 flex-1 truncate text-fg-3 xl:inline">
            {selectionGroupName
              ? bt("드래그나 방향키로 이동, Alt/⌥ 드래그로 복제, 더블클릭으로 안쪽 편집", "Drag or use arrow keys to move, Alt/⌥-drag to duplicate, double-click to edit inside")
              : bt("드래그로 이동, Shift로 비율과 15° 고정, Alt/⌥로 중심 기준이나 드래그 복제", "Drag to move, Shift to keep ratio and snap to 15°, Alt/⌥ to scale from center or drag-duplicate")}
          </span>
          <div className="ml-auto flex min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain pb-0.5 [scrollbar-width:thin]">
            {selectionGroupName && onUngroupSelection ? (
              <SelectionLayoutAction
                hint={SELECTION_LAYOUT_HINTS.ungroup}
                label={bt("선택 그룹 해제", "Ungroup selection")}
                onClick={onUngroupSelection}
                ariaKeyShortcuts="Shift+Control+G Shift+Meta+G"
                disabled={layoutSelectionDisabledReason !== null}
                unavailableReason={layoutSelectionDisabledReason ?? undefined}
                className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line bg-card px-2 py-1 font-semibold text-fg-2 transition-colors hover:bg-raised"
              >
                <FolderMinus size={13} aria-hidden />
                <span>{bt("그룹 해제", "Ungroup")}</span>
              </SelectionLayoutAction>
            ) : selectionCount >= 2 ? (
              <SelectionLayoutAction
                hint={SELECTION_LAYOUT_HINTS.group}
                label={bt("선택 요소 그룹화", "Group selection")}
                onClick={onGroupSelection}
                ariaKeyShortcuts="Control+G Meta+G"
                disabled={groupSelectionDisabledReason !== null}
                unavailableReason={groupSelectionDisabledReason ?? undefined}
                className="flex cursor-pointer items-center gap-1 rounded-md border border-line bg-card px-2 py-1 font-semibold text-fg-2 transition-colors hover:bg-raised"
              >
                <FolderPlus size={13} aria-hidden />
                <span>{bt("그룹화", "Group")}</span>
              </SelectionLayoutAction>
            ) : null}
            {onToggleSelectionLock ? (
              <SelectionLayoutAction
                hint={
                  selectionLockState === "locked"
                    ? SELECTION_LAYOUT_HINTS.unlock
                    : SELECTION_LAYOUT_HINTS.lock
                }
                label={
                  selectionLockState === "locked"
                    ? bt("선택 잠금 해제", "Unlock selection")
                    : selectionLockState === "mixed"
                      ? bt("선택 잠금 통일", "Lock all selected")
                      : bt("선택 잠금", "Lock selection")
                }
                onClick={onToggleSelectionLock}
                disabled={lockSelectionDisabledReason !== null}
                unavailableReason={lockSelectionDisabledReason ?? undefined}
                className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-line bg-card px-2 py-1 font-semibold text-fg-2 transition-colors hover:bg-raised"
              >
                {selectionLockState === "locked" ? (
                  <LockOpen size={13} aria-hidden />
                ) : (
                  <Lock size={13} aria-hidden />
                )}
                <span>{selectionLockState === "locked" ? bt("잠금 해제", "Unlock") : bt("잠금", "Lock")}</span>
                {selectionLockState === "mixed" ? (
                  <span className="rounded bg-warning-soft px-1 text-xs text-warning">
                    {bt("혼합", "Mixed")}
                  </span>
                ) : null}
              </SelectionLayoutAction>
            ) : null}
            {showBubbleMerge && onMergeBubbles && (
              <button
                type="button"
                onClick={onMergeBubbles}
                disabled={bubbleMergeDisabledReason !== null}
                aria-label={bt("선택한 말풍선 병합", "Merge selected balloons")}
                title={
                  bubbleMergeDisabledReason ??
                  bt("겹친 말풍선을 하나의 외곽선으로 병합해요(실행취소 1회).", "Merges overlapping balloons into one outline (one undo step).")
                }
                className="flex items-center gap-1 rounded-md border border-line bg-card px-2 py-1 font-semibold text-fg-2 transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-card"
              >
                <Combine size={13} aria-hidden />
                <span>{bt("말풍선 병합", "Merge balloons")}</span>
              </button>
            )}
            {onReorderSelection ? (
              <div
                className="inline-flex shrink-0 gap-0.5 rounded-md border border-line bg-card/50 p-0.5"
                role="group"
                aria-label={bt("앞뒤 순서", "Stacking order")}
              >
                {REORDER_SELECTION_ACTIONS.map(([mode, label, labelEn, hint, Icon]) => (
                  <SelectionLayoutAction
                    key={mode}
                    hint={hint}
                    label={bt(label, labelEn)}
                    icon={Icon}
                    onClick={() => onReorderSelection(mode)}
                    disabled={layoutSelectionDisabledReason !== null}
                    unavailableReason={layoutSelectionDisabledReason ?? undefined}
                    className="cursor-pointer rounded p-1 text-fg-3 hover:bg-raised hover:text-fg"
                  >
                  </SelectionLayoutAction>
                ))}
              </div>
            ) : null}
            {onZoomToSelection || onFlipSelection ? (
              <div
                className="inline-flex shrink-0 gap-0.5 rounded-md border border-line bg-card/50 p-0.5"
                role="group"
                aria-label={bt("선택 보기 · 반전", "View and flip selection")}
              >
                {onZoomToSelection ? (
                  <SelectionLayoutAction
                    hint={SELECTION_LAYOUT_HINTS.zoomToSelection}
                    label={bt("선택 영역으로 확대", "Zoom to selection")}
                    icon={ScanSearch}
                    onClick={onZoomToSelection}
                    ariaKeyShortcuts="Shift+F"
                    className="cursor-pointer rounded p-1 text-fg-3 hover:bg-raised hover:text-fg"
                  >
                  </SelectionLayoutAction>
                ) : null}
                {onFlipSelection ? FLIP_SELECTION_ACTIONS.map(([mode, label, labelEn, hint, Icon, shortcut]) => (
                  <SelectionLayoutAction
                    key={mode}
                    hint={hint}
                    label={bt(label, labelEn)}
                    icon={Icon}
                    onClick={() => onFlipSelection(mode)}
                    ariaKeyShortcuts={shortcut}
                    disabled={alignmentSelectionDisabledReason !== null}
                    unavailableReason={alignmentSelectionDisabledReason ?? undefined}
                    className="cursor-pointer rounded p-1 text-fg-3 hover:bg-raised hover:text-fg"
                  >
                  </SelectionLayoutAction>
                )) : null}
              </div>
            ) : null}
            <div className="mx-1 h-4 w-px shrink-0 bg-line/60" />
            {ALIGNMENT_ACTION_GROUPS.map((group) => (
              !group.distribution || (selectionCount >= 3 && !selectionGroupName)
            ) ? (
              <div
                key={group.label}
                className="inline-flex shrink-0 gap-0.5 rounded-md border border-line bg-card/50 p-0.5"
                role="group"
                aria-label={bt(group.label, group.labelEn)}
              >
                {/* 위·가운데·아래와 분배도 왼쪽·가운데·오른쪽처럼 선 글리프로 그린다(글자 '상·중·하'·'가로 분배' 대신). */}
                {group.actions.map(([mode, label, labelEn, hint, Icon]) => (
                  <SelectionLayoutAction
                    key={mode}
                    hint={hint}
                    label={selectionGroupName ? bt(label.replace("선택 요소", "선택 그룹"), labelEn.replace("selection", "group")) : bt(label, labelEn)}
                    onClick={() => onAlignSelection(mode)}
                    disabled={alignmentSelectionDisabledReason !== null}
                    unavailableReason={alignmentSelectionDisabledReason ?? undefined}
                    icon={Icon}
                    className="cursor-pointer rounded p-1 text-fg-3 hover:bg-raised hover:text-fg"
                  />
                ))}
              </div>
            ) : null)}
          </div>
          {/* 가장 자주 쓰는 셋은 옆으로 미는 묶음 밖에 둔다. 줄이 화면보다 긴 태블릿에서도 밀려나지 않는다. */}
          <div data-studio-selection-pinned-actions="true" className="flex shrink-0 items-center gap-1 pb-0.5">
            <div className="mr-1 h-4 w-px shrink-0 bg-line/60" />
            <SelectionLayoutAction
              hint={SELECTION_LAYOUT_HINTS.duplicate}
              label={bt("선택 복제", "Duplicate selection")}
              onClick={onDuplicateSelection}
              ariaKeyShortcuts="Control+D Meta+D"
              className="shrink-0 cursor-pointer rounded-md border border-line bg-card px-2 py-1 font-semibold text-fg-2 transition-colors hover:bg-raised"
            >
              {bt("복제", "Duplicate")}
            </SelectionLayoutAction>
            <button
              type="button"
              onClick={onRemoveSelection}
              className="shrink-0 cursor-pointer rounded-md border border-line bg-card px-2 py-1 font-semibold text-bad transition-colors hover:bg-raised"
            >
              {bt("삭제", "Delete")}
            </button>
            <button
              type="button"
              onClick={onClearSelection}
              className="shrink-0 cursor-pointer rounded-md border border-line bg-card px-2 py-1 font-semibold text-fg-2 transition-colors hover:bg-raised"
            >
              {bt("해제", "Deselect")}
            </button>
          </div>
        </div>
      ) : (
        <div
          data-studio-selection-command-reserve="true"
          aria-hidden="true"
          className="flex h-full min-w-0 items-center gap-2 overflow-hidden rounded-xl border border-line/45 px-2.5 py-1.5 text-xs text-fg-3"
        >
          <span className="size-1.5 shrink-0 rounded-full bg-line" />
          <span className="truncate">
            {bt("요소를 선택하면 정렬, 복제, 삭제 명령이 여기에 나와요", "Select an element to see align, duplicate, and delete commands here")}
          </span>
        </div>
      )}
      </div>
      </SelectionCommandPosition>
      ) : null}

      {(advancedFillBusy || hasAdvancedFillPreview) && (
        <div
          role="status"
          data-studio-fill-preview-notice="true"
          aria-live="polite"
          className={cn(
            "mb-2 flex min-h-12 flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs shadow-sm",
            hasAdvancedFillPreview
              ? "border-good/35 bg-panel text-fg"
              : "border-accent/35 bg-panel text-fg"
          )}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-raised text-accent">
            {advancedFillBusy ? (
              <span
                aria-hidden="true"
                className="block h-2 w-5 rounded-full bg-accent/75"
              />
            ) : (
              <PaintBucket size={16} aria-hidden />
            )}
          </span>
          <span className="min-w-0 flex-1 leading-relaxed">
            <strong className="block font-bold">
              {advancedFillBusy ? bt("고급 채우기 분석 중", "Analyzing advanced fill") : bt("채우기 미리보기", "Fill preview")}
            </strong>
            <span className="text-fg-3">
              {advancedFillBusy
                ? bt("참조 경계와 누수 가능성을 확인하고 있어요.", "Checking reference edges and possible leaks.")
                : `${advancedFillPreviewMessage ?? ""} · ${advancedFillActive ? bt("다른 영역을 탭해 한 번의 적용으로 누적할 수 있어요. ", "Tap other areas to add them to the same apply. ") : ""}${bt("붓을 들거나 다음 색을 고르면 저절로 적용돼요.", "It applies by itself when you pick a brush or the next color.")}`}
            </span>
          </span>
          {hasAdvancedFillPreview && !advancedFillBusy && (
            <span className="ml-auto flex min-w-full gap-2 sm:min-w-0">
              <button
                type="button"
                onClick={onCancelAdvancedFillPreview}
                className="min-h-11 flex-1 rounded-lg border border-line bg-card px-3 font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:flex-none"
              >
                {bt("취소", "Cancel")}
              </button>
              <button
                type="button"
                onClick={onApplyAdvancedFillPreview}
                className="min-h-11 flex-1 rounded-lg bg-accent px-4 font-bold text-on-accent transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:flex-none"
              >
                {bt("적용 · 실행취소 1회", "Apply · one undo step")}
              </button>
            </span>
          )}
          {advancedFillBusy && (
            <button
              type="button"
              onClick={onCancelAdvancedFillCalculation}
              className="ml-auto min-h-11 min-w-24 rounded-lg border border-accent/35 bg-card px-3 font-bold text-accent transition-colors hover:bg-accent-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {bt("계산 취소", "Stop analysis")}
            </button>
          )}
        </div>
      )}
      </div>
    </>
  );
}
