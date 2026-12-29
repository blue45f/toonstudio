import { describe, expect, it } from "vitest";
import {
  applyArtStyleTransferToLayers,
  applyEraTransferToLayers,
  CUT_ART_STYLE_IDS,
  CUT_ART_STYLE_LABELS,
  CUT_ERA_IDS,
  CUT_ERA_LABELS,
  CUT_ERA_PRESETS,
  type CutArtStyleId,
  type CutEraId,
} from "./cut-era-style-transfer-engine";
import { createCutRgbaBuffer, CUT_PSD_FOLDERS, type CutProductionLayer } from "./cut-production-types";

function makeGradientLayer(id: string, role: CutProductionLayer["role"], isServerAi: boolean): CutProductionLayer {
  const rgba = createCutRgbaBuffer(24, 24);
  for (let y = 0; y < 24; y += 1) {
    for (let x = 0; x < 24; x += 1) {
      const i = (y * 24 + x) * 4;
      rgba.data[i] = Math.round((x / 23) * 240);
      rgba.data[i + 1] = Math.round((y / 23) * 210);
      rgba.data[i + 2] = 150;
      rgba.data[i + 3] = x === 0 && y === 0 ? 0 : 255;
    }
  }
  return {
    id, name: id, role,
    folder: role === "background" ? CUT_PSD_FOLDERS.backgroundCrowd : CUT_PSD_FOLDERS.characterColor,
    rgba,
    blendMode: role === "cel-shadow" ? "multiply" : role === "highlight" ? "screen" : "normal",
    opacity: 1,
    clipBelow: role === "cel-shadow" || role === "highlight",
    visible: true,
    source: isServerAi
      ? { isServerAi: true, provider: "server", model: "studio-model", transport: "server" }
      : { isServerAi: false },
  };
}

function bufferSignature(data: Uint8ClampedArray): string {
  let hash = 5381;
  for (let i = 0; i < data.length; i += 1) {
    hash = (Math.imul(hash, 33) ^ data[i]!) >>> 0;
  }
  return hash.toString(16);
}

describe("cut-era-style-transfer-engine", () => {
  it("5종 시대 프리셋 메타가 일관되고 전이 시 원본 비변이 및 AI 출처를 보존한다", () => {
    expect(CUT_ERA_IDS).toEqual(["modern", "joseon", "medieval", "wuxia", "cyberpunk"]);
    const baseLayer = makeGradientLayer("base-ai", "base-color", true);
    const bgLayer = makeGradientLayer("bg-local", "background", false);
    const snap = Uint8ClampedArray.from(baseLayer.rgba.data);

    const seenPropSigs = new Set<string>();
    for (const eraId of CUT_ERA_IDS) {
      expect(CUT_ERA_LABELS[eraId].length).toBeGreaterThan(0);
      expect(CUT_ERA_PRESETS[eraId].propsKo.length).toBeGreaterThanOrEqual(3);
      expect(CUT_ERA_PRESETS[eraId].paletteHexes.length).toBe(4);
      const res = applyEraTransferToLayers({ layers: [baseLayer, bgLayer], eraId });
      expect(res.era.id).toBe(eraId);
      expect(res.layers[0]!.source).toEqual({
        isServerAi: true, provider: "server", model: "studio-model", transport: "server",
      });
      expect(res.layers[1]!.source).toEqual({ isServerAi: false });
      expect(res.propOverlayLayer.source).toEqual({ isServerAi: false });
      expect(res.propOverlayLayer.aiProvenance).toBeUndefined();
      expect(res.layers[0]!.rgba.data[3]).toBe(0);
      expect(res.summaryKo).toContain(CUT_ERA_LABELS[eraId]);
      expect(res.propOverlayLayer.rgba.data.some((v, idx) => idx % 4 === 3 && v > 0)).toBe(true);
      seenPropSigs.add(bufferSignature(res.propOverlayLayer.rgba.data));
    }
    expect(seenPropSigs.size).toBe(5);
    expect(baseLayer.rgba.data).toEqual(snap);
  });

  it("6종 화풍 필터가 결정적으로 서로 다른 결과를 만들며 AI 출처와 비변이를 지킨다", () => {
    expect(CUT_ART_STYLE_IDS).toEqual([
      "webtoon-cel", "ink-wash", "watercolor", "noir-halftone", "pastel-storybook", "cyberpunk-neon",
    ]);
    const aiLayer = makeGradientLayer("char-ai", "base-color", true);
    const snap = Uint8ClampedArray.from(aiLayer.rgba.data);
    const sigs = new Map<CutArtStyleId, string>();

    for (const styleId of CUT_ART_STYLE_IDS) {
      expect(CUT_ART_STYLE_LABELS[styleId].length).toBeGreaterThan(0);
      const first = applyArtStyleTransferToLayers({ layers: [aiLayer], styleId });
      const repeat = applyArtStyleTransferToLayers({ layers: [aiLayer], styleId });
      expect(first.layers[0]!.rgba.data).toEqual(repeat.layers[0]!.rgba.data);
      expect(first.layers[0]!.source.isServerAi).toBe(true);
      expect(first.layers[0]!.source.provider).toBe("server");
      expect(first.labelKo).toBe(CUT_ART_STYLE_LABELS[styleId]);
      expect(first.summaryKo).toContain(CUT_ART_STYLE_LABELS[styleId]);
      sigs.set(styleId, bufferSignature(first.layers[0]!.rgba.data));
    }
    expect(new Set(sigs.values()).size).toBe(6);
    expect(aiLayer.rgba.data).toEqual(snap);
  });

  it("강도 0 화풍 전이는 원본 버퍼를 보존하고 빈 레이어 시대 전이도 안전하다", () => {
    const layer = makeGradientLayer("char-local", "base-color", false);
    const res = applyArtStyleTransferToLayers({ layers: [layer], styleId: "noir-halftone", strength: 0 });
    expect(res.layers[0]!.rgba.data).toEqual(layer.rgba.data);
    expect(res.layers[0]!.rgba.data).not.toBe(layer.rgba.data);

    const emptyEra = applyEraTransferToLayers({ layers: [], eraId: "joseon" as CutEraId });
    expect(emptyEra.layers).toEqual([]);
    expect(emptyEra.propOverlayLayer.rgba.width).toBe(64);
    expect(emptyEra.propOverlayLayer.source).toEqual({ isServerAi: false });
    expect(emptyEra.propOverlayLayer.aiProvenance).toBeUndefined();
  });
});
