// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioStoryWorkspace } from "../StudioStoryWorkspace";
import type { TgExportedFilePayload } from "../story-cut-splitter-suite";
import { createStoryWorkspaceDocument, storyWorkspaceStorageKey } from "../story-workspace-document";
import { createStoryStorageFixture } from "../__fixtures__/story-workspace-storage-fixture";
import { STORY_WORKSPACE_NAMESPACE } from "../story-workspace-storage";
import { awaitClosingStoryWrite } from "../story-workspace-close";
import { useApp } from "@/shared/lib/store";

const { encodeDocument, download, acquireDatabase } = vi.hoisted(() => ({ encodeDocument: vi.fn(), download: vi.fn(), acquireDatabase: vi.fn() }));
vi.mock("../story-workspace-storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("../story-workspace-storage")>();
  return { ...original, storyWorkspaceStorage: original.createStoryWorkspaceStorage({ openDatabase: () => acquireDatabase() }) };
});
vi.mock("../story-document-export", () => ({ encodeStoryDocument: encodeDocument }));
vi.mock("../../export/studio-export", () => ({ downloadBlob: download }));
vi.mock("../../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: acquireDatabase }));
let storage = createStoryStorageFixture();
const initialAuth = (() => {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  return { userId, authGeneration, sessionToken };
})();

function deferred<T>() {
  let finish: ((value: T) => void) | undefined;
  let fail: ((reason: Error) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => { finish = resolve; fail = reject; });
  return {
    promise,
    resolve(value: T) { if (!finish) throw new Error("비동기 요청이 준비되지 않았습니다."); finish(value); },
    reject(reason: Error) { if (!fail) throw new Error("비동기 요청이 준비되지 않았습니다."); fail(reason); },
  };
}

function chooseBackup(read: Promise<string>, name = "story.json") {
  const file = new File(["{}"], name, { type: "application/json" });
  Object.defineProperty(file, "text", { value: () => read });
  fireEvent.change(screen.getByLabelText("백업 열기"), { target: { files: [file] } });
}

function backup(text: string) { return JSON.stringify(createStoryWorkspaceDocument(text)); }
function expectBody(text: string) { expect(screen.getByLabelText("스토리 본문")).toHaveProperty("value", text); }
const filePayload: TgExportedFilePayload = {
  fileType: "Txt", fileName: "이전 원고.txt", content: new Uint8Array([65, 66]),
  byteLength: 2, mimeType: "text/plain;charset=utf-8", hasUtf8Bom: false,
};

beforeEach(() => {
  localStorage.clear(); encodeDocument.mockReset(); download.mockReset();
  storage = createStoryStorageFixture();
  acquireDatabase.mockResolvedValue(storage.database);
});
afterEach(async () => {
  cleanup();
  await act(async () => {
    const keys = new Set(storage.database.kvGet.mock.calls
      .filter(([namespace]) => namespace === STORY_WORKSPACE_NAMESPACE).map(([, key]) => key));
    await Promise.all([...keys].map((key) => awaitClosingStoryWrite(key, () => true)));
  });
  useApp.setState(initialAuth);
});

describe("스토리 파일 작업의 문서 수명", () => {
  it("같은 문서라도 인증 세대가 바뀌면 이전 백업 읽기가 새 편집을 바꾸지 않는다", async () => {
    useApp.setState({ userId: "story-file-owner", authGeneration: 1, sessionToken: "synthetic-file-session" });
    const read = deferred<string>();
    render(<StudioStoryWorkspace workspaceId="same-document-auth-file" scriptInput="현재 원고" />);
    chooseBackup(read.promise);
    act(() => { useApp.setState({ authGeneration: 2 }); });
    fireEvent.change(screen.getByLabelText("스토리 본문"), { target: { value: "새 인증에서 입력한 원고" } });
    await act(async () => { read.resolve(backup("이전 인증의 백업")); });
    expectBody("새 인증에서 입력한 원고");
  });

  it("같은 문서의 인증이 바뀌면 생성 요청을 취소하고 늦은 응답을 표시하지 않는다", async () => {
    useApp.setState({ userId: "story-generation-owner", authGeneration: 1, sessionToken: "synthetic-generation-session" });
    const response = deferred<string>(); let signal: AbortSignal | undefined;
    const generate = vi.fn((request: { signal: AbortSignal }) => { signal = request.signal; return response.promise; });
    render(<StudioStoryWorkspace workspaceId="same-document-auth-generation" scriptInput="작성 중인 원고" onGenerateStory={generate} />);
    fireEvent.click(screen.getByText("이야기 설정과 생성 요청"));
    fireEvent.change(screen.getByLabelText("생성 요청"), { target: { value: "다음 장면" } });
    fireEvent.click(screen.getByRole("button", { name: "AI 스토리 생성" }));
    expect(generate).toHaveBeenCalledOnce();
    act(() => { useApp.setState({ authGeneration: 2 }); });
    expect(signal?.aborted).toBe(true);
    fireEvent.change(screen.getByLabelText("스토리 본문"), { target: { value: "새 인증의 현재 본문" } });
    await act(async () => { response.resolve("이전 인증의 늦은 응답"); });
    expectBody("새 인증의 현재 본문"); expect(screen.queryByLabelText("생성 결과 검토")).toBeNull();
  });

  it("여러 백업을 선택하면 가장 최근 선택만 반영한다", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    render(<StudioStoryWorkspace scriptInput="현재 원고" />);
    chooseBackup(first.promise, "first.json");
    chooseBackup(second.promise, "second.json");
    await act(async () => { second.resolve(backup("마지막 선택")); });
    expectBody("마지막 선택");
    await act(async () => { first.resolve(backup("늦게 끝난 이전 선택")); });
    expectBody("마지막 선택");
  });

  it.each([
    ["스토리 본문", "읽는 동안 수정한 원고"],
    ["작품 제목", "읽는 동안 수정한 제목"],
    ["작품 형식", "novel"],
  ])("백업을 읽는 동안 %s을 바꾸면 편집을 보존한다", async (label, value) => {
    const read = deferred<string>();
    render(<StudioStoryWorkspace scriptInput="현재 원고" />);
    chooseBackup(read.promise);
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    await act(async () => { read.resolve(backup("백업 원고")); });
    expect(screen.getByLabelText(label)).toHaveProperty("value", value);
    expectBody(label === "스토리 본문" ? value : "현재 원고");
    expect(screen.getByRole("alert").textContent).toContain("백업을 다시 선택");
  });

  it("문서 전환 뒤 끝난 백업 읽기는 새 문서를 변경하지 않는다", async () => {
    const read = deferred<string>();
    const view = render(<StudioStoryWorkspace workspaceId="user-a:doc-a" scriptInput="이전 문서" />);
    chooseBackup(read.promise);
    view.rerender(<StudioStoryWorkspace workspaceId="user-b:doc-b" scriptInput="현재 문서" />);
    await act(async () => { read.resolve(backup("이전 문서의 백업")); });
    expectBody("현재 문서");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("문서를 바꾼 뒤 인코딩이 끝나도 이전 원고를 다운로드하지 않는다", async () => {
    const encoding = deferred<TgExportedFilePayload>();
    encodeDocument.mockReturnValue(encoding.promise);
    const view = render(<StudioStoryWorkspace workspaceId="user-a:doc-a" scriptInput="이전 문서" />);
    fireEvent.click(screen.getByRole("button", { name: "본문 다운로드" }));
    await waitFor(() => expect(encodeDocument).toHaveBeenCalledOnce());
    view.rerender(<StudioStoryWorkspace workspaceId="user-b:doc-b" scriptInput="현재 문서" />);
    await act(async () => { encoding.resolve(filePayload); });
    expect(download).not.toHaveBeenCalled();
    expectBody("현재 문서");
  });

  it("같은 ID의 이전 초안을 복원한 뒤 끝난 인코딩은 다운로드하지 않는다", async () => {
    const scope = "user-a:restored-export";
    const key = storyWorkspaceStorageKey(scope); if (!key) throw new Error("복원 저장 범위가 없습니다.");
    const original = createStoryWorkspaceDocument("내보내기 시작 원고");
    storage.seed(scope, original);
    const encoding = deferred<TgExportedFilePayload>(); encodeDocument.mockReturnValue(encoding.promise);
    render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expectBody(original.canvasText));
    fireEvent.click(screen.getByRole("button", { name: "본문 다운로드" }));
    await waitFor(() => expect(encodeDocument).toHaveBeenCalledOnce());
    localStorage.setItem(key, JSON.stringify({ ...original, canvasText: "선택해 복원한 원고" }));
    fireEvent.click(screen.getByRole("button", { name: "이전 브라우저 초안 가져오기" }));
    await waitFor(() => expectBody("선택해 복원한 원고"));
    await act(async () => { encoding.resolve(filePayload); });
    expect(download).not.toHaveBeenCalled();
    expect(screen.queryByText("이전 원고.txt 다운로드를 시작했습니다.")).toBeNull();
    expectBody("선택해 복원한 원고");
  });

  it("현재 문서의 파일 인코딩이 끝나면 실제 다운로드를 요청한다", async () => {
    encodeDocument.mockResolvedValue(filePayload);
    render(<StudioStoryWorkspace scriptInput="현재 원고" />);
    fireEvent.click(screen.getByRole("button", { name: "본문 다운로드" }));
    await waitFor(() => expect(download).toHaveBeenCalledOnce());
    expect(download).toHaveBeenCalledWith(expect.any(Blob), filePayload.fileName);
    expect(screen.getByText("이전 원고.txt 다운로드를 시작했습니다.")).toBeTruthy();
  });

  it("비동기 스토리보드 전달 중 중복 요청을 막고 거절을 표시한다", async () => {
    const response = deferred<boolean>();
    const transfer = vi.fn(() => response.promise);
    render(<StudioStoryWorkspace scriptInput="현재 원고" onOpenScenes={transfer} />);
    const button = screen.getByRole("button", { name: "스토리보드 컷 만들기" });
    fireEvent.click(button);
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.click(button);
    expect(transfer).toHaveBeenCalledOnce();
    await act(async () => { response.reject(new Error("장면을 열 수 없습니다.")); });
    expect(screen.getByRole("alert").textContent).toContain("장면을 열 수 없습니다");
    expectBody("현재 원고");
    expect(button.hasAttribute("disabled")).toBe(false);
  });

  it("문서를 바꾼 뒤 온 전달 결과를 새 작업 화면에 표시하지 않는다", async () => {
    const response = deferred<boolean>();
    const transfer = vi.fn(() => response.promise);
    const view = render(<StudioStoryWorkspace workspaceId="a" scriptInput="이전 문서" onOpenScenes={transfer} />);
    fireEvent.click(screen.getByRole("button", { name: "스토리보드 컷 만들기" }));
    view.rerender(<StudioStoryWorkspace workspaceId="b" scriptInput="현재 문서" onOpenScenes={transfer} />);
    await act(async () => { response.resolve(false); });
    expect(screen.queryByRole("alert")).toBeNull();
    expectBody("현재 문서");
    expect(screen.getByRole("button", { name: "스토리보드 컷 만들기" }).hasAttribute("disabled")).toBe(false);
  });

  it("같은 ID의 이전 초안을 복원한 뒤 늦게 온 AI 응답을 새 본문에 저장하지 않는다", async () => {
    const response = deferred<string>();
    let signal: AbortSignal | undefined;
    const generate = vi.fn((request: { signal: AbortSignal }) => { signal = request.signal; return response.promise; });
    const key = storyWorkspaceStorageKey("user-a:restored");
    if (!key) throw new Error("복원 저장 범위가 없습니다.");
    const original = createStoryWorkspaceDocument("작성 중인 원고");
    storage.seed("user-a:restored", original);
    render(<StudioStoryWorkspace workspaceId="user-a:restored" scriptInput="작성 중인 원고" onGenerateStory={generate} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByText("이야기 설정과 생성 요청"));
    fireEvent.change(screen.getByLabelText("생성 요청"), { target: { value: "이전 문서의 다음 부분" } });
    fireEvent.click(screen.getByRole("button", { name: "AI 스토리 생성" }));
    expect(generate).toHaveBeenCalledOnce();
    localStorage.setItem(key, JSON.stringify({ ...original, canvasText: "복원한 문서" }));
    fireEvent.click(screen.getByRole("button", { name: "이전 브라우저 초안 가져오기" }));
    await waitFor(() => expectBody("복원한 문서"));
    expect(signal?.aborted).toBe(true);
    await act(async () => { response.resolve("이전 문서의 늦은 응답"); });
    expect(screen.queryByLabelText("생성 결과 검토")).toBeNull();
    expect(screen.queryByText("이전 문서의 늦은 응답")).toBeNull();
    expectBody("복원한 문서");
  });
});
