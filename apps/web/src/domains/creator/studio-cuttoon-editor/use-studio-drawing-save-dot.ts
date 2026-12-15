import { useSyncExternalStore } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { EMPTY_STUDIO_SAVE_SYNC_SIGNALS } from "../workspace/save-sync-signals";
import type { StudioSaveSyncSignals, StudioSaveSyncSignalStore } from "../workspace/save-sync-signals";

export type StudioDrawingSaveDotState = "saved" | "saving" | "pending" | "problem";

/** 저장 점 4상태. 실패·다른 탭 편집은 문제, 저장 중, 이 기기에 남지 않은 변경, 저장됨. */
function resolveStudioDrawingSaveDotState(signals: StudioSaveSyncSignals, saving: boolean): StudioDrawingSaveDotState {
  const receipt = signals.lastReceipt;
  const failed = signals.lastFailureAtMs !== null && (receipt === null || signals.lastFailureAtMs > receipt.savedAtMs);
  if (signals.leadership === "follower") return "problem";
  if (saving) return "saving";
  if (failed) return "problem";
  const pending = signals.editGeneration > signals.durableGeneration || signals.pendingFingerprint !== signals.durablePendingFingerprint;
  return receipt === null || pending ? "pending" : "saved";
}

const NOOP_SUBSCRIBE = () => () => {};

/** 제목 옆 저장 점과 그 상태 문장. 데스크톱 제목 팝오버와 폰 원고 정보 시트가 같은 판정을 쓴다. */
export function useStudioDrawingSaveDot(s: {
  readonly saving: boolean;
  readonly saveSyncStore?: StudioSaveSyncSignalStore;
  /** 페이지가 모두 비었는지 보려고 읽는다. 없으면 '새 원고'로 판정하지 않는다. */
  readonly pages?: readonly { readonly elements?: readonly unknown[] }[];
}) {
  const bt = useBilingual("studio.drawingClarity");
  const signals = useSyncExternalStore(
    s.saveSyncStore ? s.saveSyncStore.subscribe : NOOP_SUBSCRIBE,
    () => (s.saveSyncStore ? s.saveSyncStore.getSignals() : EMPTY_STUDIO_SAVE_SYNC_SIGNALS),
    () => EMPTY_STUDIO_SAVE_SYNC_SIGNALS,
  );
  const dot = resolveStudioDrawingSaveDotState(signals, s.saving);
  // 저장 기록도, 저장할 변경도, 그린 것도 없는 원고는 경고가 아니라 중립 '새 원고'로 부른다.
  const unchanged = signals.editGeneration <= signals.durableGeneration && signals.pendingFingerprint === signals.durablePendingFingerprint;
  const freshDraft = dot === "pending" && signals.lastReceipt === null && unchanged
    && Array.isArray(s.pages) && s.pages.every((page) => (page.elements?.length ?? 0) === 0);
  const dotLabel = dot === "saved" ? bt("이 기기에 저장됨", "Saved on this device")
    : dot === "saving" ? bt("저장 중", "Saving")
      : dot === "problem"
        ? signals.leadership === "follower" ? bt("다른 탭에서 편집 중이라 이 탭은 저장되지 않아요", "Open in another tab — this tab won't save") : bt("저장하지 못했어요", "Couldn't save")
        : freshDraft ? bt("새 원고", "New draft")
          : signals.lastReceipt === null ? bt("아직 저장 전", "Not saved yet") : bt("저장 전 변경 있음", "Unsaved changes");
  const readOnly = signals.leadership === "follower";
  const summary = readOnly ? bt("다른 탭 편집 중", "Editing in another tab")
    : dot === "problem" ? bt("저장 확인 필요", "Check save") : dotLabel;
  const detail = readOnly ? bt("편집 중인 탭에서 작업과 저장을 이어가세요.", "Continue working and saving in the tab that owns this draft.")
    : dot === "problem" ? bt("다시 저장하거나 문제 해결에서 복구 방법을 확인하세요.", "Try saving again, or open troubleshooting for recovery options.")
      : dot === "saving" ? bt("원고를 저장하고 있어요. 완료 후 상태가 바뀌어요.", "Your draft is saving. This status will update when it finishes.")
        : dot === "pending" ? signals.lastReceipt === null
          ? bt("첫 저장이 완료되면 이곳에서 확인할 수 있어요.", "Your first completed save will appear here.")
          : bt("아직 이 기기에 저장하지 않은 변경이 있어요.", "This device still has unsaved changes.")
        : bt("현재 변경 내용이 이 기기에 저장됐어요.", "Your current changes are saved on this device.");
  return { dot, freshDraft, dotLabel, summary, detail, canSave: !s.saving && !readOnly, lastSavedAtMs: signals.lastReceipt?.savedAtMs ?? null };
}
