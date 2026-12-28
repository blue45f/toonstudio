// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { FanCafePanel } from "./fan-cafe-panel";
import { runMemberBlockMutation } from "../public/member-block-visibility";

import type { FanCafePost } from "@/shared/lib/types";

const mocks = vi.hoisted(() => ({
  get: vi.fn(), actor: "author", revision: 0, listeners: new Set<() => void>(),
  create: vi.fn((_blob: Blob) => "blob:board"), revoke: vi.fn(), clicked: vi.fn(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => mocks.actor, getAuthSessionRevision: () => mocks.revision, listeners: mocks.listeners,
}));
vi.mock("@/platform/api", () => ({
  api: { get: mocks.get, post: vi.fn() }, getApiErrorMessage: async () => "불러오기 실패",
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: (select: (state: { userId: string; sessionToken: null }) => unknown) => select({ userId: mocks.actor, sessionToken: null }),
}));
vi.mock("@/shared/hooks/use-celebrate", () => ({ useCelebrate: () => vi.fn() }));
vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({ CampusObjectSource: () => null }));
vi.mock("./fan-cafe-post-card", () => ({ default: ({ post }: { post: FanCafePost }) => <article>{post.title}</article> }));

const post: FanCafePost = {
  id: "one", scope: "cafe", targetId: "room", targetLabel: "우리 반", kind: "talk", title: "내 첫 글",
  text: "원문\n다음 줄", author: { id: "author", name: "작성자", avatar: "avatar" }, tags: ["비공개태그"],
  createdAt: "2026-12-09T14:59:59.000Z", replyCount: 3, images: ["image-data"],
  replies: [{ id: "reply", postId: "one", author: { name: "친구", avatar: "" }, text: "친구의 댓글", createdAt: "2026-12-09T15:10:00Z" }],
};
const second = { ...post, id: "two", title: "내 다음 글", createdAt: "2026-12-09T15:00:00.000Z" };
const other = { ...second, id: "three", author: { id: "other", name: "동료", avatar: "" }, title: "친구의 글", replyCount: 2 };
const feed = { items: [post, second, other], hasMore: false };
const page = <MemoryRouter><FanCafePanel scope="cafe" targetId="room" targetLabel="우리 반" composeLock={{ message: "글쓰기 중지" }} /></MemoryRouter>;

function click(name: string) { fireEvent.click(screen.getByRole("button", { name })); }
async function selectOwn() {
  render(page);
  fireEvent.click(await screen.findByRole("button", { name: "내 글 저장" }));
  expect(screen.queryByRole("checkbox", { name: other.title })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: post.title }));
}
function readFile() {
  const blob = mocks.create.mock.lastCall?.[0];
  if (!blob) throw new Error("파일 없음");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.actor = "author";
  mocks.revision += 1;
  mocks.get.mockResolvedValue(feed);
  const Original = globalThis.URL;
  vi.stubGlobal("URL", class extends Original {
    static createObjectURL(content: Blob | MediaSource) {
      if (!(content instanceof Blob)) throw new Error("파일 형식 오류");
      return mocks.create(content);
    }
    static revokeObjectURL = mocks.revoke;
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    mocks.clicked(this.download);
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("한국 시간 자정으로 글을 구분하고 기존 정렬, 댓글 수와 상세 링크를 유지한다", async () => {
  mocks.get.mockResolvedValue({ ...feed, items: [...feed.items, { ...post, id: "four", targetId: "elsewhere", title: "다른 보드" }] });
  render(page);
  const date = await screen.findByRole("combobox", { name: "게시일 (한국 시간)" });
  expect(screen.queryByText("다른 보드")).toBeNull();
  fireEvent.change(date, { target: { value: "2026-12-10" } });
  expect(screen.getByText(/글 2 · 해당 글의 댓글 5/u)).toBeTruthy();
  expect(screen.queryByText(post.title)).toBeNull();
  click("갤러리");
  expect(screen.getByRole("link", { name: /내 다음 글/u }).getAttribute("href")).toBe("/community/post/two");
  expect(screen.getAllByRole("heading", { level: 3 }).map((item) => item.textContent)).toEqual(expect.arrayContaining([second.title, other.title]));
  click("목록");
  expect(screen.getAllByRole("article").map((item) => item.textContent)).toEqual([second.title, other.title]);
  expect(mocks.get).toHaveBeenCalledTimes(1);
});

it("갤러리 카드와 보드 컨트롤에 44px 타깃·고정폭 수치·썸네일 헤어라인을 유지한다", async () => {
  const samplePng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2XcAAAAASUVORK5CYII=";
  mocks.get.mockResolvedValueOnce({ items: [{ ...post, images: [samplePng] }], hasMore: false });
  render(page);
  const galleryButton = await screen.findByRole("button", { name: "갤러리" });
  expect(galleryButton.className).toContain("min-h-11");
  expect(galleryButton.className).toContain("motion-reduce:transition-none");
  fireEvent.click(galleryButton);

  const cardLink = screen.getByRole("link", { name: /내 첫 글/u });
  expect(cardLink.className).toContain("min-h-11");
  expect(cardLink.className).toContain("[word-break:keep-all]");
  expect(cardLink.className).toContain("motion-reduce:transition-none");
  expect(cardLink.querySelector("div")?.className).toContain("outline-1");
  expect(cardLink.querySelector("div")?.className).toContain("[[data-theme=light]_&]:outline-black/10");
  expect(cardLink.querySelector("div")?.className).toContain("[[data-theme=dark]_&]:outline-white/10");
  expect(cardLink.querySelectorAll("p.tabular-nums").length).toBeGreaterThanOrEqual(2);
});

it("동일 그룹 본인 글을 다시 확인하고 선택한 시각, 제목, 원문만 TXT와 JSON으로 내보낸다", async () => {
  await selectOwn();
  click("JSON 저장");
  await waitFor(() => expect(mocks.clicked).toHaveBeenCalledWith("my-board-posts.json"));
  const params = new URL(String(mocks.get.mock.lastCall?.[0]), "https://local.invalid").searchParams;
  expect([params.get("scope"), params.get("targetId"), params.get("mine")]).toEqual(["cafe", "room", "true"]);
  expect(JSON.parse(await readFile())).toEqual([{ createdAt: post.createdAt, title: post.title, text: post.text }]);
  click("TXT 저장");
  await waitFor(() => expect(mocks.clicked).toHaveBeenCalledWith("my-board-posts.txt"));
  expect(await readFile()).toBe([post.createdAt, post.title, "", post.text].join("\n"));
  cleanup();
  expect(mocks.revoke).toHaveBeenCalledWith("blob:board");
});

it.each([
  ["소유자 변경", { ...post, author: other.author }],
  ["그룹 변경", { ...post, targetId: "elsewhere" }],
  ["본문 변경", { ...post, text: "변경" }],
  ["삭제", other],
] as const)("%s 시 선택한 글을 일부만 저장하지 않는다", async (_, changed) => {
  await selectOwn();
  fireEvent.click(screen.getByRole("checkbox", { name: second.title }));
  mocks.get.mockResolvedValueOnce({ items: [changed, second], hasMore: false });
  click("JSON 저장");
  await screen.findByText(/저장하지 못했어요/u);
  expect(mocks.create).not.toHaveBeenCalled();
});

it("선택한 뒤 접근이 거절되면 파일을 만들지 않으며 확인을 다시 시도할 수 있다", async () => {
  await selectOwn();
  mocks.get.mockRejectedValueOnce(new Error("forbidden"));
  click("TXT 저장");
  await screen.findByText(/저장하지 못했어요/u);
  expect(mocks.create).not.toHaveBeenCalled();
  click("TXT 저장");
  await waitFor(() => expect(mocks.clicked).toHaveBeenCalledOnce());
});

it.each(["계정", "차단"] as const)("%s 전환 중 이전 목록의 늦은 응답으로 파일을 만들 수 없다", async (reason) => {
  await selectOwn();
  let resolve: (next: typeof feed) => void = () => { throw new Error("요청 없음"); };
  const pending = new Promise<typeof feed>((done) => { resolve = done; });
  mocks.get.mockReturnValueOnce(pending);
  click("TXT 저장");
  const signal: AbortSignal | undefined = mocks.get.mock.lastCall?.[1]?.signal;
  mocks.get.mockResolvedValue({ items: [], hasMore: false });
  await act(async () => {
    if (reason === "계정") {
      mocks.actor = "other";
      mocks.revision += 1;
      mocks.listeners.forEach((listener) => listener());
    } else {
      await runMemberBlockMutation("other", true, async () => ({ userId: "other", blocked: true }));
    }
  });
  expect(signal?.aborted).toBe(true);
  await act(async () => { resolve(feed); await pending; });
  expect(mocks.create).not.toHaveBeenCalled();
  expect(screen.queryByText(post.title)).toBeNull();
});
