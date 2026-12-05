import { Volume2 } from "lucide-react";
import { useId } from "react";

import type { DialogueElementLike } from "../lettering/studio-dialogue-batch";
import {
  buildSfxElementSvgPathData,
  isSfxTextElement,
  type CutSfxRecommendation,
} from "../lettering/studio-sfx-shot-curve-seed";
import {
  TEXT_PATH_SHAPES,
  type TextPathShape,
} from "../lettering/studio-text-path";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const CURVE_SHAPE_OPTIONS = TEXT_PATH_SHAPES.filter((s) => s.id !== "circleDown");

export interface StudioStoryboardCutSfxBarProps {
  readonly cutNumber: number;
  readonly recommendation: CutSfxRecommendation;
  readonly hasScriptEffect?: boolean;
  readonly selectedPresetId: string | undefined;
  readonly selectedShape: TextPathShape;
  readonly disabled?: boolean;
  readonly onSelectPreset: (presetId: string | null) => void;
  readonly onSelectShape: (shape: TextPathShape) => void;
}

export function StudioStoryboardCutSfxBar({
  cutNumber,
  recommendation,
  hasScriptEffect = false,
  selectedPresetId,
  selectedShape,
  disabled = false,
  onSelectPreset,
  onSelectShape,
}: StudioStoryboardCutSfxBarProps) {
  return (
    <div
      data-testid={`fresh-ideas-cut-${cutNumber}-sfx-bar`}
      className="flex flex-col gap-1.5 rounded-md border border-line bg-card p-2"
    >
      <div
        role="group"
        aria-label={`컷 ${cutNumber} 카메라 샷 맞춤 효과음 추천`}
        className="flex flex-wrap items-center gap-1"
      >
        <span className="inline-flex items-center gap-1 pr-1 font-mono text-xs text-fg-3">
          <Volume2 size={12} className="text-accent" aria-hidden />
          효과음({recommendation.resolvedShotCode}):
        </span>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={!selectedPresetId}
          data-testid={`fresh-ideas-cut-${cutNumber}-sfx-none`}
          onClick={() => onSelectPreset(null)}
          className={`min-h-11 rounded-lg border px-2.5 text-xs ${
            !selectedPresetId
              ? "border-accent bg-raised font-semibold text-fg"
              : "border-line bg-panel text-fg-3 hover:bg-raised"
          } ${MOTION_BTN}`}
        >
          대본 효과음 유지
        </button>
        {recommendation.candidates.map((preset) => {
          const active = selectedPresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              data-testid={`fresh-ideas-cut-${cutNumber}-sfx-chip-${preset.id}`}
              onClick={() => onSelectPreset(preset.id)}
              className={`min-h-11 rounded-lg border px-2.5 text-xs ${
                active
                  ? "border-accent bg-raised font-semibold text-fg"
                  : "border-line bg-panel text-fg-2 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              {preset.text}
            </button>
          );
        })}
      </div>

      {selectedPresetId || hasScriptEffect ? (
        <div
          role="group"
          aria-label={`컷 ${cutNumber} 효과음 곡선 경로 모양`}
          className="flex flex-wrap items-center gap-1"
        >
          <span className="pr-1 font-mono text-xs text-fg-3">곡선 경로:</span>
          {CURVE_SHAPE_OPTIONS.map((opt) => {
            const active = selectedShape === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                data-testid={`fresh-ideas-cut-${cutNumber}-sfx-shape-${opt.id}`}
                onClick={() => onSelectShape(opt.id)}
                className={`min-h-11 rounded-lg border px-2.5 text-xs ${
                  active
                    ? "border-accent bg-raised font-semibold text-fg"
                    : "border-line bg-panel text-fg-3 hover:bg-raised"
                } ${MOTION_BTN}`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function StudioStoryboardSfxShape({ element, frameX, frameY }: {
  readonly element: DialogueElementLike;
  readonly frameX: number;
  readonly frameY: number;
}) {
  const pathId = useId();
  if (!isSfxTextElement(element) || !element.textPath) return null;
  return (
    <g transform={`translate(${(element.x ?? frameX) - frameX} ${(element.y ?? frameY) - frameY}) rotate(${element.rotation ?? 0})`}>
      <defs><path id={pathId} d={buildSfxElementSvgPathData(element)} /></defs>
      <text fontSize={element.fontSize} fontFamily={element.font} fontWeight={element.fontStyle?.includes("bold") ? 700 : 400}
        fill={element.fill ?? "currentColor"} stroke={element.stroke} strokeWidth={element.strokeWidth} paintOrder="stroke">
        <textPath href={`#${pathId}`}>{element.text}</textPath>
      </text>
    </g>
  );
}
