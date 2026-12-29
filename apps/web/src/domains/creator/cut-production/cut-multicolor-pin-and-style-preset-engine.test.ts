import { describe, expect, it } from "vitest";
import { createCutRgbaBuffer, CUT_PSD_FOLDERS, type CutProductionLayer } from "./cut-production-types";
import {
  applyCustomArtStylePreservingComposition, blendCustomArtStylePresets, CHARACTER_COLOR_PIN_SLOTS,
  colorizeMultiCharacterWithPins, CUSTOM_ART_STYLE_MAX_PRESETS, CUSTOM_ART_STYLE_SQLITE_KEY,
  CUSTOM_ART_STYLE_SQLITE_NAMESPACE, deleteCustomArtStylePreset, inheritCharacterPinsToNextCut,
  learnCustomArtStyleFromReferences, loadCustomArtStylePresets, MULTI_COLOR_OUTPUT_MODES,
  propagateStyleOrCharacterSwapAcrossElements, saveCustomArtStylePreset,
  type CharacterColorPin, type CustomArtStyleDatabase,
} from "./cut-multicolor-pin-and-style-preset-engine";
import type { El } from "../studio-element-model";

function drawBoxOutline(width: number, height: number, boxes: readonly [number, number, number, number][]) {
  const buf = createCutRgbaBuffer(width, height);
  for (const [x0, y0, x1, y1] of boxes) {
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        if (x !== x0 && x !== x1 && y !== y0 && y !== y1) continue;
        const i = (y * width + x) * 4;
        buf.data[i] = 20; buf.data[i + 1] = 20; buf.data[i + 2] = 24; buf.data[i + 3] = 255;
      }
    }
  }
  return buf;
}

function makeMemoryDb(): CustomArtStyleDatabase & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    async kvGet(ns, key) { expect(ns).toBe(CUSTOM_ART_STYLE_SQLITE_NAMESPACE); return map.get(key) ?? null; },
    async kvCompareAndSet(ns, key, expected, next) {
      expect(ns).toBe(CUSTOM_ART_STYLE_SQLITE_NAMESPACE);
      if ((map.get(key) ?? null) !== expected) return false;
      if (next === null) map.delete(key); else map.set(key, next);
      return true;
    },
  };
}

function makeRef(width: number, height: number, fill: [number, number, number], ink: [number, number, number]) {
  const buf = createCutRgbaBuffer(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const c = x === 6 || x === 7 || y === 12 ? ink : fill;
      buf.data[i] = c[0]; buf.data[i + 1] = c[1]; buf.data[i + 2] = c[2]; buf.data[i + 3] = 255;
    }
  }
  return buf;
}

describe("cut-multicolor-pin-and-style-preset-engine", () => {
  it("A~F 다중 핀 채색이 먹선 장벽을 넘지 않고 4종 출력 모드와 source 메타를 보존한다", () => {
    expect(CHARACTER_COLOR_PIN_SLOTS).toEqual(["A", "B", "C", "D", "E", "F"]);
    expect(MULTI_COLOR_OUTPUT_MODES).toEqual(["merged-single", "base-only", "base-shadow-2step", "base-shadow-highlight"]);
    const lineart = drawBoxOutline(48, 32, [[3, 4, 20, 27], [27, 4, 44, 27]]);
    const pins: CharacterColorPin[] = [
      { slot: "A", xRatio: 11 / 47, yRatio: 15 / 31, colorHex: "#D64545", labelKo: "주인공" },
      { slot: "B", xRatio: 35 / 47, yRatio: 15 / 31, colorHex: "#3678C9", labelKo: "조연" },
    ];
    const aiSource = { isServerAi: true, provider: "server", model: "cut-ink", transport: "server" as const };
    const twoStep = colorizeMultiCharacterWithPins({ lineartRgba: lineart, pins, outputMode: "base-shadow-2step", mood: "warm-sunset", preserveSource: aiSource });
    expect(twoStep.layers.map((l) => l.role)).toEqual(["base-color", "cel-shadow", "cel-shadow", "lineart"]);
    expect(twoStep.layers.every((l) => l.source.isServerAi && l.source.provider === "server")).toBe(true);
    expect(twoStep.layers.at(-1)?.blendMode).toBe("multiply");

    const baseData = twoStep.layers[0]!.rgba.data;
    expect(Array.from(baseData.subarray((15 * 48 + 11) * 4, (15 * 48 + 11) * 4 + 3))).toEqual([214, 69, 69]);
    expect(Array.from(baseData.subarray((15 * 48 + 35) * 4, (15 * 48 + 35) * 4 + 3))).toEqual([54, 120, 201]);
    expect(baseData[(1 * 48 + 1) * 4 + 3]).toBe(0);

    const merged = colorizeMultiCharacterWithPins({ lineartRgba: lineart, pins, outputMode: "merged-single", mood: "neutral-day" });
    expect(merged.layers).toHaveLength(1);
    expect(merged.layers[0]!.source).toEqual({ isServerAi: false });
    expect(colorizeMultiCharacterWithPins({ lineartRgba: lineart, pins, outputMode: "base-only", mood: "cool-night" }).layers.map((l) => l.role)).toEqual(["base-color", "lineart"]);
    expect(colorizeMultiCharacterWithPins({ lineartRgba: lineart, pins, outputMode: "base-shadow-highlight", mood: "dramatic-rim" }).layers.map((l) => l.role)).toEqual(["base-color", "cel-shadow", "highlight", "lineart"]);
  });

  it("캐릭터 시트 없이 이전 컷 핀을 다음 컷 실루엣 중심으로 자동 승계한다", () => {
    const prevPins: CharacterColorPin[] = [
      { slot: "A", xRatio: 0.2, yRatio: 0.5, colorHex: "#D64545" },
      { slot: "B", xRatio: 0.8, yRatio: 0.5, colorHex: "#3678C9" },
    ];
    const nextLineart = drawBoxOutline(60, 40, [[10, 6, 26, 34], [36, 8, 54, 36]]);
    const inherited = inheritCharacterPinsToNextCut(prevPins, nextLineart);
    expect(inherited).toHaveLength(2);
    expect(inherited[0]!.slot).toBe("A");
    expect(inherited[0]!.xRatio).toBeCloseTo(18 / 59, 1);
    expect(inherited[1]!.slot).toBe("B");
    expect(inherited[1]!.xRatio).toBeCloseTo(45 / 59, 1);
  });

  it("1~3장 화풍 학습, SQLite 원자적 저장·동시 CAS·삭제·검증, 블렌딩과 구도/source 보존을 수행한다", async () => {
    const warmRef = makeRef(24, 24, [238, 174, 120], [34, 22, 18]);
    const coolRef = makeRef(24, 24, [94, 148, 214], [18, 24, 42]);
    expect(() => learnCustomArtStyleFromReferences([], "빈 목록")).toThrow();
    expect(() => learnCustomArtStyleFromReferences([warmRef, coolRef, warmRef, coolRef], "초과")).toThrow();

    const warmStyle = learnCustomArtStyleFromReferences([warmRef, warmRef], "따뜻한 석양 화풍");
    const coolStyle = learnCustomArtStyleFromReferences([coolRef], "차가운 야간 화풍");
    expect(warmStyle.paletteHexes).toHaveLength(6);
    expect(warmStyle.warmthBias).toBeGreaterThan(coolStyle.warmthBias);

    const db = makeMemoryDb();
    await Promise.all([saveCustomArtStylePreset(warmStyle, db), saveCustomArtStylePreset(coolStyle, db)]);
    expect((await loadCustomArtStylePresets(db)).map((p) => p.labelKo).sort()).toEqual(["따뜻한 석양 화풍", "차가운 야간 화풍"]);
    await expect(saveCustomArtStylePreset({ ...warmStyle, inkHex: "bad-hex" }, db)).rejects.toThrow();

    for (let i = 0; i < CUSTOM_ART_STYLE_MAX_PRESETS + 3; i += 1) {
      await saveCustomArtStylePreset({ ...warmStyle, id: `p-${i}`, labelKo: `화풍 ${i}` }, db);
    }
    expect(await loadCustomArtStylePresets(db)).toHaveLength(CUSTOM_ART_STYLE_MAX_PRESETS);
    await deleteCustomArtStylePreset(`p-${CUSTOM_ART_STYLE_MAX_PRESETS + 2}`, db);
    expect(await loadCustomArtStylePresets(db)).toHaveLength(CUSTOM_ART_STYLE_MAX_PRESETS - 1);
    db.map.set(CUSTOM_ART_STYLE_SQLITE_KEY, "{broken");
    await expect(loadCustomArtStylePresets(db)).rejects.toThrow();

    const blended = blendCustomArtStylePresets(warmStyle, coolStyle, 0.5);
    expect(blended.paletteHexes).toHaveLength(6);
    expect(blended.warmthBias).toBeLessThan(warmStyle.warmthBias);
    expect(blended.warmthBias).toBeGreaterThan(coolStyle.warmthBias);

    const aiLayer: CutProductionLayer = {
      id: "ai-base", name: "배경", role: "base-color", folder: CUT_PSD_FOLDERS.characterColor,
      rgba: coolRef, blendMode: "normal", opacity: 1, clipBelow: false, visible: true,
      source: { isServerAi: true, provider: "server", model: "art-gen", transport: "server" },
    };
    const styled = applyCustomArtStylePreservingComposition([aiLayer], warmStyle)[0]!;
    expect(styled.source).toEqual(aiLayer.source);
    expect(styled.rgba.data[3]).toBe(aiLayer.rgba.data[3]);
    expect(styled.rgba.data[0]!).toBeGreaterThan(coolRef.data[0]!);
  });

  it("컷 요소 전역·선택 프레임에 스타일과 캐릭터 교체를 정확히 전파한다", () => {
    const elements: El[] = [
      { id: "f1", type: "frame", x: 0, y: 0, width: 300, height: 300, stroke: "#111111", bg: "#FFFFFF", storyBeat: { type: "setup", summary: "민수가 문을 연다", continuity: { characterNames: ["민수"], costumes: { 민수: "교복" } } } },
      { id: "f2", type: "frame", x: 0, y: 340, width: 300, height: 300, stroke: "#111111", bg: "#FFFFFF" },
      { id: "b1", type: "bubble", variant: "speech", text: "민수야 이리 와!", x: 40, y: 40, width: 120, height: 60, fill: "#FFFFFF", textFill: "#111111", rotation: 0, frameClipId: "f1" },
      { id: "b2", type: "bubble", variant: "speech", text: "민수 도착", x: 40, y: 380, width: 120, height: 60, fill: "#FFFFFF", textFill: "#111111", rotation: 0, frameClipId: "f2" },
    ];
    const next = propagateStyleOrCharacterSwapAcrossElements(elements, {
      targetFrameIds: ["f1"], nextStrokeHex: "#2B3A67", nextBgHex: "#F4EDE2", swapCharacterFrom: "민수", swapCharacterTo: "지호",
    });
    const [f1, f2, b1, b2] = next as [Extract<El, { type: "frame" }>, Extract<El, { type: "frame" }>, Extract<El, { type: "bubble" }>, Extract<El, { type: "bubble" }>];
    expect(f1.stroke).toBe("#2B3A67");
    expect(f1.bgColor).toBe("#F4EDE2");
    expect(f1.storyBeat?.summary).toBe("지호가 문을 연다");
    expect(f1.storyBeat?.continuity?.characterNames).toEqual(["지호"]);
    expect(f1.storyBeat?.continuity?.costumes).toEqual({ 지호: "교복" });
    expect(b1.text).toBe("지호야 이리 와!");
    expect(f2.stroke).toBe("#111111");
    expect(b2.text).toBe("민수 도착");
  });
});
