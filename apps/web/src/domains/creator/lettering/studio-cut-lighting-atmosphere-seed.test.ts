import { describe, expect, it } from "vitest";

import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "../studio-cuttoon-editor/studio-seeded-canvas-pages-merge";
import type { PageState } from "../project/page-state";
import {
  autoApplyLightingAtmosphereInPages,
  computeWcagContrastRatio,
  enforceCutAtmosphereContrastOnElements,
  recommendCutLightingAtmosphere,
  sampleCutAtmosphereHexAtPoint,
} from "./studio-cut-lighting-atmosphere-seed";
import { seedPanelsFromScript } from "./studio-script-to-panels-seed";

describe("studio-cut-lighting-atmosphere-seed", () => {
  it("maps lighting hints, color temperatures, and camera shots to deterministic atmosphere presets", () => {
    expect(
      recommendCutLightingAtmosphere({
        lightingHintKo: "야간 푸른 등불과 심야 달빛",
      }).presetId,
    ).toBe("night-lantern");
    expect(
      recommendCutLightingAtmosphere({
        lightingHintKo: "강한 역광 림라이트(5600K) + 차가운 전경 섀도",
      }).presetId,
    ).toBe("backlight-rim");
    expect(
      recommendCutLightingAtmosphere({
        lightingHintKo: "사선 노을빛 웜 키라이트(3400K)",
      }).presetId,
    ).toBe("dusk-golden");
    expect(
      recommendCutLightingAtmosphere({
        lightingHintKo: "정면 반사광 + 주변부 비네팅으로 내면 집중 유도",
      }).presetId,
    ).toBe("spotlight-vignette");
    expect(
      recommendCutLightingAtmosphere({
        lightingHintKo: "창가 자연광(4300K) + 책상 보조등",
      }).presetId,
    ).toBe("window-warm");
    expect(
      recommendCutLightingAtmosphere({
        lightingHintKo: "균일한 중립 주광(5200K)",
      }).presetId,
    ).toBe("daylight-neutral");
  });

  it("computes exact WCAG 2.1 contrast ratios and promotes dark narration & kinetic strokes over night backdrops", () => {
    expect(computeWcagContrastRatio("#ffffff", "#000000")).toBe(21);
    expect(computeWcagContrastRatio("#ffffff", "#ffffff")).toBe(1);

    const frame = { x: 48, y: 120, width: 624, height: 560 };
    const edgeHex = sampleCutAtmosphereHexAtPoint({
      frame,
      baseBgColor: "#0f172a",
      gradient: {
        type: "radial",
        angleDeg: 0,
        stops: [
          { offset: 0, color: "#7dd3fc" },
          { offset: 0.45, color: "#1e3a5f" },
          { offset: 1, color: "#090d16" },
        ],
      },
      opacity: 0.82,
      point: { x: 80, y: 640 },
    });
    expect(computeWcagContrastRatio("#1f1a16", edgeHex)).toBeLessThan(2);

    const enforced = enforceCutAtmosphereContrastOnElements({
      frame,
      presetId: "night-lantern",
      frameElementId: "f-1",
      elements: [
        { id: "f-1", type: "frame", x: 48, y: 120, width: 624, height: 560 },
        {
          id: "kin-1",
          type: "focusLines",
          frameId: "f-1",
          x: 48,
          y: 120,
          width: 624,
          height: 560,
          stroke: "#1f1a16",
        },
        {
          id: "nar-1",
          type: "text",
          name: "나레이션",
          frameId: "f-1",
          x: 76,
          y: 520,
          width: 320,
          height: 80,
          fill: "#1f1a16",
          text: "깊은 밤 서고의 등불이 흔들렸다.",
        },
        {
          id: "bub-dark",
          type: "bubble",
          variant: "round",
          frameId: "f-1",
          x: 76,
          y: 180,
          width: 300,
          height: 96,
          fill: "#18181b",
          textFill: "#27272a",
          text: "누가 거기 있어?",
        },
      ],
    });

    expect(enforced.report.wcagAaPassed).toBe(true);
    expect(enforced.report.minContrastRatio).toBeGreaterThanOrEqual(4.5);
    const updatedFrame = enforced.elements.find((e) => e.id === "f-1")!;
    const updatedKinetic = enforced.elements.find((e) => e.id === "kin-1")!;
    const updatedNarration = enforced.elements.find((e) => e.id === "nar-1")!;
    const updatedBubble = enforced.elements.find((e) => e.id === "bub-dark")!;

    expect(updatedFrame.bgColor).toBe("#0f172a");
    expect(updatedKinetic.stroke).toBe("#e2e8f0");
    expect(updatedNarration.fill).toBe("#f8fafc");
    expect(updatedBubble.textFill).toBe("#f8fafc");
  });

  it("seeds Konva gradient rect immediately after frame (under kinetic lines & bubbles) and merges into PageState", () => {
    const script = [
      "[컷 1 - CU 클로즈업]",
      "조명 · 야간 푸른 등불과 어둠 속 반사",
      "나레이션: 봉인된 서고의 등불이 푸른빛을 뿜었다.",
      "서연(외침): 물러서!",
    ].join("\n");

    const seeded = seedPanelsFromScript(script, {
      pageIdPrefix: "atmo-seed",
      autoKineticLines: true,
      autoLightingAtmosphere: true,
    });
    const els = seeded.pages[0]!.elements;
    expect(els.map((e) => (e.type === "draw" ? `draw:${e.kind}` : e.type))).toEqual([
      "frame",
      "draw:rect",
      "focusLines",
      "text",
      "bubble",
    ]);

    const baseLive: PageState[] = [
      { id: "live-p1", canvasH: 1280, bg: "#ffffff", bgGrad: null, elements: [] },
    ];
    const merged = mergeSeededDialoguePagesIntoLiveCanvasPages(
      baseLive,
      "live-p1",
      seeded.pages,
    );
    const liveFrame = merged[0]!.elements.find((e) => e.type === "frame");
    const liveAtmo = merged[0]!.elements.find(
      (e) => e.type === "draw" && e.kind === "rect",
    );
    expect(liveFrame?.type === "frame" ? liveFrame.bgColor : undefined).toBe("#0f172a");
    expect(liveAtmo?.type).toBe("draw");
    if (liveAtmo?.type === "draw") {
      expect(liveAtmo.gradient?.type).toBe("radial");
      expect(liveAtmo.frameClipId).toBe("atmo-seed-1-frame-1");
    }
  });

  it("applies lighting atmosphere and WCAG contrast fixes in Story Editor while skipping locked frames", () => {
    const pages = [
      {
        id: "p-story",
        elements: [
          {
            id: "f-open",
            type: "frame",
            name: "컷 1 · LOW 역광 림라이트",
            x: 48,
            y: 120,
            width: 624,
            height: 520,
          },
          {
            id: "t-nar",
            type: "text",
            name: "나레이션",
            frameId: "f-open",
            x: 80,
            y: 480,
            width: 300,
            height: 72,
            fill: "#1f1a16",
            text: "그림자가 길게 드리워졌다.",
          },
          {
            id: "f-locked",
            type: "frame",
            name: "컷 2 · 노을",
            x: 48,
            y: 720,
            width: 624,
            height: 520,
            locked: true,
          },
        ],
      },
    ];

    const res = autoApplyLightingAtmosphereInPages(pages);
    expect(res.injectedCount).toBe(1);
    expect(res.lockedSkipped).toBe(1);
    expect(res.contrastAdjustedCount).toBeGreaterThanOrEqual(1);
    const updatedNar = res.pages[0]!.elements.find((e) => e.id === "t-nar")!;
    expect(updatedNar.fill).toBe("#f8fafc");
  });
});
