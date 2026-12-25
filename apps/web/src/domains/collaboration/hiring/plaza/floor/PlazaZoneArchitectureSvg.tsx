/**
 * 구인 광장 캐릭터 보기(studio 모드)의 2.5D 건축·산책로·채광·작업대 세트 드레싱 SVG 레이어.
 * - 순수 OKLCH 의미 토큰(`var(--color-*)`)만 사용하며 원시 색상·이미지 태그·금지 애니메이션을 쓰지 않는다.
 * - 6개 직군 방 내부 가구와 북측 벽화는 `PlazaZoneInteriorArtSvg`에 위임해 800줄 이하 모듈 경계를 유지한다.
 */

import { memo, useId } from "react";

import { PLAZA_ZONE_PIGMENT } from "../plaza-guild-icons";
import type { PlazaLightingId, PlazaStageThemeId, PlazaVisualMode, PlazaZoneId } from "../plaza-types";

import { PlazaThemeAtmosphereSvg } from "./PlazaThemeAtmosphereSvg";
import { PlazaZoneInteriorArtSvg } from "./PlazaZoneInteriorArtSvg";
import { FLOOR_GUTTER, FLOOR_OUTER, defaultStart } from "./plaza-floor-world";
import type { FloorWorld } from "./plaza-floor-world";

export interface PlazaArchitectureSeatPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly zone: PlazaZoneId;
}

export interface PlazaArchitectureLandmarkPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export interface PlazaZoneArchitectureSvgProps {
  readonly world: FloorWorld;
  readonly scale: number;
  readonly activeZone: PlazaZoneId | null;
  readonly visualMode?: PlazaVisualMode;
  readonly themeId?: PlazaStageThemeId;
  readonly lightingId: PlazaLightingId;
  readonly seats?: readonly PlazaArchitectureSeatPoint[];
  readonly landmarkPoints?: readonly PlazaArchitectureLandmarkPoint[];
}

export const PlazaZoneArchitectureSvg = memo(function PlazaZoneArchitectureSvg({
  world,
  scale,
  activeZone,
  visualMode = "studio",
  themeId = "creator-plaza",
  lightingId,
  seats = [],
  landmarkPoints = [],
}: PlazaZoneArchitectureSvgProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const isBlueprint = visualMode === "blueprint";

  if (isBlueprint) {
    if (seats.length === 0) return null;
    return (
      <svg
        aria-hidden="true"
        focusable="false"
        data-plaza-architecture="blueprint"
        className="pointer-events-none absolute left-0 top-0"
        width={world.width * scale}
        height={world.height * scale}
        viewBox={`0 0 ${world.width} ${world.height}`}
      >
        {seats.map((seat) => {
          const pigment = PLAZA_ZONE_PIGMENT[seat.zone];
          return (
            <g key={`cad-desk-${seat.id}`} data-plaza-seat-desk={seat.id} data-plaza-desk-style="blueprint" opacity={0.92}>
              <rect
                x={seat.x - 24}
                y={seat.y + 18}
                width={48}
                height={14}
                rx={3}
                strokeWidth={1.1}
                style={{ fill: "var(--color-canvas)", stroke: "var(--color-line-strong)" }}
              />
              <rect
                x={seat.x - 12}
                y={seat.y + 21}
                width={24}
                height={8}
                rx={1.5}
                strokeWidth={0.85}
                style={{ fill: "none", stroke: pigment, opacity: 0.75 }}
              />
            </g>
          );
        })}
      </svg>
    );
  }

  const center = defaultStart(world);
  const corridorXs = [
    ...new Set(world.zones.filter((z) => z.rect.x > FLOOR_OUTER).map((z) => z.rect.x - FLOOR_GUTTER / 2)),
  ];
  const corridorYs = [
    ...new Set(world.zones.filter((z) => z.rect.y > FLOOR_OUTER).map((z) => z.rect.y - FLOOR_GUTTER / 2)),
  ];
  const horizontalTickCount = Math.floor((world.width - FLOOR_OUTER * 2) / 68);
  const verticalTickCount = Math.floor((world.height - FLOOR_OUTER * 2) / 68);
  const lanternPoints: readonly PlazaArchitectureLandmarkPoint[] =
    landmarkPoints.length > 0
      ? landmarkPoints
      : corridorXs.flatMap((cx, xi) =>
          corridorYs.map((cy, yi) => ({ id: `jx-${xi}-${yi}`, x: cx, y: cy })),
        );
  const beamColor =
    lightingId === "golden"
      ? "var(--color-warn)"
      : lightingId === "night"
        ? "var(--color-cool)"
        : "var(--color-card)";
  const beamOpacity = lightingId === "golden" ? 0.3 : lightingId === "night" ? 0.14 : 0.28;
  const lampGradId = `${uid}-lamp`;
  const goldenKeyId = `${uid}-golden-key`;
  const nightVeilId = `${uid}-night-veil`;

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
          <stop offset="0%" stopColor="var(--color-warn)" stopOpacity={lightingId === "night" ? 0.44 : 0.24} />
          <stop offset="48%" stopColor="var(--color-accent)" stopOpacity={lightingId === "night" ? 0.16 : 0.08} />
          <stop offset="100%" stopColor="var(--color-warn)" stopOpacity={0} />
        </radialGradient>
        <linearGradient id={goldenKeyId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--color-warn)" stopOpacity={0.22} />
          <stop offset="52%" stopColor="var(--color-accent)" stopOpacity={0.1} />
          <stop offset="100%" stopColor="var(--color-warn)" stopOpacity={0.02} />
        </linearGradient>
        <linearGradient id={nightVeilId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--color-cool)" stopOpacity={0.22} />
          <stop offset="100%" stopColor="var(--color-scrim)" stopOpacity={0.28} />
        </linearGradient>
        <radialGradient id={`${uid}-courtyard`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-accent)" stopOpacity={0.18} />
          <stop offset="100%" stopColor="var(--color-accent)" stopOpacity={0} />
        </radialGradient>
      </defs>

      {/* 방 사이 실제 홈(3×2 / 2×3)을 따르는 석재 산책로 + 보도블록 이음선 */}
      <g opacity={0.72}>
        {corridorYs.map((cy) => (
          <rect
            key={`hc-${cy}`}
            data-plaza-corridor="horizontal"
            x={FLOOR_OUTER}
            y={cy - FLOOR_GUTTER / 2}
            width={world.width - FLOOR_OUTER * 2}
            height={FLOOR_GUTTER}
            rx={6}
            style={{ fill: "var(--color-raised)", stroke: "var(--color-line)", strokeWidth: 1 }}
          />
        ))}
        {corridorXs.map((cx) => (
          <rect
            key={`vc-${cx}`}
            data-plaza-corridor="vertical"
            x={cx - FLOOR_GUTTER / 2}
            y={FLOOR_OUTER}
            width={FLOOR_GUTTER}
            height={world.height - FLOOR_OUTER * 2}
            rx={6}
            style={{ fill: "var(--color-raised)", stroke: "var(--color-line)", strokeWidth: 1 }}
          />
        ))}
        {/* 가로 산책로 석재 블록 디테일 */}
        {corridorYs.map((cy) =>
          Array.from({ length: horizontalTickCount }, (_, idx) => {
            const px = FLOOR_OUTER + 34 + idx * 68;
            if (corridorXs.some((cx) => Math.abs(px - cx) < FLOOR_GUTTER / 2 + 2)) return null;
            return (
              <line
                key={`hp-${cy}-${px}`}
                x1={px}
                y1={cy - FLOOR_GUTTER / 2 + 2}
                x2={px}
                y2={cy + FLOOR_GUTTER / 2 - 2}
                strokeWidth={0.9}
                style={{ stroke: "var(--color-line-strong)", opacity: 0.45 }}
              />
            );
          }),
        )}
        {/* 세로 산책로 석재 블록 디테일 */}
        {corridorXs.map((cx) =>
          Array.from({ length: verticalTickCount }, (_, idx) => {
            const py = FLOOR_OUTER + 34 + idx * 68;
            if (corridorYs.some((cy) => Math.abs(py - cy) < FLOOR_GUTTER / 2 + 2)) return null;
            return (
              <line
                key={`vp-${cx}-${py}`}
                x1={cx - FLOOR_GUTTER / 2 + 2}
                y1={py}
                x2={cx + FLOOR_GUTTER / 2 - 2}
                y2={py}
                strokeWidth={0.9}
                style={{ stroke: "var(--color-line-strong)", opacity: 0.45 }}
              />
            );
          }),
        )}
        {/* 산책로 교차점 바닥 석재 원형 표식 */}
        {corridorXs.flatMap((cx) =>
          corridorYs.map((cy) => (
            <circle
              key={`jx-${cx}-${cy}`}
              cx={cx}
              cy={cy}
              r={8}
              strokeWidth={1}
              style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)", opacity: 0.78 }}
            />
          )),
        )}
      </g>

      {/* 테마별 중정 보도 장식·식재·메달리온 외곽 링·부유 분위기 */}
      <PlazaThemeAtmosphereSvg
        world={world}
        themeId={themeId}
        lightingId={lightingId}
        center={center}
        corridorXs={corridorXs}
        corridorYs={corridorYs}
        uid={uid}
      />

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

      {/* 노을·밤 조명에서 중앙 메달리온과 산책로 명소 주변에 깔리는 온광 등불 헤일로 */}
      {lightingId === "night" || lightingId === "golden" ? (
        <g data-plaza-lantern-halos={lightingId}>
          <circle
            data-plaza-medallion-lantern="true"
            cx={center.x}
            cy={center.y}
            r={lightingId === "night" ? 86 : 68}
            fill={`url(#${lampGradId})`}
          />
          {lanternPoints.map((pt) => (
            <circle
              key={`lantern-${pt.id}`}
              data-plaza-corridor-lantern={pt.id}
              cx={pt.x}
              cy={pt.y}
              r={lightingId === "night" ? 54 : 42}
              fill={`url(#${lampGradId})`}
            />
          ))}
        </g>
      ) : null}

      {/* 착석한 크리에이터 발밑 접지 스튜디오 플로어 매트(머리 뒤 박스 제거 · L9 고리 가독성 보존) */}
      {seats.map((seat) => {
        const pigment = PLAZA_ZONE_PIGMENT[seat.zone];
        return (
          <g key={`desk-${seat.id}`} data-plaza-seat-desk={seat.id} data-plaza-desk-style="studio" opacity={0.48}>
            <ellipse
              cx={seat.x}
              cy={seat.y + 8}
              rx={28}
              ry={11}
              strokeWidth={1}
              style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)" }}
            />
            <ellipse
              cx={seat.x}
              cy={seat.y + 8}
              rx={22}
              ry={7.5}
              strokeWidth={0.9}
              strokeDasharray="3 2.5"
              style={{ fill: pigment, fillOpacity: 0.22, stroke: pigment, strokeOpacity: 0.62 }}
            />
          </g>
        );
      })}

      {/* 채광 분위기 전체 틴트(노을 앰버 키라이트 / 밤 딥 인디고 베일 + 정적 작업등 온광) */}
      {lightingId === "golden" ? (
        <rect
          x={0}
          y={0}
          width={world.width}
          height={world.height}
          fill={`url(#${goldenKeyId})`}
        />
      ) : lightingId === "night" ? (
        <g data-plaza-night-veil="true">
          <rect
            x={0}
            y={0}
            width={world.width}
            height={world.height}
            fill={`url(#${nightVeilId})`}
          />
          {seats.map((seat) => (
            <circle
              key={`lamp-${seat.id}`}
              data-plaza-desk-lamp={seat.id}
              cx={seat.x}
              cy={seat.y + 4}
              r={46}
              fill={`url(#${lampGradId})`}
            />
          ))}
        </g>
      ) : null}
    </svg>
  );
});
