import { X } from "lucide-react";

import { formatStudioDraftSaveTime } from "../workspace/draft-save-center-model";

export function StudioDraftSaveOfflineBanner({
  offlineSceneNotice,
  onDismiss,
}: {
  readonly offlineSceneNotice: string | null;
  readonly onDismiss?: () => void;
}) {
  if (!offlineSceneNotice) return null;
  return (
    <div data-studio-offline-scene-notice="true" className="mb-3 flex items-start gap-2 rounded-xl border border-accent/35 bg-accent-soft/30 p-2.5 text-xs text-fg-2">
      <p className="min-w-0 flex-1 break-words leading-relaxed">{offlineSceneNotice}</p>
      {onDismiss ? (
        <button
          type="button"
          aria-label="알림 닫기"
          onClick={onDismiss}
          className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-accent-soft/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

export function StudioDraftSaveDeferredBanner({
  deferredSave,
  deferredSaveDurable,
  deferredSaveQueuedAt,
  onCancel,
}: {
  readonly deferredSave: boolean;
  readonly deferredSaveDurable: boolean;
  readonly deferredSaveQueuedAt: number | null;
  readonly onCancel: () => void;
}) {
  if (!deferredSave) return null;
  return (
    <div className="mt-3 rounded-xl border border-warning/40 bg-warning-soft/20 p-3 text-xs text-warning">
      <p className="font-bold">서버 저장 예약 보존 중</p>
      <p className="mt-1 leading-relaxed">
        {deferredSaveDurable
          ? "원고 본문은 복제하지 않고 저장하려던 기록만 이 탭의 세션 저장소에 남겼어요. 새로고침해도 다시 불러와요."
          : "지금 탭 메모리에만 예약돼 있어요. 새로고침하거나 탭을 닫기 전에 연결해서 저장해 주세요."}
        {deferredSaveQueuedAt === null ? "" : ` · 예약 ${formatStudioDraftSaveTime(deferredSaveQueuedAt)}`}
      </p>
      <button
        type="button"
        onClick={onCancel}
        className="mt-2 min-h-9 rounded-lg border border-current/30 px-2.5 py-1.5 font-bold hover:bg-warning-soft/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        저장 예약 취소
      </button>
    </div>
  );
}
