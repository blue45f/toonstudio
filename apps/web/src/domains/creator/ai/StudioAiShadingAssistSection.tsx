import { Compass } from "lucide-react";

import {
  STUDIO_EASE,
  STUDIO_FOCUS_RING,
  STUDIO_TOUCH_TARGET,
} from "../studio-panel-ui";

import type {
  AmbientLightingTemperature,
  ComputedShadingParams,
  LightDirectionPreset,
} from "./studio-ai-shading-assist";

import {
  AMBIENT_TEMPERATURE_BUTTONS,
  LIGHT_DIRECTION_BUTTONS,
  PANEL_CARD_CLASS,
} from "./studio-ai-super-suite-options";

import { cn } from "@/shared/lib/utils";

export interface StudioAiShadingAssistSectionProps {
  readonly idPrefix: string;
  readonly lightDirection: LightDirectionPreset;
  readonly onLightDirectionChange: (next: LightDirectionPreset) => void;
  readonly lightIntensity: number;
  readonly onLightIntensityChange: (next: number) => void;
  readonly lightTemperature: AmbientLightingTemperature;
  readonly onLightTemperatureChange: (next: AmbientLightingTemperature) => void;
  readonly enableRim: boolean;
  readonly onEnableRimChange: (next: boolean) => void;
  readonly computedShading: ComputedShadingParams;
}

export function StudioAiShadingAssistSection({
  idPrefix,
  lightDirection,
  onLightDirectionChange,
  lightIntensity,
  onLightIntensityChange,
  lightTemperature,
  onLightTemperatureChange,
  enableRim,
  onEnableRimChange,
  computedShading,
}: StudioAiShadingAssistSectionProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* 8-Direction Compass */}
        <div className={PANEL_CARD_CLASS}>
          <div
            className="flex items-center gap-1.5 text-[0.75rem] font-bold"
            id={`${idPrefix}-light-direction`}
          >
            <Compass className="size-4 text-accent" aria-hidden />
            <span>가상 광원 방향 (Light Direction)</span>
          </div>
          <div
            role="group"
            aria-labelledby={`${idPrefix}-light-direction`}
            className="grid grid-cols-3 gap-1.5 text-center text-xs font-bold"
          >
            {LIGHT_DIRECTION_BUTTONS.map((btn) => {
              const isSelected = lightDirection === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onLightDirectionChange(btn.id)}
                  className={cn(
                    "rounded-lg border px-2",
                    STUDIO_EASE,
                    STUDIO_FOCUS_RING,
                    STUDIO_TOUCH_TARGET,
                    isSelected
                      ? "border-accent bg-accent text-on-accent shadow-sm"
                      : "border-line bg-card text-fg hover:bg-raised"
                  )}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Light Parameters */}
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-card/60 p-3">
          <span className="text-[0.75rem] font-bold">광원 파라미터 조절</span>

          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <label htmlFor={`${idPrefix}-intensity`} className="text-fg-3">
                빛 강도:
              </label>
              <span className="font-mono font-bold tabular-nums">{lightIntensity}%</span>
            </div>
            <input
              id={`${idPrefix}-intensity`}
              type="range"
              min={20}
              max={100}
              value={lightIntensity}
              onChange={(e) => onLightIntensityChange(Number(e.target.value))}
              className={cn("h-11 w-full accent-accent", STUDIO_FOCUS_RING)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <span id={`${idPrefix}-ambient`} className="text-xs text-fg-3">
              환경광 색온도:
            </span>
            <div
              role="group"
              aria-labelledby={`${idPrefix}-ambient`}
              className="grid grid-cols-2 gap-1 text-xs font-bold sm:grid-cols-4 lg:grid-cols-2"
            >
              {AMBIENT_TEMPERATURE_BUTTONS.map((temp) => {
                const isSelected = lightTemperature === temp.id;
                return (
                  <button
                    key={temp.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onLightTemperatureChange(temp.id)}
                    className={cn(
                      "rounded border px-1.5",
                      STUDIO_EASE,
                      STUDIO_FOCUS_RING,
                      STUDIO_TOUCH_TARGET,
                      isSelected
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-card text-fg hover:bg-raised"
                    )}
                  >
                    {temp.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-lg px-1 text-xs font-bold",
              STUDIO_TOUCH_TARGET,
              "focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent"
            )}
          >
            <input
              type="checkbox"
              checked={enableRim}
              onChange={(e) => onEnableRimChange(e.target.checked)}
              className="size-4 accent-accent"
            />
            <span>외곽선 림라이트 (Rim Light) 강조 활성화</span>
          </label>
        </div>
      </div>

      {/* Shading Vector & Swatches Result */}
      <div className="flex flex-col gap-2 rounded-xl border border-line bg-card/60 p-3.5">
        <span className="text-[0.75rem] font-bold">계산된 셀 음영 벡터 &amp; 컬러 스펙</span>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="flex flex-col items-center rounded-lg border border-line bg-card p-2 text-center">
            <span className="text-xs text-fg-3">
              1차 셀 음영 (투명도 {computedShading.shadow1Opacity})
            </span>
            <div
              aria-hidden
              className="my-1.5 h-6 w-full rounded border border-line/40"
              style={{ backgroundColor: computedShading.shadow1ColorHex }}
            />
            <span className="font-mono text-xs font-bold">
              {computedShading.shadow1ColorHex}
            </span>
          </div>

          <div className="flex flex-col items-center rounded-lg border border-line bg-card p-2 text-center">
            <span className="text-xs text-fg-3">
              2차 딥 음영 (투명도 {computedShading.shadow2Opacity})
            </span>
            <div
              aria-hidden
              className="my-1.5 h-6 w-full rounded border border-line/40"
              style={{ backgroundColor: computedShading.shadow2ColorHex }}
            />
            <span className="font-mono text-xs font-bold">
              {computedShading.shadow2ColorHex}
            </span>
          </div>

          <div className="flex flex-col items-center rounded-lg border border-line bg-card p-2 text-center">
            <span className="text-xs text-fg-3">림라이트 컬러</span>
            {computedShading.rimLightColorHex ? (
              <div
                aria-hidden
                className="my-1.5 h-6 w-full rounded border border-line/40"
                style={{ backgroundColor: computedShading.rimLightColorHex }}
              />
            ) : (
              <div
                aria-hidden
                className="my-1.5 h-6 w-full rounded border border-dashed border-line bg-raised"
              />
            )}
            <span className="font-mono text-xs font-bold">
              {computedShading.rimLightColorHex ?? "없음"}
            </span>
          </div>
        </div>

        <p className="mt-2 rounded bg-raised p-2 font-mono text-xs text-fg-2">
          {computedShading.promptInstruction}
        </p>
      </div>
    </div>
  );
}
