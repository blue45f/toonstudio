// @vitest-environment jsdom
import { act, cleanup, fireEvent, isInaccessible, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommunityPostAttachments } from "./CommunityPostAttachments";
import { parseCommunityCaptions, videoCaptionFile } from "./community-video-captions";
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
const captionId = "d44cfd12-7640-40a3-be9f-63fa348fd1a5";
const source = "WEBVTT\r\n\r\n1\r\n00:00:01.000 --> 00:00:03.500 line:90%\r\n<v 선생님>이름 &amp; 별명</v>\r\n[종이 울린다]";
const sidecar = { id: captionId, fileName: "수업.vtt.txt", contentType: "text/plain" as const, byteLength: new TextEncoder().encode(source).byteLength,
  contentUrl: "/api/community/posts/" + postId + "/attachments/" + captionId + "/content" };
const textBlob = (value: string) => ({ arrayBuffer: async () => new TextEncoder().encode(value).buffer });
const post: FanCafePost = { id: postId, scope: "cafe", targetId: "class", targetLabel: "교실", kind: "talk", title: "수업", text: "수업 영상",
  tags: [], images: [], author: { id: "author", name: "작성자", avatar: "" }, createdAt: "2026-12-10T00:00:00.000Z", replyCount: 0,
  attachments: [attachment], attachmentsAvailable: true };
const captioned = { ...post, attachments: [attachment, sidecar] };
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
beforeEach(() => {
  vi.clearAllMocks(); mocks.actor = "actor-a"; mocks.revision = 0; mocks.createUrl.mockReturnValue("blob:community-test");
  mocks.read.mockResolvedValue(new Blob(["video"], { type: "video/webm" }));
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) { this.dispatchEvent(new Event("pause")); });
  const OriginalURL = globalThis.URL;
  vi.stubGlobal("URL", class extends OriginalURL { static createObjectURL = mocks.createUrl; static revokeObjectURL = mocks.revokeUrl; });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("그룹 영상 읽기", () => {
  it("영상 요청 전에도 설명을 펼칠 수 있고 재생할 때 같은 설명을 연결한다", async () => {
    const explanation = "아이가 노란 우산을 펼친다. <img src=x>";
    const described = { ...post, text: "원문\n[영상 설명] 수업.webm | " + explanation };
    const view = render(<CommunityPostAttachments post={described} />);
    fireEvent.click(screen.getByText("영상 설명 읽기"));
    const copy = screen.getByText(explanation);
    expect(isInaccessible(copy)).toBe(false);
    expect(view.container.querySelector("img")).toBeNull();
    expect(mocks.read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "무음 미리보기" }));
    await waitFor(() => expect(view.container.querySelector("video")?.getAttribute("aria-describedby")?.split(" ")).toContain(copy.id));
    view.rerender(<CommunityPostAttachments post={{ ...described, attachmentsAvailable: false }} />);
    expect(screen.queryByText(explanation)).toBeNull();
    expect(mocks.revokeUrl).toHaveBeenCalledWith("blob:community-test");
  });
  it("다른 영상이나 중복 설명은 임의로 연결하지 않는다", () => {
    const view = render(<CommunityPostAttachments post={{ ...post, text: "[영상 설명] 다른.webm | 다른 내용" }} />);
    expect(screen.queryByText("영상 설명 읽기")).toBeNull();
    view.rerender(<CommunityPostAttachments post={{ ...post,
      text: "[영상 설명] 수업.webm | 한 장면\n[Video description] 수업.webm | 다른 장면" }} />);
    expect(screen.queryByText("영상 설명 읽기")).toBeNull();
  });
});

describe("그룹 영상의 WebVTT 자막", () => {
  it("한 글에서 이름이 일치하는 영상과 명시적인 자막 한 쌍만 연결한다", () => {
    expect(videoCaptionFile(attachment, captioned.attachments)).toEqual(sidecar);
    for (const fileName of ["수업.txt", "수업.vtt.md", "다른.vtt.txt"]) {
      expect(videoCaptionFile(attachment, [attachment, { ...sidecar, fileName }])).toBeUndefined();
    }
    expect(videoCaptionFile(attachment, [...captioned.attachments, { ...sidecar, fileName: "수업.VTT.TXT" }])).toBeUndefined();
    expect(videoCaptionFile(attachment, [...captioned.attachments,
      { ...attachment, fileName: "수업.mp4", contentType: "video/mp4" }])).toBeUndefined();
  });
  it("모션 웹툰의 화자와 효과음을 보존하고 사용자 태그를 평문으로 이스케이프한다", () => {
    const result = parseCommunityCaptions("\uFEFF" + source + "\n\nNOTE 메모\n\n00:04.500 --> 00:08.000\n<img src=x> &lt;y&gt;");
    expect(result?.vtt).toBe("WEBVTT\n\n00:00:01.000 --> 00:00:03.500\n선생님: 이름 &amp; 별명\n[종이 울린다]\n\n00:04.500 --> 00:08.000\n&lt;img src=x&gt; &lt;y&gt;\n");
    expect(result?.transcript).toContain("00:04.500  <img src=x> <y>");
  });
  it("서식만 있는 줄로 자막이 나뉘어 뒷부분이 사라지지 않는다", () => {
    const result = parseCommunityCaptions("WEBVTT\n\n00:00.000 --> 00:03.000\n첫 줄\n<b></b>\n끝 줄");
    expect(result?.vtt).toBe("WEBVTT\n\n00:00.000 --> 00:03.000\n첫 줄\n끝 줄\n");
  });
  it.each([
    "00:01.000 --> 00:01.000\n같은 시각", "00:61.000 --> 02:00.000\n초 범위 초과", "STYLE\n::cue { color: red }",
    "00:01.000 --> 00:02.000\n순서\n\n00:00.000 --> 00:04.000\n역전",
    "00:01.000 --> 00:02.000\n비정상\n00:02.000 --> 00:03.000\n빈 줄 누락",
  ])("유효하지 않은 자막 묶음은 일부만 표시하지 않는다 (%#)", (block) => {
    expect(parseCommunityCaptions("WEBVTT\n\n" + block)).toBeNull();
  });
  it("미리보기 시 두 파일을 각각 인증해 읽고 원문 없이 새 트랙과 대본을 제공하며 닫으면 둘 다 해제한다", async () => {
    mocks.read.mockResolvedValueOnce(textBlob(source));
    mocks.createUrl.mockReturnValueOnce("blob:video").mockReturnValueOnce("blob:captions");
    const view = render(<CommunityPostAttachments post={captioned} />);
    expect(mocks.read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "무음 미리보기" }));
    const toggle = await screen.findByRole("button", { name: "자막 끄기" });
    for (const file of [sidecar, attachment]) {
      expect(mocks.read).toHaveBeenCalledWith(postId, file, { "x-user-id": "signed-test-session" }, expect.any(AbortSignal));
    }
    const track = view.container.querySelector("video track[kind=captions][default]");
    expect(track?.getAttribute("src")).toBe("blob:captions");
    expect(mocks.createUrl.mock.calls[1]?.[0].type).toBe("text/vtt");
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "자막 켜기" }));
    fireEvent.click(screen.getByText("전체 자막 보기"));
    const transcript = screen.getByLabelText<HTMLTextAreaElement>("시간별 자막");
    expect(transcript.value).toContain("선생님: 이름 & 별명\n[종이 울린다]");
    expect(transcript.readOnly).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "영상 닫기" }));
    expect(screen.queryByLabelText("시간별 자막")).toBeNull();
    expect(mocks.revokeUrl).toHaveBeenCalledWith("blob:captions");
    expect(mocks.revokeUrl).toHaveBeenCalledWith("blob:video");
  });
  it("자막 문법 오류는 알리고 무음 원본 미리보기는 유지한다", async () => {
    mocks.read.mockResolvedValueOnce(textBlob("WEBVTT\n\n올바르지 않은 자막"));
    const view = render(<CommunityPostAttachments post={captioned} />);
    fireEvent.click(screen.getByRole("button", { name: "무음 미리보기" }));
    await screen.findByText(/자막을 읽을 수 없어요/u);
    expect(view.container.querySelector("video")?.muted).toBe(true);
    expect(view.container.querySelector("track")).toBeNull();
  });
  it("자막을 확인한 뒤 영상 권한이 거절되면 자막과 대본도 표시하지 않는다", async () => {
    mocks.read.mockResolvedValueOnce(textBlob(source)).mockRejectedValueOnce(new Error("권한 거절"));
    render(<CommunityPostAttachments post={captioned} />);
    fireEvent.click(screen.getByRole("button", { name: "무음 미리보기" }));
    await screen.findByText("권한 거절");
    expect(screen.queryByLabelText("시간별 자막")).toBeNull();
    expect(mocks.createUrl).not.toHaveBeenCalled();
  });
  it("계정 전환 뒤 늦게 도착한 자막은 다음 영상 요청을 시작하지 않는다", async () => {
    const pending = deferred<ReturnType<typeof textBlob>>();
    mocks.read.mockReturnValueOnce(pending.promise);
    const view = render(<CommunityPostAttachments post={captioned} />);
    fireEvent.click(screen.getByRole("button", { name: "무음 미리보기" }));
    expect(mocks.read.mock.calls[0]?.[1]).toEqual(sidecar);
    mocks.actor = "actor-b"; view.rerender(<CommunityPostAttachments post={captioned} />);
    await act(async () => pending.resolve(textBlob(source)));
    expect(mocks.read).toHaveBeenCalledTimes(1);
    expect(mocks.createUrl).not.toHaveBeenCalled();
  });
});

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
