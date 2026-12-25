/**
 * 구인 광장 캐릭터 보기(studio 모드)의 6대 직군 아틀리에 2.5D 건축 cutaway 프레임·채광·문턱·조명 SVG.
 * - 배경의 6종 Nano Banana 2.5D 룸 원화를 가리지 않도록 중앙 벡터 가구 덧칠을 제거하고,
 *   외곽 건축 몰딩·북측 채광창 빛줄기·노을/밤 스탠드 온광·문턱 황동판·활성 구역 강조 테두리만 정갈하게 올린다.
 * - 순수 OKLCH 의미 토큰(`var(--color-*)`)만 사용한다.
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

export const PlazaZoneInteriorArtSvg = memo(function PlazaZoneInteriorArtSvg({
  zoneId,
  rect,
  pigment,
  active,
  lightingId,
  lampGradId,
}: PlazaZoneInteriorArtProps) {
  const { x, y, w, h } = rect;
  const doorOnBottom = y < 320;
  const doorY = doorOnBottom ? y + h - 7 : y + 1;
  const warmLamp = lightingId === "night" || lightingId === "golden";
  const cornerLen = 14;

  return (
    <g data-plaza-arch-zone={zoneId} data-active={active ? "true" : undefined}>
      {/* 외곽 건축 컷어웨이 테두리 + 활성 구역 컬러 포인트 프레임 */}
      <rect
        x={x + 2}
        y={y + 2}
        width={w - 4}
        height={h - 4}
        rx={10}
        fill="none"
        strokeWidth={active ? 2.2 : 1.25}
        vectorEffect="non-scaling-stroke"
        style={{
          stroke: active ? pigment : "var(--color-line-strong)",
          strokeOpacity: active ? 0.92 : 0.65,
        }}
      />

      {/* 네 모서리 건축 코너 브래킷 */}
      <g
        fill="none"
        strokeWidth={active ? 2 : 1.25}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        style={{ stroke: pigment, opacity: active ? 0.9 : 0.45 }}
      >
        <path d={`M ${x + 8} ${y + 8 + cornerLen} V ${y + 8} H ${x + 8 + cornerLen}`} />
        <path d={`M ${x + w - 8 - cornerLen} ${y + 8} H ${x + w - 8} V ${y + 8 + cornerLen}`} />
        <path d={`M ${x + 8} ${y + h - 8 - cornerLen} V ${y + h - 8} H ${x + 8 + cornerLen}`} />
        <path d={`M ${x + w - 8 - cornerLen} ${y + h - 8} H ${x + w - 8} V ${y + h - 8 - cornerLen}`} />
      </g>

      {/* 중앙 산책로와 맞닿는 출입구 문턱 황동판 */}
      <rect
        x={x + w / 2 - 28}
        y={doorY}
        width={56}
        height={7}
        rx={3}
        strokeWidth={1}
        style={{ fill: "var(--color-raised)", stroke: pigment, opacity: 0.9 }}
      />

      {/* 활성 구역 진입 시 문턱 안쪽 은은한 환영 하이라이트 */}
      {active ? (
        <g data-plaza-active-threshold={zoneId}>
          <rect
            x={x + 6}
            y={y + 6}
            width={w - 12}
            height={h - 12}
            rx={7}
            fill="none"
            strokeWidth={1.15}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
            style={{ stroke: pigment, opacity: 0.4 }}
          />
          <rect
            x={x + w / 2 - 42}
            y={doorOnBottom ? y + h - 18 : y + 10}
            width={84}
            height={8}
            rx={4}
            style={{ fill: pigment, opacity: 0.24 }}
          />
          <line
            x1={x + w / 2 - 20}
            y1={doorOnBottom ? y + h - 4 : y + 4.5}
            x2={x + w / 2 + 20}
            y2={doorOnBottom ? y + h - 4 : y + 4.5}
            strokeWidth={2}
            strokeLinecap="round"
            style={{ stroke: pigment, opacity: 0.92 }}
          />
        </g>
      ) : null}

      {/* 노을·밤 조명 모드에서 방 구석 스탠드 온광 */}
      {warmLamp ? (
        <g data-plaza-zone-furniture={zoneId}>
          <circle cx={x + 42} cy={y + h - 38} r={lightingId === "night" ? 44 : 32} fill={`url(#${lampGradId})`} />
        </g>
      ) : null}
    </g>
  );
});
