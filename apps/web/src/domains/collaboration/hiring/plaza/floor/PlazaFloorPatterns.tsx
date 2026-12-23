/**
 * 바닥 그림: 원고 한 장처럼 바깥 1px 테두리 · 네 모서리 재단선 · 가운데 길 점선 · 칸 테두리(모서리 2u 넘침)
 * · 칸마다 분야 무늬(콘티 칸 · 해칭 · 망점 · 등각 격자 · 괘선 · 책상). 그라데이션·빛·그림자·필터 없음.
 * 선 굵기는 non-scaling-stroke라 배율과 상관없이 화면 1px·1.5px이다.
 */

import { memo, useId } from "react";

import { PLAZA_ZONE_PATTERN } from "../plaza-guild-icons";
import type { PlazaZonePattern } from "../plaza-guild-icons";
import type { PlazaZoneId } from "../plaza-types";

import { FLOOR_GUTTER, FLOOR_OUTER } from "./plaza-floor-world";
import type { FloorRect, FloorWorld } from "./plaza-floor-world";

export interface PlazaFloorPatternsProps {
  readonly world: FloorWorld;
  readonly scale: number;
  readonly activeZone: PlazaZoneId | null;
  /** 캐릭터 보기(studio)에서는 뒤의 2.5D 원화 바탕이 은은히 비치도록 칸 면을 반투명 처리한다. */
  readonly translucent?: boolean;
}

const LINE = "var(--color-line)";
const STRONG = "var(--color-line-strong)";
const CROP = 12;
const OVERSHOOT = 2;

function PatternDefs({ prefix, s }: { readonly prefix: string; readonly s: number }) {
  // 무늬 간격은 화면 px로 정해 세계 단위(/s)로 바꾼다.
  const u = (px: number) => px / s;
  const stroke = { stroke: LINE, strokeWidth: 1, vectorEffect: "non-scaling-stroke" as const, fill: "none" };
  return (
    <defs>
      <pattern id={`${prefix}-storyboard-grid`} width={u(36)} height={u(28)} patternUnits="userSpaceOnUse">
        <rect x={u(4)} y={u(4)} width={u(28)} height={u(20)} style={stroke} />
      </pattern>
      <pattern id={`${prefix}-hatching`} width={u(10)} height={u(10)} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1={0} y1={0} x2={0} y2={u(10)} style={stroke} />
      </pattern>
      <pattern id={`${prefix}-screentone`} width={u(9)} height={u(9)} patternUnits="userSpaceOnUse" patternTransform="rotate(60)">
        <circle cx={u(4.5)} cy={u(4.5)} r={u(1)} style={{ fill: LINE }} />
      </pattern>
      <pattern id={`${prefix}-iso-a`} width={u(24)} height={u(24)} patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
        <line x1={0} y1={0} x2={0} y2={u(24)} style={stroke} />
      </pattern>
      <pattern id={`${prefix}-iso-b`} width={u(24)} height={u(24)} patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
        <line x1={0} y1={0} x2={0} y2={u(24)} style={stroke} />
      </pattern>
      <pattern id={`${prefix}-ruled`} width={u(14)} height={u(14)} patternUnits="userSpaceOnUse">
        <line x1={0} y1={u(13.5)} x2={u(14)} y2={u(13.5)} style={stroke} />
      </pattern>
    </defs>
  );
}

function ZoneFill({
  rect,
  kind,
  prefix,
  s,
  active,
  translucent,
}: {
  readonly rect: FloorRect;
  readonly kind: PlazaZonePattern;
  readonly prefix: string;
  readonly s: number;
  readonly active: boolean;
  readonly translucent: boolean;
}) {
  const opacity = translucent ? (active ? 0.06 : 0.035) : active ? 0.7 : 0.45;
  const fill = (id: string) => <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} style={{ fill: `url(#${prefix}-${id})` }} />;
  const stroke = { stroke: LINE, strokeWidth: 1, vectorEffect: "non-scaling-stroke" as const, fill: "none" };
  return (
    <g opacity={opacity} data-plaza-pattern={kind}>
      {kind === "storyboard-grid" ? fill("storyboard-grid") : null}
      {kind === "hatching" ? fill("hatching") : null}
      {kind === "screentone" ? fill("screentone") : null}
      {kind === "isometric" ? (
        <>
          {fill("iso-a")}
          {fill("iso-b")}
        </>
      ) : null}
      {kind === "ruled" ? (
        <>
          {fill("ruled")}
          <line x1={rect.x + 32 / s} y1={rect.y} x2={rect.x + 32 / s} y2={rect.y + rect.h} style={stroke} />
        </>
      ) : null}
      {kind === "desk" ? (
        <rect x={rect.x + rect.w * 0.3} y={rect.y + rect.h * 0.45} width={rect.w * 0.4} height={rect.h * 0.26} style={stroke} />
      ) : null}
    </g>
  );
}

/** 칸 테두리: 네 변을 모서리 밖으로 2u씩 넘겨 그은 손그림 원고 선. */
function ZoneBorder({ rect, active }: { readonly rect: FloorRect; readonly active: boolean }) {
  const style = { stroke: active ? "var(--color-fg-3)" : STRONG, strokeWidth: 1.5, vectorEffect: "non-scaling-stroke" as const };
  const { x, y, w, h } = rect;
  return (
    <g>
      <line x1={x - OVERSHOOT} y1={y} x2={x + w + OVERSHOOT} y2={y} style={style} />
      <line x1={x - OVERSHOOT} y1={y + h} x2={x + w + OVERSHOOT} y2={y + h} style={style} />
      <line x1={x} y1={y - OVERSHOOT} x2={x} y2={y + h + OVERSHOOT} style={style} />
      <line x1={x + w} y1={y - OVERSHOOT} x2={x + w} y2={y + h + OVERSHOOT} style={style} />
    </g>
  );
}

function CropMarks({ world }: { readonly world: FloorWorld }) {
  const o = FLOOR_OUTER / 2;
  const W = world.width;
  const H = world.height;
  const style = { stroke: STRONG, strokeWidth: 1, vectorEffect: "non-scaling-stroke" as const, fill: "none" };
  const corners: readonly (readonly [number, number, number, number])[] = [
    [o, o, 1, 1],
    [W - o, o, -1, 1],
    [o, H - o, 1, -1],
    [W - o, H - o, -1, -1],
  ];
  return (
    <g data-plaza-crop-marks="true">
      {corners.map(([cx, cy, dx, dy]) => (
        <path key={`${cx}-${cy}`} d={`M ${cx} ${cy + dy * CROP} L ${cx} ${cy} L ${cx + dx * CROP} ${cy}`} style={style} />
      ))}
    </g>
  );
}

/** 칸 사이 길 가운데 점선. */
function RoadLines({ world }: { readonly world: FloorWorld }) {
  const style = { stroke: LINE, strokeWidth: 1, strokeDasharray: "3 5", vectorEffect: "non-scaling-stroke" as const };
  const xs = new Set<number>();
  const ys = new Set<number>();
  for (const zone of world.zones) {
    if (zone.rect.x > FLOOR_OUTER) xs.add(zone.rect.x - FLOOR_GUTTER / 2);
    if (zone.rect.y > FLOOR_OUTER) ys.add(zone.rect.y - FLOOR_GUTTER / 2);
  }
  return (
    <g>
      {[...xs].map((x) => (
        <line key={`x${x}`} x1={x} y1={FLOOR_OUTER} x2={x} y2={world.height - FLOOR_OUTER} style={style} />
      ))}
      {[...ys].map((y) => (
        <line key={`y${y}`} x1={FLOOR_OUTER} y1={y} x2={world.width - FLOOR_OUTER} y2={y} style={style} />
      ))}
    </g>
  );
}

export const PlazaFloorPatterns = memo(function PlazaFloorPatterns({ world, scale, activeZone, translucent = false }: PlazaFloorPatternsProps) {
  const prefix = `plaza-floor-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="pointer-events-none absolute left-0 top-0"
      width={world.width * scale}
      height={world.height * scale}
      viewBox={`0 0 ${world.width} ${world.height}`}
      data-plaza-floor-art="true"
    >
      <PatternDefs prefix={prefix} s={scale} />
      <rect
        x={0}
        y={0}
        width={world.width}
        height={world.height}
        style={{
          fill: "var(--color-canvas)",
          fillOpacity: translucent ? 0.16 : 1,
          stroke: LINE,
          strokeWidth: 1,
          vectorEffect: "non-scaling-stroke",
        }}
      />
      <CropMarks world={world} />
      <RoadLines world={world} />
      {world.zones.map((zone) => (
        <g key={zone.id} data-plaza-zone-art={zone.id} data-active={zone.id === activeZone ? "true" : undefined}>
          <rect
            x={zone.rect.x}
            y={zone.rect.y}
            width={zone.rect.w}
            height={zone.rect.h}
            rx={translucent ? 10 : 0}
            style={{ fill: "var(--color-panel)", fillOpacity: translucent ? (zone.id === activeZone ? 0.06 : 0.03) : 1 }}
          />
          <ZoneFill rect={zone.rect} kind={PLAZA_ZONE_PATTERN[zone.id]} prefix={prefix} s={scale} active={zone.id === activeZone} translucent={translucent} />
          <ZoneBorder rect={zone.rect} active={zone.id === activeZone} />
        </g>
      ))}
    </svg>
  );
});
