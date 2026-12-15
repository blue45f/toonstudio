/**
 * 비파괴 SFX 궤적 · 3D-2D 방위각 나침반 · 미니 플립북 어니언 스킨 전용 SVG 프리뷰 컴포넌트.
 * 순수 OKLCH / 시맨틱 토큰만 사용한다.
 */

import type { ReactElement } from "react";

import type { CleanPlateSfxLayer, LocalizedSfxResult, Rect2D } from "./clean-plate-sfx-localizer";
import type {
  FlipbookMotionFrame,
  MiniFlipbookCutSpec,
  OnionSkinOverlayWeight,
} from "./mini-flipbook-motion-cut";
import type { Harmonize3DTo2DResult } from "./three-d-to-two-d-harmonizer";

const SVG_TOKENS = Object.freeze({
  canvas: "var(--color-canvas, oklch(0.97 0.008 82))",
  grid: "oklch(0.62 0.015 76 / 0.28)",
  guideCurve: "oklch(0.62 0.14 42 / 0.55)",
  balloonFill: "oklch(0.96 0.008 84 / 0.92)",
  balloonStroke: "oklch(0.42 0.018 70)",
  mutedText: "var(--color-fg-2, oklch(0.45 0.014 74))",
  errorStroke: "var(--color-bad, oklch(0.58 0.20 25))",
  errorFill: "oklch(0.66 0.20 25 / 0.12)",
  bgBeforeArrow: "oklch(0.64 0.18 28)",
  charArrow: "oklch(0.58 0.14 156)",
});

function buildPointsAttr(points: readonly { readonly x: number; readonly y: number }[]): string {
  return points.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
}

export interface SfxTrajectoryPreviewSvgProps {
  readonly layer: CleanPlateSfxLayer;
  readonly localized: LocalizedSfxResult;
  readonly localeKey: string;
  readonly balloonObstacle: Rect2D | null;
}

export function SfxTrajectoryPreviewSvg({
  layer,
  localized,
  localeKey,
  balloonObstacle,
}: SfxTrajectoryPreviewSvgProps): ReactElement {
  const { p0, p1, p2, p3 } = layer.trajectory;
  const bezierPathD = `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`;

  return (
    <svg
      role="img"
      data-testid="sfx-trajectory-svg"
      aria-label={
        localized.ok
          ? `비파괴 효과음 궤적 미리보기: ${localized.localizedText}`
          : `효과음 배치 실패 안내: ${localized.messageKo}`
      }
      viewBox="0 0 460 224"
      className="h-auto w-full rounded-xl bg-canvas"
    >
      <rect x={0} y={0} width={460} height={224} rx={12} fill={SVG_TOKENS.canvas} />
      <rect
        x={layer.safeBox.x}
        y={layer.safeBox.y}
        width={layer.safeBox.width}
        height={layer.safeBox.height}
        rx={8}
        fill="none"
        stroke={localized.ok ? SVG_TOKENS.grid : SVG_TOKENS.errorStroke}
        strokeDasharray="4 4"
        strokeWidth={1.2}
      />
      <path
        d={bezierPathD}
        fill="none"
        stroke={SVG_TOKENS.guideCurve}
        strokeDasharray="6 4"
        strokeWidth={1.6}
      />
      {balloonObstacle && (
        <g data-testid="sfx-obstacle-balloon">
          <rect
            x={balloonObstacle.x}
            y={balloonObstacle.y}
            width={balloonObstacle.width}
            height={balloonObstacle.height}
            rx={16}
            fill={SVG_TOKENS.balloonFill}
            stroke={SVG_TOKENS.balloonStroke}
            strokeWidth={1.4}
          />
          <text
            x={balloonObstacle.x + balloonObstacle.width / 2}
            y={balloonObstacle.y + 31}
            textAnchor="middle"
            fontSize={11}
            fill={SVG_TOKENS.mutedText}
          >
            말풍선 안전 영역
          </text>
        </g>
      )}
      {localized.ok ? (
        localized.glyphs.map((glyph) => (
          <text
            key={`${localeKey}-${glyph.index}-${glyph.glyph}`}
            data-testid={`sfx-glyph-${glyph.index}`}
            x={0}
            y={0}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={glyph.fontSizePx}
            fontWeight={800}
            fill={localized.fillColorCss}
            stroke={localized.outlineColorCss}
            strokeWidth={2.2}
            paintOrder="stroke fill"
            transform={`translate(${glyph.x} ${glyph.y}) rotate(${glyph.rotationDeg}) skewX(${glyph.slantDeg})`}
          >
            {glyph.glyph}
          </text>
        ))
      ) : (
        <g data-testid="sfx-preview-error-state">
          <rect
            x={36}
            y={156}
            width={388}
            height={40}
            rx={8}
            fill={SVG_TOKENS.errorFill}
            stroke={SVG_TOKENS.errorStroke}
            strokeWidth={1.2}
          />
          <text
            x={230}
            y={180}
            textAnchor="middle"
            fontSize={11}
            fontWeight={600}
            fill={SVG_TOKENS.errorStroke}
          >
            안전 영역 내 충돌 없는 배치 불가 (원본 그림 손상 0px 유지)
          </text>
        </g>
      )}
    </svg>
  );
}

export interface HarmonizerCompassSvgProps {
  readonly charAzimuthDeg: number;
  readonly bgBeforeAzimuthDeg: number;
  readonly harmonization: Harmonize3DTo2DResult;
}

export function HarmonizerCompassSvg({
  charAzimuthDeg,
  bgBeforeAzimuthDeg,
  harmonization,
}: HarmonizerCompassSvgProps): ReactElement {
  const charRad = ((charAzimuthDeg - 90) * Math.PI) / 180;
  const bgBeforeRad = ((bgBeforeAzimuthDeg - 90) * Math.PI) / 180;

  return (
    <svg
      role="img"
      data-testid="harmonizer-compass-svg"
      aria-label={`주광 방위각 동기화 나침반: 2D ${charAzimuthDeg}도, 동기화 전 차이 ${harmonization.mismatchBefore.azimuthDeltaDeg}도`}
      viewBox="0 0 220 112"
      className="h-auto w-full rounded-lg bg-canvas"
    >
      <circle cx={60} cy={56} r={38} fill="none" stroke={SVG_TOKENS.grid} strokeWidth={1.2} />
      <line
        x1={60}
        y1={56}
        x2={60 + Math.cos(bgBeforeRad) * 32}
        y2={56 + Math.sin(bgBeforeRad) * 32}
        stroke={SVG_TOKENS.bgBeforeArrow}
        strokeDasharray="3 2"
        strokeWidth={2}
      />
      <line
        x1={60}
        y1={56}
        x2={60 + Math.cos(charRad) * 34}
        y2={56 + Math.sin(charRad) * 34}
        stroke={SVG_TOKENS.charArrow}
        strokeWidth={2.6}
      />
      <text x={116} y={36} fontSize={10} fill={SVG_TOKENS.mutedText}>
        각도차(전): {harmonization.mismatchBefore.azimuthDeltaDeg.toFixed(1)}°
      </text>
      <text x={116} y={56} fontSize={10} fill={SVG_TOKENS.mutedText}>
        그림자 ΔE(전): {harmonization.mismatchBefore.shadowDeltaEOk.toFixed(3)}
      </text>
      <text x={116} y={76} fontSize={10} fill={SVG_TOKENS.charArrow}>
        동기화 후 각도차: {harmonization.mismatchAfter.azimuthDeltaDeg.toFixed(1)}°
      </text>
    </svg>
  );
}

export interface FlipbookStagePreviewSvgProps {
  readonly spec: MiniFlipbookCutSpec;
  readonly activeFrameIndex: number;
  readonly activeFrame: FlipbookMotionFrame;
  readonly onionSkins: readonly OnionSkinOverlayWeight[];
}

export function FlipbookStagePreviewSvg({
  spec,
  activeFrameIndex,
  activeFrame,
  onionSkins,
}: FlipbookStagePreviewSvgProps): ReactElement {
  return (
    <svg
      role="img"
      data-testid="flipbook-stage-svg"
      aria-label={`미니 플립북 미리보기: ${spec.titleKo}, 프레임 ${activeFrameIndex + 1}`}
      viewBox="0 0 380 154"
      className="h-auto w-full rounded-xl bg-canvas"
    >
      <rect x={0} y={0} width={380} height={154} rx={12} fill={SVG_TOKENS.canvas} />
      {onionSkins.map((overlay) => {
        const ghostFrame = spec.frames[overlay.frameIndex];
        if (!ghostFrame) return null;
        return (
          <g
            key={`onion-${overlay.role}-${overlay.frameIndex}`}
            opacity={overlay.opacity}
            data-testid={`onion-skin-${overlay.role}`}
          >
            {ghostFrame.deltaStrokes.map((stroke) => (
              <polyline
                key={stroke.id}
                points={buildPointsAttr(stroke.points)}
                fill="none"
                stroke={overlay.tintOklch}
                strokeWidth={stroke.strokeWidthPx}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </g>
        );
      })}
      <g data-testid="flipbook-active-frame">
        {activeFrame.deltaStrokes.map((stroke) => (
          <polyline
            key={stroke.id}
            points={buildPointsAttr(stroke.points)}
            fill="none"
            stroke={stroke.colorOklch}
            strokeWidth={stroke.strokeWidthPx}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>
    </svg>
  );
}
