import { beforeEach, describe, expect, it, vi } from "vitest";
import { cancelCommunityAttachment, readCommunityAttachment } from "./community-attachment-api";

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/platform/api", () => ({ apiFetch: mocks.fetch }));
const postId = "ed593ccb-a1e1-4569-ab90-3c63f6f827d7";
const id = "43a6a920-0af3-4d84-bdc0-38b00d0060f3";
const file = { id, fileName: "원고.txt", contentType: "text/plain" as const, byteLength: 5,
  contentUrl: `/api/community/posts/${postId}/attachments/${id}/content` };
beforeEach(() => vi.clearAllMocks());
describe("커뮤니티 인증 다운로드 전송 계약", () => {
  it("같은 글의 서버 경로만 요청하고 실제 크기와 MIME을 검증한다", async () => {
    mocks.fetch.mockResolvedValue(new Response("hello", { headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Length": "5" } }));
    const signal = new AbortController().signal; const headers = { "x-user-id": "signed-test-session" };
    const result = await readCommunityAttachment(postId, file, headers, signal);
    expect(result.size).toBe(5); expect(result.type).toBe("text/plain");
    expect(mocks.fetch).toHaveBeenCalledWith(file.contentUrl, { headers, signal, redirect: "error" });
  });
  it.each(["https://outside.invalid/file", "data:text/html,unsafe", `/api/community/posts/00000000-0000-4000-8000-000000000001/attachments/${id}/content`])(
    "외부 또는 다른 글 URL %s는 요청하지 않는다", async (contentUrl) => {
      await expect(readCommunityAttachment(postId, { ...file, contentUrl }, undefined, new AbortController().signal)).rejects.toThrow();
      expect(mocks.fetch).not.toHaveBeenCalled();
    });
  it("위조 MIME·짧은 본문·상한을 넘는 스트림을 반환하지 않는다", async () => {
    for (const [body, type] of [["hello", "text/html"], ["four", "text/plain"], ["too long", "text/plain"]]) {
      mocks.fetch.mockResolvedValueOnce(new Response(body, { headers: { "Content-Type": type!, "Content-Length": "5" } }));
      await expect(readCommunityAttachment(postId, file, undefined, new AbortController().signal)).rejects.toThrow();
    }
  });
  it("길이 헤더가 없어도 실제 스트림 길이를 검증하고 손상 응답은 거절한다", async () => {
    mocks.fetch.mockResolvedValueOnce(new Response("hello", { headers: { "Content-Type": "text/plain" } }));
    expect((await readCommunityAttachment(postId, file, undefined, new AbortController().signal)).size).toBe(5);
    for (const body of ["four", "too long"]) {
      mocks.fetch.mockResolvedValueOnce(new Response(body, { headers: { "Content-Type": "text/plain" } }));
      await expect(readCommunityAttachment(postId, file, undefined, new AbortController().signal)).rejects.toThrow();
    }
  });
  it("게시 완료 응답을 잃은 초안 참조는 버릴 수 있지만 다른 취소 오류는 보존한다", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ code: "community_attachment_already_attached" }, { status: 409 }));
    await expect(cancelCommunityAttachment("group", id, undefined)).resolves.toBeUndefined();
    mocks.fetch.mockResolvedValueOnce(Response.json({ code: "another_conflict" }, { status: 409 }));
    await expect(cancelCommunityAttachment("group", id, undefined)).rejects.toThrow();
  });
});
