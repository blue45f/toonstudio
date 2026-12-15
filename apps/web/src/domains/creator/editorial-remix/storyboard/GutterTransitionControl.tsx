import { ArrowDownUp } from "lucide-react";
import { useId } from "react";

import {
  CUT_GUTTER_TRANSITION_PRESET_OPTIONS,
  getGutterTransitionLabelKo,
  isGutterTransitionElement,
  type CutGutterTransitionPresetId,
  type CutGutterTransitionRecommendation,
} from "../../lettering/studio-cut-gutter-transition-seed";
import type { DialogueElementLike } from "../../lettering/studio-dialogue-batch";
import { linearGradientPoints } from "../../workspace/gradient-engine";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StudioStoryboardCutGutterTransitionBarProps {
  readonly cutNumber: number;
  readonly recommendation: CutGutterTransitionRecommendation;
  readonly effectivePresetId: CutGutterTransitionPresetId;
  readonly disabled?: boolean;
  readonly onSelectPreset: (presetId: CutGutterTransitionPresetId) => void;
}

export function StudioStoryboardCutGutterTransitionBar({
  cutNumber,
  recommendation,
  effectivePresetId,
  disabled = false,
  onSelectPreset,
}: StudioStoryboardCutGutterTransitionBarProps) {
  return (
    <div
      data-testid={`fresh-ideas-cut-${cutNumber}-transition-bar`}
      className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-line bg-card p-2"
    >
      <div
        role="group"
        aria-label={`컷 ${cutNumber} 스크롤 여백 전환 브리지 프리셋`}
        className="flex flex-wrap items-center gap-1"
      >
        <span className="inline-flex items-center gap-1 pr-1 font-mono text-xs text-fg-3">
          <ArrowDownUp size={12} className="text-accent" aria-hidden />
          여백브리지({recommendation.isFinalCut ? "엔딩" : `${cutNumber}→${cutNumber + 1}`}):
        </span>
        {CUT_GUTTER_TRANSITION_PRESET_OPTIONS.map((opt) => {
          const active = effectivePresetId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              data-testid={`fresh-ideas-cut-${cutNumber}-transition-${opt.id}`}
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

      <span className="font-mono text-xs text-fg-3">{recommendation.labelKo} 추천</span>
    </div>
  );
}

export function StudioStoryboardGutterBridgePreview({
  cutNumber,
  element,
}: {
  readonly cutNumber: number;
  readonly element?: DialogueElementLike;
}) {
  const gradId = useId();
  if (!element || !isGutterTransitionElement(element) || !element.gradient) {
    return null;
  }

  const width = element.width ?? 720;
  const height = element.height ?? 220;
  const bbox = { x: 0, y: 0, width, height };
  const linearPts = linearGradientPoints(element.gradient, bbox);
  const presetLabel = getGutterTransitionLabelKo(element.gutterTransitionPresetId);

  return (
    <div
      data-testid={`fresh-ideas-konva-gutter-bridge-${cutNumber}`}
      data-transition-preset={element.gutterTransitionPresetId ?? "none"}
      className="flex flex-col gap-1 rounded-md border border-dashed border-accent/50 bg-panel px-2.5 py-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-xs tabular-nums text-fg-2">
        <span>{element.name ?? `여백 브리지 · ${presetLabel}`}</span>
        <span>
          무클리핑 {width}×{height}px
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`컷 ${cutNumber} 스크롤 여백 전환 브리지 프리뷰`}
        className="h-7 w-full overflow-hidden rounded border border-line bg-card"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient
            id={gradId}
            gradientUnits="userSpaceOnUse"
            x1={linearPts.start.x}
            y1={linearPts.start.y}
            x2={linearPts.end.x}
            y2={linearPts.end.y}
          >
            {element.gradient.stops.map((stop, idx) => (
              <stop
                key={idx}
                offset={`${Math.round(stop.offset * 10000) / 100}%`}
                stopColor={stop.color}
              />
            ))}
          </linearGradient>
        </defs>
        <rect
          x={0}
          y={0}
          width={width}
          height={height}
          fill={`url(#${gradId})`}
          opacity={element.opacity ?? 0.85}
        />
      </svg>
    </div>
  );
}
