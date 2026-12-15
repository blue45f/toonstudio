import { describe, expect, it } from "vitest";

import {
  planStudioFocusLineSegments,
  planStudioSpeedLineSegments,
} from "../render/studio-radial-line-geometry";
import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "../studio-cuttoon-editor/studio-seeded-canvas-pages-merge";
import type { PageState } from "../project/page-state";
import {
  autoInjectKineticLinesInPages,
  buildKineticElementSvgSegments,
  buildKonvaKineticLinesElement,
  recommendCutKineticLinesPreset,
  solveBalloonSafeFocusGeometry,
} from "./studio-kinetic-lines-seed";
import { seedPanelsFromScript } from "./studio-script-to-panels-seed";

describe("studio-kinetic-lines-seed", () => {
  it("maps camera shots, emotional cues, and silence keywords to FocusLines, SpeedLines, or none", () => {
    expect(recommendCutKineticLinesPreset({ cameraShotCode: "ECU" }).presetId).toBe("focusLines");
    expect(recommendCutKineticLinesPreset({ cameraShotCode: "CU" }).presetId).toBe("focusLines");
    expect(recommendCutKineticLinesPreset({ cameraShotCode: "LOW" }).presetId).toBe("focusLines");
    expect(recommendCutKineticLinesPreset({ cameraShotCode: "HIGH" }).presetId).toBe(
      "speedVertical",
    );
    expect(recommendCutKineticLinesPreset({ cameraShotCode: "MS" }).presetId).toBe(
      "speedHorizontal",
    );
    expect(recommendCutKineticLinesPreset({ cameraShotCode: "OTS" }).presetId).toBe(
      "speedHorizontal",
    );
    expect(recommendCutKineticLinesPreset({ cameraShotCode: "WS" }).presetId).toBe("none");
    expect(recommendCutKineticLinesPreset({ cameraShotCode: "MCU" }).presetId).toBe("none");

    // MCU + thought upgrades to soft focusLines
    expect(
      recommendCutKineticLinesPreset({
        cameraShotCode: "MCU",
        dialogueKind: "thought",
      }).presetId,
    ).toBe("focusLines");

    // WS + explosion/shout overrides to high-impact focusLines
    expect(
      recommendCutKineticLinesPreset({
        cameraShotCode: "WS",
        dialogueKind: "shout",
        dialogueText: "봉인이 폭발했어!",
      }).presetId,
    ).toBe("focusLines");

    // Action direction overrides
    expect(
      recommendCutKineticLinesPreset({
        cameraShotCode: "WS",
        actionDirectionKo: "어두운 복도를 급히 달려간다",
      }).presetId,
    ).toBe("speedHorizontal");
    expect(
      recommendCutKineticLinesPreset({
        cameraShotCode: "WS",
        actionDirectionKo: "높은 계단 아래로 수직 낙하한다",
      }).presetId,
    ).toBe("speedVertical");

    // Calm silence suppresses noisy lines
    expect(
      recommendCutKineticLinesPreset({
        cameraShotCode: "CU",
        actionDirectionKo: "깊은 정적과 침묵이 감돈다",
      }).presetId,
    ).toBe("none");
  });

  it("dodges speech-balloon collisions and expands innerRadius around dialogue boxes", () => {
    const frame = { x: 48, y: 120, width: 624, height: 600 };
    const cleanGeom = solveBalloonSafeFocusGeometry({
      frame,
      focalPoint: { x: 360, y: 200 },
      shotCode: "CU",
    });

    // Place a speech balloon directly over (360, 200) and another near center
    const crowdedGeom = solveBalloonSafeFocusGeometry({
      frame,
      focalPoint: { x: 360, y: 200 },
      occupiedBoxes: [
        { x: 200, y: 150, width: 320, height: 110 },
        { x: 220, y: 420, width: 300, height: 100 },
      ],
      shotCode: "CU",
    });

    // Focal Y shifts downward away from the upper balloon at y=150..260
    expect(crowdedGeom.centerYRatio).toBeGreaterThan(cleanGeom.centerYRatio);
    expect(crowdedGeom.innerRadius).toBeGreaterThanOrEqual(84);
    expect(crowdedGeom.outerRadius).toBeGreaterThan(crowdedGeom.innerRadius + 100);
  });

  it("delegates segment planning 1:1 to Konva studio-radial-line-geometry planners", () => {
    const frame = { x: 48, y: 120, width: 624, height: 560 };
    const focusEl = buildKonvaKineticLinesElement({
      elementId: "kin-focus-1",
      frameElementId: "frame-1",
      frame,
      presetOverride: "focusLines",
    })!;
    expect(focusEl.type).toBe("focusLines");
    const focusSegs = buildKineticElementSvgSegments(focusEl, { x: frame.x, y: frame.y });
    const expectedFocusSegs = planStudioFocusLineSegments({
      id: focusEl.id,
      width: focusEl.width,
      height: focusEl.height,
      lineCount: focusEl.lineCount,
      innerRadius: focusEl.innerRadius,
      outerRadius: focusEl.outerRadius,
      noise: focusEl.noise,
      centerXRatio: focusEl.centerXRatio,
      centerYRatio: focusEl.centerYRatio,
    });
    expect(focusSegs).toEqual(expectedFocusSegs);

    const speedEl = buildKonvaKineticLinesElement({
      elementId: "kin-speed-1",
      frameElementId: "frame-1",
      frame,
      presetOverride: "speedVertical",
    })!;
    expect(speedEl.type).toBe("speedLines");
    expect(speedEl.direction).toBe("vertical");
    const speedSegs = buildKineticElementSvgSegments(speedEl, { x: frame.x, y: frame.y });
    const expectedSpeedSegs = planStudioSpeedLineSegments({
      id: speedEl.id,
      width: speedEl.width,
      height: speedEl.height,
      lineCount: speedEl.lineCount,
      direction: speedEl.direction,
    });
    expect(speedSegs).toEqual(expectedSpeedSegs);
  });

  it("seeds kinetic lines immediately after frame (behind bubbles) and merges into live Konva PageState with frameClipId", () => {
    const script = [
      "[컷 1 - CU 클로즈업]",
      "서연(외침): 봉인이 지금 깨어나고 있어!",
      "",
      "[컷 2 - HIGH 부감]",
      "계단 아래로 수직 낙하하는 등불",
      "민수: 어서 잡아!",
    ].join("\n");

    const seeded = seedPanelsFromScript(script, {
      pageIdPrefix: "kin-test",
      autoKineticLines: true,
    });
    const pageEls = seeded.pages[0]!.elements;
    const typesInOrder = pageEls.map((el) => el.type);
    expect(typesInOrder).toEqual([
      "frame",
      "focusLines",
      "bubble",
      "frame",
      "speedLines",
      "bubble",
    ]);

    const initialLivePages: PageState[] = [
      {
        id: "live-1",
        canvasH: 1280,
        bg: "#ffffff",
        bgGrad: null,
        elements: [],
      },
    ];
    const merged = mergeSeededDialoguePagesIntoLiveCanvasPages(
      initialLivePages,
      "live-1",
      seeded.pages,
    );
    const liveEls = merged[0]!.elements;
    const konvaFocus = liveEls.find((el) => el.type === "focusLines");
    const konvaSpeed = liveEls.find((el) => el.type === "speedLines");
    expect(konvaFocus?.type).toBe("focusLines");
    expect(konvaFocus?.frameClipId).toBe("kin-test-1-frame-1");
    expect(konvaSpeed?.type).toBe("speedLines");
    if (konvaSpeed?.type === "speedLines") {
      expect(konvaSpeed.direction).toBe("vertical");
      expect(konvaSpeed.frameClipId).toBe("kin-test-1-frame-2");
    }
  });

  it("injects kinetic lines in Story Editor pages right after frames while skipping locked frames", () => {
    const pages = [
      {
        id: "p-1",
        elements: [
          { id: "f-1", type: "frame", name: "컷 1 · LOW", x: 48, y: 120, width: 624, height: 520 },
          {
            id: "b-1",
            type: "bubble",
            variant: "shout",
            frameId: "f-1",
            x: 120,
            y: 160,
            width: 300,
            height: 96,
            text: "멈춰!",
          },
          {
            id: "f-locked",
            type: "frame",
            name: "컷 2 · CU",
            x: 48,
            y: 720,
            width: 624,
            height: 520,
            locked: true,
          },
          {
            id: "b-2",
            type: "bubble",
            variant: "round",
            frameId: "f-locked",
            x: 120,
            y: 760,
            width: 300,
            height: 96,
            text: "잠긴 컷 대사",
          },
        ],
      },
    ];

    const firstPass = autoInjectKineticLinesInPages(pages);
    expect(firstPass.injectedCount).toBe(1);
    expect(firstPass.lockedSkipped).toBe(1);
    expect(firstPass.pages[0]!.elements.map((el) => el.type)).toEqual([
      "frame",
      "focusLines",
      "bubble",
      "frame",
      "bubble",
    ]);

    const secondPass = autoInjectKineticLinesInPages(firstPass.pages);
    expect(secondPass.injectedCount).toBe(0);
    expect(secondPass.updatedCount).toBe(1);
  });
});
