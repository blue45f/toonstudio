import { useEffect, useRef, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import type { StudioAdvancedColorRgbaImage } from "../studio-advanced-color-filter-kernels";

import { paintStudioColorMatchPreview } from "./studio-color-match-preview";

export function StudioColorMatchPreview({ source, result, splitPercent }: {
  readonly source: StudioAdvancedColorRgbaImage;
  readonly result: StudioAdvancedColorRgbaImage;
  readonly splitPercent: number | null;
}) {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      setFailed(!paintStudioColorMatchPreview(canvas, source, result, splitPercent));
    } catch {
      setFailed(true);
    }
    return () => { canvas.width = 0; canvas.height = 0; };
  }, [source, result, splitPercent]);
  return <figure className="min-w-0 space-y-1">
    <div className="flex min-w-0 justify-center overflow-hidden rounded-lg border border-line bg-panel p-1">
      <canvas ref={canvasRef} data-testid="studio-color-match-preview" role="img"
        aria-label={t("studio.imageAdjustments.colorMatch.preview")}
        className="max-h-64 max-w-full object-contain" />
    </div>
    <figcaption className="text-xs leading-relaxed text-fg-2">
      {t(failed ? "studio.imageAdjustments.colorMatch.previewFailed"
        : splitPercent === null ? "studio.imageAdjustments.colorMatch.resultPreview"
        : "studio.imageAdjustments.colorMatch.splitPreview")}
    </figcaption>
    <p className="text-xs leading-relaxed text-fg-2">{t("studio.imageAdjustments.colorMatch.previewHint")}</p>
  </figure>;
}
