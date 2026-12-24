/**
 * StudioLayerTonePanel.tsx
 *
 * Clip Studio Paint Layer Properties: Tone (레이어 속성: 톤 / 스크린톤).
 * Converts the selected layer into high-fidelity manga screentones with configurable
 * line screen frequency (선수), dot pattern shapes (원/선/마름모/격자/별모양), angle, density, and invert.
 */

import { Grid, Compass } from "lucide-react";
import { useRef } from "react";

import { HalftonePatternTileIcon } from "../components/StudioDrawingConceptIcons";
import {
  DEFAULT_HALFTONE,
  HALFTONE_ANGLE_RANGE,
  HALFTONE_DOT_RANGE,
  HALFTONE_STRENGTH_RANGE,
  isIdentityHalftone,
  normalizeHalftone,
  type Halftone,
  type HalftonePattern,
} from "../studio-halftone";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const LABEL_ROW = "flex items-center justify-between gap-2 text-xs text-fg-2";
const RANGE_CLASS = "w-24 accent-accent cursor-pointer";
const READOUT_CLASS = "w-9 text-right text-xs tabular-nums text-fg-3";
const CHIP_CLASS =
  "rounded-md border border-line bg-card px-2 py-0.5 text-xs text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

const PATTERN_OPTIONS: ReadonlyArray<{
  id: HalftonePattern;
  label: readonly [ko: string, en: string];
  tip: readonly [ko: string, en: string];
}> = [
  { id: "circle", label: ["원형 (Circle)", "Circle"], tip: ["표준 만화 원형 도트 망점", "Standard round manga dots"] },
  { id: "line", label: ["선형 (Line)", "Line"], tip: ["만화/신문 단방향 하프톤 라인", "Lines in one direction, as in manga and newspapers"] },
  { id: "diamond", label: ["마름모 (Diamond)", "Diamond"], tip: ["다이아몬드 능형 망점", "Diamond-shaped dots"] },
  { id: "cross", label: ["격자 (Cross)", "Cross"], tip: ["십자 크로스 해치 망점", "Crosshatched dots"] },
  { id: "star", label: ["별모양 (Star)", "Star"], tip: ["네모 별 모양의 아스트로이드 망점", "Four-pointed star dots"] },
];

const MODE_OPTIONS: ReadonlyArray<{
  id: Halftone["mode"];
  label: readonly [ko: string, en: string];
}> = [
  { id: "mono", label: ["모노크롬 (흑백)", "Black and white"] },
  { id: "cmyk", label: ["컬러 (CMYK)", "Color (CMYK)"] },
];

const FREQUENCY_PRESETS: ReadonlyArray<{
  label: readonly [ko: string, en: string];
  dotSize: number;
  tip: readonly [ko: string, en: string];
}> = [
  { label: ["85L (초미세)", "85L (very fine)"], dotSize: 2, tip: ["고해상도 초미세 톤", "Very fine tone for high resolution"] },
  { label: ["60L (만화 표준)", "60L (manga standard)"], dotSize: 4, tip: ["소년/순정 만화 인쇄 표준 톤", "Standard tone for printed manga"] },
  { label: ["42L (중간)", "42L (medium)"], dotSize: 7, tip: ["중간 입자 만화 스크린톤", "Medium manga screentone"] },
  { label: ["28L (굵은 도트)", "28L (large dots)"], dotSize: 10, tip: ["레트로 팝아트 굵은 망점", "Large retro pop-art dots"] },
];

export function StudioLayerTonePanel({
  value,
  disabled,
  onChange,
}: {
  readonly value?: Halftone;
  readonly disabled?: boolean;
  readonly onChange: (next: Halftone) => void;
}) {
  const bt = useBilingual("studio.layerTone");
  const current = normalizeHalftone(value);
  const isEnabled = !isIdentityHalftone(current);
  const patternRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const modeRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const patch = (partial: Partial<Halftone>): void => {
    const effectiveStrength =
      partial.strength !== undefined
        ? partial.strength
        : current.strength > 0
          ? current.strength
          : 85;
    onChange(normalizeHalftone({ ...current, ...partial, strength: effectiveStrength }));
  };

  const handleToggle = (): void => {
    if (isEnabled) {
      onChange(normalizeHalftone({ ...current, strength: 0 }));
    } else {
      onChange(
        normalizeHalftone({
          ...DEFAULT_HALFTONE,
          strength: 85,
          mode: "mono",
          dotSize: 4,
          angle: 45,
          pattern: "circle",
        }),
      );
    }
  };

  const handlePatternKeyDown = (
    index: number,
    event: React.KeyboardEvent<HTMLButtonElement>,
  ): void => {
    if (disabled) return;
    const count = PATTERN_OPTIONS.length;
    let nextIndex = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % count;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = count - 1;
    }
    if (nextIndex >= 0) {
      event.preventDefault();
      patch({ pattern: PATTERN_OPTIONS[nextIndex]!.id });
      patternRefs.current[nextIndex]?.focus();
    }
  };

  const handleModeKeyDown = (
    index: number,
    event: React.KeyboardEvent<HTMLButtonElement>,
  ): void => {
    if (disabled) return;
    const count = MODE_OPTIONS.length;
    let nextIndex = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % count;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + count) % count;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = count - 1;
    }
    if (nextIndex >= 0) {
      event.preventDefault();
      patch({ mode: MODE_OPTIONS[nextIndex]!.id });
      modeRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div className="rounded-xl border border-line bg-panel/40 p-3 space-y-2 select-none text-xs">
      {/* Header & Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Grid size={14} className="text-accent shrink-0" aria-hidden />
          <span className="font-semibold text-fg truncate">{bt("스크린톤 (Tone)", "Screentone")}</span>
        </div>

        <button
          type="button"
          onClick={handleToggle}
          disabled={disabled}
          aria-pressed={isEnabled}
          className={cn(
            "rounded-md border px-2 py-0.5 text-xs font-medium transition-colors",
            isEnabled
              ? "border-accent bg-accent/15 text-accent"
              : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg",
            disabled && "cursor-not-allowed opacity-50",
          )}
        >
          {isEnabled ? bt("톤 On", "Tone on") : bt("톤 Off", "Tone off")}
        </button>
      </div>

      {isEnabled && (
        <div className="space-y-2 pt-1 border-t border-line/40">
          {/* Quick Frequency Presets */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <Compass size={11} className="text-accent shrink-0" aria-hidden />
            {FREQUENCY_PRESETS.map((preset) => {
              const active = current.dotSize === preset.dotSize;
              return (
                <button
                  key={preset.dotSize}
                  type="button"
                  onClick={() => patch({ dotSize: preset.dotSize })}
                  disabled={disabled}
                  title={bt(preset.tip[0], preset.tip[1])}
                  aria-pressed={active}
                  className={cn(
                    CHIP_CLASS,
                    active && "border-accent bg-accent/15 text-fg font-medium",
                  )}
                >
                  {bt(preset.label[0], preset.label[1])}
                </button>
              );
            })}
          </div>

          {/* Dot Pattern Shape */}
          <div className="space-y-1">
            <p className="text-xs text-fg-3">{bt("망점 모양", "Dot shape")}</p>
            <div
              className="grid grid-cols-5 gap-1"
              role="radiogroup"
              aria-label={bt("망점 형태", "Dot shape")}
            >
              {PATTERN_OPTIONS.map((opt, index) => {
                const active = (current.pattern ?? "circle") === opt.id;
                const shortName = bt(opt.label[0].split(" ")[0] ?? opt.label[0], opt.label[1]);
                return (
                  <button
                    key={opt.id}
                    ref={(el) => {
                      patternRefs.current[index] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={shortName}
                    tabIndex={active ? 0 : -1}
                    onClick={() => patch({ pattern: opt.id })}
                    onKeyDown={(e) => handlePatternKeyDown(index, e)}
                    disabled={disabled}
                    title={bt(opt.tip[0], opt.tip[1])}
                    className={cn(
                      "flex flex-col items-center gap-0.5 rounded border px-1 py-1 text-xs text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                      active
                        ? "border-accent bg-accent/15 text-fg font-medium"
                        : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg",
                    )}
                  >
                    <HalftonePatternTileIcon kind={opt.id} className="size-4 shrink-0" />
                    <span className="truncate">{shortName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Line Frequency (dotSize) Slider */}
          <div className={LABEL_ROW}>
            <label htmlFor="tone-dot-size" className="text-xs">
              {bt("망점 간격 · 크기", "Dot spacing · size")}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="tone-dot-size"
                type="range"
                min={HALFTONE_DOT_RANGE.min}
                max={HALFTONE_DOT_RANGE.max}
                step={HALFTONE_DOT_RANGE.step}
                value={current.dotSize}
                disabled={disabled}
                onChange={(e) => patch({ dotSize: Number(e.target.value) })}
                className={RANGE_CLASS}
                aria-label={bt("망점 크기 조절", "Dot size")}
              />
              <span className={READOUT_CLASS}>{current.dotSize}px</span>
            </div>
          </div>

          {/* Angle Slider */}
          <div className="space-y-0.5">
            <div className={LABEL_ROW}>
              <label htmlFor="tone-angle" className="text-xs">
                {bt("배치 각도", "Angle")}
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="tone-angle"
                  type="range"
                  min={HALFTONE_ANGLE_RANGE.min}
                  max={HALFTONE_ANGLE_RANGE.max}
                  step={HALFTONE_ANGLE_RANGE.step}
                  value={current.angle}
                  disabled={disabled}
                  onChange={(e) => patch({ angle: Number(e.target.value) })}
                  className={RANGE_CLASS}
                  aria-label={bt("망점 각도 조절", "Dot angle")}
                />
                <span className={READOUT_CLASS}>{current.angle}°</span>
              </div>
            </div>
            <p className="text-[11px] leading-snug text-fg-3">
              {bt("45°는 화면 줄무늬(모아레) 겹침 현상을 줄여주는 표준 인쇄 각도예요.", "45° is the standard print angle. It reduces moiré stripes.")}
            </p>
          </div>

          {/* Density / Strength Slider */}
          <div className={LABEL_ROW}>
            <label htmlFor="tone-strength" className="text-xs">
              {bt("망점 진하기(농도)", "Dot density")}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="tone-strength"
                type="range"
                min={HALFTONE_STRENGTH_RANGE.min}
                max={HALFTONE_STRENGTH_RANGE.max}
                step={HALFTONE_STRENGTH_RANGE.step}
                value={current.strength}
                disabled={disabled}
                onChange={(e) => patch({ strength: Number(e.target.value) })}
                className={RANGE_CLASS}
                aria-label={bt("망점 농도 조절", "Dot density")}
              />
              <span className={READOUT_CLASS}>{current.strength}%</span>
            </div>
          </div>

          {/* Mode Switch (Mono / CMYK) & Invert Toggle */}
          <div className="flex items-center justify-between pt-1 text-xs">
            <span className="text-fg-3">{bt("표현 방식", "Color mode")}</span>
            <div className="flex items-center gap-1">
              <div
                className="flex items-center gap-1"
                role="radiogroup"
                aria-label={bt("톤 표현 방식", "Tone color mode")}
              >
                {MODE_OPTIONS.map((modeOpt, index) => {
                  const active = current.mode === modeOpt.id;
                  return (
                    <button
                      key={modeOpt.id}
                      ref={(el) => {
                        modeRefs.current[index] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      tabIndex={active ? 0 : -1}
                      onClick={() => patch({ mode: modeOpt.id })}
                      onKeyDown={(e) => handleModeKeyDown(index, e)}
                      disabled={disabled}
                      className={cn(
                        "px-2 py-0.5 rounded text-xs transition-colors border focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                        active
                          ? "bg-accent/15 text-fg border-accent font-medium"
                          : "bg-card text-fg-3 border-line hover:bg-raised",
                      )}
                    >
                      {bt(modeOpt.label[0], modeOpt.label[1])}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-label={bt("망점 반전", "Invert dots")}
                aria-pressed={current.invert === true}
                disabled={disabled}
                onClick={() => patch({ invert: current.invert === true ? undefined : true })}
                title={bt("어두운 배경 위에 밝은 점이 찍히도록 반전해요", "Inverts the tone so light dots show on a dark background")}
                className={cn(
                  "inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs transition-colors border focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                  current.invert === true
                    ? "bg-accent/15 text-fg border-accent font-medium"
                    : "bg-card text-fg-3 border-line hover:bg-raised",
                )}
              >
                <HalftonePatternTileIcon kind="invert" className="size-3.5 shrink-0" />
                <span>{bt("반전", "Invert")}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

