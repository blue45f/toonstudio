import { Scan } from "lucide-react";
import { useId, type ReactNode } from "react";

import {
  classifyGutterPacingBeat,
  CUT_PANEL_SLANT_PRESET_OPTIONS,
  formatSvgPolygonPoints,
  PACING_BEAT_LABEL_KO,
  type CutPanelSlantPresetId,
  type CutSlantGutterRecommendation,
} from "../../lettering/studio-cut-panel-slant-gutter-seed";
import type { DialogueElementLike } from "../../lettering/studio-dialogue-batch";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StudioStoryboardCutSlantBarProps {
  readonly cutNumber: number;
  readonly recommendation: CutSlantGutterRecommendation;
  readonly effectivePresetId: CutPanelSlantPresetId;
  readonly effectiveGutterPx: number;
  readonly disabled?: boolean;
  readonly onSelectPreset: (presetId: CutPanelSlantPresetId) => void;
}

export function StudioStoryboardCutSlantBar({
  cutNumber,
  recommendation,
  effectivePresetId,
  effectiveGutterPx,
  disabled = false,
  onSelectPreset,
}: StudioStoryboardCutSlantBarProps) {
  const beat = classifyGutterPacingBeat(effectiveGutterPx);
  const beatLabel = PACING_BEAT_LABEL_KO[beat];

  return (
    <div
      data-testid={`fresh-ideas-cut-${cutNumber}-slant-bar`}
      className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-line bg-card p-2"
    >
      <div
        role="group"
        aria-label={`컷 ${cutNumber} 사선 폴리곤 프레임 프리셋`}
        className="flex flex-wrap items-center gap-1"
      >
        <span className="inline-flex items-center gap-1 pr-1 font-mono text-xs text-fg-3">
          <Scan size={12} className="text-accent" aria-hidden />
          컷구도({recommendation.resolvedShotCode}):
        </span>
        {CUT_PANEL_SLANT_PRESET_OPTIONS.map((opt) => {
          const active = effectivePresetId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              data-testid={`fresh-ideas-cut-${cutNumber}-slant-${opt.id}`}
              onClick={() => onSelectPreset(opt.id)}
              className={`min-h-11 rounded-lg border px-2.5 text-xs ${
                active
                  ? "border-accent bg-raised font-semibold text-fg"
                  : "border-line bg-panel text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              {opt.labelKo}
            </button>
          );
        })}
      </div>

      <span
        data-testid={`fresh-ideas-cut-${cutNumber}-gutter-badge`}
        className="rounded border border-accent/40 bg-panel px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2"
      >
        여백 {effectiveGutterPx}px · {beatLabel}
      </span>
    </div>
  );
}

export function StudioStoryboardFrameClipGroup({
  cutNumber,
  frame,
  frameWidth,
  frameHeight,
  children,
}: {
  readonly cutNumber: number;
  readonly frame: DialogueElementLike;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly children: ReactNode;
}) {
  const clipId = useId();
  const hasPoly = Boolean(frame.points && frame.points.length >= 6);
  const polyAttr = hasPoly
    ? formatSvgPolygonPoints(frame.points!)
    : `0,0 ${frameWidth},0 ${frameWidth},${frameHeight} 0,${frameHeight}`;
  const presetId = frame.slantPresetId ?? (hasPoly ? "dutch-right" : "rect");

  return (
    <>
      {hasPoly ? (
        <defs>
          <clipPath id={clipId}>
            <polygon points={polyAttr} />
          </clipPath>
        </defs>
      ) : null}
      <g
        data-testid={`fresh-ideas-konva-frame-clip-${cutNumber}`}
        data-slant-preset={presetId}
        clipPath={hasPoly ? `url(#${clipId})` : undefined}
      >
        {children}
      </g>
      {hasPoly ? (
        <polygon
          data-testid={`fresh-ideas-konva-frame-poly-${cutNumber}`}
          points={polyAttr}
          fill="none"
          stroke="var(--color-fg)"
          strokeWidth={4}
          strokeLinejoin="round"
        />
      ) : null}
    </>
  );
}
