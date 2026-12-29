import { describe, expect, it } from "vitest";
import type { BubbleEl, El, FrameEl, TextEl } from "../studio-element-model";
import { CUT_PSD_FOLDERS, type CutRgbaBuffer } from "./cut-production-types";
import {
  CUT_EXPRESSION_IDS,
  CUT_EXPRESSION_PRESETS,
  generateFacialExpressionOverlayLayer,
  generateSixCutExpressionSheet,
  proposeExpressionsFromDialogue,
} from "./cut-facial-expression-engine";

function bufferDigest(buffer: CutRgbaBuffer): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < buffer.data.length; i += 4) {
    hash = Math.imul(hash ^ buffer.data[i]!, 0x01000193);
    hash = Math.imul(hash ^ buffer.data[i + 1]!, 0x01000193);
    hash = Math.imul(hash ^ buffer.data[i + 2]!, 0x01000193);
    hash = Math.imul(hash ^ buffer.data[i + 3]!, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

function opaqueCount(buffer: CutRgbaBuffer): number {
  let count = 0;
  for (let i = 3; i < buffer.data.length; i += 4) {
    if (buffer.data[i]! > 20) count += 1;
  }
  return count;
}

describe("cut-facial-expression-engine", () => {
  it("8종 표정 프리셋과 가중치 계약을 빠짐없이 제공한다", () => {
    expect(CUT_EXPRESSION_IDS).toHaveLength(8);
    for (const id of CUT_EXPRESSION_IDS) {
      const preset = CUT_EXPRESSION_PRESETS[id];
      expect(preset.id).toBe(id);
      expect(preset.labelKo.length).toBeGreaterThan(0);
      expect(preset.keywords.length).toBeGreaterThan(0);
      expect(preset.vrmWeights.happy).toBeGreaterThanOrEqual(0);
      expect(preset.vrmWeights.angry).toBeLessThanOrEqual(1);
    }
  });

  it("좌표 기반으로 활성 프레임 내부 대사만 읽어 상위 3개 표정을 제안한다", () => {
    const frameA: FrameEl = { id: "frame-a", type: "frame", x: 0, y: 0, width: 300, height: 300 };
    const bubbleInA: BubbleEl = {
      id: "b-a", type: "bubble", variant: "angry", text: "감히 날 배신해?! 그만해!",
      x: 40, y: 40, width: 160, height: 80, fill: "#FFFFFF", textFill: "#111111", rotation: 0,
    };
    const bubbleOutside: BubbleEl = {
      id: "b-out", type: "bubble", variant: "heart", text: "두근두근 너무 설레 사랑해",
      x: 420, y: 40, width: 160, height: 80, fill: "#FFFFFF", textFill: "#111111", rotation: 0,
    };
    const textInA: TextEl = {
      id: "t-a", type: "text", text: "화나!", x: 60, y: 150, width: 80, fontSize: 22, fill: "#111", rotation: 0,
    };
    const elements: El[] = [frameA, bubbleInA, bubbleOutside, textInA];
    const angerTop = proposeExpressionsFromDialogue(elements, "frame-a");
    expect(angerTop).toHaveLength(3);
    expect(angerTop[0].expressionId).toBe("anger");
    expect(angerTop[0].confidence).toBeGreaterThan(angerTop[1].confidence);

    const frameB: FrameEl = { id: "frame-b", type: "frame", x: 380, y: 0, width: 300, height: 300 };
    const flutterTop = proposeExpressionsFromDialogue([frameA, frameB, bubbleInA, bubbleOutside], "frame-b");
    expect(flutterTop[0].expressionId).toBe("flutter");

    const fallbackTop = proposeExpressionsFromDialogue([], null);
    expect(fallbackTop).toHaveLength(3);
    expect(fallbackTop[0].confidence).toBeLessThanOrEqual(0.32);
  });

  it("8종 표정 오버레이를 서로 다른 결정적 투명 RGBA 레이어로 생성한다", () => {
    const digests: string[] = [];
    for (const expressionId of CUT_EXPRESSION_IDS) {
      const layer = generateFacialExpressionOverlayLayer({ width: 96, height: 96, expressionId });
      const repeat = generateFacialExpressionOverlayLayer({ width: 96, height: 96, expressionId });
      expect(layer.role).toBe("lineart");
      expect(layer.folder).toBe(CUT_PSD_FOLDERS.characterColor);
      expect(layer.source.isServerAi).toBe(false);
      expect(layer.aiProvenance).toBeUndefined();
      expect(layer.expressionId).toBe(expressionId);
      expect(opaqueCount(layer.rgba)).toBeGreaterThan(60);
      expect(layer.rgba.data).toEqual(repeat.rgba.data);
      const digest = bufferDigest(layer.rgba);
      expect(digests).not.toContain(digest);
      digests.push(digest);
    }
  });

  it("3×2 격자 6컷 표정 시트와 표정 가중치 맵을 반환한다", () => {
    const sheet = generateSixCutExpressionSheet({ cellWidth: 64, cellHeight: 72 });
    expect(sheet.width).toBe(192);
    expect(sheet.height).toBe(144);
    expect(sheet.cells).toHaveLength(6);
    expect(sheet.cells[0]).toMatchObject({ col: 0, row: 0, expressionId: "joy", labelKo: "기쁨" });
    expect(sheet.cells[5]).toMatchObject({ col: 2, row: 1, expressionId: "flustered", labelKo: "당황" });
    expect(Object.keys(sheet.vrmExpressionMap)).toHaveLength(6);
    expect(sheet.vrmExpressionMap.joy?.happy).toBe(CUT_EXPRESSION_PRESETS.joy.vrmWeights.happy);
    expect(opaqueCount(sheet.rgba)).toBeGreaterThan(400);
  });
});
