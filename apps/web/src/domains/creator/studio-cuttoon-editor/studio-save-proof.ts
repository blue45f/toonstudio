/**
 * Honest SaveProof derivation driven strictly by verified StudioSaveSyncSignals.
 * Never displays technical jargon (OPFS/SQLite/CRDT/revision/lease) and never
 * reports `local-saved` before receipt durability equals latest edit generation.
 */

import type { StudioWorkMode } from "../project/work-mode";
import type { StudioSaveSyncSignals } from "../workspace/save-sync-signals";

export interface StageLensStep {
  readonly id: string;
  readonly code: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly workMode: StudioWorkMode;
}

export const STUDIO_FIVE_WORKFLOW_STAGES: readonly StageLensStep[] = Object.freeze([
  { id: "plan", code: "01", labelKo: "기획·콘티", labelEn: "Plan · Story", workMode: "storyboard" },
  { id: "material", code: "02", labelKo: "3D·소재·리서치", labelEn: "3D · Assets", workMode: "all" },
  { id: "draw", code: "03", labelKo: "작화·채색·식자", labelEn: "Draw · Color", workMode: "draw" },
  { id: "review", code: "04", labelKo: "검수·연재 협업", labelEn: "Review · Collab", workMode: "post" },
  { id: "publish", code: "05", labelKo: "출고·독자 발견", labelEn: "Export · Publish", workMode: "finish" },
]);

export function stageIdForWorkMode(workMode: StudioWorkMode): string {
  if (workMode === "color" || workMode === "lettering") return "draw";
  const exact = STUDIO_FIVE_WORKFLOW_STAGES.find((step) => step.workMode === workMode);
  return exact ? exact.id : "draw";
}

export type StudioSaveProofState = "local-saved" | "saving" | "offline-queued" | "attention" | "read-only";

export interface StudioSaveProofView {
  readonly state: StudioSaveProofState;
  readonly chipLabel: string;
  readonly detailMessage: string;
  readonly lastSavedTimeLabel: string | null;
  readonly canRetrySave: boolean;
}

function formatSavedTime(savedAtMs: number | null, isKo: boolean): string | null {
  if (savedAtMs === null || !Number.isFinite(savedAtMs) || savedAtMs <= 0) return null;
  const date = new Date(savedAtMs);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return isKo ? `${hh}:${mm} 기준` : `at ${hh}:${mm}`;
}

export function deriveStudioSaveProof(
  signals: StudioSaveSyncSignals,
  options: {
    readonly saving?: boolean;
    readonly readOnly?: boolean;
    readonly rejectedStrokeCount?: number;
    readonly locale?: string;
  } = {},
): StudioSaveProofView {
  const isKo = (options.locale ?? "ko").startsWith("ko");
  const savedTime = formatSavedTime(signals.lastReceipt?.savedAtMs ?? null, isKo);

  if (options.readOnly || signals.leadership === "follower") {
    return {
      state: "read-only",
      chipLabel: isKo ? "다른 화면에서 편집 중" : "Viewing only",
      detailMessage: isKo
        ? "이 창에서는 보기만 가능해요. 편집 중인 화면을 닫은 뒤 저장할 수 있어요."
        : "This window is view-only while another window holds active edits.",
      lastSavedTimeLabel: savedTime,
      canRetrySave: false,
    };
  }

  if (options.saving) {
    return {
      state: "saving",
      chipLabel: isKo ? "저장 중…" : "Saving…",
      detailMessage: isKo
        ? "변경한 그림과 페이지를 이 기기에 안전하게 기록하고 있어요."
        : "Writing your latest strokes and pages safely on this device.",
      lastSavedTimeLabel: savedTime,
      canRetrySave: false,
    };
  }

  const hasFailure = signals.lastFailureAtMs !== null
    && (signals.lastReceipt === null || signals.lastFailureAtMs >= signals.lastReceipt.savedAtMs);
  if (hasFailure || signals.durability === "unavailable" || (options.rejectedStrokeCount ?? 0) > 0) {
    return {
      state: "attention",
      chipLabel: isKo ? "저장 확인 필요" : "Check save",
      detailMessage: isKo
        ? "최근 변경이 아직 완전히 기록되지 않았어요. 저장 버튼을 눌러 다시 확인해 주세요."
        : "Recent changes could not be confirmed yet. Press Save now to verify.",
      lastSavedTimeLabel: savedTime,
      canRetrySave: true,
    };
  }

  const durableMatched = signals.durableGeneration >= signals.editGeneration
    && signals.lastReceipt !== null
    && signals.pendingFingerprint === signals.durablePendingFingerprint;

  if (!signals.isOnline || !durableMatched) {
    return {
      state: "offline-queued",
      chipLabel: !signals.isOnline
        ? (isKo ? "오프라인 안전 보관" : "Saved offline")
        : (isKo ? "저장 대기 중" : "Pending save"),
      detailMessage: !signals.isOnline
        ? (isKo
          ? "연결이 없어도 작업은 이 기기에 보관돼요. 다시 연결되면 자동으로 맞춰요."
          : "Work stays safely kept on this device while offline and syncs once back online.")
        : (isKo
          ? "방금 그린 내용을 이 기기에 정리해 저장하고 있어요."
          : "Preparing your latest changes for safe device storage."),
      lastSavedTimeLabel: savedTime,
      canRetrySave: true,
    };
  }

  return {
    state: "local-saved",
    chipLabel: isKo ? "이 기기에 저장됨" : "Saved on device",
    detailMessage: isKo
      ? "모든 변경이 이 기기에 안전하게 기록됐어요."
      : "All recent changes are safely recorded on this device.",
    lastSavedTimeLabel: savedTime,
    canRetrySave: false,
  };
}
