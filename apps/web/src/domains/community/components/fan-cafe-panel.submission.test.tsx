// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { fanCafeDraftStorageKey } from "./fan-cafe-composer-draft";
import { FanCafePanel } from "./fan-cafe-panel";

import { runMemberBlockMutation } from "@/domains/community/public/member-block-visibility";

const mocks = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), created: vi.fn(), actor: "member-a", revision: 0,
  storeActor: "member-a", listeners: new Set<() => void>(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => mocks.actor, getAuthSessionRevision: () => mocks.revision, listeners: mocks.listeners,
}));
vi.mock("@/platform/api", () => ({
  api: { get: mocks.get, post: mocks.post }, getApiErrorMessage: async () => "저장 실패: 입력 내용은 유지돼요.",
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: (select: (state: { userId: string; sessionToken: null }) => unknown) => select({ userId: mocks.storeActor, sessionToken: null }),
}));
vi.mock("@/shared/hooks/use-celebrate", () => ({ useCelebrate: () => vi.fn() }));
vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({ CampusObjectSource: () => null }));
vi.mock("./fan-cafe-post-card", () => ({ default: ({ post }: { post: { title: string } }) => <article>{post.title}</article> }));

function refreshFeed() {
  fireEvent.keyDown(screen.getByRole("button", { name: /글 갈래와 정렬/u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: "새로고침" }));
}
const created = { id: "saved-post", kind: "talk", scope: "pencafe", targetId: "board-a", targetLabel: "카페 A",
  author: { id: "member-a", name: "작성자" }, title: "보낸 제목", text: "보낸 내용", images: [], tags: ["테스트"],
  replyCount: 0, createdAt: "2026-12-09T00:00:00.000Z" };
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("uninitialized test promise"); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function panel(board = "board-a") {
  return <MemoryRouter><FanCafePanel scope="pencafe" targetId={board} targetLabel={board} onTopLevelPostCreated={mocks.created} /></MemoryRouter>;
}
function input(name: "제목" | "본문" | "태그 (선택)") {
  return screen.getByRole<HTMLInputElement | HTMLTextAreaElement>("textbox", { name: `팬카페 글 ${name}` });
}
function fill(title = "보낸 제목", text = "보낸 내용") {
  fireEvent.change(input("제목"), { target: { value: title } });
  fireEvent.change(input("본문"), { target: { value: text } });
}
function switchActor(actor: string) {
  mocks.actor = actor; mocks.revision += 1; mocks.listeners.forEach((listener) => listener());
}
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear(); mocks.storeActor = "member-a"; switchActor("member-a");
  mocks.get.mockResolvedValue({ items: [], hasMore: false, nextCursor: null });
});
afterEach(cleanup);

for (const strict of [false, true]) {
  it(`같은 계정 인증 갱신이 800ms 안에 일어나도 최초 초안을 보존한다 (StrictMode: ${strict})`, () => {
    vi.useFakeTimers();
    try {
      render(strict ? <StrictMode>{panel()}</StrictMode> : panel());
      const key = fanCafeDraftStorageKey("member-a", "pencafe", "board-a");
      fireEvent.change(input("본문"), { target: { value: "저장 대기 중인 첫 원고" } });
      expect(localStorage.getItem(key)).toBeNull();
      act(() => switchActor("member-a"));
      expect(input("본문").value).toBe("");
      expect(localStorage.getItem(key)).toContain("저장 대기 중인 첫 원고");
      fireEvent.click(screen.getByRole("button", { name: "이어쓰기" }));
      expect(input("본문").value).toBe("저장 대기 중인 첫 원고");
    } finally { cleanup(); vi.useRealTimers(); }
  });

  it(`같은 계정 인증 갱신 후 이전 저장본 대신 마지막 수정본을 명시적으로 복원한다 (StrictMode: ${strict})`, () => {
    vi.useFakeTimers();
    try {
      const key = fanCafeDraftStorageKey("member-a", "pencafe", "board-a");
      localStorage.setItem(key, JSON.stringify({ title: "기존 제목", text: "이전 저장본", tags: "", composeKind: "talk", savedAt: "" }));
      render(strict ? <StrictMode>{panel()}</StrictMode> : panel());
      fireEvent.click(screen.getByRole("button", { name: "이어쓰기" }));
      fireEvent.change(input("본문"), { target: { value: "저장 대기 중인 마지막 수정본" } });
      expect(localStorage.getItem(key)).toContain("이전 저장본");
      act(() => switchActor("member-a"));
      expect(input("본문").value).toBe("");
      fireEvent.click(screen.getByRole("button", { name: "이어쓰기" }));
      expect(input("제목").value).toBe("기존 제목");
      expect(input("본문").value).toBe("저장 대기 중인 마지막 수정본");
      act(() => { vi.advanceTimersByTime(800); });
      expect(localStorage.getItem(key)).toContain("저장 대기 중인 마지막 수정본");
    } finally { cleanup(); vi.useRealTimers(); }
  });
}

it("중복 저장을 막으며 늦은 성공 뒤 새 원고 전체와 기기 초안을 보존한다", async () => {
  const pending = deferred<typeof created>(); mocks.post.mockReturnValue(pending.promise);
  render(panel()); await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(1));
  fill(); fireEvent.change(input("태그 (선택)"), { target: { value: "테스트" } });
  const save = screen.getByRole("button", { name: "글 올리기" });
  fireEvent.click(save); fireEvent.click(save);
  expect(mocks.post).toHaveBeenCalledTimes(1);
  fireEvent.change(input("본문"), { target: { value: "저장 중 추가한 원고" } });
  mocks.get.mockResolvedValue({ items: [created], hasMore: false, nextCursor: null });
  await act(async () => { pending.resolve(created); });
  expect(input("제목").value).toBe("보낸 제목");
  expect(input("본문").value).toBe("저장 중 추가한 원고");
  expect(input("태그 (선택)").value).toBe("테스트");
  await waitFor(() => expect(localStorage.getItem(fanCafeDraftStorageKey("member-a", "pencafe", "board-a"))).toContain("저장 중 추가한 원고"));
  expect(mocks.created).toHaveBeenCalledTimes(1);
});

it("제목과 본문을 연달아 쓸 때는 마지막 원고만 저장하고 비우면 이전 타이머도 취소한다", () => {
  vi.useFakeTimers();
  try {
    const key = fanCafeDraftStorageKey("member-a", "pencafe", "board-a");
    render(panel());
    fill();
    act(() => { vi.advanceTimersByTime(799); });
    expect(localStorage.getItem(key)).toBeNull();
    fireEvent.change(input("본문"), { target: { value: "두 번째 문장" } });
    act(() => { vi.advanceTimersByTime(799); });
    expect(localStorage.getItem(key)).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(JSON.parse(localStorage.getItem(key) ?? "null")).toMatchObject({ title: "보낸 제목", text: "두 번째 문장" });
    fill("", "");
    expect(localStorage.getItem(key)).toBeNull();
    act(() => { vi.advanceTimersByTime(800); });
    expect(localStorage.getItem(key)).toBeNull();
  } finally { cleanup(); vi.useRealTimers(); }
});

it("미변경 제출은 성공 후만 비우고 실패한 원고는 다시 저장한다", async () => {
  mocks.post.mockRejectedValueOnce(new Error("offline")); render(panel()); fill();
  fireEvent.click(screen.getByRole("button", { name: "글 올리기" }));
  await screen.findByRole("alert"); expect(input("본문").value).toBe("보낸 내용");
  await waitFor(() => expect(localStorage.getItem(fanCafeDraftStorageKey("member-a", "pencafe", "board-a")))
    .toContain("보낸 내용"), { timeout: 3000 });
  mocks.post.mockResolvedValueOnce(created);
  fireEvent.click(screen.getByRole("button", { name: "글 올리기" }));
  await waitFor(() => expect(input("본문").value).toBe(""));
  expect(input("제목").value).toBe("");
  expect(localStorage.getItem(fanCafeDraftStorageKey("member-a", "pencafe", "board-a"))).toBeNull();
});

it("store 동기화 전 native 계정 전환에도 이전 저장 응답과 초안을 새 계정에 적용하지 않는다", async () => {
  const pending = deferred<typeof created>(); mocks.post.mockReturnValue(pending.promise);
  render(panel()); fill(); fireEvent.click(screen.getByRole("button", { name: "글 올리기" }));
  act(() => switchActor("member-b"));
  expect(input("본문").value).toBe(""); fill("B의 제목", "B의 원고");
  await act(async () => { pending.resolve(created); });
  expect(input("본문").value).toBe("B의 원고");
  expect(screen.queryByText(created.title, { selector: "article" })).toBeNull();
  expect(mocks.created).not.toHaveBeenCalled();
  expect(localStorage.getItem(fanCafeDraftStorageKey("member-a", "pencafe", "board-a"))).toContain("보낸 내용");
});

it("다른 보드의 새 입력을 보호하고 돌아오면 이전 기기 원고를 명시적으로 복원한다", async () => {
  const pending = deferred<typeof created>(); mocks.post.mockReturnValue(pending.promise);
  const view = render(panel()); fill(); fireEvent.click(screen.getByRole("button", { name: "글 올리기" }));
  view.rerender(panel("board-b")); expect(input("본문").value).toBe(""); fill("새 보드", "다른 보드 내용");
  await act(async () => { pending.resolve(created); });
  expect(input("본문").value).toBe("다른 보드 내용"); expect(mocks.created).not.toHaveBeenCalled();
  view.rerender(panel());
  expect(input("본문").value).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "이어쓰기" }));
  expect(input("본문").value).toBe("보낸 내용");
});

it("복원 안내를 열어 둔 채 새로 쓰기 시작해도 새 원고의 기기 저장을 멈추지 않는다", async () => {
  const key = fanCafeDraftStorageKey("member-a", "pencafe", "board-a");
  localStorage.setItem(key, JSON.stringify({ title: "저장된 제목", text: "예전 원고", tags: "", composeKind: "talk", savedAt: "" }));
  const view = render(panel());
  expect(screen.getByRole("button", { name: "이어쓰기" })).toBeTruthy();
  fill("새 원고 제목", "복원하지 않고 새로 쓴 글");
  expect(screen.queryByRole("button", { name: "이어쓰기" })).toBeNull();
  view.unmount();
  expect(localStorage.getItem(key)).toContain("복원하지 않고 새로 쓴 글");
  render(panel()); fireEvent.click(screen.getByRole("button", { name: "이어쓰기" }));
  expect(input("본문").value).toBe("복원하지 않고 새로 쓴 글");
});

it("동일 범위 갱신은 읽은 페이지를 검증하고 focus·차단 변경은 첫 페이지로 돌아가며 입력을 보존한다", async () => {
  const first = { ...created, id: "first", title: "첫 페이지" };
  const second = { ...created, id: "second", title: "이전 두 번째 페이지" };
  const replacement = { ...created, id: "replacement", title: "현재 두 번째 페이지" };
  let refreshed = false;
  mocks.get.mockImplementation(async (url: string) => new URL(url, "https://local.invalid").searchParams.has("cursor")
    ? { items: [refreshed ? replacement : second], hasMore: false, nextCursor: null }
    : { items: [first], hasMore: true, nextCursor: "page-two" });
  render(panel()); await screen.findByText("첫 페이지");
  fireEvent.click(screen.getByRole("button", { name: /더 보기|더 불러오기/u }));
  await screen.findByText("이전 두 번째 페이지"); fill("작성 중", "집중한 원고");
  refreshed = true; refreshFeed();
  await screen.findByText("현재 두 번째 페이지");
  expect(screen.queryByText("이전 두 번째 페이지")).toBeNull();
  expect(input("본문").value).toBe("집중한 원고");
  const before = mocks.get.mock.calls.length;
  await act(async () => { await runMemberBlockMutation("other-writer", true, async () => ({ userId: "other-writer", blocked: true })); });
  await waitFor(() => expect(mocks.get.mock.calls.length).toBe(before + 1));
  expect(screen.queryByText("현재 두 번째 페이지")).toBeNull();
  expect(input("본문").value).toBe("집중한 원고");
  fireEvent.click(await screen.findByRole("button", { name: "더 보기" }));
  await screen.findByText("현재 두 번째 페이지");
  const beforeFocus = mocks.get.mock.calls.length;
  fireEvent.focus(window);
  await waitFor(() => expect(mocks.get.mock.calls.length).toBe(beforeFocus + 1));
  expect(screen.queryByText("현재 두 번째 페이지")).toBeNull();
  expect(input("본문").value).toBe("집중한 원고");
});

it("focus 재검증 실패나 이전 요청의 늦은 응답이 이전 글을 복원하지 않으며 작성 원고는 유지한다", async () => {
  mocks.get.mockResolvedValue({ items: [created], hasMore: false, nextCursor: null });
  render(panel()); await screen.findByText(created.title, { selector: "article" }); fill("작성 중", "현재 원고");
  const previous = deferred<{ items: typeof created[]; hasMore: boolean; nextCursor: null }>();
  mocks.get.mockReturnValueOnce(previous.promise).mockRejectedValueOnce(new Error("focus offline"));
  refreshFeed(); fireEvent.focus(window);
  expect(screen.queryByText(created.title, { selector: "article" })).toBeNull();
  await screen.findByRole("alert");
  await act(async () => { previous.resolve({ items: [created], hasMore: false, nextCursor: null }); });
  expect(screen.queryByText(created.title, { selector: "article" })).toBeNull();
  expect(input("본문").value).toBe("현재 원고");
});


it("복원한 기존 글을 게시해도 아직 적용하지 않은 창작 초안을 게시 완료로 처리하지 않는다", async () => {
  const key = fanCafeDraftStorageKey("member-a", "pencafe", "board-a");
  localStorage.setItem(key, JSON.stringify({ title: "기존 원고", text: "이전 작성 본문", tags: "", composeKind: "talk", savedAt: "" }));
  const incomingPosted = vi.fn();
  mocks.post.mockResolvedValue(created);
  render(<MemoryRouter><FanCafePanel scope="pencafe" targetId="board-a" targetLabel="카페 A"
    incomingDraft={{ id: "incoming-work", title: "새 작품", text: "아직 공유하지 않은 창작 내용", images: [], composeKind: "fanart" }}
    onIncomingPostCreated={incomingPosted} onTopLevelPostCreated={mocks.created} /></MemoryRouter>);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "작성 화면으로 가져오기" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "이어쓰기" }));
  fireEvent.click(screen.getByRole("button", { name: "글 올리기" }));
  await waitFor(() => expect(mocks.created).toHaveBeenCalledTimes(1));
  expect(incomingPosted).not.toHaveBeenCalled();
});

it("실제로 적용한 창작 원고의 제출만 알리고 제출 중 새 입력을 그대로 남긴다", async () => {
  const pending = deferred<typeof created>();
  mocks.post.mockReturnValue(pending.promise);
  const incomingPosted = vi.fn();
  render(<MemoryRouter><FanCafePanel scope="pencafe" targetId="board-a" targetLabel="카페 A"
    incomingDraft={{ id: "incoming-work", title: "새 작품", text: "선택한 창작 내용", images: [], composeKind: "fanart" }}
    onIncomingPostCreated={incomingPosted} /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "작성 화면으로 가져오기" }));
  fireEvent.click(screen.getByRole("button", { name: "글 올리기" }));
  fireEvent.click(screen.getByRole("button", { name: "작성으로 돌아가기" }));
  fill("다음 글", "게시 대기 중 입력한 새 원고");
  await act(async () => pending.resolve(created));
  expect(incomingPosted).toHaveBeenCalledTimes(1);
  expect(input("본문").value).toBe("게시 대기 중 입력한 새 원고");
  expect(input("제목").value).toBe("다음 글");
});
