/**
 * StudioStoryboardEyeFlowOverlay.tsx
 *
 * `375px` 모바일 세로 스크롤 프리플라이트 뷰 전용 S-커브 시선 유도선(Eye-Flow) SVG 오버레이 +
 * 시간차 이중 로브(`double`) 말풍선 허리 시각화 컴포넌트.
 */
import { useState } from "react";
import { Eye } from "lucide-react";

import type { StoryboardSeedCutV3 } from "./fresh-ideas-storyboard-seed-packet";
import type { StoryboardScrollPreflightReport } from "./fresh-ideas-storyboard-scroll-preflight";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StudioStoryboardEyeFlowOverlayProps {
  readonly cuts: readonly StoryboardSeedCutV3[];
  readonly preflight: StoryboardScrollPreflightReport;
  readonly disabled?: boolean;
}

export function StudioStoryboardEyeFlowOverlay({
  cuts,
  preflight,
  disabled = false,
}: StudioStoryboardEyeFlowOverlayProps) {
  const [showEyeFlowCurve, setShowEyeFlowCurve] = useState(true);

  return (
    <div
      data-testid="fresh-ideas-mode-a-scroll-simulator"
      className="mx-auto flex w-full max-w-[375px] flex-col gap-2 rounded-xl border border-line bg-panel p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-1.5 font-mono text-xs tabular-nums">
        <span
          data-testid="fresh-ideas-375-eyeflow-badge"
          className={preflight.eyeFlowPassed ? "font-semibold text-good" : "font-semibold text-warn"}
        >
          S-커브 시선 유도 {preflight.eyeFlowScore}점 · {preflight.eyeFlowWaypoints.length}스텝
        </span>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={showEyeFlowCurve}
          data-testid="fresh-ideas-375-eyeflow-toggle"
          onClick={() => setShowEyeFlowCurve((prev) => !prev)}
          className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs ${
            showEyeFlowCurve
              ? "border-accent bg-raised font-semibold text-fg"
              : "border-line bg-panel text-fg-3 hover:bg-raised"
          } ${MOTION_BTN}`}
        >
          <Eye size={12} className="text-accent" aria-hidden />
          <span>시선 유도선 {showEyeFlowCurve ? "ON" : "OFF"}</span>
        </button>
      </div>

      {showEyeFlowCurve && preflight.eyeFlowWaypoints.length > 0 ? (
        <svg
          viewBox={`0 0 375 ${preflight.totalTrackHeightPx}`}
          role="img"
          aria-label="375px 모바일 세로 스크롤 S-커브 시선 유도선 미니맵"
          data-testid="fresh-ideas-375-eyeflow-svg"
          className="h-auto max-h-40 w-full rounded-lg border border-line bg-card"
        >
          <path
            d={preflight.eyeFlowSvgPathD}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={3.5}
            strokeDasharray="8 6"
            strokeLinecap="round"
          />
          {preflight.eyeFlowWaypoints.map((wp) => (
            <g key={wp.step} data-testid={`fresh-ideas-375-eyeflow-wp-${wp.step}`}>
              <circle
                cx={wp.x}
                cy={wp.y}
                r={12}
                fill="var(--color-raised)"
                stroke="var(--color-accent)"
                strokeWidth={2.5}
              />
              <text
                x={wp.x}
                y={wp.y + 4}
                textAnchor="middle"
                fill="var(--color-fg)"
                fontSize={11}
                fontWeight="700"
              >
                {wp.step}
              </text>
            </g>
          ))}
        </svg>
      ) : null}

      <div className="flex flex-col">
        {preflight.items.map((item, idx) => {
          const sourceCut = cuts[idx]!;
          const alignClass =
            item.balloonSlot === "right"
              ? "self-end"
              : item.balloonSlot === "center"
                ? "self-center"
                : "self-start";
          return (
            <div key={item.cutNumber} className="flex flex-col">
              <article
                data-testid={`fresh-ideas-scroll-cut-${item.cutNumber}`}
                className="flex flex-col gap-2 rounded-lg border border-line bg-card p-3"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                  <span className="font-medium text-fg">
                    컷 {item.cutNumber} · {item.beatRoleKo} ({item.cameraShotCode})
                  </span>
                  <span className={item.safeZonePassed ? "text-good" : "text-warn"}>
                    말풍선 면적 {item.bubbleAreaRatioPct}%
                  </span>
                </div>
                <p className="text-xs leading-4 text-fg-3">{sourceCut.compositionKo}</p>

                {item.isDoubleLobe && item.upperLobeLinesKo && item.lowerLobeLinesKo ? (
                  <div
                    data-testid={`fresh-ideas-optical-balloon-${item.cutNumber}`}
                    className={`flex max-w-[85%] flex-col items-center ${alignClass}`}
                  >
                    <div className="w-full whitespace-pre-line rounded-2xl border border-accent/60 bg-raised px-3 py-2 text-xs leading-5 text-fg">
                      {item.upperLobeLinesKo.join("\n")}
                    </div>
                    <div
                      aria-hidden="true"
                      className="-my-1 h-2.5 w-8 rounded-full border-x border-accent/60 bg-raised"
                    />
                    <div className="w-full whitespace-pre-line rounded-2xl border border-accent/60 bg-raised px-3 py-2 text-xs leading-5 text-fg">
                      {item.lowerLobeLinesKo.join("\n")}
                    </div>
                  </div>
                ) : (
                  <div
                    data-testid={`fresh-ideas-optical-balloon-${item.cutNumber}`}
                    className={`whitespace-pre-line rounded-xl border border-accent/40 bg-raised px-3 py-2 text-xs leading-5 text-fg ${alignClass}`}
                  >
                    {item.opticalLinesKo.join("\n")}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-xs tabular-nums text-fg-3">
                  <span>조명 · {sourceCut.lightingHintKo}</span>
                  {item.saccadeAngleDeg !== null ? (
                    <span>시선 각도 {item.saccadeAngleDeg}°</span>
                  ) : null}
                </div>
              </article>

              <div
                data-testid={`fresh-ideas-scroll-gutter-${item.cutNumber}`}
                className="my-1.5 flex items-center justify-between rounded border border-dashed border-line px-2.5 py-1 font-mono text-xs tabular-nums text-fg-3"
              >
                <span>
                  여백 {item.gutterAfterPx}px · {item.gutterReasonKo}
                </span>
                <span>체류 {item.dwellSeconds}초</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
