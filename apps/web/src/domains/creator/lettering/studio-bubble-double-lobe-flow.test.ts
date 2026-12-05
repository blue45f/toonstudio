import { describe, expect, it } from "vitest";

import {
  buildEyeFlowSmoothSvgPath,
  evaluatePageEyeFlow,
  mergeConsecutiveSpeakerBubblesInPages,
  optimizePageEyeFlowStagger,
  splitDoubleLobeBubblesInPages,
  splitPacedDialogueBeats,
} from "./studio-bubble-double-lobe-flow";
import { doubleBubblePathData } from "./studio-bubble-path";
import type { DialoguePageLike } from "./studio-dialogue-batch";
import {
  reconcileScriptWithCanvasEdits,
  seedPanelsFromScript,
  syncCanvasDialoguesBackToScript,
} from "./studio-script-to-panels-seed";

describe("studio-bubble-double-lobe-flow — connected two-beat double-lobe balloons & S-curve eye-flow", () => {
  it("parses explicit two-beat pause markers (// and blank paragraph breaks) into upper & lower lobes", () => {
    const slashBeat = splitPacedDialogueBeats("잠깐만… // 방금 저 불빛 봤어?");
    expect(slashBeat.isTwoBeat).toBe(true);
    expect(slashBeat.upperBeat).toBe("잠깐만…");
    expect(slashBeat.lowerBeat).toBe("방금 저 불빛 봤어?");
    expect(slashBeat.combinedDoubleText).toBe("잠깐만…\n\n방금 저 불빛 봤어?");

    const paragraphBeat = splitPacedDialogueBeats("첫 번째 호흡 대사\n\n두 번째 결정타 대사");
    expect(paragraphBeat.isTwoBeat).toBe(true);
    expect(paragraphBeat.upperBeat).toBe("첫 번째 호흡 대사");
    expect(paragraphBeat.lowerBeat).toBe("두 번째 결정타 대사");

    const plain = splitPacedDialogueBeats("단일 호흡 일반 대사입니다.");
    expect(plain.isTwoBeat).toBe(false);
    expect(plain.lowerBeat).toBe("");
  });

  it("merges consecutive same-speaker speech bubbles in the same cut into Konva variant 'double' and splits back losslessly", () => {
    const pages: readonly DialoguePageLike[] = [
      {
        id: "p-1",
        groups: [{ id: "g-locked", name: "잠금 그룹", locked: true }],
        elements: [
          { id: "f-1", type: "frame", name: "컷 1 · MS", order: 1, x: 48, y: 120, width: 624, height: 640 },
          {
            id: "b-1",
            type: "bubble",
            variant: "round",
            name: "민수 대사",
            frameId: "f-1",
            order: 1,
            x: 84,
            y: 164,
            width: 300,
            height: 96,
            text: "설마 아직 안 끝났어?",
          },
          {
            id: "b-2",
            type: "bubble",
            variant: "round",
            name: "민수 대사",
            frameId: "f-1",
            order: 2,
            x: 112,
            y: 288,
            width: 300,
            height: 96,
            tail: "left",
            tailAnchorPoint: { x: 220, y: 540 },
            text: "등불 봉인이 다시 열리고 있어!",
          },
          {
            id: "b-3-other",
            type: "bubble",
            variant: "round",
            name: "서연 대사",
            frameId: "f-1",
            order: 3,
            x: 340,
            y: 420,
            width: 300,
            height: 96,
            text: "뒤로 물러서!",
          },
          {
            id: "b-4-locked",
            type: "bubble",
            variant: "round",
            name: "서연 대사",
            groupId: "g-locked",
            frameId: "f-1",
            order: 4,
            x: 340,
            y: 520,
            width: 300,
            height: 96,
            text: "잠긴 말풍선은 건드리지 않는다.",
          },
        ],
      },
    ];

    const merged = mergeConsecutiveSpeakerBubblesInPages(pages, { canvasWidth: 720 });
    expect(merged.mergedPairCount).toBe(1);
    expect(merged.removedElementIds).toEqual(["b-2"]);
    expect(merged.lockedSkipped).toBeGreaterThanOrEqual(1);

    const mergedMinSu = merged.pages[0]!.elements.find((el) => el.id === "b-1")!;
    expect(mergedMinSu.variant).toBe("double");
    expect(mergedMinSu.height).toBeGreaterThanOrEqual(168);
    expect(mergedMinSu.text).toBe("설마 아직 안 끝났어?\n\n등불 봉인이 다시 열리고 있어!");
    expect(mergedMinSu.tailDirection).toBe("bottom");

    // Verify Konva doubleBubblePathData produces continuous waist silhouette without seam
    const waistSvgPath = doubleBubblePathData(mergedMinSu.width ?? 300, mergedMinSu.height ?? 176, {
      direction: mergedMinSu.tailDirection ?? "bottom",
      ratio: mergedMinSu.tailXRatio ?? 0.35,
      length: mergedMinSu.tailHeight ?? 30,
      base: 18,
      side: "left",
    });
    expect(waistSvgPath).toContain("Q");
    expect(waistSvgPath.endsWith("Z")).toBe(true);

    // Split back into two sequential round speech bubbles
    const split = splitDoubleLobeBubblesInPages(merged.pages, { canvasWidth: 720 });
    expect(split.splitCount).toBe(1);
    expect(split.createdElementIds).toEqual(["b-1-beat-2"]);

    const upper = split.pages[0]!.elements.find((el) => el.id === "b-1")!;
    const lower = split.pages[0]!.elements.find((el) => el.id === "b-1-beat-2")!;
    expect(upper.variant).toBe("round");
    expect(upper.tail).toBe("none");
    expect(upper.text).toBe("설마 아직 안 끝났어?");
    expect(lower.variant).toBe("round");
    expect(lower.text).toBe("등불 봉인이 다시 열리고 있어!");
    expect(lower.y!).toBeGreaterThan(upper.y!);
  });

  it("seeds '//' two-beat script lines directly as variant 'double', round-trips back to '//' on script sync, and merges consecutive speaker lines when autoMergeDoubleLobe is enabled", () => {
    const script = [
      "[컷 1 - 황궁 복도 클로즈업]",
      "민수: 잠깐만… // 방금 저 푸른 불빛 봤어?",
      "서연: 조용히 해.",
      "서연: 복도 끝에서 발소리가 들려!",
    ].join("\n");

    const seeded = seedPanelsFromScript(script, { canvasWidth: 720 });
    const cut1Dialogues = seeded.pages[0]!.elements.filter((el) => el.type === "bubble");
    expect(cut1Dialogues).toHaveLength(3);
    expect(cut1Dialogues[0]!.variant).toBe("double");
    expect(cut1Dialogues[0]!.height).toBe(172);
    expect(cut1Dialogues[0]!.text).toBe("잠깐만…\n\n방금 저 푸른 불빛 봤어?");

    // Edit lower lobe on canvas and sync back -> preserves single-line '//' script syntax
    const editedPages: readonly DialoguePageLike[] = seeded.pages.map((p) => ({
      ...p,
      elements: p.elements.map((el) =>
        el.id === cut1Dialogues[0]!.id
          ? { ...el, text: "잠깐만…\n\n봉인된 등불이 스스로 깨어났어!" }
          : el,
      ),
    }));
    const synced = syncCanvasDialoguesBackToScript(script, editedPages, seeded.bindings);
    expect(synced.updatedLineCount).toBe(1);
    expect(synced.updatedScript).toContain("민수: 잠깐만… // 봉인된 등불이 스스로 깨어났어!");

    // Reconcile preserves variant & text edits
    const reconciled = reconcileScriptWithCanvasEdits(
      seeded,
      `${script}\n\n[컷 2 - 추가]\n민수: 서두르자!`,
      editedPages,
      { canvasWidth: 720 },
    );
    const preservedFirst = reconciled.pages[0]!.elements.find((el) => el.id === cut1Dialogues[0]!.id)!;
    expect(preservedFirst.variant).toBe("double");
    expect(preservedFirst.text).toContain("스스로 깨어났어!");

    // With autoMergeDoubleLobe: true, Seo-yeon's two consecutive lines merge into a second double bubble
    const autoMergedSeed = seedPanelsFromScript(script, {
      canvasWidth: 720,
      autoMergeDoubleLobe: true,
    });
    const mergedBubbles = autoMergedSeed.pages[0]!.elements.filter((el) => el.type === "bubble");
    expect(mergedBubbles).toHaveLength(2);
    expect(mergedBubbles[0]!.variant).toBe("double");
    expect(mergedBubbles[1]!.variant).toBe("double");
    expect(mergedBubbles[1]!.text).toBe("조용히 해.\n\n복도 끝에서 발소리가 들려!");
  });

  it("evaluates 375px S-curve eye-flow violations (monotone vertical column & reverse Y-jump) and resolves stagger + tail re-snap via optimizePageEyeFlowStagger", () => {
    const monotonePage: DialoguePageLike = {
      id: "p-eye",
      elements: [
        { id: "f-1", type: "frame", name: "컷 1", order: 1, x: 48, y: 120, width: 624, height: 860 },
        { id: "b-1", type: "bubble", variant: "round", name: "민수 대사", frameId: "f-1", order: 1, x: 210, y: 160, width: 300, height: 96, text: "첫 대사" },
        { id: "b-2", type: "bubble", variant: "round", name: "서연 대사", frameId: "f-1", order: 2, x: 212, y: 320, width: 300, height: 96, text: "둘째 대사" },
        { id: "b-3", type: "bubble", variant: "round", name: "민수 대사", frameId: "f-1", order: 3, x: 208, y: 480, width: 300, height: 96, text: "셋째 대사" },
      ],
    };

    const initialFlow = evaluatePageEyeFlow(monotonePage, {
      viewportWidthPx: 375,
      scaleFromCanvasWidthPx: 720,
    });
    expect(initialFlow.monotoneColumnWarning).toBe(true);
    expect(initialFlow.passed).toBe(false);
    expect(initialFlow.svgCurvePathD).toContain("C ");

    const staggered = optimizePageEyeFlowStagger([monotonePage], { canvasWidth: 720 });
    expect(staggered.adjustedBubbleCount).toBe(3);
    expect(staggered.afterReport.monotoneColumnWarning).toBe(false);
    expect(staggered.afterReport.passed).toBe(true);
    expect(staggered.afterReport.score).toBe(100);
    expect(staggered.afterReport.horizontalSpreadPx).toBeGreaterThan(40);

    // Reverse Y-jump detection when order forces gaze upward
    const reversePage: DialoguePageLike = {
      id: "p-rev",
      elements: [
        { id: "f-1", type: "frame", name: "컷 1", order: 1, x: 48, y: 120, width: 624, height: 600 },
        { id: "b-low", type: "bubble", variant: "round", frameId: "f-1", order: 1, x: 100, y: 420, width: 260, height: 90, text: "아래 먼저" },
        { id: "b-high", type: "bubble", variant: "round", frameId: "f-1", order: 2, x: 340, y: 160, width: 260, height: 90, text: "위로 역류" },
      ],
    };
    const revReport = evaluatePageEyeFlow(reversePage, { viewportWidthPx: 375, scaleFromCanvasWidthPx: 720 });
    expect(revReport.reverseJumpCount).toBe(1);
    expect(revReport.passed).toBe(false);
    expect(buildEyeFlowSmoothSvgPath([])).toBe("");
  });
});
