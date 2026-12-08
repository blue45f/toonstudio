/**
 * 프로 연출 킷 SVG 오버레이 조각 (`StudioActionFxLabPanel` 라인 수·응집도 유지용).
 *
 * - 출판 흑백 망점 `<defs>` + 톤 오버레이 사각형
 * - 컷 밖 돌출 경계(`frameClipRect` vs `breakoutBounds`) 가이드
 * - 12종 만화 감정 기호 인물 마스크 자동 앵커 레이어
 */

import type { ReactElement } from "react";

import type { ActionFxVectorPrimitive } from "../action-fx-procedural-lab/action-fx-vector-engine";
import type {
  HalftoneScreentoneSvgSpec,
  PanelBreakoutPlan,
} from "./comic-directing-fx";
import {
  getComicEmotionSymbol,
  resolveComicSymbolAnchor,
  type ComicEmotionSymbolId,
} from "./comic-emotion-symbols";

export function ActionFxHalftoneSvgDefs({
  halftoneSpec,
}: {
  readonly halftoneSpec: HalftoneScreentoneSvgSpec;
}): ReactElement | null {
  if (!halftoneSpec.preset.enabled) return null;
  return (
    <defs>
      <filter id="action-fx-halftone-mono">
        <feColorMatrix type="matrix" values={halftoneSpec.colorMatrixValues} />
      </filter>
      <pattern
        id="action-fx-halftone-pattern"
        width={halftoneSpec.patternCellPx}
        height={halftoneSpec.patternCellPx}
        patternUnits="userSpaceOnUse"
        patternTransform={`rotate(${halftoneSpec.preset.angleDeg})`}
      >
        {halftoneSpec.preset.dotShape === "line" ? (
          <line
            x1={0}
            y1={halftoneSpec.patternCellPx / 2}
            x2={halftoneSpec.patternCellPx}
            y2={halftoneSpec.patternCellPx / 2}
            stroke={halftoneSpec.inkOklch}
            strokeWidth={halftoneSpec.dotRadiusPreviewPx * 1.35}
          />
        ) : (
          <circle
            cx={halftoneSpec.patternCellPx / 2}
            cy={halftoneSpec.patternCellPx / 2}
            r={halftoneSpec.dotRadiusPreviewPx}
            fill={halftoneSpec.inkOklch}
          />
        )}
      </pattern>
    </defs>
  );
}

export function StudioActionFxDirectingOverlays({
  halftoneSpec,
  breakoutPlan,
  selectedComicSymbolId,
  characterMask,
  canvasWidth,
  canvasHeight,
}: {
  readonly halftoneSpec: HalftoneScreentoneSvgSpec;
  readonly breakoutPlan: PanelBreakoutPlan | null;
  readonly selectedComicSymbolId: ComicEmotionSymbolId | null;
  readonly characterMask: {
    readonly cx: number;
    readonly cy: number;
    readonly radius: number;
    readonly enabled: boolean;
  };
  readonly canvasWidth: number;
  readonly canvasHeight: number;
}): ReactElement {
  const sym = selectedComicSymbolId ? getComicEmotionSymbol(selectedComicSymbolId) : null;
  const anchor =
    selectedComicSymbolId && characterMask.enabled
      ? resolveComicSymbolAnchor(selectedComicSymbolId, characterMask)
      : null;

  return (
    <>
      {halftoneSpec.preset.enabled ? (
        <rect
          data-testid="fx-halftone-overlay"
          x={0}
          y={0}
          width={canvasWidth}
          height={canvasHeight}
          fill="url(#action-fx-halftone-pattern)"
          opacity={halftoneSpec.dotOpacity}
          pointerEvents="none"
        />
      ) : null}

      {breakoutPlan ? (
        <g data-testid="fx-panel-breakout-overlay" pointerEvents="none">
          <rect
            x={breakoutPlan.frameClipRect.x}
            y={breakoutPlan.frameClipRect.y}
            width={breakoutPlan.frameClipRect.width}
            height={breakoutPlan.frameClipRect.height}
            fill="none"
            stroke="var(--color-line-strong)"
            strokeWidth={3}
            strokeDasharray="12 6"
          />
          <rect
            x={breakoutPlan.breakoutBounds.x}
            y={breakoutPlan.breakoutBounds.y}
            width={breakoutPlan.breakoutBounds.width}
            height={breakoutPlan.breakoutBounds.height}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={2.5}
          />
        </g>
      ) : null}

      {sym && anchor ? (
        <g
          data-testid="fx-comic-symbol-overlay"
          data-symbol-id={sym.id}
          transform={`translate(${anchor.x}, ${anchor.y}) scale(${(anchor.sizePx / 64).toFixed(3)})`}
          pointerEvents="none"
        >
          {sym.elements.map((el, idx) =>
            el.kind === "path" ? (
              <path
                key={idx}
                d={el.d}
                fill={el.fill}
                stroke={el.stroke}
                strokeWidth={el.strokeWidth ?? 2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : el.kind === "circle" ? (
              <circle
                key={idx}
                cx={el.cx}
                cy={el.cy}
                r={el.r}
                fill={el.fill}
                stroke={el.stroke}
                strokeWidth={el.strokeWidth ?? 2}
              />
            ) : (
              <line
                key={idx}
                x1={el.x1}
                y1={el.y1}
                x2={el.x2}
                y2={el.y2}
                stroke={el.stroke}
                strokeWidth={el.strokeWidth}
                strokeLinecap="round"
              />
            ),
          )}
        </g>
      ) : null}
    </>
  );
}

export type UnusedOverlayPrimitiveMarker = ActionFxVectorPrimitive;
