// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BUBBLE_VARIANTS } from "../studio-assets";
import { STUDIO_INSERT_DRAG_MIME } from "../workspace/insert-drag-core";

import { StudioBubbleLibraryPanel, type StudioBubbleLibraryPanelProps } from "./StudioBubbleLibraryPanel";
import { EMPTY_BUBBLE_LIBRARY_PREFERENCES, toggleBubbleFavorite } from "./studio-bubble-library";

import { useI18n } from "@/shared/lib/i18n";

function panelProps(): StudioBubbleLibraryPanelProps {
  return {
    preferences: { favoriteIds: ["speech"], recentIds: ["whisper", "speech"] },
    onInsertBubble: vi.fn(),
    onMarkBubbleUsed: vi.fn(),
    onToggleFavorite: vi.fn(),
  };
}

function EditableFavorites() {
  const [preferences, setPreferences] = useState(EMPTY_BUBBLE_LIBRARY_PREFERENCES);
  return <StudioBubbleLibraryPanel
    {...panelProps()}
    preferences={preferences}
    onToggleFavorite={(id) => setPreferences((previous) => toggleBubbleFavorite(previous, id))}
  />;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("말풍선 전체 목록", () => {
  it("즐겨찾기와 최근 항목을 앞에 놓고 16종의 이름과 그림을 한 번씩 보여 준다", () => {
    const props = panelProps();
    render(<StudioBubbleLibraryPanel {...props} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(16);
    expect(new Set(items.map((item) => item.dataset.studioBubbleVariant)))
      .toEqual(new Set(BUBBLE_VARIANTS.map(({ id }) => id)));
    expect(screen.getByRole("status").textContent).toBe("16개");
    expect(within(screen.getByRole("list", { name: "즐겨찾기" })).getByRole("button", { name: "말하기" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "최근 사용" })).getAllByRole("listitem")).toHaveLength(1);
    for (const item of items) {
      expect(item.parentElement?.getAttribute("role")).toBe("list");
      const controls = within(item).getAllByRole("button");
      expect(controls).toHaveLength(2);
      expect(controls[0]?.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
      expect(item.querySelector("button button")).toBeNull();
    }
    fireEvent.click(screen.getByRole("button", { name: "최근 다시 넣기 · 속삭임" }));
    fireEvent.click(screen.getByRole("button", { name: "생각" }));
    expect(props.onInsertBubble).toHaveBeenNthCalledWith(1, "whisper");
    expect(props.onInsertBubble).toHaveBeenNthCalledWith(2, "thought");
    expect(props.onMarkBubbleUsed).not.toHaveBeenCalled();
  });

  it("검색 중 한글 조합을 보호하고 아래쪽 화살표와 초기화로 초점을 옮긴다", () => {
    render(<StudioBubbleLibraryPanel {...panelProps()} />);
    const search = screen.getByRole("textbox");
    expect(search.getAttribute("aria-keyshortcuts")).toBe("/");
    expect(search.getAttribute("aria-controls")).toBe("studio-bubble-library-results");
    fireEvent.change(search, { target: { value: "속삭임" } });
    fireEvent.keyDown(search, { key: "Escape", isComposing: true });
    expect(screen.getByDisplayValue("속삭임")).toBe(search);
    expect(screen.getByRole("status").textContent).toBe("1개");
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "속삭임" }));
    search.focus();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(screen.getAllByRole("listitem")).toHaveLength(16);
    fireEvent.click(screen.getByRole("button", { name: /즐겨찾기 1/u }));
    fireEvent.change(search, { target: { value: "whisper" } });
    expect(screen.getByText("조건에 맞는 즐겨찾기가 없어요")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "전체 말풍선 보기" }));
    expect(document.activeElement).toBe(search);
    expect(screen.getAllByRole("listitem")).toHaveLength(16);
    expect(screen.getByRole("button", { name: /즐겨찾기 1/u }).getAttribute("aria-pressed")).toBe("false");
  });

  it("별을 누르면 위치가 바뀐 항목으로, 필터에서 빠지면 필터 단추로 초점이 돌아간다", () => {
    render(<EditableFavorites />);
    const add = screen.getByRole("button", { name: "생각 · 즐겨찾기에 추가" });
    add.focus();
    fireEvent.click(add);
    const remove = screen.getByRole("button", { name: "생각 · 즐겨찾기 해제" });
    expect(document.activeElement).toBe(remove);
    expect(remove.getAttribute("aria-pressed")).toBe("true");
    const filter = screen.getByRole("button", { name: /즐겨찾기 1/u });
    fireEvent.click(filter);
    expect(screen.getByRole("status").textContent).toBe("1개");
    remove.focus();
    fireEvent.click(remove);
    expect(document.activeElement).toBe(filter);
    expect(screen.getByRole("status").textContent).toBe("0개");
  });

  it("편집이 잠기면 최근 다시 넣기와 드래그를 막고 검색과 즐겨찾기는 유지한다", () => {
    const props = panelProps();
    render(<StudioBubbleLibraryPanel {...props} insertionDisabled />);
    const transfer = { setData: vi.fn(), dropEffect: "copy" };
    const repeat = screen.getByRole("button", { name: "최근 다시 넣기 · 속삭임" });
    const insert = screen.getByRole("button", { name: "속삭임" });
    expect(repeat.hasAttribute("disabled")).toBe(true);
    expect(insert.hasAttribute("disabled")).toBe(true);
    expect(insert.getAttribute("draggable")).toBe("false");
    fireEvent.click(repeat);
    fireEvent.click(insert);
    fireEvent.dragStart(insert, { dataTransfer: transfer });
    fireEvent.dragEnd(insert, { dataTransfer: transfer });
    expect(transfer.setData).not.toHaveBeenCalled();
    expect(props.onInsertBubble).not.toHaveBeenCalled();
    expect(props.onMarkBubbleUsed).not.toHaveBeenCalled();

    const search = screen.getByRole("textbox");
    fireEvent.change(search, { target: { value: "whisper" } });
    expect(screen.getByRole("status").textContent).toBe("1개");
    fireEvent.keyDown(search, { key: "ArrowDown" });
    const favorite = screen.getByRole("button", { name: "속삭임 · 즐겨찾기에 추가" });
    expect(document.activeElement).toBe(favorite);
    fireEvent.click(favorite);
    expect(props.onToggleFavorite).toHaveBeenCalledWith("whisper");
    fireEvent.click(screen.getByRole("button", { name: "말풍선 검색어 지우기" }));
    expect(document.activeElement).toBe(search);
  });

  it("실제 드롭만 최근에 기록하고 취소하거나 도중에 잠긴 드래그는 기록하지 않는다", () => {
    const props = panelProps();
    const { rerender } = render(<StudioBubbleLibraryPanel {...props} />);
    const transfer = { setData: vi.fn(), dropEffect: "none", effectAllowed: "none" };
    const insert = screen.getByRole("button", { name: "외침" });
    fireEvent.dragStart(insert, { dataTransfer: transfer });
    expect(transfer.setData).toHaveBeenCalledWith(STUDIO_INSERT_DRAG_MIME, JSON.stringify({ kind: "bubble", variant: "shout" }));
    expect(transfer.effectAllowed).toBe("copy");
    fireEvent.dragEnd(insert, { dataTransfer: transfer });

    fireEvent.dragStart(insert, { dataTransfer: transfer });
    rerender(<StudioBubbleLibraryPanel {...props} insertionDisabled />);
    rerender(<StudioBubbleLibraryPanel {...props} />);
    transfer.dropEffect = "copy";
    fireEvent.dragEnd(insert, { dataTransfer: transfer });
    expect(props.onMarkBubbleUsed).not.toHaveBeenCalled();
    fireEvent.dragStart(insert, { dataTransfer: transfer });
    fireEvent.dragEnd(insert, { dataTransfer: transfer });
    expect(props.onMarkBubbleUsed).toHaveBeenCalledTimes(1);
    expect(props.onMarkBubbleUsed).toHaveBeenCalledWith("shout");
    expect(props.onInsertBubble).not.toHaveBeenCalled();
  });

  it("영어 화면에서 구역·이름·최근 항목을 번역하고 화면에 보이는 영문 이름으로도 찾는다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioBubbleLibraryPanel {...panelProps()} />);
    expect(screen.getByRole("list", { name: "Recently used" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Insert last used · Whisper" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("16 shown");
    expect(document.body.textContent).not.toMatch(/[가-힣]/u);
    const search = screen.getByRole("textbox", { name: "Search bubbles by name, emotion or use" });
    fireEvent.change(search, { target: { value: "System window" } });
    expect(screen.getByRole("status").textContent).toBe("1 shown");
    const system = screen.getByRole("button", { name: "System window" });
    expect(system.title).toContain("Quests · alerts");
    expect(system.title).not.toMatch(/[가-힣]/u);
    fireEvent.change(search, { target: { value: "unmatched-text" } });
    expect(screen.getByText("No results")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all bubbles" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(16);
  });
});
