/**
 * 구인 광장 4대 명소의 고밀도 2.5D 건축 미니어처 SVG.
 * - 순수 OKLCH 의미 토큰(`var(--color-*)`)만 사용하며 `<img>`나 원시 색상을 쓰지 않는다.
 * - 명소 충돌 박스(80×64 / 44×44) 안의 40×40 영역에 맞춘다.
 */

import { memo } from "react";

import type { PlazaLandmarkId } from "../plaza-types";

export interface PlazaLandmarkMiniatureSvgProps {
  readonly id: PlazaLandmarkId;
}

export const PlazaLandmarkMiniatureSvg = memo(function PlazaLandmarkMiniatureSvg({ id }: PlazaLandmarkMiniatureSvgProps) {
  switch (id) {
    case "inspiration-fountain":
      return (
        <svg aria-hidden="true" focusable="false" width={38} height={38} viewBox="0 0 40 40" data-plaza-landmark-miniature={id}>
          <ellipse cx={20} cy={31.5} rx={16.5} ry={6.5} style={{ fill: "var(--color-fg)", opacity: 0.14 }} />
          <ellipse cx={20} cy={30} rx={15.5} ry={6.5} strokeWidth={1.3} style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }} />
          <ellipse cx={20} cy={29.2} rx={12.5} ry={4.6} style={{ fill: "var(--color-pigment-3d)", opacity: 0.4 }} />
          <ellipse cx={20} cy={29.2} rx={8.5} ry={2.8} fill="none" strokeWidth={0.9} strokeDasharray="3 2" style={{ stroke: "var(--color-canvas)", opacity: 0.8 }} />
          <rect x={17} y={16.5} width={6} height={12} rx={2} strokeWidth={1.15} style={{ fill: "var(--color-raised)", stroke: "var(--color-line-strong)" }} />
          <ellipse cx={20} cy={16.5} rx={8.2} ry={3.2} strokeWidth={1.15} style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }} />
          <path d="M 20 14.5 Q 14.5 7 10 17 M 20 14.5 Q 25.5 7 30 17" fill="none" strokeWidth={1.55} strokeLinecap="round" style={{ stroke: "var(--color-pigment-3d)" }} />
          <path d="M 20 14.5 Q 17 9 14.5 15.5 M 20 14.5 Q 23 9 25.5 15.5" fill="none" strokeWidth={1} strokeLinecap="round" style={{ stroke: "var(--color-canvas)", opacity: 0.85 }} />
          <circle cx={20} cy={9.2} r={2.2} style={{ fill: "var(--color-accent)" }} />
        </svg>
      );
    case "campfire-coffee":
      return (
        <svg aria-hidden="true" focusable="false" width={38} height={38} viewBox="0 0 40 40" data-plaza-landmark-miniature={id}>
          <ellipse cx={20} cy={33} rx={14} ry={5} style={{ fill: "var(--color-fg)", opacity: 0.14 }} />
          <ellipse cx={20} cy={31} rx={13} ry={5.2} strokeWidth={1.25} style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }} />
          <line x1={20} y1={13} x2={20} y2={31} strokeWidth={2.1} style={{ stroke: "var(--color-fg-2)" }} />
          <path d="M 5.5 19 Q 20 4 34.5 19 Z" strokeWidth={1.25} strokeLinejoin="round" style={{ fill: "var(--color-pigment-draw)", fillOpacity: 0.88, stroke: "var(--color-fg)" }} />
          <path d="M 12.5 19 Q 20 7.5 27.5 19 Z" style={{ fill: "var(--color-card)", opacity: 0.88 }} />
          <circle cx={20} cy={6.8} r={1.8} style={{ fill: "var(--color-warn)" }} />
          <rect x={11} y={24.5} width={5.5} height={5} rx={1.2} strokeWidth={0.95} style={{ fill: "var(--color-canvas)", stroke: "var(--color-fg)" }} />
          <rect x={23.5} y={24} width={6} height={5.5} rx={1.2} strokeWidth={1} style={{ fill: "var(--color-warn)", stroke: "var(--color-fg)" }} />
          <path d="M 25.2 22 Q 26.2 19.5 27.2 22 M 13 22.5 Q 14 20.5 15 22.5" fill="none" strokeWidth={1} style={{ stroke: "var(--color-fg-2)" }} />
        </svg>
      );
    case "fortune-capsule":
      return (
        <svg aria-hidden="true" focusable="false" width={38} height={38} viewBox="0 0 40 40" data-plaza-landmark-miniature={id}>
          <ellipse cx={20} cy={35.5} rx={12} ry={3.5} style={{ fill: "var(--color-fg)", opacity: 0.14 }} />
          <rect x={10.5} y={22} width={19} height={13} rx={3.5} strokeWidth={1.25} style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }} />
          <circle cx={20} cy={14.8} r={9.8} strokeWidth={1.25} style={{ fill: "var(--color-warn)", fillOpacity: 0.28, stroke: "var(--color-warn)" }} />
          <path d="M 13.5 10.5 Q 17 7.5 22 8.5" fill="none" strokeWidth={1.2} strokeLinecap="round" style={{ stroke: "var(--color-canvas)", opacity: 0.85 }} />
          <circle cx={16.2} cy={16.2} r={3.1} style={{ fill: "var(--color-accent)" }} />
          <circle cx={23.8} cy={15.6} r={3.1} style={{ fill: "var(--color-pigment-market)" }} />
          <circle cx={20} cy={11.4} r={2.9} style={{ fill: "var(--color-pigment-3d)" }} />
          <rect x={15.5} y={26} width={9} height={5.2} rx={1.6} style={{ fill: "var(--color-raised)", stroke: "var(--color-line-strong)", strokeWidth: 1 }} />
          <circle cx={20} cy={28.6} r={1.2} style={{ fill: "var(--color-warn)" }} />
        </svg>
      );
    case "interview-conservatory":
      return (
        <svg aria-hidden="true" focusable="false" width={38} height={38} viewBox="0 0 40 40" data-plaza-landmark-miniature={id}>
          <ellipse cx={20} cy={35} rx={15} ry={4} style={{ fill: "var(--color-fg)", opacity: 0.14 }} />
          <path
            d="M 7.5 34 V 18 A 12.5 12.5 0 0 1 32.5 18 V 34 Z"
            strokeWidth={1.35}
            style={{ fill: "var(--color-pigment-market)", fillOpacity: 0.24, stroke: "var(--color-pigment-market)" }}
          />
          <path
            d="M 13.5 34 V 21 A 6.5 6.5 0 0 1 26.5 21 V 34 Z"
            strokeWidth={1.2}
            style={{ fill: "var(--color-card)", stroke: "var(--color-fg-2)" }}
          />
          <ellipse cx={20} cy={31.5} rx={5} ry={1.8} style={{ fill: "var(--color-warn)", opacity: 0.45 }} />
          <line x1={20} y1={5.5} x2={20} y2={14.5} strokeWidth={1.1} style={{ stroke: "var(--color-pigment-market)" }} />
          <line x1={7.5} y1={19.5} x2={32.5} y2={19.5} strokeWidth={1} style={{ stroke: "var(--color-pigment-market)", opacity: 0.65 }} />
          <circle cx={23.6} cy={27.8} r={1.4} style={{ fill: "var(--color-accent)" }} />
          <circle cx={10.2} cy={31.2} r={3.5} style={{ fill: "var(--color-good)", opacity: 0.9 }} />
          <circle cx={29.8} cy={31.2} r={3.5} style={{ fill: "var(--color-good)", opacity: 0.9 }} />
        </svg>
      );
  }
});
