/**
 * 3D 블로킹 실시간 핀홀 카메라 뷰파인더 모니터 SVG (3분할 구도선 · 수평선 · 컷어웨이 고스트 벽 · 깊이 정렬 마네킹).
 */
import { useMemo } from "react";
import type { StoryThreeDBlockingState } from "./story-beat-types";
import { projectThreeDBlockingViewfinder } from "./story-three-d-perspective-camera";

export interface StoryThreeDViewfinderSvgProps {
  readonly state: StoryThreeDBlockingState;
}

export function StoryThreeDViewfinderSvg({ state }: StoryThreeDViewfinderSvgProps) {
  const projected = useMemo(() => projectThreeDBlockingViewfinder(state, 240, 160), [state]);
  const { viewWidth: w, viewHeight: h } = projected;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs text-fg-2 tabular-nums">
        <span className="font-semibold text-fg">실시간 카메라 뷰파인더 (원근 투영)</span>
        <span>화각 {projected.fovHorizontalDeg}° · {state.focalLengthMm}mm</span>
      </div>
      <svg
        role="img"
        aria-label={`카메라 렌즈 원근 뷰파인더: 수평 화각 ${projected.fovHorizontalDeg}도`}
        data-testid="story-3d-camera-viewfinder"
        viewBox={`0 0 ${w} ${h}`}
        className="block aspect-[3/2] w-full overflow-hidden rounded-xl border border-line bg-panel"
      >
        {/* 하늘/바닥 수평선 분리 배경 */}
        <rect x={0} y={0} width={w} height={projected.horizonY} fill="var(--color-card)" opacity={0.75} />
        <line
          x1={0}
          y1={projected.horizonY}
          x2={w}
          y2={projected.horizonY}
          stroke="var(--color-line)"
          strokeWidth={1}
        />

        {/* 원근 바닥 그리드 · 방 벽면(컷어웨이 점선) · 인물 시선 광선 */}
        {projected.lines.map((ln, idx) => (
          <line
            key={idx}
            x1={ln.x1}
            y1={ln.y1}
            x2={ln.x2}
            y2={ln.y2}
            stroke={
              ln.kind === "eyeline"
                ? "var(--color-accent)"
                : ln.kind === "grid"
                  ? "var(--color-line)"
                  : "var(--color-fg-2)"
            }
            strokeWidth={ln.kind === "wall" && !ln.ghosted ? 1.7 : 0.9}
            strokeDasharray={ln.ghosted || ln.kind === "eyeline" ? "3 3" : undefined}
            opacity={ln.ghosted ? 0.45 : ln.kind === "grid" ? 0.5 : 0.85}
          />
        ))}

        {/* 깊이 정렬된 인물 A·B 3D 마네킹 (뒤 -> 앞 순서) */}
        {projected.actorsBackToFront.map((actor) => {
          const fill = actor.id === "actor-a" ? "oklch(0.50 0.17 340)" : "oklch(0.48 0.16 250)";
          const torsoTopY = actor.neckY;
          const torsoH = Math.max(6, actor.hipY - torsoTopY);
          return (
            <g key={actor.id} data-testid={`viewfinder-mannequin-${actor.id}`}>
              {/* 다리 중심선 */}
              <line
                x1={actor.hipX}
                y1={actor.hipY}
                x2={actor.footX}
                y2={actor.footY}
                stroke={fill}
                strokeWidth={Math.max(2, actor.headRadiusPx * 0.42)}
                strokeLinecap="round"
              />
              {/* 상체 캡슐 */}
              <rect
                x={actor.headX - actor.shoulderHalfWidthPx}
                y={torsoTopY}
                width={actor.shoulderHalfWidthPx * 2}
                height={torsoH}
                rx={Math.min(8, actor.shoulderHalfWidthPx * 0.45)}
                fill={fill}
                fillOpacity={0.86}
                stroke="var(--color-card)"
                strokeWidth={1.2}
              />
              {/* 두상 구체 */}
              <circle
                cx={actor.headX}
                cy={actor.headY}
                r={actor.headRadiusPx}
                fill={fill}
                stroke="var(--color-card)"
                strokeWidth={1.4}
              />
              {/* 시선 방향 지시선 */}
              <line
                x1={actor.headX}
                y1={actor.headY}
                x2={actor.gazeTargetX}
                y2={actor.gazeTargetY}
                stroke="var(--color-fg)"
                strokeWidth={1.3}
              />
              <text
                x={actor.headX}
                y={actor.headY + 3.2}
                textAnchor="middle"
                fill="var(--plotr-svg-overlay-fg)"
                fontSize={Math.max(8, Math.min(12, actor.headRadiusPx * 0.9))}
                fontWeight={700}
              >
                {actor.tag}
              </text>
            </g>
          );
        })}

        {/* 3분할(Rule of Thirds) 카메라 가이드 프레임 */}
        <g stroke="var(--color-fg-3)" strokeWidth={0.6} strokeDasharray="2 3" opacity={0.45}>
          <line x1={w / 3} y1={0} x2={w / 3} y2={h} />
          <line x1={(w * 2) / 3} y1={0} x2={(w * 2) / 3} y2={h} />
          <line x1={0} y1={h / 3} x2={w} y2={h / 3} />
          <line x1={0} y1={(h * 2) / 3} x2={w} y2={(h * 2) / 3} />
        </g>
      </svg>
    </div>
  );
}
