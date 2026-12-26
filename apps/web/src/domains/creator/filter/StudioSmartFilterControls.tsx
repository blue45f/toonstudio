import { useId } from "react";

import { StudioSmartGradientMapPanel } from "../workspace/StudioGradientMapPanel";

import { StudioFilterFocusPad, StudioFilterSeedButton } from "./StudioFilterSeedAndCenterControls";
import { StudioSmartFilterUnionControls } from "./StudioSmartFilterUnionControls";
import {
  CONVOLUTION_PRESETS,
  NUMERIC_CONTROLS,
  PRESET_OPTIONS,
  SEEDED_EFFECT_ENGINES,
  STATIC_EFFECT_DESCRIPTIONS,
  formatNumericValue,
  numericParam,
  type NumericControlSpec,
  type SmartFilterParams,
} from "./smart-filter-control-specs";
import { studioFilterParamName } from "./studio-filter-names";

import type { StudioAdjustmentEntry } from "./adjustment-stack";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function NumericParameterControl({
  spec,
  params,
  onChange,
}: {
  spec: NumericControlSpec;
  params: SmartFilterParams;
  onChange: (next: SmartFilterParams) => void;
}) {
  const bt = useBilingual("studio.smartFilters");
  const id = useId();
  const stored = numericParam(params, spec.key, spec.fallback);
  const value = spec.radians ? Math.round((stored * 180) / Math.PI) : stored;
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_3.5rem] items-center gap-2">
      <label htmlFor={id} className="text-xs font-semibold text-fg-2">
        {studioFilterParamName(bt, spec.label)}
      </label>
      <input
        id={id}
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        onChange={(event) => {
          const nextNum = Number(event.target.value);
          onChange({
            ...params,
            [spec.key]: spec.radians ? Number(((nextNum * Math.PI) / 180).toFixed(4)) : nextNum,
          });
        }}
        className="h-10 min-w-0 cursor-pointer accent-accent pointer-coarse:h-11"
      />
      <output htmlFor={id} className="text-right text-xs tabular-nums text-fg-3">
        {formatNumericValue(value, spec.step)}{spec.suffix ?? ""}
      </output>
    </div>
  );
}

function SelectParameterControl({
  label,
  paramKey,
  value,
  options,
  params,
  onChange,
}: {
  label: string;
  paramKey: string;
  value: string;
  options: readonly { value: string; label: string }[];
  params: SmartFilterParams;
  onChange: (next: SmartFilterParams) => void;
}) {
  const bt = useBilingual("studio.smartFilters");
  const id = useId();
  return (
    <label htmlFor={id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2 text-xs font-semibold text-fg-2">
      <span>{studioFilterParamName(bt, label)}</span>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange({ ...params, [paramKey]: event.target.value })}
        className="min-h-10 min-w-0 rounded-lg border border-line bg-canvas px-2 text-xs text-fg outline-none focus:border-accent pointer-coarse:min-h-11"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>{studioFilterParamName(bt, option.label)}</option>
        ))}
      </select>
    </label>
  );
}

function ConvolutionKernelEditor({
  params,
  onChange,
}: {
  params: SmartFilterParams;
  onChange: (next: SmartFilterParams) => void;
}) {
  const bt = useBilingual("studio.smartFilters");
  return (
    <div className="space-y-2 rounded-lg border border-line/70 bg-canvas/45 p-2">
      <div className="flex flex-wrap gap-1">
        {CONVOLUTION_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => onChange({
              ...params,
              ...Object.fromEntries(preset.kernel.map((value, index) => [`k${index}`, value])),
              divisor: preset.divisor,
              bias: preset.bias,
            })}
            className="min-h-9 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg pointer-coarse:min-h-11"
          >
            {studioFilterParamName(bt, preset.label)}
          </button>
        ))}
      </div>
      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-fg-3">{bt("3 × 3 필터 격자", "3 × 3 filter grid")}</legend>
        <div className="grid grid-cols-3 gap-1">
          {Array.from({ length: 9 }, (_, index) => {
            const key = `k${index}`;
            return (
              <label key={key} className="min-w-0">
                <span className="sr-only">{bt("격자 칸", "Grid cell")} {index + 1}</span>
                <input
                  type="number"
                  min={-16}
                  max={16}
                  step={0.25}
                  value={numericParam(params, key, index === 4 ? 1 : 0)}
                  onChange={(event) => onChange({ ...params, [key]: Number(event.target.value) })}
                  className="min-h-10 w-full rounded-md border border-line bg-card px-1 text-center text-xs tabular-nums text-fg outline-none focus:border-accent pointer-coarse:min-h-11"
                />
              </label>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}

export function StudioSmartFilterControls({
  entry,
  onChange,
}: {
  entry: StudioAdjustmentEntry;
  onChange: (params: SmartFilterParams) => void;
}) {
  const bt = useBilingual("studio.smartFilters");
  if (entry.engine === "gradient-map") {
    return <StudioSmartGradientMapPanel params={entry.params} onChange={onChange} />;
  }
  const controls = NUMERIC_CONTROLS[entry.engine] ?? [];
  const presetOptions = PRESET_OPTIONS[entry.engine];
  const isIris = entry.engine === "field-iris-blur";
  const isCenteredBlur = entry.engine === "spin-blur" || entry.engine === "zoom-blur";
  const focusXRatio = isIris
    ? numericParam(entry.params, "focusCenterX", 0.5)
    : numericParam(entry.params, "centerX", 50) / 100;
  const focusYRatio = isIris
    ? numericParam(entry.params, "focusCenterY", 0.5)
    : numericParam(entry.params, "centerY", 50) / 100;
  const seed = Math.round(numericParam(entry.params, "seed", 1_337));
  const note = STATIC_EFFECT_DESCRIPTIONS[entry.engine];
  return (
    <div className="ml-7 space-y-2 rounded-lg border border-line/60 bg-panel/35 p-2">
      {(isIris || isCenteredBlur) ? (
        <StudioFilterFocusPad
          compact
          label={bt("초점·중심 위치", "Focus · center")}
          ariaLabel={bt("필터 초점 위치 지정", "Set the focus point")}
          xRatio={focusXRatio}
          yRatio={focusYRatio}
          onSelectRatio={(rx, ry) => onChange(
            isIris
              ? { ...entry.params, focusCenterX: rx, focusCenterY: ry }
              : { ...entry.params, centerX: Math.round(rx * 100), centerY: Math.round(ry * 100) },
          )}
        />
      ) : null}
      {presetOptions ? (
        <SelectParameterControl
          label="프리셋"
          paramKey="preset"
          value={typeof entry.params.preset === "string" ? entry.params.preset : presetOptions[0]!.value}
          options={presetOptions}
          params={entry.params}
          onChange={onChange}
        />
      ) : null}
      {entry.engine === "morphology" ? (
        <SelectParameterControl
          label="연산"
          paramKey="mode"
          value={entry.params.mode === "dilate" ? "dilate" : "erode"}
          options={[
            { value: "erode", label: "침식 · 어두운 선 확장" },
            { value: "dilate", label: "팽창 · 밝은 영역 확장" },
          ]}
          params={entry.params}
          onChange={onChange}
        />
      ) : null}
      {entry.engine === "offset" ? (
        <SelectParameterControl
          label="가장자리"
          paramKey="edge"
          value={typeof entry.params.edge === "string" ? entry.params.edge : "transparent"}
          options={[
            { value: "transparent", label: "투명" },
            { value: "wrap", label: "반복" },
            { value: "clamp", label: "가장자리 늘이기" },
          ]}
          params={entry.params}
          onChange={onChange}
        />
      ) : null}
      {entry.engine === "color-halftone" ? (
        <SelectParameterControl
          label="색상 모드"
          paramKey="mode"
          value={entry.params.mode === "mono" ? "mono" : "cmyk"}
          options={[
            { value: "cmyk", label: "CMYK 컬러 망점" },
            { value: "mono", label: "단색 흑백 망점" },
          ]}
          params={entry.params}
          onChange={onChange}
        />
      ) : null}
      {SEEDED_EFFECT_ENGINES.has(entry.engine) ? (
        <StudioFilterSeedButton
          compact
          seed={seed}
          maxSeed={entry.engine === "noise" ? 2_147_483_647 : 10_000}
          onReshuffle={(nextSeed) => onChange({ ...entry.params, seed: nextSeed })}
        />
      ) : null}
      {entry.engine === "clouds" ? (
        <>
          <SelectParameterControl
            label="합성"
            paramKey="mode"
            value={typeof entry.params.mode === "string" ? entry.params.mode : "overlay"}
            options={[
              { value: "overlay", label: "오버레이" },
              { value: "multiply", label: "곱하기" },
              { value: "screen", label: "스크린" },
            ]}
            params={entry.params}
            onChange={onChange}
          />
          <StudioFilterSeedButton
            compact
            seed={seed}
            maxSeed={2_147_483_647}
            onReshuffle={(nextSeed) => onChange({ ...entry.params, seed: nextSeed })}
          />
        </>
      ) : null}
      {entry.engine === "custom-convolution" ? (
        <ConvolutionKernelEditor params={entry.params} onChange={onChange} />
      ) : null}
      {entry.engine === "color-to-alpha" ? (
        <label className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2 text-xs font-semibold text-fg-2">
          <span>{bt("배경색", "Background")}</span>
          <input
            type="color"
            value={
              typeof entry.params.keyColor === "string"
              && /^#[0-9a-f]{6}$/i.test(entry.params.keyColor)
                ? entry.params.keyColor
                : "#ffffff"
            }
            onChange={(event) => onChange({ ...entry.params, keyColor: event.target.value })}
            className="h-10 w-full cursor-pointer rounded-lg border border-line bg-canvas p-1 pointer-coarse:min-h-11"
            aria-label={studioFilterParamName(bt, "투명화할 배경색")}
          />
        </label>
      ) : null}
      <StudioSmartFilterUnionControls
        engine={entry.engine}
        params={entry.params}
        onChange={onChange}
      />
      {controls.map((spec) => (
        <NumericParameterControl
          key={spec.key}
          spec={spec}
          params={entry.params}
          onChange={onChange}
        />
      ))}
      {note ? <p className="text-xs leading-relaxed text-fg-3">{bt(note[0], note[1])}</p> : null}
    </div>
  );
}
