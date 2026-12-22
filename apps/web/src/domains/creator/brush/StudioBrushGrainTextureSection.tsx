/**
 * 브러시 설정 › 종이 결 무늬의 질감 섹션 조절: 질감 섞는 방식, 깊이를 바꾸는 입력(필압·기울기 등), 깊이 흔들림,
 * 최소 깊이, 질감 뒤집기와 예전부터 있던 두 체크박스(부드러운 질감·지우개에서 질감 반전).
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
  type StudioBrushGrainTexturePenDepth,
  type StudioBrushGrainTextureProceduralNote,
  type StudioBrushGrainTextureView,
} from "./studio-brush-grain-texture-edit";
import { STUDIO_BRUSH_GRAIN_TEXTURE_I18N_KO as KO } from "./studio-brush-grain-texture-i18n";
import {
  STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1,
  STUDIO_BRUSH_TEXTURE_LIMITS_V1,
  type StudioBrushTextureCombineModeV1,
  type StudioBrushTextureDepthControlSourceV1,
} from "./studio-brush-texture-combine";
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

const PROCEDURAL_NOTE_KEYS: Readonly<Record<StudioBrushGrainTextureProceduralNote, GrainTextureKey>> = {
  "same-as-multiply": "studio.brushGrainTexture.proceduralSameAsMultiply",
  "no-texture": "studio.brushGrainTexture.proceduralNoTexture",
  "soft-no-texture": "studio.brushGrainTexture.proceduralSoftNoTexture",
  "darkest-specks": "studio.brushGrainTexture.proceduralDarkestSpecks",
};

/** 깊이를 바꿀 수 있는 입력. 순서와 이름은 두께·농도 조절의 입력 고르기와 같다. */
const PEN_DEPTH_SOURCES: readonly {
  readonly source: StudioBrushTextureDepthControlSourceV1;
  readonly labelKey: GrainTextureKey;
  /** 마우스와 일반 펜은 보내지 않는 입력. */
  readonly penOnly?: boolean;
}[] = [
  { source: "pressure", labelKey: "studio.brushGrainTexture.penDepthPressure" },
  { source: "tangential-pressure", labelKey: "studio.brushGrainTexture.penDepthTangentialPressure", penOnly: true },
  { source: "speed", labelKey: "studio.brushGrainTexture.penDepthSpeed" },
  { source: "tilt-magnitude", labelKey: "studio.brushGrainTexture.penDepthTilt", penOnly: true },
  { source: "tilt-azimuth", labelKey: "studio.brushGrainTexture.penDepthTiltAzimuth", penOnly: true },
  { source: "twist", labelKey: "studio.brushGrainTexture.penDepthTwist", penOnly: true },
  { source: "direction", labelKey: "studio.brushGrainTexture.penDepthDirection" },
];
const PEN_DEPTH_OFF = "off";

/** 깊이를 바꾸는 입력 아래 한 줄: 입력이 커지면 무엇이 달라지는지, 그리고 필요하면 덧붙일 말. */
function penDepthHintKeysOf(penDepth: StudioBrushGrainTexturePenDepth, view: StudioBrushGrainTextureView): readonly GrainTextureKey[] {
  const input = penDepth.source === "pressure" ? "Pressure" : "Input";
  const effect = view.heightMode ? "Height" : "";
  const direction = penDepth.invert ? "Inverted" : "";
  const keys: GrainTextureKey[] = [`studio.brushGrainTexture.penDepthHint${input}${effect}${direction}`];
  if (view.heightMode && !view.soft) keys.push("studio.brushGrainTexture.penDepthHeightTip");
  if (PEN_DEPTH_SOURCES.some((entry) => entry.source === penDepth.source && entry.penOnly)) {
    keys.push("studio.brushGrainTexture.penDepthPenOnly");
  }
  return keys;
}

/**
 * 방식 고르기 아래 한 줄. 절차적 노이즈 안내가 있으면 그것을, 없으면 높이 계열 안내를 보인다 — 부드러운 높이
 * 계열은 절차적 노이즈에서 질감이 아예 없어 높이 안내가 맞지 않는다.
 */
function modeHintKeyOf(view: StudioBrushGrainTextureView): GrainTextureKey | null {
  if (view.proceduralNote) return PROCEDURAL_NOTE_KEYS[view.proceduralNote];
  return view.heightMode ? "studio.brushGrainTexture.heightHint" : null;
}

/**
 * 최소 깊이의 접근성 설명. 잠긴 이유(깊이를 바꾸는 것이 없음)와 하한 안내는 함께 나올 수 없다. 하한 안내는 하한이
 * 엔진 하한보다 올라갔을 때와, 하한이 그대로라도 높이 방식에서 얕아진 깊이가 색을 묻히지 않을 수 있을 때 붙인다 —
 * 매끄러운 질감에서는 하한과 상관없이 색이 묻지 않을 수 있다.
 */
function minimumDepthNoteKeyOf(view: StudioBrushGrainTextureView): GrainTextureKey | null {
  if (!view.minimumDepthApplies) return "studio.brushGrainTexture.minimumDepthInactive";
  const floorRaised = view.minimumDepthFloor > STUDIO_BRUSH_TEXTURE_LIMITS_V1.minimumDepth.min;
  return floorRaised || view.shallowDepthCanLeaveNoInk ? "studio.brushGrainTexture.minimumDepthHeightFloor" : null;
}

const SELECT_CLASS = "min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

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

/** 깊이를 바꾸는 입력 고르기와, 고른 뒤에만 보이는 반응 세기·곡선·뒤집기. */
function GrainTexturePenDepthControls({
  view,
  label,
  edit,
}: {
  view: StudioBrushGrainTextureView;
  label: (key: GrainTextureKey) => string;
  edit: (change: StudioBrushGrainTextureEdit) => void;
}) {
  const hintId = useId();
  const { penDepth } = view;
  const sourceLabel = label("studio.brushGrainTexture.penDepth");
  return (
    <>
      <label className="col-span-2 flex min-h-11 items-center justify-between gap-2 text-xs font-semibold text-fg-2">
        <span>{sourceLabel}</span>
        <select
          aria-label={sourceLabel}
          aria-describedby={penDepth ? hintId : undefined}
          value={penDepth?.source ?? PEN_DEPTH_OFF}
          onChange={(event) => {
            const picked = event.target.value;
            const entry = PEN_DEPTH_SOURCES.find((candidate) => candidate.source === picked);
            if (entry) edit({ penDepth: { source: entry.source } });
            else if (picked === PEN_DEPTH_OFF) edit({ penDepth: null });
          }}
          className={SELECT_CLASS}
        >
          <option value={PEN_DEPTH_OFF}>{label("studio.brushGrainTexture.penDepthOff")}</option>
          {PEN_DEPTH_SOURCES.map(({ source, labelKey }) => (
            <option key={source} value={source}>{label(labelKey)}</option>
          ))}
        </select>
      </label>
      {penDepth ? (
        <>
          <p id={hintId} className="col-span-2 text-xs text-fg-3">{penDepthHintKeysOf(penDepth, view).map(label).join(" ")}</p>
          <CompactRange
            label={label("studio.brushGrainTexture.penDepthStrength")}
            value={penDepth.strength}
            min={STUDIO_BRUSH_TEXTURE_LIMITS_V1.depthControlStrength.min}
            max={STUDIO_BRUSH_TEXTURE_LIMITS_V1.depthControlStrength.max}
            step={0.01}
            display={`${Math.round(penDepth.strength * 100)}%`}
            onChange={(strength) => edit({ penDepth: { strength } })}
          />
          <CompactRange
            label={label("studio.brushGrainTexture.penDepthCurve")}
            value={penDepth.curve}
            // 두께·농도의 반응 곡선 슬라이더와 같은 범위다.
            min={0.05}
            max={4}
            step={0.05}
            display={`${penDepth.curve.toFixed(2)}×`}
            onChange={(curve) => edit({ penDepth: { curve } })}
          />
          <GrainTextureCheckbox
            label={label("studio.brushGrainTexture.penDepthInvert")}
            checked={penDepth.invert}
            onChange={(invert) => edit({ penDepth: { invert } })}
          />
        </>
      ) : null}
    </>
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
  const modeHintId = useId();
  const minimumDepthNoteId = useId();
  const view = studioBrushGrainTextureView(settings.grain);
  const edit = (change: StudioBrushGrainTextureEdit) => onSettingsChange(
    updateStudioBrushDynamicsGrain(settings, studioBrushGrainTextureEditPatch(settings.grain, change)),
  );
  const modeLabel = label("studio.brushGrainTexture.mode");
  const minimumDepthLabel = label("studio.brushGrainTexture.minimumDepth");
  const modeHintKey = modeHintKeyOf(view);
  const minimumDepthNoteKey = minimumDepthNoteKeyOf(view);
  return (
    <>
      <label className="col-span-2 flex min-h-11 items-center justify-between gap-2 text-xs font-semibold text-fg-2">
        <span>{modeLabel}</span>
        <select
          aria-label={modeLabel}
          aria-describedby={modeHintKey ? modeHintId : undefined}
          value={view.mode}
          onChange={(event) => {
            const mode = STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1.find((candidate) => candidate === event.target.value);
            if (mode) edit({ mode });
          }}
          className={SELECT_CLASS}
        >
          {STUDIO_BRUSH_TEXTURE_COMBINE_MODES_V1.map((mode) => (
            <option key={mode} value={mode}>{label(MODE_LABEL_KEYS[mode])}</option>
          ))}
        </select>
      </label>
      {modeHintKey ? (
        <p id={modeHintId} className="col-span-2 text-xs text-fg-3">{label(modeHintKey)}</p>
      ) : null}
      <GrainTexturePenDepthControls view={view} label={label} edit={edit} />
      <CompactRange
        label={label("studio.brushGrainTexture.depthJitter")}
        value={view.depthJitter}
        min={STUDIO_BRUSH_TEXTURE_LIMITS_V1.depthJitter.min}
        max={STUDIO_BRUSH_TEXTURE_LIMITS_V1.depthJitter.max}
        step={0.01}
        display={`${Math.round(view.depthJitter * 100)}%`}
        onChange={(depthJitter) => edit({ depthJitter })}
      />
      {/* CompactRange 와 같은 모양이다. 끌 수 없는 상태·올라간 하한과 그 이유(접근성 설명)를 붙이려고 여기서 직접 그린다. */}
      <label className="block rounded-lg border border-line bg-card/55 px-2.5 py-2">
        <span className="flex items-center justify-between gap-2 text-xs font-semibold text-fg-2">
          <span>{minimumDepthLabel}</span>
          <span className="tabular-nums text-fg">{`${Math.round(view.minimumDepth * 100)}%`}</span>
        </span>
        <input
          type="range"
          aria-label={minimumDepthLabel}
          aria-describedby={minimumDepthNoteKey ? minimumDepthNoteId : undefined}
          disabled={!view.minimumDepthApplies}
          // 가져온 브러시처럼 하한 밑에 저장된 값은 손잡이·접근성 값이 읽기값·엔진 값과 같도록 트랙을 그 값까지 연다.
          // 그 값을 고치면 도우미가 하한으로 올린다.
          min={Math.min(view.minimumDepthFloor, view.minimumDepth)}
          max={STUDIO_BRUSH_TEXTURE_LIMITS_V1.minimumDepth.max}
          step={0.01}
          value={view.minimumDepth}
          onChange={(event) => edit({ minimumDepth: Number(event.currentTarget.value) })}
          className="mt-1 h-8 w-full cursor-pointer accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-55"
        />
        {minimumDepthNoteKey ? (
          <span id={minimumDepthNoteId} className="block text-xs text-fg-3">{label(minimumDepthNoteKey)}</span>
        ) : null}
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
