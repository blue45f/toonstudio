/**
 * Attention-only projection for local recovery, CRDT operation delivery and server-draft handoff.
 *
 * These are three independent protection stages. The model never collapses them into a single
 * optimistic "saved" state and never invents another network or persistence authority.
 */

import type {
  StudioLivePersistenceDurability,
  StudioLiveSyncPhase,
} from "./live/studio-live-sync-safety";
import type { StudioLiveTransportMode } from "./live/studio-live-collaboration-transport";
import { offlineConflictText } from "./offline/branch-merge/studio-offline-conflict-i18n";
import { r3c07StatusText } from "./status-i18n/studio-panel-extended-status-i18n-core";

export type StudioDraftOperationSyncTone =
  | "success"
  | "progress"
  | "warning"
  | "danger"
  | "neutral";

export type StudioDraftOperationSyncAction =
  | "retry"
  | "export-recovery"
  | "versions"
  | null;

export interface StudioDraftOperationSyncAssistantInput {
  readonly liveContextAvailable: boolean;
  readonly syncPhase: StudioLiveSyncPhase;
  readonly pendingCount: number;
  readonly offlinePendingCount?: number;
  readonly offlineConflictCount?: number;
  readonly persistenceDurability: StudioLivePersistenceDurability;
  readonly editsDurablyProtected: boolean;
  readonly mode: StudioLiveTransportMode | null;
  readonly collaborationSyncPending: boolean;
  readonly recoveryUpdateCount: number;
  readonly recoveryExportAvailable: boolean;
  readonly recoveryExported: boolean;
  readonly localCheckpointCount: number;
  readonly localRole: "leader" | "follower" | null;
  readonly serverRevision: number | null;
  readonly hasServerDocument: boolean;
  readonly hydrated: boolean;
  readonly hydrationFailed: boolean;
  readonly saving: boolean;
}

export interface StudioDraftOperationSyncAssistantModel {
  readonly visible: boolean;
  readonly tone: StudioDraftOperationSyncTone;
  readonly compactLabel: string;
  readonly headline: string;
  readonly detail: string;
  readonly primaryAction: StudioDraftOperationSyncAction;
  readonly primaryActionLabel: string | null;
  readonly canExportBackup: boolean;
  readonly deviceSummary: string;
  readonly operationSummary: string;
  readonly serverSummary: string;
  readonly ariaLiveMessage: string;
}

const MAX_SAFE_COUNT = 2_147_483_647;

function safeCount(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? Math.min(value, MAX_SAFE_COUNT)
    : 0;
}

function validRevision(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1
    ? Math.min(value, MAX_SAFE_COUNT)
    : null;
}

function deviceSummary(input: StudioDraftOperationSyncAssistantInput): string {
  if (input.hydrationFailed) return "원고를 열지 못해 기존 복구 기록을 그대로 두고 있어요.";
  if (!input.hydrated) return "원고를 모두 불러온 뒤 기기 복구 저장을 시작해요.";
  if (input.localRole === "leader") {
    const count = safeCount(input.localCheckpointCount);
    return count > 0
      ? `이 탭이 복구 저장을 맡고 있고, 기기 복구 지점 ${count.toLocaleString("ko-KR")}개가 있어요.`
      : offlineConflictText("deviceWriterRole");
  }
  if (input.localRole === "follower") {
    return "먼저 연 다른 탭이 이 기기의 복구 저장을 맡고 있어요.";
  }
  return "이 기기에서 복구 저장을 맡을 탭을 확인하고 있어요.";
}

function operationSummary(input: StudioDraftOperationSyncAssistantInput): string {
  const pending = safeCount(input.pendingCount);
  const recoveryCount = Math.max(pending, safeCount(input.recoveryUpdateCount));
  // 자동 저장 지점 수와 독립인 실제 연산 복구 저장소의 내구 상태를 확인한다.
  const deviceProtected = input.liveContextAvailable
    && input.mode === "server"
    && input.persistenceDurability === "durable"
    && input.editsDurablyProtected
    && input.hydrated
    && !input.hydrationFailed
    && safeCount(input.recoveryUpdateCount) === 0;
  switch (input.syncPhase) {
    case "recovery-required":
      return recoveryCount > 0
        ? `서버 원고와 분리된 로컬 변경 ${recoveryCount.toLocaleString("ko-KR")}개를 덮어쓰지 않고 보관했어요.`
        : "서버 원고와 분리된 로컬 변경을 덮어쓰지 않고 보관했어요.";
    case "revoked":
      return "작품 편집 권한이 회수돼서 새 변경 전송을 멈췄어요.";
    case "admission-denied":
      return "지금 계정에는 이 작업실의 변경을 서버에 보낼 권한이 없어요.";
    case "durability-risk":
      return input.editsDurablyProtected
        ? "변경 보호 상태를 다시 확인하고 있어요."
        : "서버와 기기 복구 저장소가 모두 준비되지 않아서, 새 변경이 보호되는지 확인해야 해요.";
    case "read-only-follower":
      return "먼저 연 다른 탭이 변경 전송을 맡고 있어요. 이 탭은 안전하게 이어받을 때까지 기다려요.";
    case "unsupported-jam":
      return "이 브라우저에서는 저장하기 전 실시간 공동 작업을 쓸 수 없어요.";
    case "offline-queued":
      if (deviceProtected && pending > 0) {
        return r3c07StatusText("studio.panelStatus.r3c07.draftSync.offlineDurableQueued", {
          count: pending.toLocaleString("ko-KR"),
        }, "협업 변경 {count}건이 이 기기의 전송 대기열에 저장됐어요. 아직 팀 서버에 반영되지 않았어요.");
      }
      return pending > 0
        ? offlineConflictText("pendingLabel", { count: pending })
        : offlineConflictText("connectionWait");
    case "retrying":
      return pending > 0
        ? `변경 ${pending.toLocaleString("ko-KR")}개를 보관한 채 팀 서버에 다시 연결하고 있어요.`
        : "팀 서버에 다시 연결하고 있어요.";
    case "repairing":
      return "서버 상태와 이 기기의 변경 기록을 비교해 안전한 상태로 복구하고 있어요.";
    case "syncing":
      return pending > 0
        ? `변경 ${pending.toLocaleString("ko-KR")}개를 차례로 서버에 반영하고 있어요.`
        : "새 변경을 서버에 반영하고 있어요.";
    case "synced":
      if (deviceProtected && pending === 0 && !input.collaborationSyncPending) {
        return r3c07StatusText("studio.panelStatus.r3c07.draftSync.serverAndDeviceProtected",
          "팀 서버와 이 기기의 복구 저장소에 원고를 보호해요.");
      }
      return input.mode === "local"
        ? "이 기기에서 열린 탭끼리 변경을 맞췄어요. 다른 기기에서 이어 가려면 서버 원고도 저장해 주세요."
        : "새 변경을 팀 서버에 모두 반영했어요.";
    default:
      return input.collaborationSyncPending
        ? "공동 작업 변경을 안전하게 정리하고 있어요."
        : "변경 보호와 서버 연결을 준비하고 있어요.";
  }
}

function serverSummary(input: StudioDraftOperationSyncAssistantInput): string {
  const revision = validRevision(input.serverRevision);
  if (input.hydrationFailed) return "지금 화면으로 서버 원고를 덮어쓰지 않아요.";
  if (input.saving) return "지금 원고를 서버 초안으로 저장하고 있어요.";
  if (safeCount(input.offlinePendingCount) > 0 || safeCount(input.offlineConflictCount) > 0) return offlineConflictText("serverPending");
  if (!input.hasServerDocument) return "아직 서버 원고가 없어요. 첫 초안을 저장하면 다른 기기에서 이어 갈 수 있어요.";
  if (revision === null) return "서버 원고 연결은 확인했고, 버전 정보를 불러오고 있어요.";
  if (
    input.mode === "server"
    && input.syncPhase === "synced"
    && safeCount(input.pendingCount) === 0
    && !input.collaborationSyncPending
  ) {
    return `서버 원고 r${revision}까지 확인돼서 다른 기기에서 이어서 작업할 수 있어요.`;
  }
  if (input.mode === "local" && input.syncPhase === "synced") {
    return `같은 기기의 탭끼리 변경만 맞췄어요. 다른 기기에서 이어 가려면 서버 원고도 저장해야 해요. 지금 서버에는 r${revision} 원고가 있어요.`;
  }
  return `서버의 r${revision} 원고는 그대로 남고, 대기 중인 변경이 끝나면 최신 초안으로 갱신할 수 있어요.`;
}

function actionLabel(action: StudioDraftOperationSyncAction): string | null {
  if (action === "retry") return "서버 연결 다시 확인";
  if (action === "export-recovery") return "로컬 변경 복구 파일";
  if (action === "versions") return "버전·복구 확인";
  return null;
}

export function resolveStudioDraftOperationSyncAssistant(
  input: StudioDraftOperationSyncAssistantInput,
): StudioDraftOperationSyncAssistantModel {
  const pending = safeCount(input.pendingCount);
  const recoveryCount = safeCount(input.recoveryUpdateCount);
  const offlinePending = safeCount(input.offlinePendingCount);
  const offlineConflicts = safeCount(input.offlineConflictCount);
  const visible = input.collaborationSyncPending
    || offlinePending > 0
    || offlineConflicts > 0
    || pending > 0
    || recoveryCount > 0
    || (
      input.liveContextAvailable
      && input.syncPhase !== "synced"
      && input.syncPhase !== "initializing"
    );

  let tone: StudioDraftOperationSyncTone = "neutral";
  let compactLabel = "변경 동기화 확인";
  let headline = "기기와 서버의 변경 상태를 확인하고 있어요";
  let detail = operationSummary(input);
  let primaryAction: StudioDraftOperationSyncAction = null;

  if (input.syncPhase === "recovery-required" || recoveryCount > 0) {
    tone = "danger";
    compactLabel = "로컬 변경 복구 필요";
    headline = "서버 원고와 분리된 변경을 먼저 보존해 주세요";
    primaryAction = input.recoveryExportAvailable && !input.recoveryExported
      ? "export-recovery"
      : "versions";
  } else if (input.syncPhase === "revoked" || input.syncPhase === "admission-denied") {
    tone = "danger";
    compactLabel = input.syncPhase === "revoked" ? "편집 권한 회수됨" : "작업실 권한 없음";
    headline = "서버 원고는 바꾸지 않고 권한과 복구 기록을 그대로 둬요";
    primaryAction = "versions";
  } else if (input.syncPhase === "durability-risk") {
    tone = "danger";
    compactLabel = "변경 보호 확인 필요";
    headline = "새 변경을 안전하게 보호할 경로를 다시 확인해 주세요";
    primaryAction = "retry";
  } else if (offlineConflicts > 0) {
    tone = "warning";
    compactLabel = offlineConflictText("conflictLabel", { count: offlineConflicts });
    headline = offlineConflictText("conflictHeadline");
    detail = offlineConflictText("conflictDetail", { count: offlineConflicts });
  } else if (offlinePending > 0 && input.syncPhase === "synced") {
    tone = "warning";
    compactLabel = offlineConflictText("pendingLabel", { count: offlinePending });
    headline = offlineConflictText("pendingHeadline");
    detail = offlineConflictText("pendingDetail", { count: offlinePending });
  } else if (input.syncPhase === "read-only-follower") {
    tone = "warning";
    compactLabel = "다른 탭이 동기화 담당";
    headline = "먼저 연 탭이 저장과 서버 반영을 담당하고 있어요";
  } else if (input.syncPhase === "unsupported-jam") {
    tone = "warning";
    compactLabel = "공동 작업 제한됨";
    headline = "현재 브라우저에서는 저장 전 공동 작업이 제한돼요";
  } else if (input.syncPhase === "offline-queued") {
    tone = "warning";
    compactLabel = pending > 0
      ? offlineConflictText("sendQueueLabel", { count: pending.toLocaleString("ko-KR") })
      : offlineConflictText("offlineLabel");
    headline = offlineConflictText("connectionWait");
    primaryAction = "retry";
  } else if (input.syncPhase === "retrying") {
    tone = "warning";
    compactLabel = pending > 0
      ? `재연결 중 · ${pending.toLocaleString("ko-KR")}개 대기`
      : "서버 재연결 중";
    headline = "보관한 변경을 유지한 채 서버를 다시 연결하고 있어요";
    primaryAction = "retry";
  } else if (input.syncPhase === "repairing") {
    tone = "progress";
    compactLabel = "원고 동기화 복구 중";
    headline = "기기와 서버의 변경 기록을 안전하게 맞추고 있어요";
  } else if (input.syncPhase === "syncing" || pending > 0 || input.collaborationSyncPending) {
    tone = "progress";
    compactLabel = pending > 0
      ? `${pending.toLocaleString("ko-KR")}개 변경 동기화 중`
      : "변경 동기화 중";
    headline = "기기에 보호한 변경을 서버에 순서대로 반영하고 있어요";
  } else if (input.syncPhase === "synced") {
    tone = "success";
    // 로컬 탭 전용 세션에는 서버가 없다 — 상시 표시되는 칩이 서버 동기화로 읽히지 않게
    // 맞춘 대상을 그대로 적는다. 서버 확인이 끝난 경우에만 서버 동기화 완료라고 말한다.
    compactLabel = input.mode === "local" ? "기기 탭 동기화 완료" : "변경 동기화 완료";
    headline = input.mode === "local"
      ? "이 기기의 열린 탭끼리 변경 흐름이 최신 상태예요"
      : "기기와 서버의 변경 흐름이 최신 상태예요";
  }

  const model = {
    visible,
    tone,
    compactLabel,
    headline,
    detail,
    primaryAction,
    primaryActionLabel: actionLabel(primaryAction),
    canExportBackup: input.hydrated && !input.hydrationFailed,
    deviceSummary: deviceSummary(input),
    operationSummary: detail,
    serverSummary: serverSummary(input),
    ariaLiveMessage: `${compactLabel}. ${headline}`,
  } satisfies StudioDraftOperationSyncAssistantModel;

  return model;
}
