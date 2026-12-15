/**
 * 대용량 파일 올리기 다이얼로그 — 청크 업로드 연결 지점.
 *
 * 프로젝트 라이브러리의 "저장과 배포"에서 연다. 파일을 고르면 기존 청크 업로드
 * 경로(`useChunkedUpload`, POST /creator/uploads 세션 + 8MiB 청크 PUT + 완료)로
 * 올리고, `ChunkedUploadProgress`로 진행·일시정지·이어 올리기·취소를 보여준다.
 *
 * 상한은 512MiB(8MiB × 최대 64청크)다. 저장소 상한 5GB와 헷갈리지 말 것 — 5GB는
 * 스트리밍 조립 후속 작업이 필요한 저장소 쪽 상한이고, 이 다이얼로그가 쓰는
 * 세션 상한은 512MiB다.
 *
 * 작은 파일(100MiB 이하)도 이 다이얼로그에서는 같은 청크 경로로 올린다. 범용
 * 단발 업로드 엔드포인트가 없어서다. 단발 경로가 생기면
 * `shouldUseChunkedUpload` 게이트로 나누는 것이 후속 작업이다.
 *
 * 다이얼로그를 닫으면 진행 중인 업로드는 취소한다(세션 중단 요청 + 상태 초기화).
 * 닫은 뒤에도 이어 올리려면 세션 ID를 어딘가에 남겨 `resumeSession`으로 잇는
 * 후속 작업이 필요하다.
 */

import { Upload, X } from "lucide-react";
import {
  useCallback,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

import { useStudioModalSheet } from "../workspace/useStudioModalSheet";
import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { STUDIO_Z_CLASS } from "../workspace/z-index";
import { ChunkedUploadProgress } from "./ChunkedUploadProgress";
import {
  formatUploadBytes,
  STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES,
} from "./studio-chunked-upload-api";
import { useChunkedUpload } from "./useChunkedUpload";

export interface StudioLargeFileUploadDialogProps {
  readonly onClose: () => void;
}

export function StudioLargeFileUploadDialog({
  onClose,
}: StudioLargeFileUploadDialogProps): ReactElement | null {
  const t = useBilingual("creator.chunked-upload");
  const id = useId().replace(/:/gu, "");
  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;
  const inputId = `${id}-file`;
  const dialogRef = useRef<HTMLElement | null>(null);
  const portalRootRef = useRef<HTMLElement | null>(
    typeof document === "undefined" ? null : document.body,
  );
  const upload = useChunkedUpload();
  const [notice, setNotice] = useState<string | null>(null);

  const active =
    upload.state.status === "uploading"
    || upload.state.status === "resuming"
    || upload.state.status === "paused";

  const handleClose = useCallback(() => {
    if (active || upload.state.status === "error") {
      // 진행 중·일시정지·실패한 업로드는 닫으면서 세션을 정리한다.
      void upload.cancel();
    }
    onClose();
  }, [active, onClose, upload]);

  useStudioModalSheet({
    activeKey: "large-file-upload",
    dialogRef,
    onDismiss: handleClose,
    resolveInitialFocus: (dialog) =>
      dialog.querySelector<HTMLElement>("[data-autofocus='true']"),
    rootRef: portalRootRef,
  });

  const handleFile = useCallback(
    (file: File) => {
      if (active) return;
      if (file.size <= 0) {
        setNotice(t("빈 파일은 올릴 수 없어요.", "Empty files can't be uploaded."));
        return;
      }
      if (file.size > STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES) {
        setNotice(
          t(
            `한 파일 최대 ${formatUploadBytes(STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES)}까지 올릴 수 있어요. 선택한 파일은 ${formatUploadBytes(file.size)}예요.`,
            `One file can be up to ${formatUploadBytes(STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES)}. The selected file is ${formatUploadBytes(file.size)}.`,
          ),
        );
        return;
      }
      setNotice(null);
      void upload.start(file, file.name, file.type || "application/octet-stream");
    },
    [active, t, upload],
  );

  const onFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0];
      if (file) handleFile(file);
      event.currentTarget.value = "";
    },
    [handleFile],
  );

  const onFileDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const file = event.dataTransfer.files?.[0];
      if (file) handleFile(file);
    },
    [handleFile],
  );

  if (typeof document === "undefined") return null;

  const content = (
    <div
      className={cn(
        "fixed inset-0 flex items-end justify-center pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] sm:items-center sm:p-4",
        STUDIO_Z_CLASS.modal,
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        data-studio-modal-backdrop="true"
        onClick={handleClose}
        className="absolute inset-0 cursor-default bg-[oklch(0.08_0.01_70/0.82)] backdrop-blur-sm"
      />
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-studio-large-file-upload-dialog="true"
        data-studio-shortcut-boundary="true"
        tabIndex={-1}
        className="relative flex max-h-[calc(100dvh-max(0.5rem,env(safe-area-inset-top)))] w-full min-w-0 max-w-lg flex-col overflow-hidden rounded-t-2xl border border-line-strong bg-panel pb-[env(safe-area-inset-bottom)] text-fg shadow-2xl sm:max-h-[min(88dvh,40rem)] sm:rounded-2xl sm:pb-0"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="break-words text-sm font-bold tracking-tight text-fg [overflow-wrap:anywhere]"
            >
              {t("대용량 파일 올리기", "Upload large file")}
            </h2>
            <p
              id={descriptionId}
              className="mt-1 text-xs leading-relaxed text-fg-2"
            >
              {t(
                "100MB가 넘는 큰 파일도 끊기면 이어서 올릴 수 있어요. 한 파일 최대 512MB까지, 8MB씩 나눠서 올려요.",
                "Files over 100MB resume where they left off when interrupted. One file can be up to 512MB, sent in 8MB chunks.",
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t("다이얼로그 닫기", "Close dialog")}
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-card text-fg-3 hover:bg-raised hover:text-fg",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
            )}
          >
            <X size={16} aria-hidden />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-3 [scrollbar-width:thin]">
          <div
            onDragOver={(event) => event.preventDefault()}
            onDrop={onFileDrop}
            className="rounded-xl border border-dashed border-line bg-canvas/70 p-4 text-center transition-colors hover:border-accent/50"
          >
            <input
              id={inputId}
              data-autofocus="true"
              type="file"
              disabled={active}
              onChange={onFileChange}
              aria-describedby={descriptionId}
              className="sr-only"
            />
            <label
              htmlFor={inputId}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-line bg-card px-4 text-xs font-bold text-fg-2 hover:bg-raised focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent",
                active ? "cursor-not-allowed opacity-60" : null,
              )}
            >
              <Upload size={15} aria-hidden />
              {t("파일 선택", "Choose file")}
            </label>
            <p className="mt-2 text-xs leading-relaxed text-fg-3">
              {t(
                "또는 여기에 파일을 놓으세요. 완료하면 서버 개인 저장소에 저장돼요.",
                "Or drop a file here. When finished, it is saved to your private server storage.",
              )}
            </p>
          </div>

          {notice ? (
            <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-xs font-semibold leading-relaxed text-danger">
              {notice}
            </p>
          ) : null}

          <ChunkedUploadProgress
            state={upload.state}
            onPause={upload.pause}
            onResume={upload.resume}
            onCancel={() => void upload.cancel()}
          />
        </div>

        <footer className="flex shrink-0 justify-end gap-2 border-t border-line bg-panel/95 px-4 py-3 backdrop-blur">
          <button
            type="button"
            onClick={handleClose}
            className={cn(
              buttonClass({ variant: "outline" }),
              "min-h-11 px-4 text-xs font-bold",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
            )}
          >
            {active
              ? t("취소하고 닫기", "Cancel upload and close")
              : t("닫기", "Close")}
          </button>
        </footer>
      </section>
    </div>
  );

  return createPortal(content, document.body);
}
