/**
 * 구인 광장 캐릭터 보기(studio 모드)의 2.5D 건축·산책로·채광·작업대 세트 드레싱 SVG 레이어.
 * - 순수 OKLCH 의미 토큰(`var(--color-*)`)만 사용하며 원시 색상·이미지 태그·금지 애니메이션을 쓰지 않는다.
 * - 6개 직군 방 내부 가구와 북측 벽화는 `PlazaZoneInteriorArtSvg`에 위임해 800줄 이하 모듈 경계를 유지한다.
 */

import { memo, useId } from "react";

import { PLAZA_ZONE_PIGMENT } from "../plaza-guild-icons";
import type { PlazaLightingId, PlazaZoneId } from "../plaza-types";

import { PlazaZoneInteriorArtSvg } from "./PlazaZoneInteriorArtSvg";
import { FLOOR_GUTTER, FLOOR_OUTER, defaultStart } from "./plaza-floor-world";
import type { FloorWorld } from "./plaza-floor-world";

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
  const beamOpacity = lightingId === "golden" ? 0.28 : lightingId === "night" ? 0.14 : 0.3;
  const lampGradId = `${uid}-lamp`;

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
        <radialGradient id={lampGradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-warn)" stopOpacity={lightingId === "night" ? 0.34 : 0.18} />
          <stop offset="100%" stopColor="var(--color-warn)" stopOpacity={0} />
        </radialGradient>
        <radialGradient id={`${uid}-courtyard`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-accent)" stopOpacity={0.18} />
          <stop offset="100%" stopColor="var(--color-accent)" stopOpacity={0} />
        </radialGradient>
      </defs>

      {/* 중앙 산책로 석재 포장 + 보도블록 이음선 */}
      <g opacity={0.72}>
        <rect
          x={FLOOR_OUTER}
          y={center.y - FLOOR_GUTTER / 2}
          width={world.width - FLOOR_OUTER * 2}
          height={FLOOR_GUTTER}
          rx={6}
          style={{ fill: "var(--color-raised)", stroke: "var(--color-line)", strokeWidth: 1 }}
        />
        <rect
          x={center.x - FLOOR_GUTTER / 2}
          y={FLOOR_OUTER}
          width={FLOOR_GUTTER}
          height={world.height - FLOOR_OUTER * 2}
          rx={6}
          style={{ fill: "var(--color-raised)", stroke: "var(--color-line)", strokeWidth: 1 }}
        />
        {/* 가로 산책로 석재 블록 디테일 */}
        {Array.from({ length: Math.floor((world.width - FLOOR_OUTER * 2) / 68) }, (_, idx) => {
          const px = FLOOR_OUTER + 34 + idx * 68;
          return (
            <line
              key={`hp-${px}`}
              x1={px}
              y1={center.y - FLOOR_GUTTER / 2 + 2}
              x2={px}
              y2={center.y + FLOOR_GUTTER / 2 - 2}
              strokeWidth={0.9}
              style={{ stroke: "var(--color-line-strong)", opacity: 0.45 }}
            />
          );
        })}
        {/* 산책로 양 끝 원목 조경 화분 */}
        {[
          [FLOOR_OUTER + 14, center.y],
          [world.width - FLOOR_OUTER - 14, center.y],
          [center.x, FLOOR_OUTER + 14],
          [center.x, world.height - FLOOR_OUTER - 14],
        ].map(([tx, ty]) => (
          <g key={`tree-${tx}-${ty}`}>
            <circle cx={tx} cy={ty} r={8.5} style={{ fill: "var(--color-pigment-market)", opacity: 0.72, stroke: "var(--color-line-strong)", strokeWidth: 0.9 }} />
            <circle cx={tx - 2} cy={ty - 2} r={4} style={{ fill: "var(--color-good)", opacity: 0.75 }} />
          </g>
        ))}
      </g>

      {/* 6개 직군 파빌리온 내부 건축·가구·조명 */}
      {world.zones.map((zone) => {
        const pigment = PLAZA_ZONE_PIGMENT[zone.id];
        const active = zone.id === activeZone;
        const { x, y, w, h } = zone.rect;
        return (
          <g key={zone.id}>
            <PlazaZoneInteriorArtSvg
              zoneId={zone.id}
              rect={zone.rect}
              pigment={pigment}
              active={active}
              lightingId={lightingId}
              lampGradId={lampGradId}
            />
            {/* 북측 창문에서 내려오는 대각선 채광 */}
            <polygon
              points={`${x + 28},${y + 24} ${x + Math.min(w - 40, 154)},${y + 24} ${x + Math.min(w - 16, 202)},${y + Math.min(h - 18, 178)} ${x + 54},${y + Math.min(h - 18, 178)}`}
              fill={`url(#${uid}-beam)`}
            />
            {lightingId === "night" || lightingId === "golden" ? (
              <circle cx={x + w - 54} cy={y + h - 40} r={lightingId === "night" ? 72 : 54} fill={`url(#${lampGradId})`} />
            ) : null}
          </g>
        );
      })}

      {/* 중앙 교차점 석재 나침반 분수 메달리온 */}
      <g data-plaza-central-medallion="true">
        <circle cx={center.x} cy={center.y} r={58} fill={`url(#${uid}-courtyard)`} />
        <circle
          cx={center.x}
          cy={center.y}
          r={30}
          strokeWidth={1.5}
          style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)", opacity: 0.94 }}
        />
        <circle
          cx={center.x}
          cy={center.y}
          r={22}
          fill="none"
          strokeWidth={1.1}
          strokeDasharray="3 3"
          style={{ stroke: "var(--color-accent)", opacity: 0.72 }}
        />
        <polygon
          points={`${center.x},${center.y - 13} ${center.x + 4.5},${center.y} ${center.x},${center.y + 13} ${center.x - 4.5},${center.y}`}
          style={{ fill: "var(--color-accent)", opacity: 0.56 }}
        />
        <polygon
          points={`${center.x - 13},${center.y} ${center.x},${center.y - 4.5} ${center.x + 13},${center.y} ${center.x},${center.y + 4.5}`}
          style={{ fill: "var(--color-pigment-3d)", opacity: 0.52 }}
        />
      </g>

      {/* 착석한 크리에이터 아래 개인 드로잉 워크스테이션 */}
      {seats.map((seat) => {
        const pigment = PLAZA_ZONE_PIGMENT[seat.zone];
        return (
          <g key={`desk-${seat.id}`} data-plaza-seat-desk={seat.id} opacity={0.92}>
            <rect
              x={seat.x - 25}
              y={seat.y + 11}
              width={50}
              height={17}
              rx={5}
              strokeWidth={1.05}
              style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }}
            />
            <rect
              x={seat.x - 13}
              y={seat.y + 14}
              width={26}
              height={10}
              rx={2.5}
              style={{ fill: pigment, opacity: 0.38 }}
            />
          </g>
        );
      })}

      {/* 채광 분위기 전체 틴트 */}
      {lightingId === "golden" ? (
        <rect
          x={0}
          y={0}
          width={world.width}
          height={world.height}
          style={{ fill: "var(--color-warn)", opacity: 0.11 }}
        />
      ) : lightingId === "night" ? (
        <rect
          x={0}
          y={0}
          width={world.width}
          height={world.height}
          style={{ fill: "var(--color-fg)", opacity: 0.08 }}
        />
      ) : null}
    </svg>
  );
});
