/**
 * Studio Halftone Panel
 * 선택된 이미지의 컬러 하프톤(Halftone) 인스펙터 — 시각 스와치 기반 5종 망점 패턴 +
 * 망점 반전 + 원클릭 코믹 프리셋 스와치 + 0°–90° 각도 컴퍼스 다이얼 + 슬라이더.
 * studio-halftone 엔진의 Halftone을 props로 읽고 onPatch/onApplyPreset/onReset으로만 쓴다.
 */
import { RotateCcw } from "lucide-react";

import { StudioImageFilterSection, type ImageFilterSectionProps } from "./filter/StudioImageFilterSection";
import {
  HalftoneAngleCompassGlyph,
  HalftoneInvertSwatchGlyph,
  HalftonePatternSwatchGlyph,
} from "./components/StudioVisualControlGlyphs";
import {
  HALFTONE_ANGLE_RANGE,
  HALFTONE_DOT_RANGE,
  HALFTONE_PRESETS,
  HALFTONE_STRENGTH_RANGE,
  isIdentityHalftone,
  type Halftone,
  type HalftonePattern,
  normalizeHalftone,
} from "./studio-halftone";
import {
  PANEL_LABEL_ROW,
  STUDIO_FOCUS_RING,
  StudioSliderRow,
  StudioToggleChip,
} from "./studio-panel-ui";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

const HALFTONE_MODE_OPTIONS: readonly { readonly mode: Halftone["mode"]; readonly label: string; readonly tip: string }[] = [
  { mode: "cmyk", label: "CMYK 컬러", tip: "C·M·Y·K 네 채널을 각도별 망점으로 찍어 컬러 인쇄 질감을 냅니다." },
  { mode: "mono", label: "흑백", tip: "휘도를 단일 흑색 망점으로 바꿔 흑백 스크린톤 느낌을 냅니다." },
];

const HALFTONE_PATTERN_OPTIONS: readonly { readonly pattern: HalftonePattern; readonly label: string; readonly tip: string }[] = [
  { pattern: "circle", label: "원형", tip: "클래식 원형 스크린톤 도트" },
  { pattern: "line", label: "선형", tip: "평행 선으로 명암을 표현하는 라인 스크린" },
  { pattern: "diamond", label: "마름모", tip: "인쇄물 질감의 45° 마름모 격자 도트" },
  { pattern: "cross", label: "십자", tip: "십자 교차 해칭 패턴 망점" },
  { pattern: "star", label: "별", tip: "화사한 연출용 4각 별모양 망점" },
];

const QUICK_ANGLES: readonly number[] = [0, 15, 45, 75, 90];

const HALFTONE_SLIDERS: readonly {
  readonly key: "dotSize" | "angle" | "strength";
  readonly label: string;
  readonly range: { readonly min: number; readonly max: number; readonly step: number };
  readonly unit: string;
}[] = [
  { key: "dotSize", label: "점 크기", range: HALFTONE_DOT_RANGE, unit: "px" },
  { key: "angle", label: "각도", range: HALFTONE_ANGLE_RANGE, unit: "°" },
  { key: "strength", label: "세기", range: HALFTONE_STRENGTH_RANGE, unit: "%" },
];

export function StudioHalftonePanel({
  value,
  onPatch,
  onApplyPreset,
  onReset,
}: {
  value: Halftone;
  onPatch: (patch: Partial<Halftone>) => void;
  onApplyPreset: (v: Halftone) => void;
  onReset: () => void;
}): React.ReactElement {
  const isIdentity = isIdentityHalftone(value);
  const activePattern: HalftonePattern = value.pattern ?? "circle";
  const isInverted = value.invert === true;
  const activePatternLabel =
    HALFTONE_PATTERN_OPTIONS.find((item) => item.pattern === activePattern)?.label ?? "원형";

  return (
    <div className="space-y-2.5 [word-break:keep-all]" data-testid="studio-halftone-panel">
      {/* 헤더 + 항등 복귀 */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-fg-3">하프톤 (Halftone)</p>
        <button
          type="button"
          onClick={onReset}
          disabled={isIdentity}
          className={cn(buttonClass({ size: "sm", variant: "quiet" }), "min-h-11")}
          title="하프톤을 제거하고 원본으로 되돌립니다."
        >
          <RotateCcw className="size-3.5" aria-hidden="true" />
          원본으로
        </button>
      </div>

      {/* 실시간 망점 미리보기 + 0°–90° 각도 컴퍼스 다이얼 */}
      <div
        data-testid="halftone-live-preview"
        className="flex items-center gap-2.5 rounded-xl border border-line/70 bg-card/75 p-2.5"
      >
        <HalftonePatternSwatchGlyph
          pattern={activePattern}
          mode={value.mode}
          invert={isInverted}
          dotSize={value.dotSize}
          angle={value.angle}
          strength={Math.max(value.strength, 35)}
          className="h-12 w-16"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-semibold text-fg">
            {value.mode === "cmyk" ? "CMYK 컬러" : "단색 스크린톤"} · {activePatternLabel}
            {isInverted ? " 반전" : ""}
          </p>
          <p className="font-mono text-xs tabular-nums text-fg-3">
            {value.dotSize}px · {value.angle}° · {value.strength}%
          </p>
          <div className="flex flex-wrap gap-1">
            {QUICK_ANGLES.map((deg) => (
              <button
                key={deg}
                type="button"
                aria-pressed={value.angle === deg}
                data-testid={`halftone-angle-quick-${deg}`}
                onClick={() => onPatch({ angle: deg })}
                className={cn(
                  "min-h-7 min-w-8 rounded border px-1.5 font-mono text-[11px] font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                  STUDIO_FOCUS_RING,
                  value.angle === deg
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-panel text-fg-3 hover:border-line-strong hover:text-fg",
                )}
              >
                {deg}°
              </button>
            ))}
          </div>
        </div>
        <HalftoneAngleCompassGlyph angle={value.angle} mode={value.mode} className="size-12" />
      </div>

      {/* 5종 망점 패턴 + 망점 반전 시각 스와치 그리드 */}
      <div className="space-y-1.5">
        <span className="block text-xs font-semibold text-fg-2">망점 패턴 · 반전</span>
        <div
          role="group"
          aria-label="하프톤 망점 패턴 선택"
          className="grid grid-cols-3 gap-1.5"
        >
          {HALFTONE_PATTERN_OPTIONS.map(({ pattern, label, tip }) => {
            const active = activePattern === pattern;
            return (
              <button
                key={pattern}
                type="button"
                aria-pressed={active}
                data-testid={`halftone-pattern-${pattern}`}
                title={tip}
                onClick={() => onPatch({ pattern })}
                className={cn(
                  "flex min-h-11 flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none",
                  STUDIO_FOCUS_RING,
                  active
                    ? "border-accent bg-accent-soft/55 text-fg"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
                )}
              >
                <HalftonePatternSwatchGlyph
                  pattern={pattern}
                  mode={value.mode}
                  invert={isInverted}
                  dotSize={Math.max(4, value.dotSize)}
                  angle={value.angle}
                  strength={100}
                />
                <span>{label}</span>
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={isInverted}
            data-testid="halftone-invert-toggle"
            title="잉크와 바탕을 뒤집어 어두운 배경 위 밝은 망점으로 표현합니다."
            onClick={() => onPatch({ invert: !isInverted })}
            className={cn(
              "flex min-h-11 flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none",
              STUDIO_FOCUS_RING,
              isInverted
                ? "border-accent bg-accent-soft/55 text-fg"
                : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
            )}
          >
            <HalftoneInvertSwatchGlyph invert={isInverted} pattern={activePattern} />
            <span>망점 반전</span>
          </button>
        </div>
      </div>

      {/* 원클릭 코믹 프리셋 스와치 버튼 */}
      <div className="space-y-1.5">
        <span className="block text-xs font-semibold text-fg-2">코믹 프리셋</span>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {HALFTONE_PRESETS.map((preset) => {
            const isSelected =
              !isIdentity &&
              value.mode === preset.value.mode &&
              value.dotSize === preset.value.dotSize &&
              value.angle === preset.value.angle &&
              value.strength === preset.value.strength;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                data-testid={`halftone-preset-${preset.id}`}
                title={preset.tip}
                onClick={() => onApplyPreset(preset.value)}
                className={cn(
                  "flex min-h-11 items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none",
                  STUDIO_FOCUS_RING,
                  isSelected
                    ? "border-accent bg-accent-soft/55 text-fg"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
                )}
              >
                <HalftonePatternSwatchGlyph
                  pattern={preset.value.pattern ?? activePattern}
                  mode={preset.value.mode}
                  invert={preset.value.invert ?? false}
                  dotSize={preset.value.dotSize}
                  angle={preset.value.angle}
                  strength={preset.value.strength}
                  className="h-6 w-8"
                />
                <span className="min-w-0 truncate">{preset.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 망점 모드 — CMYK 컬러 / 흑백 토글 */}
      <label className={PANEL_LABEL_ROW}>
        모드
        <span className="flex items-center gap-1.5">
          {HALFTONE_MODE_OPTIONS.map(({ mode, label, tip }) => (
            <StudioToggleChip
              key={mode}
              active={value.mode === mode}
              onClick={() => onPatch({ mode })}
              title={tip}
              className="min-h-11 px-3"
            >
              {label}
            </StudioToggleChip>
          ))}
        </span>
      </label>

      {/* 점 크기·각도·세기 슬라이더 */}
      <div className="space-y-2">
        {HALFTONE_SLIDERS.map(({ key, label, range, unit }) => (
          <StudioSliderRow
            key={key}
            label={label}
            min={range.min}
            max={range.max}
            step={range.step}
            value={value[key]}
            onChange={(n) => onPatch({ [key]: n })}
            readout={
              <>
                {value[key]}
                {unit}
              </>
            }
          />
        ))}
      </div>
    </div>
  );
}

export function StudioHalftoneSection(props: ImageFilterSectionProps) {
  return (
    <StudioImageFilterSection
      {...props}
      field="halftone"
      panel={StudioHalftonePanel}
      normalize={normalizeHalftone}
    />
  );
}
