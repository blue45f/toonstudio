// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioStoryWorkspace, type StoryGenerationRequest } from "../StudioStoryWorkspace";
import { createStoryWorkspaceDocument, storyWorkspaceStorageKey } from "../story-workspace-document";
import { STORY_WORKSPACE_NAMESPACE, STORY_WORKSPACE_RECOVERY_NAMESPACE } from "../story-workspace-storage";

const sqlite = vi.hoisted(() => ({ rows: new Map<string, string>(), read: vi.fn(), cas: vi.fn(), download: vi.fn() }));
vi.mock("../../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ kvGet: sqlite.read, kvCompareAndSet: sqlite.cas }),
}));
vi.mock("../../export/studio-export", () => ({ downloadBlob: sqlite.download }));
const address = (namespace: string, key: string) => namespace + "\u0000" + key;
const stored = (scope: string) => sqlite.rows.get(address(STORY_WORKSPACE_NAMESPACE, storageKey(scope)));
const seed = (scope: string, raw: string) => { sqlite.rows.set(address(STORY_WORKSPACE_NAMESPACE, storageKey(scope)), raw); };
const storedDocument = (text: string, revision = 1) => JSON.stringify({ version: 1, revision, document: createStoryWorkspaceDocument(text) });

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

beforeEach(() => {
  localStorage.clear(); sqlite.rows.clear(); sqlite.download.mockReset();
  sqlite.read.mockReset().mockImplementation(async (namespace: string, key: string) => sqlite.rows.get(address(namespace, key)) ?? null);
  sqlite.cas.mockReset().mockImplementation(async (namespace: string, key: string, expected: string | null, next: string | null) => {
    const target = address(namespace, key);
    if ((sqlite.rows.get(target) ?? null) !== expected) return false;
    if (next === null) sqlite.rows.delete(target); else sqlite.rows.set(target, next);
    return true;
  });
});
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

  it("계정과 문서 범위별로 SQLite에 자동 저장하고 다시 열 때 초안을 복원한다", async () => {
    vi.useFakeTimers();
    const view = render(<StudioStoryWorkspace workspaceId="user-a:doc-a" scriptInput="시작" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.change(body(), { target: { value: "사용자 A의 수정" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(JSON.parse(stored("user-a:doc-a") ?? "{}").document.canvasText).toBe("사용자 A의 수정");
    view.rerender(<StudioStoryWorkspace workspaceId="user-b:doc-a" scriptInput="다른 사용자" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(body().value).toBe("다른 사용자");
    view.rerender(<StudioStoryWorkspace workspaceId="user-a:doc-a" scriptInput="외부 새 대본" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(body().value).toBe("사용자 A의 수정");
    expect(localStorage.getItem(storageKey("user-a:doc-a"))).toBeNull();
  });

  it("범위 없는 임시 작업은 브라우저 저장소에 쓰지 않는다", () => {
    vi.useFakeTimers();
    const view = render(<StudioStoryWorkspace scriptInput="임시 원문" />);
    fireEvent.change(body(), { target: { value: "수정" } });
    act(() => { vi.advanceTimersByTime(3000); });
    view.unmount();
    expect(Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key) => key?.startsWith("toonstudio:story-workspace:"))).toEqual([]);
  });

  it("손상된 SQLite 저장본을 자동으로 덮지 않고 복구 시에도 확인된 별도 원본을 남긴다", async () => {
    vi.useFakeTimers();
    seed("user-a:damaged", "{손상된 원본");
    render(<StudioStoryWorkspace workspaceId="user-a:damaged" scriptInput="안전한 현재 본문" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.change(body(), { target: { value: "현재 편집" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(stored("user-a:damaged")).toBe("{손상된 원본");
    expect(screen.getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "손상 원본을 별도 보관하고 현재 문서 저장" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(JSON.parse(stored("user-a:damaged") ?? "{}").document.canvasText).toBe("현재 편집");
    expect(sqlite.rows.get(address(STORY_WORKSPACE_RECOVERY_NAMESPACE, storageKey("user-a:damaged")))).toBe("{손상된 원본");
    expect(localStorage.length).toBe(0);
  });

  it("다른 탭에서 바뀐 저장 내용을 덮어쓰지 않고 백업을 시작한 뒤에만 다시 연다", async () => {
    vi.useFakeTimers();
    const scope = "user-a:shared";
    seed(scope, storedDocument("기존 본문"));
    render(<StudioStoryWorkspace workspaceId={scope} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.change(body(), { target: { value: "이 탭의 편집" } });
    const otherTab = storedDocument("다른 탭의 편집", 2);
    seed(scope, otherTab);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(stored(scope)).toBe(otherTab);
    expect(body().value).toBe("이 탭의 편집");
    expect(screen.getByRole("alert").textContent).toContain("다른 탭");
    expect(screen.queryByRole("button", { name: "손상 원본을 별도 보관하고 현재 문서 저장" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "현재 편집 백업 후 저장본 열기" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(sqlite.download).toHaveBeenCalledWith(expect.any(Blob), "story.toonstory.json");
    expect(body().value).toBe("다른 탭의 편집");
    expect(stored(scope)).toBe(otherTab);
    expect(sqlite.cas).toHaveBeenCalledTimes(1);
  });

  it("이전 localStorage는 자동으로 읽지 않고 명시적 가져오기 후에도 원본을 쓰거나 삭제하지 않는다", async () => {
    const scope = "user-a:legacy-explicit";
    const original = JSON.stringify(createStoryWorkspaceDocument("이전 브라우저 원고"));
    localStorage.setItem(storageKey(scope), original);
    const read = vi.spyOn(Storage.prototype, "getItem");
    const write = vi.spyOn(Storage.prototype, "setItem");
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    render(<StudioStoryWorkspace workspaceId={scope} scriptInput="새 작업" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "지금 저장" })).toHaveProperty("disabled", false));
    expect(body().value).toBe("새 작업");
    expect(read).not.toHaveBeenCalledWith(storageKey(scope));
    fireEvent.click(screen.getByRole("button", { name: "이전 브라우저 데이터 불러오기" }));
    await waitFor(() => expect(body().value).toBe("이전 브라우저 원고"));
    expect(read).toHaveBeenCalledWith(storageKey(scope));
    expect(write).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    await waitFor(() => expect(JSON.parse(stored(scope) ?? "{}").document?.canvasText).toBe("이전 브라우저 원고"));
    expect(localStorage.getItem(storageKey(scope))).toBe(original);
  });

  it("손상된 이전 데이터 가져오기는 현재 원고를 유지하고 원본 다운로드를 남긴다", async () => {
    const scope = "user-a:legacy-damaged";
    localStorage.setItem(storageKey(scope), "{손상된 이전 데이터");
    render(<StudioStoryWorkspace workspaceId={scope} scriptInput="지켜야 하는 현재 원고" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "이전 브라우저 데이터 불러오기" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "이전 브라우저 데이터 불러오기" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("JSON"));
    expect(body().value).toBe("지켜야 하는 현재 원고");
    expect(screen.getByRole("button", { name: "이전 데이터 원본 다운로드" })).toBeTruthy();
    expect(localStorage.getItem(storageKey(scope))).toBe("{손상된 이전 데이터");
    expect(sqlite.cas).not.toHaveBeenCalled();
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
