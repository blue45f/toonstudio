import { describe, expect, it } from "vitest";

import { studioFrameClip } from "@toonstudio/studio-project-model/frame-clip";
import {
  autoApplyPanelSlantAndGutterInPages,
  buildSlantQuadPoints,
  clampBoxIntoSlantQuad,
  isLocalBoxInsideSlantQuad,
  recommendCutPanelSlantAndGutter,
} from "./studio-cut-panel-slant-gutter-seed";
import type { DialoguePageLike } from "./studio-dialogue-batch";
import { seedPanelsFromScript } from "./studio-script-to-panels-seed";
import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "../studio-cuttoon-editor/studio-seeded-canvas-pages-merge";

describe("studio-cut-panel-slant-gutter-seed", () => {
  it("구도·카메라 샷·감정 비트에 맞춰 사선 프리셋과 세로 스크롤 여백(140/220/340px)을 결정론적으로 추천한다", () => {
    const actionCut = recommendCutPanelSlantAndGutter({
      cutNumber: 1,
      totalCuts: 4,
      cameraShotCode: "CU",
      compositionKo: "대각선 충돌 구도",
      dialogueKind: "shout",
      dialogueText: "지금 당장 피해!",
    });
    expect(actionCut.presetId).toBe("action-slash");
    expect(actionCut.gutterAfterPx).toBe(140);
    expect(actionCut.pacingBeat).toBe("tight");

    const lowAngleCut = recommendCutPanelSlantAndGutter({
      cutNumber: 2,
      totalCuts: 4,
      cameraShotCode: "LOW",
      compositionKo: "로우앵글 올려다보기",
      dialogueKind: "speech",
      dialogueText: "저 탑 꼭대기에서 빛이 내려와.",
    });
    expect(lowAngleCut.presetId).toBe("taper-up");
    expect(lowAngleCut.gutterAfterPx).toBe(220);

    const highAngleThought = recommendCutPanelSlantAndGutter({
      cutNumber: 3,
      totalCuts: 4,
      cameraShotCode: "HIGH",
      compositionKo: "하이앵글 부감 고립 구도",
      dialogueKind: "thought",
      dialogueText: "아무도 내 목소리를 듣지 못했다.",
    });
    expect(highAngleThought.presetId).toBe("taper-down");
    expect(highAngleThought.gutterAfterPx).toBe(340);

    const dutchFinal = recommendCutPanelSlantAndGutter({
      cutNumber: 4,
      totalCuts: 4,
      cameraShotCode: "ECU",
      compositionKo: "더치 앵글 클로즈업",
      dialogueKind: "speech",
      dialogueText: "봉인이 열렸다.",
    });
    expect(dutchFinal.presetId).toBe("dutch-left");
    expect(dutchFinal.gutterAfterPx).toBe(340);
  });

  it("buildSlantQuadPoints가 studioFrameClip 계약과 호환되는 8개 로컬 좌표를 생성하고 예각 말풍선 클리핑을 방지한다", () => {
    expect(buildSlantQuadPoints(624, 560, "rect")).toBeUndefined();

    const dutchPts = buildSlantQuadPoints(624, 560, "dutch-right")!;
    expect(dutchPts).toHaveLength(8);
    expect(dutchPts.every((n) => Number.isFinite(n))).toBe(true);

    const clip = studioFrameClip({
      x: 48,
      y: 120,
      width: 624,
      height: 560,
      points: dutchPts,
    });
    expect(clip).toEqual({
      x: 48,
      y: 120,
      width: 624,
      height: 560,
      points: [
        48 + dutchPts[0]!,
        120 + dutchPts[1]!,
        48 + dutchPts[2]!,
        120 + dutchPts[3]!,
        48 + dutchPts[4]!,
        120 + dutchPts[5]!,
        48 + dutchPts[6]!,
        120 + dutchPts[7]!,
      ],
    });

    // 좌상단 예각 모서리(0, dy)와 겹치는 말풍선을 안전 내측으로 보정
    const rawBox = { x: 52, y: 124, width: 300, height: 96 };
    const frame = { x: 48, y: 120, width: 624, height: 560 };
    expect(
      isLocalBoxInsideSlantQuad(
        { x: rawBox.x - frame.x, y: rawBox.y - frame.y, width: rawBox.width, height: rawBox.height },
        dutchPts,
        frame.width,
        frame.height,
        12,
      ),
    ).toBe(false);

    const clamped = clampBoxIntoSlantQuad({
      box: rawBox,
      frame,
      points: dutchPts,
      minPaddingPx: 14,
    });
    expect(clamped.adjusted).toBe(true);
    expect(
      isLocalBoxInsideSlantQuad(
        { x: clamped.x - frame.x, y: clamped.y - frame.y, width: rawBox.width, height: rawBox.height },
        dutchPts,
        frame.width,
        frame.height,
        12,
      ),
    ).toBe(true);

    // 실제 요소 폭이 사다리꼴 전 구간을 초과할 때 임의 축소·미검증 중점 폴백을 하지 않는다.
    const oversized = clampBoxIntoSlantQuad({
      box: { x: 48, y: 120, width: 610, height: 100 },
      frame,
      points: dutchPts,
      minPaddingPx: 14,
    });
    expect(oversized).toEqual({ x: 48, y: 120, adjusted: false });

    // 윗변은 좁지만 아랫변은 넓은 사다리꼴에서 아랫쪽 안전 구간으로 내려 실제 크기가 들어맞는지 검증한다.
    const taperPts = buildSlantQuadPoints(624, 560, "taper-up")!;
    const taperBox = { x: 96, y: 128, width: 510, height: 96 };
    const taperClamped = clampBoxIntoSlantQuad({
      box: taperBox,
      frame,
      points: taperPts,
      minPaddingPx: 14,
    });
    expect(taperClamped.adjusted).toBe(true);
    expect(
      isLocalBoxInsideSlantQuad(
        { x: taperClamped.x - frame.x, y: taperClamped.y - frame.y, width: taperBox.width, height: taperBox.height },
        taperPts,
        frame.width,
        frame.height,
        14,
      ),
    ).toBe(true);
  });

  it("seedPanelsFromScript에서 autoPanelSlantGutter 활성화 시 컷별 폴리곤 points와 호흡 여백을 반영하고 기본 호출은 하위 호환을 유지한다", () => {
    const script = [
      "[컷 1 - 액션 충돌 클로즈업]",
      "민수(외침): 지금 막아야 해!",
      "",
      "[컷 2 - 로우앵글]",
      "서연: 등불이 공중으로 떠오르고 있어.",
      "",
      "[컷 3 - 부감 정적 클리프행어]",
      "민수(생각): 이미 늦은 걸까.",
    ].join("\n");

    const legacy = seedPanelsFromScript(script);
    const legacyFrames = legacy.pages[0]!.elements.filter((el) => el.type === "frame");
    expect(legacyFrames[0]!.points).toBeUndefined();
    expect(legacyFrames[1]!.y! - (legacyFrames[0]!.y! + legacyFrames[0]!.height!)).toBe(220);

    const slanted = seedPanelsFromScript(script, {
      autoPanelSlantGutter: true,
      slantPresetByCut: { 2: "taper-up" },
    });
    const frames = slanted.pages[0]!.elements.filter((el) => el.type === "frame");
    expect(frames[0]!.slantPresetId).toBe("action-slash");
    expect(frames[0]!.points).toHaveLength(8);
    expect(frames[0]!.gutterAfterPx).toBe(140);
    expect(frames[1]!.y! - (frames[0]!.y! + frames[0]!.height!)).toBe(140);

    expect(frames[1]!.slantPresetId).toBe("taper-up");
    expect(frames[1]!.points).toHaveLength(8);
    expect(frames[2]!.slantPresetId).toBe("taper-down");
    expect(frames[2]!.gutterAfterPx).toBe(340);

    // 모든 자식 말풍선이 각 사선 폴리곤 프레임의 예각 내부 안전 영역 안에 위치하는지 검증
    for (const frame of frames) {
      if (!frame.points) continue;
      const children = slanted.pages[0]!.elements.filter(
        (el) => el.frameId === frame.id && (el.type === "bubble" || el.type === "text"),
      );
      for (const child of children) {
        expect(
          isLocalBoxInsideSlantQuad(
            {
              x: (child.x ?? 0) - frame.x!,
              y: (child.y ?? 0) - frame.y!,
              width: child.width ?? 280,
              height: child.height ?? 96,
            },
            frame.points,
            frame.width!,
            frame.height!,
            10,
          ),
        ).toBe(true);
      }
    }
  });

  it.each([false, true])("실제 크기의 자식이 들어가지 않으면 사선과 부분 이동을 함께 보류한다 (locked=%s)", (locked) => {
    const frame = { id: "frame", type: "frame" as const, name: "로우앵글", x: 48, y: 120, width: 624, height: 500 };
    const oversized = { id: "wide", type: "bubble" as const, frameId: frame.id, x: 54, y: 140, width: 610, height: 100, locked };
    const fitting = { id: "fit", type: "text" as const, frameId: frame.id, x: 52, y: 125, width: 240, height: 80 };
    const pages: readonly DialoguePageLike[] = [{ id: "p", elements: [frame, oversized, fitting] }];

    const proposed = buildSlantQuadPoints(frame.width, frame.height, "taper-up");
    expect(isLocalBoxInsideSlantQuad({ x: oversized.x - frame.x, y: oversized.y - frame.y, width: oversized.width, height: oversized.height }, proposed, frame.width, frame.height, 0)).toBe(false);
    const result = autoApplyPanelSlantAndGutterInPages(pages);
    expect(result.slantedFrameCount).toBe(0);
    expect(result.insetClampedCount).toBe(0);
    const elements = result.pages[0]!.elements;
    expect(elements.find((el) => el.id === frame.id)).toEqual({ ...frame, gutterAfterPx: 220 });
    expect(elements.find((el) => el.id === oversized.id)).toEqual(oversized);
    expect(elements.find((el) => el.id === fitting.id)).toEqual(fitting);
  });

  it("스토리 에디터 autoApplyPanelSlantAndGutterInPages와 Konva PageState 병합이 자식 좌표 이동·잠금 보호·실제 FrameEl.points 반영을 수행한다", () => {
    const pages: readonly DialoguePageLike[] = [
      {
        id: "p-slant",
        elements: [
          {
            id: "f-1",
            type: "frame",
            name: "컷 1 · 더치 액션",
            x: 48,
            y: 120,
            width: 624,
            height: 500,
          },
          {
            id: "atmo-1",
            type: "draw",
            kind: "rect",
            frameId: "f-1",
            x: 48,
            y: 120,
            width: 624,
            height: 500,
            points: [48, 120, 672, 620],
          },
          {
            id: "b-1",
            type: "bubble",
            variant: "shout",
            frameId: "f-1",
            x: 52,
            y: 126,
            width: 300,
            height: 96,
            tailAnchorPoint: { x: 240, y: 360 },
            text: "피해!",
          },
          {
            id: "f-2",
            type: "frame",
            name: "컷 2 · 로우앵글",
            x: 48,
            y: 840,
            width: 624,
            height: 500,
          },
          {
            id: "b-2",
            type: "bubble",
            variant: "round",
            frameId: "f-2",
            x: 80,
            y: 880,
            width: 300,
            height: 96,
            tailAnchorPoint: { x: 260, y: 1120 },
            text: "위쪽을 봐!",
          },
          {
            id: "f-3-locked",
            type: "frame",
            name: "컷 3 · 잠금 프레임",
            x: 48,
            y: 1620,
            width: 624,
            height: 480,
            locked: true,
          },
        ],
      },
    ];

    const applied = autoApplyPanelSlantAndGutterInPages(pages);
    expect(applied.slantedFrameCount).toBe(2);
    expect(applied.lockedSkipped).toBe(1);
    expect(applied.insetClampedCount).toBeGreaterThanOrEqual(1);

    const els = applied.pages[0]!.elements;
    const f1 = els.find((e) => e.id === "f-1")!;
    const f2 = els.find((e) => e.id === "f-2")!;
    const b2 = els.find((e) => e.id === "b-2")!;
    const f3 = els.find((e) => e.id === "f-3-locked")!;

    expect(f1.slantPresetId).toBe("action-slash");
    expect(f1.gutterAfterPx).toBe(140);
    // f-2의 y가 840 -> 120 + 500 + 140 = 760으로 당겨지고 자식 b-2와 앵커도 -80px 함께 이동
    expect(f2.y).toBe(760);
    expect(f2.slantPresetId).toBe("taper-up");
    expect(b2.y).toBe(800);
    expect(b2.tailAnchorPoint?.y).toBe(1040);
    expect(f3.points).toBeUndefined();
    expect(f3.y).toBe(1620);

    // 실제 Konva PageState 신규 병합 및 기존 프레임 패치 검증
    const konvaFresh = mergeSeededDialoguePagesIntoLiveCanvasPages([], "p-slant", applied.pages);
    const konvaFrame1 = konvaFresh[0]!.elements.find((e) => e.id === "f-1");
    expect(konvaFrame1?.type).toBe("frame");
    if (konvaFrame1?.type === "frame") {
      expect(konvaFrame1.points).toEqual(f1.points);
    }

    // 정방("rect") 복원 시 기존 FrameEl.points가 깔끔히 제거되는지 검증
    const rectResetPages: readonly DialoguePageLike[] = [
      {
        id: "p-slant",
        elements: applied.pages[0]!.elements.map((e) =>
          e.id === "f-1" ? { ...e, slantPresetId: "rect", points: undefined } : e,
        ),
      },
    ];
    const konvaPatched = mergeSeededDialoguePagesIntoLiveCanvasPages(
      konvaFresh,
      "p-slant",
      rectResetPages,
    );
    const patchedFrame1 = konvaPatched[0]!.elements.find((e) => e.id === "f-1");
    if (patchedFrame1?.type === "frame") {
      expect(patchedFrame1.points).toBeUndefined();
    }
  });
});
