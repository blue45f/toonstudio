// @vitest-environment jsdom

/** 영어 화면의 글자 설정에 한국어가 남지 않는지 지킨다. 여러 줄 글의 구간 서식과 글자 하나 옮기기는 제 시험이 따로 본다. */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { resetStudioInspectorSectionStateCache } from "../inspector/inspector-section-state";
import { StudioCustomFontsPanel } from "../StudioCustomFontsPanel";
import { StudioInspectorTypographySection } from "../StudioInspectorTypographySection";

import { TEXT_FX_PRESETS } from "./studio-text-effects";
import { TEXT_PATH_PRESETS, TEXT_PATH_SHAPES } from "./studio-text-path";
import { listTextFlowShapes } from "./studio-text-shape-flow";
import { deleteStudioTextStylePreset, readStudioTextStylePresets } from "./studio-text-style-presets";

import type { BubbleEl, TextEl } from "../studio-element-model";
import type { StudioCustomFontRepository } from "../workspace/custom-font-sqlite-opfs-repository";

// 지연 로딩을 걷어 내고 실제 부품을 바로 그린다. 글꼴 보관함은 저장소가 필요해 아래에서 따로 본다.
vi.mock("../studio-page-lazy-ui", async () => ({
  StudioCustomFontsPanel: () => null,
  StudioTextEffectPanel: (await import("./StudioTextEffectPanel")).StudioTextEffectPanel,
  StudioTextPathPanel: (await import("./StudioTextPathPanel")).StudioTextPathPanel,
}));
vi.mock("./StudioTextRangeFormatControls", () => ({ StudioTextRangeFormatControls: () => null }));
vi.mock("./StudioGlyphOffsetControls", () => ({ StudioGlyphOffsetControls: () => null }));

const TEXT: TextEl = { id: "text", type: "text", text: "Hello", x: 0, y: 0, width: 200, fontSize: 28, fill: "#111111", rotation: 0 };
const BALLOON: BubbleEl = {
  id: "balloon", type: "bubble", variant: "speech", text: "Hello", x: 0, y: 0, width: 200, height: 120, fill: "#ffffff", textFill: "#111111", rotation: 0,
};
const SHAPES = listTextFlowShapes([{ type: "draw", id: "rect", kind: "rect", points: [10, 20, 310, 220], stroke: "#000", strokeWidth: 2 }]);

function show(selected: TextEl | BubbleEl): HTMLElement {
  const { container } = render(<StudioInspectorTypographySection selected={selected} flowShapes={SHAPES} patchEl={vi.fn()} />);
  for (const header of container.querySelectorAll<HTMLButtonElement>('[data-inspector-section] > button[aria-expanded="false"]')) fireEvent.click(header);
  return container;
}

beforeEach(() => {
  globalThis.localStorage?.clear();
  resetStudioInspectorSectionStateCache();
  showStudioIn("en");
});
afterEach(() => {
  cleanup();
  for (const { id } of readStudioTextStylePresets()) deleteStudioTextStylePreset(id);
  showStudioIn("ko");
});

describe("영어 화면의 글자 설정", () => {
  it.each([
    ["말풍선", BALLOON], ["보통 글자", TEXT],
    ["외곽선과 그림자가 있는 글자", { ...TEXT, stroke: "#ffffff", strokeWidth: 4, shadowColor: "#000000", textBackgroundEnabled: true, textBackgroundColor: "#ffee00" }],
    ["원 안에 흘린 글자", { ...TEXT, flowInsideCircle: true }], ["삼각형 안에 흘린 글자", { ...TEXT, flowInsideTriangle: true }],
    ["도형에 연결한 글자", { ...TEXT, flowShapeId: "rect", wrapInBox: true }], ["세로 글자", { ...TEXT, vertical: true }],
    ["원을 따라 놓은 글자", { ...TEXT, textPath: { shape: "circleDown", curve: 50 } }], ["물결 글자", { ...TEXT, textPath: { shape: "wave", curve: 40 } }],
  ] satisfies [string, TextEl | BubbleEl][])("%s의 설정에 한글이 남지 않는다", (_name, selected) => {
    const container = show(selected);
    expect(container.querySelectorAll('[data-inspector-section] > button[aria-expanded="true"]')).toHaveLength(selected.type === "text" ? 3 : 1);
    expect(hangulOnScreen(container)).toEqual([]);
    expect(container.innerHTML).not.toContain("legacyUi.");
  });

  it("글자 효과와 곡선 글자를 모두 영어 이름으로 고른다", () => {
    const container = show(TEXT);
    const named = (prefix: string) => [...container.querySelectorAll(`[data-inspector-control-id^="${prefix}"]`)].map((button) => button.textContent);
    expect(named("typography.fx.preset.")).toHaveLength(TEXT_FX_PRESETS.length);
    expect(named("typography.fx.preset.")).toContain("Rainbow gradient");
    expect(named("typography.path.preset.")).toHaveLength(TEXT_PATH_PRESETS.length);
    expect(named("typography.path.shape.")).toHaveLength(TEXT_PATH_SHAPES.length);
  });

  it("저장한 글자 모양에도 영어 이름이 붙는다", () => {
    const container = show(TEXT);
    fireEvent.click(screen.getByRole("button", { name: "Save this style" }));
    expect(screen.getByRole("button", { name: /^Use Style \d+ for new text$/u })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });
});

describe("영어 화면의 글꼴 보관함", () => {
  const FONT = {
    id: "font", family: "My Font", fileName: "my-font.ttf", byteLength: 128, contentHash: `sha256:${"a".repeat(64)}` as const, format: "ttf" as const,
    createdAt: 1_800_000_000_000, verifiedBytes: new Uint8Array([0, 1, 0, 0]),
  };
  const page = { fonts: [FONT], nextCursor: "next", totalEntries: 513, totalBytes: 128, hydratedBytes: 128 };
  const repository: StudioCustomFontRepository = {
    authority: "sqlite-opfs", page: vi.fn(async () => page), find: vi.fn(async () => FONT), save: vi.fn(async () => FONT), delete: vi.fn(async () => undefined), cleanupOrphans: vi.fn(async () => 0),
    materialize: vi.fn(async () => ({ fonts: [FONT], truncated: false, nextCursor: null, totalEntries: 1, totalBytes: 128, hydratedBytes: 128 })),
  };
  const faces = { add: () => faces };
  const createFontFace = (family: string) => ({ family, load: () => Promise.resolve({ family }) });

  it("기기에 저장한 글꼴 목록에 한글이 남지 않는다", async () => {
    const { container } = render(<StudioCustomFontsPanel repository={repository} canApplyFont onApplyFont={vi.fn()} fontSet={faces} createFontFace={createFontFace} />);
    expect(await screen.findByText("Saved on this device")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Showing 1 of 513 saved fonts" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show more fonts (1/513)" })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("저장소를 열지 못한 보관함에 한글이 남지 않는다", async () => {
    const { container } = render(<StudioCustomFontsPanel loadRepository={() => Promise.reject({ code: "unavailable" })} fontSet={faces} createFontFace={createFontFace} />);
    expect(await screen.findByText("Only in this tab · gone after a refresh")).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("비어 있는 보관함에 한글이 남지 않는다", () => {
    const { container } = render(<StudioCustomFontsPanel fonts={[]} onFontsChange={vi.fn()} fontSet={faces} createFontFace={createFontFace} />);
    expect(hangulOnScreen(container)).toEqual([]);
  });
});
