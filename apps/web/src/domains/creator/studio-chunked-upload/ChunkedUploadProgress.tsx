import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { buttonClass } from "@/shared/components/ui/button-utils";

import {
  formatUploadBytes,
  formatUploadEta,
} from "./studio-chunked-upload-api";
import type {
  StudioChunkedUploadState,
  StudioChunkedUploadStatus,
} from "./useChunkedUpload";

/**
 * 대용량 업로드 이어 올리기 진행 화면.
 *
 * 큰 진행 막대, %, "12/64 청크", 올린 용량/전체 용량, 남은 시간, 상태 배지를
 * 한눈에 보여준다. 실패하면 오류와 다시 시도 버튼을, 일시정지하면 이어 올리기
 * 버튼을 보여준다.
 */

const STATUS_BADGE_CLASS: Record<StudioChunkedUploadStatus, string> = {
  idle: "bg-raised text-fg-3",
  uploading: "bg-accent text-on-accent",
  resuming: "bg-accent text-on-accent",
  paused: "bg-warn text-on-accent",
  complete: "bg-success text-on-accent",
  error: "bg-danger text-on-accent",
};

export interface ChunkedUploadProgressProps {
  readonly state: StudioChunkedUploadState;
  readonly onPause?: () => void;
  readonly onResume?: () => void;
  readonly onCancel?: () => void;
}

export function ChunkedUploadProgress({
  state,
  onPause,
  onResume,
  onCancel,
}: ChunkedUploadProgressProps) {
  const t = useBilingual("creator.chunked-upload");
  const statusLabel: Record<StudioChunkedUploadStatus, string> = {
    idle: t("대기 중", "Waiting"),
    uploading: t("올리는 중", "Uploading"),
    resuming: t("이어 올리는 중", "Resuming"),
    paused: t("일시정지", "Paused"),
    complete: t("올리기 완료", "Upload complete"),
    error: t("올리기 실패", "Upload failed"),
  };
  const eta = formatUploadEta(state.etaMs);

  if (state.status === "idle") return null;

  return (
    <section
      className="rounded-3xl border border-line bg-panel p-6"
      aria-label={t("대용량 파일 업로드 진행 상황", "Large file upload progress")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-base font-bold text-fg" title={state.fileName}>
            {state.fileName}
          </p>
          <p className="mt-1 text-sm text-fg-3">
            <span>{formatUploadBytes(state.uploadedBytes)}</span>
            {" / "}
            <span>{formatUploadBytes(state.totalBytes)}</span>
            {state.totalChunks > 0 ? (
              <span>{` · ${state.receivedChunks}/${state.totalChunks} ${t("청크", "chunks")}`}</span>
            ) : null}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${STATUS_BADGE_CLASS[state.status]}`}
        >
          {statusLabel[state.status]}
        </span>
      </div>

      <div
        className="mt-4 h-3 overflow-hidden rounded-full bg-raised"
        role="progressbar"
        aria-label={t("업로드 진행률", "Upload progress")}
        aria-valuenow={state.percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full bg-accent transition-[width]"
          style={{ width: `${state.percent}%` }}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-2xl font-black text-fg" aria-live="polite">
          {state.percent}%
        </p>
        <p className="text-sm text-fg-3">
          {state.status === "complete"
            ? t("서버에 저장됐어요.", "Saved on the server.")
            : state.status === "error"
              ? (state.error ?? t("다시 시도해주세요.", "Please try again."))
              : state.status === "paused"
                ? t("이어 올리기를 누르면 받은 청크부터 계속 올립니다.", "Resume continues from the chunks already received.")
                : eta ?? t("남은 시간을 계산하는 중…", "Estimating remaining time…")}
        </p>
      </div>

      {state.status === "complete" && state.digest ? (
        <p className="mt-2 break-all text-xs text-fg-3">
          SHA-256 {state.digest}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {state.status === "uploading" || state.status === "resuming" ? (
          <button type="button" className={buttonClass({ variant: "outline" })} onClick={onPause}>
            {t("일시정지", "Pause")}
          </button>
        ) : null}
        {state.status === "paused" || state.status === "error" ? (
          <button type="button" className={buttonClass({ variant: "solid" })} onClick={onResume}>
            {state.status === "error"
              ? t("다시 시도", "Retry")
              : t("이어 올리기", "Resume upload")}
          </button>
        ) : null}
        {state.status !== "complete" ? (
          <button type="button" className={buttonClass({ variant: "ghost" })} onClick={onCancel}>
            {t("취소", "Cancel")}
          </button>
        ) : null}
      </div>
    </section>
  );
}
