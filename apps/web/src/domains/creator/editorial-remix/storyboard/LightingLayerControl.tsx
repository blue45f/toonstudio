import { SunMoon } from "lucide-react";
import { useId } from "react";

import {
  CUT_LIGHTING_PRESET_OPTIONS,
  isLightingAtmosphereElement,
  type CutLightingAtmospherePresetId,
  type CutLightingContrastReport,
  type CutLightingRecommendation,
} from "../../lettering/studio-cut-lighting-atmosphere-seed";
import type { DialogueElementLike } from "../../lettering/studio-dialogue-batch";
import {
  linearGradientPoints,
  radialGradientGeometry,
} from "../../workspace/gradient-engine";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StudioStoryboardCutLightingBarProps {
  readonly cutNumber: number;
  readonly recommendation: CutLightingRecommendation;
  readonly effectivePresetId: CutLightingAtmospherePresetId;
  readonly contrastReport: CutLightingContrastReport;
  readonly disabled?: boolean;
  readonly onSelectPreset: (presetId: CutLightingAtmospherePresetId) => void;
}

export function StudioStoryboardCutLightingBar({
  cutNumber,
  recommendation,
  effectivePresetId,
  contrastReport,
  disabled = false,
  onSelectPreset,
}: StudioStoryboardCutLightingBarProps) {
  return (
    <div
      data-testid={`fresh-ideas-cut-${cutNumber}-lighting-bar`}
      className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-line bg-card p-2"
    >
      <div
        role="group"
        aria-label={`컷 ${cutNumber} 조명 분위기 및 비네팅 프리셋`}
        className="flex flex-wrap items-center gap-1"
      >
        <span className="inline-flex items-center gap-1 pr-1 font-mono text-xs text-fg-3">
          <SunMoon size={12} className="text-accent" aria-hidden />
          조명({recommendation.resolvedShotCode}):
        </span>
        {CUT_LIGHTING_PRESET_OPTIONS.map((opt) => {
          const active = effectivePresetId === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              data-testid={`fresh-ideas-cut-${cutNumber}-lighting-${opt.id}`}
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
        data-testid={`fresh-ideas-cut-${cutNumber}-wcag-badge`}
        className={`rounded border px-2 py-0.5 font-mono text-xs tabular-nums ${
          contrastReport.wcagAaPassed
            ? "border-good/50 bg-good/10 text-good"
            : "border-warn/50 bg-warn/10 text-warn"
        }`}
      >
        WCAG {contrastReport.minContrastRatio}:1 {contrastReport.wcagAaPassed ? "AA 통과" : "점검"}
      </span>
    </div>
  );
}

export function StudioStoryboardAtmosphereBackdropShape({
  frameBgColor,
  element,
  frameWidth,
  frameHeight,
}: {
  readonly frameBgColor?: string;
  readonly element?: DialogueElementLike;
  readonly frameWidth: number;
  readonly frameHeight: number;
}) {
  const gradId = useId();
  const hasAtmo = Boolean(element && isLightingAtmosphereElement(element) && element.gradient);
  if (!frameBgColor && !hasAtmo) return null;

  const bbox = { x: 0, y: 0, width: frameWidth, height: frameHeight };
  const gradient = hasAtmo ? element!.gradient! : null;
  const linearPts = gradient && gradient.type === "linear"
    ? linearGradientPoints(gradient, bbox)
    : null;
  const radialGeom = gradient && gradient.type === "radial"
    ? radialGradientGeometry(bbox)
    : null;

  return (
    <g
      data-testid={
        element ? `fresh-ideas-konva-atmosphere-group-${element.id}` : undefined
      }
      data-lighting-preset={element?.atmospherePresetId ?? "none"}
    >
      {frameBgColor ? (
        <rect x={0} y={0} width={frameWidth} height={frameHeight} fill={frameBgColor} />
      ) : null}
      {gradient ? (
        <>
          <defs>
            {gradient.type === "radial" && radialGeom ? (
              <radialGradient
                id={gradId}
                gradientUnits="userSpaceOnUse"
                cx={radialGeom.center.x}
                cy={radialGeom.center.y}
                r={radialGeom.endRadius}
              >
                {gradient.stops.map((stop, idx) => (
                  <stop
                    key={idx}
                    offset={`${Math.round(stop.offset * 10000) / 100}%`}
                    stopColor={stop.color}
                  />
                ))}
              </radialGradient>
            ) : linearPts ? (
              <linearGradient
                id={gradId}
                gradientUnits="userSpaceOnUse"
                x1={linearPts.start.x}
                y1={linearPts.start.y}
                x2={linearPts.end.x}
                y2={linearPts.end.y}
              >
                {gradient.stops.map((stop, idx) => (
                  <stop
                    key={idx}
                    offset={`${Math.round(stop.offset * 10000) / 100}%`}
                    stopColor={stop.color}
                  />
                ))}
              </linearGradient>
            ) : null}
          </defs>
          <rect
            x={0}
            y={0}
            width={frameWidth}
            height={frameHeight}
            fill={`url(#${gradId})`}
            opacity={element?.opacity ?? 0.55}
          />
        </>
      ) : null}
    </g>
  );
}
