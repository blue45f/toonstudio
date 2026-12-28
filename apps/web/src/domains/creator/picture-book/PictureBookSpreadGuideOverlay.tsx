import type { ReactElement } from "react";

import {
  computeSpreadGutterBands,
  type BookTrimSpec,
} from "../export/studio-book-layout-model";

export interface PictureBookSpreadGuideOverlayProps {
  readonly spec: BookTrimSpec;
  /** 중앙 접지선 기준 침범 경고 폭(±mm). 기본 10mm. */
  readonly warningHalfWidthMm?: number;
  /** 수치 라벨 표시 여부. 기본 true. */
  readonly showLabels?: boolean;
  /** 추가 SVG className. */
  readonly className?: string;
}

/**
 * 그림책 펼침면 인쇄 가이드 SVG 오버레이.
 * 중앙 접지선(빨강 실선), 접지 경고 밴드(호박색 ±10mm), 재단선(먹색 실선),
 * 도련 3mm 경계(슬레이트 점선), 좌/우 안전 영역(청록 점선)만 고대비 잉크 색으로 그린다.
 */
export function PictureBookSpreadGuideOverlay({
  spec,
  warningHalfWidthMm = 10,
  showLabels = true,
  className,
}: PictureBookSpreadGuideOverlayProps): ReactElement {
  const bands = computeSpreadGutterBands(spec, warningHalfWidthMm);
  const { totalWidthMm: totalW, totalHeightMm: totalH } = bands;
  const { trimRectMm: trim, gutterBandMm: gutter, leftSafeRectMm: leftSafe, rightSafeRectMm: rightSafe } = bands;
  const strokeThin = Math.max(0.4, totalW * 0.002);
  const strokeFold = Math.max(0.8, totalW * 0.0036);
  const fontSize = Math.max(7, totalH * 0.042);
  const ariaLabel = `펼침면 인쇄 가이드: 도련 ${spec.bleedMm}mm, 중앙 접지 경고 ±${warningHalfWidthMm}mm, 안전 여백 ${spec.safeMarginMm}mm`;

  return (
    <svg
      viewBox={`0 0 ${totalW} ${totalH}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={ariaLabel}
      data-testid="picture-book-spread-guide-svg"
      className={className ?? "pointer-events-none absolute inset-0 h-full w-full"}
    >
      {/* 도련(바깥 전체) 경계 */}
      <rect
        x={strokeThin / 2}
        y={strokeThin / 2}
        width={Math.max(0, totalW - strokeThin)}
        height={Math.max(0, totalH - strokeThin)}
        fill="none"
        stroke="var(--color-fg-3)"
        strokeWidth={strokeThin}
        strokeDasharray={`${strokeThin * 5} ${strokeThin * 3}`}
        data-guide-role="bleed"
      />

      {/* 중앙 접지 침범 경고 밴드 (±10mm) */}
      <rect
        x={gutter.xMm}
        y={gutter.yMm}
        width={gutter.widthMm}
        height={gutter.heightMm}
        fill="var(--color-warn)"
        fillOpacity={0.14}
        stroke="var(--color-warn)"
        strokeWidth={strokeThin}
        strokeDasharray={`${strokeThin * 4} ${strokeThin * 3}`}
        data-guide-role="gutter-band"
      />

      {/* 재단선(Trim Box) */}
      <rect
        x={trim.xMm}
        y={trim.yMm}
        width={trim.widthMm}
        height={trim.heightMm}
        fill="none"
        stroke="var(--color-fg)"
        strokeWidth={strokeThin * 1.3}
        data-guide-role="trim"
      />

      {/* 좌측 페이지 안전 영역 */}
      <rect
        x={leftSafe.xMm}
        y={leftSafe.yMm}
        width={leftSafe.widthMm}
        height={leftSafe.heightMm}
        fill="none"
        stroke="var(--color-good)"
        strokeWidth={strokeThin * 1.2}
        strokeDasharray={`${strokeThin * 6} ${strokeThin * 3}`}
        data-guide-role="safe-left"
      />

      {/* 우측 페이지 안전 영역 */}
      <rect
        x={rightSafe.xMm}
        y={rightSafe.yMm}
        width={rightSafe.widthMm}
        height={rightSafe.heightMm}
        fill="none"
        stroke="var(--color-good)"
        strokeWidth={strokeThin * 1.2}
        strokeDasharray={`${strokeThin * 6} ${strokeThin * 3}`}
        data-guide-role="safe-right"
      />

      {/* 중앙 접지선(Fold Line) */}
      <line
        x1={bands.centerFoldXMm}
        y1={0}
        x2={bands.centerFoldXMm}
        y2={totalH}
        stroke="var(--color-bad)"
        strokeWidth={strokeFold}
        data-guide-role="center-fold"
      />

      {showLabels ? (
        <g fontSize={fontSize} fontFamily="sans-serif" fontWeight={700}>
          <rect
            x={Math.max(2, bands.centerFoldXMm - fontSize * 4.4)}
            y={trim.yMm + fontSize * 0.5}
            width={fontSize * 8.8}
            height={fontSize * 1.5}
            rx={fontSize * 0.25}
            fill="var(--color-card)"
            fillOpacity={0.94}
            stroke="var(--color-bad)"
            strokeWidth={strokeThin * 0.8}
          />
          <text
            x={bands.centerFoldXMm}
            y={trim.yMm + fontSize * 1.58}
            textAnchor="middle"
            fill="var(--color-bad)"
          >
            {`접지선 ±${warningHalfWidthMm}mm`}
          </text>

          <rect
            x={leftSafe.xMm + fontSize * 0.3}
            y={leftSafe.yMm + fontSize * 0.3}
            width={fontSize * 7.2}
            height={fontSize * 1.4}
            rx={fontSize * 0.22}
            fill="var(--color-card)"
            fillOpacity={0.92}
            stroke="var(--color-good)"
            strokeWidth={strokeThin * 0.7}
          />
          <text
            x={leftSafe.xMm + fontSize * 3.9}
            y={leftSafe.yMm + fontSize * 1.32}
            textAnchor="middle"
            fill="var(--color-good)"
          >
            {`안전 ${spec.safeMarginMm}mm`}
          </text>

          <rect
            x={trim.xMm + trim.widthMm - fontSize * 6.8}
            y={trim.yMm + trim.heightMm - fontSize * 1.75}
            width={fontSize * 6.5}
            height={fontSize * 1.4}
            rx={fontSize * 0.22}
            fill="var(--color-card)"
            fillOpacity={0.92}
            stroke="var(--color-fg-3)"
            strokeWidth={strokeThin * 0.7}
          />
          <text
            x={trim.xMm + trim.widthMm - fontSize * 3.55}
            y={trim.yMm + trim.heightMm - fontSize * 0.72}
            textAnchor="middle"
            fill="var(--color-fg)"
          >
            {`도련 ${spec.bleedMm}mm`}
          </text>
        </g>
      ) : null}
    </svg>
  );
}
