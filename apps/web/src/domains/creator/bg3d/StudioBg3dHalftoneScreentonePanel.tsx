import { Grid, SunMedium, Compass } from "lucide-react";
import React, { useState } from "react";

import {
  HalftoneAngleCompassGlyph,
  HalftonePatternSwatchGlyph,
  LtThreeLayerStackGlyph,
  type ScreentoneVisualPattern,
} from "../components/StudioVisualControlGlyphs";
import {
  SCREENTONE_PRESETS,
  calculateKelvinRgb,
  type ScreentonePatternType,
  type ScreentonePreset,
  type ScreentoneShaderConfig,
} from "../scene-3d/studio-3d-halftone-screentone-shader";
import type { HalftonePattern } from "../studio-halftone";

export interface StudioBg3dHalftoneScreentonePanelProps {
  readonly onApplyScreentoneConfig?: (config: ScreentoneShaderConfig) => void;
}

function mapToHalftoneSwatch(pattern: ScreentonePatternType): HalftonePattern {
  if (pattern === "diagonal-crosshatch") return "cross";
  if (pattern === "horizontal-lines") return "line";
  if (pattern === "stipple-sand") return "star";
  if (pattern === "concentric-rings") return "diamond";
  return "circle";
}

function mapToStackPattern(pattern: ScreentonePatternType): ScreentoneVisualPattern {
  if (pattern === "diagonal-crosshatch") return "crosshatch";
  if (pattern === "horizontal-lines") return "line";
  if (pattern === "stipple-sand") return "stipple";
  return "dot";
}

export function StudioBg3dHalftoneScreentonePanel({
  onApplyScreentoneConfig,
}: StudioBg3dHalftoneScreentonePanelProps): React.JSX.Element {
  const [selectedPresetId, setSelectedPresetId] = useState<string>("shonen-manga-dots");
  const [extractBlackFill, setExtractBlackFill] = useState<boolean>(true);
  const [screentoneEnabled, setScreentoneEnabled] = useState<boolean>(true);
  const [config, setConfig] = useState<ScreentoneShaderConfig>({
    pattern: "manga-dot-grid",
    frequencyLpi: 60,
    angleDegrees: 45,
    dotSizeMax: 0.85,
    threshold: 0.5,
    sharpness: 1.0,
    colorTemperatureKelvin: 6500,
    toneColor: "#111115",
    paperColor: "#ffffff",
  });

  const handleSelectPreset = (preset: ScreentonePreset) => {
    setSelectedPresetId(preset.id);
    const next: ScreentoneShaderConfig = {
      ...config,
      pattern: preset.pattern,
      frequencyLpi: preset.frequencyLpi,
      angleDegrees: preset.angleDegrees,
      dotSizeMax: preset.dotSizeMax,
      threshold: preset.threshold,
      colorTemperatureKelvin: preset.kelvin,
    };
    setConfig(next);
    onApplyScreentoneConfig?.(next);
  };

  const handleKelvinChange = (kelvin: number) => {
    const next = { ...config, colorTemperatureKelvin: kelvin };
    setConfig(next);
    onApplyScreentoneConfig?.(next);
  };

  const kelvinRgb = calculateKelvinRgb(config.colorTemperatureKelvin);
  const rgbColorString = `rgb(${Math.round(kelvinRgb[0] * 255)}, ${Math.round(kelvinRgb[1] * 255)}, ${Math.round(kelvinRgb[2] * 255)})`;
  const previewToneDensity = Math.max(2, Math.min(16, Math.round((config.frequencyLpi / 85) * 14)));
  const previewLineThickness = Math.max(1, Math.min(6, Math.round(1 + config.sharpness * 2)));

  return (
    <div className="flex flex-col gap-3 p-3 text-xs text-fg [word-break:keep-all]">
      <div className="flex items-center justify-between border-b border-line pb-2">
        <div className="flex items-center gap-1.5 font-bold text-fg">
          <Grid className="size-4 text-accent" aria-hidden="true" />
          <span>3D 스크린톤 & 망점 셰이더</span>
        </div>
        <span className="rounded bg-accent/15 px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-accent">
          {config.frequencyLpi}선 / {config.angleDegrees}°
        </span>
      </div>

      {/* Live 3-Layer Stack Visual Preview (외곽선 + 먹베타 + 스크린톤) */}
      <div
        data-testid="bg3d-lt-three-layer-preview"
        className="space-y-2 rounded-xl border border-line bg-card p-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-fg">실시간 3층 셰이더 분해 (외곽선 + 먹베타 + 스크린톤)</span>
          <HalftoneAngleCompassGlyph angle={config.angleDegrees} mode="mono" className="size-10" />
        </div>
        <LtThreeLayerStackGlyph
          lineThickness={previewLineThickness}
          lineThreshold={config.threshold}
          extractBlackFill={extractBlackFill}
          blackFillThreshold={config.threshold * 0.45}
          toneDensity={previewToneDensity}
          screentone={screentoneEnabled}
          screentoneAngle={config.angleDegrees}
          screentonePattern={mapToStackPattern(config.pattern)}
          kelvinCssColor={rgbColorString}
        />
        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-line/70 bg-panel px-2.5">
            <span className="text-fg-2">먹베타 그림자 추출</span>
            <input
              type="checkbox"
              data-testid="bg3d-black-fill-toggle"
              checked={extractBlackFill}
              onChange={(e) => setExtractBlackFill(e.target.checked)}
              className="size-4 accent-accent"
            />
          </label>
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-line/70 bg-panel px-2.5">
            <span className="text-fg-2">도트 스크린톤</span>
            <input
              type="checkbox"
              data-testid="bg3d-screentone-toggle"
              checked={screentoneEnabled}
              onChange={(e) => setScreentoneEnabled(e.target.checked)}
              className="size-4 accent-accent"
            />
          </label>
        </div>
      </div>

      {/* Visual Preset Swatch Cards */}
      <div className="grid grid-cols-2 gap-1.5">
        {SCREENTONE_PRESETS.map((preset) => {
          const presetRgb = calculateKelvinRgb(preset.kelvin);
          const presetColor = `rgb(${Math.round(presetRgb[0] * 255)}, ${Math.round(presetRgb[1] * 255)}, ${Math.round(presetRgb[2] * 255)})`;
          const selected = selectedPresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={selected}
              data-testid={`bg3d-screentone-preset-${preset.id}`}
              onClick={() => handleSelectPreset(preset)}
              className={`flex min-h-11 flex-col items-stretch gap-1.5 rounded-lg border p-2 text-left transition-colors duration-150 motion-reduce:transition-none ${
                selected
                  ? "border-accent bg-accent/10 font-bold text-accent shadow-sm"
                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <HalftonePatternSwatchGlyph
                  pattern={mapToHalftoneSwatch(preset.pattern)}
                  mode="mono"
                  dotSize={Math.max(3, Math.round(10 - preset.frequencyLpi * 0.08))}
                  angle={preset.angleDegrees}
                  strength={Math.round(preset.dotSizeMax * 100)}
                  className="h-6 w-9"
                />
                <span className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums text-fg-3">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-full border border-line"
                    style={{ backgroundColor: presetColor }}
                  />
                  {preset.frequencyLpi}L · {preset.angleDegrees}°
                </span>
              </div>
              <span className="text-xs leading-tight">{preset.name}</span>
              <span className="line-clamp-1 text-[11px] font-normal text-fg-3">{preset.description}</span>
            </button>
          );
        })}
      </div>

      {/* Kelvin Color Temperature Control */}
      <div className="flex flex-col gap-2 rounded-lg border border-line bg-card p-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-bold text-fg">
            <SunMedium className="size-3.5 text-accent" aria-hidden="true" />
            <span className="text-xs">조명 색온도 (Color Temperature)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div
              className="size-3 rounded-full border border-line shadow-xs"
              style={{ backgroundColor: rgbColorString }}
            />
            <span className="font-mono text-xs font-bold tabular-nums text-fg">{config.colorTemperatureKelvin}K</span>
          </div>
        </div>

        <input
          type="range"
          min="1800"
          max="9500"
          step="100"
          aria-label="조명 색온도"
          value={config.colorTemperatureKelvin}
          onChange={(e) => handleKelvinChange(parseInt(e.target.value, 10))}
          className="h-9 w-full cursor-pointer accent-accent"
        />
        <div className="flex justify-between text-xs tabular-nums text-fg-3">
          <span>촛불 (1800K)</span>
          <span>노을 (3200K)</span>
          <span>정오 태양 (5500K)</span>
          <span>푸른 달빛 (8500K)</span>
        </div>
      </div>

      {/* Manual Fine Tuning */}
      <div className="flex flex-col gap-2 rounded-lg border border-line bg-card p-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs text-fg-2">망점 선수 (LPI Density):</span>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min="20"
              max="85"
              step="5"
              aria-label="망점 선수"
              value={config.frequencyLpi}
              onChange={(e) => {
                const next = { ...config, frequencyLpi: parseInt(e.target.value, 10) };
                setConfig(next);
                onApplyScreentoneConfig?.(next);
              }}
              className="h-9 w-24 cursor-pointer accent-accent"
            />
            <span className="w-8 text-right font-mono text-xs font-bold tabular-nums text-fg">{config.frequencyLpi}L</span>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs text-fg-2">스크린톤 각도:</span>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min="0"
              max="90"
              step="15"
              aria-label="스크린톤 각도"
              value={config.angleDegrees}
              onChange={(e) => {
                const next = { ...config, angleDegrees: parseInt(e.target.value, 10) };
                setConfig(next);
                onApplyScreentoneConfig?.(next);
              }}
              className="h-9 w-24 cursor-pointer accent-accent"
            />
            <span className="w-8 text-right font-mono text-xs font-bold tabular-nums text-fg">{config.angleDegrees}°</span>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => onApplyScreentoneConfig?.(config)}
        className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-accent py-2 text-xs font-bold text-on-accent shadow-sm transition-colors duration-150 hover:bg-accent/90 motion-reduce:transition-none"
      >
        <Compass className="size-3.5" aria-hidden="true" />
        <span>3D 장면에 스크린톤 셰이더 적용</span>
      </button>
    </div>
  );
}
