// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioStoryWorkspace } from "../StudioStoryWorkspace";
import { createStoryStorageFixture, storyTestKey } from "../__fixtures__/story-workspace-storage-fixture";
import { awaitClosingStoryWrite } from "../story-workspace-close";
import { createStoryWorkspaceDocument, storyServerWorkspaceId, type StoryWorkspaceDocument } from "../story-workspace-document";
import { STORY_WORKSPACE_NAMESPACE } from "../story-workspace-storage";
import { deferredStoryResult, storyPublicationFixture, storyReleaseFixture, storyWorkFixture } from "./story-workspace-test-fixtures";

import type { WorkDetail } from "@/platform/creator-client";
import { useApp } from "@/shared/lib/store";

const api = vi.hoisted(() => ({ createWork: vi.fn(), updateWork: vi.fn(), getWork: vi.fn(), createWorkRelease: vi.fn() }));
const publicationApi = vi.hoisted(() => ({ publishWorkRelease: vi.fn(), unpublishWork: vi.fn() }));
const { acquireDatabase, retryDatabase } = vi.hoisted(() => ({ acquireDatabase: vi.fn(), retryDatabase: vi.fn() }));
vi.mock("@/platform/creator-client", () => api);
vi.mock("@/platform/creator-self-publishing-client", () => publicationApi);
vi.mock("../story-workspace-storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("../story-workspace-storage")>();
  return { ...original, storyWorkspaceStorage: original.createStoryWorkspaceStorage({ openDatabase: () => acquireDatabase() }) };
});
vi.mock("../../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: acquireDatabase, retryFailedStudioLocalDatabaseOpen: retryDatabase,
}));

let storage = createStoryStorageFixture();
const unblockWrites = new Set<() => void>();
let restoreAuth: (() => void) | null = null;
beforeEach(() => {
  localStorage.clear(); vi.resetAllMocks();
  storage = createStoryStorageFixture(); acquireDatabase.mockResolvedValue(storage.database); retryDatabase.mockResolvedValue(false);
  api.createWork.mockResolvedValue(storyWorkFixture());
  api.getWork.mockResolvedValue(storyWorkFixture());
  api.updateWork.mockResolvedValue(storyWorkFixture({ revision: 2 }));
  api.createWorkRelease.mockResolvedValue(storyReleaseFixture());
  publicationApi.publishWorkRelease.mockResolvedValue(storyPublicationFixture());
  publicationApi.unpublishWork.mockResolvedValue(storyPublicationFixture({ state: "unpublished" }));
});
afterEach(async () => {
  for (const unblock of unblockWrites) unblock();
  unblockWrites.clear();
  cleanup();
  await act(async () => {
    const keys = new Set(storage.database.kvGet.mock.calls
      .filter(([namespace]) => namespace === STORY_WORKSPACE_NAMESPACE).map(([, key]) => key));
    await Promise.all([...keys].map((key) => awaitClosingStoryWrite(key, () => true)));
  });
  act(() => { restoreAuth?.(); });
  restoreAuth = null;
});

function expectBody(value: string) { expect(screen.getByLabelText("스토리 본문")).toHaveProperty("value", value); }
function saveButton() { return screen.getByRole("button", { name: "서버에 초안 저장" }); }
function openConversation() { fireEvent.click(screen.getByText("이야기 설정과 생성 요청")); }
function privateStory(body: string): StoryWorkspaceDocument {
  return {
    ...createStoryWorkspaceDocument(body), title: "브라우저 원고", bodyRevision: 1, prompt: "보관할 개인 질문",
    conversation: [{ id: "private-turn", intent: "question", prompt: "보관할 개인 질문", response: "개인 기록에만 남길 답변",
      basisRevision: 0, createdAt: "2026-12-10T00:00:00.000Z" }],
    revisions: [{ id: "private-revision", body: "보관한 이전 본문", reason: "manual", createdAt: "2026-12-10T00:00:00.000Z" }],
  };
}
function chooseBackup(document: StoryWorkspaceDocument) {
  const file = new File(["{}"], "replacement.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => JSON.stringify(document) });
  fireEvent.change(screen.getByLabelText("백업 열기"), { target: { files: [file] } });
}
function pauseTargetWrite(key: string) {
  const gate = deferredStoryResult<void>();
  const compareAndSet = storage.database.kvCompareAndSet.getMockImplementation();
  if (!compareAndSet) throw new Error("SQLite CAS 구현이 없습니다.");
  let started = false;
  storage.database.kvCompareAndSet.mockImplementation(async (...args) => {
    if (!started && args[0] === STORY_WORKSPACE_NAMESPACE && args[1] === key) {
      started = true;
      await gate.promise;
    }
    return compareAndSet(...args);
  });
  const release = () => { gate.resolve(undefined); };
  unblockWrites.add(release);
  return { started: () => started, release };
}

describe("스토리 서버 작업과 SQLite 보존의 연결", () => {
  it("SQLite 최초 읽기가 끝난 뒤 서버를 확인하고 기존 본문·대화·버전을 보존한다", async () => {
    const scope = "publication-initial-read";
    const key = storyTestKey(scope);
    const local: StoryWorkspaceDocument = { ...privateStory("로컬에서 이어 쓴 본문"),
      cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 } };
    storage.seed(scope, local);
    const reading = deferredStoryResult<string | null>();
    storage.database.kvGet.mockImplementationOnce(() => reading.promise);
    const changed = vi.fn();
    render(<StudioStoryWorkspace workspaceId={scope} actorId="user-a" workId="work-a" onTextChange={changed} />);
    await waitFor(() => expect(storage.database.kvGet).toHaveBeenCalledOnce());
    expect(api.getWork).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("스토리 본문")).toBeNull();
    await act(async () => { reading.resolve(storage.read(STORY_WORKSPACE_NAMESPACE, key)); });
    await waitFor(() => expectBody(local.canvasText));
    expect(api.getWork).toHaveBeenCalledOnce();
    expect(changed).not.toHaveBeenCalledWith("서버 본문");
    openConversation();
    expect(screen.getByLabelText("생성 요청")).toHaveProperty("value", local.prompt);
    expect(screen.getByText("질문·수정 대화 1개")).toBeTruthy();
    expect(screen.getByText("개인 기록에만 남길 답변")).toBeTruthy();
    expect(screen.getByText(/^1번 본문 ·/u)).toBeTruthy();
    const snapshot = await storage.store.read(key);
    expect(snapshot.document).toMatchObject({
      canvasText: local.canvasText, conversation: local.conversation, revisions: local.revisions, cloudBinding: local.cloudBinding,
    });
  });

  it.each(["work", "remix"] as const)("%s 첫 요청이 실패하거나 지연된 채 닫혀도 재진입하면 빈 초안 대신 서버 본문을 연다", async (kind) => {
    const scope = `publication-reopen-${kind}`;
    const key = storyTestKey(scope);
    const entry = kind === "work" ? { workId: "work-a" } : { remixWorkId: "original" };
    const work = kind === "work" ? storyWorkFixture() : storyWorkFixture({
      id: "original", status: "published", isOwner: false, author: { id: "source-author", name: "원작자", avatar: "" },
    });
    const pending = deferredStoryResult<WorkDetail>();
    api.getWork.mockReturnValueOnce(pending.promise).mockResolvedValue(work);
    const firstRead = deferredStoryResult<string | null>();
    storage.database.kvGet.mockImplementationOnce(() => firstRead.promise);
    const first = render(<StudioStoryWorkspace workspaceId={scope} actorId="user-a" {...entry} />);
    await waitFor(() => expect(storage.database.kvGet).toHaveBeenCalledOnce());
    vi.useFakeTimers();
    try {
      await act(async () => { firstRead.resolve(null); });
      await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
      expect(storage.database.kvCompareAndSet).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
    await waitFor(() => expect(api.getWork).toHaveBeenCalledOnce());
    if (kind === "work") {
      await act(async () => { pending.reject(new Error("원고 요청 실패")); });
      await screen.findByText("원고 요청 실패");
      await act(async () => { window.dispatchEvent(new Event("pagehide")); });
    }
    expect(screen.getByText("이 브라우저에 저장된 원고가 없습니다.")).toBeTruthy();
    expect(screen.queryByText("이 브라우저에 저장됨")).toBeNull();
    first.unmount();
    await awaitClosingStoryWrite(key, () => true);
    expect(storage.read(STORY_WORKSPACE_NAMESPACE, key)).toBeNull();
    expect(storage.database.kvCompareAndSet).not.toHaveBeenCalled();

    render(<StudioStoryWorkspace workspaceId={scope} actorId="user-a" {...entry} />);
    await waitFor(() => expectBody("서버 본문"));
    if (kind === "remix") {
      await act(async () => { pending.resolve({ ...work, title: "닫힌 창의 원작" }); });
      expect(screen.getByText("참조한 원작: 서버 스토리 · 원작자")).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    await screen.findByText("이 브라우저에 저장됨");
    const { document } = await storage.store.read(key);
    expect(document?.canvasText).toBe("서버 본문");
    expect(document?.cloudBinding).toEqual(kind === "work" ? { actorId: "user-a", workId: "work-a", revision: 1 } : null);
    expect(document?.remixSource?.workId).toBe(kind === "remix" ? "original" : undefined);
  });

  it("서버 진입 시 이미 전달된 대본은 빈 초기 문서로 간주하지 않고 브라우저에 보존한다", async () => {
    const scope = "publication-provided-script";
    render(<StudioStoryWorkspace workspaceId={scope} actorId="user-a" workId="work-a" scriptInput="전달된 로컬 대본" />);
    await waitFor(() => expectBody("전달된 로컬 대본"));
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    await screen.findByText("이 브라우저에 저장됨");
    expect((await storage.store.read(storyTestKey(scope))).document).toMatchObject({ canvasText: "전달된 로컬 대본", cloudBinding: null });
  });

  it("본문이 비었어도 이미 저장된 개인 기록과 버전을 서버 원고로 덮어쓰지 않는다", async () => {
    const scope = "publication-blank-with-private-records";
    const local = privateStory("");
    storage.seed(scope, local);
    render(<StudioStoryWorkspace workspaceId={scope} actorId="user-a" workId="work-a" />);
    await waitFor(() => expectBody(""));
    openConversation();
    expect(screen.getByText("개인 기록에만 남길 답변")).toBeTruthy();
    expect(screen.getByText(/^1번 본문 ·/u)).toBeTruthy();
    expect((await storage.store.read(storyTestKey(scope))).document).toEqual(local);
    expect(storage.database.kvCompareAndSet).not.toHaveBeenCalled();
  });

  it("SQLite 최초 읽기 실패 중에도 보존·재시도 UI를 열고 재확인 뒤 서버에 진입한다", async () => {
    const scope = "publication-read-retry";
    const local: StoryWorkspaceDocument = { ...privateStory("다시 확인한 로컬 본문"),
      cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 } };
    storage.seed(scope, local);
    acquireDatabase.mockRejectedValueOnce(new Error("SQLite 원고를 읽을 수 없습니다."));
    render(<StudioStoryWorkspace workspaceId={scope} actorId="user-a" workId="work-a" />);
    await screen.findByText("SQLite 원고를 읽을 수 없습니다.");
    expect(api.getWork).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "스토리 백업" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "보존한 스토리 보기" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "이전 브라우저 초안 가져오기" }).hasAttribute("disabled")).toBe(true);
    const retry = screen.getByRole("button", { name: "저장소 다시 확인" });
    expect(retry.hasAttribute("disabled")).toBe(false);
    fireEvent.click(retry);
    await waitFor(() => expectBody(local.canvasText));
    expect(retryDatabase).toHaveBeenCalledOnce();
    expect(api.getWork).toHaveBeenCalledOnce();
    expect(screen.queryByText("SQLite 원고를 읽을 수 없습니다.")).toBeNull();
  });

  it("원격 확인 중 같은 ID의 초안을 복원하면 이전 응답을 취소하고 복원한 개인 기록을 연다", async () => {
    const scope = "publication-restored-entry";
    const key = storyTestKey(scope);
    const original: StoryWorkspaceDocument = { ...privateStory("원격 확인 전 원고"),
      cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 } };
    const restored = { ...original, canvasText: "명시적으로 복원한 원고" };
    storage.seed(scope, original);
    localStorage.setItem(key, JSON.stringify(restored));
    const previous = deferredStoryResult<WorkDetail>();
    api.getWork.mockReturnValueOnce(previous.promise);
    render(<StudioStoryWorkspace workspaceId={scope} actorId="user-a" workId="work-a" />);
    await waitFor(() => expect(api.getWork).toHaveBeenCalledOnce());
    const signal: unknown = api.getWork.mock.calls[0]?.[1];
    if (!(signal instanceof AbortSignal)) throw new Error("원격 확인의 취소 신호가 없습니다.");
    fireEvent.click(screen.getByRole("button", { name: "이전 브라우저 초안 가져오기" }));
    await waitFor(() => expectBody(restored.canvasText));
    expect(signal.aborted).toBe(true);
    expect(screen.getByText(/편집하거나 복구한 브라우저 원고와 개인 기록을 보존했습니다/u)).toBeTruthy();
    openConversation();
    expect(screen.getByText("개인 기록에만 남길 답변")).toBeTruthy();
    await act(async () => { previous.resolve(storyWorkFixture({ title: "늦은 서버 확인" })); });
    expectBody(restored.canvasText);
    expect(screen.queryByRole("link", { name: "서버 작품과 릴리스 관리" })).toBeNull();
    const snapshot = await storage.store.read(key);
    expect(snapshot.document).toMatchObject({ id: original.id, canvasText: restored.canvasText,
      conversation: restored.conversation, revisions: restored.revisions, cloudBinding: null });
  });

  it.each(["conversation", "revision"] as const)("작품 전용 복사 중 %s만 바뀌어도 이동을 멈추고 재저장에 최신 개인 기록을 포함한다", async (change) => {
    const scope = `publication-copy-${change}`;
    const targetKey = storyTestKey(storyServerWorkspaceId("user-a", "work-a"));
    const original = { ...createStoryWorkspaceDocument("복사할 본문"), title: "서버에 보관할 원고" };
    storage.seed(scope, original);
    const copying = pauseTargetWrite(targetKey);
    const saved = vi.fn();
    render(<StudioStoryWorkspace workspaceId={scope} actorId="user-a" onWorkSaved={saved}
      onGenerateStory={async () => "복사 중 추가한 개인 답변"} />);
    await waitFor(() => expectBody(original.canvasText));
    openConversation();
    fireEvent.click(saveButton());
    await waitFor(() => expect(copying.started()).toBe(true));
    expect(saved).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "서버 작품과 릴리스 관리" })).toBeNull();
    expect(screen.queryByRole("link", { name: "저장한 스토리 다시 열기" })).toBeNull();
    if (change === "conversation") {
      fireEvent.change(screen.getByLabelText("생성 요청"), { target: { value: "복사 중 생긴 추가 질문" } });
      fireEvent.click(screen.getByRole("button", { name: "추가 질문" }));
      await screen.findByText("복사 중 추가한 개인 답변");
    } else {
      fireEvent.click(screen.getByText("본문 버전과 복원"));
      fireEvent.click(screen.getByRole("button", { name: "현재 본문 버전 보관" }));
      expect(screen.getByText(/^1번 본문 ·/u)).toBeTruthy();
    }
    await act(async () => { copying.release(); });
    await waitFor(() => expect(saveButton().hasAttribute("disabled")).toBe(false));
    expect(saved).not.toHaveBeenCalled();
    expect(screen.getByText(/개인 기록을 보관하는 동안 편집이 추가되어 현재 화면에 남겼습니다/u)).toBeTruthy();
    expectBody(original.canvasText);
    const firstCopy = await storage.store.read(targetKey);
    expect(firstCopy.document?.conversation).toHaveLength(0);
    expect(firstCopy.document?.revisions).toHaveLength(0);
    fireEvent.click(saveButton());
    await waitFor(() => expect(saved).toHaveBeenCalledWith({ id: "work-a", revision: 2 }));
    const latestCopy = await storage.store.read(targetKey);
    expect(latestCopy.document?.conversation).toHaveLength(change === "conversation" ? 1 : 0);
    expect(latestCopy.document?.revisions).toHaveLength(change === "revision" ? 1 : 0);
    expect(latestCopy.document?.cloudBinding).toEqual({ actorId: "user-a", workId: "work-a", revision: 2 });
    expect(localStorage.getItem(targetKey)).toBeNull();
  });

  it("계정을 A→B→A로 바꾼 뒤 늦게 온 서버 저장으로 연결·작품 캐시·이동을 만들지 않는다", async () => {
    const scopeA = "publication-account-a";
    const scopeB = "publication-account-b";
    storage.seed(scopeA, { ...createStoryWorkspaceDocument("계정 A의 원고"), title: "A 원고" });
    storage.seed(scopeB, { ...createStoryWorkspaceDocument("계정 B의 원고"), title: "B 원고" });
    const response = deferredStoryResult<WorkDetail>(); api.createWork.mockReturnValueOnce(response.promise);
    const saved = vi.fn();
    const view = render(<StudioStoryWorkspace workspaceId={scopeA} actorId="user-a" onWorkSaved={saved} />);
    await waitFor(() => expectBody("계정 A의 원고"));
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.createWork).toHaveBeenCalledOnce());
    const signal: unknown = api.createWork.mock.calls[0]?.[1];
    if (!(signal instanceof AbortSignal)) throw new Error("서버 저장의 취소 신호가 없습니다.");
    view.rerender(<StudioStoryWorkspace workspaceId={scopeB} actorId="user-b" onWorkSaved={saved} />);
    await waitFor(() => expectBody("계정 B의 원고"));
    view.rerender(<StudioStoryWorkspace workspaceId={scopeA} actorId="user-a" onWorkSaved={saved} />);
    await waitFor(() => expectBody("계정 A의 원고"));
    expect(signal.aborted).toBe(true);
    await act(async () => { response.resolve(storyWorkFixture()); });
    expect(saved).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "서버 작품과 릴리스 관리" })).toBeNull();
    const source = await storage.store.read(storyTestKey(scopeA));
    expect(source.document?.cloudBinding).toBeNull();
    expect(storage.read(STORY_WORKSPACE_NAMESPACE, storyTestKey(storyServerWorkspaceId("user-a", "work-a")))).toBeNull();
    expectBody("계정 A의 원고");
  });

  it("같은 act에서 실제 인증 세대가 A→B→A로 바뀌면 같은 actorId의 이전 응답도 게시하거나 연결하지 않는다", async () => {
    const before = useApp.getState();
    const previousAuth = { userId: before.userId, authGeneration: before.authGeneration, sessionToken: before.sessionToken };
    restoreAuth = () => { useApp.setState(previousAuth); };
    act(() => { useApp.setState({ userId: "user-a", authGeneration: previousAuth.authGeneration + 1, sessionToken: "story-test-session-a" }); });
    const scope = "publication-auth-generation";
    storage.seed(scope, { ...createStoryWorkspaceDocument("인증 세대를 지킬 원고"), title: "인증 범위 원고" });
    const response = deferredStoryResult<WorkDetail>(); api.createWork.mockReturnValueOnce(response.promise);
    const saved = vi.fn();
    render(<StudioStoryWorkspace workspaceId={scope} actorId="user-a" authReady onWorkSaved={saved} />);
    await waitFor(() => expectBody("인증 세대를 지킬 원고"));
    fireEvent.click(screen.getByRole("button", { name: "현재 스토리 게시" }));
    await waitFor(() => expect(api.createWork).toHaveBeenCalledOnce());
    act(() => {
      useApp.setState({ userId: "user-b", authGeneration: previousAuth.authGeneration + 2, sessionToken: "story-test-session-b" });
      useApp.setState({ userId: "user-a", authGeneration: previousAuth.authGeneration + 3, sessionToken: "story-test-session-a" });
    });
    await act(async () => { response.resolve(storyWorkFixture()); });
    expect(saved).not.toHaveBeenCalled();
    expect(api.createWorkRelease).not.toHaveBeenCalled();
    expect(publicationApi.publishWorkRelease).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "서버 작품과 릴리스 관리" })).toBeNull();
    expect(screen.queryByLabelText("게시된 링크")).toBeNull();
    const source = await storage.store.read(storyTestKey(scope));
    expect(source.document?.cloudBinding).toBeNull();
    expect(storage.read(STORY_WORKSPACE_NAMESPACE, storyTestKey(storyServerWorkspaceId("user-a", "work-a")))).toBeNull();
    expectBody("인증 세대를 지킬 원고");
  });

  it("작품 캐시를 기다리는 중 같은 ID의 백업을 열면 이전 저장 완료가 연결과 이동을 되살리지 않는다", async () => {
    const scope = "publication-copy-replacement";
    const targetKey = storyTestKey(storyServerWorkspaceId("user-a", "work-a"));
    const original = { ...createStoryWorkspaceDocument("복사 전 원고"), title: "이전 원고" };
    storage.seed(scope, original);
    const copying = pauseTargetWrite(targetKey);
    const saved = vi.fn();
    render(<StudioStoryWorkspace workspaceId={scope} actorId="user-a" onWorkSaved={saved} />);
    await waitFor(() => expectBody(original.canvasText));
    fireEvent.click(saveButton());
    await waitFor(() => expect(copying.started()).toBe(true));
    chooseBackup({ ...original, canvasText: "같은 ID로 선택한 백업", title: "선택한 백업" });
    await waitFor(() => expectBody("같은 ID로 선택한 백업"));
    await act(async () => { copying.release(); });
    expect(saved).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "서버 작품과 릴리스 관리" })).toBeNull();
    expect(screen.queryByText(/스토리를 서버에 저장했습니다/u)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "지금 저장" }));
    await screen.findByText("이 브라우저에 저장됨");
    const source = await storage.store.read(storyTestKey(scope));
    expect(source.document).toMatchObject({ id: original.id, canvasText: "같은 ID로 선택한 백업", cloudBinding: null });
  });
});
