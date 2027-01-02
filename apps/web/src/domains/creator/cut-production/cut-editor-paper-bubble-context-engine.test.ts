import { describe, expect, it } from "vitest";

import { createCutRgbaBuffer, CUT_PSD_FOLDERS, type CutProductionLayer } from "./cut-production-types";
import {
  applyEmotionGeometryToBubble,
  applyGlobalFrameCutBorder,
  BUBBLE_EMOTION_GEOMETRY_PRESETS,
  BUBBLE_EMOTION_IDS,
  buildDrawingAssistConfigSnapshot,
  buildJoinedBubbleSfxTextElement,
  buildPaperSandwichLayers,
  buildParametricEmotionBubblePolygon,
  DRAWING_ASSIST_QUICK_PRESETS,
  generateQuickEffectOverlayLayer,
  getPaperLayerDrawGuardMessage,
  harmonizeForegroundToBackgroundLighting,
  isPaperSandwichElement,
  mergeSpeechBubblesToConnectedElement,
  PAPER_SUBSTRATE_LABELS,
  PAPER_SUBSTRATE_PRESET_IDS,
  QUICK_EFFECT_OVERLAY_IDS,
  removeAllDialogueBubbles,
  resolveSelectionContextQuickActions,
  splitConnectedSpeechBubble,
  syncCanvasBubbleEditsBackToScript,
} from "./cut-editor-paper-bubble-context-engine";
import type { BubbleEl, El, FrameEl } from "../studio-element-model";

function makeBubble(id: string, text: string, x: number, y: number, width = 160, height = 80): BubbleEl {
  return { id, type: "bubble", variant: "speech", text, x, y, width, height, fill: "#FFFFFF", textFill: "#111111", rotation: 0 };
}

function makeSolidLayer(id: string, r: number, g: number, b: number, isServerAi: boolean): CutProductionLayer {
  const rgba = createCutRgbaBuffer(16, 16);
  for (let i = 0; i < rgba.data.length; i += 4) {
    rgba.data[i] = r; rgba.data[i + 1] = g; rgba.data[i + 2] = b; rgba.data[i + 3] = 255;
  }
  return {
    id, name: id, role: "base-color", folder: CUT_PSD_FOLDERS.characterColor, rgba,
    blendMode: "normal", opacity: 1, clipBelow: false, visible: true,
    source: isServerAi ? { isServerAi: true, provider: "server", model: "bg-gen", transport: "server" } : { isServerAi: false },
  };
}

describe("cut-editor-paper-bubble-context-engine", () => {
  it("5종 종이 깔기 레이어, 드로잉 가드, 5종 작화 보조 스냅샷을 정확히 구성한다", () => {
    expect(PAPER_SUBSTRATE_PRESET_IDS).toEqual(["hanji", "watercolor-paper", "newsprint", "manuscript-sheet", "coarse-grain"]);
    for (const id of PAPER_SUBSTRATE_PRESET_IDS) {
      expect(PAPER_SUBSTRATE_LABELS[id].length).toBeGreaterThan(0);
      const sandwich = buildPaperSandwichLayers(24, 24, id, 0.7);
      expect(sandwich.underlayLayer.role).toBe("background");
      expect(sandwich.underlayLayer.source).toEqual({ isServerAi: false });
      expect(sandwich.grainOverlayLayer.role).toBe("foreground-fx");
      expect(sandwich.grainOverlayLayer.blendMode).toBe("multiply");
      expect(sandwich.grainOverlayLayer.source).toEqual({ isServerAi: false });
    }

    const paperImg: El = { id: "paper-sandwich-grain-hanji", type: "image", src: "", x: 0, y: 0, width: 100, height: 100, rotation: 0, name: "한지 종이결 오버레이" };
    const normalImg: El = { id: "ink-layer-1", type: "image", src: "", x: 0, y: 0, width: 100, height: 100, rotation: 0, name: "선화" };
    expect(isPaperSandwichElement(paperImg)).toBe(true);
    expect(getPaperLayerDrawGuardMessage(paperImg)).toContain("종이 질감 레이어");
    expect(isPaperSandwichElement(normalImg)).toBe(false);
    expect(getPaperLayerDrawGuardMessage(normalImg)).toBeNull();

    expect(DRAWING_ASSIST_QUICK_PRESETS.map((p) => p.id)).toEqual([
      "ruler-30cm", "symmetry-vertical", "perspective-2pt", "stabilizer-35", "pen-only-mode",
    ]);
    const snap = buildDrawingAssistConfigSnapshot(["ruler-30cm", "symmetry-vertical", "stabilizer-35", "pen-only-mode"]);
    expect(snap.straightRulerEnabled).toBe(true);
    expect(snap.symmetryMode).toBe("vertical");
    expect(snap.perspectivePoints).toBe(0);
    expect(snap.stabilizerPercent).toBe(35);
    expect(snap.penOnlyInput).toBe(true);
    expect(snap.activeCount).toBe(4);
  });

  it("8종 감정 말풍선 폴리곤, 병합·분리, 대본 양방향 동기화, 전역 테두리, 이어진 효과음을 처리한다", () => {
    expect(BUBBLE_EMOTION_IDS).toEqual(["general", "serious", "action", "severe", "fury", "daily", "comedy", "custom"]);
    const baseBubble = makeBubble("b1", "지금 출발하자!", 20, 20, 180, 90);
    for (const emotion of BUBBLE_EMOTION_IDS) {
      const poly = buildParametricEmotionBubblePolygon(180, 90, BUBBLE_EMOTION_GEOMETRY_PRESETS[emotion]);
      expect(poly.length % 2).toBe(0);
      expect(poly.length).toBeGreaterThanOrEqual(6);
      for (let i = 0; i < poly.length; i += 2) {
        expect(poly[i]!).toBeGreaterThanOrEqual(0);
        expect(poly[i]!).toBeLessThanOrEqual(180);
        expect(poly[i + 1]!).toBeGreaterThanOrEqual(0);
        expect(poly[i + 1]!).toBeLessThanOrEqual(90);
      }
      const styled = applyEmotionGeometryToBubble(baseBubble, emotion);
      expect(styled.customShapePoints?.length).toBe(poly.length);
    }

    const b2 = makeBubble("b2", "늦으면 안 돼.", 40, 120, 160, 80);
    const merged = mergeSpeechBubblesToConnectedElement(baseBubble, b2);
    expect(merged.variant).toBe("double");
    expect(merged.text).toContain("지금 출발하자!");
    expect(merged.text).toContain("늦으면 안 돼.");
    const [splitA, splitB] = splitConnectedSpeechBubble(merged);
    expect(splitA.text).toBe("지금 출발하자!");
    expect(splitB.text).toBe("늦으면 안 돼.");
    expect(splitA.customShapePoints).toBeUndefined();

    const frames: FrameEl[] = [
      { id: "f1", type: "frame", x: 0, y: 0, width: 320, height: 240 },
      { id: "f2", type: "frame", x: 0, y: 260, width: 320, height: 240 },
    ];
    const script = "[컷 1]\n지호: 옛 대사\n(창밖을 본다)\n\n[컷 2]\n서연: 원래 대사";
    const synced = syncCanvasBubbleEditsBackToScript(script, frames, [
      makeBubble("c1", "새로 고친 대사!", 40, 40),
      makeBubble("c2", "두 번째 컷 대사", 40, 300),
    ]);
    expect(synced).toContain("지호: 새로 고친 대사!");
    expect(synced).toContain("(창밖을 본다)");
    expect(synced).toContain("서연: 두 번째 컷 대사");
    const partial = syncCanvasBubbleEditsBackToScript(script + "\n지호: 더 뒤에 남은 대사", frames, [makeBubble("c1", "첫 컷 수정", 40, 40)]);
    expect(partial).toContain("지호: 첫 컷 수정");
    expect(partial).toContain("서연: 원래 대사");
    expect(partial).toContain("지호: 더 뒤에 남은 대사");
    expect(syncCanvasBubbleEditsBackToScript("아직 컷 표시 없는 원본", frames, [baseBubble])).toBe("아직 컷 표시 없는 원본");
    expect(syncCanvasBubbleEditsBackToScript(script, frames, [])).toBe(script);

    const sfx = buildJoinedBubbleSfxTextElement({ text: "콰직!", style: "thriller-slash", x: 80, y: 90 });
    expect(sfx.type).toBe("text");
    expect(sfx.paintOrder).toBe("stroke");
    expect(sfx.strokeWidth).toBeGreaterThan(0);

    const mixed: El[] = [...frames, baseBubble, sfx];
    const withoutDialogues = removeAllDialogueBubbles(mixed);
    expect(withoutDialogues.some((el) => el.type === "bubble")).toBe(false);
    expect(withoutDialogues.some((el) => el.type === "text")).toBe(true);
    expect(withoutDialogues.filter((el) => el.type === "frame")).toHaveLength(2);

    const bordered = applyGlobalFrameCutBorder(mixed, { enabled: true, strokeWidthPx: 4, strokeHex: "#20222A" });
    expect((bordered[0] as FrameEl).strokeWidth).toBe(4);
    expect((bordered[0] as FrameEl).stroke).toBe("#20222A");
    const borderOff = applyGlobalFrameCutBorder(bordered, { enabled: false, strokeWidthPx: 4 });
    expect((borderOff[0] as FrameEl).strokeWidth).toBe(0);
  });

  it("선택 문맥 빠른 작업(비용 레인 포함), 9종 효과 오버레이, 배경 조명 정합(source 보존)을 검증한다", () => {
    const emptyCtx = resolveSelectionContextQuickActions([]);
    expect(emptyCtx.mode).toBe("empty-create");
    expect(emptyCtx.actions.every((a) => ["local-free", "cloud-free", "byok"].includes(a.costLane))).toBe(true);

    const singleCtx = resolveSelectionContextQuickActions([makeBubble("b1", "대사", 10, 10)]);
    expect(singleCtx.mode).toBe("single-edit");

    const multiCtx = resolveSelectionContextQuickActions([makeBubble("b1", "하나", 0, 0), makeBubble("b2", "둘", 0, 100)]);
    expect(multiCtx.mode).toBe("multi-ref-compose");
    expect(multiCtx.actions.some((a) => a.id === "merge-bubbles")).toBe(true);

    expect(QUICK_EFFECT_OVERLAY_IDS).toEqual([
      "focus-lines", "speed-lines", "fall-lines", "flash-burst",
      "screentone-10", "screentone-30", "screentone-60", "soft-bloom", "film-grain",
    ]);
    for (const kind of QUICK_EFFECT_OVERLAY_IDS) {
      const fx = generateQuickEffectOverlayLayer(24, 24, kind);
      expect(fx.role).toBe("foreground-fx");
      expect(fx.source).toEqual({ isServerAi: false });
      let nonZeroAlpha = 0;
      for (let i = 3; i < fx.rgba.data.length; i += 4) if (fx.rgba.data[i]! > 0) nonZeroAlpha += 1;
      expect(nonZeroAlpha).toBeGreaterThan(0);
    }

    const fg = makeSolidLayer("fg-char", 220, 220, 220, true);
    const warmBg = makeSolidLayer("bg-sunset", 240, 120, 60, false);
    const harmonized = harmonizeForegroundToBackgroundLighting(fg, warmBg, 0.7);
    expect(harmonized.source).toEqual(fg.source);
    expect(harmonized.rgba.data[0]!).toBeGreaterThan(harmonized.rgba.data[2]!);
    expect(harmonized.rgba.data[3]).toBe(255);
  });

  it("syncCanvasBubbleEditsBackToScript는 행 버킷 추이적 정렬로 입력 순서와 무관하게 같은 대본을 만든다", () => {
    const frames: FrameEl[] = [
      { id: "f-a", type: "frame", x: 100, y: 0, width: 100, height: 100 },
      { id: "f-b", type: "frame", x: 0, y: 8, width: 100, height: 100 },
      { id: "f-c", type: "frame", x: 200, y: 4, width: 100, height: 100 },
    ];
    const bubbles = [
      makeBubble("b-1", "대사 하나", 210, 12, 80, 40),
      makeBubble("b-2", "대사 둘", 110, 2, 80, 40),
      makeBubble("b-3", "대사 셋", 10, 9, 80, 40),
    ];
    const script = "[컷 1]\n가: 옛1\n\n[컷 2]\n나: 옛2\n\n[컷 3]\n다: 옛3";
    const orderA = syncCanvasBubbleEditsBackToScript(script, [frames[0]!, frames[1]!, frames[2]!], [bubbles[0]!, bubbles[1]!, bubbles[2]!]);
    const orderB = syncCanvasBubbleEditsBackToScript(script, [frames[2]!, frames[0]!, frames[1]!], [bubbles[2]!, bubbles[0]!, bubbles[1]!]);
    const orderC = syncCanvasBubbleEditsBackToScript(script, [frames[1]!, frames[2]!, frames[0]!], [bubbles[1]!, bubbles[2]!, bubbles[0]!]);
    expect(orderA).toBe(orderB);
    expect(orderB).toBe(orderC);
    expect(orderA).toContain("가: 대사 셋");
    expect(orderA).toContain("나: 대사 둘");
    expect(orderA).toContain("다: 대사 하나");
  });

  it("시각적 행 클러스터링으로 프레임 경계 분할(y=29,31)과 말풍선 세로 간격(17px) 오정렬을 막는다", () => {
    const framesAcrossOldBucket: FrameEl[] = [
      { id: "f-right", type: "frame", x: 200, y: 29, width: 120, height: 120 },
      { id: "f-left", type: "frame", x: 0, y: 31, width: 120, height: 120 },
    ];
    const frameScript = "[컷 1]\n가: 옛1\n\n[컷 2]\n나: 옛2";
    const syncedFrames = syncCanvasBubbleEditsBackToScript(frameScript, framesAcrossOldBucket, [
      makeBubble("b-right", "오른쪽 컷", 210, 40, 80, 40),
      makeBubble("b-left", "왼쪽 컷", 10, 42, 80, 40),
    ]);
    expect(syncedFrames).toBe("[컷 1]\n가: 왼쪽 컷\n\n[컷 2]\n나: 오른쪽 컷");

    const singleFrame: FrameEl[] = [{ id: "f-1", type: "frame", x: 0, y: 0, width: 400, height: 300 }];
    const stackedBubbles = [
      makeBubble("b-lower-left", "아래 왼쪽", 20, 29, 100, 30),
      makeBubble("b-upper-right", "위 오른쪽", 200, 12, 100, 30),
    ];
    const bubbleScript = "[컷 1]\n가: 옛1\n나: 옛2";
    const syncedBubbles = syncCanvasBubbleEditsBackToScript(bubbleScript, singleFrame, stackedBubbles);
    expect(syncedBubbles).toBe("[컷 1]\n가: 위 오른쪽\n나: 아래 왼쪽");

    const nonFiniteFrames: FrameEl[] = [
      { id: "f-nan", type: "frame", x: Number.NaN, y: Number.POSITIVE_INFINITY, width: 100, height: 100 },
      { id: "f-second", type: "frame", x: 200, y: 0, width: 100, height: 100 },
    ];
    const syncedNonFinite = syncCanvasBubbleEditsBackToScript(frameScript, nonFiniteFrames, [
      { ...makeBubble("b-nan", "보정 대사", 0, 0, 60, 40), frameClipId: "f-nan" },
      { ...makeBubble("b-second", "다음 대사", 210, 10, 60, 40), frameClipId: "f-second" },
    ]);
    expect(syncedNonFinite).toBe("[컷 1]\n가: 보정 대사\n\n[컷 2]\n나: 다음 대사");
  });
});
