// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { CommunityEventsPage } from "./CommunityEventsPage";

// 레이아웃 검증은 게시물의 서버 권한이나 실제 작성 성공을 대신하지 않는다.
const auth = vi.hoisted(() => ({ requestOpen: vi.fn(), userId: null as string | null }));
vi.mock("@/shared/lib/store", () => ({
  useApp: (select: (state: { userId: string | null }) => unknown) => select({ userId: auth.userId }),
}));
vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen: auth.requestOpen,
}));
vi.mock("./components/community-events-board", () => ({ CommunityEventsBoard: () => <div data-testid="event-board">행사 일정</div> }));
vi.mock("./components/fan-cafe-panel", () => ({
  FanCafePanel: ({ scope, targetId, initialKind, feedFirst }: { scope: string; targetId: string; initialKind: string; feedFirst?: boolean }) =>
    <div data-testid="event-feed" data-scope={scope} data-target={targetId} data-kind={initialKind} data-feed-first={feedFirst} />,
}));

afterEach(() => {
  cleanup();
  auth.requestOpen.mockClear();
  auth.userId = null;
});

function renderEvents() {
  return render(<MemoryRouter initialEntries={["/community/events"]}><CommunityEventsPage /></MemoryRouter>);
}
function detailsFor(label: string) {
  const summary = screen.getByText(label, { selector: "summary strong" }).closest("summary");
  const details = summary?.closest("details");
  if (!summary || !details) throw new Error("접기 영역 누락");
  return { summary, details };
}

function openMore() { fireEvent.keyDown(screen.getAllByRole("button", { name: "더보기" })[0]!, { key: "Enter" }); }
function menuItem(name: string | RegExp) { return screen.getByRole("menuitem", { name }); }

it("커뮤니티 행사 글을 공식 일정과 보조 안내보다 먼저 보여 준다", () => {
  renderEvents();
  const feed = screen.getByTestId("event-feed");
  expect(feed.dataset).toMatchObject({ scope: "pencafe", target: "community-events", kind: "event", feedFirst: "true" });
  expect(feed.closest("details")).toBeNull();
  expect(screen.getByText("글에 표시된 날짜는 게시일이에요.")).toBeTruthy();

  const schedule = detailsFor("운영팀 공식 일정 보기");
  const guide = detailsFor("게시판 이용 안내 · 다른 행사 찾기");
  expect(schedule.details.open).toBe(false);
  expect(guide.details.open).toBe(false);
  expect(feed.compareDocumentPosition(schedule.summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(feed.compareDocumentPosition(guide.summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(schedule.details.contains(screen.getByTestId("event-board"))).toBe(true);
  fireEvent.click(schedule.summary);
  expect(schedule.details.open).toBe(true);
  expect(guide.details.open).toBe(false);
  fireEvent.click(guide.summary);
  expect(within(guide.details).getByRole("link", { name: "공식 이벤트 보기" }).getAttribute("href")).toBe("/events");
  expect(within(guide.details).getByRole("link", { name: "글쓰기 조건 보기" }).getAttribute("href")).toBe("/community/events#fan-cafe-composer");
  expect(within(guide.details).getByRole("link", { name: "팬덤 · 코스프레 허브" }).getAttribute("href")).toBe("/ecosystem/fandom");
});

it("게스트는 로그인 모달을 열고 공식 행사로 바로 갈 수 있다", () => {
  renderEvents();
  const login = screen.getByRole("button", { name: "열기" });
  login.focus();
  fireEvent.click(login);
  expect(auth.requestOpen).toHaveBeenCalledWith({ reason: "protected-action", source: "community-events", mode: "login" });
  expect(document.activeElement).toBe(login);
  openMore();
  expect(menuItem("운영팀 공식 이벤트").getAttribute("href")).toBe("/events");
});

it("로그인 상태의 첫 행동은 현재 행사 작성 위치를 연다", () => {
  auth.userId = "fixture-writer";
  renderEvents();
  expect(screen.getByRole("link", { name: "열기" }).getAttribute("href")).toBe("#fan-cafe-composer");
  expect(screen.queryByRole("button", { name: "열기" })).toBeNull();
  expect(auth.requestOpen).not.toHaveBeenCalled();
});
