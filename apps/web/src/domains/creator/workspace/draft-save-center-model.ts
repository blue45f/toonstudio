import type { StudioOfflinePreviewPhase } from "../offline/studio-offline-owner-preview-visibility";
/**
 * Draft-save status projection for the Studio chrome.
 *
 * The editor has two different safety authorities: a device-local durable recovery writer and a
 * server revision. This module never collapses those into one ambiguous "saved" boolean. It is a
 * pure projection so browser events, React state and persistence I/O stay at the product boundary.
 */

import { isStudioDraftSaveConflictMessage } from "../studio-cuttoon-editor/studio-draft-save-error";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export { extractStudioDraftSaveError, isStudioDraftSaveConflictMessage } from "../studio-cuttoon-editor/studio-draft-save-error";

export type StudioDraftSaveTone =
  | "success"
  | "progress"
  | "warning"
  | "danger"
  | "neutral";

export const DRAFT_SAVE_TONE_CLASS: Readonly<Record<StudioDraftSaveTone, string>> = {
  success: "border-accent/35 bg-accent-soft/25 text-accent",
  progress: "border-accent/35 bg-accent-soft/25 text-accent",
  warning: "border-warning/40 bg-warning-soft/25 text-warning",
  danger: "border-danger/40 bg-danger-soft/25 text-danger",
  neutral: "border-line bg-card/95 text-fg-2",
};

export type StudioDraftSavePhase =
  | "load-risk"
  | "loading"
  | "blocked"
  | "metadata-required"
  | "saving"
  | "local-risk"
  | "server-risk"
  | "queued"
  | "offline"
  | "syncing"
  | "saved"
  | "local-only"
  | "preparing";

export type StudioDraftSavePrimaryAction = "save" | "versions" | "metadata";
export type StudioDraftSaveLocalRole = "leader" | "follower" | null;
export type StudioDraftSaveReliabilityLevel = "ok" | "degraded" | "failed";

export interface StudioDraftSaveReliabilitySignal {
  readonly level: StudioDraftSaveReliabilityLevel;
  readonly title: string;
  readonly detail?: string;
  readonly at: number;
}

export interface StudioDraftSaveStatusSection {
  readonly tone: StudioDraftSaveTone;
  readonly title: string;
  readonly detail: string;
}

export interface StudioDraftSaveCenterInput {
  readonly isOnline: boolean;
  readonly hydrated: boolean;
  readonly hydrationFailed: boolean;
  readonly offlinePreviewPhase?: StudioOfflinePreviewPhase;
  readonly metadataRequired: boolean;
  readonly saving: boolean;
  readonly durableSaveIntentPending?: boolean;
  readonly deferredSave: boolean;
  readonly collaborationLocked: boolean;
  readonly collaborationSyncPending: boolean;
  readonly localRole: StudioDraftSaveLocalRole;
  readonly localBasis: string | null;
  readonly localSaveSignal: StudioDraftSaveReliabilitySignal | null;
  readonly storageSignal: StudioDraftSaveReliabilitySignal | null;
  readonly hasServerDocument: boolean;
  readonly serverRevision: number | null;
  readonly checkpointCount: number;
  readonly versionCount: number;
  readonly lastServerSaveAt: number | null;
  readonly serverSaveError: string | null;
  readonly serverRevisionLoading: boolean;
  readonly serverRevisionError: string | null;
}

export interface StudioDraftSaveCenterViewModel {
  readonly phase: StudioDraftSavePhase;
  readonly tone: StudioDraftSaveTone;
  readonly compactLabel: string;
  readonly headline: string;
  readonly detail: string;
  readonly device: StudioDraftSaveStatusSection;
  readonly server: StudioDraftSaveStatusSection;
  readonly primaryAction: StudioDraftSavePrimaryAction;
  readonly saveActionLabel: string;
  readonly saveActionDisabled: boolean;
  readonly canOpenVersions: boolean;
  readonly shouldPromoteBackup: boolean;
  readonly ariaLiveMessage: string;
}

const MAX_SAFE_REVISION = 2_147_483_647;

function normalizedRevision(value: unknown): number | null {
  return typeof value === "number"
    && Number.isInteger(value)
    && value >= 1
    && value <= MAX_SAFE_REVISION
    ? value
    : null;
}

function normalizedCount(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? Math.min(value, MAX_SAFE_REVISION)
    : 0;
}

function failed(signal: StudioDraftSaveReliabilitySignal | null): boolean {
  return signal?.level === "failed";
}

function degraded(signal: StudioDraftSaveReliabilitySignal | null): boolean {
  return signal?.level === "degraded";
}

function hasLocalDurabilityRisk(input: StudioDraftSaveCenterInput): boolean {
  return failed(input.storageSignal)
    || failed(input.localSaveSignal)
    || degraded(input.storageSignal)
    || degraded(input.localSaveSignal);
}

function signalDetail(signal: StudioDraftSaveReliabilitySignal, t: (ko: string, en: string) => string): string {
  return signal.detail?.trim() || signal.title.trim() || t("저장 상태를 확인해 주세요.", "Check the save status.");
}

function deviceSection(input: StudioDraftSaveCenterInput, t: (ko: string, en: string) => string): StudioDraftSaveStatusSection {
  const failingSignal = failed(input.storageSignal)
    ? input.storageSignal
    : failed(input.localSaveSignal)
      ? input.localSaveSignal
      : null;
  if (failingSignal) {
    return {
      tone: "danger",
      title: t("이 기기 복구 저장 확인 필요", "Check on-device recovery saves"),
      detail: t(`${signalDetail(failingSignal, t)} 탭을 닫기 전에 프로젝트 백업을 내려받아 주세요.`, `${signalDetail(failingSignal, t)} Download a project backup before closing this tab.`),
    };
  }

  const degradedSignal = degraded(input.storageSignal)
    ? input.storageSignal
    : degraded(input.localSaveSignal)
      ? input.localSaveSignal
      : null;
  if (degradedSignal) {
    return {
      tone: "warning",
      title: t("이 기기 복구 저장이 제한됨", "On-device recovery saves are limited"),
      detail: signalDetail(degradedSignal, t),
    };
  }

  if (input.hydrationFailed) {
    return {
      tone: "warning",
      title: t("기존 복구 지점을 확인할 수 있음", "Earlier recovery points are available"),
      detail: t("원고를 열지 못했어요. ‘저장 기록’에서 이전 그림을 확인해 주세요.", "The manuscript could not be opened. Check earlier art in Save history."),
    };
  }

  if (!input.hydrated) {
    return {
      tone: "progress",
      title: t("복구 저장 시작 대기 중", "Waiting to start recovery saves"),
      detail: t("원고를 모두 불러온 뒤 이 기기에 저장해요.", "Saves to this device once the manuscript finishes loading."),
    };
  }

  if (input.localRole === "leader") {
    return {
      tone: "success",
      title: t("이 기기 자동 저장", "Auto-saving on this device"),
      detail: t("이 탭이 변경 내용을 이 기기에 보관해요.", "This tab keeps your changes on this device."),
    };
  }

  if (input.localRole === "follower") {
    return {
      tone: "warning",
      title: t("다른 탭에서 기기에 저장 중", "Another tab is saving to this device"),
      detail: t("먼저 연 탭에서 저장해요. 그 탭을 닫으면 이 탭이 이어받아요.", "The tab you opened first saves. Close it and this tab takes over."),
    };
  }

  return {
    tone: "neutral",
    title: t("복구 저장 준비 중", "Preparing recovery saves"),
    detail: t("이 기기의 저장 준비를 확인하고 있어요.", "Checking that this device is ready to save."),
  };
}

function serverSection(input: StudioDraftSaveCenterInput, t: (ko: string, en: string) => string): StudioDraftSaveStatusSection {
  if (input.hydrationFailed) {
    return {
      tone: "danger",
      title: t("원고를 불러오지 못함", "Could not load the manuscript"),
      detail: t("빈 그림으로 덮어쓰지 않아요. ‘저장 기록’을 확인해 주세요.", "Nothing is overwritten with a blank page. Check Save history."),
    };
  }

  if (!input.hydrated) {
    return {
      tone: "progress",
      title: t("원고 불러오는 중", "Loading the manuscript"),
      detail: t("원고를 확인한 뒤 저장할 수 있어요.", "You can save once the manuscript is checked."),
    };
  }

  if (input.collaborationLocked) {
    return {
      tone: "warning",
      title: t("서버 초안 저장 잠김", "Server draft saves locked"),
      detail: t("문서 잠금이 풀리면 서버 초안 저장을 다시 시도해요. 공동 편집 동기화와 기기 복구는 따로 표시돼요.", "Server draft saves retry when the document unlocks. Co-editing sync and device recovery are shown separately."),
    };
  }

  if (input.metadataRequired) {
    return {
      tone: "warning",
      title: t("저장 전 작품 정보 필요", "Work details needed before saving"),
      detail: t("제목 같은 필수 정보를 입력하면 저장을 이어 가요.", "Enter required details such as the title to keep saving."),
    };
  }

  if (input.saving) {
    return {
      tone: "progress",
      title: t("서버 초안 저장 중", "Saving the server draft"),
      detail: t("그림과 공동 작업 내용을 확인해 서버에 저장해요.", "Checking the art and shared changes, then saving to the server."),
    };
  }

  if (input.serverSaveError) {
    return {
      tone: "danger",
      title: isStudioDraftSaveConflictMessage(input.serverSaveError)
        ? t("저장 충돌을 검토해 주세요", "Review the save conflict")
        : t("서버 초안 저장 실패", "Server draft save failed"),
      detail: input.serverSaveError,
    };
  }

  if (input.deferredSave) {
    return {
      tone: "warning",
      title: t("연결 후 서버 저장 예약됨", "Server save queued for reconnect"),
      detail: t("연결되면 저장을 한 번 다시 시도해요.", "Saving retries once when you reconnect."),
    };
  }

  if (!input.isOnline) {
    return {
      tone: "warning",
      title: t("서버는 오프라인", "Server offline"),
      detail: t("인터넷에 연결하면 원고를 서버에 저장할 수 있어요.", "Reconnect to save the manuscript to the server."),
    };
  }

  if (input.collaborationSyncPending) {
    return {
      tone: "progress",
      title: t("공동 변경 동기화 중", "Syncing shared changes"),
      detail: t("팀원이 바꾼 내용을 확인한 뒤 저장해요.", "Checks teammates' changes, then saves."),
    };
  }

  const revision = normalizedRevision(input.serverRevision);
  if (input.hasServerDocument && revision !== null) {
    return {
      tone: "success",
      title: t(`서버 저장 기록 #${revision}`, `Server save #${revision}`),
      detail: input.lastServerSaveAt === null
        ? t("서버에 저장한 기록이 있어요.", "There is a save on the server.")
        : t(`마지막으로 확인한 서버 저장: ${formatStudioDraftSaveTime(input.lastServerSaveAt)}`, `Last server save checked: ${formatStudioDraftSaveTime(input.lastServerSaveAt)}`),
    };
  }

  if (input.hasServerDocument) {
    return {
      tone: "neutral",
      title: t("서버 초안 연결됨", "Server draft connected"),
      detail: t("서버 저장 기록을 확인하고 있어요.", "Checking server save history."),
    };
  }

  return {
    tone: "neutral",
    title: t("아직 서버에 저장하지 않았어요", "Not saved to the server yet"),
    detail: t("지금 저장하면 계정에 첫 기록이 남아요.", "Save now to create the first record in your account."),
  };
}

export function resolveStudioDraftSaveCenter(
  input: StudioDraftSaveCenterInput,
  t: (ko: string, en: string) => string = (ko) => ko,
): StudioDraftSaveCenterViewModel {
  const localRisk = hasLocalDurabilityRisk(input);
  const preview = !input.isOnline && !input.hydrated ? input.offlinePreviewPhase : undefined;
  const checkingLabel = preview === "checking" ? t("기기 사본 확인 중", "Checking the on-device copy") : null;
  const previewLabel = checkingLabel ?? (preview === "visible" ? t("읽기 전용", "Read-only") : null);
  const device: StudioDraftSaveStatusSection = checkingLabel && !localRisk
    ? { tone: "progress", title: checkingLabel, detail: t("원고의 열람 권한과 기기 사본을 확인하고 있어요.", "Checking access to this manuscript and its on-device copy.") }
    : preview === "visible" && !localRisk
    ? {
      tone: "neutral",
      title: t("기기에 저장된 원고", "On-device manuscript"),
      detail: t("저장된 사본을 읽기 전용으로 열었어요.", "The saved copy is open in read-only mode."),
    }
    : deviceSection(input, t);
  const server: StudioDraftSaveStatusSection = preview
    ? {
      tone: "neutral",
      title: t("오프라인", "Offline"),
      detail: t("연결이 돌아오면 서버 원고를 다시 확인해요.", "The manuscript will be checked with the server when you reconnect."),
    }
    : serverSection(input, t);
  const hasServerRisk = server.tone === "danger";
  const serverRevision = normalizedRevision(input.serverRevision);
  const serverConflict = Boolean(
    input.serverSaveError && isStudioDraftSaveConflictMessage(input.serverSaveError),
  );

  let phase: StudioDraftSavePhase;
  let tone: StudioDraftSaveTone;
  let compactLabel: string;
  let headline: string;
  let detail: string;

  if (previewLabel && !localRisk) {
    phase = preview === "checking" ? "loading" : "offline";
    tone = device.tone;
    compactLabel = previewLabel;
    headline = preview === "checking" ? device.detail : device.title;
    detail = server.detail;
  } else if (input.hydrationFailed && !preview) {
    phase = "load-risk";
    tone = "danger";
    compactLabel = t("원고 복구 확인", "Check manuscript recovery");
    headline = t("원고를 불러오지 못해 저장을 막았어요", "Saving is blocked because the manuscript did not load");
    detail = t("서버와 이 기기의 기록은 유지하고, 빈 그림으로 덮어쓰지 않았어요.", "Server and device records are kept, and nothing was overwritten with a blank page.");
  } else if (localRisk) {
    phase = "local-risk";
    tone = "danger";
    compactLabel = t("복구 저장 확인", "Check recovery saves");
    headline = t("이 기기에 작업을 보관할 수 있는지 확인해 주세요", "Check whether this device can keep your work");
    detail = device.detail;
  } else if (!input.hydrated) {
    phase = "loading";
    tone = "progress";
    compactLabel = t("원고 불러오는 중", "Loading the manuscript");
    headline = t("기존 원고를 확인하고 있어요", "Checking the existing manuscript");
    detail = t("원고를 모두 불러오기 전에는 저장하지 않아요.", "Nothing is saved until the manuscript finishes loading.");
  } else if (input.collaborationLocked) {
    phase = "blocked";
    tone = "warning";
    compactLabel = t("서버 초안 잠김", "Server draft locked");
    headline = t("문서 잠금으로 서버 초안 저장을 멈췄어요", "Server draft saves paused by a document lock");
    detail = t("서버 초안은 잠금이 풀릴 때까지 저장하지 않아요. 공동 편집 동기화와 이 기기 복구 상태는 따로 확인할 수 있어요.", "The server draft is not saved until the lock is released. Co-editing sync and device recovery can be checked separately.");
  } else if (input.metadataRequired) {
    phase = "metadata-required";
    tone = "warning";
    compactLabel = t("저장 정보 입력 필요", "Save details needed");
    headline = t("작품 정보를 입력하면 초안 저장을 이어가요", "Enter the work details to keep saving the draft");
    detail = server.detail;
  } else if (hasServerRisk) {
    phase = "server-risk";
    tone = "danger";
    compactLabel = serverConflict ? t("저장 충돌 확인", "Check save conflict") : t("서버 저장 실패", "Server save failed");
    headline = server.title;
    detail = server.detail;
  } else if (input.saving) {
    phase = "saving";
    tone = "progress";
    compactLabel = t("초안 저장 중", "Saving draft");
    headline = t("서버에 그림을 저장하고 있어요", "Saving your art to the server");
    detail = server.detail;
  } else if (input.deferredSave) {
    phase = "queued";
    tone = "warning";
    compactLabel = t("연결 후 저장 예약", "Save after reconnecting");
    headline = t("온라인이 되면 초안을 저장할게요", "The draft will save when you are back online");
    detail = server.detail;
  } else if (input.durableSaveIntentPending) {
    phase = "queued";
    tone = "warning";
    compactLabel = t("저장 대기 기록 확인", "Check pending save");
    headline = t("이 문서의 서버 저장 대기 기록이 있어요", "This document has a pending server save");
    detail = t("기기 복구본과 지금 원고를 확인한 뒤 직접 서버에 저장해 주세요. 다시 연 기록만으로는 자동 저장하지 않아요.", "Compare the device recovery copy with the current manuscript, then save to the server yourself. Reopening alone does not auto-save.");
  } else if (!input.isOnline) {
    phase = "offline";
    tone = "warning";
    compactLabel = t("오프라인", "Offline");
    headline = t("서버 연결 없이 작업 중이에요", "Working without a server connection");
    detail = server.detail;
  } else if (input.collaborationSyncPending) {
    phase = "syncing";
    tone = "progress";
    compactLabel = t("공동 변경 동기화 중", "Syncing shared changes");
    headline = t("공동 작업 내용을 확인하고 있어요", "Checking shared changes");
    detail = server.detail;
  } else if (input.hasServerDocument && serverRevision !== null) {
    phase = "saved";
    tone = "success";
    compactLabel = t("서버 저장 기록 확인", "Server save found");
    headline = t("서버에 저장한 기록이 있어요", "There is a save on the server");
    detail = input.lastServerSaveAt === null
      ? t(resolveJosa(`저장 기록 #${serverRevision}을(를) 확인했어요. 최신 변경 내용은 ‘지금 서버에 저장’으로 남길 수 있어요.`), `Save #${serverRevision} checked. Use Save to server now to keep your latest changes.`)
      : t(`저장 기록 #${serverRevision} · ${formatStudioDraftSaveTime(input.lastServerSaveAt)}`, `Save #${serverRevision} · ${formatStudioDraftSaveTime(input.lastServerSaveAt)}`);
  } else if (input.localRole !== null) {
    phase = "local-only";
    tone = "neutral";
    compactLabel = input.hasServerDocument
      ? input.serverRevisionLoading ? t("서버 저장 기록 확인 중", "Checking server saves") : t("서버 저장 기록 확인 필요", "Server saves need checking")
      : t("서버 저장 전", "Not on server yet");
    headline = input.hasServerDocument
      ? t("서버 저장 기록을 아직 확인하지 못했어요", "Server save history has not been checked yet")
      : t("기기 자동 저장과 계정 저장은 별개예요", "Device auto-save and account saves are separate");
    detail = input.hasServerDocument
      ? t("이 기기의 복구 상태와 서버의 저장 기록은 따로 확인할 수 있어요.", "Device recovery status and server save history can be checked separately.")
      : t("기기 저장 여부는 기기 저장 상태에서 확인하세요. 다른 기기에서도 원고를 열려면 ‘지금 서버에 저장’을 선택해 주세요.", "Check device saves under device save status. To open the manuscript on other devices, choose Save to server now.");
  } else {
    phase = "preparing";
    tone = "neutral";
    compactLabel = t("저장 준비 중", "Preparing to save");
    headline = t("이 기기와 서버의 저장 상태를 확인하고 있어요", "Checking save status on this device and the server");
    detail = t("작업을 계속할 수 있어요. 저장 준비가 끝나면 상태를 알려드릴게요.", "You can keep working. The status will update when saving is ready.");
  }

  const actionableServerConflict = serverConflict
    && input.hydrated
    && !input.hydrationFailed
    && !input.metadataRequired
    && !input.collaborationLocked
    && !input.saving;
  const primaryAction: StudioDraftSavePrimaryAction = phase === "load-risk"
    || actionableServerConflict
    ? "versions"
    : phase === "metadata-required"
      ? "metadata"
      : "save";
  const saveActionLabel = phase === "load-risk"
    ? t("버전·복구 열기", "Open versions and recovery")
    : phase === "loading"
      ? t("원고 불러오는 중", "Loading the manuscript")
      : phase === "metadata-required"
        ? t("초안 저장 계속", "Continue saving draft")
        : actionableServerConflict
          ? t("버전 비교·복원", "Compare and restore versions")
          : input.saving
            ? t("저장 중", "Saving")
            : input.collaborationLocked
              ? t("서버 초안 잠김", "Server draft locked")
              : !input.hydrated
                ? t("원고 불러오는 중", "Loading the manuscript")
                : !input.isOnline
                  ? input.deferredSave
                    ? t("연결 후 저장 예약됨", "Queued for reconnect")
                    : t("연결 후 저장 예약", "Save after reconnecting")
                  : input.serverSaveError
                    ? t("서버 저장 다시 시도", "Retry server save")
                    : t("지금 서버에 저장", "Save to server now");
  const saveActionDisabled = primaryAction === "save"
    && (
      input.saving
      || !input.hydrated
      || input.hydrationFailed
      || input.collaborationLocked
    );

  return {
    phase,
    tone,
    compactLabel,
    headline,
    detail,
    device,
    server,
    primaryAction,
    saveActionLabel: previewLabel ?? saveActionLabel,
    saveActionDisabled,
    canOpenVersions: true,
    shouldPromoteBackup: localRisk
      || phase === "load-risk"
      || !input.isOnline
      || !input.hasServerDocument,
    ariaLiveMessage: `${compactLabel}. ${headline}`,
  };
}

export function resolveStudioDraftServerRevision(values: readonly unknown[]): number | null {
  let highest: number | null = null;
  for (const value of values) {
    const revision = normalizedRevision(value);
    if (revision !== null && (highest === null || revision > highest)) highest = revision;
  }
  return highest;
}

export function resolveStudioDraftServerSavedAt(input: {
  readonly sharedUpdatedAt?: unknown;
  readonly revisions?: readonly { readonly createdAt?: unknown }[] | null;
  readonly observedAt?: unknown;
}): number | null {
  const candidates: number[] = [];
  const append = (value: unknown): void => {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      candidates.push(value);
      return;
    }
    if (typeof value !== "string" || value.trim() === "") return;
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) candidates.push(parsed);
  };
  append(input.sharedUpdatedAt);
  append(input.observedAt);
  for (const revision of input.revisions ?? []) append(revision.createdAt);
  return candidates.length === 0 ? null : Math.max(...candidates);
}

export function formatStudioDraftSaveTime(timestamp: number, now = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "시각 미확인";
  const diff = Math.max(0, now - timestamp);
  if (diff < 45_000) return "방금";
  if (diff < 60 * 60_000) return `${Math.max(1, Math.floor(diff / 60_000))}분 전`;
  if (diff < 24 * 60 * 60_000) return `${Math.max(1, Math.floor(diff / (60 * 60_000)))}시간 전`;
  return new Intl.DateTimeFormat("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

export function formatStudioDraftSaveInterval(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return "자동";
  if (milliseconds < 60_000) return `${Math.max(1, Math.round(milliseconds / 1_000))}초`;
  return `${Math.max(1, Math.round(milliseconds / 60_000))}분`;
}

export function buildStudioDraftSaveDiagnostics(
  input: StudioDraftSaveCenterInput,
  model: StudioDraftSaveCenterViewModel,
  generatedAt = Date.now(),
): string {
  const value = (entry: unknown): string => entry === null || entry === undefined ? "none" : String(entry);
  return [
    "ToonStudio draft save diagnostics",
    `generatedAt=${new Date(generatedAt).toISOString()}`,
    `phase=${model.phase}`,
    `online=${input.isOnline}`,
    `hydrated=${input.hydrated}`,
    `hydrationFailed=${input.hydrationFailed}`,
    `metadataRequired=${input.metadataRequired}`,
    `saving=${input.saving}`,
    `deferredSave=${input.deferredSave}`,
    `collaborationLocked=${input.collaborationLocked}`,
    `collaborationSyncPending=${input.collaborationSyncPending}`,
    `localRole=${value(input.localRole)}`,
    `localBasis=${value(input.localBasis)}`,
    `localSaveSignal=${value(input.localSaveSignal?.level)}`,
    `storageSignal=${value(input.storageSignal?.level)}`,
    `hasServerDocument=${input.hasServerDocument}`,
    `serverRevision=${value(normalizedRevision(input.serverRevision))}`,
    `checkpointCount=${normalizedCount(input.checkpointCount)}`,
    `versionCount=${normalizedCount(input.versionCount)}`,
    `lastServerSaveAt=${input.lastServerSaveAt === null ? "none" : new Date(input.lastServerSaveAt).toISOString()}`,
    `serverRevisionLoading=${input.serverRevisionLoading}`,
    `serverRevisionError=${input.serverRevisionError ? "present" : "none"}`,
    `serverSaveError=${input.serverSaveError ? "present" : "none"}`,
  ].join("\n");
}
