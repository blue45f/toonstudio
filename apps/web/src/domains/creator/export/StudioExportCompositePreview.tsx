import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { cx } from "@/shared/lib/cx";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import { isEffectivelyHidden } from "../layer/layers";
import {
  renderStudioExportCompositePreviewToCanvas,
  summarizeStudioExportLayerVisibility,
  type StudioExportPreviewPageLike,
} from "./studio-export-composite-preview";

import type { WatermarkSettings } from "../publishing/watermark";
import type { ExportFormat } from "./studio-export";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioExportCompositePreview", ko, en);

export interface StudioExportCompositePreviewProps {
  readonly previewId: string;
  readonly page: StudioExportPreviewPageLike;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly exportFormat: ExportFormat;
  readonly exportTransparent: boolean;
  readonly watermark: WatermarkSettings;
}

type BackgroundSwatch = { kind: "transparent" } | { kind: "gradient" } | { kind: "color"; color: string };

/** 색 코드 대신 사람이 읽는 배경 이름과 견본을 고른다. 렌더 규칙은 합성 미리보기와 같다. */
function describeBackground(page: StudioExportPreviewPageLike, effectiveTransparent: boolean): { label: string; swatch: BackgroundSwatch } {
  if (effectiveTransparent) return { label: bi("투명 배경", "Transparent background"), swatch: { kind: "transparent" } };
  if (page.bgGrad && page.bgGrad.length >= 2) return { label: bi("그라데이션 배경", "Gradient background"), swatch: { kind: "gradient" } };
  const color = (page.bg || "#ffffff").trim();
  const normalized = color.toLowerCase();
  const label = normalized === "#fff" || normalized === "#ffffff" || normalized === "white"
    ? bi("흰 배경", "White background")
    : normalized === "#000" || normalized === "#000000" || normalized === "black"
      ? bi("검은 배경", "Black background")
      : bi("단색 배경", "Solid background");
  return { label, swatch: { kind: "color", color } };
}

/**
 * 내보낼 모습: 처음부터 크게 보이고, 누르면 썸네일 한 줄로 접는다. 긴 웹툰은 폭을 채워 위에서부터 굴려 본다.
 * 큰 그림과 작은 그림은 같은 합성 규칙을 쓴다(숨김 레이어·안내선 제외).
 */
export function StudioExportCompositePreview({
  previewId,
  page,
  canvasWidth,
  canvasHeight,
  exportFormat,
  exportTransparent,
  watermark,
}: StudioExportCompositePreviewProps) {
  const [expanded, setExpanded] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const visibility = useMemo(
    () => summarizeStudioExportLayerVisibility(page, exportFormat, exportTransparent),
    [page, exportFormat, exportTransparent],
  );

  const heightRatio = (page.canvasH || canvasHeight) / Math.max(1, canvasWidth);
  const tall = heightRatio > 2.5;
  // 긴 원고는 폭 160px 자리에 또렷하게 보이도록 두 배로 그리되, 캔버스 한 변은 4096px를 넘기지 않는다.
  const previewEdge = expanded && tall ? Math.min(4096, Math.round(320 * heightRatio)) : undefined;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      renderStudioExportCompositePreviewToCanvas(canvas, {
        page,
        canvasWidth,
        canvasHeight,
        exportFormat,
        exportTransparent,
        watermark,
        maxPreviewEdge: previewEdge,
        imageCache: imageCacheRef.current,
      });
    };

    const groups = page.groups ?? [];
    for (const el of page.elements) {
      if (isEffectivelyHidden(el, groups) || el.type !== "image" || !el.src) continue;
      if (!imageCacheRef.current.has(el.src) && typeof Image === "function") {
        const img = new Image();
        img.onload = draw;
        img.src = el.src;
        imageCacheRef.current.set(el.src, img);
      }
    }
    draw();
    // 펼침에 따라 캔버스가 다른 자리에 새로 붙으므로 다시 그린다.
  }, [page, canvasWidth, canvasHeight, exportFormat, exportTransparent, watermark, expanded, previewEdge]);

  const background = describeBackground(page, visibility.effectiveTransparent);
  const empty = visibility.visibleElementCount === 0;
  const canvas = (
    <canvas
      ref={canvasRef}
      data-testid="studio-export-preview-canvas"
      aria-label={expanded ? bi("숨김 레이어와 안내선을 뺀 실제 내보낼 모습", "What will be exported, without hidden layers or guides") : undefined}
      className={cx("max-w-full rounded-sm object-contain", expanded ? (tall ? "w-40" : "max-h-64") : "max-h-full")}
    />
  );
  const detailId = `${previewId}-detail`;

  return (
    <figure
      id={previewId}
      data-testid="studio-export-composite-preview"
      data-effective-transparent={visibility.effectiveTransparent ? "true" : "false"}
      data-expanded={expanded ? "true" : "false"}
      aria-labelledby={`${previewId}-caption`}
      className="m-0 min-w-0 rounded-xl border border-line bg-card/60"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={detailId}
        onClick={() => setExpanded((current) => !current)}
        className="flex min-h-14 w-full min-w-0 items-center gap-3 rounded-xl px-2 py-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {!expanded ? (
          <span
            aria-hidden="true"
            data-transparent-backdrop={visibility.effectiveTransparent ? "checkerboard" : "solid"}
            className="studio-export-preview-thumb grid h-12 w-10 shrink-0 place-items-center overflow-hidden rounded-md border border-line bg-panel p-0.5"
          >
            {canvas}
          </span>
        ) : null}
        <span className="min-w-0 flex-1">
          <span id={`${previewId}-caption`} className="block text-xs font-semibold text-fg">{bi("내보낼 모습", "What will be exported")}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-fg-2">
            <span
              aria-hidden="true"
              className="studio-export-background-swatch"
              data-transparent={background.swatch.kind === "transparent"}
              data-gradient={background.swatch.kind === "gradient" || undefined}
              style={background.swatch.kind === "color" ? { backgroundColor: background.swatch.color } : undefined}
            />
            <span className="truncate">{background.label}</span>
          </span>
        </span>
        <ChevronDown size={16} aria-hidden className={cx("shrink-0 text-fg-2", expanded && "rotate-180")} />
      </button>
      {expanded ? (
        <div id={detailId} className="border-t border-line/60 px-2.5 pb-2.5">
          <div
            data-transparent-backdrop={visibility.effectiveTransparent ? "checkerboard" : "solid"}
            data-tall={tall ? "true" : undefined}
            className={cx(
              "mt-2 flex min-h-24 justify-center rounded-lg p-1.5",
              tall ? "items-start overflow-y-auto overscroll-contain" : "items-center overflow-hidden",
              visibility.effectiveTransparent ? "studio-export-checkerboard" : "bg-panel/60",
            )}
          >
            {canvas}
          </div>
          <p data-testid="studio-export-visibility-badges" className="mt-2 text-xs leading-5 text-fg-2">
            {visibility.excludedHiddenTotal > 0
              ? bi(`숨김 레이어 ${visibility.excludedHiddenTotal}개는 빼요`, `${visibility.excludedHiddenTotal} hidden layers left out`)
              : bi("숨김 레이어 없음", "No hidden layers")}
            {" · "}
            {bi("안내선은 빼고 내보내요", "Guides are left out")}
            {/* 빈 페이지 안내는 바닥 행동 줄에서 한 번만 한다. */}
            {empty ? null : ` · ${bi(`요소 ${visibility.visibleElementCount}개`, `${visibility.visibleElementCount} items`)}`}
          </p>
        </div>
      ) : (
        <span id={detailId} hidden />
      )}
    </figure>
  );
}
