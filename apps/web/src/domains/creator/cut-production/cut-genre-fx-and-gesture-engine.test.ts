import { describe, expect, it } from "vitest";

import {
  auditEpisodeRedPins,
  bakeEmissiveBounceAndRimLight,
  colorizeWithColorDots,
  GENRE_FX_PRESET_IDS,
  GENRE_FX_PRESETS,
  generateGenreVfxLayer,
  proposeKoreanSfxElement,
  snapCutTimeOfDayLighting,
} from "./cut-genre-fx-and-gesture-engine";
import { CUT_PSD_FOLDERS, createCutRgbaBuffer, parseHexRgb, type CutProductionLayer } from "./cut-production-types";

import type { El } from "../studio-element-model";

function makeCharacterLayers(size = 48): {
  baseColorLayer: CutProductionLayer;
  celShadowLayer: CutProductionLayer;
  highlightLayer: CutProductionLayer;
  lineartLayer: CutProductionLayer;
} {
  const base = createCutRgbaBuffer(size, size);
  const shadow = createCutRgbaBuffer(size, size);
  const highlight = createCutRgbaBuffer(size, size);
  const line = createCutRgbaBuffer(size, size);
  for (let y = 10; y < size - 10; y += 1) {
    for (let x = 12; x < size - 12; x += 1) {
      const i = (y * size + x) * 4;
      base.data[i] = 180; base.data[i + 1] = 190; base.data[i + 2] = 205; base.data[i + 3] = 255;
      if (x < size * 0.45) {
        shadow.data[i] = 120; shadow.data[i + 1] = 124; shadow.data[i + 2] = 148; shadow.data[i + 3] = 140;
      }
      if (x === 12 || x === size - 13 || y === 10 || y === size - 11) {
        line.data[i] = 30; line.data[i + 1] = 28; line.data[i + 2] = 36; line.data[i + 3] = 255;
      }
    }
  }
  return {
    baseColorLayer: { id: "base", name: "밑색", role: "base-color", folder: CUT_PSD_FOLDERS.characterColor, rgba: base, blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source: { isServerAi: false } },
    celShadowLayer: { id: "shadow", name: "셀 명암", role: "cel-shadow", folder: CUT_PSD_FOLDERS.characterColor, rgba: shadow, blendMode: "multiply", opacity: 1, clipBelow: true, visible: true, source: { isServerAi: false } },
    highlightLayer: { id: "hi", name: "하이라이트", role: "highlight", folder: CUT_PSD_FOLDERS.characterColor, rgba: highlight, blendMode: "screen", opacity: 1, clipBelow: true, visible: true, source: { isServerAi: false } },
    lineartLayer: { id: "line", name: "선화", role: "lineart", folder: CUT_PSD_FOLDERS.characterColor, rgba: line, blendMode: "normal", opacity: 1, clipBelow: false, visible: true, source: { isServerAi: false } },
  };
}

function opaqueCount(data: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count += 1;
  return count;
}

describe("cut-genre-fx-and-gesture-engine", () => {
  it("5종 장르 특수효과 레이어를 01 전경 연출에 생성하고 회피 박스를 비워 둔다", () => {
    const avoid = { x: 20, y: 18, width: 20, height: 18 };
    for (const presetId of GENRE_FX_PRESET_IDS) {
      const preset = GENRE_FX_PRESETS[presetId];
      const layer = generateGenreVfxLayer(64, 64, presetId, { seed: 11, avoidBoxes: [avoid] });
      expect(layer.folder).toBe(CUT_PSD_FOLDERS.foregroundFx);
      expect(layer.source.isServerAi).toBe(false);
      expect(layer.aiProvenance).toBeUndefined();
      expect(layer.blendMode).toBe(preset.blendMode);
      expect(opaqueCount(layer.rgba.data)).toBeGreaterThan(80);
      for (let y = avoid.y; y < avoid.y + avoid.height; y += 1) {
        for (let x = avoid.x; x < avoid.x + avoid.width; x += 1) {
          expect(layer.rgba.data[(y * 64 + x) * 4 + 3]).toBe(0);
        }
      }
    }
    const replay = generateGenreVfxLayer(48, 48, "hunter-magic-aura", { seed: 5 });
    const replayAgain = generateGenreVfxLayer(48, 48, "hunter-magic-aura", { seed: 5 });
    expect(replay.rgba.data).toEqual(replayAgain.rgba.data);
  });

  it("발광 VFX 색과 바람 방향으로 셀 명암·하이라이트 반사광을 직결 베이킹한다", () => {
    const layers = makeCharacterLayers(48);
    const originalShadow = new Uint8ClampedArray(layers.celShadowLayer.rgba.data);
    const baked = bakeEmissiveBounceAndRimLight({
      baseColorLayer: layers.baseColorLayer,
      celShadowLayer: layers.celShadowLayer,
      highlightLayer: layers.highlightLayer,
      presetId: "hunter-magic-aura",
      windDeg: 0,
      intensity: 0.9,
    });
    expect(baked.celShadowLayer.blendMode).toBe("multiply");
    expect(baked.celShadowLayer.clipBelow).toBe(true);
    expect(baked.highlightLayer.blendMode).toBe("screen");
    expect(baked.highlightLayer.clipBelow).toBe(true);
    expect(baked.affectedHighlightPixels).toBeGreaterThan(0);
    expect(baked.affectedShadowPixels).toBeGreaterThan(0);
    expect(baked.rimLightVector.x).toBeCloseTo(1, 2);
    // 오른쪽 바람 방향 림 픽셀이 밝은 시안 발광색으로 칠해진다.
    const rimIdx = (24 * 48 + 35) * 4;
    expect(baked.highlightLayer.rgba.data[rimIdx + 3]!).toBeGreaterThan(0);
    expect(baked.highlightLayer.rgba.data[rimIdx + 2]!).toBeGreaterThan(baked.highlightLayer.rgba.data[rimIdx]!);
    expect(layers.celShadowLayer.rgba.data).toEqual(originalShadow);
  });

  it("장르·감정 키워드별 한국어 효과음을 말풍선 회피 좌표로 배치한다", () => {
    const frame = { id: "f1", type: "frame" as const, x: 100, y: 200, width: 400, height: 520 };
    const existing: El[] = [
      {
        id: "b1", type: "bubble", variant: "speech", text: "거기 멈춰!",
        x: 280, y: 220, width: 190, height: 100, fill: "#fff", textFill: "#111", rotation: 0,
      },
    ];
    const sfx = proposeKoreanSfxElement({ frame, existingElements: existing, presetId: "rofan-jewel-bokeh" });
    expect(sfx.type).toBe("text");
    expect(sfx.text).toBe("두근");
    expect(sfx.sfxPresetId).toBe("sfx-dugun");
    expect(sfx.x).toBeGreaterThanOrEqual(frame.x);
    expect(sfx.x + sfx.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(sfx.rotation).not.toBe(0);
    const hitBubble = sfx.x < 470 && sfx.x + sfx.width > 280 && sfx.y < 320 && sfx.y + sfx.fontSize * 1.28 > 220;
    expect(hitBubble).toBe(false);

    const kwSfx = proposeKoreanSfxElement({ frame, emotionKeyword: "유리가 깨지며 균열" });
    expect(kwSfx.text).toBe("쩌억!");
  });

  it("색 점 2개로 밑색을 부드럽게 전파하고 명암·하이라이트 톤을 함께 맞춘다", () => {
    const layers = makeCharacterLayers(48);
    const result = colorizeWithColorDots({
      baseColorLayer: layers.baseColorLayer,
      celShadowLayer: layers.celShadowLayer,
      highlightLayer: layers.highlightLayer,
      dots: [
        { xRatio: 0.5, yRatio: 0.25, hex: "#E11D48" },
        { xRatio: 0.5, yRatio: 0.75, hex: "#2563EB" },
      ],
    });
    expect(result.appliedDotCount).toBe(2);
    expect(result.recoloredPixelCount).toBeGreaterThan(200);
    const topIdx = (14 * 48 + 24) * 4;
    const bottomIdx = (34 * 48 + 24) * 4;
    expect(result.baseColorLayer.rgba.data[topIdx]!).toBeGreaterThan(result.baseColorLayer.rgba.data[topIdx + 2]!);
    expect(result.baseColorLayer.rgba.data[bottomIdx + 2]!).toBeGreaterThan(result.baseColorLayer.rgba.data[bottomIdx]!);
    // 투명 배경은 그대로 유지된다.
    expect(result.baseColorLayer.rgba.data[3]).toBe(0);
  });

  it("4가지 시간대 칩이 선화는 건드리지 않고 색온도와 림라이트를 스냅한다", () => {
    const layers = makeCharacterLayers(40);
    const lineSnapshot = new Uint8ClampedArray(layers.lineartLayer.rgba.data);
    const morning = snapCutTimeOfDayLighting(layers, "morning");
    const rainy = snapCutTimeOfDayLighting(layers, "rainy-night");
    const sunset = snapCutTimeOfDayLighting(layers, "sunset");
    const flashback = snapCutTimeOfDayLighting(layers, "flashback");
    expect(layers.lineartLayer.rgba.data).toEqual(lineSnapshot);
    const mid = (20 * 40 + 20) * 4;
    expect(sunset.baseColorLayer.rgba.data[mid]!).toBeGreaterThan(rainy.baseColorLayer.rgba.data[mid]!);
    expect(rainy.baseColorLayer.rgba.data[mid + 2]!).toBeGreaterThan(flashback.baseColorLayer.rgba.data[mid + 2]!);
    expect(morning.labelKo).toBe("아침 햇살");
    expect(rainy.celShadowLayer.blendMode).toBe("multiply");
    expect(sunset.highlightLayer.blendMode).toBe("screen");
    expect(parseHexRgb("#FFB366").r).toBe(255);
  });

  it("에피소드 빨간 핀 점검이 이탈·과밀·좁은 거터·효과 누락·팔레트 불일치를 찾는다", () => {
    const elements: El[] = [
      { id: "f1", type: "frame", x: 0, y: 0, width: 320, height: 480, bgColor: "#22C55E" },
      { id: "f2", type: "frame", x: 0, y: 500, width: 320, height: 320 },
      { id: "b1", type: "bubble", variant: "shout", text: "피해!", x: 260, y: 20, width: 120, height: 60, fill: "#fff", textFill: "#111", rotation: 0 },
      { id: "b2", type: "bubble", variant: "speech", text: "어!", x: 20, y: 40, width: 100, height: 50, fill: "#fff", textFill: "#111", rotation: 0 },
      { id: "b3", type: "bubble", variant: "speech", text: "왜!", x: 20, y: 120, width: 100, height: 50, fill: "#fff", textFill: "#111", rotation: 0 },
      { id: "b4", type: "bubble", variant: "speech", text: "뭐!", x: 20, y: 200, width: 100, height: 50, fill: "#fff", textFill: "#111", rotation: 0 },
    ];
    const issues = auditEpisodeRedPins(elements, { lockedPaletteHexes: ["#1E1C24", "#3E5D82"] });
    const kinds = new Set(issues.map((i) => i.fixKind));
    expect(kinds.has("nudge-bubble-inside-frame")).toBe(true);
    expect(kinds.has("trim-bubble-density")).toBe(true);
    expect(kinds.has("expand-vertical-gutter")).toBe(true);
    expect(kinds.has("apply-killer-cut-fx")).toBe(true);
    expect(kinds.has("align-palette-tone")).toBe(true);
  });

  it("NaN intensity·softness를 안전하게 복구하고 비-HEX bgColor를 오탐하지 않는다", () => {
    const vfx = generateGenreVfxLayer(48, 48, "hunter-magic-aura", { intensity: Number.NaN, seed: 3 });
    expect(opaqueCount(vfx.rgba.data)).toBeGreaterThan(20);

    const layers = makeCharacterLayers(32);
    const baked = bakeEmissiveBounceAndRimLight({
      baseColorLayer: layers.baseColorLayer,
      celShadowLayer: layers.celShadowLayer,
      highlightLayer: layers.highlightLayer,
      intensity: Number.NaN,
    });
    expect(baked.affectedHighlightPixels).toBeGreaterThan(0);

    const colored = colorizeWithColorDots({
      baseColorLayer: layers.baseColorLayer,
      celShadowLayer: layers.celShadowLayer,
      highlightLayer: layers.highlightLayer,
      dots: [{ xRatio: 0.5, yRatio: 0.5, hex: "#E11D48" }],
      softness: Number.NaN,
    });
    const center = (16 * 32 + 16) * 4;
    expect(colored.baseColorLayer.rgba.data[center]!).toBeGreaterThan(80);
    expect(colored.baseColorLayer.rgba.data[center + 3]!).toBe(255);

    const nonHexIssues = auditEpisodeRedPins([
      { id: "f1", type: "frame", x: 0, y: 0, width: 320, height: 320, bgColor: "rgba(34, 197, 94, 0.5)" },
    ], { lockedPaletteHexes: ["#F8FAFC", "not-a-hex"] });
    expect(nonHexIssues.some((i) => i.fixKind === "align-palette-tone")).toBe(false);
  });
});
