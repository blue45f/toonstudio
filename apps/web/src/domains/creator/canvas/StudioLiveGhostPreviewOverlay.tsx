import { createPortal } from "react-dom";

import { adjustStudioBrushSize, STUDIO_BRUSH_OPACITY_RANGE } from "../brush/studio-draw-ux";
import { STUDIO_CANVAS_WIDTH } from "./studio-canvas-constants";
import { StudioEmptyCutGuideSvg } from "./StudioEmptyCutGuideSnap";

import type { StudioEmptyCutGuideState } from "./studio-empty-cut-guide-state";

import type { CSSProperties, ReactElement } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface GhostAnchorRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

interface StudioLiveGhostPreviewOverlayProps {
  /** 적용 전 미리 볼 브러시 굵기(논리 원고지 px). null 또는 0 이하이면 숨긴다. */
  readonly previewWidth: number | null;
  /** 현재 확정된 브러시 굵기(비교용 점선 기준). */
  readonly activeWidth?: number;
  /** 미리 볼 선 색(미지정 시 테마 --color-fg). */
  readonly color?: string;
  /** 미리 볼 불투명도(0.05~1). */
  readonly opacity?: number;
  /** 프리셋/브러시 이름(선택). */
  readonly presetLabel?: string;
  /** 현재 활성화된 빈 컷 3구도 가이드 상태(있으면 원고 비율 위에 함께 투영). */
  readonly cutGuide?: StudioEmptyCutGuideState | null;
  /** 기준 원고지 폭(px). 기본값 STUDIO_CANVAS_WIDTH(720). */
  readonly canvasWidth?: number;
  /** 호버/포커스된 트리거 요소 사각형(뷰포트 경계 안으로 배치). */
  readonly anchorRect?: GhostAnchorRect | null;
}

const PREVIEW_VIEW_WIDTH = 240;
const PREVIEW_VIEW_HEIGHT = 160;
const CARD_WIDTH_PX = 224;
const CARD_HEIGHT_PX = 168;
const VIEWPORT_MARGIN_PX = 12;

function resolveOverlayStyle(anchorRect: GhostAnchorRect | null | undefined): CSSProperties {
  if (
    typeof window === "undefined"
    || !anchorRect
    || (anchorRect.width <= 0 && anchorRect.height <= 0)
    || window.innerWidth < 560
  ) {
    return {
      left: "50%",
      bottom: "5.5rem",
      transform: "translateX(-50%)",
    };
  }
  const preferredLeft = anchorRect.left - CARD_WIDTH_PX - VIEWPORT_MARGIN_PX;
  const fallbackRight = anchorRect.right + VIEWPORT_MARGIN_PX;
  const rawLeft = preferredLeft >= VIEWPORT_MARGIN_PX ? preferredLeft : fallbackRight;
  const left = Math.max(
    VIEWPORT_MARGIN_PX,
    Math.min(window.innerWidth - CARD_WIDTH_PX - VIEWPORT_MARGIN_PX, rawLeft),
  );
  const centerTop = anchorRect.top + anchorRect.height / 2 - CARD_HEIGHT_PX / 2;
  const top = Math.max(
    VIEWPORT_MARGIN_PX,
    Math.min(window.innerHeight - CARD_HEIGHT_PX - VIEWPORT_MARGIN_PX, centerTop),
  );
  return { left, top };
}

/**
 * 호버·포커스 중인 브러시 굵기/프리셋을 실제 원고지 비율(기본 720px) 위의
 * 옅은 획과 말풍선 윤곽으로 즉시 비추는 비차단 오버레이.
 */
export function StudioLiveGhostPreviewOverlay({
  previewWidth,
  activeWidth,
  color,
  opacity = 0.92,
  presetLabel,
  cutGuide = null,
  canvasWidth = STUDIO_CANVAS_WIDTH,
  anchorRect = null,
}: StudioLiveGhostPreviewOverlayProps): ReactElement | null {
  const bt = useBilingual("studio.liveGhostPreview");
  if (
    typeof document === "undefined"
    || previewWidth === null
    || !Number.isFinite(previewWidth)
    || previewWidth <= 0
  ) {
    return null;
  }

  const safeCanvasWidth =
    Number.isFinite(canvasWidth) && canvasWidth > 0 ? canvasWidth : STUDIO_CANVAS_WIDTH;
  const clampedPreviewWidth = adjustStudioBrushSize(previewWidth, 0);
  const clampedActiveWidth =
    activeWidth != null && Number.isFinite(activeWidth) && activeWidth > 0
      ? adjustStudioBrushSize(activeWidth, 0)
      : null;
  const ratio = PREVIEW_VIEW_WIDTH / safeCanvasWidth;
  const scaledStrokeWidth = Math.max(0.75, clampedPreviewWidth * ratio);
  const scaledActiveWidth =
    clampedActiveWidth !== null ? Math.max(0.75, clampedActiveWidth * ratio) : null;
  const bubbleStrokeWidth = Math.max(0.8, Math.min(8, scaledStrokeWidth * 0.48));
  const clampedOpacity = Math.min(
    STUDIO_BRUSH_OPACITY_RANGE.max,
    Math.max(STUDIO_BRUSH_OPACITY_RANGE.min, Number.isFinite(opacity) ? opacity : 0.92),
  );
  const ghostOpacity = Math.min(0.68, Math.max(0.24, clampedOpacity * 0.58));
  const strokeColor = color && color.trim().length > 0 ? color : "var(--color-fg)";
  const hasComparison =
    clampedActiveWidth !== null && clampedActiveWidth !== clampedPreviewWidth;
  const scaleLabel = formatI18nTemplate(bt("{width}px 비율", "{width}px sheet"), {
    width: Math.round(safeCanvasWidth),
  });

  return createPortal(
    <div
      aria-hidden="true"
      data-studio-live-ghost-preview="true"
      data-preview-width={clampedPreviewWidth}
      data-cut-guide={cutGuide?.kind ?? "none"}
      className="pointer-events-none fixed z-[90] w-56 rounded-xl border border-line bg-card/95 p-2 shadow-md transition-opacity duration-150 motion-reduce:transition-none [word-break:keep-all]"
      style={resolveOverlayStyle(anchorRect)}
    >
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs leading-none">
        <span className="truncate font-semibold text-fg-2">
          {presetLabel ?? bt("미리보기", "Preview")}
        </span>
        <span className="shrink-0 font-semibold tabular-nums text-fg">
          {hasComparison ? `${clampedActiveWidth} → ${clampedPreviewWidth}px` : `${clampedPreviewWidth}px`}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${PREVIEW_VIEW_WIDTH} ${PREVIEW_VIEW_HEIGHT}`}
        className="block h-auto w-full rounded-md bg-raised"
        focusable="false"
      >
        <rect
          x="1"
          y="1"
          width={PREVIEW_VIEW_WIDTH - 2}
          height={PREVIEW_VIEW_HEIGHT - 2}
          rx="4"
          fill="var(--color-raised)"
          stroke="var(--color-line)"
          strokeWidth="1"
        />

        {cutGuide ? (
          <g opacity={cutGuide.snapped ? 0.65 : 0.42}>
            <svg
              x="0"
              y="0"
              width={PREVIEW_VIEW_WIDTH}
              height={PREVIEW_VIEW_HEIGHT}
              viewBox="0 0 96 64"
              preserveAspectRatio="none"
            >
              <StudioEmptyCutGuideSvg kind={cutGuide.kind} snapped={cutGuide.snapped} />
            </svg>
          </g>
        ) : null}

        {hasComparison && scaledActiveWidth !== null ? (
          <path
            d="M20 112 C62 66 96 134 142 96"
            fill="none"
            stroke="var(--color-line-strong)"
            strokeWidth={scaledActiveWidth}
            strokeLinecap="round"
            strokeDasharray="4 5"
            opacity="0.45"
          />
        ) : null}

        <path
          d="M20 112 C62 66 96 134 142 96"
          fill="none"
          stroke={strokeColor}
          strokeWidth={scaledStrokeWidth}
          strokeLinecap="round"
          opacity={ghostOpacity}
          data-ghost-stroke-width={scaledStrokeWidth.toFixed(2)}
        />

        <g opacity={Math.max(0.32, ghostOpacity * 0.9)} data-ghost-bubble-stroke="true">
          <path
            d="M150 28 H212 Q226 28 226 42 V72 Q226 86 212 86 H182 L170 98 L173 86 H150 Q136 86 136 72 V42 Q136 28 150 28 Z"
            fill="var(--color-card)"
            stroke={strokeColor}
            strokeWidth={bubbleStrokeWidth}
            strokeLinejoin="round"
          />
          <line
            x1="154"
            y1="49"
            x2="206"
            y2="49"
            stroke="var(--color-fg-3)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <line
            x1="154"
            y1="62"
            x2="192"
            y2="62"
            stroke="var(--color-fg-3)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </g>

        <text
          x="10"
          y="18"
          fill="var(--color-fg-3)"
          fontSize="10"
          fontWeight="600"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {scaleLabel}
        </text>
      </svg>
    </div>,
    document.body,
  );
}
