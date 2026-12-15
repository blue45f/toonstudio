import { ImageDown } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useGeneratedVideoWorkAuthority } from "../../generative/use-generated-video-work-authority";
import type { PlotrDocumentState } from "./story-beat-types";

interface ExportStatus {
  readonly document: PlotrDocumentState;
  readonly owner: string;
  readonly busy: boolean;
  readonly message: string;
  readonly error?: boolean;
}

/** 바이블 시트도 전체 컷의 실제 이미지·식자를 사용하는 정본 출력기로 저장한다. */
export function StorySheetImageExport({ document }: { readonly document: PlotrDocumentState }) {
  const t = useBilingual("studio.storyExport.sheet");
  const actorId = useAuthActorId();
  const controller = useRef<AbortController | null>(null);
  const latest = useRef<PlotrDocumentState | null>(document);
  const [status, setStatus] = useState<ExportStatus | null>(null);
  const captureAuthority = useGeneratedVideoWorkAuthority(
    { ownerId: actorId ?? "local", projectId: document.projectId },
    controller,
    (pending) => {
      if (controller.current !== pending) return;
      controller.current = null;
      setStatus(null);
    },
  );
  useLayoutEffect(() => {
    latest.current = document;
    return () => {
      latest.current = null;
      controller.current?.abort();
      controller.current = null;
    };
  }, [document]);
  const active = status?.document === document && status.owner === (actorId ?? "local") ? status : null;
  const cancelExport = () => {
    controller.current?.abort();
    controller.current = null;
    setStatus((current) => current?.document === document
      ? { ...current, busy: false, error: false, message: t("내보내기를 취소했어요.", "Export canceled.") }
      : current);
  };
  const run = async () => {
    controller.current?.abort();
    const pending = new AbortController();
    const owner = getAuthUserId() ?? "local";
    controller.current = pending;
    const isCurrent = captureAuthority(pending);
    const valid = () => latest.current === document && isCurrent();
    setStatus({ document, owner, busy: true, message: t("전체 컷 이미지 준비 중", "Preparing all panel images") });
    try {
      const { exportStoryImages } = await import("./story-image-export");
      if (!valid()) return;
      const result = await exportStoryImages(document, {
        format: "long-png", widthPx: 640, signal: pending.signal,
        onProgress: (completed, total) => {
          if (valid()) setStatus({ document, owner, busy: true, message: `${completed}/${total}` });
        },
      });
      const { downloadStoryExportBytes } = await import("./story-export-raster");
      if (!valid()) return;
      downloadStoryExportBytes(result.bytes, result.mimeType, result.filename, pending.signal);
      setStatus({ document, owner, busy: false,
        message: `${result.renderedCutCount}${t("컷을 PNG로 저장했어요.", " panels saved as PNG.")}${result.previewCutCount ? ` ${result.previewCutCount}${t("컷은 이미지가 없어 구도 미리보기를 포함해요.", " panels include composition previews because no image is available.")}` : ""}` });
    } catch (cause) {
      if (latest.current !== document || controller.current !== pending || (getAuthUserId() ?? "local") !== owner) return;
      const canceled = pending.signal.aborted;
      setStatus({ document, owner, busy: false, error: !canceled,
        message: canceled ? t("내보내기를 취소했어요.", "Export canceled.")
          : cause instanceof Error ? cause.message : t("PNG를 저장하지 못했어요. 다시 시도해 주세요.", "PNG export failed. Please try again.") });
    } finally {
      if (controller.current === pending) controller.current = null;
    }
  };
  const buttonClass = "plotr-btn-tactile inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40 [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
  return <div className="min-w-0 space-y-1">
    <div className="flex flex-wrap gap-2">
      <button type="button" data-testid="plotr-download-visual-png-btn" className={buttonClass}
        disabled={!document.cuts.length || active?.busy} aria-busy={active?.busy === true} onClick={() => void run()}>
        <ImageDown className="size-3.5" aria-hidden="true" />
        {t("전체 컷 PNG 저장", "Save all panels as PNG")}
      </button>
      {active?.busy && <button type="button" className={buttonClass} onClick={cancelExport}>{t("취소", "Cancel")}</button>}
    </div>
    {active && <p role={active.error ? "alert" : "status"} className="max-w-sm text-xs text-fg-2 [word-break:keep-all]">{active.message}</p>}
  </div>;
}
