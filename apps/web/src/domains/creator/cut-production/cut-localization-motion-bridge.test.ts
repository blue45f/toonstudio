import { describe, expect, it } from "vitest";

import {
  analyzeEpisodePacingAndCliffhanger,
  applyBalloonLocalizationPlan,
  buildCutParallaxMotionRig,
  CUT_PARALLAX_PRESET_LABELS,
  CUT_TARGET_LOCALE_LABELS,
  planCutBalloonLocalization,
} from "./cut-localization-motion-bridge";
import { createCutRgbaBuffer, CUT_PSD_FOLDERS, type CutProductionLayer } from "./cut-production-types";
import type { El } from "../studio-element-model";

function makeLayer(id: string, name: string, role: CutProductionLayer["role"]): CutProductionLayer {
  return {
    id,
    name,
    role,
    folder: CUT_PSD_FOLDERS.characterColor,
    rgba: createCutRgbaBuffer(8, 8),
    blendMode: "normal",
    opacity: 1,
    clipBelow: false,
    visible: true,
    source: { isServerAi: false },
  };
}

describe("cut-localization-motion-bridge", () => {
  it("언어별 폭 배수를 반영해 넘침 위험 말풍선을 계획하고 비변이로 축소 적용한다", () => {
    const elements: El[] = [
      { id: "f1", type: "frame", x: 0, y: 0, width: 400, height: 500 },
      {
        id: "b1",
        type: "bubble",
        variant: "speech",
        text: "오늘 저녁에 반드시 그 비밀을 확인해야 해!",
        x: 40,
        y: 60,
        width: 120,
        height: 60,
        fill: "#ffffff",
        textFill: "#111111",
        rotation: 0,
        fontSize: 22,
      },
      {
        id: "t1",
        type: "text",
        text: "짧은 대사",
        x: 40,
        y: 220,
        width: 240,
        fontSize: 18,
        fill: "#111111",
        rotation: 0,
      },
    ];
    expect(CUT_TARGET_LOCALE_LABELS.es).toBe("스페인어");
    const esPlan = planCutBalloonLocalization(elements, { targetLocale: "es", frameId: "f1" });
    const zhPlan = planCutBalloonLocalization(elements, { targetLocale: "zh", frameId: "f1" });
    const esBubble = esPlan.items.find((item) => item.elementId === "b1")!;
    const zhBubble = zhPlan.items.find((item) => item.elementId === "b1")!;

    expect(esBubble.widthMultiplier).toBe(1.34);
    expect(zhBubble.widthMultiplier).toBe(0.78);
    expect(esBubble.estimatedOverflowRatio).toBeGreaterThan(zhBubble.estimatedOverflowRatio);
    expect(esBubble.willOverflow).toBe(true);
    expect(esBubble.eraseBox.w).toBeGreaterThan(0);

    const applied = applyBalloonLocalizationPlan(elements, esPlan);
    expect(applied.map((el) => el.id)).toEqual(elements.map((el) => el.id));
    const originalBubble = elements[1]!;
    const patchedBubble = applied[1]!;
    expect(originalBubble.type === "bubble" ? originalBubble.fontSize : 0).toBe(22);
    expect(patchedBubble.type === "bubble" ? patchedBubble.fontSize : 0).toBeGreaterThanOrEqual(11);
    expect(patchedBubble.type === "bubble" ? patchedBubble.fontSize : 99).toBeLessThan(22);
  });

  it("2.5D 패럴랙스 모션 리그는 레이어 심도와 reducedMotionFallback을 함께 생성한다", () => {
    const layers = [
      makeLayer("bg-main", "실내 배경", "background"),
      makeLayer("cut-stamp-korean-crowd", "한국형 군중 실루엣", "background"),
      makeLayer("base", "밑색", "base-color"),
      makeLayer("line", "선화", "lineart"),
      makeLayer("fx", "전경 효과", "foreground-fx"),
    ];
    expect(CUT_PARALLAX_PRESET_LABELS["push-in"]).toBe("천천히 당기기");
    const rig = buildCutParallaxMotionRig({
      width: 800,
      height: 1000,
      layers,
      cameraPreset: "push-in",
      durationSec: 4,
    });
    expect(rig.durationSec).toBe(4);
    expect(rig.tracks.map((item) => item.depth)).toEqual([-0.6, -0.25, 0, 0, 0.45]);
    expect(rig.tracks[0]!.keyframes).toHaveLength(3);
    expect(rig.reducedMotionFallback.mode).toBe("static-keyframe");
    expect(rig.reducedMotionFallback.transform).toBe("none");
  });

  it("세로 스크롤 컷 간격과 대사 밀도, 마지막 컷 클리프행어 훅 점수를 계산한다", () => {
    const elements: El[] = [
      { id: "f1", type: "frame", x: 0, y: 0, width: 400, height: 320 },
      {
        id: "b1",
        type: "bubble",
        variant: "speech",
        text: "오늘 설명할 내용이 정말 길어서 말풍선 하나에 다 담기 어렵고 다음 문장까지 이어서 계속 이야기해야 하는 피로한 대사 구간입니다.",
        x: 40,
        y: 60,
        width: 280,
        height: 120,
        fill: "#ffffff",
        textFill: "#111111",
        rotation: 0,
      },
      { id: "f2", type: "frame", x: 0, y: 360, width: 400, height: 300 },
      { id: "f3", type: "frame", x: 0, y: 820, width: 400, height: 480 },
      {
        id: "b2",
        type: "bubble",
        variant: "shout",
        text: "설마… 진짜 너였어?!",
        x: 60,
        y: 920,
        width: 220,
        height: 90,
        fill: "#ffffff",
        textFill: "#111111",
        rotation: 0,
      },
    ];
    const analysis = analyzeEpisodePacingAndCliffhanger(elements);
    expect(analysis.frameCount).toBe(3);
    expect(analysis.dialogueFatigueFrameIds).toEqual(["f1"]);
    expect(analysis.silenceRatio).toBeGreaterThan(0);
    expect(analysis.gutterVariance).toBeGreaterThan(0);
    expect(analysis.cliffhangerScore).toBeGreaterThanOrEqual(75);
    expect(analysis.pacingScore).toBeGreaterThanOrEqual(0);
    expect(analysis.pacingScore).toBeLessThanOrEqual(100);
    expect(analysis.recommendationsKo.length).toBeGreaterThan(0);
  });
});
