import "./__tests__/layered-stage-storage-fixture";
import { describe, expect, it } from "vitest";

import { readStudioCssPalette } from "../color/studio-css-palette";
import {
  exportCssClassPalette,
  exportCssVariablePalette,
  importCssVariablePalette,
} from "../studio-palette-interchange";
import { loadDocumentLayerRecipes, mergeDocumentLayerRecipes } from "./layered-stage-comfy-recipe-store";
import {
  importStudioCollabPaletteRecipeBundleJson,
  serializeStudioCollabPaletteRecipeBundleJson,
  StudioCollabBundleImportError,
} from "./studio-collab-palette-recipe-bundle";

describe("05 단일 클래스 CSS 팔레트 왕복 + 서명된 레시피·상업 권리 사이드카 번들", () => {
  it("가져오기 중 별도 저장소에 추가된 레시피도 문서에 복원할 전체 결과에 포함한다", async () => {
    const recipe = {
      templateId: "controlnet-ipadapter-hybrid" as const,
      seed: 17,
      checkpointName: "webtoon.safetensors",
      controlNetName: "lineart",
      guideImageName: "guide.png",
      faceReferenceImageName: "face.png",
      wanUnetName: "",
      promptFingerprint: "fixture",
      imageContentHash: "0123456789abcdef",
      capturedAtIso: "2026-12-09T02:30:00.000Z",
    };
    const embeddedRecipes = { embedded: recipe };
    const concurrentRecipes = { concurrent: { ...recipe, seed: 18 } };
    await mergeDocumentLayerRecipes("collab-concurrent", "doc-concurrent", concurrentRecipes);
    const bundle = serializeStudioCollabPaletteRecipeBundleJson({
      documentId: "source-doc", documentTitle: "공유 원고",
      palette: { name: "야간", colors: [{ hex: "#0f172a", name: "배경" }] },
      layerRecipes: { imported: { ...recipe, seed: 19 } },
      commercialRightsLedger: [], exportedAtIso: "2026-12-09T02:35:00.000Z",
    });
    const restored = await importStudioCollabPaletteRecipeBundleJson(bundle.jsonText, {
      actorId: "collab-concurrent", persistToDocumentId: "doc-concurrent", embeddedRecipes,
    });
    expect(Object.keys(restored.layerRecipes).sort()).toEqual(["concurrent", "embedded", "imported"]);
    expect(restored.layerRecipes).toEqual(await loadDocumentLayerRecipes("collab-concurrent", "doc-concurrent"));
    expect(restored.layerRecipes.concurrent).toEqual(concurrentRecipes.concurrent);
  });

  it("exportCssClassPalette가 한글·영문 스와치 이름과 색상을 readStudioCssPalette / importCssVariablePalette와 1:1 무손실 왕복한다", () => {
    const sourcePalette = {
      name: "1화 주연 야간 팔레트",
      colors: [
        { hex: "#1e293b", name: "강현_코트_기본" },
        { hex: "#38bdf8", name: "네온-림라이트" },
        { hex: "#f8fafc", name: "HighlightEdge" },
      ],
    };

    const exported = exportCssClassPalette(sourcePalette);
    expect(exported.exportedColors).toBe(3);
    expect(exported.data).toContain(".강현_코트_기본 {");
    expect(exported.data).toContain("  color: #1e293b;");
    expect(exported.data).not.toContain(":root");

    const directRead = readStudioCssPalette(exported.data);
    expect(directRead.fatal).toBe(false);
    expect(directRead.colors).toEqual([
      { hex: "#1e293b", name: "강현_코트_기본" },
      { hex: "#38bdf8", name: "네온-림라이트" },
      { hex: "#f8fafc", name: "HighlightEdge" },
    ]);

    const imported = importCssVariablePalette(exported.data);
    expect(imported.palette.colors).toEqual(directRead.colors);

    // 기존 :root 변수 포맷 내보내기도 회귀 없이 유지
    const legacyVarCss = exportCssVariablePalette(sourcePalette);
    expect(legacyVarCss.data).toContain(":root {");
  });

  it("단일 클래스 CSS 팔레트 + ComfyUI 생성 레시피 + 상업 권리 원장을 서명 번들로 내보내고 위변조를 차단한다", async () => {
    const serialized = serializeStudioCollabPaletteRecipeBundleJson({
      documentId: "doc-ep1-collab",
      documentTitle: "옥상 추격전 1화 작화본",
      palette: {
        name: "옥상 야간 채색 팔레트",
        colors: [
          { hex: "#0f172a", name: "심야_배경" },
          { hex: "#f59e0b", name: "역광_하이라이트" },
        ],
      },
      layerRecipes: {
        "layer-bg-1": {
          templateId: "controlnet-ipadapter-hybrid",
          seed: 987654321,
          checkpointName: "sdxl_webtoon_v4.safetensors",
          controlNetName: "control_v11p_sd15_lineart",
          guideImageName: "perspective2d_controlnet_guide.png",
          faceReferenceImageName: "faceid_front_color.png",
          wanUnetName: "",
          promptFingerprint: "fp_scene1_cut1",
          imageContentHash: "0123456789abcdef",
          capturedAtIso: "2026-12-09T02:30:00.000Z",
        },
      },
      commercialRightsLedger: [
        {
          layerId: "layer-bg-1",
          layerName: "배경 레이어",
          licenseStatus: "owned",
          commercialUseAllowed: true,
          sourceModelOrPack: "내부 승인 SDXL 체크포인트",
        },
        {
          layerId: "layer-prop-2",
          layerName: "외부 소품 참조",
          licenseStatus: "unknown",
          commercialUseAllowed: false,
        },
      ],
      exportedAtIso: "2026-12-09T02:35:00.000Z",
    });

    expect(serialized.exportedColorCount).toBe(2);
    expect(serialized.exportedRecipeCount).toBe(1);
    expect(serialized.rightsBlockedLayerIds).toEqual(["layer-prop-2"]);

    const restored = await importStudioCollabPaletteRecipeBundleJson(
      serialized.jsonText,
      {
        actorId: "collab-artist-b",
        persistToDocumentId: "doc-ep1-restored",
      },
    );
    expect(restored.palette.name).toBe("옥상 야간 채색 팔레트");
    expect(restored.palette.colors).toEqual([
      { hex: "#0f172a", name: "심야_배경" },
      { hex: "#f59e0b", name: "역광_하이라이트" },
    ]);
    expect(restored.layerRecipes["layer-bg-1"]?.seed).toBe(987654321);
    expect(restored.rightsBlockedLayerIds).toEqual(["layer-prop-2"]);

    const persisted = await loadDocumentLayerRecipes(
      "collab-artist-b",
      "doc-ep1-restored",
    );
    expect(persisted["layer-bg-1"]?.imageContentHash).toBe("0123456789abcdef");

    // 시드나 상업 권리 플래그가 변조되면 integrity-mismatch 에러로 즉시 거부
    const tamperedJson = serialized.jsonText.replace(
      '"commercialUseAllowed": false',
      '"commercialUseAllowed": true',
    );
    await expect(importStudioCollabPaletteRecipeBundleJson(tamperedJson))
      .rejects.toThrowError(StudioCollabBundleImportError);
  });
});
