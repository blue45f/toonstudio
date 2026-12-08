import { Crop, Eraser, PenTool, SlidersHorizontal } from "lucide-react";

import {
  INK_PRESSURE_CURVE_PRESETS,
  type InkPressureCurveId,
} from "@toonstudio/studio-brush-platform/pressure-stabilization-presets";

import { Switch } from "@/shared/components/ui/switch";
import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioDetailSection } from "../components/StudioDetailSection";

const INK_SWATCHES = Object.freeze([
  { hex: "#232128", labelKo: "먹선 블랙", labelEn: "Ink black", swatchClass: "bg-fg" },
  { hex: "#4886da", labelKo: "스케치 블루", labelEn: "Sketch blue", swatchClass: "bg-cool" },
  { hex: "#c85a48", labelKo: "주홍 포인트", labelEn: "Vermilion accent", swatchClass: "bg-accent" },
  { hex: "#4a76b0", labelKo: "코발트 채색", labelEn: "Cobalt blue", swatchClass: "bg-good" },
  { hex: "#f4d8c4", labelKo: "웜 스킨톤", labelEn: "Warm skin tone", swatchClass: "bg-warn" },
]);

export interface LayeredStageBrushInspectorProps {
  readonly uid: string;
  readonly tool: "ink-pen" | "eraser" | "region-select";
  readonly brushSizePx: number;
  readonly brushOpacityPct: number;
  readonly stabilizationPct: number;
  readonly pressureThickness: boolean;
  readonly pressureCurveId: InkPressureCurveId;
  readonly selectedColorHex: string;
  readonly onToolChange: (tool: "ink-pen" | "eraser" | "region-select") => void;
  readonly onBrushSizeChange: (size: number) => void;
  readonly onBrushOpacityChange: (opacity: number) => void;
  readonly onStabilizationChange: (percent: number) => void;
  readonly onPressureThicknessChange: (enabled: boolean) => void;
  readonly onPressureCurveChange: (curveId: InkPressureCurveId) => void;
  readonly onColorChange: (hex: string) => void;
}

export function LayeredStageBrushInspector({
  uid,
  tool,
  brushSizePx,
  brushOpacityPct,
  stabilizationPct,
  pressureThickness,
  pressureCurveId,
  selectedColorHex,
  onToolChange,
  onBrushSizeChange,
  onBrushOpacityChange,
  onStabilizationChange,
  onPressureThicknessChange,
  onPressureCurveChange,
  onColorChange,
}: LayeredStageBrushInspectorProps) {
  const bt = useBilingual("LayeredStageBrushInspector");
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-panel p-3.5">
      <p className="text-xs font-bold text-fg">{bt("그리기", "Draw")}</p>
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          aria-pressed={tool === "ink-pen"}
          onClick={() => onToolChange("ink-pen")}
          className={cn(
            "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl border text-xs font-semibold",
            tool === "ink-pen" ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2",
          )}
        >
          <PenTool className="size-4" aria-hidden="true" />
          {bt("잉크 펜", "Ink pen")}
        </button>
        <button
          type="button"
          aria-pressed={tool === "eraser"}
          onClick={() => onToolChange("eraser")}
          className={cn(
            "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl border text-xs font-semibold",
            tool === "eraser" ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2",
          )}
        >
          <Eraser className="size-4" aria-hidden="true" />
          {bt("지우개", "Eraser")}
        </button>
        <button
          type="button"
          aria-pressed={tool === "region-select"}
          onClick={() => onToolChange("region-select")}
          className={cn(
            "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl border text-xs font-semibold",
            tool === "region-select" ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2",
          )}
        >
          <Crop className="size-4" aria-hidden="true" />
          {bt("영역 지정", "Select region")}
        </button>
      </div>

      {tool === "region-select" ? (
        <p className="text-xs leading-5 text-fg-2">
          {bt("캔버스를 드래그해 바꿀 영역을 골라 주세요.", "Drag on the canvas to choose the area to change.")}
        </p>
      ) : <>
      <div className="flex flex-col gap-1 text-xs text-fg-2">
        <label htmlFor={`${uid}-brush-size`} className="flex justify-between">
          <span>{bt("브러시 크기", "Brush size")}</span>
          <span className="font-semibold tabular-nums text-fg">{brushSizePx} px</span>
        </label>
        <input
          id={`${uid}-brush-size`}
          type="range"
          min={1}
          max={64}
          value={brushSizePx}
          onChange={(e) => onBrushSizeChange(Number(e.target.value))}
          className="min-h-11 accent-accent"
        />
      </div>

      <StudioDetailSection
        title={bt("정밀 설정", "Fine controls")}
        icon={<SlidersHorizontal size={16} />}
      >
      <div className="flex flex-col gap-1 text-xs text-fg-2">
        <label htmlFor={`${uid}-brush-opacity`} className="flex justify-between">
          <span>{bt("불투명도", "Opacity")}</span>
          <span className="font-semibold tabular-nums text-fg">{brushOpacityPct}%</span>
        </label>
        <input
          id={`${uid}-brush-opacity`}
          type="range"
          min={10}
          max={100}
          value={brushOpacityPct}
          onChange={(e) => onBrushOpacityChange(Number(e.target.value))}
          className="min-h-11 accent-accent"
        />
      </div>

      <div className="flex flex-col gap-1 text-xs text-fg-2">
        <label htmlFor={`${uid}-brush-stabilize`} className="flex justify-between">
          <span>{bt("선 보정", "Stabilization")}</span>
          <span className="font-semibold tabular-nums text-fg">{stabilizationPct}%</span>
        </label>
        <input
          id={`${uid}-brush-stabilize`}
          type="range"
          min={0}
          max={100}
          value={stabilizationPct}
          onChange={(e) => onStabilizationChange(Number(e.target.value))}
          className="min-h-11 accent-accent"
        />
      </div>

      <div className="flex items-center justify-between gap-2 text-xs text-fg-2">
        <span id={`${uid}-pressure-label`}>{bt("필압으로 두께 조절", "Pressure controls thickness")}</span>
        <Switch
          aria-labelledby={`${uid}-pressure-label`}
          checked={pressureThickness}
          onCheckedChange={onPressureThicknessChange}
        />
      </div>

      <label className="flex flex-col gap-1 text-xs text-fg-2">
        <span>{bt("필압 곡선 프리셋", "Pressure curve preset")}</span>
        <select
          value={pressureCurveId}
          onChange={(e) => {
            const found = INK_PRESSURE_CURVE_PRESETS.find((p) => p.id === e.target.value);
            if (found) onPressureCurveChange(found.id);
          }}
          className="min-h-11 rounded-xl border border-line bg-card px-2.5 text-xs text-fg"
        >
          {INK_PRESSURE_CURVE_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {bt(preset.labelKo, preset.labelEn)}
            </option>
          ))}
        </select>
      </label>
      </StudioDetailSection>

      {tool === "ink-pen" ? <div className="flex flex-col gap-1.5 text-xs text-fg-2">
        <span className="flex justify-between">
          <span>{bt("선택한 색", "Selected color")}</span>
          <code className="font-mono text-fg">{selectedColorHex}</code>
        </span>
        <div className="flex flex-wrap gap-1.5">
          {INK_SWATCHES.map((sw) => (
            <button
              key={sw.hex}
              type="button"
              aria-label={bt(sw.labelKo, sw.labelEn)}
              aria-pressed={selectedColorHex === sw.hex}
              onClick={() => onColorChange(sw.hex)}
              className={cn(
                "grid min-h-11 min-w-11 place-items-center rounded-xl border",
                selectedColorHex === sw.hex ? "border-accent bg-accent-soft" : "border-line bg-card",
              )}
            >
              <span className="size-5 rounded-full border border-line" style={{ backgroundColor: sw.hex }} />
            </button>
          ))}
        </div>
      </div> : null}
      </>}
    </div>
  );
}
