// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioSaveSyncSignalStore } from "../workspace/save-sync-signals";
import { StudioDrawingDocumentPopover } from "./StudioDrawingDocumentPopover";
import { StudioDrawingMobileDocumentSheet, type StudioDrawingMobileDocumentSheetSession } from "./StudioDrawingMobileDocumentSheet";

afterEach(cleanup);

function session(): StudioDrawingMobileDocumentSheetSession {
  return {
    title: "첫 번째 원고", saving: false, activePageIndex: 0, studioMenubarActivePageLabel: "1페이지",
    uiDensityMode: "simple", studioMainMenuGroups: [], saveSyncStore: createStudioSaveSyncSignalStore(),
    setHistoryPanelOpen: vi.fn(),
    studioInspectorAsideHandlers: { setTitle: vi.fn() },
    studioMenubarContentHandlers: { handleSave: vi.fn().mockResolvedValue(undefined), setStudioUiDensity: vi.fn() },
  };
}

function documentMenu(value: StudioDrawingMobileDocumentSheetSession, surface: "desktop" | "mobile" = "desktop") {
  render(<div data-studio-editor="true">
    {surface === "desktop"
      ? <StudioDrawingDocumentPopover session={value} stages={[]} onTroubleshoot={vi.fn()} />
      : <StudioDrawingMobileDocumentSheet session={value} pageLabel="1페이지" onOpenPages={vi.fn()} onTroubleshoot={vi.fn()} />}
  </div>);
  const trigger = screen.getByRole("button", { name: /첫 번째 원고/ });
  const open = () => {
    fireEvent.click(trigger);
    return surface === "desktop"
      ? screen.getByRole("group", { name: "문서" })
      : screen.getByRole("dialog", { name: "원고 정보" });
  };
  return { trigger, open };
}

describe("원고 제목과 저장 정보의 일관성", () => {
  it.each(["desktop", "mobile"] as const)("%s 제목에서 실제 저장 완료와 저장 전 변경을 바로 구분한다", (surface) => {
    const value = session();
    const store = value.saveSyncStore;
    if (!store) throw new Error("저장 신호 fixture 누락");
    const { trigger, open } = documentMenu(value, surface);
    expect(trigger.textContent).toContain("아직 저장 전");
    expect(screen.getByRole("button", { name: /첫 번째 원고 아직 저장 전$/ })).toBe(trigger);
    act(() => store.noteBaseline(2));
    expect(trigger.textContent).toContain("아직 저장 전");
    const panel = open();
    const timeRow = within(panel).getByText("마지막 기기 저장").parentElement;
    expect(timeRow?.textContent).toContain("기록 없음");
    expect(panel.querySelector("time")).toBeNull();
    const savedAtMs = Date.parse("2026-12-08T08:00:00.000Z");
    act(() => store.noteDurableReceipt({ savedAtMs, authority: "opfs-journal", generation: 2, sequence: 1, revision: 1 }));
    expect(trigger.textContent).toContain("이 기기에 저장됨");
    expect(screen.getByRole("button", { name: /첫 번째 원고 이 기기에 저장됨$/ })).toBe(trigger);
    expect(within(panel).getByText("마지막 기기 저장").parentElement).toBe(timeRow);
    expect(timeRow?.textContent).not.toContain("기록 없음");
    expect(panel.querySelector("time")?.getAttribute("datetime")).toBe("2026-12-08T08:00:00.000Z");
    act(() => store.noteEditGeneration(3));
    expect(trigger.textContent).toContain("저장 전 변경 있음");
    expect(within(panel).getByText("아직 이 기기에 저장하지 않은 변경이 있어요.")).toBeTruthy();
    act(() => store.reset("different-draft"));
    expect(panel.querySelector("time")).toBeNull();
    expect(timeRow?.textContent).toContain("기록 없음");
    expect(trigger.textContent).toContain("아직 저장 전");
  });

  it.each(["desktop", "mobile"] as const)("%s 저장 중 재요청을 막고 저장 기록은 계속 열 수 있다", (surface) => {
    const value = { ...session(), saving: true };
    const { trigger, open } = documentMenu(value, surface);
    const panel = open();
    const save = within(panel).getByRole("button", { name: "지금 저장" });
    expect(save.hasAttribute("disabled")).toBe(true);
    expect(save.getAttribute("title")).toContain("원고를 저장하고 있어요");
    fireEvent.click(save);
    expect(value.studioMenubarContentHandlers.handleSave).not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: "저장 기록" }));
    expect(value.setHistoryPanelOpen).toHaveBeenCalledWith(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("다른 탭이 편집 중이면 원고 제목·설명·저장 버튼이 같은 상태를 표시한다", () => {
    const value = session();
    value.saveSyncStore?.noteLeadership("follower");
    const { trigger, open } = documentMenu(value);
    expect(trigger.textContent).toContain("다른 탭 편집 중");
    expect(screen.getByRole("button", { name: "문서 메뉴: 첫 번째 원고 다른 탭 편집 중" })).toBe(trigger);
    const detailId = trigger.getAttribute("aria-describedby");
    expect(detailId && document.getElementById(detailId)?.textContent).toBe("다른 탭에서 편집 중이라 이 탭은 저장되지 않아요");
    const panel = open();
    const save = within(panel).getByRole("button", { name: "지금 저장" });
    expect(save.hasAttribute("disabled")).toBe(true);
    expect(within(panel).getByText("편집 중인 탭에서 작업과 저장을 이어가세요.")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "저장·화면 문제 해결" })).toBeTruthy();
    fireEvent.click(save);
    expect(value.studioMenubarContentHandlers.handleSave).not.toHaveBeenCalled();
  });

  it("저장 실패에서도 기존 초안 저장 명령으로 다시 저장하고 제목으로 초점이 돌아온다", () => {
    const value = session();
    value.saveSyncStore?.noteFailure(100);
    const { trigger, open } = documentMenu(value);
    expect(trigger.textContent).toContain("저장 확인 필요");
    expect(screen.getByRole("button", { name: "문서 메뉴: 첫 번째 원고 저장 확인 필요" })).toBe(trigger);
    const panel = open();
    expect(within(panel).getByText("저장하지 못했어요")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "지금 저장" }));
    expect(value.studioMenubarContentHandlers.handleSave).toHaveBeenCalledExactlyOnceWith("draft");
    expect(screen.queryByRole("group", { name: "문서" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("실패 후 재시도 중에는 진행 중임을 알리고 이전 실패를 성공으로 바꾸지 않는다", () => {
    const value = { ...session(), saving: true };
    value.saveSyncStore?.noteFailure(100);
    const { trigger, open } = documentMenu(value);
    expect(trigger.textContent).toContain("저장 중");
    const panel = open();
    expect(within(panel).getByText("원고를 저장하고 있어요. 완료 후 상태가 바뀌어요.")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(true);
    expect(within(panel).queryByText("이 기기에 저장됨")).toBeNull();
  });

  it("필요한 단계가 없으면 빈 단계 영역을 만들지 않고 닫기 버튼으로 초점을 돌린다", () => {
    const { trigger, open } = documentMenu(session());
    const panel = open();
    expect(within(panel).queryByRole("group", { name: "작업 단계" })).toBeNull();
    expect(within(panel).getByRole("button", { name: "간단히", pressed: true })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "원고 정보 닫기" }));
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
  });

  it.each(["trigger", "panel"] as const)("데스크톱 제목 메뉴가 %s에서 Escape를 먼저 받아 제목으로 돌아간다", (origin) => {
    const lowerEscape = vi.fn((event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) event.preventDefault();
    });
    document.addEventListener("keydown", lowerEscape);
    try {
      const { trigger, open } = documentMenu(session());
      const panel = open();
      const target = origin === "trigger" ? trigger : within(panel).getByRole("button", { name: "원고 정보 닫기" });
      target.focus();

      fireEvent.keyDown(target, { key: "Escape" });

      expect(screen.queryByRole("group", { name: "문서" })).toBeNull();
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(trigger);
      expect(lowerEscape).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", lowerEscape);
    }
  });

  it("데스크톱 제목 메뉴가 바깥 Escape와 이름 입력 중 한글 조합 취소를 가로채지 않는다", () => {
    const { trigger, open } = documentMenu(session());
    const panel = open();
    const title = within(panel).getByRole("textbox", { name: "작품 이름" });
    title.focus();

    expect(fireEvent.keyDown(document.body, { key: "Escape" })).toBe(true);
    expect(fireEvent.keyDown(title, { key: "Escape", isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(title, { key: "Escape", keyCode: 229 })).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(title);
  });
});
