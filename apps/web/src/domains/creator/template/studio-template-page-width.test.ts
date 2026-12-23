import { expect, describe, it, vi } from "vitest";

import { PANEL_LAYOUTS } from "../canvas/panel-layouts";
import { TEMPLATES } from "../assets/studio-page-templates";
import {
  regenerateStudioTemplate,
  // 이름만 use로 시작할 뿐 React 훅을 쓰지 않는 함수라, 폭마다 되풀이해 부른다.
  useStudioTemplateLayout as createTemplateLayout,
  type StudioTemplateBackgroundControllerOptions,
} from "./studio-template-layout-controller";

import type { El, FrameEl, ImageEl } from "../studio-element-model";

const BASE = 720;

function controller(canvasW: number, overrides: Partial<StudioTemplateBackgroundControllerOptions> = {}) {
  let serial = 0;
  const commit = vi.fn<StudioTemplateBackgroundControllerOptions["commit"]>(() => true);
  const setCanvasH = vi.fn<(height: number) => void>();
  const options: StudioTemplateBackgroundControllerOptions = {
    elements: [], canvasH: 1080, canvasW, panelGutter: 24, dialogueScript: "", uid: () => String(++serial), setMenu: vi.fn(), setCanvasH,
    setBg: vi.fn(), setBgGrad: vi.fn(), setCurrentTemplate: vi.fn(), commit, undo: vi.fn(), setSelectedId: vi.fn(), setError: vi.fn(),
    announceDrawingShortcut: vi.fn(), comipoActionBusyRef: { current: false },
    captureDeferredComipoAction: vi.fn(), canApplyDeferredComipoAction: () => true, markStudioDocumentChanged: () => true, ...overrides,
  };
  return { layout: createTemplateLayout(options), commit, setCanvasH, options };
}

const framesOf = (elements: readonly El[]) => elements.filter((el): el is FrameEl => el.type === "frame");
/** 컷들이 페이지 양옆에 남긴 여백. */
const margins = (frames: readonly FrameEl[], canvasW: number) => ({
  left: Math.min(...frames.map(({ x }) => x)), right: canvasW - Math.max(...frames.map(({ x, width }) => x + width)),
});

describe.each([690, 1080, 1200, 1600])("폭 %dpx 페이지", (canvasW) => {
  const scale = canvasW / BASE;

  it("캔버스 템플릿이 정한 컷 간격으로 페이지 너비를 채우고, 페이지 비율도 그대로다", async () => {
    for (const id of ["webtoon3", "grid6", "storyboard3", "cover-square"]) {
      const template = TEMPLATES.find((candidate) => candidate.id === id)!;
      const { layout, commit } = controller(canvasW);
      await layout.applyTemplate(template);
      const [elements, page] = commit.mock.calls[0]!;
      expect(framesOf(elements), id).toHaveLength(template.frames.length);
      const { left, right } = margins(framesOf(elements), canvasW);
      expect(left, id).toBeCloseTo(24, 3);
      expect(right, id).toBeCloseTo(24, 3);
      expect(page?.canvasH, id).toBe(Math.round(template.canvasH * scale));
      expect(Math.max(...framesOf(elements).map(({ y, height }) => y + height)), id).toBeCloseTo(page!.canvasH - 24, 3);
    }
  });

  it("간격을 다시 나눌 수 없는 구성도 같은 모양으로 커지거나 작아진다", async () => {
    const template = TEMPLATES.find(({ id }) => id.startsWith("dynamic-"))!;
    const { layout, commit } = controller(canvasW);
    await layout.applyTemplate(template);
    const frames = framesOf(commit.mock.calls[0]![0]);
    frames.forEach((frame, index) => {
      const drawn = template.frames[index]!;
      expect(Math.abs(frame.x - drawn.x * scale)).toBeLessThanOrEqual(1);
      expect(Math.abs(frame.width - drawn.width * scale)).toBeLessThanOrEqual(1);
      expect(Math.abs(frame.height - drawn.height * scale)).toBeLessThanOrEqual(1);
    });
  });

  it("컷 간격 슬라이더로 다시 나눠도 페이지 너비를 채운다", () => {
    let serial = 0;
    const template = TEMPLATES.find(({ id }) => id === "grid6")!;
    const frames = framesOf(regenerateStudioTemplate(template, 40, [], () => String(++serial), canvasW)!);
    expect(margins(frames, canvasW).left).toBeCloseTo(40, 3);
    expect(margins(frames, canvasW).right).toBeCloseTo(40, 3);
  });

  it("컷 템플릿과 미리 놓는 말풍선이 페이지 너비에 맞게 놓인다", async () => {
    for (const preset of PANEL_LAYOUTS.filter(({ id }) => ["layout_two_rows", "layout_zigzag_5", "layout_talk_2_bubbles"].includes(id))) {
      const { layout, commit, setCanvasH } = controller(canvasW);
      await layout.applyPanelLayout(preset);
      const elements = commit.mock.calls[0]![0];
      const drawn = { left: Math.min(...preset.frames.map(({ x }) => x)), right: BASE - Math.max(...preset.frames.map(({ x, width }) => x + width)) };
      const placed = margins(framesOf(elements), canvasW);
      expect(Math.abs(placed.left - drawn.left * scale), preset.id).toBeLessThanOrEqual(1);
      expect(Math.abs(placed.right - drawn.right * scale), preset.id).toBeLessThanOrEqual(1);
      expect(setCanvasH).toHaveBeenCalledWith(Math.round(preset.canvasH * scale));
      for (const bubble of elements.filter((el) => el.type === "bubble")) {
        const inside = framesOf(elements).some((frame) => bubble.x >= frame.x && bubble.x + (bubble as { width: number }).width <= frame.x + frame.width);
        expect(inside, `${preset.id} 말풍선이 컷 안에 있다`).toBe(true);
      }
    }
  });

  it("가로 그라데이션 배경은 페이지 끝까지 깔린다", async () => {
    const { layout, commit } = controller(canvasW);
    await layout.applyStudioBackgroundFill({ kind: "gradient", stops: ["#ffffff", "#7c5cfc"], direction: "horizontal" });
    const background = commit.mock.calls[0]![0].find((el): el is ImageEl => el.type === "image")!;
    expect([background.x, background.width]).toEqual([0, canvasW]);
    expect(atob(background.src.split(",")[1]!)).toContain(`width="${canvasW}"`);
  });
});

it("기본 폭에서는 전과 똑같이 놓인다", async () => {
  const template = TEMPLATES.find(({ id }) => id === "webtoon2")!;
  const { layout, commit } = controller(BASE);
  await layout.applyTemplate(template);
  const [elements, page] = commit.mock.calls[0]!;
  expect(page).toEqual({ canvasH: 1280, bg: "#ffffff", bgGrad: null });
  expect(framesOf(elements).map(({ x, y, width, height }) => [x, y, width, height])).toEqual([[24, 24, 672, 604], [24, 652, 672, 604]]);
});
