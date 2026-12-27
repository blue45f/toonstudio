// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioStoryWorkspace } from "../StudioStoryWorkspace";
import { createStoryWorkspaceDocument } from "../story-workspace-document";
import { storyPublicWorkHref } from "../story-workspace-publication";
import { createStoryStorageFixture } from "../__fixtures__/story-workspace-storage-fixture";
import { STORY_WORKSPACE_NAMESPACE } from "../story-workspace-storage";
import { awaitClosingStoryWrite } from "../story-workspace-close";
import { deferredStoryResult, storyPublicationFixture, storyReleaseFixture, storyWorkFixture } from "./story-workspace-test-fixtures";

import type { WorkDetail } from "@/platform/creator-client";
import type { CreatorCommunityPublicationSummary } from "@/shared/lib/creator-community-publication-contract";
import { createDefaultCreatorPublicationDirective } from "@/shared/lib/creator-publication-contract";

const api = vi.hoisted(() => ({ createWork: vi.fn(), updateWork: vi.fn(), getWork: vi.fn(), createWorkRelease: vi.fn() }));
const publicationApi = vi.hoisted(() => ({ publishWorkRelease: vi.fn(), unpublishWork: vi.fn() }));
const { acquireDatabase } = vi.hoisted(() => ({ acquireDatabase: vi.fn() }));
vi.mock("@/platform/creator-client", () => api);
vi.mock("@/platform/creator-self-publishing-client", () => publicationApi);
vi.mock("../story-workspace-storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("../story-workspace-storage")>();
  return { ...original, storyWorkspaceStorage: original.createStoryWorkspaceStorage({ openDatabase: () => acquireDatabase() }) };
});
vi.mock("../../workspace/local-database-runtime", () => ({ acquireStudioLocalDatabase: acquireDatabase }));
let storage = createStoryStorageFixture();

beforeEach(() => {
  localStorage.clear(); vi.resetAllMocks();
  storage = createStoryStorageFixture(); acquireDatabase.mockResolvedValue(storage.database);
  api.createWork.mockResolvedValue(storyWorkFixture());
  api.getWork.mockResolvedValue(storyWorkFixture());
  api.updateWork.mockResolvedValue(storyWorkFixture({ revision: 2 }));
  api.createWorkRelease.mockResolvedValue(storyReleaseFixture());
  publicationApi.publishWorkRelease.mockResolvedValue(storyPublicationFixture());
  publicationApi.unpublishWork.mockResolvedValue(storyPublicationFixture({ state: "unpublished" }));
});
afterEach(async () => {
  cleanup();
  await act(async () => {
    const keys = new Set(storage.database.kvGet.mock.calls
      .filter(([namespace]) => namespace === STORY_WORKSPACE_NAMESPACE).map(([, key]) => key));
    await Promise.all([...keys].map((key) => awaitClosingStoryWrite(key, () => true)));
  });
});

function setTitle(value = "내 원고") { fireEvent.change(screen.getByLabelText("작품 제목"), { target: { value } }); }
function publishButton() { return screen.getByRole("button", { name: "현재 스토리 게시" }); }
function expectBody(value: string) { expect(screen.getByLabelText("스토리 본문")).toHaveProperty("value", value); }

describe("스토리 저장·게시 실제 연결", () => {
  it("게스트는 로컬 작성이 가능하며 서버 저장과 게시를 호출하지 않는다", () => {
    render(<StudioStoryWorkspace actorId={null} authReady scriptInput="게스트 원고" />);
    expectBody("게스트 원고");
    expect(screen.getByRole("button", { name: "서버에 초안 저장" }).hasAttribute("disabled")).toBe(true);
    expect(publishButton().hasAttribute("disabled")).toBe(true);
    fireEvent.click(publishButton());
    expect(api.createWork).not.toHaveBeenCalled(); expect(publicationApi.publishWorkRelease).not.toHaveBeenCalled();
  });

  it("서버 초안 저장 성공 응답 이후 실제 작품 관리 경로를 연다", async () => {
    const saved = vi.fn();
    render(<StudioStoryWorkspace actorId="user-a" scriptInput="내 원고" onWorkSaved={saved} />);
    setTitle(); fireEvent.click(screen.getByRole("button", { name: "서버에 초안 저장" }));
    await waitFor(() => expect(saved).toHaveBeenCalledWith({ id: "work-a", revision: 1 }));
    expect(screen.getByRole("link", { name: "서버 작품과 릴리스 관리" }).getAttribute("href")).toBe("/showcase/work/work-a");
    expect(screen.queryByLabelText("게시된 링크")).toBeNull();
    expect(api.createWorkRelease).not.toHaveBeenCalled();
  });

  it("저장→같은 버전 릴리스→서버 게시 성공 이후에만 공개 링크를 보여 준다", async () => {
    const response = deferredStoryResult<CreatorCommunityPublicationSummary>();
    publicationApi.publishWorkRelease.mockReturnValue(response.promise);
    render(<StudioStoryWorkspace actorId="user-a" scriptInput="게시할 원고" />);
    setTitle(); fireEvent.click(publishButton());
    await waitFor(() => expect(publicationApi.publishWorkRelease).toHaveBeenCalledWith("work-a", "release-a", { visibility: "public" }));
    expect(api.createWorkRelease).toHaveBeenCalledWith("work-a");
    expect(screen.queryByLabelText("게시된 링크")).toBeNull();
    await act(async () => { response.resolve(storyPublicationFixture()); });
    expect(screen.getByLabelText("게시된 링크")).toHaveProperty("value", `${window.location.origin}/showcase/work/work-a`);
    expect(screen.getByText("저장한 스토리 릴리스를 공개했습니다.")).toBeTruthy();
  });

  it("링크가 있는 사람(unlisted) 게시·재오픈 시 canonicalSlug 대신 작품 ID 링크를 사용한다", async () => {
    publicationApi.publishWorkRelease.mockResolvedValue(
      storyPublicationFixture({ visibility: "unlisted", canonicalSlug: "unlisted-slug-404" }),
    );
    const view = render(<StudioStoryWorkspace actorId="user-a" scriptInput="한정 공개 원고" />);
    setTitle();
    fireEvent.change(screen.getByLabelText("게시 범위"), { target: { value: "unlisted" } });
    fireEvent.click(publishButton());
    await waitFor(() =>
      expect(publicationApi.publishWorkRelease).toHaveBeenCalledWith("work-a", "release-a", { visibility: "unlisted" }),
    );
    expect(screen.getByLabelText("게시된 링크")).toHaveProperty("value", `${window.location.origin}/showcase/work/work-a`);
    expect(screen.getByText("저장한 스토리를 링크로 볼 수 있도록 게시했습니다.")).toBeTruthy();

    view.unmount();

    const unlistedWork = storyWorkFixture({
      status: "published",
      doc: {
        story: { version: 1, body: "한정 공개 원고", agentCategory: "webtoon", font: "Pretendard" },
        publication: { ...createDefaultCreatorPublicationDirective(), visibility: "unlisted", canonicalSlug: "unlisted-slug-404" },
      },
    });
    expect(storyPublicWorkHref(unlistedWork)).toBe("/showcase/work/work-a");
    api.getWork.mockResolvedValue(unlistedWork);
    render(<StudioStoryWorkspace actorId="user-a" workId="work-a" workspaceId="unlisted-reopen" />);
    await waitFor(() =>
      expect(screen.getByLabelText("게시된 링크")).toHaveProperty("value", `${window.location.origin}/showcase/work/work-a`),
    );
  });

  it("미게시 초안을 저장해도 공개본 보기는 익명 독자 경로를 사용하고 공유 링크와 관리 경로는 유지한다", async () => {
    publicationApi.publishWorkRelease.mockResolvedValue(storyPublicationFixture({ canonicalSlug: "published-story" }));
    render(<StudioStoryWorkspace actorId="user-a" scriptInput="승인된 본문" />);
    setTitle(); fireEvent.click(publishButton());
    await screen.findByLabelText("게시된 링크");
    fireEvent.change(screen.getByLabelText("스토리 본문"), { target: { value: "미게시 초안" } });
    fireEvent.click(screen.getByRole("button", { name: "서버에 초안 저장" }));
    await screen.findByText(/스토리를 서버에 저장했습니다/u);
    expect(api.updateWork).toHaveBeenCalledOnce();
    expect(publicationApi.publishWorkRelease).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("게시된 링크")).toHaveProperty("value", `${window.location.origin}/showcase/work/published-story`);
    expect(screen.getByRole("link", { name: "현재 공개본 보기" }).getAttribute("href")).toBe("/showcase/work/work-a?view=reader&publicPreview=1");
    expect(screen.getByRole("link", { name: "서버 작품과 릴리스 관리" }).getAttribute("href")).toBe("/showcase/work/work-a");
  });

  it("네트워크 실패를 공개 성공으로 표시하지 않고 본문을 보존한다", async () => {
    publicationApi.publishWorkRelease.mockRejectedValue(new Error("게시 서버에 연결할 수 없습니다."));
    render(<StudioStoryWorkspace actorId="user-a" scriptInput="지켜야 할 원문" />);
    setTitle(); fireEvent.click(publishButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("게시 서버에 연결"));
    expect(screen.queryByLabelText("게시된 링크")).toBeNull(); expectBody("지켜야 할 원문");
  });

  it("릴리스 검토 대기에는 자동 승인·게시를 실행하지 않는다", async () => {
    api.createWorkRelease.mockResolvedValue(storyReleaseFixture({ state: "review" }));
    render(<StudioStoryWorkspace actorId="user-a" scriptInput="검토할 원고" />);
    setTitle(); fireEvent.click(publishButton());
    await waitFor(() => expect(screen.getByText(/공동 작업자의 검토·승인이 필요합니다/u)).toBeTruthy());
    expect(publicationApi.publishWorkRelease).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("게시된 링크")).toBeNull();
  });

  it("릴리스의 원고 버전이 다르면 공개 API를 호출하지 않는다", async () => {
    api.createWorkRelease.mockResolvedValue(storyReleaseFixture({ workRevision: 2 }));
    render(<StudioStoryWorkspace actorId="user-a" scriptInput="내 원고" />);
    setTitle(); fireEvent.click(publishButton());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("원고 버전"));
    expect(publicationApi.publishWorkRelease).not.toHaveBeenCalled();
  });

  it("저장 요청 중 본문을 편집했다가 원래 문자열로 돌려도 게시를 중단한다", async () => {
    const saved = deferredStoryResult<WorkDetail>();
    api.createWork.mockReturnValue(saved.promise);
    render(<StudioStoryWorkspace actorId="user-a" scriptInput="원문" />);
    setTitle(); fireEvent.click(publishButton());
    await waitFor(() => expect(api.createWork).toHaveBeenCalledOnce());
    fireEvent.change(screen.getByLabelText("스토리 본문"), { target: { value: "변경" } });
    fireEvent.change(screen.getByLabelText("스토리 본문"), { target: { value: "원문" } });
    await act(async () => { saved.resolve(storyWorkFixture()); });
    expect(screen.getByRole("alert").textContent).toContain("게시를 중단");
    expect(api.createWorkRelease).not.toHaveBeenCalled(); expectBody("원문");
  });

  it("계정을 바꿨다가 돌아와도 이전 저장 응답으로 릴리스를 만들지 않는다", async () => {
    const saved = deferredStoryResult<WorkDetail>();
    api.createWork.mockReturnValue(saved.promise);
    const view = render(<StudioStoryWorkspace workspaceId="a" actorId="user-a" scriptInput="A 원고" />);
    await waitFor(() => expect(publishButton().hasAttribute("disabled")).toBe(false));
    setTitle(); fireEvent.click(publishButton());
    await waitFor(() => expect(api.createWork).toHaveBeenCalledOnce());
    view.rerender(<StudioStoryWorkspace workspaceId="b" actorId="user-b" scriptInput="B 원고" />);
    view.rerender(<StudioStoryWorkspace workspaceId="a" actorId="user-a" scriptInput="A 원고" />);
    await act(async () => { saved.resolve(storyWorkFixture()); });
    expect(api.createWorkRelease).not.toHaveBeenCalled(); expect(publicationApi.publishWorkRelease).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("게시된 링크")).toBeNull();
  });

  it("같은 ID의 백업 교체는 이전 요청을 취소하고 old finally가 새 저장의 busy를 해제하지 않는다", async () => {
    const original = { ...createStoryWorkspaceDocument("이전 원고"), title: "이전 작품" };
    storage.seed("same-modal", original);
    const oldSave = deferredStoryResult<WorkDetail>(); const newSave = deferredStoryResult<WorkDetail>();
    api.createWork.mockReturnValueOnce(oldSave.promise).mockReturnValueOnce(newSave.promise);
    render(<StudioStoryWorkspace actorId="user-a" workspaceId="same-modal" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "서버에 초안 저장" }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "서버에 초안 저장" }));
    await waitFor(() => expect(api.createWork).toHaveBeenCalledOnce());
    const signal: unknown = api.createWork.mock.calls[0]?.[1];
    if (!(signal instanceof AbortSignal)) throw new Error("실제 요청의 취소 신호가 없습니다.");
    const file = new File(["{}"], "replacement.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => JSON.stringify({ ...original, canvasText: "교체한 원고", title: "새 작품" }) });
    fireEvent.change(screen.getByLabelText("백업 열기"), { target: { files: [file] } });
    await waitFor(() => expectBody("교체한 원고"));
    expect(signal.aborted).toBe(true);
    const button = screen.getByRole("button", { name: "서버에 초안 저장" });
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(api.createWork).toHaveBeenCalledTimes(2));
    await act(async () => { oldSave.resolve(storyWorkFixture()); });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("link", { name: "서버 작품과 릴리스 관리" })).toBeNull();
    await act(async () => { newSave.resolve(storyWorkFixture({ id: "work-b" })); });
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("link", { name: "서버 작품과 릴리스 관리" }).getAttribute("href")).toBe("/showcase/work/work-b");
  });

  it("작품 로드 후 소유자가 아니면 편집기와 저장 쓰기를 열지 않는다", async () => {
    api.getWork.mockResolvedValue(storyWorkFixture({ isOwner: false }));
    render(<StudioStoryWorkspace actorId="user-a" workId="work-a" />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("소유자 권한"));
    expect(screen.queryByLabelText("스토리 본문")).toBeNull();
    expect(api.updateWork).not.toHaveBeenCalled();
  });

  it("서버 최신 revision을 읽어도 오래된 로컬 편집의 충돌 기준을 바꾸지 않는다", async () => {
    const local = { ...createStoryWorkspaceDocument("보존할 로컬 편집"), title: "작업 중", cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 } };
    storage.seed("own-work", local);
    api.getWork.mockResolvedValue(storyWorkFixture({ revision: 2 }));
    render(<StudioStoryWorkspace actorId="user-a" workId="work-a" workspaceId="own-work" />);
    await waitFor(() => expectBody("보존할 로컬 편집"));
    fireEvent.click(screen.getByRole("button", { name: "서버에 초안 저장" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("서버 작품의 버전"));
    expect(api.updateWork).not.toHaveBeenCalled(); expectBody("보존할 로컬 편집");
  });

  it("원작 route는 공개 본문·출처로 새 초안을 만들고 원작을 갱신하지 않는다", async () => {
    api.getWork.mockResolvedValue(storyWorkFixture({ id: "original", status: "published", isOwner: false,
      author: { id: "source-author", name: "원작자", avatar: "" } }));
    render(<StudioStoryWorkspace actorId="user-a" remixWorkId="original" />);
    await waitFor(() => expectBody("서버 본문"));
    expect(screen.getByLabelText("작품 제목")).toHaveProperty("value", "서버 스토리 리메이크");
    expect(screen.getByText("참조한 원작: 서버 스토리 · 원작자")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "서버에 초안 저장" }));
    await waitFor(() => expect(api.createWork).toHaveBeenCalledWith(expect.objectContaining({ remixFromId: "original", status: "draft" }), expect.any(AbortSignal)));
    expect(api.updateWork).not.toHaveBeenCalled();
  });

  it("가져온 백업의 cloud binding은 기존 서버 작품을 갱신하는 데 쓰지 않는다", async () => {
    const backup = { ...createStoryWorkspaceDocument("백업 원고"), title: "백업", cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 } };
    const file = new File(["{}"], "backup.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => JSON.stringify(backup) });
    render(<StudioStoryWorkspace actorId="user-a" scriptInput="현재 원고" />);
    fireEvent.change(screen.getByLabelText("백업 열기"), { target: { files: [file] } });
    await waitFor(() => expectBody("백업 원고"));
    fireEvent.click(screen.getByRole("button", { name: "서버에 초안 저장" }));
    await waitFor(() => expect(api.createWork).toHaveBeenCalledOnce());
    expect(api.getWork).not.toHaveBeenCalled(); expect(api.updateWork).not.toHaveBeenCalled();
  });
});
