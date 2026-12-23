/**
 * 구인 광장 4대 명소의 2.5D 건축 미니어처 SVG.
 * - 순수 OKLCH 의미 토큰(`var(--color-*)`)만 사용하며 `<img>`나 원시 색상을 쓰지 않는다.
 * - 명소 충돌 박스(80×64 / 44×44) 안의 42×42 영역에 맞춘다.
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
        <svg aria-hidden="true" focusable="false" width={36} height={36} viewBox="0 0 40 40" data-plaza-landmark-miniature={id}>
          <ellipse cx={20} cy={30} rx={15} ry={6.5} strokeWidth={1.3} style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }} />
          <ellipse cx={20} cy={29} rx={11.5} ry={4.5} style={{ fill: "var(--color-pigment-3d)", opacity: 0.35 }} />
          <rect x={17} y={17} width={6} height={11} rx={2} strokeWidth={1.1} style={{ fill: "var(--color-raised)", stroke: "var(--color-line-strong)" }} />
          <ellipse cx={20} cy={17} rx={7.5} ry={3} strokeWidth={1.1} style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }} />
          <path d="M 20 15 Q 15 8 11 16 M 20 15 Q 25 8 29 16" fill="none" strokeWidth={1.5} strokeLinecap="round" style={{ stroke: "var(--color-pigment-3d)" }} />
          <circle cx={20} cy={10} r={2} style={{ fill: "var(--color-accent)" }} />
        </svg>
      );
    case "campfire-coffee":
      return (
        <svg aria-hidden="true" focusable="false" width={36} height={36} viewBox="0 0 40 40" data-plaza-landmark-miniature={id}>
          <ellipse cx={20} cy={31} rx={12} ry={5} strokeWidth={1.2} style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }} />
          <line x1={20} y1={14} x2={20} y2={31} strokeWidth={2} style={{ stroke: "var(--color-fg-2)" }} />
          <path d="M 6 19 Q 20 5 34 19 Z" strokeWidth={1.2} strokeLinejoin="round" style={{ fill: "var(--color-pigment-draw)", fillOpacity: 0.85, stroke: "var(--color-fg)" }} />
          <path d="M 13 19 Q 20 8 27 19 Z" style={{ fill: "var(--color-card)", opacity: 0.82 }} />
          <rect x={23} y={24} width={6} height={5} rx={1.2} strokeWidth={1} style={{ fill: "var(--color-warn)", stroke: "var(--color-fg)" }} />
          <path d="M 25 22 Q 26 19.5 27 22" fill="none" strokeWidth={1.1} style={{ stroke: "var(--color-fg-2)" }} />
        </svg>
      );
    case "fortune-capsule":
      return (
        <svg aria-hidden="true" focusable="false" width={36} height={36} viewBox="0 0 40 40" data-plaza-landmark-miniature={id}>
          <rect x={11} y={22} width={18} height={13} rx={3} strokeWidth={1.2} style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }} />
          <circle cx={20} cy={15} r={9.5} strokeWidth={1.2} style={{ fill: "var(--color-warn)", fillOpacity: 0.24, stroke: "var(--color-warn)" }} />
          <circle cx={16.5} cy={16} r={3} style={{ fill: "var(--color-accent)" }} />
          <circle cx={23.5} cy={15.5} r={3} style={{ fill: "var(--color-pigment-market)" }} />
          <circle cx={20} cy={11.5} r={2.8} style={{ fill: "var(--color-pigment-3d)" }} />
          <rect x={16} y={26} width={8} height={5} rx={1.5} style={{ fill: "var(--color-raised)", stroke: "var(--color-line-strong)", strokeWidth: 1 }} />
        </svg>
      );
    case "interview-conservatory":
      return (
        <svg aria-hidden="true" focusable="false" width={36} height={36} viewBox="0 0 40 40" data-plaza-landmark-miniature={id}>
          <path
            d="M 8 34 V 18 A 12 12 0 0 1 32 18 V 34 Z"
            strokeWidth={1.3}
            style={{ fill: "var(--color-pigment-market)", fillOpacity: 0.2, stroke: "var(--color-pigment-market)" }}
          />
          <path
            d="M 14 34 V 21 A 6 6 0 0 1 26 21 V 34 Z"
            strokeWidth={1.2}
            style={{ fill: "var(--color-card)", stroke: "var(--color-fg-2)" }}
          />
          <line x1={20} y1={6} x2={20} y2={15} strokeWidth={1} style={{ stroke: "var(--color-pigment-market)" }} />
          <line x1={8} y1={20} x2={32} y2={20} strokeWidth={1} style={{ stroke: "var(--color-pigment-market)", opacity: 0.6 }} />
          <circle cx={23.5} cy={28} r={1.3} style={{ fill: "var(--color-accent)" }} />
          <circle cx={10.5} cy={31} r={3.2} style={{ fill: "var(--color-good)", opacity: 0.85 }} />
          <circle cx={29.5} cy={31} r={3.2} style={{ fill: "var(--color-good)", opacity: 0.85 }} />
        </svg>
      );
  }
});
