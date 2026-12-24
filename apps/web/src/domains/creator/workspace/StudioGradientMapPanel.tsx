import { RotateCcw } from "lucide-react";
import { useState } from "react";

import type { ImageFilterSectionProps } from "../filter/StudioImageFilterSection";
import { STUDIO_GRADIENT_EDITOR_MAX_STOPS, createCustomGradientModel, rgbToHex, type StudioCustomGradientModel } from "../drawing/studio-gradient-map";
import { hexToRgb } from "../color/studio-intermediate-color";
import { StudioGradientMapPresetLibrary } from "../filter/StudioGradientMapPresetLibrary";
import { gradientMapFromFilterParams, gradientMapToFilterParams } from "../filter/studio-gradient-map-params";
import type { StudioAdjustmentEntry } from "../filter/adjustment-stack";
import { DEFAULT_GRADIENT_MAP, GRADIENT_MAP_PRESETS, normalizeGradientMap, type GradientMap } from "./gradient-map";
import { gradientMapPresetCopy } from "../gradient/gradient-names";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const CHIP_CLASS = "min-h-9 rounded-md border border-line px-2 text-xs font-semibold text-on-scrim [text-shadow:0_1px_2px_black] hover:border-line-strong";
const SMALL_BUTTON = buttonClass({ size: "sm", variant: "quiet" });

function gradientCss(map: GradientMap): string {
  return `linear-gradient(to right, ${map.stops.map((s) => `${s.color} ${s.pos * 100}%`).join(", ")})`;
}

export function StudioGradientMapPanel({
  value,
  onChange,
  onReset,
  canReset,
}: {
  value: GradientMap;
  onChange: (map: GradientMap) => void;
  onReset?: () => void;
  canReset?: boolean;
}): React.ReactElement {
  const bt = useBilingual("StudioGradientMapPanel");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const model = createCustomGradientModel(value.stops.map((s) => ({ position: s.pos, color: hexToRgb(s.color) })));

  function commit(next: StudioCustomGradientModel) {
    onChange(normalizeGradientMap({ stops: next.stops.map((s) => ({ pos: s.position, color: rgbToHex(...s.color) })) }));
  }

  function addStop() {
    let widest = 0;
    let startIndex = 0;
    model.stops.forEach((stop, index) => {
      const next = model.stops[index + 1];
      if (next && next.position - stop.position > widest) {
        widest = next.position - stop.position;
        startIndex = index;
      }
    });
    const a = model.stops[startIndex];
    const b = model.stops[startIndex + 1];
    if (!a || !b || widest <= 0) return;
    commit(model.addStop({
      position: (a.position + b.position) / 2,
      color: [(a.color[0] + b.color[0]) / 2, (a.color[1] + b.color[1]) / 2, (a.color[2] + b.color[2]) / 2],
    }));
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-fg-2">{bt("그라데이션 맵", "Gradient map")}</span>
        {onReset && <button type="button" className={SMALL_BUTTON} disabled={!canReset} onClick={onReset}>
          <RotateCcw className="size-3.5" />{bt("초기화", "Reset")}
        </button>}
      </div>
      <div className="space-y-0.5">
        <div className="flex justify-between text-[11px] text-fg-3">
          <span>{bt("어두운 곳(0%)", "Dark (0%)")}</span>
          <span>{bt("중간톤", "Midtones")}</span>
          <span>{bt("밝은 곳(100%)", "Light (100%)")}</span>
        </div>
        <div aria-hidden="true" className="h-4 w-full rounded border border-line" style={{ backgroundImage: gradientCss(value) }} />
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {GRADIENT_MAP_PRESETS.map((preset) => ({ ...preset, ...gradientMapPresetCopy(bt, preset) })).map((preset) => (
          <button key={preset.id} type="button" onClick={() => onChange(preset.map)} title={preset.tip}
            style={{ backgroundImage: gradientCss(preset.map) }} className={CHIP_CLASS}>
            {preset.label}
          </button>
        ))}
      </div>
      {value.stops.map((stop, index) => {
        const previous = value.stops[index - 1];
        const next = value.stops[index + 1];
        const endpoint = !previous || !next;
        return (
          <div key={index} className="flex items-center gap-2">
            <input type="color" value={stop.color} aria-label={`${bt("지점 색상", "Stop color")} ${index + 1}`}
              onChange={(e) => commit(model.recolorStop(index, hexToRgb(e.target.value)))}
              className="size-9 shrink-0 rounded border border-line bg-card p-0" />
            <input type="range" min={(previous?.pos ?? 0) * 100} max={(next?.pos ?? 1) * 100}
              step="0.1" value={stop.pos * 100} disabled={endpoint}
              aria-label={`${bt("지점 위치", "Stop position")} ${index + 1}`} aria-valuetext={`${+(stop.pos * 100).toFixed(1)}%`}
              onChange={(e) => commit(model.moveStop(index, e.currentTarget.valueAsNumber / 100))}
              className="min-w-0 flex-1 accent-accent" />
            <span className="w-12 text-right text-xs tabular-nums">{+(stop.pos * 100).toFixed(1)}%</span>
            <button type="button" className={SMALL_BUTTON} disabled={endpoint}
              aria-label={`${bt("지점 삭제", "Remove stop")} ${index + 1}`}
              onClick={() => commit(model.removeStop(index))}>{bt("삭제", "Remove")}</button>
          </div>
        );
      })}
      <button type="button" className={SMALL_BUTTON} onClick={addStop} disabled={value.stops.length >= STUDIO_GRADIENT_EDITOR_MAX_STOPS}>
        {bt("색상 지점 추가", "Add color stop")}
      </button>
      <button type="button" className={SMALL_BUTTON} aria-expanded={libraryOpen} onClick={() => setLibraryOpen(!libraryOpen)}>
        {bt("내 프리셋", "My presets")}
      </button>
      {libraryOpen && <StudioGradientMapPresetLibrary value={value} onChange={onChange} />}
    </div>
  );
}

export function StudioSmartGradientMapPanel({ params, onChange }: {
  params: StudioAdjustmentEntry["params"];
  onChange: (params: StudioAdjustmentEntry["params"]) => void;
}) {
  return (
    <StudioGradientMapPanel value={gradientMapFromFilterParams(params) ?? DEFAULT_GRADIENT_MAP}
      onChange={(map) => onChange(gradientMapToFilterParams(map))} />
  );
}

export function StudioGradientMapSection({ selected, onPatch }: ImageFilterSectionProps) {
  return (
    <StudioGradientMapPanel
      value={normalizeGradientMap(selected.gradientMap)}
      onChange={(gradientMap) => onPatch({ gradientMap })}
      canReset={selected.gradientMap != null}
      onReset={() => onPatch({ gradientMap: undefined })}
    />
  );
}
