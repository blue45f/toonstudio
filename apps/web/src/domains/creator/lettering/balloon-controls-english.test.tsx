// @vitest-environment jsdom

/** 영어 화면의 말풍선 설정에 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioInspectorBubbleShapeControls } from "../inspector/StudioInspectorBubbleShapeControls";
import { BUBBLE_VARIANTS } from "../studio-assets";
import { StudioInspectorBubbleAppearanceControls } from "../StudioInspectorBubbleAppearanceControls";

import { StudioBubbleAnchorPanel } from "./StudioBubbleAnchorPanel";
import { StudioBubbleTailControls } from "./StudioBubbleTailControls";
import { BUBBLE_OUTLINE_STYLE_OPTIONS } from "./studio-bubble-outline-style";
import { BUBBLE_STYLE_PRESETS } from "./studio-bubble-style-presets";

import type { ComponentProps } from "react";
import type { BubbleEl } from "../studio-element-model";

// 지연 로딩을 걷어 내고 실제 부품을 바로 그린다.
vi.mock("../studio-page-lazy-ui", async () => ({
  StudioBubbleAutoShrinkPanel: (await import("./StudioBubbleAutoShrinkPanel")).StudioBubbleAutoShrinkPanel,
  StudioBubbleStylePresetPanel: (await import("./StudioBubbleStylePresetPanel")).StudioBubbleStylePresetPanel,
  StudioGradientEnginePanel: (await import("../StudioGradientEnginePanel")).StudioGradientEnginePanel,
}));

// 곡선·꺾인 꼬리 서랍은 그 서랍의 시험이 따로 본다.
vi.mock("./StudioBalloonPenAndTailsDrawer", () => ({ StudioBalloonPenAndTailsDrawer: () => null }));

const BALLOON: BubbleEl = {
  id: "balloon", type: "bubble", variant: "speech", text: "Hello", x: 0, y: 0, width: 240, height: 140, fill: "#ffffff", textFill: "#111111", rotation: 0,
  tail: "left", tailDirection: "bottom",
};
const GRADIENT = { type: "linear" as const, angleDeg: 90, stops: [{ offset: 0, color: "#000000" }, { offset: 1, color: "#ffffff" }] };

const look = (patch: Partial<BubbleEl>) => render(
  <StudioInspectorBubbleAppearanceControls
    selected={{ ...BALLOON, ...patch }} recentColors={[]} webtoonTheme="classic" onEnsureRecentColorsLoaded={vi.fn()} onPatch={vi.fn()} onRememberColor={vi.fn()}
  />,
).container;
const shape = (patch: Partial<BubbleEl> = {}, props: Partial<ComponentProps<typeof StudioInspectorBubbleShapeControls>> = {}) => render(
  <StudioInspectorBubbleShapeControls
    selected={{ ...BALLOON, ...patch }} active={false} editActive={false} mutationLocked={false} pointCount={0} selectedPointIndex={null} webtoonTheme="classic"
    onAddPoint={vi.fn()} onDisarmPixelTools={vi.fn()} onPatch={vi.fn()} onRemovePoint={vi.fn()} onSetEditActive={vi.fn()} {...props}
  />,
).container;

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 말풍선 꾸미기", () => {
  it.each([
    ["처음 상태", {}], ["투명한 말풍선", { fill: "transparent" }],
    ["테두리와 그림자가 있는 말풍선", { stroke: "#111111", strokeWidth: 2, outlineStyle: "rough" as const, shadowColor: "#000000" }],
    ["글자 크기를 맞추는 말풍선", { autoShrinkText: true }],
    ["글이 넘치는 말풍선", { autoShrinkText: true, text: "A very long line. ".repeat(60), width: 60, height: 40 }],
    ["곧은 그라데이션", { gradient: GRADIENT }], ["둥근 그라데이션", { gradient: { ...GRADIENT, type: "radial" as const } }],
  ] satisfies [string, Partial<BubbleEl>][])("%s에 한글이 남지 않는다", (_name, patch) => {
    const container = look(patch);
    expect(container.querySelectorAll("[data-studio-bubble-swatch]")).toHaveLength(BUBBLE_STYLE_PRESETS.length);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("말풍선 종류와 외곽선 스타일은 영어 이름으로 고른다", () => {
    look({});
    for (const name of ["Speech", "Thought", "Whisper", "Narration strip"]) expect(screen.getByRole("button", { name })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Outline style of the balloon" }).childElementCount).toBe(BUBBLE_OUTLINE_STYLE_OPTIONS.length);
    expect(new Set(screen.getAllByRole("button").map((button) => button.title).filter((title) => title.includes("—"))).size).toBe(BUBBLE_VARIANTS.length);
  });

  it("래스터 그라데이션의 출력 방식을 바꿔도 한글이 남지 않는다", () => {
    const container = look({});
    for (const name of ["Gradient eraser", "Halftone", "Radial", "Mirror", "Harmonic", "Ease out"]) {
      fireEvent.click([...container.querySelectorAll("button")].find((button) => button.textContent === name)!);
      expect(hangulOnScreen(container), name).toEqual([]);
    }
  });
});

describe("영어 화면의 말풍선 모양", () => {
  const POINTS = [0, 0, 240, 0, 240, 140, 0, 140];
  it.each([
    ["기본 모양", {}, {}], ["이어 말하기", { variant: "double" as const }, {}],
    ["꼬리를 붙인 말풍선", { tailAnchorId: "hero" }, {}], ["꼬리가 없는 말풍선", { tail: "none" as const }, {}],
    ["가장 작은 말풍선", { width: 60, height: 50 }, {}], ["가장 큰 말풍선", { width: 8192, height: 8192 }, {}],
    ["직접 고친 모양", { customShapePoints: POINTS }, {}],
    ["점을 고치는 중", { customShapePoints: POINTS }, { active: true, editActive: true, pointCount: 4 }],
    ["점을 고른 상태", { customShapePoints: POINTS }, { active: true, editActive: true, pointCount: 4, selectedPointIndex: 1 }],
    ["점이 모자란 상태", { customShapePoints: POINTS }, { active: true, editActive: true, pointCount: 2, selectedPointIndex: 0 }],
  ] satisfies [string, Partial<BubbleEl>, Partial<ComponentProps<typeof StudioInspectorBubbleShapeControls>>][])("%s에 한글이 남지 않는다", (_name, patch, props) => {
    const container = shape(patch, props);
    expect(screen.getByRole("region", { name: "Quick balloon changes" })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });
});

describe("영어 화면의 말풍선 꼬리", () => {
  const tail = (props: Partial<ComponentProps<typeof StudioBubbleTailControls>>) => render(
    <StudioBubbleTailControls
      tail="left" direction="bottom" ratio={0.3} length={36} base={24} bend={0.2} extraTails={[]} anchored={false} onPatchPrimary={vi.fn()} onChangeExtraTails={vi.fn()} {...props}
    />,
  ).container;

  it.each([
    ["꼬리 하나", {}], ["꼬리 없음", { tail: "none" as const }], ["붙인 꼬리", { anchored: true }], ["꼬리를 하나만 둘 수 있는 말풍선", { allowMultiple: false }],
    ["꼬리 여럿", { extraTails: [{ direction: "top" as const, side: "left" as const, ratio: 0.5, length: 20, base: 20, bend: 0 }] }],
  ] satisfies [string, Partial<ComponentProps<typeof StudioBubbleTailControls>>][])("%s에 한글이 남지 않는다", (_name, props) => {
    expect(hangulOnScreen(tail(props))).toEqual([]);
  });

  it("하나로 이은 외곽선을 맞춘 뒤에도 한글이 남지 않는다", async () => {
    const container = tail({});
    await waitFor(() => expect(container.querySelector("[data-studio-bubble-boolean-svg]")).toBeTruthy());
    expect(hangulOnScreen(container)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Join outline" }));
    expect(screen.getByRole("button", { name: "Outline joined" })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it.each([
    ["붙이지 않음", {}, "Once you choose a target, the tail keeps pointing at it even when either one moves."],
    ["고르는 중", { pickActive: true }, "Click something on the canvas to attach the tail to it. Click an empty spot to pin the tail there."],
    ["요소에 붙임", { anchorId: "hero", anchorTargetLabel: "{target} hero" }, "Attached to {target} hero. The tail follows when it moves."],
    ["좌표에 붙임", { anchorPoint: { x: 12.4, y: 30 } }, "Pinned at (12, 30). The tail turns to it when you move the balloon."],
    ["붙일 곳이 사라짐", { anchorId: "gone" }, null],
  ] satisfies [string, Partial<ComponentProps<typeof StudioBubbleAnchorPanel>>, string | null][])("%s 상태를 영어로 알려 준다", (_name, props, status) => {
    const { container } = render(
      <StudioBubbleAnchorPanel anchorId={null} anchorPoint={null} anchorTargetLabel={null} pickActive={false} onTogglePick={vi.fn()} onDetach={vi.fn()} {...props} />,
    );
    if (status !== null) expect(screen.getByRole("status").textContent).toBe(status);
    expect(hangulOnScreen(container)).toEqual([]);
  });
});
