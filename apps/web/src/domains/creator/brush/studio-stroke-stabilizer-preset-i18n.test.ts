/**
 * 보정 프리셋 이름·설명 문구 시험: 모든 프리셋에 키가 있고, 한국어 문구는 프리셋에 적힌 폴백과 같으며, 두 로케일의 키가 같다.
 */
import { describe, expect, it } from "vitest";

import {
  STUDIO_STABILIZER_PRESET_COPY_KEYS,
  STUDIO_STABILIZER_PRESET_I18N_EN,
  STUDIO_STABILIZER_PRESET_I18N_KO,
} from "./studio-stroke-stabilizer-preset-i18n";
import { STUDIO_STABILIZER_PRESET_IDS, STUDIO_STABILIZER_PRESETS } from "./studio-stroke-stabilizer-presets";

describe("stabilizer preset copy", () => {
  it("모든 프리셋의 한국어 문구가 프리셋 폴백과 같다", () => {
    expect(Object.keys(STUDIO_STABILIZER_PRESET_COPY_KEYS).sort()).toEqual([...STUDIO_STABILIZER_PRESET_IDS].sort());
    const ko: Readonly<Record<string, string>> = STUDIO_STABILIZER_PRESET_I18N_KO;
    for (const preset of STUDIO_STABILIZER_PRESETS) {
      const keys = STUDIO_STABILIZER_PRESET_COPY_KEYS[preset.id];
      expect(ko[keys.label]).toBe(preset.label);
      expect(ko[keys.description]).toBe(preset.description);
    }
  });

  it("한국어·영어 키 목록이 같다", () => {
    expect(Object.keys(STUDIO_STABILIZER_PRESET_I18N_EN)).toEqual(Object.keys(STUDIO_STABILIZER_PRESET_I18N_KO));
  });
});
