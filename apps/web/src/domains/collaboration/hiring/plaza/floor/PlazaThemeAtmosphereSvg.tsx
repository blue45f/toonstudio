/**
 * 구인 광장 6대 무대 테마별 순수 SVG 중정 분위기·보도 장식·식재·중앙 메달리온 레이어.
 * - `<img>` 0건, 원시 색상 0건(오직 `var(--color-*)` 의미 토큰만 사용).
 * - 모션은 `plaza-stage-motion.css`의 `@media (prefers-reduced-motion: no-preference)` 안에서만 부드럽게 흐른다.
 */

import { memo } from "react";

import type { PlazaLightingId, PlazaStageThemeId } from "../plaza-types";

import { FLOOR_GUTTER, FLOOR_OUTER } from "./plaza-floor-world";
import type { FloorPoint, FloorWorld } from "./plaza-floor-world";

export interface PlazaThemeAtmosphereSvgProps {
  readonly world: FloorWorld;
  readonly themeId: PlazaStageThemeId;
  readonly lightingId: PlazaLightingId;
  readonly center: FloorPoint;
  readonly corridorXs: readonly number[];
  readonly corridorYs: readonly number[];
  readonly uid: string;
}

function buildPlanterAnchors(
  world: FloorWorld,
  corridorXs: readonly number[],
  corridorYs: readonly number[],
): readonly [number, number][] {
  return [
    ...corridorYs.flatMap((cy): readonly [number, number][] => [
      [FLOOR_OUTER + 14, cy],
      [world.width - FLOOR_OUTER - 14, cy],
    ]),
    ...corridorXs.flatMap((cx): readonly [number, number][] => [
      [cx, FLOOR_OUTER + 14],
      [cx, world.height - FLOOR_OUTER - 14],
    ]),
  ];
}

function buildWalkwayMotes(
  world: FloorWorld,
  corridorXs: readonly number[],
  corridorYs: readonly number[],
): readonly [number, number][] {
  const points: [number, number][] = [];
  for (const cy of corridorYs) {
    for (let x = FLOOR_OUTER + 88; x < world.width - FLOOR_OUTER - 64; x += 148) {
      points.push([x, cy + ((x % 296 === 0) ? -5 : 5)]);
    }
  }
  for (const cx of corridorXs) {
    for (let y = FLOOR_OUTER + 96; y < world.height - FLOOR_OUTER - 72; y += 156) {
      points.push([cx + ((y % 312 === 0) ? 5 : -5), y]);
    }
  }
  return points;
}

export const PlazaThemeAtmosphereSvg = memo(function PlazaThemeAtmosphereSvg({
  world,
  themeId,
  lightingId,
  center,
  corridorXs,
  corridorYs,
  uid,
}: PlazaThemeAtmosphereSvgProps) {
  const planters = buildPlanterAnchors(world, corridorXs, corridorYs);
  const motes = buildWalkwayMotes(world, corridorXs, corridorYs);
  const shaftId = `${uid}-theme-shaft`;
  const festoonGlowId = `${uid}-festoon-glow`;
  const warmLights = lightingId === "golden" || lightingId === "night";

  return (
    <g data-plaza-theme-atmosphere={themeId} data-plaza-atmosphere-lighting={lightingId}>
      <defs>
        <linearGradient id={shaftId} x1="0" y1="0" x2="0.35" y2="1">
          <stop
            offset="0%"
            stopColor={themeId === "romance-conservatory" ? "var(--color-warn)" : "var(--color-card)"}
            stopOpacity={lightingId === "night" ? 0.14 : 0.26}
          />
          <stop offset="100%" stopColor="var(--color-card)" stopOpacity={0} />
        </linearGradient>
        <radialGradient id={festoonGlowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--color-warn)" stopOpacity={warmLights ? 0.72 : 0.4} />
          <stop offset="100%" stopColor="var(--color-warn)" stopOpacity={0} />
        </radialGradient>
      </defs>

      {/* 1. 크리에이터 중정: 따뜻한 석재 다이아몬드 타일 · 올리브 테라코타 화분 · 햇살 부유 입자 */}
      {themeId === "creator-plaza" ? (
        <g data-plaza-theme-detail="creator-courtyard">
          {corridorXs.flatMap((cx) =>
            corridorYs.map((cy) => (
              <polygon
                key={`cp-dia-${cx}-${cy}`}
                points={`${cx},${cy - 10} ${cx + 10},${cy} ${cx},${cy + 10} ${cx - 10},${cy}`}
                strokeWidth={0.9}
                style={{ fill: "var(--color-accent-soft)", stroke: "var(--color-accent)", opacity: 0.65 }}
              />
            )),
          )}
          {planters.map(([px, py]) => (
            <g key={`cp-pl-${px}-${py}`}>
              <circle cx={px} cy={py} r={9} strokeWidth={1} style={{ fill: "var(--color-pigment-market)", stroke: "var(--color-line-strong)", opacity: 0.76 }} />
              <circle cx={px - 2.4} cy={py - 2.2} r={4.2} style={{ fill: "var(--color-good)", opacity: 0.8 }} />
              <circle cx={px + 2.8} cy={py + 1.6} r={2.8} style={{ fill: "var(--color-pigment-market)", opacity: 0.72 }} />
            </g>
          ))}
          <circle
            cx={center.x}
            cy={center.y}
            r={35}
            fill="none"
            strokeWidth={1.1}
            strokeDasharray="6 4"
            style={{ stroke: "var(--color-warn)", opacity: 0.6 }}
          />
          {motes.map(([mx, my], idx) => (
            <circle
              key={`cp-mote-${idx}`}
              cx={mx}
              cy={my}
              r={idx % 2 === 0 ? 2.1 : 1.5}
              className="plaza-atmo-drift"
              style={{ fill: "var(--color-warn)", animationDelay: `${(idx % 5) * 0.9}s` }}
            />
          ))}
        </g>
      ) : null}

      {/* 2. 서울 편집실: 정밀 제도 눈금 · 채광 천창 빛줄기 · 콘크리트 사각 화분 · 원고 크롭마크 메달리온 */}
      {themeId === "seoul-editorial" ? (
        <g data-plaza-theme-detail="editorial-drafting">
          {corridorYs.map((cy) => (
            <g key={`ed-h-${cy}`} opacity={0.55}>
              {Array.from({ length: Math.floor((world.width - FLOOR_OUTER * 2) / 36) }, (_, idx) => {
                const tx = FLOOR_OUTER + 18 + idx * 36;
                const major = idx % 3 === 0;
                return (
                  <line
                    key={`ed-ht-${tx}`}
                    x1={tx}
                    y1={cy - FLOOR_GUTTER / 2 + 1}
                    x2={tx}
                    y2={cy - FLOOR_GUTTER / 2 + (major ? 6 : 3.5)}
                    strokeWidth={major ? 1.1 : 0.75}
                    style={{ stroke: "var(--color-fg-2)" }}
                  />
                );
              })}
            </g>
          ))}
          {corridorXs.map((cx, idx) => (
            <polygon
              key={`ed-shaft-${cx}`}
              points={`${cx - 26},${FLOOR_OUTER} ${cx + 22},${FLOOR_OUTER} ${cx + 68},${world.height - FLOOR_OUTER} ${cx + 12},${world.height - FLOOR_OUTER}`}
              fill={`url(#${shaftId})`}
              opacity={idx % 2 === 0 ? 0.85 : 0.6}
            />
          ))}
          {planters.map(([px, py]) => (
            <g key={`ed-pl-${px}-${py}`}>
              <rect x={px - 8} y={py - 8} width={16} height={16} rx={2.5} strokeWidth={1} style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)", opacity: 0.88 }} />
              <rect x={px - 4.5} y={py - 4.5} width={9} height={9} rx={1.5} style={{ fill: "var(--color-good)", opacity: 0.65 }} />
            </g>
          ))}
          <g style={{ stroke: "var(--color-fg-2)", opacity: 0.65 }} strokeWidth={1}>
            <circle cx={center.x} cy={center.y} r={36} fill="none" />
            <line x1={center.x - 42} y1={center.y} x2={center.x - 32} y2={center.y} />
            <line x1={center.x + 32} y1={center.y} x2={center.x + 42} y2={center.y} />
            <line x1={center.x} y1={center.y - 42} x2={center.x} y2={center.y - 32} />
            <line x1={center.x} y1={center.y + 32} x2={center.x} y2={center.y + 42} />
          </g>
        </g>
      ) : null}

      {/* 3. 한옥 아틀리에: 박석 디딤돌 · 석등 코너 장식 · 연꽃 문양 중앙석 · 흩날리는 꽃잎 */}
      {themeId === "hanok-atelier" ? (
        <g data-plaza-theme-detail="hanok-courtyard">
          {corridorYs.map((cy) =>
            Array.from({ length: Math.floor((world.width - FLOOR_OUTER * 2) / 56) }, (_, idx) => {
              const sx = FLOOR_OUTER + 28 + idx * 56;
              if (corridorXs.some((cx) => Math.abs(sx - cx) < FLOOR_GUTTER)) return null;
              return (
                <rect
                  key={`hk-stone-${cy}-${sx}`}
                  x={sx - 13}
                  y={cy - 6}
                  width={26}
                  height={12}
                  rx={4}
                  strokeWidth={0.9}
                  style={{ fill: "var(--color-card)", stroke: "var(--color-line-strong)", opacity: 0.62 }}
                />
              );
            }),
          )}
          {planters.map(([px, py]) => (
            <g key={`hk-pl-${px}-${py}`}>
              <rect x={px - 7.5} y={py - 7.5} width={15} height={15} rx={3} strokeWidth={1} style={{ fill: "var(--color-raised)", stroke: "var(--color-fg-2)", opacity: 0.84 }} />
              <circle cx={px} cy={py} r={4.2} style={{ fill: warmLights ? "var(--color-warn)" : "var(--color-accent)", opacity: 0.78 }} />
            </g>
          ))}
          <g style={{ stroke: "var(--color-accent)", fill: "none", opacity: 0.62 }} strokeWidth={1.15}>
            <circle cx={center.x} cy={center.y} r={37} strokeDasharray="8 4" />
            <rect x={center.x - 25} y={center.y - 25} width={50} height={50} rx={6} transform={`rotate(45 ${center.x} ${center.y})`} />
          </g>
          {motes.map(([mx, my], idx) => (
            <ellipse
              key={`hk-petal-${idx}`}
              cx={mx}
              cy={my}
              rx={3.6}
              ry={1.9}
              className="plaza-atmo-petal"
              style={{
                fill: idx % 2 === 0 ? "var(--color-accent)" : "var(--color-card)",
                stroke: "var(--color-accent)",
                strokeWidth: 0.55,
                animationDelay: `${(idx % 6) * 0.8}s`,
              }}
            />
          ))}
        </g>
      ) : null}

      {/* 4. 노을 옥상 테라스: 우드 데크 줄눈 · 페스툰 스트링 조명 · 삼나무 화분 · 노을 테라코타 링 */}
      {themeId === "sunset-rooftop" ? (
        <g data-plaza-theme-detail="rooftop-festoon">
          {corridorYs.map((cy) => (
            <g key={`sr-deck-${cy}`} opacity={0.44}>
              <line x1={FLOOR_OUTER + 6} y1={cy - 4} x2={world.width - FLOOR_OUTER - 6} y2={cy - 4} strokeWidth={0.8} style={{ stroke: "var(--color-warn)" }} />
              <line x1={FLOOR_OUTER + 6} y1={cy + 4} x2={world.width - FLOOR_OUTER - 6} y2={cy + 4} strokeWidth={0.8} style={{ stroke: "var(--color-warn)" }} />
            </g>
          ))}
          {corridorYs.map((cy) => {
            const spanStart = FLOOR_OUTER + 24;
            const spanEnd = world.width - FLOOR_OUTER - 24;
            const bulbCount = 9;
            return (
              <g key={`sr-str-${cy}`}>
                <path
                  d={`M ${spanStart} ${cy - 10} Q ${world.width / 2} ${cy + 6} ${spanEnd} ${cy - 10}`}
                  fill="none"
                  strokeWidth={0.95}
                  style={{ stroke: "var(--color-fg-2)", opacity: 0.5 }}
                />
                {Array.from({ length: bulbCount }, (_, i) => {
                  const t = (i + 1) / (bulbCount + 1);
                  const bx = spanStart + (spanEnd - spanStart) * t;
                  const by = (1 - t) * (1 - t) * (cy - 10) + 2 * (1 - t) * t * (cy + 6) + t * t * (cy - 10);
                  return (
                    <g key={`sr-bulb-${cy}-${i}`}>
                      <circle cx={bx} cy={by} r={warmLights ? 10 : 6.5} fill={`url(#${festoonGlowId})`} />
                      <circle cx={bx} cy={by} r={2.3} style={{ fill: "var(--color-warn)", stroke: "var(--color-card)", strokeWidth: 0.7 }} />
                    </g>
                  );
                })}
              </g>
            );
          })}
          {planters.map(([px, py]) => (
            <g key={`sr-pl-${px}-${py}`}>
              <rect x={px - 9} y={py - 6.5} width={18} height={13} rx={3} strokeWidth={1} style={{ fill: "var(--color-warn)", stroke: "var(--color-line-strong)", opacity: 0.7 }} />
              <circle cx={px - 3} cy={py} r={3.2} style={{ fill: "var(--color-good)", opacity: 0.8 }} />
              <circle cx={px + 3} cy={py - 1} r={3} style={{ fill: "var(--color-pigment-market)", opacity: 0.78 }} />
            </g>
          ))}
          <circle cx={center.x} cy={center.y} r={36} fill="none" strokeWidth={1.6} style={{ stroke: "var(--color-warn)", opacity: 0.68 }} />
        </g>
      ) : null}

      {/* 5. 로맨스 온실: 유리온실 햇살 빔 · 장미 우른 화분 · 아치형 철제 패턴 · 보태니컬 리스 메달리온 */}
      {themeId === "romance-conservatory" ? (
        <g data-plaza-theme-detail="conservatory-botanical">
          {corridorXs.map((cx, idx) => (
            <polygon
              key={`rc-beam-${cx}`}
              points={`${cx - 32},${FLOOR_OUTER} ${cx + 26},${FLOOR_OUTER} ${cx + 88},${world.height - FLOOR_OUTER} ${cx + 18},${world.height - FLOOR_OUTER}`}
              fill={`url(#${shaftId})`}
              opacity={idx % 2 === 0 ? 0.9 : 0.65}
            />
          ))}
          {planters.map(([px, py]) => (
            <g key={`rc-pl-${px}-${py}`}>
              <circle cx={px} cy={py} r={9.5} strokeWidth={1} style={{ fill: "var(--color-card)", stroke: "var(--color-pigment-draw)", opacity: 0.88 }} />
              <circle cx={px - 2.6} cy={py - 1.8} r={3.6} style={{ fill: "var(--color-good)", opacity: 0.76 }} />
              <circle cx={px + 2.4} cy={py + 1.8} r={3.2} style={{ fill: "var(--color-good)", opacity: 0.72 }} />
              <circle cx={px + 0.5} cy={py - 1.2} r={2.5} style={{ fill: "var(--color-accent)", opacity: 0.9 }} />
              <circle cx={px - 2.5} cy={py + 2.4} r={2.1} style={{ fill: "var(--color-pigment-draw)", opacity: 0.85 }} />
            </g>
          ))}
          <g style={{ stroke: "var(--color-good)", fill: "none", opacity: 0.68 }} strokeWidth={1.2}>
            <circle cx={center.x} cy={center.y} r={35} strokeDasharray="4 4" />
            <circle cx={center.x} cy={center.y} r={39} strokeOpacity={0.45} />
          </g>
          {motes.map(([mx, my], idx) => (
            <circle
              key={`rc-mote-${idx}`}
              cx={mx}
              cy={my}
              r={idx % 3 === 0 ? 2.4 : 1.7}
              className="plaza-atmo-drift"
              style={{ fill: idx % 2 === 0 ? "var(--color-accent)" : "var(--color-warn)", animationDelay: `${(idx % 5) * 1.1}s` }}
            />
          ))}
        </g>
      ) : null}

      {/* 6. 스카이 아트리움(cyber-neon): 황동 나침반 링 · 테라조 스카이 입자 · 기하학 아트리움 레일 */}
      {themeId === "cyber-neon" ? (
        <g data-plaza-theme-detail="sky-atrium-brass">
          {corridorYs.map((cy) => (
            <line
              key={`sa-rail-h-${cy}`}
              x1={FLOOR_OUTER + 16}
              y1={cy}
              x2={world.width - FLOOR_OUTER - 16}
              y2={cy}
              strokeWidth={1}
              strokeDasharray="10 8"
              style={{ stroke: "var(--color-cool)", opacity: 0.55 }}
            />
          ))}
          {corridorXs.map((cx) => (
            <line
              key={`sa-rail-v-${cx}`}
              x1={cx}
              y1={FLOOR_OUTER + 16}
              x2={cx}
              y2={world.height - FLOOR_OUTER - 16}
              strokeWidth={1}
              strokeDasharray="10 8"
              style={{ stroke: "var(--color-cool)", opacity: 0.55 }}
            />
          ))}
          {planters.map(([px, py]) => (
            <g key={`sa-pl-${px}-${py}`}>
              <polygon
                points={`${px},${py - 9} ${px + 9},${py} ${px},${py + 9} ${px - 9},${py}`}
                strokeWidth={1}
                style={{ fill: "var(--color-card)", stroke: "var(--color-warn)", opacity: 0.85 }}
              />
              <circle cx={px} cy={py} r={3.5} style={{ fill: "var(--color-cool)", opacity: 0.8 }} />
            </g>
          ))}
          {/* 황동 나침반 눈금 링 */}
          <g style={{ stroke: "var(--color-warn)", fill: "none", opacity: 0.78 }}>
            <circle cx={center.x} cy={center.y} r={36} strokeWidth={1.3} />
            <circle cx={center.x} cy={center.y} r={42} strokeWidth={0.9} strokeDasharray="2 5" style={{ stroke: "var(--color-cool)" }} />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              return (
                <line
                  key={`sa-deg-${deg}`}
                  x1={center.x + Math.cos(rad) * 32}
                  y1={center.y + Math.sin(rad) * 32}
                  x2={center.x + Math.cos(rad) * 40}
                  y2={center.y + Math.sin(rad) * 40}
                  strokeWidth={deg % 90 === 0 ? 1.5 : 0.9}
                />
              );
            })}
          </g>
          {motes.map(([mx, my], idx) => (
            <polygon
              key={`sa-mote-${idx}`}
              points={`${mx},${my - 2.6} ${mx + 2.6},${my} ${mx},${my + 2.6} ${mx - 2.6},${my}`}
              className="plaza-atmo-drift"
              style={{ fill: idx % 2 === 0 ? "var(--color-cool)" : "var(--color-warn)", animationDelay: `${(idx % 5) * 0.85}s` }}
            />
          ))}
        </g>
      ) : null}
    </g>
  );
});
