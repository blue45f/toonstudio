// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioStoryWorkspace, type StoryGenerationRequest } from "../StudioStoryWorkspace";
import { createStoryWorkspaceDocument, storyWorkspaceStorageKey } from "../story-workspace-document";
import { createStoryStorageFixture } from "../__fixtures__/story-workspace-storage-fixture";
import { STORY_WORKSPACE_NAMESPACE } from "../story-workspace-storage";
import { awaitClosingStoryWrite } from "../story-workspace-close";

const { acquireDatabase, download } = vi.hoisted(() => ({ acquireDatabase: vi.fn(), download: vi.fn() }));
vi.mock("../../export/studio-export", () => ({ downloadBlob: download }));
vi.mock("../story-workspace-storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("../story-workspace-storage")>();
  return { ...original, storyWorkspaceStorage: original.createStoryWorkspaceStorage({ openDatabase: () => acquireDatabase() }) };
});
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: acquireDatabase, retryFailedStudioLocalDatabaseOpen: async () => false,
}));
let storage = createStoryStorageFixture();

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

beforeEach(() => { localStorage.clear(); storage = createStoryStorageFixture(); acquireDatabase.mockResolvedValue(storage.database); download.mockReset(); });
afterEach(async () => {
  cleanup();
  await act(async () => {
    const keys = new Set(storage.database.kvGet.mock.calls
      .filter(([namespace]) => namespace === STORY_WORKSPACE_NAMESPACE).map(([, key]) => key));
    await Promise.all([...keys].map((key) => awaitClosingStoryWrite(key, () => true)));
  });
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("스토리 작성 작업", () => {
  it("캔버스를 포함한 스토리 선택 필드는 레이블이 연결된 네이티브 셀렉트를 유지한다", () => {
    render(<StudioStoryWorkspace />);
    for (const name of ["작품 형식", "현재 캔버스", "제작 방식 공개", "게시 범위", "본문 글꼴", "내보내기 형식"]) {
      const field = screen.getByRole("combobox", { name });
      expect(field).toBeInstanceOf(HTMLSelectElement);
      expect(field.hasAttribute("data-select-native")).toBe(true);
    }
  });

  it("이야기 설정에서 추가한 장르와 등장인물도 이름이 있는 네이티브 선택 필드를 사용한다", () => {
    render(<StudioStoryWorkspace />);
    fireEvent.click(screen.getByText("이야기 설정과 생성 요청"));
    const settings = within(screen.getByTestId("story-generation-settings"));
    for (const [label, value] of [["장르 및 분위기", "현대 액션"], ["등장인물 설정", "조력자"]] as const) {
      fireEvent.click(settings.getByRole("button", { name: `+ ${label}` }));
      const field = settings.getByRole("combobox", { name: `${label} 유형` });
      expect(field).toBeInstanceOf(HTMLSelectElement);
      expect(field.hasAttribute("data-select-native")).toBe(true);
      fireEvent.change(field, { target: { value } });
      expect(field).toHaveProperty("value", value);
    }
  });

  it("편집한 컷을 3D로 넘길 때 연출 숫자만 링크에 넣고 본문이 바뀌면 링크를 숨긴다", () => {
    render(<StudioStoryWorkspace scriptInput={"비공개 지문.\n-----\n두 번째 지문."} />);
    const link = screen.getByRole("link", { name: /3D에서 컷 연출/ });
    expect(link.getAttribute("href")).toMatch(/^\/studio\/bg3d#story-cues-v1=\d{18}$/u);
    expect(link.getAttribute("rel")).toContain("noopener");
    fireEvent.change(body(), { target: { value: "컷 편집 이후 원고 변경" } });
    expect(screen.queryByRole("link", { name: /3D에서 컷 연출/ })).toBeNull();
  });

  it("복원본 기록 뒤 확인 읽기만 실패해도 재시도가 이전 화면 원고로 덮어쓰지 않는다", async () => {
    const scope = "user-a:unverified-replacement"; const key = storageKey(scope);
    const previous = createStoryWorkspaceDocument("처음 열었던 원고");
    const restored = { ...previous, canvasText: "선택해 복원한 원고" };
    storage.seed(scope, previous); localStorage.setItem(key, JSON.stringify(restored));
    render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(body().value).toBe(previous.canvasText));
    const commit = storage.database.kvCompareAndSet.getMockImplementation();
    if (!commit) throw new Error("저장 fixture를 사용할 수 없습니다.");
    storage.database.kvCompareAndSet.mockImplementation(async (...args) => {
      const saved = await commit(...args);
      if (args[0] === STORY_WORKSPACE_NAMESPACE && saved) {
        storage.database.kvGet.mockRejectedValueOnce(new Error("복원본 확인 읽기 실패"));
      }
      return saved;
    });
    fireEvent.click(screen.getByRole("button", { name: "이전 브라우저 초안 가져오기" }));
    await screen.findByText("복원본 확인 읽기 실패");
    const recorded = storage.read(STORY_WORKSPACE_NAMESPACE, key);
    expect(JSON.parse(recorded ?? "{}").document.canvasText).toBe(restored.canvasText);
    expect(body().value).toBe(previous.canvasText);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "저장소 다시 확인" })); });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("두 원본"));
    expect(body().value).toBe(previous.canvasText);
    expect(storage.read(STORY_WORKSPACE_NAMESPACE, key)).toBe(recorded);
    expect(storage.database.kvCompareAndSet.mock.calls.filter(([namespace]) => namespace === STORY_WORKSPACE_NAMESPACE)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "현재 편집 백업 후 저장본 열기" }));
    await waitFor(() => expect(body().value).toBe(restored.canvasText));
    expect(storage.read(STORY_WORKSPACE_NAMESPACE, key)).toBe(recorded);
  });

  it("충돌한 현재 편집을 실제 백업하고 복구 목록에도 보존한 뒤 저장본을 연다", async () => {
    const scope = "user-a:backup-before-reload"; const key = storageKey(scope);
    const original = createStoryWorkspaceDocument("기존 저장 원고"); storage.seed(scope, original);
    render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(body().value).toBe("기존 저장 원고"));
    fireEvent.change(body(), { target: { value: "현재 탭의 보존할 편집" } });
    storage.seed(scope, { ...original, canvasText: "다른 탭의 확정 원고" }, 2);
    const other = storage.read(STORY_WORKSPACE_NAMESPACE, key);
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "현재 편집 백업 후 저장본 열기" }));
    await waitFor(() => expect(body().value).toBe("다른 탭의 확정 원고"));
    expect(download).toHaveBeenCalledWith(expect.any(Blob), "story.toonstory.json");
    expect(storage.read(STORY_WORKSPACE_NAMESPACE, key)).toBe(other);
    const snapshot = await storage.store.read(key);
    expect((await storage.store.listRecovery(snapshot.receipt)).entries.some((entry) => entry.document?.canvasText === "현재 탭의 보존할 편집")).toBe(true);
  });

  it("이전 브라우저 원고는 명시적으로만 읽고 가져온 뒤에도 원본을 변경하거나 삭제하지 않는다", async () => {
    const scope = "user-a:legacy-explicit"; const key = storageKey(scope);
    const original = JSON.stringify(createStoryWorkspaceDocument("이전 브라우저 원고")); localStorage.setItem(key, original);
    const read = vi.spyOn(Storage.prototype, "getItem");
    const write = vi.spyOn(Storage.prototype, "setItem"); const remove = vi.spyOn(Storage.prototype, "removeItem");
    render(<StudioStoryWorkspace workspaceId={scope} scriptInput="새 작업" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "지금 저장" })).toHaveProperty("disabled", false));
    expect(body().value).toBe("새 작업"); expect(read).not.toHaveBeenCalledWith(key);
    fireEvent.click(screen.getByRole("button", { name: "이전 브라우저 초안 가져오기" }));
    await waitFor(() => expect(body().value).toBe("이전 브라우저 원고"));
    expect(read).toHaveBeenCalledWith(key); expect(write).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe(original);
  });

  it("손상된 이전 초안은 현재 본문을 바꾸지 않고 복구 목록에서 원문을 내려받게 한다", async () => {
    const scope = "user-a:legacy-damaged"; const key = storageKey(scope); const original = "{손상된 이전 데이터";
    localStorage.setItem(key, original);
    render(<StudioStoryWorkspace workspaceId={scope} scriptInput="지켜야 하는 현재 원고" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "이전 브라우저 초안 가져오기" })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: "이전 브라우저 초안 가져오기" }));
    await screen.findByRole("alert"); expect(body().value).toBe("지켜야 하는 현재 원고");
    fireEvent.click(screen.getByRole("button", { name: "보존한 스토리 보기" }));
    const rawNotice = await screen.findByText("해석할 수 없는 원본입니다. 원문을 내려받을 수 있습니다.");
    const entry = rawNotice.closest("details"); if (!entry) throw new Error("손상 원본의 복구 항목이 없습니다.");
    entry.open = true;
    fireEvent.click(within(entry).getByRole("button", { name: "복구 원본 다운로드" }));
    await waitFor(() => expect(download).toHaveBeenCalledWith(expect.any(Blob), "story-recovery.txt"));
    expect(localStorage.getItem(key)).toBe(original); expect(storage.read(STORY_WORKSPACE_NAMESPACE, key)).toBeNull();
    expect(storage.database.kvCompareAndSet.mock.calls.filter(([namespace]) => namespace === STORY_WORKSPACE_NAMESPACE)).toHaveLength(0);
  });

  it("본문을 먼저 보여 주고 집중 모드와 Esc로 돌아와도 원문, 커서와 도구 상태를 유지한다", () => {
    render(<StudioStoryWorkspace scriptInput="첫 문단입니다." />);
    const body = screen.getByLabelText<HTMLTextAreaElement>("스토리 본문");
    const mode = screen.getByRole("button", { name: "집중 모드" });
    const release = screen.getByTestId<HTMLDetailsElement>("story-release");
    expect(body.compareDocumentPosition(release) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(release.open).toBe(false);
    expect(screen.getByTestId<HTMLDetailsElement>("story-files").open).toBe(false);
    fireEvent.click(screen.getByText("표지와 게시"));
    body.setSelectionRange(2, 4);
    fireEvent.click(mode);
    expect(document.activeElement).toBe(body);
    expect(body.selectionStart).toBe(2);
    expect(body.selectionEnd).toBe(4);
    expect(mode.getAttribute("aria-pressed")).toBe("true");
    expect(release.closest("[hidden]")).not.toBeNull();
    fireEvent.change(body, { target: { value: "고쳐 쓴 첫 문단입니다." } });
    fireEvent.keyDown(body, { key: "Escape", isComposing: true });
    expect(mode.getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(body, { key: "Escape" });
    expect(mode.getAttribute("aria-pressed")).toBe("false");
    expect(release.closest("[hidden]")).toBeNull();
    expect(release.open).toBe(true);
    expect(body.value).toBe("고쳐 쓴 첫 문단입니다.");
  });

  it("본문 문장 다듬기는 펼쳤을 때만 찾고, 적용하면 본문만 바꾸고 편집한 컷은 남긴다", async () => {
    render(<StudioStoryWorkspace scriptInput={"문이 저절로 열려졌다.\n-----\n“다시 또 왔구나.”"} />);
    fireEvent.change(screen.getAllByLabelText(/컷 지문 편집/u)[0]!, { target: { value: "직접 고친 컷" } });
    const section = screen.getByTestId("story-polish") as HTMLDetailsElement;
    expect(within(section).queryByRole("listitem")).toBeNull();
    section.open = true;
    fireEvent(section, new Event("toggle"));
    fireEvent.click(await within(section).findByRole("button", { name: "적용" }));
    expect(body().value).toBe("문이 저절로 열렸다.\n-----\n“다시 또 왔구나.”");
    expect(textarea("C#1 컷 지문 편집").value).toBe("직접 고친 컷");
    fireEvent.click(within(section).getByRole("button", { name: "방금 고친 것 되돌리기" }));
    expect(body().value).toBe("문이 저절로 열려졌다.\n-----\n“다시 또 왔구나.”");
  });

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

  it("계정과 문서 범위별로 자동 저장하고 다시 열 때 초안을 복원한다", async () => {
    const view = render(<StudioStoryWorkspace workspaceId="user-a:doc-a" scriptInput="시작" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(false));
    vi.useFakeTimers();
    fireEvent.change(body(), { target: { value: "사용자 A의 수정" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(JSON.parse(storage.read(STORY_WORKSPACE_NAMESPACE, storageKey("user-a:doc-a")) ?? "{}").document.canvasText).toBe("사용자 A의 수정");
    expect(localStorage.getItem(storageKey("user-a:doc-a"))).toBeNull();
    vi.useRealTimers();
    view.rerender(<StudioStoryWorkspace workspaceId="user-b:doc-a" scriptInput="다른 사용자" />);
    expect(body().value).toBe("다른 사용자");
    view.rerender(<StudioStoryWorkspace workspaceId="user-a:doc-a" scriptInput="외부 새 대본" />);
    await waitFor(() => expect(body().value).toBe("사용자 A의 수정"));
  });

  it("SQLite에서 연 본문 revision이 상한이면 원문과 저장본을 바꾸지 않는다", async () => {
    const scope = "user-a:body-revision-limit";
    const original = { ...createStoryWorkspaceDocument("상한에 도달한 원문"), bodyRevision: Number.MAX_SAFE_INTEGER };
    storage.seed(scope, original);
    const stored = storage.read(STORY_WORKSPACE_NAMESPACE, storageKey(scope));
    render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(body().value).toBe(original.canvasText));
    fireEvent.change(body(), { target: { value: "허용하지 않을 새 본문" } });
    expect(body().value).toBe(original.canvasText);
    expect(screen.getByRole("alert").textContent).toContain("본문 버전 한도");
    expect(storage.database.kvCompareAndSet).not.toHaveBeenCalled();
    expect(storage.read(STORY_WORKSPACE_NAMESPACE, storageKey(scope))).toBe(stored);
  });

  it("범위 없는 임시 작업은 브라우저 저장소에 쓰지 않는다", () => {
    vi.useFakeTimers();
    const view = render(<StudioStoryWorkspace scriptInput="임시 원문" />);
    fireEvent.change(body(), { target: { value: "수정" } });
    act(() => { vi.advanceTimersByTime(3000); });
    view.unmount();
    expect(storage.database.kvCompareAndSet).not.toHaveBeenCalled();
    expect(Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key) => key?.startsWith("toonstudio:story-workspace:"))).toEqual([]);
  });

  it("자동 저장 대기 중 화면을 닫고 즉시 다시 열어도 마지막 편집을 복원한다", async () => {
    const scope = "user-a:close-before-autosave";
    storage.seed(scope, createStoryWorkspaceDocument("닫기 전 저장본"));
    const view = render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(body().value).toBe("닫기 전 저장본"));
    fireEvent.change(body(), { target: { value: "닫기 직전 마지막 편집" } });
    view.unmount();
    render(<StudioStoryWorkspace workspaceId={scope} scriptInput="새 초기 화면" />);
    await waitFor(() => expect(body().value).toBe("닫기 직전 마지막 편집"));
    expect(JSON.parse(storage.read(STORY_WORKSPACE_NAMESPACE, storageKey(scope)) ?? "{}").document.canvasText).toBe("닫기 직전 마지막 편집");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("StrictMode의 최초 cleanup은 수정하지 않은 초기 대본을 저장본과 충돌시키지 않는다", async () => {
    const scope = "user-a:strict-mode-loading";
    storage.seed(scope, createStoryWorkspaceDocument("실제 저장한 원고"));
    render(<StrictMode><StudioStoryWorkspace workspaceId={scope} scriptInput="수정하지 않은 초기 대본" /></StrictMode>);
    await waitFor(() => expect(body().value).toBe("실제 저장한 원고"));
    expect(storage.database.kvCompareAndSet).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(false);
  });

  it("충돌한 화면을 닫고 다시 열어도 현재 편집과 다른 탭의 저장본을 함께 유지한다", async () => {
    const scope = "user-a:conflict-close";
    const key = storageKey(scope);
    storage.seed(scope, createStoryWorkspaceDocument("처음 저장본"));
    const view = render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(body().value).toBe("처음 저장본"));
    fireEvent.change(body(), { target: { value: "이 화면의 미저장 편집" } });
    storage.seed(scope, createStoryWorkspaceDocument("다른 탭의 확정 원고"), 2);
    const remote = storage.read(STORY_WORKSPACE_NAMESPACE, key);
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("다른 탭"));
    view.unmount();
    render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(body().value).toBe("이 화면의 미저장 편집"));
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(true);
    expect(storage.read(STORY_WORKSPACE_NAMESPACE, key)).toBe(remote);
    const snapshot = await storage.store.read(key);
    const recovery = await storage.store.listRecovery(snapshot.receipt);
    expect(recovery.entries.some((entry) => entry.document?.canvasText === "이 화면의 미저장 편집")).toBe(true);
  });

  it("닫기 실패 원고를 명시 복구한 뒤 다시 저장하면 재개 때 가장 최근 확정 원고를 연다", async () => {
    const scope = "user-a:resolved-close";
    const key = storageKey(scope);
    storage.seed(scope, createStoryWorkspaceDocument("이전 저장본"));
    const first = render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(body().value).toBe("이전 저장본"));
    fireEvent.change(body(), { target: { value: "닫기에서 실패할 편집" } });
    storage.database.kvCompareAndSet.mockRejectedValueOnce(new Error("close quota"));
    first.unmount();
    const reopened = render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(body().value).toBe("닫기에서 실패할 편집"));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "기존 원본을 별도 보존하고 현재 문서 저장" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(false));
    fireEvent.change(body(), { target: { value: "복구 후 최종 확정 원고" } });
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    await waitFor(() => expect(screen.getByText("이 브라우저에 저장됨")).toBeTruthy());
    reopened.unmount();
    render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(body().value).toBe("복구 후 최종 확정 원고"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await awaitClosingStoryWrite(key, () => true)).toBeNull();
    const snapshot = await storage.store.read(key);
    const recovery = await storage.store.listRecovery(snapshot.receipt);
    expect(recovery.entries.some((entry) => entry.document?.canvasText === "닫기에서 실패할 편집")).toBe(true);
  });

  it("손상된 저장본을 자동으로 덮지 않고 복구 시에도 별도 원본을 남긴다", async () => {
    const key = storageKey("user-a:damaged");
    storage.write(STORY_WORKSPACE_NAMESPACE, key, "{손상된 원본");
    render(<StudioStoryWorkspace workspaceId="user-a:damaged" scriptInput="안전한 현재 본문" />);
    await screen.findByRole("alert");
    vi.useFakeTimers();
    fireEvent.change(body(), { target: { value: "현재 편집" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(storage.read(STORY_WORKSPACE_NAMESPACE, key)).toBe("{손상된 원본");
    expect(screen.getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(true);
    vi.useRealTimers();
    fireEvent.click(screen.getByRole("button", { name: "기존 원본을 별도 보존하고 현재 문서 저장" }));
    await waitFor(() => expect(JSON.parse(storage.read(STORY_WORKSPACE_NAMESPACE, key) ?? "{}").document?.canvasText).toBe("현재 편집"));
    const snapshot = await storage.store.read(key);
    expect((await storage.store.listRecovery(snapshot.receipt)).entries.some((entry) => entry.raw === "{손상된 원본")).toBe(true);
  });

  it("다른 탭에서 바뀐 저장 내용을 덮어쓰지 않고 재확인만으로 쓰기를 허용하지 않는다", async () => {
    const scope = "user-a:shared";
    const key = storageKey(scope);
    const original = createStoryWorkspaceDocument("기존 본문");
    storage.seed(scope, original);
    render(<StudioStoryWorkspace workspaceId={scope} />);
    await waitFor(() => expect(body().value).toBe("기존 본문"));
    vi.useFakeTimers();
    fireEvent.change(body(), { target: { value: "이 탭의 편집" } });
    storage.seed(scope, { ...original, canvasText: "다른 탭의 편집" }, 2);
    const otherTab = storage.read(STORY_WORKSPACE_NAMESPACE, key);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(storage.read(STORY_WORKSPACE_NAMESPACE, key)).toBe(otherTab);
    expect(body().value).toBe("이 탭의 편집");
    expect(screen.getByRole("alert").textContent).toContain("다른 탭");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "저장소 다시 확인" })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
    expect(storage.read(STORY_WORKSPACE_NAMESPACE, key)).toBe(otherTab);
    expect(screen.getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(true);
  });

  it("기존 스토리를 읽는 동안 편집하면 두 원본 중 하나를 자동 선택하지 않는다", async () => {
    const scope = "user-a:pending"; const key = storageKey(scope);
    storage.seed(scope, createStoryWorkspaceDocument("이전에 저장한 원고"));
    let finish: (() => void) | undefined;
    storage.database.kvGet.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(storage.read(STORY_WORKSPACE_NAMESPACE, key)); }));
    render(<StudioStoryWorkspace workspaceId={scope} scriptInput="처음 화면" />);
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    fireEvent.change(body(), { target: { value: "읽는 동안 편집" } });
    await act(async () => { finish?.(); });
    expect(body().value).toBe("읽는 동안 편집");
    expect(screen.getByRole("button", { name: "지금 저장" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("두 원본");
    expect(storage.database.kvCompareAndSet).not.toHaveBeenCalled();
  });

  it("명시한 이전 초안을 가져오고 복구 목록에서 보존한 현재 원고를 다시 복원한다", async () => {
    const scope = "user-a:legacy"; const key = storageKey(scope);
    const raw = JSON.stringify(createStoryWorkspaceDocument("이전 브라우저 원고"));
    localStorage.setItem(key, raw);
    render(<StudioStoryWorkspace workspaceId={scope} scriptInput="현재 메모리 원고" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "이전 브라우저 초안 가져오기" }).hasAttribute("disabled")).toBe(false));
    expect(body().value).toBe("현재 메모리 원고");
    fireEvent.click(screen.getByRole("button", { name: "이전 브라우저 초안 가져오기" }));
    await waitFor(() => expect(body().value).toBe("이전 브라우저 원고"));
    expect(localStorage.getItem(key)).toBe(raw);
    fireEvent.click(screen.getByRole("button", { name: "보존한 스토리 보기" }));
    await screen.findByText("현재 메모리 원고");
    const original = screen.getByText("현재 메모리 원고").closest("details");
    if (!original) throw new Error("현재 원고의 복구 항목이 없습니다.");
    original.open = true;
    fireEvent.click(within(original).getByRole("button", { name: "현재 원고를 보존하고 이 원본 복원" }));
    await waitFor(() => expect(body().value).toBe("현재 메모리 원고"));
    fireEvent.change(body(), { target: { value: "복원 후 계속 편집" } });
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    await waitFor(() => expect(JSON.parse(storage.read(STORY_WORKSPACE_NAMESPACE, key) ?? "{}").document?.canvasText).toBe("복원 후 계속 편집"));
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
