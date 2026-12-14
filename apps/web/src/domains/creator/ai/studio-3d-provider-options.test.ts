import { describe, expect, it } from "vitest";
import { DEFAULT_UNIFIED_AI_AUX_SETTINGS } from "@/shared/ai/unified-ai-settings";
import { studio3dMaxReferenceImages, studio3dProviderKey, studio3dProviderOptions } from "./studio-3d-provider-options";

describe("3D 공급자 계약", () => {
  it("저장한 공급자 키만 선택하고 알 수 없는 공급자는 거부한다", () => {
    const settings = { ...DEFAULT_UNIFIED_AI_AUX_SETTINGS, meshyApiKey: "fixture-meshy-key", varcoApiKey: "varco:fixture-varco-key" };
    expect(studio3dProviderKey(settings, "meshy-3d")).toBe("fixture-meshy-key");
    expect(studio3dProviderKey(settings, "varco-3d")).toBe("varco:fixture-varco-key");
    expect(studio3dProviderKey(settings, "tripo-3d")).toBeUndefined();
    expect(studio3dProviderKey(settings, "unexpected")).toBeUndefined();
  });
  it("Meshy 초안은 텍스처 과금을 요청하지 않고 완성본은 명시적으로 요청한다", () => {
    expect(studio3dProviderOptions("meshy-3d", "blockout", 7)).toMatchObject({ shouldTexture: false });
    const textured = studio3dProviderOptions("meshy-3d", "character", 7);
    expect(textured).toMatchObject({ shouldTexture: true, textureModel: "meshy-7", poseMode: "t-pose" });
    expect(textured).not.toHaveProperty("tier");
  });
  it("Tripo GLB 흐름에서 FBX를 강제하는 Quad 옵션을 보내지 않는다", () => {
    expect(studio3dProviderOptions("tripo-3d", "quality", 1)).toMatchObject({ meshMode: "Raw", geometryFormat: "GLB" });
    expect(studio3dProviderOptions("tripo-3d", "quality", 1)).not.toHaveProperty("tier");
  });
  it("실제 공급자의 참조 이미지 한도를 사용한다", () => {
    expect(studio3dMaxReferenceImages("meshy-3d")).toBe(4);
    expect(studio3dMaxReferenceImages("tripo-3d")).toBe(4);
    expect(studio3dMaxReferenceImages("hyper3d-rodin")).toBe(5);
  });
});
