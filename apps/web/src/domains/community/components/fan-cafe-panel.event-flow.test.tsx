// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { CalendarDays } from "lucide-react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { FanCafePanel } from "./fan-cafe-panel";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  userId: null as string | null,
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => mocks.userId, getAuthSessionRevision: () => 0, listeners: new Set<() => void>(),
}));
vi.mock("@/platform/api", () => ({
  api: { get: mocks.get, post: mocks.post },
  getApiErrorMessage: async () => "잠시 후 다시 시도해 주세요.",
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: { userId: string | null; sessionToken: string | null }) => unknown) =>
    selector({ userId: mocks.userId, sessionToken: mocks.userId }),
}));
vi.mock("@/shared/hooks/use-celebrate", () => ({ useCelebrate: () => vi.fn() }));
vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({ CampusObjectSource: () => null }));

beforeEach(() => { vi.clearAllMocks(); mocks.userId = null; });
afterEach(cleanup);

const event = {
  id: "example-event",
  kind: "event",
  scope: "pencafe",
  targetId: "community-events",
  targetLabel: "이벤트 게시판",
  author: { id: "fixture-author", name: "전시 주최자" },
  title: "도시 연재 전시",
  text: "전시 장소와 신청 방법",
  images: [],
  tags: [],
  replyCount: 0,
  createdAt: "2026-10-03T00:00:00.000Z",
};

function renderFeed(feedFirst = true) {
  return render(<MemoryRouter initialEntries={["/community/events"]}>
    <FanCafePanel scope="pencafe" targetId="community-events" targetLabel="이벤트 게시판" initialKind="event" feedFirst={feedFirst}
      emptyGuide={{ icon: CalendarDays, title: "행사 글 없음 안내", description: "행사 날짜와 장소를 적어 주세요.", primary: { href: "#fan-cafe-composer", label: "작성 조건 보기" } }} />
  </MemoryRouter>);
}

function requestParams() {
  return new URL(String(mocks.get.mock.lastCall?.[0]), "https://local.invalid").searchParams;
}

it("게스트의 공개 피드가 로그인 영역 앞에 있고 첫 응답이 실패하면 재시도를 제공한다", async () => {
  mocks.get.mockRejectedValueOnce(new Error("fixture outage"));
  const { container } = renderFeed();
  const alert = await screen.findByRole("alert");
  const composer = container.querySelector("#fan-cafe-composer");
  if (!composer) throw new Error("게스트 작성 안내 목표 누락");
  expect(composer.getAttribute("tabindex")).toBe("-1");
  expect(alert.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(requestParams().get("targetId")).toBe("community-events");
  expect(requestParams().get("kind")).toBe("event");
  expect(screen.queryByText("행사 글 없음 안내")).toBeNull();
  mocks.get.mockResolvedValueOnce({ items: [event], hasMore: false, nextCursor: null });
  fireEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
  const result = await screen.findByRole("link", { name: event.title });
  expect(result.getAttribute("href")).toBe("/community/post/example-event");
  expect(result.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(mocks.post).not.toHaveBeenCalled();
});

it("행사 기본 필터의 빈 응답은 작성 안내를 보여 주고 검색 초기화로 돌아온다", async () => {
  mocks.get.mockResolvedValue({ items: [], hasMore: false, nextCursor: null });
  renderFeed();
  await screen.findByText("행사 글 없음 안내");
  const compose = screen.getByRole("link", { name: "작성 조건 보기" });
  expect(compose.getAttribute("href")).toBe("/community/events#fan-cafe-composer");
  fireEvent.change(screen.getByRole("textbox", { name: /팬카페 글 검색/u }), { target: { value: "전시" } });
  fireEvent.click(await screen.findByRole("button", { name: "검색 조건 초기화" }));
  await screen.findByText("행사 글 없음 안내");
  expect(requestParams().get("kind")).toBe("event");
  expect(requestParams().has("q")).toBe(false);
});

it("기본 표시 모드의 작성 영역은 기존처럼 게시물 앞에 둔다", async () => {
  mocks.userId = "fixture-writer";
  mocks.get.mockResolvedValueOnce({ items: [event], hasMore: false, nextCursor: null });
  const { container } = renderFeed(false);
  const result = await screen.findByRole("link", { name: event.title });
  const composer = container.querySelector("#fan-cafe-composer");
  if (!composer) throw new Error("기본 작성 영역 누락");
  expect(composer.compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
