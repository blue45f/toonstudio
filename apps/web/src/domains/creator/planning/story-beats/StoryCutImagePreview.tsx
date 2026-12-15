import { useEffect, useRef, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface StoryCutImagePreviewProps {
  readonly document: PlotrDocumentState;
  readonly cut: PlotrCutCard;
  readonly widthPx?: number;
}

/** 파일 출력과 같은 합성기를 사용하므로 프리뷰와 출력의 식자·효과가 일치한다. */
export function StoryCutImagePreview({ document, cut, widthPx = 320 }: StoryCutImagePreviewProps) {
  const t = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<{ cut: PlotrCutCard; ready: boolean; error: string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const target = canvas.current;
    void import("./story-image-export-renderer").then(async ({ renderStoryCut }) => {
      const raster = await renderStoryCut(document, cut, { widthPx, signal: controller.signal });
      if (controller.signal.aborted || !target) return;
      target.width = raster.width;
      target.height = raster.height;
      const context = target.getContext("2d");
      if (!context) throw new Error("브라우저가 미리보기 캔버스를 만들지 못했어요.");
      context.putImageData(new ImageData(Uint8ClampedArray.from(raster.data), raster.width, raster.height), 0, 0);
      setStatus({ cut, ready: true, error: "" });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setStatus({ cut, ready: false, error: error instanceof Error ? error.message : t("studio.storyExport.previewFailed", "미리보기를 읽지 못했어요.") });
    });
    return () => {
      controller.abort();
      if (target) { target.width = 0; target.height = 0; }
    };
  }, [document, cut, widthPx, attempt, t]);
  const current = status?.cut === cut ? status : null;
  const label = cut.generatedImage ? t("studio.storyExport.generatedPreview", "생성 이미지와 식자 미리보기") : t("studio.storyExport.compositionPreview", "구도 미리보기 · 생성 이미지 없음");
  return (
    <figure className="min-w-0 space-y-2 [word-break:keep-all]" data-testid="story-cut-image-preview">
      <canvas ref={canvas} role="img" aria-label={`${cut.sceneTitle} · ${label}`} className={`h-auto w-full rounded-lg ${current?.ready ? "" : "hidden"}`} />
      {!current?.ready && !current?.error && <p role="status" className="text-sm text-fg-2">{t("studio.storyExport.previewLoading", "미리보기를 준비하고 있어요.")}</p>}
      {current?.error && <div className="space-y-2 text-sm text-fg-2"><p role="alert">{current.error}</p><button type="button" className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-fg" onClick={() => setAttempt((value) => value + 1)}>{t("studio.storyExport.previewRetry", "미리보기 다시 읽기")}</button></div>}
      <figcaption className="text-xs text-fg-2">{label}</figcaption>
    </figure>
  );
}
