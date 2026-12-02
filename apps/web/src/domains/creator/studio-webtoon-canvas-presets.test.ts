import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  findStudioWebtoonCanvasPreset,
  STUDIO_WEBTOON_CANVAS_PRESETS,
  studioWebtoonCanvasMagicResizePreset,
} from "./studio-webtoon-canvas-presets";

const creatorDir = dirname(fileURLToPath(import.meta.url));

describe("studio webtoon canvas presets", () => {
  it("maps a platform target onto a fixed-width magic-resize preset", () => {
    const kakao = findStudioWebtoonCanvasPreset("webtoon-kakao");
    expect(kakao).toBeDefined();
    expect(studioWebtoonCanvasMagicResizePreset(kakao!)).toEqual({
      id: "webtoon-kakao",
      label: kakao!.labelKo,
      hint: "720 × 8000px 플랫폼 비율로 현재 캔버스를 바꿉니다.",
      aspectW: 720,
      aspectH: 8000,
    });
    expect(STUDIO_WEBTOON_CANVAS_PRESETS.map((preset) => preset.id)).toContain("webtoon-naver");
  });

  it("wires the platform picker into both canvas-size editors", () => {
    const resizePanel = readFileSync(join(creatorDir, "StudioMagicResizePanel.tsx"), "utf8");
    const canvasResizer = readFileSync(join(creatorDir, "canvas/StudioCanvasResizer.tsx"), "utf8");
    expect(resizePanel).toContain("StudioWebtoonCanvasPresetPicker");
    expect(canvasResizer).toContain("StudioWebtoonCanvasPresetPicker");
  });

  it("offers the advertised 800x12800 standard long strip on the shared 800px canvas width", () => {
    const standard = findStudioWebtoonCanvasPreset("webtoon-standard");
    expect(standard).toEqual({
      id: "webtoon-standard",
      guideId: "canvas",
      guideLabelKo: "웹툰 캔버스",
      labelKo: "표준 세로 웹툰 · 800 × 12800px",
      labelEn: "Standard vertical webtoon · 800 × 12800px",
      width: 800,
      height: 12800,
    });
    expect(studioWebtoonCanvasMagicResizePreset(standard!)).toEqual({
      id: "webtoon-standard",
      label: standard!.labelKo,
      hint: "800 × 12800px 플랫폼 비율로 현재 캔버스를 바꿉니다.",
      aspectW: 800,
      aspectH: 12800,
    });
  });
});
