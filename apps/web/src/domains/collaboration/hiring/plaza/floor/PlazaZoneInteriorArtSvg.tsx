/**
 * 구인 광장 캐릭터 보기(studio 모드)의 6대 직군 아틀리에 2.5D 내부 건축·가구·조명 SVG.
 * - 가상 스튜디오 2D 룸과 동급의 공간 밀도(북측 벽 몰딩·채광창·직군 벽화 보드·바닥 마루 결·직조 러그·스탠드 조명·작업대·식물)를
 *   순수 OKLCH 의미 토큰(`var(--color-*)`)만으로 그린다.
 */

import { memo } from "react";

import type { PlazaLightingId, PlazaZoneId } from "../plaza-types";

import type { FloorRect } from "./plaza-floor-world";

export interface PlazaZoneInteriorArtProps {
  readonly zoneId: PlazaZoneId;
  readonly rect: FloorRect;
  readonly pigment: string;
  readonly active: boolean;
  readonly lightingId: PlazaLightingId;
  readonly lampGradId: string;
}

/** 북측 스튜디오 벽면에 붙는 직군별 2.5D 벽화·선반·창문 디테일. */
function NorthWallCraftBoard({
  zoneId,
  rect,
  pigment,
}: {
  readonly zoneId: PlazaZoneId;
  readonly rect: FloorRect;
  readonly pigment: string;
}) {
  const { x, y, w } = rect;
  const cx = x + w * 0.56;
  const wy = y + 4;

  return (
    <g opacity={0.92}>
      {/* 북측 3D 벽 띠 + 하단 우드 몰딩 */}
      <rect
        x={x + 2}
        y={y + 2}
        width={w - 4}
        height={24}
        rx={7}
        style={{ fill: "var(--color-raised)", stroke: "var(--color-line-strong)", strokeWidth: 1 }}
      />
      <rect
        x={x + 4}
        y={y + 21}
        width={w - 8}
        height={4}
        rx={1.5}
        style={{ fill: pigment, opacity: 0.42 }}
      />
      {/* 좌측 아틀리에 2연 채광창 */}
      <rect
        x={x + w * 0.16}
        y={wy + 2}
        width={34}
        height={13}
        rx={2.5}
        strokeWidth={1}
        style={{ fill: "var(--color-canvas)", stroke: "var(--color-line-strong)", opacity: 0.88 }}
      />
      <line x1={x + w * 0.16 + 17} y1={wy + 2} x2={x + w * 0.16 + 17} y2={wy + 15} strokeWidth={0.9} style={{ stroke: "var(--color-line-strong)" }} />

      {/* 우측 직군 특화 벽면 보드 */}
      {zoneId === "story-directing" ? (
        <g transform={`translate(${cx}, ${wy + 1})`}>
          <rect x={0} y={0} width={54} height={15} rx={2.5} strokeWidth={1} style={{ fill: "var(--color-card)", stroke: pigment }} />
          {[4, 17, 30, 42].map((dx) => (
            <rect key={dx} x={dx} y={3} width={9} height={9} rx={1} style={{ fill: "var(--color-canvas)", stroke: "var(--color-line-strong)", strokeWidth: 0.7 }} />
          ))}
        </g>
      ) : zoneId === "character-art" ? (
        <g transform={`translate(${cx}, ${wy + 1})`}>
          <rect x={0} y={0} width={22} height={15} rx={2} strokeWidth={1} style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }} />
          <circle cx={11} cy={6.5} r={3} fill="none" strokeWidth={1} style={{ stroke: pigment }} />
          <rect x={27} y={0} width={26} height={15} rx={2} strokeWidth={1} style={{ fill: "var(--color-card)", stroke: pigment }} />
          <path d="M 31 11 Q 40 3 49 11" fill="none" strokeWidth={1.2} style={{ stroke: pigment }} />
        </g>
      ) : zoneId === "coloring-vfx" ? (
        <g transform={`translate(${cx}, ${wy + 2})`}>
          {["var(--color-pigment-draw)", "var(--color-warn)", "var(--color-pigment-market)", "var(--color-pigment-3d)", "var(--color-accent)"].map((fill, idx) => (
            <rect key={fill} x={idx * 11} y={0} width={9} height={13} rx={2} style={{ fill, opacity: 0.85, stroke: "var(--color-canvas)", strokeWidth: 0.7 }} />
          ))}
        </g>
      ) : zoneId === "bg3d-rigging" ? (
        <g transform={`translate(${cx}, ${wy + 1})`}>
          <rect x={0} y={0} width={54} height={15} rx={2.5} strokeWidth={1} style={{ fill: "var(--color-panel)", stroke: pigment }} />
          <polygon points="14,3 22,7 14,11 6,7" fill="none" strokeWidth={1} style={{ stroke: pigment }} />
          <polygon points="38,3 47,7.5 38,12 29,7.5" fill="none" strokeWidth={1} style={{ stroke: "var(--color-cool)" }} />
        </g>
      ) : zoneId === "lettering-global" ? (
        <g transform={`translate(${cx}, ${wy + 1})`}>
          {[0, 1, 2, 3, 4, 5, 6].map((slat) => (
            <rect key={slat} x={slat * 7.5} y={1} width={4.5} height={14} rx={1} style={{ fill: "var(--color-warn)", opacity: 0.45 }} />
          ))}
          <ellipse cx={26} cy={8} rx={12} ry={5.5} strokeWidth={1.1} style={{ fill: "var(--color-card)", stroke: pigment }} />
        </g>
      ) : (
        <g transform={`translate(${cx}, ${wy + 1})`}>
          <rect x={0} y={0} width={56} height={15} rx={2.5} strokeWidth={1} style={{ fill: "var(--color-card)", stroke: pigment }} />
          <rect x={5} y={3.5} width={13} height={8} rx={1.5} style={{ fill: pigment, opacity: 0.75 }} />
          <rect x={21} y={3.5} width={13} height={8} rx={1.5} style={{ fill: "var(--color-warn)", opacity: 0.72 }} />
          <rect x={37} y={3.5} width={14} height={8} rx={1.5} style={{ fill: "var(--color-good)", opacity: 0.72 }} />
        </g>
      )}
    </g>
  );
}

/** 우하단 직군별 2.5D 전문 작업대 + 좌측 서가·스탠드 조명 + 식물. */
function ZoneFurnitureCluster({
  zoneId,
  rect,
  pigment,
  lightingId,
  lampGradId,
}: {
  readonly zoneId: PlazaZoneId;
  readonly rect: FloorRect;
  readonly pigment: string;
  readonly lightingId: PlazaLightingId;
  readonly lampGradId: string;
}) {
  const rx = rect.x + rect.w - 94;
  const ry = rect.y + rect.h - 66;
  const lx = rect.x + 14;
  const ly = rect.y + rect.h - 54;
  const warmLamp = lightingId === "night" || lightingId === "golden";

  return (
    <g data-plaza-zone-furniture={zoneId}>
      {/* 좌하단 원목 화분 + 플로어 램프 */}
      <g transform={`translate(${lx}, ${ly})`} opacity={0.92}>
        {warmLamp ? <circle cx={42} cy={12} r={34} fill={`url(#${lampGradId})`} /> : null}
        <ellipse cx={15} cy={34} rx={11} ry={4.5} style={{ fill: "var(--color-fg)", opacity: 0.16 }} />
        <path
          d="M 7 23 L 23 23 L 20.5 34.5 L 9.5 34.5 Z"
          strokeWidth={1.1}
          style={{ fill: "var(--color-warn)", stroke: "var(--color-line-strong)" }}
        />
        <circle cx={10.5} cy={17.5} r={6.8} style={{ fill: "var(--color-pigment-market)", opacity: 0.85 }} />
        <circle cx={19.5} cy={17.5} r={6.2} style={{ fill: "var(--color-good)", opacity: 0.8 }} />
        <circle cx={15} cy={12.5} r={6.8} style={{ fill: "var(--color-pigment-market)", opacity: 0.92 }} />

        {/* 아틀리에 플로어 스탠드 램프 */}
        <ellipse cx={42} cy={34} rx={6.5} ry={2.6} style={{ fill: "var(--color-line-strong)", opacity: 0.7 }} />
        <line x1={42} y1={14} x2={42} y2={34} strokeWidth={1.8} style={{ stroke: "var(--color-fg-2)" }} />
        <path
          d="M 35 16 L 38 7 L 46 7 L 49 16 Z"
          strokeWidth={1.1}
          style={{ fill: warmLamp ? "var(--color-warn)" : "var(--color-card)", stroke: "var(--color-fg-2)" }}
        />
      </g>

      {/* 우하단 2.5D 전문 작업대 + 의자 실루엣 */}
      <g transform={`translate(${rx}, ${ry})`} opacity={0.95}>
        <rect x={2} y={13} width={78} height={44} rx={9} style={{ fill: "var(--color-fg)", opacity: 0.14 }} />
        <rect
          x={0}
          y={10}
          width={78}
          height={44}
          rx={8}
          strokeWidth={1.25}
          style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }}
        />
        <rect x={3} y={13} width={72} height={8} rx={3} style={{ fill: pigment, opacity: 0.28 }} />

        {zoneId === "story-directing" ? (
          <>
            <rect x={8} y={24} width={25} height={22} rx={2.5} strokeWidth={1.1} style={{ fill: "var(--color-canvas)", stroke: pigment }} />
            <line x1={8} y1={35} x2={33} y2={35} strokeWidth={0.9} style={{ stroke: "var(--color-line-strong)" }} />
            <line x1={20.5} y1={24} x2={20.5} y2={46} strokeWidth={0.9} style={{ stroke: "var(--color-line-strong)" }} />
            <rect x={39} y={24} width={31} height={22} rx={3} strokeWidth={1} style={{ fill: "var(--color-panel)", stroke: "var(--color-line-strong)" }} />
            <line x1={44} y1={30} x2={64} y2={30} strokeWidth={1.5} style={{ stroke: pigment }} />
            <line x1={44} y1={35.5} x2={60} y2={35.5} strokeWidth={1.1} style={{ stroke: "var(--color-fg-3)" }} />
            <line x1={44} y1={40.5} x2={56} y2={40.5} strokeWidth={1.1} style={{ stroke: "var(--color-fg-3)" }} />
          </>
        ) : zoneId === "character-art" ? (
          <>
            <rect x={7} y={23} width={28} height={21} rx={2.5} strokeWidth={1.15} style={{ fill: "var(--color-canvas)", stroke: "var(--color-fg-2)" }} />
            <path d="M 12 39 Q 21 26 30 37" fill="none" strokeWidth={1.6} style={{ stroke: pigment }} />
            <rect x={40} y={23} width={24} height={21} rx={2.5} strokeWidth={1.15} style={{ fill: "var(--color-canvas)", stroke: "var(--color-fg-2)" }} />
            <circle cx={52} cy={33} r={5.5} fill="none" strokeWidth={1.25} style={{ stroke: pigment }} />
            <line x1={68} y1={25} x2={72} y2={43} strokeWidth={2.2} strokeLinecap="round" style={{ stroke: pigment }} />
          </>
        ) : zoneId === "coloring-vfx" ? (
          <>
            <ellipse cx={23} cy={35} rx={14} ry={10} strokeWidth={1.15} style={{ fill: "var(--color-canvas)", stroke: "var(--color-line-strong)" }} />
            <circle cx={16.5} cy={33} r={2.8} style={{ fill: "var(--color-pigment-draw)" }} />
            <circle cx={23} cy={29.5} r={2.8} style={{ fill: "var(--color-warn)" }} />
            <circle cx={29.5} cy={33} r={2.8} style={{ fill: "var(--color-pigment-3d)" }} />
            <circle cx={24.5} cy={39.5} r={2.8} style={{ fill: "var(--color-pigment-market)" }} />
            <rect x={43} y={24} width={27} height={21} rx={3} strokeWidth={1.15} style={{ fill: pigment, fillOpacity: 0.24, stroke: pigment }} />
            <rect x={48} y={28.5} width={17} height={12} rx={2} style={{ fill: "var(--color-canvas)" }} />
          </>
        ) : zoneId === "bg3d-rigging" ? (
          <>
            <ellipse cx={24} cy={37} rx={16} ry={8} strokeWidth={1.2} strokeDasharray="3 2" style={{ fill: pigment, fillOpacity: 0.18, stroke: pigment }} />
            <polygon points="24,21 34,26.5 24,32 14,26.5" strokeWidth={1.15} style={{ fill: "var(--color-canvas)", stroke: pigment }} />
            <polygon points="14,26.5 24,32 24,41 14,35.5" strokeWidth={1} style={{ fill: pigment, fillOpacity: 0.28, stroke: pigment }} />
            <polygon points="34,26.5 24,32 24,41 34,35.5" strokeWidth={1} style={{ fill: pigment, fillOpacity: 0.48, stroke: pigment }} />
            <rect x={45} y={24} width={25} height={20} rx={2.5} strokeWidth={1.1} style={{ fill: "var(--color-panel)", stroke: "var(--color-line-strong)" }} />
            <path d="M 49 39 L 57.5 28.5 L 66 39 Z" fill="none" strokeWidth={1.2} style={{ stroke: pigment }} />
          </>
        ) : zoneId === "lettering-global" ? (
          <>
            <rect x={8} y={26} width={26} height={16} rx={7.5} strokeWidth={1.25} style={{ fill: "var(--color-canvas)", stroke: pigment }} />
            <line x1={13.5} y1={32} x2={28.5} y2={32} strokeWidth={1.5} style={{ stroke: "var(--color-fg-2)" }} />
            <line x1={15.5} y1={36.5} x2={25.5} y2={36.5} strokeWidth={1.1} style={{ stroke: "var(--color-fg-3)" }} />
            {[0, 1, 2, 3, 4].map((bar) => {
              const h = [8, 15, 19, 12, 9][bar] ?? 10;
              return (
                <rect
                  key={bar}
                  x={41 + bar * 6}
                  y={44 - h}
                  width={4}
                  height={h}
                  rx={1.6}
                  style={{ fill: pigment, opacity: 0.85 }}
                />
              );
            })}
          </>
        ) : (
          <>
            <rect x={8} y={24} width={28} height={21} rx={2.5} strokeWidth={1.15} style={{ fill: "var(--color-canvas)", stroke: "var(--color-line-strong)" }} />
            <rect x={11.5} y={27.5} width={6.5} height={6} rx={1} style={{ fill: pigment }} />
            <rect x={20} y={27.5} width={6.5} height={9.5} rx={1} style={{ fill: "var(--color-warn)" }} />
            <rect x={28.5} y={27.5} width={4.5} height={12.5} rx={1} style={{ fill: "var(--color-cool)" }} />
            <rect x={42} y={24} width={28} height={21} rx={2.5} strokeWidth={1.15} style={{ fill: "var(--color-panel)", stroke: pigment }} />
            <polygon points="52,29.5 62,34.5 52,39.5" style={{ fill: pigment }} />
          </>
        )}
      </g>
    </g>
  );
}

export const PlazaZoneInteriorArtSvg = memo(function PlazaZoneInteriorArtSvg({
  zoneId,
  rect,
  pigment,
  active,
  lightingId,
  lampGradId,
}: PlazaZoneInteriorArtProps) {
  const { x, y, w, h } = rect;
  const rugX = x + 18;
  const rugY = y + 66;
  const rugW = w - 36;
  const rugH = h - 82;
  const plankCount = Math.max(3, Math.floor((h - 40) / 36));
  const doorOnBottom = y < 320;
  const doorY = doorOnBottom ? y + h - 8 : y + 22;

  return (
    <g data-plaza-arch-zone={zoneId} data-active={active ? "true" : undefined}>
      {/* 바닥 원목 마루 결(은은한 수평선) */}
      <g opacity={0.22}>
        {Array.from({ length: plankCount }, (_, idx) => {
          const py = y + 38 + idx * 36;
          return (
            <line
              key={py}
              x1={x + 6}
              y1={py}
              x2={x + w - 6}
              y2={py}
              strokeWidth={0.9}
              vectorEffect="non-scaling-stroke"
              style={{ stroke: "var(--color-line-strong)" }}
            />
          );
        })}
      </g>

      {/* 도메인 안료 건축 바닥 매트 + 직조 러그 이중 테두리 */}
      <rect
        x={x + 6}
        y={y + 26}
        width={w - 12}
        height={h - 32}
        rx={12}
        style={{ fill: pigment, opacity: active ? 0.14 : 0.075 }}
      />
      <rect
        x={rugX}
        y={rugY}
        width={rugW}
        height={rugH}
        rx={12}
        strokeWidth={active ? 1.8 : 1.15}
        vectorEffect="non-scaling-stroke"
        style={{ fill: "var(--color-card)", fillOpacity: active ? 0.24 : 0.16, stroke: pigment, strokeOpacity: active ? 0.72 : 0.36 }}
      />
      <rect
        x={rugX + 6}
        y={rugY + 6}
        width={Math.max(12, rugW - 12)}
        height={Math.max(12, rugH - 12)}
        rx={8}
        fill="none"
        strokeWidth={1}
        strokeDasharray="5 4"
        vectorEffect="non-scaling-stroke"
        style={{ stroke: pigment, opacity: active ? 0.55 : 0.26 }}
      />

      {/* 중앙 산책로와 맞닿는 출입구 문턱 매트 */}
      <rect
        x={x + w / 2 - 26}
        y={doorY}
        width={52}
        height={8}
        rx={3}
        strokeWidth={1}
        style={{ fill: "var(--color-raised)", stroke: pigment, opacity: 0.85 }}
      />

      <NorthWallCraftBoard zoneId={zoneId} rect={rect} pigment={pigment} />
      <ZoneFurnitureCluster
        zoneId={zoneId}
        rect={rect}
        pigment={pigment}
        lightingId={lightingId}
        lampGradId={lampGradId}
      />
    </g>
  );
});
