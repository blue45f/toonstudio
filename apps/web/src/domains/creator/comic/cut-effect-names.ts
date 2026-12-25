/** 컷·효과선 설정이 보여 주는 이름의 영어 짝. 한국어는 각 프리셋 표에서 온다. */
import { STUDIO_EFFECT_LINE_V2_PRESETS } from "../render/studio-effect-line-planner";
import { STUDIO_FLASH_SUBTOOL_PRESETS } from "../render/studio-flash-geometry";

import type { StudioEffectLinePresetId } from "../render/studio-effect-line-planner";
import type { StudioFlashVariant } from "../render/studio-flash-geometry";

type Bilingual = (ko: string, en: string) => string;

const EFFECT_LINES_EN: Readonly<Record<StudioEffectLinePresetId, string>> = {
  "scattered-focus": "Sparse focus lines",
  "dense-focus": "Dense focus lines",
  "dark-curved-focus": "Dark curved lines",
  burst: "Burst lines",
  "scattered-speed": "Sparse speed lines",
  "dark-speed": "Dark speed lines",
  gloom: "Gloom lines",
  rain: "Rain",
};

const FLASHES_EN: Readonly<Record<StudioFlashVariant, string>> = {
  flash: "Basic flash",
  "dense-flash": "Dense flash",
  "sea-urchin": "Sea urchin flash",
  firework: "Firework flash",
  "flash-pattern": "Patterned flash",
};

/** 화면 언어로 보여 줄 집중선·속도선 프리셋 이름. */
export function studioEffectLinePresetName(bt: Bilingual, id: StudioEffectLinePresetId): string {
  return bt(STUDIO_EFFECT_LINE_V2_PRESETS[id].label, EFFECT_LINES_EN[id]);
}

/** 화면 언어로 보여 줄 플래시 프리셋 이름. */
export function studioFlashPresetName(bt: Bilingual, variant: StudioFlashVariant): string {
  return bt(STUDIO_FLASH_SUBTOOL_PRESETS[variant].label, FLASHES_EN[variant]);
}
