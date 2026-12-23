/**
 * 구인 광장 캐릭터 보기(studio 모드)의 2.5D 건축·작업대·조경·채광 세트 드레싱 SVG 레이어.
 * - 순수 OKLCH 의미 토큰(`var(--color-*)`)만 사용하며 원시 색상·이미지 태그·금지 애니메이션을 쓰지 않는다.
 * - 모든 장식은 pointer-events-none / aria-hidden="true" 배경으로 그려 자리·명소·간판 조작을 방해하지 않는다.
 */

import { memo, useId } from "react";

import { PLAZA_ZONE_PIGMENT } from "../plaza-guild-icons";
import type { PlazaLightingId, PlazaZoneId } from "../plaza-types";

import { FLOOR_GUTTER, FLOOR_OUTER, defaultStart } from "./plaza-floor-world";
import type { FloorRect, FloorWorld } from "./plaza-floor-world";

export interface PlazaArchitectureSeatPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly zone: PlazaZoneId;
}

export interface PlazaZoneArchitectureSvgProps {
  readonly world: FloorWorld;
  readonly scale: number;
  readonly activeZone: PlazaZoneId | null;
  readonly lightingId: PlazaLightingId;
  readonly seats?: readonly PlazaArchitectureSeatPoint[];
}

function ZoneWorkstationFurniture({
  zoneId,
  rect,
  pigment,
}: {
  readonly zoneId: PlazaZoneId;
  readonly rect: FloorRect;
  readonly pigment: string;
}) {
  const rx = rect.x + rect.w - 88;
  const ry = rect.y + rect.h - 62;
  const lx = rect.x + 14;
  const ly = rect.y + rect.h - 46;

  return (
    <g data-plaza-zone-furniture={zoneId}>
      {/* 좌하단 아틀리에 화분 */}
      <g transform={`translate(${lx}, ${ly})`} opacity={0.85}>
        <ellipse cx={16} cy={28} rx={11} ry={4.5} style={{ fill: "var(--color-line-strong)", opacity: 0.35 }} />
        <path
          d="M 8 18 L 24 18 L 21.5 29 L 10.5 29 Z"
          strokeWidth={1.1}
          style={{ fill: "var(--color-warn)", stroke: "var(--color-line-strong)" }}
        />
        <circle cx={12} cy={13} r={6.5} style={{ fill: "var(--color-pigment-market)", opacity: 0.78 }} />
        <circle cx={20} cy={13} r={6} style={{ fill: "var(--color-good)", opacity: 0.72 }} />
        <circle cx={16} cy={8.5} r={6.5} style={{ fill: "var(--color-pigment-market)", opacity: 0.88 }} />
      </g>

      {/* 우하단 직군별 2.5D 전문 작업대 */}
      <g transform={`translate(${rx}, ${ry})`} opacity={0.9}>
        <rect
          x={0}
          y={10}
          width={74}
          height={42}
          rx={8}
          strokeWidth={1.2}
          style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }}
        />
        <rect x={3} y={13} width={68} height={8} rx={3} style={{ fill: pigment, opacity: 0.22 }} />

        {zoneId === "story-directing" ? (
          <>
            {/* 4컷 콘티 라이트박스 & 원고 핀보드 */}
            <rect x={8} y={24} width={24} height={20} rx={2} strokeWidth={1} style={{ fill: "var(--color-canvas)", stroke: pigment }} />
            <line x1={8} y1={34} x2={32} y2={34} strokeWidth={0.9} style={{ stroke: "var(--color-line-strong)" }} />
            <line x1={20} y1={24} x2={20} y2={44} strokeWidth={0.9} style={{ stroke: "var(--color-line-strong)" }} />
            <rect x={38} y={24} width={28} height={20} rx={3} strokeWidth={1} style={{ fill: "var(--color-panel)", stroke: "var(--color-line-strong)" }} />
            <line x1={43} y1={30} x2={61} y2={30} strokeWidth={1.4} style={{ stroke: pigment }} />
            <line x1={43} y1={35} x2={57} y2={35} strokeWidth={1} style={{ stroke: "var(--color-fg-3)" }} />
            <line x1={43} y1={39} x2={54} y2={39} strokeWidth={1} style={{ stroke: "var(--color-fg-3)" }} />
          </>
        ) : zoneId === "character-art" ? (
          <>
            {/* 듀얼 신티크 펜 디스플레이 & 잉크 스탠드 */}
            <rect x={7} y={23} width={27} height={19} rx={2.5} strokeWidth={1.1} style={{ fill: "var(--color-canvas)", stroke: "var(--color-fg-2)" }} />
            <path d="M 12 37 Q 20 26 29 35" fill="none" strokeWidth={1.5} style={{ stroke: pigment }} />
            <rect x={39} y={23} width={22} height={19} rx={2.5} strokeWidth={1.1} style={{ fill: "var(--color-canvas)", stroke: "var(--color-fg-2)" }} />
            <circle cx={50} cy={32} r={5} fill="none" strokeWidth={1.2} style={{ stroke: pigment }} />
            <line x1={65} y1={25} x2={69} y2={41} strokeWidth={2} strokeLinecap="round" style={{ stroke: pigment }} />
          </>
        ) : zoneId === "coloring-vfx" ? (
          <>
            {/* 컬러 팔레트 이젤 & 조명 소프트박스 */}
            <ellipse cx={22} cy={34} rx={13} ry={9.5} strokeWidth={1.1} style={{ fill: "var(--color-canvas)", stroke: "var(--color-line-strong)" }} />
            <circle cx={16} cy={32} r={2.5} style={{ fill: "var(--color-pigment-draw)" }} />
            <circle cx={22} cy={29} r={2.5} style={{ fill: "var(--color-warn)" }} />
            <circle cx={28} cy={32} r={2.5} style={{ fill: "var(--color-pigment-3d)" }} />
            <circle cx={24} cy={38} r={2.5} style={{ fill: "var(--color-pigment-market)" }} />
            <rect x={42} y={24} width={24} height={19} rx={3} strokeWidth={1.1} style={{ fill: pigment, opacity: 0.2, stroke: pigment }} />
            <rect x={47} y={28} width={14} height={11} rx={2} style={{ fill: "var(--color-canvas)" }} />
          </>
        ) : zoneId === "bg3d-rigging" ? (
          <>
            {/* 3D 홀로그램 턴테이블 & 아이소메트릭 큐브 */}
            <ellipse cx={23} cy={36} rx={15} ry={7.5} strokeWidth={1.2} strokeDasharray="3 2" style={{ fill: pigment, fillOpacity: 0.14, stroke: pigment }} />
            <polygon points="23,21 32,26 23,31 14,26" strokeWidth={1.1} style={{ fill: "var(--color-canvas)", stroke: pigment }} />
            <polygon points="14,26 23,31 23,39 14,34" strokeWidth={1} style={{ fill: pigment, fillOpacity: 0.25, stroke: pigment }} />
            <polygon points="32,26 23,31 23,39 32,34" strokeWidth={1} style={{ fill: pigment, fillOpacity: 0.42, stroke: pigment }} />
            <rect x={44} y={24} width={22} height={18} rx={2} strokeWidth={1.1} style={{ fill: "var(--color-panel)", stroke: "var(--color-line-strong)" }} />
            <path d="M 48 37 L 55 28 L 62 37 Z" fill="none" strokeWidth={1.1} style={{ stroke: pigment }} />
          </>
        ) : zoneId === "lettering-global" ? (
          <>
            {/* 식자 말풍선 & 폴리 오디오 파형 콘솔 */}
            <rect x={8} y={25} width={24} height={15} rx={7} strokeWidth={1.2} style={{ fill: "var(--color-canvas)", stroke: pigment }} />
            <line x1={13} y1={31} x2={27} y2={31} strokeWidth={1.4} style={{ stroke: "var(--color-fg-2)" }} />
            <line x1={15} y1={35} x2={24} y2={35} strokeWidth={1.1} style={{ stroke: "var(--color-fg-3)" }} />
            {[0, 1, 2, 3, 4].map((bar) => {
              const h = [7, 13, 17, 11, 8][bar] ?? 10;
              return (
                <rect
                  key={bar}
                  x={40 + bar * 5.5}
                  y={42 - h}
                  width={3.5}
                  height={h}
                  rx={1.5}
                  style={{ fill: pigment, opacity: 0.78 }}
                />
              );
            })}
          </>
        ) : (
          <>
            {/* 연재 일정 보드 & 시사회 스크린 */}
            <rect x={8} y={24} width={26} height={19} rx={2.5} strokeWidth={1.1} style={{ fill: "var(--color-canvas)", stroke: "var(--color-line-strong)" }} />
            <rect x={11} y={27} width={6} height={5} rx={1} style={{ fill: pigment }} />
            <rect x={19} y={27} width={6} height={8} rx={1} style={{ fill: "var(--color-warn)" }} />
            <rect x={27} y={27} width={4} height={11} rx={1} style={{ fill: "var(--color-cool)" }} />
            <rect x={40} y={24} width={26} height={19} rx={2.5} strokeWidth={1.1} style={{ fill: "var(--color-panel)", stroke: pigment }} />
            <polygon points="50,29 58,33.5 50,38" style={{ fill: pigment }} />
          </>
        )}
      </g>
    </g>
  );
}

export const PlazaZoneArchitectureSvg = memo(function PlazaZoneArchitectureSvg({
  world,
  scale,
  activeZone,
  lightingId,
  seats = [],
}: PlazaZoneArchitectureSvgProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const center = defaultStart(world);
  const beamColor =
    lightingId === "golden"
      ? "var(--color-warn)"
      : lightingId === "night"
        ? "var(--color-cool)"
        : "var(--color-card)";
  const beamOpacity = lightingId === "golden" ? 0.24 : lightingId === "night" ? 0.14 : 0.3;

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-plaza-architecture="true"
      data-plaza-lighting={lightingId}
      className="pointer-events-none absolute left-0 top-0"
      width={world.width * scale}
      height={world.height * scale}
      viewBox={`0 0 ${world.width} ${world.height}`}
    >
      <defs>
        <linearGradient id={`${uid}-beam`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor={beamColor} stopOpacity={beamOpacity} />
          <stop offset="100%" stopColor={beamColor} stopOpacity={0} />
        </linearGradient>
        <radialGradient id={`${uid}-lamp`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-warn)" stopOpacity={lightingId === "night" ? 0.24 : 0.12} />
          <stop offset="100%" stopColor="var(--color-warn)" stopOpacity={0} />
        </radialGradient>
        <radialGradient id={`${uid}-courtyard`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-accent)" stopOpacity={0.14} />
          <stop offset="100%" stopColor="var(--color-accent)" stopOpacity={0} />
        </radialGradient>
      </defs>

      {/* 중앙 산책로 석재 포장 띠 */}
      <g opacity={0.55}>
        <rect
          x={FLOOR_OUTER}
          y={center.y - FLOOR_GUTTER / 2}
          width={world.width - FLOOR_OUTER * 2}
          height={FLOOR_GUTTER}
          rx={6}
          style={{ fill: "var(--color-raised)" }}
        />
        <rect
          x={center.x - FLOOR_GUTTER / 2}
          y={FLOOR_OUTER}
          width={FLOOR_GUTTER}
          height={world.height - FLOOR_OUTER * 2}
          rx={6}
          style={{ fill: "var(--color-raised)" }}
        />
      </g>

      {/* 6개 직군 파빌리온: 도메인 안료 카펫 인레이 · 북측 채광창 · 볼류메트릭 빛줄기 · 2.5D 작업대 가구 */}
      {world.zones.map((zone) => {
        const pigment = PLAZA_ZONE_PIGMENT[zone.id];
        const active = zone.id === activeZone;
        const { x, y, w, h } = zone.rect;
        const padX = 12;
        const headerH = 16;
        return (
          <g key={zone.id} data-plaza-arch-zone={zone.id} data-active={active ? "true" : undefined}>
            {/* 도메인 안료 건축 바닥 매트 */}
            <rect
              x={x + 6}
              y={y + 6}
              width={w - 12}
              height={h - 12}
              rx={12}
              style={{ fill: pigment, opacity: active ? 0.13 : 0.065 }}
            />
            {/* 안쪽 아틀리에 러그 테두리 */}
            <rect
              x={x + padX}
              y={y + 56}
              width={w - padX * 2}
              height={h - 68}
              rx={10}
              fill="none"
              strokeWidth={active ? 1.6 : 1}
              strokeDasharray={active ? undefined : "6 4"}
              vectorEffect="non-scaling-stroke"
              style={{ stroke: pigment, opacity: active ? 0.6 : 0.28 }}
            />
            {/* 북측 스튜디오 벽 띠 & 창문 3창 */}
            <rect
              x={x + 2}
              y={y + 2}
              width={w - 4}
              height={headerH}
              rx={6}
              style={{ fill: pigment, opacity: active ? 0.26 : 0.14 }}
            />
            {[0.26, 0.52, 0.78].map((ratio) => (
              <rect
                key={ratio}
                x={x + w * ratio - 18}
                y={y + 5}
                width={36}
                height={7}
                rx={2.5}
                style={{ fill: "var(--color-canvas)", opacity: 0.72 }}
              />
            ))}
            {/* 북측 창문에서 내려오는 대각선 볼류메트릭 채광 */}
            <polygon
              points={`${x + 28},${y + headerH} ${x + Math.min(w - 40, 150)},${y + headerH} ${x + Math.min(w - 16, 194)},${y + Math.min(h - 18, 172)} ${x + 52},${y + Math.min(h - 18, 172)}`}
              fill={`url(#${uid}-beam)`}
            />
            {lightingId === "night" ? (
              <circle cx={x + w - 50} cy={y + h - 38} r={66} fill={`url(#${uid}-lamp)`} />
            ) : null}
            <ZoneWorkstationFurniture zoneId={zone.id} rect={zone.rect} pigment={pigment} />
          </g>
        );
      })}

      {/* 중앙 교차점 석재 나침반 메달리온 */}
      <g data-plaza-central-medallion="true">
        <circle cx={center.x} cy={center.y} r={54} fill={`url(#${uid}-courtyard)`} />
        <circle
          cx={center.x}
          cy={center.y}
          r={28}
          strokeWidth={1.4}
          style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)", opacity: 0.9 }}
        />
        <circle
          cx={center.x}
          cy={center.y}
          r={21}
          fill="none"
          strokeWidth={1}
          strokeDasharray="3 3"
          style={{ stroke: "var(--color-accent)", opacity: 0.65 }}
        />
        <polygon
          points={`${center.x},${center.y - 12} ${center.x + 4},${center.y} ${center.x},${center.y + 12} ${center.x - 4},${center.y}`}
          style={{ fill: "var(--color-accent)", opacity: 0.48 }}
        />
        <polygon
          points={`${center.x - 12},${center.y} ${center.x},${center.y - 4} ${center.x + 12},${center.y} ${center.x},${center.y + 4}`}
          style={{ fill: "var(--color-pigment-3d)", opacity: 0.45 }}
        />
      </g>

      {/* 착석한 크리에이터 아래 개인 드로잉 워크스테이션 */}
      {seats.map((seat) => {
        const pigment = PLAZA_ZONE_PIGMENT[seat.zone];
        return (
          <g key={`desk-${seat.id}`} data-plaza-seat-desk={seat.id} opacity={0.86}>
            <rect
              x={seat.x - 24}
              y={seat.y + 11}
              width={48}
              height={16}
              rx={5}
              strokeWidth={1}
              style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }}
            />
            <rect
              x={seat.x - 12}
              y={seat.y + 14}
              width={24}
              height={9}
              rx={2}
              style={{ fill: pigment, opacity: 0.34 }}
            />
          </g>
        );
      })}

      {/* 채광 분위기 전체 틴트(낮은 불투명도, 고대비·강제색상에서 무시 가능) */}
      {lightingId === "golden" ? (
        <rect
          x={0}
          y={0}
          width={world.width}
          height={world.height}
          style={{ fill: "var(--color-warn)", opacity: 0.08 }}
        />
      ) : lightingId === "night" ? (
        <rect
          x={0}
          y={0}
          width={world.width}
          height={world.height}
          style={{ fill: "var(--color-fg)", opacity: 0.06 }}
        />
      ) : null}
    </svg>
  );
});
