import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import type { El } from "../../studio-element-model";
import { extractCanvasCutCrowdContext } from "../canvas-cut-crowd-context";

const makeFrame = (id: string, x: number, y: number, width: number, height: number, hidden = false): El => ({
  id,
  type: "frame",
  x,
  y,
  width,
  height,
  ...(hidden ? { hidden: true } : {}),
});

const makeBubble = (id: string, x: number, y: number, width: number, height: number, hidden = false): El => ({
  id,
  type: "bubble",
  variant: "speech",
  text: "잠깐만요!",
  x,
  y,
  width,
  height,
  fill: "oklch(0.98 0 0)",
  textFill: "oklch(0.18 0 0)",
  rotation: 0,
  ...(hidden ? { hidden: true } : {}),
});

const makeText = (id: string, x: number, y: number, width: number, fontSize: number, text: string, hidden = false): El => ({
  id,
  type: "text",
  text,
  x,
  y,
  width,
  fontSize,
  fill: "oklch(0.18 0 0)",
  rotation: 0,
  ...(hidden ? { hidden: true } : {}),
});

const makeImage = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<Extract<El, { type: "image" }>> = {},
): El => ({
  id,
  type: "image",
  src: "data:image/png;base64,AA==",
  x,
  y,
  width,
  height,
  rotation: 0,
  ...extra,
});

describe("extractCanvasCutCrowdContext · 실시간 캔버스 문맥 추출", () => {
  it("요소가 없거나 비어 있으면 안전 기본값으로 폴백한다", () => {
    const empty = extractCanvasCutCrowdContext({ canvasW: 720, canvasH: 1080, elements: [] });
    expect(empty.hasLiveFrame).toBe(false);
    expect(empty.usesFallbackDefaults).toBe(true);
    expect(empty.width).toBe(720);
    expect(empty.height).toBe(1080);
    expect(empty.protagonistSource).toBe("default");
    expect(empty.speechBubbleBoxes.length).toBeGreaterThan(0);
    expect(empty.sourceSummaryKo).toContain("전체 캔버스(720×1080)");
  });

  it("선택된 FrameEl을 우선 채택하고 말풍선·텍스트 좌표를 컷 로컬로 변환한다", () => {
    const elements: readonly El[] = [
      makeFrame("f-first", 20, 40, 680, 420),
      makeFrame("f-second", 40, 520, 640, 500),
      makeBubble("b-hidden", 80, 550, 140, 80, true),
      makeBubble("b-in-second", 460, 560, 180, 100),
      makeText("t-in-second", 70, 570, 160, 28, "이쪽으로 와!\n빨리!"),
      makeBubble("b-outside", 100, 100, 150, 80),
      makeImage("img-bg", 40, 520, 640, 500, { name: "배경 · 채우기 · 서울 거리", locked: true, noClip: true }),
      makeImage("img-hero", 240, 600, 200, 380, { name: "주인공 정면 포즈" }),
    ];

    const ctx = extractCanvasCutCrowdContext({
      canvasW: 720,
      canvasH: 1200,
      elements,
      selectedId: "f-second",
    });

    expect(ctx.hasLiveFrame).toBe(true);
    expect(ctx.usesFallbackDefaults).toBe(false);
    expect(ctx.activeFrameId).toBe("f-second");
    expect(ctx.originX).toBe(40);
    expect(ctx.originY).toBe(520);
    expect(ctx.width).toBe(640);
    expect(ctx.height).toBe(500);
    expect(ctx.protagonistSource).toBe("character");
    expect(ctx.protagonistBox).toEqual({ x: 200, y: 80, width: 200, height: 380 });
    expect(ctx.speechBubbleBoxes).toHaveLength(2);
    expect(ctx.speechBubbleBoxes[0]).toEqual({ x: 420, y: 40, width: 180, height: 100 });
    expect(ctx.speechBubbleBoxes[1]?.x).toBe(30);
    expect(ctx.speechBubbleBoxes[1]?.y).toBe(50);
    expect(ctx.sourceSummaryKo).toContain("선택 컷(640×500)");
    expect(ctx.sourceSummaryKo).toContain("캐릭터 감지");
    expect(ctx.sourceSummaryKo).toContain("말풍선·텍스트 2개 회피");
  });

  it("선택된 컷이 없으면 첫 보이는 대표 프레임을 고르고 숨겨진 프레임은 무시한다", () => {
    const elements: readonly El[] = [
      makeFrame("f-hidden", 0, 0, 500, 500, true),
      makeFrame("f-main", 30, 80, 660, 480),
      makeImage("vrm-hero", 220, 140, 190, 390, { vrmScene: { version: 1 } as never }),
    ];

    const ctx = extractCanvasCutCrowdContext({ canvasW: 720, canvasH: 1080, elements });
    expect(ctx.activeFrameId).toBe("f-main");
    expect(ctx.protagonistSource).toBe("vrm");
    expect(ctx.speechBubbleBoxes).toHaveLength(0);
    expect(ctx.sourceSummaryKo).toContain("대표 컷(660×480)");
    expect(ctx.sourceSummaryKo).toContain("3D 인물 감지");
    expect(ctx.sourceSummaryKo).toContain("회피 말풍선 없음");
  });

  it("인물 후보가 없어도 캔버스 요소가 있으면 중앙 기본 비율과 실제 말풍선 금지 목록을 반환한다", () => {
    const elements: readonly El[] = [
      makeFrame("f-1", 40, 40, 600, 800),
      makeImage("bg-full", 40, 40, 600, 800, { name: "사진 배경 선화", locked: true, noClip: true }),
      makeImage("crowd-mid", 60, 300, 180, 360, { name: "중경 군중 · 서울" }),
    ];

    const ctx = extractCanvasCutCrowdContext({ canvasW: 720, canvasH: 1080, elements });
    expect(ctx.protagonistSource).toBe("default");
    expect(ctx.speechBubbleBoxes).toHaveLength(0);
    expect(ctx.protagonistBox.width).toBe(Math.round(600 * 0.32));
  });

  it("원시 HEX, 금지 타입, 슬롭 전이 클래스가 없다", () => {
    const src = readFileSync(resolve(import.meta.dirname, "../canvas-cut-crowd-context.ts"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(src).not.toMatch(/\bany\b/u);
    expect(src).not.toContain("transition-all");
    expect(src.split("\n").length).toBeLessThanOrEqual(450);
  });
});
