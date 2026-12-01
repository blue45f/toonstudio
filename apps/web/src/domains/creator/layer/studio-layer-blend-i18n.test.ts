import { describe, expect, it } from "vitest";

import { STUDIO_LAYER_BLEND_I18N_EN, STUDIO_LAYER_BLEND_I18N_KO } from "./studio-layer-blend-i18n";

describe("레이어 혼합 더하기(발광) 문구", () => {
  it("두 로케일의 키 목록이 같고 영어는 CSP 이름을 쓴다", () => {
    expect(Object.keys(STUDIO_LAYER_BLEND_I18N_EN).sort()).toEqual(Object.keys(STUDIO_LAYER_BLEND_I18N_KO).sort());
    expect(STUDIO_LAYER_BLEND_I18N_EN["studio.layerBlend.addGlow"]).toBe("Add (Glow)");
  });
});
