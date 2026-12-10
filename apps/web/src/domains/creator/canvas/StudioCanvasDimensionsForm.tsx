import { useId, useState } from "react";
import {
  STUDIO_CANVAS_MIN_WIDTH, STUDIO_CANVAS_MAX_WIDTH,
  STUDIO_CANVAS_MIN_HEIGHT, STUDIO_CANVAS_MAX_HEIGHT,
} from "@toonstudio/contracts/studio-authoring-geometry";
import { useT } from "@/shared/lib/i18n";
import { studioPageCanvasSizeError, type StudioPageCanvasSize } from "./studio-page-canvas-size";

export function StudioCanvasDimensionsForm({ size, disabled, onApply }: {
  readonly size: StudioPageCanvasSize;
  readonly disabled: boolean;
  readonly onApply?: (size: StudioPageCanvasSize) => boolean;
}) {
  const t = useT();
  const id = useId();
  const [width, setWidth] = useState(String(size.width));
  const [height, setHeight] = useState(String(size.height));
  const [message, setMessage] = useState<string | null>(null);
  const draft = { width: Number(width), height: Number(height) };
  const error = studioPageCanvasSizeError(draft);
  const blocked = disabled || !onApply;
  return <form noValidate className="grid gap-2 rounded-xl border border-line bg-card p-2 [word-break:keep-all]"
    aria-label={t("studio.canvasSize.dimensionsForm", "대지 실제 크기")}
    onSubmit={(event) => {
      event.preventDefault();
      if (blocked || !onApply) return;
      if (error) { setMessage(error); return; }
      try {
        setMessage(onApply(draft)
          ? t("studio.canvasSize.applied", "대지 크기를 적용했습니다. 원고의 요소 좌표는 유지됩니다.")
          : t("studio.canvasSize.rejected", "대지 크기를 적용하지 못했습니다. 문서의 편집 가능 상태를 확인해 주세요."));
      } catch {
        setMessage(t("studio.canvasSize.rejected", "대지 크기를 적용하지 못했습니다. 문서의 편집 가능 상태를 확인해 주세요."));
      }
    }}>
    <div className="grid grid-cols-2 gap-2">
      <label htmlFor={`${id}-width`} className="grid min-w-0 gap-1 text-xs font-semibold text-fg">
        {t("studio.canvasSize.width", "대지 폭 (px)")}
        <input id={`${id}-width`} type="number" inputMode="numeric" min={STUDIO_CANVAS_MIN_WIDTH} max={STUDIO_CANVAS_MAX_WIDTH} step={1}
          value={width} disabled={blocked} aria-describedby={`${id}-limits`} aria-invalid={error !== null || undefined}
          onChange={(event) => { setWidth(event.currentTarget.value); setMessage(null); }}
          className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-canvas px-2 tabular-nums text-fg focus-visible:outline-accent" />
      </label>
      <label htmlFor={`${id}-height`} className="grid min-w-0 gap-1 text-xs font-semibold text-fg">
        {t("studio.canvasSize.height", "대지 높이 (px)")}
        <input id={`${id}-height`} type="number" inputMode="numeric" min={STUDIO_CANVAS_MIN_HEIGHT} max={STUDIO_CANVAS_MAX_HEIGHT} step={1}
          value={height} disabled={blocked} aria-describedby={`${id}-limits`} aria-invalid={error !== null || undefined}
          onChange={(event) => { setHeight(event.currentTarget.value); setMessage(null); }}
          className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-canvas px-2 tabular-nums text-fg focus-visible:outline-accent" />
      </label>
    </div>
    <p id={`${id}-limits`} className="text-xs leading-relaxed text-fg-2">{t("studio.canvasSize.range", "폭 100~4000px · 높이 100~30000px의 정수로 입력하세요. 기존 그림의 위치와 크기는 유지됩니다.")}</p>
    <button type="submit" disabled={blocked || error !== null} className="min-h-11 min-w-11 rounded-lg border border-accent bg-accent-soft px-3 text-sm font-semibold text-fg disabled:opacity-50 focus-visible:outline-accent">
      {t("studio.canvasSize.apply", "현재 페이지 크기 적용")}
    </button>
    {(message || error) && <p role="status" className="text-xs leading-relaxed text-fg-2">{message || error}</p>}
  </form>;
}
