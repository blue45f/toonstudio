// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderStoryCut } from "./story-image-export-renderer";
import { requireStoryProductionCut, storyProductionDocument, storyProductionPng } from "./story-production-test-utils";

const originalContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
let originalDraws: number[][] = []; let clips: number[][] = []; let labels: string[] = [];
beforeEach(() => {
  originalDraws = []; clips = []; labels = [];
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: function () {
    return { fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textBaseline: "top", fillRect: vi.fn(), strokeRect: vi.fn(),
      drawImage: (source: CanvasImageSource, ...args: number[]) => { if (!(source instanceof HTMLCanvasElement)) originalDraws.push(args); },
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: (...args: number[]) => { clips.push(args); }, clip: vi.fn(), ellipse: vi.fn(), fill: vi.fn(), stroke: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), roundRect: vi.fn(),
      createLinearGradient: () => ({ addColorStop: vi.fn() }), measureText: (text: string) => ({ width: text.length * 3 }), fillText: (text: string) => { labels.push(text); },
      getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }), putImageData: vi.fn(), isContextLost: () => false };
  } });
  vi.stubGlobal("Image", class { naturalWidth = 1; naturalHeight = 1; onload: (() => void) | null = null; onerror: (() => void) | null = null; set src(value: string) { if (value) queueMicrotask(() => this.onload?.()); } });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); if (originalContext) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", originalContext); });

describe("실제 내보내기 합성기가 레이아웃과 크롭 기하를 소비한다", () => {
  it("패널 높이 가중치가 실제 래스터 높이와 drawImage·clip에 반영된다", async () => {
    const document = storyProductionDocument(); const source = requireStoryProductionCut(document);
    const cut = { ...source, sceneTitle: "컷", dialogues: [], bubblesApplied: false, sfxText: "", effectLine: "none" as const, panelBorderEnabled: false };
    const before = await renderStoryCut(document, cut, { widthPx: 128 });
    const after = await renderStoryCut(document, { ...cut, panelHeightWeight: 2, imageCrop: { fit: "contain", focusX: 0.5, focusY: 1 } }, { widthPx: 128 });
    expect(after.height - before.height).toBe(128); expect(after.width).toBe(128);
    const first = originalDraws[0]; const second = originalDraws[1]; if (!first || !second) throw new Error("실제 원본 그리기 호출 없음");
    expect(first[2]).toBe(128); expect(first[3]).toBe(128); expect(second).toEqual([0, (first[1] ?? 0) + 128, 128, 128]);
    expect(clips).toContainEqual([0, first[1], 128, 256]); expect(cut.generatedImage?.dataUrl).toBe(storyProductionPng);
  });
  it("cover의 가로 초점이 원본 비율과 실제 뷰포트 clip을 유지한다", async () => {
    const document = storyProductionDocument(); const source = requireStoryProductionCut(document);
    const cut = { ...source, sceneTitle: "컷", dialogues: [], panelHeightWeight: 2, imageCrop: { fit: "cover" as const, focusX: 1, focusY: 0.5 }, effectLine: "none" as const, panelBorderEnabled: false };
    await renderStoryCut(document, cut, { widthPx: 128 });
    const draw = originalDraws[0]; if (!draw) throw new Error("실제 원본 그리기 호출 없음");
    expect(draw[0]).toBe(-128); expect(draw[2]).toBe(256); expect(draw[3]).toBe(256);
    expect(clips).toContainEqual([0, draw[1], 128, 256]); expect(labels.join(" ")).toContain("AI GENERATED");
  });
  it.each(["imported", "rendered"] as const)("%s 원본은 실제로 그리되 AI 생성 표식을 붙이지 않는다", async (origin) => {
    const document = storyProductionDocument(); const cut = requireStoryProductionCut(document); if (!cut.generatedImage) throw new Error("원본 fixture 없음");
    await renderStoryCut(document, { ...cut, generatedImage: { ...cut.generatedImage, origin } }, { widthPx: 128 });
    expect(originalDraws).toHaveLength(1); expect(labels.join(" ")).not.toContain("AI GENERATED");
  });
});
