import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { cx } from "@/shared/lib/cx";
import { formatI18nTemplate, translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import { StudioPagePictureNote } from "../reader-preview/page-picture/StudioPagePictureNote";
import { useStudioPagePicture } from "../reader-preview/page-picture/use-studio-page-picture";
import { StudioPageThumbnail } from "../StudioPageThumbnails";
import {
  summarizeStudioExportLayerVisibility,
  type StudioExportPreviewPageLike,
} from "./studio-export-composite-preview";
import { studioExportedPictureSource, useStudioExportedLook } from "./studio-exported-look";
import { finishStudioExportedPage } from "./studio-exported-page-finish";

import type { WatermarkSettings } from "../publishing/watermark";
import type { ThumbPageLike } from "../studio-page-thumbs";
import type { ExportFormat } from "./studio-export";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioExportCompositePreview", ko, en);

export interface StudioExportCompositePreviewProps {
  readonly previewId: string;
  readonly page: StudioExportPreviewPageLike;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly exportFormat: ExportFormat;
  readonly exportScale: number;
  readonly exportTransparent: boolean;
  readonly watermark: WatermarkSettings;
  /** 내보내는 중이면 참이다. 그동안에는 새로 그리지 않는다. */
  readonly isPaused: boolean;
}

type BackgroundSwatch = { kind: "transparent" } | { kind: "gradient" } | { kind: "color"; color: string };

/** 색 코드 대신 사람이 읽는 배경 이름과 견본을 고른다. */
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

/** 폭이 이만큼인 자리에 맞춰 그린다. 긴 원고는 좁은 자리에 놓고 굴려 본다. */
const [FRAME_WIDTH, TALL_FRAME_WIDTH] = [320, 160];

/** 그려 둔 그림을 푼다. 현재 그림의 디코딩이 끝났을 때만 준다. */
function useDecodedPicture(url: string | null): HTMLImageElement | null {
  const [decoded, setDecoded] = useState<{ url: string; image: HTMLImageElement } | null>(null);
  useEffect(() => {
    if (!url) return;
    const image = new globalThis.Image();
    image.onload = () => setDecoded({ url, image });
    image.src = url;
    return () => { image.onload = null; };
  }, [url]);
  return decoded?.url === url ? decoded.image : null;
}

/**
 * 내보낼 모습: 처음부터 크게 보이고, 누르면 썸네일 한 줄로 접는다. 긴 웹툰은 폭을 채워 위에서부터 굴려 본다.
 *
 * 캔버스와 같은 노드로 그린 그림에 색보정과 서명을 내보내기와 같은 함수로 입힌다. 다 그릴 때까지는 간단한 그림을 두고 그렇다고 적는다.
 */
export function StudioExportCompositePreview({
  previewId,
  page,
  canvasWidth,
  canvasHeight,
  exportFormat,
  exportScale,
  exportTransparent,
  watermark,
  isPaused,
}: StudioExportCompositePreviewProps) {
  const [expanded, setExpanded] = useState(true);
  const figureRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const look = useStudioExportedLook(page);
  const visibility = useMemo(
    () => summarizeStudioExportLayerVisibility(look.page, exportFormat, exportTransparent),
    [look, exportFormat, exportTransparent],
  );
  const isTransparent = visibility.effectiveTransparent;
  const [width, height] = [Math.max(1, canvasWidth), Math.max(1, page.canvasH || canvasHeight)];
  const tall = height / width > 2.5;
  const source = useMemo(
    () => studioExportedPictureSource(look, { size: { width, height }, isTransparent, frameWidth: tall ? TALL_FRAME_WIDTH : FRAME_WIDTH }),
    [look, width, height, isTransparent, tall],
  );
  const { picture, isDrawing } = useStudioPagePicture(figureRef, source, isPaused);
  const image = useDecodedPicture(picture.url);
  const { grade } = look.page;
  useEffect(() => {
    if (image && canvasRef.current) {
      finishStudioExportedPage(canvasRef.current, image, { grade, watermark, width: Math.round(width * exportScale), height: Math.round(height * exportScale) });
    }
    // 펼침에 따라 캔버스가 다른 자리에 새로 붙으므로 다시 그린다.
  }, [image, grade, watermark, width, height, exportScale, expanded]);

  const background = describeBackground(page, isTransparent);
  const empty = visibility.visibleElementCount === 0;
  const note = picture.status === "failed"
    ? bi("똑같이 그리지 못해 간단한 그림으로 보여 드려요.", "This page couldn't be drawn exactly, so it's simplified.")
    : isDrawing
      ? (image ? bi("바뀐 내용을 그리는 중이에요.", "Drawing your changes.") : bi("내보낼 모습을 그리는 중이에요.", "Drawing what will be exported."))
      : picture.missingImages > 0
        ? formatI18nTemplate(bi(
            "그림 {count}개를 받지 못해 빼고 그렸어요. 연결을 확인하고 이 창을 다시 열어 주세요.",
            "Images that couldn't be loaded and were left out: {count}. Check your connection, then reopen this window.",
          ), { count: picture.missingImages })
        : null;
  const paper = (
    <div
      role="img"
      data-testid="studio-export-preview-canvas"
      aria-label={image && picture.status === "ready"
        ? bi("숨김 레이어와 안내선을 뺀 실제 내보낼 모습", "What will be exported, without hidden layers or guides")
        : bi("내보낼 모습을 간단히 그린 그림", "A simplified picture of what will be exported")}
      className="studio-export-preview-page"
      style={{ "--page-ratio": width / height } as CSSProperties}
    >
      {image ? <canvas ref={canvasRef} className="block h-full w-full" /> : (
        <StudioPageThumbnail
          page={{ ...source.page, elements: look.page.elements, ...(isTransparent ? { bg: "transparent", bgGrad: null } : {}) } as ThumbPageLike}
          className="h-full w-full rounded-none border-0"
        />
      )}
    </div>
  );
  const detailId = `${previewId}-detail`;

  return (
    <figure
      ref={figureRef}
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
            {paper}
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
          <div className="relative mt-2">
            <div
              data-transparent-backdrop={visibility.effectiveTransparent ? "checkerboard" : "solid"}
              data-tall={tall ? "true" : undefined}
              className={cx(
                "flex min-h-24 justify-center rounded-lg p-1.5",
                tall ? "items-start overflow-y-auto overscroll-contain" : "items-center overflow-hidden",
                visibility.effectiveTransparent ? "studio-export-checkerboard" : "bg-panel/60",
              )}
            >
              {paper}
            </div>
            {note ? <StudioPagePictureNote>{note}</StudioPagePictureNote> : null}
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
