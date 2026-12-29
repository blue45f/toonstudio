import { describe, expect, it } from "vitest";

import {
  buildEpisodeBatchCutPlan,
  generateLocalForegroundFxLayer,
  inferCutMoodFromDialogue,
} from "./cut-foreground-fx-and-batch";
import { CUT_PSD_FOLDERS } from "./cut-production-types";

import type { El } from "../studio-element-model";

describe("cut-foreground-fx-and-batch", () => {
  it("말풍선·대사 키워드와 말풍선 변형으로 조명 무드와 전경 효과를 추론한다", () => {
    const elements: El[] = [
      { id: "f-action", type: "frame", x: 0, y: 0, width: 400, height: 500 },
      {
        id: "b-action",
        type: "bubble",
        variant: "shout",
        text: "피해!",
        x: 40,
        y: 40,
        width: 140,
        height: 80,
        fill: "#ffffff",
        textFill: "#111111",
        rotation: 0,
      },
      { id: "f-romance", type: "frame", x: 0, y: 600, width: 400, height: 500 },
      {
        id: "b-romance",
        type: "bubble",
        variant: "speech",
        text: "두근거려서 말도 못 하겠어",
        x: 40,
        y: 660,
        width: 220,
        height: 80,
        fill: "#ffffff",
        textFill: "#111111",
        rotation: 0,
      },
    ];
    expect(inferCutMoodFromDialogue(elements, "f-action")).toMatchObject({
      mood: "dramatic-rim",
      fxStyle: "action-speedlines",
    });
    expect(inferCutMoodFromDialogue(elements, "f-romance")).toMatchObject({
      mood: "soft-romance",
      fxStyle: "romance-bokeh-petals",
    });
  });

  it("01 전경 연출 폴더용 RGBA 레이어를 결정적으로 생성한다", () => {
    const layer = generateLocalForegroundFxLayer(64, 64, "action-speedlines", 7);
    expect(layer.folder).toBe(CUT_PSD_FOLDERS.foregroundFx);
    expect(layer.source.isServerAi).toBe(false);
    expect(layer.visible).toBe(true);
    let opaqueCount = 0;
    for (let i = 3; i < layer.rgba.data.length; i += 4) {
      if (layer.rgba.data[i]! > 0) opaqueCount += 1;
    }
    expect(opaqueCount).toBeGreaterThan(20);
  });

  it("에피소드 배치 계획이 모든 보이는 컷의 레이어를 말풍선 아래에 aiProvenance 없이 삽입한다", () => {
    const elements: El[] = [
      { id: "f1", type: "frame", x: 0, y: 0, width: 300, height: 400 },
      { id: "f2", type: "frame", x: 0, y: 440, width: 300, height: 400 },
      { id: "f-hidden", type: "frame", x: 0, y: 880, width: 300, height: 400, hidden: true },
      {
        id: "b1",
        type: "bubble",
        variant: "shout",
        text: "가자!",
        x: 30,
        y: 30,
        width: 120,
        height: 60,
        fill: "#ffffff",
        textFill: "#111111",
        rotation: 0,
      },
    ];
    const plan = buildEpisodeBatchCutPlan(elements, {
      canvasW: 600,
      canvasH: 1400,
      pose: "standing-front",
      mood: "neutral-day",
      autoMoodFromDialogue: true,
      includeForegroundFx: true,
      renderScale: 0.2,
    });
    expect(plan.totalFrames).toBe(2);
    expect(plan.totalInsertedLayers).toBeGreaterThanOrEqual(10);
    expect(plan.aiProvenanceCount).toBe(0);
    const bubbleIdx = plan.elements.findIndex((el) => el.id === "b1");
    expect(bubbleIdx).toBeGreaterThan(0);
    for (let i = 0; i < bubbleIdx; i += 1) {
      const el = plan.elements[i]!;
      if (el.type === "image") {
        expect(el.aiProvenance).toBeUndefined();
      }
    }
  });
});
