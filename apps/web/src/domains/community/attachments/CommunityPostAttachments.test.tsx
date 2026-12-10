// @vitest-environment jsdom
import { act, cleanup, fireEvent, isInaccessible, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommunityPostAttachments } from "./CommunityPostAttachments";
import type { FanCafePost } from "@/shared/lib/types";

const mocks = vi.hoisted(() => ({ actor: "actor-a", revision: 0, read: vi.fn(), createUrl: vi.fn(), revokeUrl: vi.fn() }));
vi.mock("./community-attachment-api", () => ({ readCommunityAttachment: mocks.read }));
vi.mock("../components/community-draft-scope", () => ({ getCommunityActorKey: () => mocks.actor, useCommunityActorKey: () => mocks.actor }));
vi.mock("../use-community-visibility", () => ({ useCommunityVisibilityKey: () => "visible", useCommunityRefreshRevision: () => mocks.revision }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => mocks.actor }));
vi.mock("@/shared/lib/store", () => ({ useApp: (select: (state: { userId: string; sessionToken: string }) => unknown) => select({ userId: mocks.actor, sessionToken: "signed-test-session" }) }));
const postId = "ed593ccb-a1e1-4569-ab90-3c63f6f827d7";
const id = "43a6a920-0af3-4d84-bdc0-38b00d0060f3";
const attachment = { id, fileName: "수업.webm", contentType: "video/webm" as const, byteLength: 5,
  contentUrl: `/api/community/posts/${postId}/attachments/${id}/content` };
const post: FanCafePost = { id: postId, scope: "cafe", targetId: "class", targetLabel: "교실", kind: "talk", title: "수업", text: "수업 영상",
  tags: [], images: [], author: { id: "author", name: "작성자", avatar: "" }, createdAt: "2026-12-10T00:00:00.000Z", replyCount: 0,
  attachments: [attachment], attachmentsAvailable: true };
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
beforeEach(() => {
  vi.clearAllMocks(); mocks.actor = "actor-a"; mocks.revision = 0; mocks.createUrl.mockReturnValue("blob:community-test");
  mocks.read.mockResolvedValue(new Blob(["video"], { type: "video/webm" }));
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) { this.dispatchEvent(new Event("pause")); });
  const OriginalURL = globalThis.URL;
  vi.stubGlobal("URL", class extends OriginalURL { static createObjectURL = mocks.createUrl; static revokeObjectURL = mocks.revokeUrl; });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("인증된 그룹 영상 표시와 URL 정리", () => {
  it("사용자 클릭 전에는 읽지 않고 인증된 읽기 후에만 blob 영상으로 표시한다", async () => {
    const view = render(<CommunityPostAttachments post={post} />); expect(mocks.read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "무음 미리보기" }));
    await waitFor(() => expect(view.container.querySelector("video")?.getAttribute("src")).toBe("blob:community-test"));
    expect(mocks.read).toHaveBeenCalledWith(postId, attachment, { "x-user-id": "signed-test-session" }, expect.any(AbortSignal));
    const player = view.container.querySelector("video");
    expect(player?.hasAttribute("autoplay")).toBe(false); expect(player?.controls).toBe(false); expect(player?.muted).toBe(true);
    expect(player?.defaultMuted).toBe(true);
    const description = screen.getByText("무음 미리보기예요. 소리는 원본을 다운로드해 재생해 주세요. 업로드한 원본 파일은 변경하지 않아요.");
    expect(isInaccessible(description)).toBe(false);
    expect(player?.getAttribute("aria-describedby")).toBe(description.id);
    expect(screen.getByRole("button", { name: "다운로드" }).matches(":enabled")).toBe(true);
    if (!player) throw new Error("미리보기 영상이 없습니다.");
    fireEvent.play(player); expect(isInaccessible(screen.getByRole("button", { name: "미리보기 일시정지" }))).toBe(false);
    fireEvent.pause(player); expect(isInaccessible(screen.getByRole("button", { name: "미리보기 재생" }))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "영상 닫기" }));
    expect(mocks.revokeUrl).toHaveBeenCalledWith("blob:community-test"); expect(view.container.querySelector("video")).toBeNull();
  });
  it("계정 변경 이전의 느린 응답은 새 계정 화면에서 파일 URL을 만들지 않는다", async () => {
    const pending = deferred<Blob>(); mocks.read.mockReturnValue(pending.promise);
    const view = render(<CommunityPostAttachments post={post} />); fireEvent.click(screen.getByRole("button", { name: "무음 미리보기" }));
    const signal = mocks.read.mock.calls[0]![3] as AbortSignal;
    mocks.actor = "actor-b"; view.rerender(<CommunityPostAttachments post={post} />);
    await act(async () => pending.resolve(new Blob(["video"])));
    expect(signal.aborted).toBe(true); expect(mocks.createUrl).not.toHaveBeenCalled(); expect(view.container.querySelector("video")).toBeNull();
  });
  it("그룹 표시 권한 재검증이나 언마운트 시 메모리 URL을 해제한다", async () => {
    const view = render(<CommunityPostAttachments post={post} />); fireEvent.click(screen.getByRole("button", { name: "무음 미리보기" }));
    await waitFor(() => expect(view.container.querySelector("video")).not.toBeNull());
    mocks.revision += 1; view.rerender(<CommunityPostAttachments post={post} />);
    expect(mocks.revokeUrl).toHaveBeenCalledWith("blob:community-test"); expect(view.container.querySelector("video")).toBeNull();
  });
  it("권한 거절은 영상 대신 오류를 보여주며 재시도를 제공한다", async () => {
    mocks.read.mockRejectedValueOnce(new Error("그룹 접근 권한이 없어요."));
    const view = render(<CommunityPostAttachments post={post} />); fireEvent.click(screen.getByRole("button", { name: "무음 미리보기" }));
    await screen.findByRole("alert"); expect(view.container.querySelector("video")).toBeNull(); expect(mocks.createUrl).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "무음 미리보기" }));
    await waitFor(() => expect(view.container.querySelector("video")).not.toBeNull());
  });
});
