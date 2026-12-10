import { beforeEach, describe, expect, it, vi } from "vitest";

import { createStoryWorkspaceDocument } from "../story-workspace-document";
import { loadStoryRemix, saveStoryDraft, storyDocumentFromWork, storyWorkInput } from "../story-workspace-publication";
import { deferredStoryResult, storyWorkFixture } from "./story-workspace-test-fixtures";

import type { WorkDetail } from "@/platform/creator-client";

const api = vi.hoisted(() => ({ createWork: vi.fn(), updateWork: vi.fn(), getWork: vi.fn() }));
vi.mock("@/platform/creator-client", () => api);
beforeEach(() => { vi.resetAllMocks(); });
const scope = () => ({ signal: new AbortController().signal, assertCurrent: vi.fn() });
function document() {
  return { ...createStoryWorkspaceDocument("작성 중인 스토리"), title: "내 스토리" };
}

describe("스토리 서버 저장 권한과 실제 응답", () => {
  it("새 스토리는 별도 draft 작품으로 저장하고 비공개 이력을 보내지 않는다", async () => {
    api.createWork.mockResolvedValue(storyWorkFixture());
    const draft = { ...document(), prompt: "개인 요청", generatedText: "검토할 개인 결과" };
    const active = scope();
    expect((await saveStoryDraft(draft, "user-a", active)).id).toBe("work-a");
    expect(api.createWork).toHaveBeenCalledWith({ title: "내 스토리", description: "", tags: [], cover: "", format: "cuttoon", pages: [], status: "draft",
      doc: expect.objectContaining({ story: { version: 1, body: "작성 중인 스토리", agentCategory: "webtoon", font: "Pretendard" }, community: expect.objectContaining({ provenance: "human" }) }) }, active.signal);
    expect(JSON.stringify(api.createWork.mock.calls[0]?.[0])).not.toContain("개인");
    expect(api.updateWork).not.toHaveBeenCalled();
  });

  it("게스트와 다른 계정의 연결은 쓰기 API를 부르지 않는다", async () => {
    await expect(saveStoryDraft(document(), "", scope())).rejects.toThrow("로그인");
    await expect(saveStoryDraft({ ...document(), cloudBinding: { actorId: "user-b", workId: "work-a", revision: 1 } }, "user-a", scope())).rejects.toThrow("다른 계정");
    expect(api.createWork).not.toHaveBeenCalled(); expect(api.updateWork).not.toHaveBeenCalled();
  });

  it("현재 owner 권한을 다시 확인하고 같은 baseRevision으로만 갱신한다", async () => {
    api.getWork.mockResolvedValue(storyWorkFixture());
    api.updateWork.mockResolvedValue(storyWorkFixture({ revision: 2 }));
    const draft = { ...document(), cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 } };
    await saveStoryDraft(draft, "user-a", scope());
    expect(api.updateWork).toHaveBeenCalledWith("work-a", expect.objectContaining({ baseRevision: 1, title: "내 스토리" }), expect.any(AbortSignal));
    expect(api.updateWork.mock.calls[0]?.[1]).not.toHaveProperty("status");
  });

  it.each([
    ["소유자", storyWorkFixture({ isOwner: false })],
    ["버전", storyWorkFixture({ revision: 2 })],
    ["스토리 문서", storyWorkFixture({ doc: { pages: [{ id: "canvas-page" }] } })],
  ] as const)("%s 검증이 실패하면 기존 작품을 갱신하지 않는다", async (message, work) => {
    api.getWork.mockResolvedValue(work);
    await expect(saveStoryDraft({ ...document(), cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 } }, "user-a", scope())).rejects.toThrow(message);
    expect(api.updateWork).not.toHaveBeenCalled();
  });

  it("권한 조회 중 문서 범위가 바뀌면 PATCH를 보내지 않는다", async () => {
    const read = deferredStoryResult<WorkDetail>();
    api.getWork.mockReturnValue(read.promise);
    let current = true;
    const pending = saveStoryDraft({ ...document(), cloudBinding: { actorId: "user-a", workId: "work-a", revision: 1 } }, "user-a", {
      signal: new AbortController().signal, assertCurrent: () => { if (!current) throw new Error("scope changed"); },
    });
    const rejected = expect(pending).rejects.toThrow("scope changed");
    await vi.waitFor(() => expect(api.getWork).toHaveBeenCalledOnce());
    current = false; read.resolve(storyWorkFixture()); await rejected;
    expect(api.updateWork).not.toHaveBeenCalled();
  });

  it("서버 실패와 잘못된 소유자 응답을 저장 성공으로 취급하지 않는다", async () => {
    api.createWork.mockRejectedValueOnce(new Error("network failed"));
    await expect(saveStoryDraft(document(), "user-a", scope())).rejects.toThrow("network failed");
    api.createWork.mockResolvedValueOnce(storyWorkFixture({ author: { id: "user-b", name: "다른 사람", avatar: "" } }));
    await expect(saveStoryDraft(document(), "user-a", scope())).rejects.toThrow("소유자와 버전");
  });

  it("리메이크에는 공개 snapshot을 읽고 새 작품에 원작 ID를 붙인다", async () => {
    const original = storyWorkFixture({ id: "original", status: "published", isOwner: false, author: { id: "original-author", name: "원작자", avatar: "" } });
    api.getWork.mockResolvedValue(original);
    api.createWork.mockResolvedValue(storyWorkFixture({ id: "new-work" }));
    const active = scope();
    const source = await loadStoryRemix("original", active);
    const remake = storyDocumentFromWork(source, "user-a", true);
    expect(remake.cloudBinding).toBeNull(); expect(remake.cover).toBeNull();
    await saveStoryDraft(remake, "user-a", active);
    expect(api.getWork).toHaveBeenCalledWith("original", active.signal, { publicPreview: true });
    expect(api.createWork).toHaveBeenCalledWith(expect.objectContaining({ status: "draft", remixFromId: "original" }), active.signal);
    expect(api.updateWork).not.toHaveBeenCalled();
  });

  it("비공개·리메이크 금지·존재하지 않는 원작은 새 작품을 만들지 않는다", async () => {
    const original = storyWorkFixture({ id: "original", status: "published" });
    api.getWork.mockResolvedValueOnce({ ...original, doc: { ...original.doc, publication: { allowRemix: false } } });
    await expect(loadStoryRemix("original", scope())).rejects.toThrow("허용하지");
    api.getWork.mockResolvedValueOnce({ ...original, status: "draft" });
    await expect(loadStoryRemix("original", scope())).rejects.toThrow("공개된");
    api.getWork.mockRejectedValueOnce(new Error("원작이 없습니다."));
    await expect(loadStoryRemix("missing", scope())).rejects.toThrow("원작이 없습니다");
    expect(api.createWork).not.toHaveBeenCalled();
  });

  it("다른 작품의 저장 표지 URL을 새 작품에 재사용하지 않는다", () => {
    const draft = document();
    draft.cover = { kind: "stored", workId: "original", source: `/api/creator/works/original/media/cover/${"a".repeat(64)}`, altText: "표지" };
    expect(() => storyWorkInput(draft)).toThrow("다른 서버 작품");
  });
});
