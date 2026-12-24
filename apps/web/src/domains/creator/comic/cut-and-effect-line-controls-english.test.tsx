// @vitest-environment jsdom

/** 영어 화면의 컷·집중선·속도선 설정에 한국어가 남지 않는지 지킨다. */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioInspectorFocusSpeedFrameControls } from "../StudioInspectorFocusSpeedFrameControls";

import { StudioPanelKnifeControlSection } from "./StudioPanelKnifeControlSection";

import type { ComponentProps } from "react";
import type { FocusLinesEl, FrameEl, SpeedLinesEl } from "../studio-element-model";

// 지연 로딩을 걷어 내고 실제 부품을 바로 그린다.
vi.mock("../studio-page-lazy-ui", async () => ({
  StudioContinuityMetadataEditor: (await import("../planning/StudioContinuityMetadataEditor")).StudioContinuityMetadataEditor,
  StudioPanelSplitPanel: (await import("../canvas/StudioPanelSplitTool")).StudioPanelSplitPanel,
}));

const box = { x: 0, y: 0, width: 720, height: 480 };
const FOCUS: FocusLinesEl = {
  ...box, id: "focus", type: "focusLines", lineCount: 80, innerRadius: 100, outerRadius: 400, stroke: "#000000", strokeWidth: 2.5, noise: 20, rotation: 0,
};
const SPEED: SpeedLinesEl = { ...box, id: "speed", type: "speedLines", lineCount: 50, direction: "horizontal", stroke: "#000000", strokeWidth: 2.5, rotation: 0 };
const FRAME: FrameEl = { ...box, id: "frame", type: "frame", stroke: "#16100c", strokeWidth: 3 };
const STORY: FrameEl = {
  ...FRAME,
  storyBeat: {
    type: "setup", summary: "Mina arrives at school.",
    textAiProvenance: {
      provider: "Z.ai", model: "glm-5.2", transport: "server", promptVersion: 1, createdAt: "2026-07-19T00:00:00.000Z", usage: { totalTokens: 1_234 },
      failover: { attemptedProvider: "zai", attemptedModel: "glm-5.2", actualProvider: "user", actualModel: "my-model", reason: "billing_quota_exhausted" },
    },
  },
};

function show(selected: FocusLinesEl | SpeedLinesEl | FrameEl, props: Partial<ComponentProps<typeof StudioInspectorFocusSpeedFrameControls>> = {}) {
  return render(
    <StudioInspectorFocusSpeedFrameControls
      selected={selected} panelGutter={24} panelSplitActive={false} panelSplitHint={null} panelSplitRatio={50} onPanelGutterChange={vi.fn()}
      onPanelSplitRatioChange={vi.fn()} onPatch={vi.fn()} onSplitFrame={vi.fn()} onTogglePanelSplit={vi.fn()} {...props}
    />,
  );
}

/** 접힌 칸을 모두 펼치고, 그때 불러오는 도구가 나올 때까지 기다린다. */
async function openEveryDrawer(container: HTMLElement) {
  await act(async () => { await vi.dynamicImportSettled(); });
  for (const details of container.querySelectorAll("details")) {
    details.open = true;
    fireEvent(details, new Event("toggle"));
  }
  await act(async () => { await vi.dynamicImportSettled(); });
}

/** 만화 연출 툴킷은 다른 화면과 함께 쓰는 별도 작업대라 여기서는 이름만 본다. */
vi.mock("../manga-toolkit/MangaToolkitPanel", () => ({ MangaToolkitPanel: () => null }));

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 컷·효과선 설정", () => {
  it.each([
    ["집중선", FOCUS, {}], ["가로 속도선", SPEED, {}], ["세로 속도선", { ...SPEED, direction: "vertical" as const }, {}],
    ["컷", FRAME, { onUndoCutAction: vi.fn(), onQuickAlignCut: vi.fn(), onChangeCutOutsideDrawRestriction: vi.fn(), containedChildCount: 3, onReplaceSplitFrames: vi.fn() }],
    ["이야기 메모가 있는 컷", STORY, { panelSplitActive: true }],
  ] as const)("%s의 설정과 접힌 칸에 한글이 남지 않는다", async (_name, selected, props) => {
    const { container } = show(selected, props);
    await openEveryDrawer(container);
    expect(container.querySelectorAll("details").length).toBeGreaterThan(1);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("효과선 만들기 도구의 종류와 자 맞춤을 바꿔도 한글이 남지 않는다", async () => {
    const { container } = show(SPEED);
    await openEveryDrawer(container);
    for (const name of ["Focus", "Speed", "Flow", "Burst"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(hangulOnScreen(container), name).toEqual([]);
    }
    fireEvent.click(screen.getByRole("tab", { name: "Ruler snapping" }));
    fireEvent.click(screen.getByRole("button", { name: "Equal" }));
    fireEvent.click(screen.getByRole("button", { name: "Test with a sample stroke" }));
    expect(hangulOnScreen(container)).toEqual([]);
  });
});

describe("영어 화면의 사선 컷 나이프", () => {
  const knife = (frame: FrameEl, props: Partial<ComponentProps<typeof StudioPanelKnifeControlSection>> = {}) =>
    render(<StudioPanelKnifeControlSection frame={frame} panelGutter={24} panelSplitRatio={50} onReplaceSplitFrames={vi.fn()} {...props} />);
  const drag = (container: HTMLElement, from: readonly [number, number], to: readonly [number, number], end: "pointerUp" | "pointerCancel") => {
    const pad = container.querySelector("svg")!;
    fireEvent.pointerDown(pad, { pointerId: 1, clientX: from[0], clientY: from[1] });
    fireEvent.pointerMove(pad, { pointerId: 1, clientX: to[0], clientY: to[1] });
    fireEvent[end](pad, { pointerId: 1, clientX: to[0], clientY: to[1] });
  };

  it("각도를 고르고 나누고 되돌리는 동안 한글이 남지 않는다", () => {
    const { container } = knife(FRAME);
    const status = () => container.querySelector('[role="status"]')?.textContent;
    expect(status()).toMatch(/^Ready to split/u);
    for (const name of ["0°", "Split cut along this line", "Reset"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(hangulOnScreen(container), name).toEqual([]);
    }
    for (const [from, to, end] of [
      [[0, 300], [920, 300], "pointerUp"], [[0, 300], [920, 300], "pointerCancel"], [[10, 10], [12, 10], "pointerUp"], [[0, 1], [920, 1], "pointerUp"],
    ] as const) {
      drag(container, from, to, end);
      expect(hangulOnScreen(container), `${from} ${to} ${end}`).toEqual([]);
    }
    fireEvent.keyDown(container.querySelector("svg")!, { key: "Escape" });
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it.each([
    ["안에 든 것이 있는 컷", FRAME, { elements: [{ ...SPEED, id: "inside", x: 20, y: 20, width: 100, height: 100 }] }],
    ["너무 작은 컷", { ...FRAME, width: 40, height: 40 }, {}],
    ["잠긴 컷", { ...FRAME, locked: true }, {}],
  ] as const)("%s을 나눌 때의 상태에 한글이 남지 않는다", (_name, frame, props) => {
    const { container } = knife(frame, props);
    expect(container.querySelector('[role="status"]')?.textContent).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });
});
