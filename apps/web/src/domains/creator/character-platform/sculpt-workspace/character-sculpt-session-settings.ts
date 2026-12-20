import { createContext, useContext, useMemo, useState } from "react";

import { DEFAULT_CHARACTER_OUTPUT_FRAMING } from "./character-sculpt-framing";
import { DEFAULT_TOON_MATERIAL_SETTINGS } from "./character-toon-material-uniforms";

import type { CharacterHairView } from "./character-hair-sheets";
import type { CharacterExportEdge } from "./character-sculpt-export";
import type { CharacterOutputFraming } from "./character-sculpt-framing";
import type { ToonMaterialSettings } from "./character-toon-material-uniforms";
import type { CameraControlStyle } from "./character-viewport-input-guide";
import type { Dispatch, SetStateAction } from "react";

export interface CharacterShaperPsdOptions {
  /** 머리카락을 선·음영·밑색으로 나눈 자기 그룹으로 저장한다. */
  readonly createHairLayer: boolean;
}

export type CharacterShaperGazeMode = "cam" | "fix" | "light" | "world";

export interface CharacterShaperGazeOffset {
  readonly yawDeg: number;
  readonly pitchDeg: number;
}

export const DEFAULT_CHARACTER_SHAPER_GAZE_OFFSET: CharacterShaperGazeOffset = Object.freeze({
  yawDeg: 0,
  pitchDeg: 0,
});

interface CharacterShaperSessionSettings {
  readonly exportEdge: CharacterExportEdge;
  readonly setExportEdge: Dispatch<SetStateAction<CharacterExportEdge>>;
  readonly framing: CharacterOutputFraming;
  readonly setFraming: Dispatch<SetStateAction<CharacterOutputFraming>>;
  readonly psdOptions: CharacterShaperPsdOptions;
  readonly setPsdOptions: Dispatch<SetStateAction<CharacterShaperPsdOptions>>;
  readonly cameraStyle: CameraControlStyle;
  readonly primaryMouseOrbit: boolean;
  readonly setCameraStyle: Dispatch<SetStateAction<CameraControlStyle>>;
  readonly gazeMode: CharacterShaperGazeMode;
  readonly setGazeMode: Dispatch<SetStateAction<CharacterShaperGazeMode>>;
  readonly gazeOffset: CharacterShaperGazeOffset;
  readonly setGazeOffset: Dispatch<SetStateAction<CharacterShaperGazeOffset>>;
  readonly shaperMaterial: ToonMaterialSettings;
  readonly setShaperMaterial: Dispatch<SetStateAction<ToonMaterialSettings>>;
  /** 렌즈를 바꿀 때 카메라를 앞뒤로 옮겨 피사체 화면 크기를 유지한다. 초점거리 자체는 카메라 화각이 정본이라 따로 두지 않는다. */
  readonly lensKeepSubjectSize: boolean;
  readonly setLensKeepSubjectSize: Dispatch<SetStateAction<boolean>>;
}

export const CharacterShaperSettingsContext = createContext<CharacterShaperSessionSettings | null>(null);

export function useCharacterShaperSessionSettings() { return useContext(CharacterShaperSettingsContext); }

/** 단독 출력 도크도 사용 가능하지만 작업실에서는 반드시 공유 provider가 우선한다. */
export function useCharacterShaperOutputSettings() {
  const shared = useCharacterShaperSessionSettings();
  const [local, setLocal] = useState<CharacterShaperPsdOptions>({ createHairLayer: true });
  const [exportEdge, setExportEdge] = useState<CharacterExportEdge>(2048);
  const [framing, setFraming] = useState(DEFAULT_CHARACTER_OUTPUT_FRAMING);
  return { psdOptions: shared?.psdOptions ?? local, setPsdOptions: shared?.setPsdOptions ?? setLocal,
    exportEdge: shared?.exportEdge ?? exportEdge, setExportEdge: shared?.setExportEdge ?? setExportEdge,
    framing: shared?.framing ?? framing, setFraming: shared?.setFraming ?? setFraming };
}

export function useCharacterShaperMaterialSettings() {
  const shared = useCharacterShaperSessionSettings();
  const [local, setLocal] = useState<ToonMaterialSettings>(DEFAULT_TOON_MATERIAL_SETTINGS);
  return {
    shaperMaterial: shared?.shaperMaterial ?? local,
    setShaperMaterial: shared?.setShaperMaterial ?? setLocal,
  };
}

/** 작업실 밖(단독 카메라 막대)에서도 렌즈 유지 설정을 쓸 수 있게 지역 상태로 대신한다. */
export function useCharacterShaperLensSettings() {
  const shared = useCharacterShaperSessionSettings();
  const [local, setLocal] = useState(true);
  return {
    keepSubjectSize: shared?.lensKeepSubjectSize ?? local,
    setKeepSubjectSize: shared?.setLensKeepSubjectSize ?? setLocal,
  };
}

/** 추천 카드의 선호는 열린 작업실의 한 모델에만 속한다. 원고와 카메라에는 기록하지 않는다. */
const DEFAULT_HAIR_CHOICES: { keep: boolean; view: CharacterHairView } = { keep: false, view: "hair-front" };

export function useHairChoiceState(modelId: string | null) {
  const [choices, setChoices] = useState({ ...DEFAULT_HAIR_CHOICES, modelId });
  if (choices.modelId !== modelId) setChoices({ ...DEFAULT_HAIR_CHOICES, modelId });
  return useMemo(() => ({
    ...choices,
    setView: (view: CharacterHairView) => setChoices(current => ({ ...current, view })),
    toggleKeep: () => setChoices(current => ({ ...current, keep: !current.keep })),
  }), [choices]);
}

export const CharacterHairChoicesContext = createContext<ReturnType<typeof useHairChoiceState> | null>(null);

export function useCharacterHairChoices(modelId: string | null) {
  const shared = useContext(CharacterHairChoicesContext);
  const local = useHairChoiceState(modelId);
  return shared && shared.modelId === modelId ? shared : local;
}
