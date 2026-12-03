import { useSyncExternalStore } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { EMPTY_STUDIO_SAVE_SYNC_SIGNALS } from "../studio-save-sync-signals";
import type { StudioSaveSyncSignals, StudioSaveSyncSignalStore } from "../studio-save-sync-signals";

export type StudioDrawingSaveDotState = "saved" | "saving" | "pending" | "problem";

/** 저장 점 4상태. 실패·다른 탭 편집은 문제, 저장 중, 이 기기에 남지 않은 변경, 저장됨. */
function resolveStudioDrawingSaveDotState(signals: StudioSaveSyncSignals, saving: boolean): StudioDrawingSaveDotState {
  const receipt = signals.lastReceipt;
  const failed = signals.lastFailureAtMs !== null && (receipt === null || signals.lastFailureAtMs > receipt.savedAtMs);
  if (failed || signals.leadership === "follower") return "problem";
  if (saving) return "saving";
  const pending = signals.editGeneration > signals.durableGeneration || signals.pendingFingerprint !== signals.durablePendingFingerprint;
  return receipt === null || pending ? "pending" : "saved";
}

const NOOP_SUBSCRIBE = () => () => {};

/** 제목 옆 저장 점과 그 상태 문장. 데스크톱 제목 팝오버와 폰 원고 정보 시트가 같은 판정을 쓴다. */
export function useStudioDrawingSaveDot(s: { readonly saving: boolean; readonly saveSyncStore?: StudioSaveSyncSignalStore }) {
  const bt = useBilingual("studio.drawingClarity");
  const signals = useSyncExternalStore(
    s.saveSyncStore ? s.saveSyncStore.subscribe : NOOP_SUBSCRIBE,
    () => (s.saveSyncStore ? s.saveSyncStore.getSignals() : EMPTY_STUDIO_SAVE_SYNC_SIGNALS),
    () => EMPTY_STUDIO_SAVE_SYNC_SIGNALS,
  );
  const dot = resolveStudioDrawingSaveDotState(signals, s.saving);
  const dotLabel = dot === "saved" ? bt("이 기기에 저장됨", "Saved on this device")
    : dot === "saving" ? bt("저장 중", "Saving")
      : dot === "problem"
        ? signals.leadership === "follower" ? bt("다른 탭에서 편집 중이라 이 탭은 저장되지 않아요", "Open in another tab — this tab won't save") : bt("저장하지 못했어요", "Couldn't save")
        : signals.lastReceipt === null ? bt("아직 저장 전", "Not saved yet") : bt("저장 전 변경 있음", "Unsaved changes");
  return { dot, dotLabel };
}
