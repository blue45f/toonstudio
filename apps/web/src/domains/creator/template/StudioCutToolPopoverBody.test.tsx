// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PANEL_LAYOUTS } from "../canvas/panel-layouts";
import { MANUAL_ARTICLES } from "../manual/studio-manual-data";
import { STUDIO_FEATURE_TUTORIALS } from "../workspace/feature-tutorials";
import { resetStudioInspectorFocusForTest, studioInspectorFocusSnapshot } from "../studio-inspector-focus";
import { StudioCutToolPopoverBody } from "./StudioCutToolPopoverBody";

import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";
import type { FrameEl } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

const cut: FrameEl = { id: "cut-1", type: "frame", x: 24, y: 24, width: 672, height: 360 };

function toolBelt(overrides: Partial<StudioToolBeltContentProps> = {}) {
  const handlers = {
    addFrame: vi.fn(), addDiagonalSplit: vi.fn(), splitFrameSelected: vi.fn(), mergeSelectedCuts: vi.fn(), applyPanelLayout: vi.fn(), openInspectorRoute: vi.fn(),
  };
  const setMenu = vi.fn();
  const value = {
    activePage: { id: "page-1", elements: [], bg: "white", bgGrad: null, canvasH: 1200 },
    elements: [], selected: null, marqueeIds: [], activeSurfaceReviewLocked: false, pageEditLocked: false, collaborationDocumentLocked: false,
    masterEditMode: false, panelLayoutPresets: PANEL_LAYOUTS, panelLayoutsLoading: false, panelLayoutsError: null,
    setMenu, stableHandlers: handlers, ...overrides,
  } as unknown as StudioToolBeltContentProps;
  return { value, handlers, setMenu };
}

function screenWidth(desktop: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: desktop && query.includes("min-width"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(), onchange: null,
  }));
}

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const describedBy = (element: HTMLElement) => document.getElementById(element.getAttribute("aria-describedby") ?? "")?.textContent ?? "";

beforeEach(() => screenWidth(true));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetStudioInspectorFocusForTest();
  act(() => useI18n.setState({ lang: "ko" }));
});

describe("컷 창을 열 때 할 수 있는 일부터 보여 준다", () => {
  const below: FrameEl = { ...cut, id: "cut-2", y: 408 };
  const headings = () => screen.getAllByRole("heading").map((node) => node.textContent);

  it("빈 페이지에서는 추가와 배치 그림이 먼저 나오고, 모든 동작에 맞는 도식이 있다", () => {
    render(<StudioCutToolPopoverBody toolBelt={toolBelt().value} />);
    expect(headings().slice(0, 2)).toEqual(["컷 넣기", "컷 템플릿"]);
    for (const [name, picture] of [
      ["컷 추가", "add"], ["사선 컷", "diagonal"], ["세로로 분할", "vertical"],
      ["가로로 분할", "horizontal"], ["고른 두 컷 합치기", "merge"],
    ] as const) {
      expect(button(name).querySelector(`[data-cut-picture="${picture}"][aria-hidden="true"]`)).not.toBeNull();
    }
  });

  it("한 컷이면 나누기가 먼저이고, 창을 닫기 전에는 버튼을 옮기지 않는다", () => {
    const { value } = toolBelt({ elements: [cut], selected: cut });
    const { rerender } = render(<StudioCutToolPopoverBody toolBelt={value} />);
    expect(headings()[0]).toBe("고른 컷 나누기");
    const add = button("컷 추가");
    add.focus();
    rerender(<StudioCutToolPopoverBody toolBelt={toolBelt({ elements: [cut, below], marqueeIds: [cut.id, below.id] }).value} />);
    expect(headings()[0]).toBe("고른 컷 나누기");
    expect(document.activeElement).toBe(add);
    expect(button("고른 두 컷 합치기").disabled).toBe(false);
  });

  it("함께 고른 두 컷이 실제로 합쳐질 때만 합치기를 맨 위에 둔다", () => {
    const { value } = toolBelt({ elements: [cut, below], marqueeIds: [cut.id, below.id] });
    const { rerender } = render(<StudioCutToolPopoverBody toolBelt={value} />);
    expect(headings()[0]).toBe("컷 합치기");
    expect(headings().at(-1)).toBe("컷 템플릿");
    rerender(<StudioCutToolPopoverBody toolBelt={{ ...value, activePage: { ...value.activePage, id: "다른 원고" }, pageEditLocked: true }} />);
    expect(headings()[0]).toBe("컷 넣기");
    expect(button("고른 두 컷 합치기").disabled).toBe(true);
  });
});

describe("컷 창에서 컷을 넣는다", () => {
  it("«컷 추가»와 «사선 컷»이 원고에 컷을 넣고, 넓은 화면에서는 이어서 나눌 수 있게 창을 열어 둔다", () => {
    const { value, handlers, setMenu } = toolBelt();
    render(<StudioCutToolPopoverBody toolBelt={value} />);
    fireEvent.click(button("컷 추가"));
    fireEvent.click(button("사선 컷"));
    expect(handlers.addFrame).toHaveBeenCalledOnce();
    expect(handlers.addDiagonalSplit).toHaveBeenCalledOnce();
    expect(setMenu).not.toHaveBeenCalled();
  });

  it("좁은 화면에서는 창이 원고를 가리므로 넣은 뒤 창을 닫는다", () => {
    screenWidth(false);
    const { value, handlers, setMenu } = toolBelt();
    render(<StudioCutToolPopoverBody toolBelt={value} />);
    fireEvent.click(button("컷 추가"));
    expect(handlers.addFrame).toHaveBeenCalledOnce();
    expect(setMenu).toHaveBeenCalledExactlyOnceWith(null);
  });

  it.each([
    ["검수 잠금", { activeSurfaceReviewLocked: true }],
    ["페이지 잠금", { pageEditLocked: true }],
    ["협업 잠금", { collaborationDocumentLocked: true }],
    ["마스터 편집", { masterEditMode: true }],
  ])("%s 중에는 넣거나 바꾸는 단추를 막고 이유를 읽어 준다", (_when, lock) => {
    const below: FrameEl = { ...cut, id: "cut-2", y: 408 };
    const { value, handlers } = toolBelt({ ...lock, selected: cut, elements: [cut, below], marqueeIds: ["cut-1", "cut-2"] });
    render(<StudioCutToolPopoverBody toolBelt={value} />);
    for (const name of ["컷 추가", "사선 컷", "세로로 분할", "가로로 분할", "고른 두 컷 합치기", /^2단 기본/u]) {
      const target = button(name);
      expect(target.disabled).toBe(true);
      expect(describedBy(target)).not.toBe("");
      fireEvent.click(target);
    }
    for (const run of [handlers.addFrame, handlers.addDiagonalSplit, handlers.splitFrameSelected, handlers.mergeSelectedCuts, handlers.applyPanelLayout]) {
      expect(run).not.toHaveBeenCalled();
    }
  });
});

describe("고른 컷을 나눈다", () => {
  it("컷을 고르면 세로·가로로 나누고, 비율과 간격을 바꾸는 자리를 연다", () => {
    const { value, handlers } = toolBelt({ selected: cut });
    render(<StudioCutToolPopoverBody toolBelt={value} />);
    fireEvent.click(button("세로로 분할"));
    fireEvent.click(button("가로로 분할"));
    expect(handlers.splitFrameSelected.mock.calls).toEqual([["vertical"], ["horizontal"]]);
    fireEvent.click(button("비율·간격 바꾸기"));
    expect(handlers.openInspectorRoute).toHaveBeenCalledExactlyOnceWith({ primary: "properties" });
    expect(studioInspectorFocusSnapshot()?.target).toBe("element.cut-frame");
  });

  it.each([
    ["고른 것이 없으면", null, "컷을 하나 고르"],
    ["컷이 아닌 것을 고르면", { id: "t", type: "text" }, "컷을 하나 고르"],
    ["잠근 컷이면", { ...cut, locked: true }, "잠금"],
    ["숨긴 컷이면", { ...cut, hidden: true }, "숨긴"],
  ])("%s 나누기를 막고 무엇을 하면 되는지 알려 준다", (_when, selected, reason) => {
    const { value, handlers } = toolBelt({ selected: selected as StudioToolBeltContentProps["selected"] });
    render(<StudioCutToolPopoverBody toolBelt={value} />);
    for (const name of ["세로로 분할", "가로로 분할"]) {
      const target = button(name);
      expect(target.disabled).toBe(true);
      expect(describedBy(target)).toContain(reason);
      fireEvent.click(target);
    }
    expect(handlers.splitFrameSelected).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "비율·간격 바꾸기" })).toBeNull();
  });

  it("잠근 레이어 그룹 안의 컷도 잠긴 것으로 본다", () => {
    const { value } = toolBelt({ selected: { ...cut, groupId: "g" } });
    (value.activePage as { groups?: unknown }).groups = [{ id: "g", name: "컷 1", locked: true, hidden: false, collapsed: false }];
    render(<StudioCutToolPopoverBody toolBelt={value} />);
    expect(button("세로로 분할").disabled).toBe(true);
    expect(describedBy(button("세로로 분할"))).toContain("잠금");
  });
});

describe("고른 두 컷을 합친다", () => {
  const below: FrameEl = { ...cut, id: "cut-2", y: 408 };
  const picture = { id: "ink", type: "image", src: "/ink.png", x: 40, y: 40, width: 100, height: 100, rotation: 0 } as const;

  it("컷 둘을 함께 고르면 합친다. 함께 골라진 그림은 세지 않는다", () => {
    const { value, handlers, setMenu } = toolBelt({ elements: [cut, below, picture], marqueeIds: ["cut-1", "ink", "cut-2"] });
    render(<StudioCutToolPopoverBody toolBelt={value} />);
    fireEvent.click(button("고른 두 컷 합치기"));
    expect(handlers.mergeSelectedCuts).toHaveBeenCalledOnce();
    expect(setMenu).not.toHaveBeenCalled();
  });

  it("좁은 화면에서는 결과와 안내가 보이게 창을 닫는다", () => {
    screenWidth(false);
    const { value, setMenu } = toolBelt({ elements: [cut, below], marqueeIds: ["cut-1", "cut-2"] });
    render(<StudioCutToolPopoverBody toolBelt={value} />);
    fireEvent.click(button("고른 두 컷 합치기"));
    expect(setMenu).toHaveBeenCalledExactlyOnceWith(null);
  });

  it.each([
    ["하나만 고르면", { selected: cut, elements: [cut, below], marqueeIds: [] }, "두 개를 함께 고르"],
    ["셋을 고르면", { elements: [cut, below, { ...cut, id: "cut-3", y: 800 }], marqueeIds: ["cut-1", "cut-2", "cut-3"] }, "두 개를 함께 고르"],
    ["잠긴 컷이 있으면", { elements: [cut, { ...below, locked: true }], marqueeIds: ["cut-1", "cut-2"] }, "잠긴 컷"],
    ["숨긴 컷이 있으면", { elements: [cut, { ...below, hidden: true }], marqueeIds: ["cut-1", "cut-2"] }, "숨긴 컷"],
    ["배경 그림이 서로 다르면", { elements: [{ ...cut, bg: "/a.png" }, { ...below, bg: "/b.png" }], marqueeIds: ["cut-1", "cut-2"] }, "서로 다른 배경 그림"],
  ])("%s 막고 무엇을 하면 되는지 알려 준다", (_when, overrides, reason) => {
    const { value, handlers } = toolBelt(overrides as Partial<StudioToolBeltContentProps>);
    render(<StudioCutToolPopoverBody toolBelt={value} />);
    const target = button("고른 두 컷 합치기");
    expect(target.disabled).toBe(true);
    expect(describedBy(target)).toContain(reason);
    fireEvent.click(target);
    expect(handlers.mergeSelectedCuts).not.toHaveBeenCalled();
  });
});

describe("도움말에 적은 컷 단추", () => {
  it("매뉴얼과 따라 하기가 가리키는 단추가 컷 창에 있다", () => {
    render(<StudioCutToolPopoverBody toolBelt={toolBelt({ selected: cut }).value} />);
    const [steps] = MANUAL_ARTICLES.flatMap(({ sections }) => sections.filter(({ id }) => id === "add-cuts").map((section) => section.steps?.join(" ") ?? ""));
    for (const name of ["컷 추가", "세로로 분할", "가로로 분할", "비율·간격 바꾸기", "고른 두 컷 합치기"]) {
      expect(steps).toContain(`\`${name}\``);
      expect(button(name)).toBeTruthy();
    }
    const tutorial = STUDIO_FEATURE_TUTORIALS.find(({ id }) => id === "template");
    expect(tutorial?.steps.map(({ body }) => body).join(" ")).toContain("합칠 수 있어요");
  });
});

describe("컷 템플릿을 고른다", () => {
  it("템플릿마다 이름·설명·배치 그림을 보이고, 고르면 그 템플릿을 적용한다", () => {
    const { value, handlers } = toolBelt();
    render(<StudioCutToolPopoverBody toolBelt={value} />);
    const layouts = within(screen.getByRole("group", { name: "컷 템플릿" })).getAllByRole("button");
    expect(layouts).toHaveLength(PANEL_LAYOUTS.length);
    PANEL_LAYOUTS.forEach((layout, index) => {
      const target = layouts[index]!;
      expect(target.textContent).toContain(layout.label);
      expect(target.textContent).toContain(layout.hint);
      expect(target.querySelectorAll("svg rect")).toHaveLength(layout.frames.length);
      expect(target.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
      expect(target.querySelectorAll("svg path")).toHaveLength(layout.bubbles?.length ?? 0);
      if (layout.frames.length > 1) {
        const fills = Array.from(target.querySelectorAll("rect"), (rect) => rect.getAttribute("fill"));
        expect(new Set(fills).size).toBeGreaterThan(1);
      }
    });
    fireEvent.click(layouts[3]!);
    expect(handlers.applyPanelLayout).toHaveBeenCalledExactlyOnceWith(PANEL_LAYOUTS[3]);
  });

  it("지금 페이지에 그린 것이 있을 때만, 템플릿이 그것을 지운다고 미리 알린다", () => {
    const warning = "지금 페이지의 그림과 글자를 지우고";
    const { rerender } = render(<StudioCutToolPopoverBody toolBelt={toolBelt().value} />);
    expect(document.body.textContent).not.toContain(warning);
    rerender(<StudioCutToolPopoverBody toolBelt={toolBelt({ elements: [cut] }).value} />);
    expect(document.body.textContent).toContain(warning);
  });

  it("템플릿을 불러오는 중이거나 못 불러왔으면 그대로 알린다", () => {
    const loading = toolBelt({ panelLayoutPresets: [], panelLayoutsLoading: true }).value;
    const { rerender } = render(<StudioCutToolPopoverBody toolBelt={loading} />);
    expect(screen.getByRole("status").textContent).toContain("컷 템플릿을 불러오는 중");
    rerender(<StudioCutToolPopoverBody toolBelt={toolBelt({ panelLayoutPresets: [], panelLayoutsError: "컷 템플릿을 불러오지 못했어요." }).value} />);
    expect(screen.getByRole("alert").textContent).toBe("컷 템플릿을 불러오지 못했어요.");
  });
});

it("영어 화면에는 한국어가 남지 않는다", () => {
  act(() => useI18n.setState({ lang: "en" }));
  const { rerender } = render(<StudioCutToolPopoverBody toolBelt={toolBelt({ elements: [cut] }).value} />);
  const korean = () => (document.body.textContent ?? "").match(/[가-힣]+[^A-Za-z]{0,20}/gu) ?? [];
  expect(button("Add cut")).toBeTruthy();
  expect(korean()).toEqual([]);
  rerender(<StudioCutToolPopoverBody toolBelt={toolBelt({ selected: { ...cut, locked: true }, panelLayoutPresets: [], panelLayoutsLoading: true }).value} />);
  expect(korean()).toEqual([]);
  rerender(<StudioCutToolPopoverBody toolBelt={toolBelt({ masterEditMode: true }).value} />);
  expect(korean()).toEqual([]);
});
