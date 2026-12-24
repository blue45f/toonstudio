import { describe, expect, it } from "vitest";

import { studioLayerBlendModeLabel } from "../studio-blend-preview";
import { STUDIO_LAYER_BLEND_I18N_EN, STUDIO_LAYER_BLEND_I18N_KO } from "./studio-layer-blend-i18n";

import { registersInFlow } from "@/shared/language/tone-policy";

describe("레이어 혼합 모드의 번역 문구", () => {
  it("두 로케일의 키 목록이 같고 영어는 CSP 이름을 쓴다", () => {
    expect(Object.keys(STUDIO_LAYER_BLEND_I18N_EN).sort()).toEqual(Object.keys(STUDIO_LAYER_BLEND_I18N_KO).sort());
    expect(STUDIO_LAYER_BLEND_I18N_EN["studio.layerBlend.addGlow"]).toBe("Add (Glow)");
    expect(STUDIO_LAYER_BLEND_I18N_EN["studio.layerBlend.invert"]).toBe("Invert");
  });

  it("한국어 이름은 목록과 같고, 설명은 해요체다", () => {
    expect(STUDIO_LAYER_BLEND_I18N_KO["studio.layerBlend.addGlow"]).toBe(studioLayerBlendModeLabel("lighter"));
    expect(STUDIO_LAYER_BLEND_I18N_KO["studio.layerBlend.invert"]).toBe(studioLayerBlendModeLabel("invert"));
    expect([...registersInFlow([STUDIO_LAYER_BLEND_I18N_KO["studio.layerBlend.invertTip"]])]).toEqual(["polite"]);
  });
});
