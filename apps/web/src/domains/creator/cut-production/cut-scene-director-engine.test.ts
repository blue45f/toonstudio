import { describe, expect, it } from "vitest";

import {
  applyScrollRhythmAndFrameBreak,
  buildDutchFramePoints,
  composeDialoguePingPongCuts,
  composeFiveCutSceneFromBrief,
  detectKillerCuts,
  proposeNextCutBranches,
  splitCutIntoThreeActionSequence,
} from "./cut-scene-director-engine";

import type { BubbleEl, El, FrameEl } from "../studio-element-model";

function boxesOverlap(a: BubbleEl, b: BubbleEl): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

describe("cut-scene-director-engine", () => {
  it("한 줄 브리프를 원경→투샷→눈 클로즈업→침묵 여백→돌입 5컷 씬으로 편성한다", () => {
    const noir = composeFiveCutSceneFromBrief({
      briefText: "비 오는 밤 옥상 대치",
      canvasW: 800,
      startY: 100,
    });
    const calm = composeFiveCutSceneFromBrief({
      briefText: "평온한 카페 아침 일상",
      canvasW: 800,
      startY: 100,
    });
    expect(noir.sceneTone).toBe("noir-rain");
    expect(calm.sceneTone).toBe("daily-calm");
    expect(noir.frames).toHaveLength(5);
    expect(noir.blueprints.map((bp) => bp.role)).toEqual([
      "establishing",
      "two-shot",
      "eye-closeup",
      "silence-gap",
      "action-entry",
    ]);
    expect(noir.blueprints[0]!.mood).toBe("cool-night");
    expect(noir.blueprints[3]!.gutterBeforePx).toBeGreaterThan(calm.blueprints[3]!.gutterBeforePx);
    expect(noir.blueprints[4]!.gutterBeforePx).toBeLessThan(calm.blueprints[4]!.gutterBeforePx);
    expect(noir.blueprints[4]!.fxStyle).toBe("action-speedlines");
    expect(noir.frames[4]!.points).toHaveLength(8);
    expect(noir.blueprints[0]!.dialogueSeed).toBeTruthy();

    const romance = composeFiveCutSceneFromBrief({
      briefText: "하교길 설레는 고백 로맨스",
      canvasW: 720,
      startY: 0,
      includeDialogueSeed: false,
    });
    expect(romance.sceneTone).toBe("romance");
    expect(romance.blueprints[0]!.mood).toBe("soft-romance");
    expect(romance.blueprints[0]!.fxStyle).toBe("romance-bokeh-petals");
    expect(romance.blueprints[0]!.dialogueSeed).toBeUndefined();
  });

  it("대화 핑퐁 컷 분할이 180도 시선 법칙, 말풍선 변형, 안전 여백, 0 겹침을 보장한다", () => {
    const res = composeDialoguePingPongCuts({
      lines: [
        { speaker: "지우", text: "여기까지 온 이유가 뭐야?" },
        { speaker: "도현", text: "그만 멈춰!" },
        { speaker: "지우", text: "(설마 벌써 눈치챈 건가…)" },
      ],
      canvasW: 800,
      startY: 40,
    });
    expect(res.frames).toHaveLength(3);
    expect(res.bubbles).toHaveLength(3);
    expect(res.blueprints.map((bp) => bp.gazeDirection)).toEqual([
      "left-to-right",
      "right-to-left",
      "left-to-right",
    ]);
    expect(res.bubbles.map((b) => b.variant)).toEqual(["speech", "shout", "thought"]);
    expect(res.bubbles[0]!.tail).toBe("left");
    expect(res.bubbles[1]!.tail).toBe("right");

    res.bubbles.forEach((bubble, i) => {
      const frame = res.frames[i]!;
      expect(bubble.x).toBeGreaterThanOrEqual(frame.x + 20);
      expect(bubble.x + bubble.width).toBeLessThanOrEqual(frame.x + frame.width - 20);
      expect(bubble.y).toBeGreaterThanOrEqual(frame.y + 20);
      expect(bubble.y + bubble.height).toBeLessThanOrEqual(frame.y + frame.height - 20);
    });
    for (let i = 0; i < res.bubbles.length; i += 1) {
      for (let j = i + 1; j < res.bubbles.length; j += 1) {
        expect(boxesOverlap(res.bubbles[i]!, res.bubbles[j]!)).toBe(false);
      }
    }
  });

  it("다음 컷 제안이 정확히 3갈래 초안을 반환한다", () => {
    const elements: El[] = [
      { id: "f1", type: "frame", x: 0, y: 0, width: 600, height: 400 },
      {
        id: "b1",
        type: "bubble",
        variant: "shout",
        text: "피해!",
        x: 60,
        y: 60,
        width: 140,
        height: 70,
        fill: "#FFFFFF",
        textFill: "#1E1C24",
        rotation: 0,
      },
    ];
    const branches = proposeNextCutBranches({
      elements,
      activeFrameId: "f1",
      currentPose: "standing-front",
      currentMood: "neutral-day",
    });
    expect(branches).toHaveLength(3);
    expect(branches.map((b) => b.kindLabelKo)).toEqual([
      "감정 클로즈업",
      "시점 반전 (리버스 샷)",
      "템포 전환 (장소·여백)",
    ]);
    expect(branches[0]!.mood).toBe("dramatic-rim");
    expect(branches[0]!.fxStyle).toBe("action-speedlines");
    expect(branches[2]!.suggestedGutterPx).toBeGreaterThan(120);
  });

  it("단일 컷을 눈 클로즈업→전신 타격→틸트 피니시 3연속 액션 컷으로 분할한다", () => {
    const sourceFrame: FrameEl = { id: "src-1", type: "frame", x: 40, y: 200, width: 640, height: 420 };
    const result = splitCutIntoThreeActionSequence({
      sourceFrame,
      canvasW: 720,
      mood: "cool-night",
      basePose: "standing-front",
    });
    expect(result.frames).toHaveLength(3);
    expect(result.blueprints.map((bp) => bp.role)).toEqual([
      "eye-closeup",
      "action-strike",
      "tilt-finish",
    ]);
    expect(result.blueprints[0]!.mood).toBe("dramatic-rim");
    expect(result.blueprints[1]!.fxStyle).toBe("action-speedlines");
    expect(result.frames[1]!.points).toHaveLength(8);
    expect(result.frames[2]!.points).toHaveLength(8);
    expect(result.frames[1]!.y).toBeGreaterThan(result.frames[0]!.y + result.frames[0]!.height);
    expect(result.frames[2]!.y).toBeGreaterThan(result.frames[1]!.y + result.frames[1]!.height);
    const flat = buildDutchFramePoints(600, 400, 0);
    expect(flat).toEqual([0, 0, 600, 0, 600, 400, 0, 400]);
  });

  it("킬러 컷을 선별하고 침묵 여백·액션 거터·더치 앵글 재배치 시 내부 요소 Y 좌표를 동기 이동한다", () => {
    const elements: El[] = [
      { id: "f1", type: "frame", x: 40, y: 0, width: 600, height: 300 },
      { id: "f2", type: "frame", x: 40, y: 360, width: 600, height: 300 },
      {
        id: "f3",
        type: "frame",
        x: 40,
        y: 720,
        width: 600,
        height: 460,
        storyBeat: { type: "climax", summary: "결전" },
      },
      { id: "f4", type: "frame", x: 40, y: 1240, width: 600, height: 300 },
      {
        id: "b-calm",
        type: "bubble",
        variant: "speech",
        text: "오늘 날씨가 좋네.",
        x: 80,
        y: 420,
        width: 200,
        height: 70,
        fill: "#FFFFFF",
        textFill: "#1E1C24",
        rotation: 0,
      },
      {
        id: "b-killer",
        type: "bubble",
        variant: "shout",
        text: "피해! 폭발한다!!",
        x: 80,
        y: 780,
        width: 220,
        height: 80,
        fill: "#FFFFFF",
        textFill: "#1E1C24",
        rotation: 0,
        tailAnchorPoint: { x: 200, y: 920 },
      },
      {
        id: "d-killer",
        type: "draw",
        points: [120, 820, 240, 960],
        stroke: "#1E1C24",
        strokeWidth: 3,
      },
    ];

    const candidates = detectKillerCuts(elements);
    const killerIds = candidates.filter((c) => c.isKiller).map((c) => c.frameId);
    expect(killerIds).toContain("f3");
    expect(killerIds).not.toContain("f2");

    const updated = applyScrollRhythmAndFrameBreak(elements, killerIds);
    expect(updated.map((el) => el.id)).toEqual(elements.map((el) => el.id));

    const f2 = updated.find((el): el is FrameEl => el.id === "f2")!;
    const f3 = updated.find((el): el is FrameEl => el.id === "f3")!;
    const f4 = updated.find((el): el is FrameEl => el.id === "f4")!;
    const bKiller = updated.find((el): el is BubbleEl => el.id === "b-killer")!;
    const dKiller = updated.find((el) => el.id === "d-killer" && el.type === "draw")!;

    expect(f3.y - (f2.y + f2.height)).toBe(180);
    expect(f4.y - (f3.y + f3.height)).toBe(24);
    expect(f3.points).toHaveLength(8);
    expect(f2.points).toBeUndefined();

    const f3Delta = f3.y - 720;
    expect(bKiller.y).toBe(780 + f3Delta);
    expect(bKiller.tailAnchorPoint?.y).toBe(920 + f3Delta);
    if (dKiller.type === "draw") {
      expect(dKiller.points).toEqual([120, 820 + f3Delta, 240, 960 + f3Delta]);
    }
    expect(elements.find((el): el is FrameEl => el.id === "f3")!.y).toBe(720);
  });
});
