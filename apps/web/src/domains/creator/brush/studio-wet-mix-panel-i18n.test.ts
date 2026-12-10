/**
 * 혼색 브러시 패널 문구 사전 시험: 두 로케일의 키와 자리 표시가 같고, 섞는 방식마다 이름·설명 키가 있으며, 한국어 문장은 해요체이고,
 * 모듈을 불러오면 두 사전에 등록된다. 화면에 실제로 어떻게 보이는지는 `StudioWetMixPanel.test.tsx` 가 본다.
 */
import { describe, expect, it } from "vitest";

import { STUDIO_WET_MIX_MODELS } from "./studio-wet-mix-model";
import { STUDIO_WET_MIX_PANEL_I18N_EN, STUDIO_WET_MIX_PANEL_I18N_KO } from "./studio-wet-mix-panel-i18n";
import { STUDIO_WET_MIX_TEXTURE_I18N_KO } from "./studio-wet-mix-texture-i18n";

import { classifyTextTone } from "@/shared/language/tone-policy";
import { i18nDict } from "@/shared/lib/i18n";

const KO: Readonly<Record<string, string>> = STUDIO_WET_MIX_PANEL_I18N_KO;
const EN: Readonly<Record<string, string>> = STUDIO_WET_MIX_PANEL_I18N_EN;
const KEYS = Object.keys(KO);

/** 문구 안의 {자리} 이름들. */
function placeholders(text: string | undefined): string[] {
  return Array.from((text ?? "").matchAll(/\{([A-Za-z0-9_]+)\}/gu), (match) => match[1] ?? "").sort();
}

describe("혼색 브러시 패널 문구 사전", () => {
  it("한국어·영어 키 목록이 같고, 모두 studio.wetMix. 아래에 있으며 물감 질감 슬라이더 키와 겹치지 않는다", () => {
    expect(Object.keys(EN)).toEqual(KEYS);
    expect(KEYS.filter((key) => !key.startsWith("studio.wetMix."))).toEqual([]);
    expect(KEYS.filter((key) => key in STUDIO_WET_MIX_TEXTURE_I18N_KO)).toEqual([]);
  });

  it("섞는 방식마다 이름과 설명 키가 있고, 없는 방식의 키는 없다", () => {
    const modelKeys = KEYS.filter((key) => key.startsWith("studio.wetMix.model."));
    expect([...modelKeys].sort()).toEqual(
      STUDIO_WET_MIX_MODELS.flatMap((model) => [
        `studio.wetMix.model.${model}.description`,
        `studio.wetMix.model.${model}.label`,
      ]).sort(),
    );
  });

  it("문구는 비어 있지 않고, 영어 문구에는 한글이 없다", () => {
    for (const key of KEYS) {
      expect((KO[key] ?? "").trim(), key).not.toBe("");
      expect((EN[key] ?? "").trim(), key).not.toBe("");
      expect(/[가-힣]/u.test(EN[key] ?? ""), key).toBe(false);
    }
  });

  it("패널이 채우는 자리 표시는 정해진 네 키에만 있고, 두 로케일에서 같다", () => {
    for (const key of KEYS) expect(placeholders(EN[key]), key).toEqual(placeholders(KO[key]));
    expect(Object.fromEntries(KEYS.filter((key) => placeholders(KO[key]).length > 0).map((key) => [key, placeholders(KO[key])]))).toEqual({
      "studio.wetMix.toggleOnLabel": ["name"],
      "studio.wetMix.toggleOffLabel": ["name"],
      "studio.wetMix.toggleHint": ["summary"],
      "studio.wetMix.modelChipLabel": ["label"],
    });
  });

  it("한국어 문장은 모두 해요체다(이름·명사구는 말투를 가리지 않는다)", () => {
    const tones = new Set(Object.values(KO).flatMap((text) => classifyTextTone(text).map((sentence) => sentence.tone)));
    expect([...tones].sort()).toEqual(["none", "polite"]);
  });

  it("모듈을 불러오면 한국어·영어 사전에 등록된다", () => {
    for (const key of KEYS) {
      expect(i18nDict.ko?.[key], key).toBe(KO[key]);
      expect(i18nDict.en?.[key], key).toBe(EN[key]);
    }
  });
});
