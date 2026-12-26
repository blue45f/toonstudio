import type { StudioDraftSaveCenterInput } from "../workspace/draft-save-center-model";
import type { StudioSaveIntentScope } from "../workspace/durable-save-intent";

export interface StudioDraftSaveWorkView {
  readonly id?: string;
  readonly revision?: number;
}

export interface StudioDraftSaveSharedDocumentView {
  readonly workId?: string;
  readonly revision?: number;
  readonly updatedAt?: string;
}

export interface StudioDraftSaveRevisionView {
  readonly revision?: number;
  readonly createdAt?: string;
}

export interface StudioDraftSaveLeadershipView {
  readonly role: "leader" | "follower";
  readonly basis: "web-lock" | "promoted-after-handover" | "locks-unavailable";
}

export interface StudioDraftSaveCenterProps {
  readonly saveIntentScope?: StudioSaveIntentScope | null;
  readonly offlineSceneNotice?: string | null;
  readonly onDismissOfflineSceneNotice?: () => void;
  readonly saving: boolean;
  readonly workId?: string | null;
  readonly workHydrated?: boolean;
  readonly workHydrationFailed?: boolean;
  readonly offlinePreviewPhase?: StudioDraftSaveCenterInput["offlinePreviewPhase"];
  readonly pendingSaveIntent?: "draft" | "published" | null;
  readonly loadedWork?: StudioDraftSaveWorkView | null;
  readonly sharedDocument?: StudioDraftSaveSharedDocumentView | null;
  readonly localCheckpointCount?: number;
  readonly serverCurrentRevision?: number;
  readonly serverRevisions?: readonly StudioDraftSaveRevisionView[];
  readonly serverRevisionLoading?: boolean;
  readonly serverRevisionError?: string | null;
  readonly autosaveDocumentLeadership?: StudioDraftSaveLeadershipView | null;
  readonly collaborationOperationSyncPending?: boolean;
  readonly collaborationDocumentLocked?: boolean;
  readonly error?: unknown;
  readonly mobileImmersive?: boolean;
  readonly canvasOnlyMode?: boolean;
  readonly onSaveDraft: () => unknown;
  readonly onContinuePendingSave?: () => unknown;
  readonly onOpenVersions: () => void;
  readonly onExportBackup: () => unknown;
}

/** 두 배치가 공유하는 저장 상태 버튼 모양(44px, 보이는 포커스 링). */
export const TRIGGER_CLASS =
  "flex min-h-11 items-center gap-2 rounded-full border text-xs font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
/** 모바일·캔버스 전용 화면의 부유 칩. */
export const FLOATING_TRIGGER_CLASS =
  "max-w-[min(17rem,calc(100vw-1.5rem))] px-3 py-2 shadow-lg hover:-translate-y-0.5 hover:shadow-xl motion-reduce:hover:translate-y-0";
/**
 * 데스크톱 상단 바 칩. 경고·위험 상태는 xl부터, 정상·진행 상태는 2xl부터 문구를 보이고
 * 그보다 좁으면 아이콘만 남겨 메뉴 레인 폭을 지킨다.
 */
export const INLINE_TRIGGER_CLASS = "shrink-0 justify-center px-2.5 hover:brightness-110";
export const INLINE_COMPACT_CLASS = {
  urgent: { trigger: "max-xl:w-11 max-xl:px-0 xl:w-48", label: "max-xl:sr-only" },
  calm: { trigger: "max-2xl:w-11 max-2xl:px-0 2xl:w-48", label: "max-2xl:sr-only" },
} as const;
export const DIALOG_CLASS =
  "w-[min(26rem,calc(100vw-1rem))] max-h-[min(76dvh,46rem)] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-panel/95 p-4 text-fg shadow-2xl [scrollbar-gutter:stable]";

export function safeCount(value: number): number {
  return Number.isInteger(value) && value > 0 ? value : 0;
}

export function stableWorkId(values: readonly unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

export function newestRevisionCreatedAt(
  revisions: readonly StudioDraftSaveRevisionView[],
): string | undefined {
  let newest: { timestamp: number; createdAt: string } | null = null;
  for (const revision of revisions) {
    if (!revision.createdAt) continue;
    const timestamp = Date.parse(revision.createdAt);
    if (!Number.isFinite(timestamp) || timestamp <= 0) continue;
    if (newest === null || timestamp > newest.timestamp) {
      newest = { timestamp, createdAt: revision.createdAt };
    }
  }
  return newest?.createdAt;
}
