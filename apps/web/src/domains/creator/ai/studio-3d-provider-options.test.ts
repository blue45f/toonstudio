import { describe, expect, it } from "vitest";
import { DEFAULT_UNIFIED_AI_AUX_SETTINGS } from "@/shared/ai/unified-ai-settings";
import { studio3dMaxReferenceImages, studio3dPhotoPlan, studio3dProviderKey, studio3dProviderOptions, studio3dSupportsMode } from "./studio-3d-provider-options";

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
    expect(studio3dMaxReferenceImages("varco-3d")).toBe(4);
    expect(studio3dMaxReferenceImages("meshy-3d")).toBe(4);
    expect(studio3dMaxReferenceImages("tripo-3d")).toBe(4);
    expect(studio3dMaxReferenceImages("hyper3d-rodin")).toBe(5);
  });
});

describe("사진 기반 3D 요청의 발급처와 품질", () => {
  it("키 발급처를 확인하기 전이나 지원하지 않는 모드로는 요청을 구성하지 않는다", () => {
    expect(studio3dPhotoPlan(undefined, "webtoon", "").options).toBeUndefined();
    for (const surface of ["nc-openapi", "studio"] as const) {
      expect(studio3dSupportsMode("varco-3d", "text-to-3d", surface)).toBe(false);
      expect(studio3dSupportsMode("varco-3d", "texture-only", surface)).toBe(false);
      expect(studio3dSupportsMode("varco-3d", "image-to-3d", surface)).toBe(true);
      expect(studio3dSupportsMode("varco-3d", "multiview-to-3d", surface)).toBe(surface === "studio");
    }
  });

  it.each([
    ["studio", "webtoon", 2_000_000],
    ["studio", "character", 100_000],
    ["nc-openapi", "webtoon", 300_000],
  ] as const)("%s · %s에서 유효하지 않은 면 수를 보정해서 보내지 않는다", (surface, preset, max) => {
    for (const count of ["999", "1234.5", String(max + 1), "-1", "NaN", "1e4"]) {
      expect(studio3dPhotoPlan(surface, preset, count).options).toBeUndefined();
    }
    for (const count of [1000, max]) expect(studio3dPhotoPlan(surface, preset, String(count)).options?.targetFaceCount).toBe(count);
  });

  it("무료 플랜과 포즈용 설정은 지원되는 키와 옵션만 포함한다", () => {
    expect(studio3dPhotoPlan("studio", "free", "").options).toEqual({
      provider: "varco-3d", surface: "studio", geometryFormat: "GLB", targetFaceCount: 500_000, meshMode: "Raw",
      textureResolution: 1024, material: "PBR",
    });
    expect(studio3dPhotoPlan("nc-openapi", "free", "").options).toBeUndefined();
    expect(studio3dPhotoPlan("studio", "free", "12000").options).toBeUndefined();
    expect(studio3dPhotoPlan("studio", "character", "").options).toMatchObject({
      pose: "T-pose", meshMode: "Quad", targetFaceCount: 60_000, textureResolution: 4096,
    });
    expect(studio3dPhotoPlan("nc-openapi", "character", "").options).not.toHaveProperty("pose");
  });
});
