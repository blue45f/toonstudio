import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  circleIntersectsEllipse,
  circleIntersectsRect,
  expandRect,
  rectsIntersect,
  type CutRect,
} from "../auto-bg-crowd-crowd-layer";
import { AUTO_BG_THEME_CATALOG } from "../auto-bg-crowd-palettes";
import { generateSeparatedAutoBgCrowdLayers } from "../auto-bg-crowd-separated-layers";

describe("generateSeparatedAutoBgCrowdLayers · 4층 분리 관절 실루엣 군중 엔진", () => {
  it.each(AUTO_BG_THEME_CATALOG.map((spec) => spec.id))(
    "테마 '%s'에서 4개 독립 레이어·관절 실루엣·aiProvenance undefined·OKLCH 전용을 만족한다",
    (theme) => {
      const protagonistBox: CutRect = { x: 250, y: 240, width: 220, height: 660 };
      const speechBubbles: readonly CutRect[] = [
        { x: 470, y: 60, width: 200, height: 140 },
      ];
      const result = generateSeparatedAutoBgCrowdLayers({
        width: 720,
        height: 1080,
        theme,
        timeOfDay: theme === "rainy-alley" ? "rain" : "sunset",
        perspectiveMode: "1-point",
        vanishingPointX: 360,
        vanishingPointY: 390,
        density: "medium",
        protagonistBox,
        speechBubbles,
        seed: 2026,
      });

      expect(result.layers).toHaveLength(4);
      expect(result.backdrop.key).toBe("backdrop");
      expect(result.backgroundCrowd.key).toBe("backgroundCrowd");
      expect(result.midgroundCrowd.key).toBe("midgroundCrowd");
      expect(result.foregroundCrowd.key).toBe("foregroundCrowd");
      expect(result.aiProvenance).toBeUndefined();

      for (const layer of result.layers) {
        expect(layer.aiProvenance).toBeUndefined();
        expect(layer.svg).toContain("<svg");
        expect(layer.dataUrl.startsWith("data:image/svg+xml")).toBe(true);
        expect(layer.svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      }

      expect(result.backgroundCrowd.strokeMultiplier).toBe(0.35);
      expect(result.midgroundCrowd.strokeMultiplier).toBe(0.65);
      expect(result.foregroundCrowd.strokeMultiplier).toBe(1.0);
      expect(result.foregroundCrowd.svg).toContain("feGaussianBlur");
      expect(result.collisionAudit.protagonistCollisions).toBe(0);
      expect(result.collisionAudit.protagonistSafeHaloCollisions).toBe(0);
      expect(result.collisionAudit.speechBubbleCollisions).toBe(0);
      expect(result.collisionAudit.sameTierOverlaps).toBe(0);
    },
  );

  it("복수 시드와 좁은 말풍선 환경에서도 주인공·말풍선 충돌이 수학적으로 0건이다", () => {
    const protagonistBox: CutRect = { x: 240, y: 260, width: 240, height: 640 };
    const speechBubbles: readonly CutRect[] = [
      { x: 40, y: 60, width: 190, height: 140 },
      { x: 480, y: 80, width: 200, height: 160 },
      { x: 500, y: 420, width: 160, height: 110 },
    ];
    const expandedBubbles = speechBubbles.map((box) => expandRect(box, 8, 8));

    let totalMembers = 0;
    for (let seed = 10; seed <= 29; seed += 1) {
      const result = generateSeparatedAutoBgCrowdLayers({
        width: 720,
        height: 1080,
        theme: "seoul-street",
        timeOfDay: "rain",
        perspectiveMode: "2-point",
        vanishingPointX: 330,
        vanishingPointY: 380,
        density: "bustling",
        protagonistBox,
        safeHaloPaddingPx: 24,
        speechBubbles,
        seed,
      });

      totalMembers += result.members.length;
      expect(result.collisionAudit.protagonistCollisions).toBe(0);
      expect(result.collisionAudit.protagonistSafeHaloCollisions).toBe(0);
      expect(result.collisionAudit.speechBubbleCollisions).toBe(0);

      for (const m of result.members) {
        expect(rectsIntersect(m.bounds, protagonistBox)).toBe(false);
        expect(rectsIntersect(m.bounds, result.safeHalo.rect)).toBe(false);
        expect(circleIntersectsEllipse(m.headCircle, result.safeHalo.faceEllipse)).toBe(false);
        for (const bubble of expandedBubbles) {
          expect(rectsIntersect(m.bounds, bubble)).toBe(false);
          expect(circleIntersectsRect(m.headCircle, bubble)).toBe(false);
        }
      }
    }

    expect(totalMembers).toBeGreaterThan(40);
  });

  it("테마 맞춤 소품(우산·부채·응원봉·가방·스마트폰)과 헤어·자세 변주를 생성한다", () => {
    const rainy = generateSeparatedAutoBgCrowdLayers({
      width: 900,
      height: 1080,
      theme: "rainy-alley",
      timeOfDay: "rain",
      perspectiveMode: "1-point",
      vanishingPointX: 450,
      vanishingPointY: 410,
      density: "bustling",
      protagonistBox: { x: 350, y: 260, width: 200, height: 640 },
      seed: 44,
    });
    expect(rainy.members.some((m) => m.prop === "umbrella")).toBe(true);

    const wuxia = generateSeparatedAutoBgCrowdLayers({
      width: 960,
      height: 1080,
      theme: "wuxia-inn",
      timeOfDay: "night",
      perspectiveMode: "2-point",
      vanishingPointX: 480,
      vanishingPointY: 410,
      density: "bustling",
      protagonistBox: { x: 380, y: 260, width: 200, height: 640 },
      seed: 77,
    });
    expect(wuxia.members.every((m) => m.outfit === "hanbok-robe")).toBe(true);
    expect(wuxia.members.some((m) => m.prop === "fan" || m.prop === "satgat")).toBe(true);

    const concert = generateSeparatedAutoBgCrowdLayers({
      width: 960,
      height: 1080,
      theme: "concert-plaza",
      timeOfDay: "night",
      perspectiveMode: "1-point",
      vanishingPointX: 480,
      vanishingPointY: 410,
      density: "bustling",
      protagonistBox: { x: 380, y: 260, width: 200, height: 640 },
      seed: 88,
    });
    expect(concert.members.some((m) => m.prop === "lightstick" && m.pose === "raise-hand")).toBe(true);

    const seoul = generateSeparatedAutoBgCrowdLayers({
      width: 960,
      height: 1080,
      theme: "seoul-street",
      timeOfDay: "sunset",
      perspectiveMode: "1-point",
      vanishingPointX: 480,
      vanishingPointY: 410,
      density: "bustling",
      protagonistBox: { x: 380, y: 260, width: 200, height: 640 },
      seed: 99,
    });
    const hairSet = new Set(seoul.members.map((m) => m.hairStyle));
    expect(hairSet.size).toBeGreaterThanOrEqual(2);
    expect(seoul.midgroundCrowd.svg).toContain("<polyline");
  });

  it("원시 HEX, 금지 타입, 파일 길이 상한(450줄)을 지킨다", () => {
    const src = readFileSync(resolve(import.meta.dirname, "../auto-bg-crowd-separated-layers.ts"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(src).not.toMatch(/\bany\b/u);
    expect(src).not.toContain("transition-all");
    expect(src.split("\n").length).toBeLessThanOrEqual(450);
  });
});
