import { describe, expect, it } from "vitest";

import {
  autoApplyGutterTransitionsInPages,
  buildKonvaGutterTransitionElement,
  isGutterTransitionElement,
  recommendCutGutterTransition,
} from "./studio-cut-gutter-transition-seed";
import { autoApplyPanelSlantAndGutterInPages } from "./studio-cut-panel-slant-gutter-seed";
import { collectDialogueItems, type DialoguePageLike } from "./studio-dialogue-batch";
import { seedPanelsFromScript } from "./studio-script-to-panels-seed";
import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "../studio-cuttoon-editor/studio-seeded-canvas-pages-merge";

describe("studio-cut-gutter-transition-seed", () => {
  it("감정·시간·위기·클리프행어 단서에 맞춰 6종 전환 브리지 프리셋을 결정론적으로 추천한다", () => {
    expect(
      recommendCutGutterTransition({
        cutNumber: 1,
        totalCuts: 4,
        directionNote: "눈부신 섬광 폭발",
        dialogueKind: "shout",
        dialogueText: "빛이 터진다!",
      }).presetId,
    ).toBe("flash-white");

    expect(
      recommendCutGutterTransition({
        cutNumber: 2,
        totalCuts: 4,
        directionNote: "어린 시절 회상",
        dialogueKind: "thought",
        dialogueText: "그날의 기억이 떠올랐다.",
      }).presetId,
    ).toBe("flashback-mist");

    expect(
      recommendCutGutterTransition({
        cutNumber: 2,
        totalCuts: 4,
        directionNote: "잠시 후 석양",
        dialogueKind: "narration",
        dialogueText: "그로부터 한 시간이 흘렀다.",
      }).presetId,
    ).toBe("time-dusk");

    expect(
      recommendCutGutterTransition({
        cutNumber: 3,
        totalCuts: 4,
        directionNote: "붉은 살기와 기습 함정",
        dialogueKind: "speech",
        dialogueText: "뒤에 누가 있어!",
      }).presetId,
    ).toBe("crimson-tension");

    const finalCut = recommendCutGutterTransition({
      cutNumber: 4,
      totalCuts: 4,
      directionNote: "봉인된 문 앞",
      dialogueKind: "speech",
      dialogueText: "열렸다.",
    });
    expect(finalCut.presetId).toBe("fade-black");
    expect(finalCut.isFinalCut).toBe(true);

    expect(
      recommendCutGutterTransition({
        cutNumber: 1,
        totalCuts: 3,
        directionNote: "실내 대화",
        dialogueKind: "speech",
        dialogueText: "오늘 점심 뭐 먹을까?",
      }).presetId,
    ).toBe("none");
  });

  it("무클리핑 전체 폭(720px) 수직 선형 그라데이션 DrawEl을 생성하며 대사 목록 인덱스를 오염시키지 않는다", () => {
    expect(
      buildKonvaGutterTransitionElement({
        elementId: "g-none",
        sourceFrameId: "f-1",
        cutNumber: 1,
        frame: { x: 48, y: 120, width: 624, height: 500 },
        gutterAfterPx: 220,
        presetId: "none",
      }),
    ).toBeNull();

    const bridge = buildKonvaGutterTransitionElement({
      elementId: "g-1",
      sourceFrameId: "f-1",
      cutNumber: 1,
      isFinalCut: false,
      frame: { x: 48, y: 120, width: 624, height: 500 },
      gutterAfterPx: 260,
      canvasWidth: 720,
      presetId: "time-dusk",
    })!;
    expect(isGutterTransitionElement(bridge)).toBe(true);
    expect(bridge.frameId).toBeUndefined();
    expect(bridge.x).toBe(0);
    expect(bridge.y).toBe(620);
    expect(bridge.width).toBe(720);
    expect(bridge.height).toBe(260);
    expect(bridge.points).toEqual([0, 620, 720, 880]);
    expect(bridge.gradient?.type).toBe("linear");
    expect(bridge.gradient?.stops.length).toBeGreaterThanOrEqual(4);

    const script = [
      "[컷 1 - 섬광 각성]",
      "민수(외침): 깨어났어!",
      "",
      "[컷 2 - 클리프행어 암전]",
      "서연(생각): 그날의 봉인이었다.",
    ].join("\n");

    const seeded = seedPanelsFromScript(script, {
      autoPanelSlantGutter: true,
      autoGutterTransition: true,
      gutterTransitionByCut: { 2: "fade-black" },
    });
    const bridges = seeded.pages[0]!.elements.filter(isGutterTransitionElement);
    expect(bridges).toHaveLength(2);
    expect(bridges[0]!.gutterTransitionPresetId).toBe("flash-white");
    expect(bridges[1]!.gutterTransitionPresetId).toBe("fade-black");
    // 대사 목록 수집 시 전환 브리지가 절대 섞이지 않는지 확인
    expect(collectDialogueItems(seeded.pages)).toHaveLength(2);
  });

  it("스토리 에디터 일괄 연출·사선 여백 재정렬·실제 Konva PageState 무클리핑 병합 및 해제를 일관되게 수행한다", () => {
    const pages: readonly DialoguePageLike[] = [
      {
        id: "p-bridge",
        elements: [
          { id: "f-1", type: "frame", name: "컷 1 · 더치 섬광 폭발", x: 48, y: 120, width: 624, height: 500 },
          { id: "b-1", type: "bubble", variant: "shout", frameId: "f-1", x: 80, y: 180, width: 280, height: 96, text: "번쩍!" },
          { id: "f-2", type: "frame", name: "컷 2 · 심연 암전", x: 48, y: 840, width: 624, height: 500 },
          { id: "b-2", type: "bubble", variant: "thought", frameId: "f-2", x: 80, y: 900, width: 280, height: 96, text: "어둠이 내려앉는다." },
          { id: "f-3-locked", type: "frame", name: "컷 3 · 잠금 암전", x: 48, y: 1560, width: 624, height: 480, locked: true },
        ],
      },
    ];

    const transitioned = autoApplyGutterTransitionsInPages(pages);
    expect(transitioned.injectedCount).toBe(2);
    expect(transitioned.lockedSkipped).toBe(1);

    // 사선 컷·여백 리듬을 이어서 실행하면 여백(140px) 변화에 맞춰 전환 브리지 y·height도 자동 동기화된다
    const slantedAfter = autoApplyPanelSlantAndGutterInPages(transitioned.pages);
    const bridge1 = slantedAfter.pages[0]!.elements.find(
      (el) => isGutterTransitionElement(el) && el.gutterSourceFrameId === "f-1",
    )!;
    expect(bridge1.y).toBe(620);
    expect(bridge1.height).toBe(140);
    expect(bridge1.points).toEqual([0, 620, 720, 760]);

    // Konva PageState 병합 시 frameClipId가 없는 무클리핑 DrawEl로 반영되고 canvasH가 확장된다
    const konvaPages = mergeSeededDialoguePagesIntoLiveCanvasPages([], "p-bridge", slantedAfter.pages);
    const konvaBridges = konvaPages[0]!.elements.filter(
      (el) => el.type === "draw" && el.kind === "rect" && "name" in el && String(el.name).startsWith("여백 브리지"),
    );
    expect(konvaBridges).toHaveLength(2);
    for (const kb of konvaBridges) {
      expect("frameClipId" in kb ? kb.frameClipId : undefined).toBeUndefined();
    }

    // 브리지 제거 후 기존 Konva PageState 재병합 시 깔끔히 정리된다
    const clearedPages: readonly DialoguePageLike[] = [
      {
        id: "p-bridge",
        elements: slantedAfter.pages[0]!.elements.filter((el) => !isGutterTransitionElement(el)),
      },
    ];
    const konvaCleared = mergeSeededDialoguePagesIntoLiveCanvasPages(konvaPages, "p-bridge", clearedPages);
    const remainingBridges = konvaCleared[0]!.elements.filter(
      (el) => el.type === "draw" && el.kind === "rect" && "name" in el && String(el.name).startsWith("여백 브리지"),
    );
    expect(remainingBridges).toHaveLength(0);
  });
});
