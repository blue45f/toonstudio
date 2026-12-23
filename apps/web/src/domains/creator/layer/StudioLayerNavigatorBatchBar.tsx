import {
  ChevronsDown,
  ChevronsUp,
  Eye,
  EyeOff,
  Grid2X2,
  Layers3,
  Lock,
  LockOpen,
  MoreHorizontal,
} from "lucide-react";


import { StudioToolHintTarget } from "../inspector/StudioToolHint";

import {
  STUDIO_LAYER_NAVIGATOR_COARSE_TARGET as coarseTarget,
  STUDIO_LAYER_NAVIGATOR_FOCUS_RING as focusRing,
} from "./studio-layer-navigator-row-ui";

import type { StudioLayerNavigatorAction } from "./StudioLayerNavigator";
import {
  STUDIO_LAYER_BLEND_MODE_OPTIONS,
  studioLayerBlendModeLabel,
  type RecentlyDeletedTrashEntry,
} from "./studio-layer-quick-maintenance";
import { useState, type MouseEvent as ReactMouseEvent } from "react";

import { cn } from "@/shared/lib/utils";
import { subStatusText } from "../status-i18n/studio-sub-status-i18n";

export interface StudioLayerNavigatorBatchBarProps {
  selectedIds: readonly string[];
  outsideSelectionCount: number;
  batchSelectedIds: readonly string[];
  batchShowIds: readonly string[];
  batchUnlockIds: readonly string[];
  batchShowBlockedCount: number;
  batchUnlockBlockedCount: number;
  mutationDisabled: boolean;
  readOnly: boolean;
  reorderDisabled: boolean;
  reorderUnavailableReason: string | undefined;
  batchMergeFallbackNote: string | null;
  flattenVisibleFallbackNote: string | null;
  mergeFallbackNoteId: string;
  flattenFallbackNoteId: string;
  actionPopoverId: string;
  actionTargetKind: string | null;
  onAction: (action: StudioLayerNavigatorAction) => void;
  onOpenActionMenu: (
    event: ReactMouseEvent<HTMLButtonElement>,
    target: { kind: "batch"; id: "selection" }
  ) => void;
  emptyLayerCount?: number;
  onDeleteEmptyLayers?: () => void;
  soloLayerId?: string | null;
  onToggleLayerSolo?: (id: string) => void;
  activeBlendMode?: string;
  onPreviewBlendMode?: (mode: string | null) => void;
  onCommitBlendMode?: (mode: string) => void;
  recentlyDeletedEntries?: readonly RecentlyDeletedTrashEntry[];
  onRestoreDeletedEntry?: (entryId: string) => void;
  onPurgeDeletedEntry?: (entryId: string) => void;
}

const batchActionBtn = cn(
  "grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg border border-line bg-card text-fg-3 hover:bg-raised hover:text-fg active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none",
  coarseTarget,
  focusRing,
);

export function StudioLayerNavigatorBatchBar({
  selectedIds,
  outsideSelectionCount,
  batchSelectedIds,
  batchShowIds,
  batchUnlockIds,
  batchShowBlockedCount,
  batchUnlockBlockedCount,
  mutationDisabled,
  readOnly,
  reorderDisabled,
  reorderUnavailableReason,
  batchMergeFallbackNote,
  flattenVisibleFallbackNote,
  mergeFallbackNoteId,
  flattenFallbackNoteId,
  actionPopoverId,
  actionTargetKind,
  onAction,
  onOpenActionMenu,
  emptyLayerCount = 0,
  onDeleteEmptyLayers,
  soloLayerId = null,
  onToggleLayerSolo,
  activeBlendMode = "source-over",
  onPreviewBlendMode,
  onCommitBlendMode,
  recentlyDeletedEntries = [],
  onRestoreDeletedEntry,
  onPurgeDeletedEntry,
}: StudioLayerNavigatorBatchBarProps) {
  const [purgeConfirmId, setPurgeConfirmId] = useState<string | null>(null);
  const [pendingMergeKey, setPendingMergeKey] = useState<string | null>(null);
  if (selectedIds.length === 0) return null;
  const primaryId = batchSelectedIds[0] ?? selectedIds[0] ?? null;
  const isSoloActive = primaryId !== null && soloLayerId === primaryId;
  const requestMerge = (key: string, action: StudioLayerNavigatorAction, fallbackNote: string | null) => {
    if (!fallbackNote && pendingMergeKey !== key) { setPendingMergeKey(key); return; }
    setPendingMergeKey(null);
    onAction(action);
  };

  return (
    <div
      aria-label="선택 레이어 일괄 작업"
      role="toolbar"
      className="flex max-w-full flex-wrap items-center gap-1 border-t border-line/70 bg-accent-soft/20 px-2 py-1.5"
    >
      <span
        className={cn(
          "min-w-0 truncate px-1 text-xs font-bold",
          outsideSelectionCount > 0 ? "text-warning" : "text-accent"
        )}
        title={
          outsideSelectionCount > 0
            ? `전체 선택 ${selectedIds.length}개 중 현재 결과 ${batchSelectedIds.length}개만 일괄 작업 대상이에요.`
            : `선택 ${selectedIds.length}개`
        }
      >
        선택 {batchSelectedIds.length}개
        {outsideSelectionCount > 0 ? ` · 밖 ${outsideSelectionCount}` : ""}
      </span>
      <StudioToolHintTarget
        disabled={reorderDisabled}
        unavailableReason={reorderUnavailableReason}
        preferredSide="top"
        hint={{
          id: "layer-batch-bring-front",
          title: "선택 레이어 맨 앞으로",
          description: "선택과 그 선택이 속한 그룹을 하나의 안정적인 블록으로 맨 앞에 배치해요.",
          preview: "layer-actions",
          tip: "⌘⇧] 또는 Ctrl+Shift+] 단축키도 사용할 수 있어요.",
        }}
      >
        <button
          type="button"
          disabled={reorderDisabled}
          onClick={() =>
            onAction({ type: "reorder-items", ids: batchSelectedIds, direction: "front" })
          }
          className={batchActionBtn}
          aria-label={`선택 ${batchSelectedIds.length}개 맨 앞으로`}
        >
          <ChevronsUp size={13} />
        </button>
      </StudioToolHintTarget>
      <StudioToolHintTarget
        disabled={reorderDisabled}
        unavailableReason={reorderUnavailableReason}
        preferredSide="top"
        hint={{
          id: "layer-batch-send-back",
          title: "선택 레이어 맨 뒤로",
          description: "선택과 그 선택이 속한 그룹을 하나의 안정적인 블록으로 맨 뒤에 배치해요.",
          preview: "layer-actions",
          tip: "⌘⇧[ 또는 Ctrl+Shift+[ 단축키도 사용할 수 있어요.",
        }}
      >
        <button
          type="button"
          disabled={reorderDisabled}
          onClick={() =>
            onAction({ type: "reorder-items", ids: batchSelectedIds, direction: "back" })
          }
          className={batchActionBtn}
          aria-label={`선택 ${batchSelectedIds.length}개 맨 뒤로`}
        >
          <ChevronsDown size={13} />
        </button>
      </StudioToolHintTarget>
      <StudioToolHintTarget
        disabled={mutationDisabled || batchShowIds.length === 0}
        unavailableReason={
          readOnly
            ? subStatusText("studio.subStatus.batch.readOnlyShow", "읽기 전용 작업공간에서는 레이어 표시 상태를 바꿀 수 없어요.")
            : batchShowIds.length === 0
              ? batchShowBlockedCount > 0
                ? subStatusText("studio.subStatus.batch.showBlocked", { count: batchShowBlockedCount }, "숨긴 상위 그룹 안의 {count}개는 그룹을 먼저 표시해야 해요.")
                : subStatusText("studio.subStatus.batch.noHiddenToShow", "현재 선택에는 다시 표시할 숨긴 레이어가 없어요.")
              : undefined
        }
        preferredSide="top"
        hint={{
          id: "layer-batch-show",
          title: "선택 레이어 표시",
          description: "현재 검색 결과 안에서 선택한 숨김 레이어를 다시 보이게 해요.",
          preview: "layer-visibility",
        }}
      >
        <button
          type="button"
          disabled={mutationDisabled || batchShowIds.length === 0}
          onClick={() => onAction({ type: "set-items-hidden", ids: batchShowIds, hidden: false })}
          className={batchActionBtn}
          aria-label={`현재 결과의 선택 ${batchShowIds.length}개 표시${
            batchShowBlockedCount > 0 ? `, 숨긴 상위 그룹 ${batchShowBlockedCount}개 제외` : ""
          }`}
        >
          <Eye size={13} />
        </button>
      </StudioToolHintTarget>
      <StudioToolHintTarget
        disabled={mutationDisabled || batchSelectedIds.length === 0}
        unavailableReason={
          readOnly
            ? subStatusText("studio.subStatus.batch.readOnlyHide", "읽기 전용 작업공간에서는 레이어를 숨길 수 없어요.")
            : batchSelectedIds.length === 0
              ? subStatusText("studio.subStatus.batch.selectFirst", "먼저 레이어를 하나 이상 선택하세요.")
              : undefined
        }
        preferredSide="top"
        hint={{
          id: "layer-batch-hide",
          title: "선택 레이어 숨김",
          description: "선택한 레이어를 문서에서 지우지 않고 캔버스에서만 숨겨요.",
          preview: "layer-visibility",
          tip: "나중에 눈 아이콘으로 다시 표시할 수 있어요.",
        }}
      >
        <button
          type="button"
          disabled={mutationDisabled || batchSelectedIds.length === 0}
          onClick={() => onAction({ type: "set-items-hidden", ids: batchSelectedIds, hidden: true })}
          className={batchActionBtn}
          aria-label={`현재 결과의 선택 ${batchSelectedIds.length}개 숨김`}
        >
          <EyeOff size={13} />
        </button>
      </StudioToolHintTarget>
      <StudioToolHintTarget
        disabled={mutationDisabled || batchSelectedIds.length === 0}
        unavailableReason={
          readOnly
            ? subStatusText("studio.subStatus.batch.readOnlyLock", "읽기 전용 작업공간에서는 레이어를 잠글 수 없어요.")
            : batchSelectedIds.length === 0
              ? subStatusText("studio.subStatus.batch.selectFirst", "먼저 레이어를 하나 이상 선택하세요.")
              : undefined
        }
        preferredSide="top"
        hint={{
          id: "layer-batch-lock",
          title: "선택 레이어 잠금",
          description: "선택한 레이어를 고정해 캔버스에서 실수로 이동하거나 편집하지 않도록 보호해요.",
          preview: "layer-lock",
        }}
      >
        <button
          type="button"
          disabled={mutationDisabled || batchSelectedIds.length === 0}
          onClick={() => onAction({ type: "set-items-locked", ids: batchSelectedIds, locked: true })}
          className={batchActionBtn}
          aria-label={`현재 결과의 선택 ${batchSelectedIds.length}개 잠금`}
        >
          <Lock size={13} />
        </button>
      </StudioToolHintTarget>
      <StudioToolHintTarget
        disabled={mutationDisabled || batchUnlockIds.length === 0}
        unavailableReason={
          readOnly
            ? subStatusText("studio.subStatus.batch.readOnlyUnlock", "읽기 전용 작업공간에서는 레이어 잠금을 해제할 수 없어요.")
            : batchUnlockIds.length === 0
              ? batchUnlockBlockedCount > 0
                ? subStatusText("studio.subStatus.batch.unlockBlocked", { count: batchUnlockBlockedCount }, "잠긴 상위 그룹 안의 {count}개는 그룹 잠금을 먼저 풀어야 해요.")
                : subStatusText("studio.subStatus.batch.noUnlockable", "현재 선택에는 잠금을 풀 수 있는 레이어가 없어요.")
              : undefined
        }
        preferredSide="top"
        hint={{
          id: "layer-batch-unlock",
          title: "선택 레이어 잠금 해제",
          description: "선택한 레이어의 보호를 풀어 다시 옮기고 변형하고 편집할 수 있게 해요.",
          preview: "layer-lock",
        }}
      >
        <button
          type="button"
          disabled={mutationDisabled || batchUnlockIds.length === 0}
          onClick={() => onAction({ type: "set-items-locked", ids: batchUnlockIds, locked: false })}
          className={batchActionBtn}
          aria-label={`현재 결과의 선택 ${batchUnlockIds.length}개 잠금 해제${
            batchUnlockBlockedCount > 0 ? `, 잠긴 상위 그룹 ${batchUnlockBlockedCount}개 제외` : ""
          }`}
        >
          <LockOpen size={13} />
        </button>
      </StudioToolHintTarget>
      <StudioToolHintTarget
        disabled={mutationDisabled || batchSelectedIds.length < 2}
        unavailableReason={
          readOnly
            ? subStatusText("studio.subStatus.batch.readOnlyMerge", "읽기 전용 작업공간에서는 레이어를 병합할 수 없어요.")
            : batchSelectedIds.length < 2
              ? subStatusText("studio.subStatus.batch.mergeNeedsTwo", "병합할 레이어를 두 개 이상 선택하세요.")
              : undefined
        }
        preferredSide="top"
        hint={{
          id: "layer-batch-merge-selected",
          title: batchMergeFallbackNote ? "선택 레이어 묶기 (병합 보류)" : "선택 레이어 병합",
          description:
            batchMergeFallbackNote ??
            "선택한 두 개 이상의 레이어를 표시 순서대로 하나의 결과로 합쳐요. 원본 레이어는 따로 편집할 수 없어요.",
          preview: "layer-merge",
          tip: "편집 가능한 원본을 유지하려면 병합 전에 프로젝트 체크포인트를 만들어 두세요.",
        }}
      >
        <button
          type="button"
          disabled={mutationDisabled || batchSelectedIds.length < 2}
          onClick={() => requestMerge(`selected:${batchSelectedIds.join(",")}`, { type: "merge-selected", ids: batchSelectedIds }, batchMergeFallbackNote)}
          className={pendingMergeKey === `selected:${batchSelectedIds.join(",")}` ? cn(batchActionBtn, "border-warning/60 bg-warning/10 px-2 text-xs font-semibold text-warning") : batchActionBtn}
          aria-label={batchMergeFallbackNote ? `선택 레이어 ${batchSelectedIds.length}개 묶기 (병합 보류)` : pendingMergeKey === `selected:${batchSelectedIds.join(",")}` ? `선택 레이어 ${batchSelectedIds.length}개 병합 확정, 원본을 따로 편집할 수 없어요` : `선택 레이어 ${batchSelectedIds.length}개 병합`}
          aria-describedby={batchMergeFallbackNote ? mergeFallbackNoteId : undefined}
          title={batchMergeFallbackNote ?? undefined}
        >
          {pendingMergeKey === `selected:${batchSelectedIds.join(",")}` ? "병합 확정" : <Layers3 size={13} />}
        </button>
      </StudioToolHintTarget>
      <StudioToolHintTarget
        disabled={mutationDisabled}
        unavailableReason={
          readOnly ? subStatusText("studio.subStatus.batch.readOnlyFlatten", "읽기 전용 작업공간에서는 표시 레이어를 병합할 수 없어요.") : undefined
        }
        preferredSide="top"
        hint={{
          id: "layer-batch-flatten-visible",
          title: flattenVisibleFallbackNote ? "표시 레이어 묶기 (병합 보류)" : "표시 레이어 병합",
          description:
            flattenVisibleFallbackNote ??
            "현재 보이는 레이어 전체를 화면에 보이는 순서대로 하나의 결과로 합쳐요. 원본 레이어는 따로 편집할 수 없어요.",
          preview: "layer-merge",
          tip: "숨겨진 레이어는 결과에 포함되지 않아요.",
        }}
      >
        <button
          type="button"
          disabled={mutationDisabled}
          onClick={() => requestMerge("flatten-visible", { type: "flatten-visible" }, flattenVisibleFallbackNote)}
          className={pendingMergeKey === "flatten-visible" ? cn(batchActionBtn, "border-warning/60 bg-warning/10 px-2 text-xs font-semibold text-warning") : batchActionBtn}
          aria-label={flattenVisibleFallbackNote ? "표시 레이어 묶기 (병합 보류)" : pendingMergeKey === "flatten-visible" ? "표시 레이어 병합 확정, 원본을 따로 편집할 수 없어요" : "표시 레이어 병합"}
          aria-describedby={flattenVisibleFallbackNote ? flattenFallbackNoteId : undefined}
          title={flattenVisibleFallbackNote ?? undefined}
        >
          {pendingMergeKey === "flatten-visible" ? "병합 확정" : <Grid2X2 size={13} />}
        </button>
      </StudioToolHintTarget>
      <StudioToolHintTarget
        preferredSide="top"
        hint={{
          id: "layer-batch-more",
          title: "일괄 작업 더보기",
          description: "선택한 레이어의 그룹, 역할, 색 라벨, 삭제를 한 메뉴에서 처리해요.",
          preview: "layer-actions",
        }}
      >
        <button
          type="button"
          onClick={(event) => onOpenActionMenu(event, { kind: "batch", id: "selection" })}
          aria-haspopup="dialog"
          aria-expanded={actionTargetKind === "batch"}
          aria-controls={actionPopoverId}
          className={batchActionBtn}
          aria-label="선택 레이어 일괄 작업 더보기"
        >
          <MoreHorizontal size={15} />
        </button>
      </StudioToolHintTarget>

      <details
        data-studio-layer-batch-maintenance="true"
        className="mt-1 w-full rounded-lg border border-line/70 bg-card/70 px-2 py-1 text-xs [word-break:keep-all]"
      >
        <summary className={cn("flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded px-1 font-semibold text-fg-2 hover:text-fg", focusRing)}>
          <span>빠른 정리 · 한 레이어만 보기 · 합성 방식 · 휴지통</span>
          <span className="tabular-nums text-fg-3">
            빈 {emptyLayerCount} · 휴지통 {recentlyDeletedEntries.length}
          </span>
        </summary>
        <div className="mt-1.5 flex flex-wrap gap-1.5 border-t border-line/50 pt-2">
          {onDeleteEmptyLayers ? (
            <button
              type="button"
              disabled={mutationDisabled || emptyLayerCount === 0}
              data-studio-layer-delete-empty-btn="true"
              onClick={onDeleteEmptyLayers}
              className={cn(batchActionBtn, "px-2.5 text-xs font-semibold [word-break:keep-all] disabled:opacity-45")}
            >
              빈 레이어 {emptyLayerCount}개 삭제
            </button>
          ) : null}
          {onToggleLayerSolo && primaryId ? (
            <button
              type="button"
              aria-pressed={isSoloActive}
              data-studio-layer-batch-solo-btn="true"
              onClick={() => onToggleLayerSolo(primaryId)}
              className={cn(
                batchActionBtn,
                "px-2.5 text-xs font-semibold [word-break:keep-all]",
                isSoloActive && "border-accent bg-accent-soft text-accent",
              )}
            >
              {isSoloActive ? "전체 레이어 보기" : "선택 레이어만 보기"}
            </button>
          ) : null}
          {(onPreviewBlendMode || onCommitBlendMode) ? (
            <details className="w-full rounded border border-line/60 bg-panel/60 p-1.5">
              <summary className={cn("flex min-h-11 cursor-pointer list-none items-center justify-between px-1.5 text-xs font-semibold text-fg-2", focusRing)}>
                <span>합성 방식 미리보기</span>
                <span className="text-fg-3">{studioLayerBlendModeLabel(activeBlendMode)}</span>
              </summary>
              <div
                className="mt-1 grid max-h-40 grid-cols-2 gap-1 overflow-y-auto pt-1"
                onMouseLeave={() => onPreviewBlendMode?.(null)}
              >
                {STUDIO_LAYER_BLEND_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={mutationDisabled}
                    aria-pressed={activeBlendMode === opt.id}
                    data-studio-blend-hover-option={opt.id}
                    onMouseEnter={() => onPreviewBlendMode?.(opt.id)}
                    onFocus={() => onPreviewBlendMode?.(opt.id)}
                    onBlur={() => onPreviewBlendMode?.(null)}
                    onClick={() => onCommitBlendMode?.(opt.id)}
                    className={cn(
                      "min-h-11 rounded border px-2 text-left text-xs font-medium [word-break:keep-all]",
                      activeBlendMode === opt.id
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-card text-fg-2 hover:bg-raised",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </details>
          ) : null}
          {recentlyDeletedEntries.length > 0 && onRestoreDeletedEntry ? (
            <div className="w-full space-y-1 border-t border-line/50 pt-1.5">
              <p className="text-xs font-semibold text-fg-3">최근 삭제 복구 휴지통</p>
              {recentlyDeletedEntries.map((entry) => (
                <div key={entry.entryId} className="flex items-center justify-between gap-1.5 rounded border border-line/60 bg-panel/70 px-2 py-1">
                  <span className="min-w-0 truncate text-xs text-fg">
                    {entry.kind === "manuscript" ? "[원고] " : ""}{entry.label}
                  </span>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      onClick={() => { setPurgeConfirmId(null); onRestoreDeletedEntry(entry.entryId); }}
                      className="min-h-11 rounded border border-accent/45 bg-accent-soft px-2.5 text-xs font-semibold text-accent"
                    >
                      복구
                    </button>
                    {onPurgeDeletedEntry ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (purgeConfirmId !== entry.entryId) { setPurgeConfirmId(entry.entryId); return; }
                          setPurgeConfirmId(null);
                          onPurgeDeletedEntry(entry.entryId);
                        }}
                        className={purgeConfirmId === entry.entryId ? "min-h-11 rounded border border-bad/50 bg-bad/10 px-2 text-xs font-semibold text-bad" : "min-h-11 rounded border border-line bg-card px-2 text-xs text-fg-3 hover:text-bad"}
                        aria-label={purgeConfirmId === entry.entryId ? `${entry.label} 영구 삭제 확정, 복구할 수 없어요` : `${entry.label} 영구 삭제`}
                        title={purgeConfirmId === entry.entryId ? "한 번 더 누르면 복구할 수 없이 삭제해요" : "영구 삭제"}
                      >
                        {purgeConfirmId === entry.entryId ? "삭제 확정" : "영구삭제"}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </details>
    </div>
  );
}
