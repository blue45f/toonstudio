/**
 * 브러시 설정 › 종이 결 무늬의 질감 섹션 조절: 질감 섞는 방식, 깊이 흔들림, 최소 깊이, 질감 뒤집기와
 * 예전부터 있던 두 체크박스(부드러운 질감·지우개에서 질감 반전).
 *
 * 값 해석과 편집 규칙은 studio-brush-grain-texture-edit 가 맡는다. 이 컴포넌트는 조작이 있을 때만 그 패치를
 * 올려 보내고, 그리기만 해서는 onSettingsChange 를 부르지 않는다. 호스트의 2열 그리드 안에 바로 놓인다.
 */
import { useId } from "react";

import { updateStudioBrushDynamicsGrain } from "./studio-brush-dynamics-editor";
import {
  studioBrushGrainTextureEditPatch,
  studioBrushGrainTextureView,
  type StudioBrushGrainTextureEdit,
} from "./studio-brush-grain-texture-edit";
import { STUDIO_BRUSH_GRAIN_TEXTURE_I18N_KO as KO } from "./studio-brush-grain-texture-i18n";
import {
  STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1,
  STUDIO_BRUSH_TEXTURE_LIMITS_V1,
  type StudioBrushTextureCombineModeV1,
} from "./studio-brush-texture-combine-v1";
import { CompactRange } from "./StudioBrushCompactRange";

import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";

import { useT } from "@/shared/lib/i18n";

type GrainTextureKey = keyof typeof KO;

/** 모드가 늘면 여기서 타입 오류가 나므로 이름 없는 모드가 화면에 나갈 수 없다. */
const MODE_LABEL_KEYS: Readonly<Record<StudioBrushTextureCombineModeV1, GrainTextureKey>> = {
  multiply: "studio.brushGrainTexture.modeMultiply",
  subtract: "studio.brushGrainTexture.modeSubtract",
  darken: "studio.brushGrainTexture.modeDarken",
  overlay: "studio.brushGrainTexture.modeOverlay",
  "color-dodge": "studio.brushGrainTexture.modeColorDodge",
  "color-burn": "studio.brushGrainTexture.modeColorBurn",
  "linear-burn": "studio.brushGrainTexture.modeLinearBurn",
  "hard-mix": "studio.brushGrainTexture.modeHardMix",
  height: "studio.brushGrainTexture.modeHeight",
  "linear-height": "studio.brushGrainTexture.modeLinearHeight",
};

function GrainTextureCheckbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="col-span-2 flex min-h-11 items-center gap-2 text-xs font-semibold text-fg-2">
      <input type="checkbox" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

export function StudioBrushGrainTextureSection({
  settings,
  onSettingsChange,
}: {
  settings: NormalizedStudioBrushDynamicsSettings;
  onSettingsChange: (settings: NormalizedStudioBrushDynamicsSettings) => void;
}) {
  const t = useT();
  const label = (key: GrainTextureKey) => t(key, KO[key]);
  const minimumDepthReasonId = useId();
  const view = studioBrushGrainTextureView(settings.grain);
  const edit = (change: StudioBrushGrainTextureEdit) => onSettingsChange(
    updateStudioBrushDynamicsGrain(settings, studioBrushGrainTextureEditPatch(settings.grain, change)),
  );
  const modeLabel = label("studio.brushGrainTexture.mode");
  const minimumDepthLabel = label("studio.brushGrainTexture.minimumDepth");
  return (
    <>
      <label className="col-span-2 flex min-h-11 items-center justify-between gap-2 text-xs font-semibold text-fg-2">
        <span>{modeLabel}</span>
        <select
          aria-label={modeLabel}
          value={view.mode}
          onChange={(event) => {
            const mode = STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1.find((candidate) => candidate === event.target.value);
            if (mode) edit({ mode });
          }}
          className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          {STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1.map((mode) => (
            <option key={mode} value={mode}>{label(MODE_LABEL_KEYS[mode])}</option>
          ))}
        </select>
      </label>
      {view.heightMode ? (
        <p className="col-span-2 text-xs text-fg-3">{label("studio.brushGrainTexture.heightHint")}</p>
      ) : null}
      <CompactRange
        label={label("studio.brushGrainTexture.depthJitter")}
        value={view.depthJitter}
        min={STUDIO_BRUSH_TEXTURE_LIMITS_V1.depthJitter.min}
        max={STUDIO_BRUSH_TEXTURE_LIMITS_V1.depthJitter.max}
        step={0.01}
        display={`${Math.round(view.depthJitter * 100)}%`}
        onChange={(depthJitter) => edit({ depthJitter })}
      />
      {/* CompactRange 와 같은 모양이다. 끌 수 없는 상태와 그 이유(접근성 설명)를 붙이려고 여기서 직접 그린다. */}
      <label className="block rounded-lg border border-line bg-card/55 px-2.5 py-2">
        <span className="flex items-center justify-between gap-2 text-xs font-semibold text-fg-2">
          <span>{minimumDepthLabel}</span>
          <span className="tabular-nums text-fg">{`${Math.round(view.minimumDepth * 100)}%`}</span>
        </span>
        <input
          type="range"
          aria-label={minimumDepthLabel}
          aria-describedby={view.minimumDepthApplies ? undefined : minimumDepthReasonId}
          disabled={!view.minimumDepthApplies}
          min={STUDIO_BRUSH_TEXTURE_LIMITS_V1.minimumDepth.min}
          max={STUDIO_BRUSH_TEXTURE_LIMITS_V1.minimumDepth.max}
          step={0.01}
          value={view.minimumDepth}
          onChange={(event) => edit({ minimumDepth: Number(event.currentTarget.value) })}
          className="mt-1 h-8 w-full cursor-pointer accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-55"
        />
        {view.minimumDepthApplies ? null : (
          <span id={minimumDepthReasonId} className="block text-xs text-fg-3">
            {label("studio.brushGrainTexture.minimumDepthInactive")}
          </span>
        )}
      </label>
      <p className="col-span-2 text-xs text-fg-3">{label("studio.brushGrainTexture.depthJitterHint")}</p>
      <GrainTextureCheckbox
        label={label("studio.brushGrainTexture.invert")}
        checked={view.invert}
        onChange={(invert) => edit({ invert })}
      />
      <GrainTextureCheckbox
        label={label("studio.brushGrainTexture.soft")}
        checked={view.soft}
        onChange={(soft) => edit({ soft })}
      />
      <GrainTextureCheckbox
        label={label("studio.brushGrainTexture.invertForEraser")}
        checked={view.invertForEraser}
        onChange={(invertForEraser) => edit({ invertForEraser })}
      />
    </>
  );
}
