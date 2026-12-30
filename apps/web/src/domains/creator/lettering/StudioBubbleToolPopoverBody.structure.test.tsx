// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBubbleToolPopoverBody } from "./StudioBubbleToolPopoverBody";
import { BUBBLE_LIBRARY_PREFERENCES_STORAGE_KEY } from "./studio-bubble-library";

import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(BUBBLE_LIBRARY_PREFERENCES_STORAGE_KEY);
});

function toolBelt(): StudioToolBeltContentProps {
  const activePage: StudioToolBeltContentProps["activePage"] = {
    id: "bubble-library-page", elements: [], bg: "white", bgGrad: null, canvasH: 1200,
  };
  return {
    activePage,
    elements: activePage.elements,
    selected: null,
    activeSurfaceReviewLocked: false,
    pageEditLocked: false,
    collaborationDocumentLocked: false,
    dialogueScript: "",
    setDialogueBatchOpen: vi.fn(),
    setDialogueScript: vi.fn(),
    setDialogueTranslateOpen: vi.fn(),
    setMenu: vi.fn(),
    stableHandlers: {
      addBubble: vi.fn(),
      addShapedBubble: vi.fn(() => true),
      addCatalogElement: vi.fn(() => true),
      addDialogueBubbles: vi.fn(),
      openFeatureTutorial: vi.fn(),
    },
  } as unknown as StudioToolBeltContentProps;
}

/**
 * axe 의 aria-required-children / aria-required-parent 위반(둘 다 critical)을 고정한다.
 * 예전에는 list 안에 구역(group)이 있고 그 안에 listitem 이 있어서, list 가 허용하지 않는 자식을 갖고
 * listitem 은 list 부모가 없다고 판정됐다. 화면 낭독기에서는 "목록 16개 항목" 이 낭독되지 않는 문제다.
 */
describe("말풍선 라이브러리의 목록 구조", () => {
  it("결과 영역은 group 이고, list 는 구역마다 따로 있으며 listitem 의 바로 위 부모가 list 다", () => {
    render(<StudioBubbleToolPopoverBody toolBelt={toolBelt()} />);

    const results = document.getElementById("studio-bubble-library-results");
    expect(results?.getAttribute("role")).toBe("group");
    expect(results?.getAttribute("aria-label")).toBeTruthy();

    const lists = Array.from(document.querySelectorAll('[role="list"]'));
    expect(lists.length).toBeGreaterThan(0);
    for (const list of lists) {
      // list 는 자기 구역 제목으로 이름이 붙고, 자식은 listitem 뿐이다.
      const heading = document.getElementById(list.getAttribute("aria-labelledby") ?? "");
      expect(heading?.textContent?.trim()).toBeTruthy();
      expect(Array.from(list.children).map((child) => child.getAttribute("role"))).not.toContain("group");
      for (const child of Array.from(list.children)) expect(child.getAttribute("role")).toBe("listitem");
    }

    const items = Array.from(document.querySelectorAll('[role="listitem"]'));
    expect(items).toHaveLength(16);
    for (const item of items) expect(item.parentElement?.getAttribute("role")).toBe("list");

    // 어떤 list 도 group 을 품지 않는다.
    expect(document.querySelectorAll('[role="list"] [role="group"]')).toHaveLength(0);
  });
});

describe("말풍선 작업 전환", () => {
  it("모양을 먼저 표시하고 키보드로 탭과 검색을 옮겨도 원고를 바꾸지 않는다", () => {
    const value = toolBelt();
    render(<StudioBubbleToolPopoverBody toolBelt={value} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map(tab => tab.textContent)).toEqual(["모양", "대사", "찾기", "꾸미기"]);
    expect(screen.getByRole("tabpanel").id).toBe(tabs[0]!.getAttribute("aria-controls"));
    expect(within(screen.getByRole("tabpanel")).getByRole("button", { name: "말하기" })).toBeTruthy();
    fireEvent.keyDown(tabs[0]!, { key: "End" });
    expect(document.activeElement).toBe(tabs[3]);
    fireEvent.keyDown(tabs[3]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs[0]);
    fireEvent.keyDown(tabs[0]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs[1]);
    const input = screen.getByRole("textbox", { name: "대사 스크립트" });
    fireEvent.keyDown(input, { key: "/" });
    expect(screen.getByRole("tab", { selected: true })).toBe(tabs[1]);
    fireEvent.keyDown(tabs[1]!, { key: "/", keyCode: 229 });
    expect(screen.getByRole("tab", { selected: true })).toBe(tabs[1]);
    fireEvent.keyDown(tabs[1]!, { key: "/" });
    expect(screen.getByRole("tab", { selected: true })).toBe(tabs[2]);
    expect(document.activeElement).toBe(document.querySelector("[data-studio-bubble-library-search]"));
    expect(value.stableHandlers.addBubble).not.toHaveBeenCalled();
    expect(value.stableHandlers.addDialogueBubbles).not.toHaveBeenCalled();
  });

  it("한 줄은 추천 모양에 원래 대사를 넣고 조합 중인 Enter는 실행하지 않는다", () => {
    const value = { ...toolBelt(), dialogueScript: "지영: 쉿, 이건 우리 둘만의 비밀이야..." };
    render(<StudioBubbleToolPopoverBody toolBelt={value} />);
    const input = screen.getByRole("textbox", { name: "대사 스크립트" });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true, isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", metaKey: true, keyCode: 229 });
    expect(value.stableHandlers.addDialogueBubbles).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "추천 넣기" }));
    expect(value.stableHandlers.addDialogueBubbles).toHaveBeenCalledExactlyOnceWith(undefined, "whisper");
    expect(value.stableHandlers.addBubble).not.toHaveBeenCalled();
  });

  it("한 줄을 쓰고 모양으로 옮기면 글자 묶음을 보존하고 고른 모양에 그 대사를 넣는다", () => {
    const value = { ...toolBelt(), dialogueScript: "지영: 가👩‍🎨나와 같이" };
    render(<StudioBubbleToolPopoverBody toolBelt={value} />);
    fireEvent.click(screen.getByRole("tab", { name: "모양" }));
    expect(document.querySelectorAll("[data-studio-bubble-live-preview]")).toHaveLength(16);
    const shape = screen.getByRole("button", { name: "임팩트 폭발" });
    expect(shape.querySelector("text")?.textContent).toBe("가👩‍🎨나");
    fireEvent.click(shape);
    expect(value.stableHandlers.addDialogueBubbles).toHaveBeenCalledExactlyOnceWith(undefined, "explosive");
    expect(value.stableHandlers.addBubble).not.toHaveBeenCalled();
  });

  it("전체 보기 후 검색창으로 초점을 옮긴다", () => {
    render(<StudioBubbleToolPopoverBody toolBelt={toolBelt()} />);
    fireEvent.click(screen.getByRole("button", { name: "전체 16개와 즐겨찾기 보기" }));
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("찾기");
    expect(document.activeElement).toBe(document.querySelector("[data-studio-bubble-library-search]"));
  });

  it("화자와 내레이션의 순서를 보여 주고 여러 줄은 원래 한 번에 넣기로 보낸다", () => {
    const value = { ...toolBelt(), dialogueScript: "윤: 여기야.\n(3분 뒤)\n호: 기다렸어?\n윤: 아니." };
    render(<StudioBubbleToolPopoverBody toolBelt={value} />);
    const list = screen.getByRole("list", { name: "대사 순서 미리보기" });
    expect([...list.querySelectorAll("[data-side]")].map(node => node.getAttribute("data-side"))).toEqual(["left", "narration", "right"]);
    expect(screen.queryByRole("button", { name: "추천 넣기" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", ctrlKey: true });
    expect(value.stableHandlers.addDialogueBubbles).toHaveBeenCalledExactlyOnceWith();
  });

  it("꾸미기는 펼친 도구만 불러오고 편집 잠금에서도 미리보기와 검색을 보존한다", async () => {
    const value = { ...toolBelt(), pageEditLocked: true };
    render(<StudioBubbleToolPopoverBody toolBelt={value} />);
    fireEvent.click(screen.getByRole("tab", { name: "꾸미기" }));
    expect(document.querySelectorAll("details.bubble-style-section")).toHaveLength(3);
    expect(screen.queryByTestId("ggumtoon-bubble-editor-panel")).toBeNull();
    expect(screen.queryByTestId("tooning-editor-bubble-character-panel")).toBeNull();
    const toggle = (open: boolean) => {
      const presets = document.querySelector<HTMLDetailsElement>('[data-bubble-style="presets"]');
      if (!presets) throw new Error("말풍선 스타일 선택기가 없습니다.");
      presets.open = open;
      fireEvent(presets, new Event("toggle"));
    };
    toggle(true);
    const editor = within(await screen.findByTestId("ggumtoon-bubble-editor-panel", {}, { timeout: 5000 }));
    fireEvent.change(editor.getByRole("searchbox"), { target: { value: "57" } });
    toggle(false);
    fireEvent.click(screen.getByRole("tab", { name: "모양" }));
    fireEvent.click(screen.getByRole("tab", { name: "꾸미기" }));
    toggle(true);
    expect(editor.getByRole("searchbox")).toHaveProperty("value", "57");
    const insert = editor.getByRole("button", { name: "이 모양으로 대사 쓰기" });
    expect(insert).toHaveProperty("disabled", true);
    fireEvent.click(insert);
    expect(value.stableHandlers.addBubble).not.toHaveBeenCalled();
    expect(value.stableHandlers.addShapedBubble).not.toHaveBeenCalled();
  });

  it("검수·편집 잠금은 모양과 대사 삽입만 막고 검색을 허용한다", () => {
    const value = { ...toolBelt(), activeSurfaceReviewLocked: true, dialogueScript: "열린 창" };
    render(<StudioBubbleToolPopoverBody toolBelt={value} />);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", ctrlKey: true });
    expect(screen.getByRole("button", { name: "말풍선으로 한 번에 넣기" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("tab", { name: "모양" }));
    expect(screen.getByRole("button", { name: "말하기" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("tab", { name: "찾기" }));
    expect(document.querySelector("[data-studio-bubble-library-search]")).toHaveProperty("disabled", false);
    expect(value.stableHandlers.addDialogueBubbles).not.toHaveBeenCalled();
    expect(value.stableHandlers.addBubble).not.toHaveBeenCalled();
  });

  it("삽입에 실패하면 최근 사용 목록을 바꾸지 않는다", () => {
    const value = toolBelt();
    vi.mocked(value.stableHandlers.addBubble).mockReturnValue(false);
    render(<StudioBubbleToolPopoverBody toolBelt={value} />);
    fireEvent.click(screen.getByRole("button", { name: "생각" }));
    expect(value.stableHandlers.addBubble).toHaveBeenCalledExactlyOnceWith("thought", undefined, true);
    expect(window.localStorage.getItem(BUBBLE_LIBRARY_PREFERENCES_STORAGE_KEY)).toBeNull();
  });
});
