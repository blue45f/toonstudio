// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioStoryWorkspace, type StoryGenerationRequest } from "../StudioStoryWorkspace";
import { createStoryWorkspaceDocument, storyWorkspaceStorageKey } from "../story-workspace-document";

function textarea(label: string): HTMLTextAreaElement {
  const element = screen.getByLabelText(label);
  if (!(element instanceof HTMLTextAreaElement)) throw new Error(`${label} 입력란을 찾을 수 없습니다.`);
  return element;
}
function body() { return textarea("스토리 본문"); }
function storageKey(scope: string): string {
  const key = storyWorkspaceStorageKey(scope);
  if (!key) throw new Error("저장 범위가 없습니다.");
  return key;
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("스토리 작성 작업", () => {
  it("외부 대본 변경이 편집 중인 본문과 컷을 덮어쓰지 않는다", () => {
    const apply = vi.fn();
    const view = render(<StudioStoryWorkspace scriptInput="첫 컷" onApplyScript={apply} />);
    fireEvent.change(screen.getByLabelText("C#1 컷 지문 편집"), { target: { value: "수정 지문" } });
    fireEvent.change(body(), { target: { value: "새 본문" } });
    expect(screen.getByTestId("tg-apply-split-cuts-to-storyboard-btn").hasAttribute("disabled")).toBe(true);
    view.rerender(<StudioStoryWorkspace scriptInput="외부에서 바뀐 대본" onApplyScript={apply} />);
    expect(body().value).toBe("새 본문");
    expect(textarea("C#1 컷 지문 편집").value).toBe("수정 지문");
    fireEvent.click(screen.getByRole("button", { name: "편집한 컷을 본문에 반영" }));
    fireEvent.click(screen.getByTestId("tg-apply-split-cuts-to-storyboard-btn"));
    expect(apply).toHaveBeenCalledWith("[C#1] 수정 지문");
  });

  it("스토리보드 삽입이 거절되면 성공을 표시하지 않고 원본을 보존한다", async () => {
    const transfer = vi.fn(() => false);
    render(<StudioStoryWorkspace scriptInput="지켜야 할 원문" onOpenScenes={transfer} />);
    fireEvent.click(screen.getByRole("button", { name: "스토리보드 컷 만들기" }));
    expect(transfer).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("추가하지 못했습니다"));
    expect(body().value).toBe("지켜야 할 원문");
  });

  it("계정과 문서 범위별로 자동 저장하고 다시 열 때 초안을 복원한다", () => {
    vi.useFakeTimers();
    const view = render(<StudioStoryWorkspace workspaceId="user-a:doc-a" scriptInput="시작" />);
    fireEvent.change(body(), { target: { value: "사용자 A의 수정" } });
    act(() => { vi.advanceTimersByTime(3000); });
    expect(JSON.parse(localStorage.getItem(storageKey("user-a:doc-a")) ?? "{}").canvasText).toBe("사용자 A의 수정");
    view.rerender(<StudioStoryWorkspace workspaceId="user-b:doc-a" scriptInput="다른 사용자" />);
    expect(body().value).toBe("다른 사용자");
    view.rerender(<StudioStoryWorkspace workspaceId="user-a:doc-a" scriptInput="외부 새 대본" />);
    expect(body().value).toBe("사용자 A의 수정");
  });

  it("범위 없는 임시 작업은 브라우저 저장소에 쓰지 않는다", () => {
    vi.useFakeTimers();
    const view = render(<StudioStoryWorkspace scriptInput="임시 원문" />);
    fireEvent.change(body(), { target: { value: "수정" } });
    act(() => { vi.advanceTimersByTime(3000); });
    view.unmount();
    expect(Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key) => key?.startsWith("toonstudio:story-workspace:"))).toEqual([]);
  });

  it("손상된 저장본을 자동으로 덮지 않고 복구 시에도 별도 원본을 남긴다", () => {
    vi.useFakeTimers();
    const key = storageKey("user-a:damaged");
    localStorage.setItem(key, "{손상된 원본");
    render(<StudioStoryWorkspace workspaceId="user-a:damaged" scriptInput="안전한 현재 본문" />);
    fireEvent.change(body(), { target: { value: "현재 편집" } });
    act(() => { vi.advanceTimersByTime(4000); });
    expect(localStorage.getItem(key)).toBe("{손상된 원본");
    expect(screen.getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "기존 원본을 별도 보존하고 현재 문서 저장" }));
    expect(JSON.parse(localStorage.getItem(key) ?? "{}").canvasText).toBe("현재 편집");
    const recovery = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).find((item) => item?.startsWith(`${key}:recovery:`));
    expect(recovery ? localStorage.getItem(recovery) : null).toBe("{손상된 원본");
  });

  it("다른 탭에서 바뀐 저장 내용을 덮어쓰지 않는다", () => {
    vi.useFakeTimers();
    const scope = "user-a:shared";
    const key = storageKey(scope);
    const original = createStoryWorkspaceDocument("기존 본문");
    localStorage.setItem(key, JSON.stringify(original));
    render(<StudioStoryWorkspace workspaceId={scope} />);
    fireEvent.change(body(), { target: { value: "이 탭의 편집" } });
    const otherTab = JSON.stringify({ ...original, canvasText: "다른 탭의 편집" });
    localStorage.setItem(key, otherTab);
    act(() => { vi.advanceTimersByTime(3000); });
    expect(localStorage.getItem(key)).toBe(otherTab);
    expect(body().value).toBe("이 탭의 편집");
    expect(screen.getByRole("alert").textContent).toContain("다른 탭");
  });

  it("AI 결과를 검토한 뒤에만 본문에 적용하고 원본은 생성 중 보존한다", async () => {
    const generate = vi.fn(async () => "생성된 검토 본문");
    render(<StudioStoryWorkspace scriptInput="작성자 원문" onGenerateStory={generate} />);
    fireEvent.click(screen.getByText("이야기 설정과 생성 요청"));
    fireEvent.change(screen.getByLabelText("생성 요청"), { target: { value: "계속 써 줘" } });
    fireEvent.click(screen.getByRole("button", { name: "AI 스토리 생성" }));
    await waitFor(() => expect(textarea("생성 결과 검토").value).toBe("생성된 검토 본문"));
    expect(body().value).toBe("작성자 원문");
    fireEvent.click(screen.getByRole("button", { name: "검토한 결과로 본문 바꾸기" }));
    expect(body().value).toBe("생성된 검토 본문");
  });

  it("취소한 AI 요청의 늦은 응답을 적용하지 않는다", async () => {
    let finish: (text: string) => void = () => { throw new Error("요청이 시작되지 않았습니다."); };
    let receivedSignal: AbortSignal | undefined;
    const generate = vi.fn((request: StoryGenerationRequest) => {
      receivedSignal = request.signal;
      return new Promise<string>((resolve) => { finish = resolve; });
    });
    render(<StudioStoryWorkspace scriptInput="작성자 원문" onGenerateStory={generate} />);
    fireEvent.click(screen.getByText("이야기 설정과 생성 요청"));
    fireEvent.change(screen.getByLabelText("생성 요청"), { target: { value: "계속 써 줘" } });
    fireEvent.click(screen.getByRole("button", { name: "AI 스토리 생성" }));
    fireEvent.click(screen.getByRole("button", { name: "생성 취소" }));
    expect(receivedSignal?.aborted).toBe(true);
    await act(async () => { finish("늦은 결과"); });
    expect(screen.queryByLabelText("생성 결과 검토")).toBeNull();
    expect(body().value).toBe("작성자 원문");
  });
});
