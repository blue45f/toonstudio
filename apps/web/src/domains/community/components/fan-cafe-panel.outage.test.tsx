// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useNavigate, useSearchParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FanCafePanel } from "./fan-cafe-panel";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  state: { userId: null as string | null, sessionToken: null as string | null },
}));

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => mocks.state.userId, getAuthSessionRevision: () => 0, listeners: new Set<() => void>(),
}));
vi.mock("@/platform/api", () => ({
  api: { get: mocks.get, post: vi.fn() },
  getApiErrorMessage: async () =>
    "일부 온라인 기능을 일시적으로 사용할 수 없어요.",
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
}));
vi.mock("@/shared/hooks/use-celebrate", () => ({ useCelebrate: () => vi.fn() }));
vi.mock("@/shared/components/spatial-campus/CampusObjectSource", () => ({
  CampusObjectSource: () => null,
}));

/** 이름표를 열어 항목 하나를 고른다. */
function pick(trigger: RegExp, role: "menuitem" | "menuitemcheckbox", name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: trigger }), { key: "Enter" });
  fireEvent.click(screen.getByRole(role, { name }));
}
const FEED = /글 갈래와 정렬/u;
const TAGS = /태그(: #.+)?$/u;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.state.userId = null;
  mocks.state.sessionToken = null;
});
afterEach(cleanup);

function renderPanel() {
  return render(
    <MemoryRouter initialEntries={["/community"]}>
      <FanCafePanel scope="all" targetLabel="통합" />
    </MemoryRouter>,
  );
}

describe("FanCafePanel outage states", () => {
  it("shows a load failure without claiming there are no posts", async () => {
    mocks.get.mockRejectedValueOnce(new Error("unavailable"));

    renderPanel();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("현재 글이 없다는 뜻은 아닙니다");
    expect(screen.queryByText("아직 팬카페 글이 없어요.")).toBeNull();
    expect(within(alert).getByRole("button")).toBeTruthy();
  });

  it("shows the true empty state only after a successful empty response", async () => {
    mocks.get.mockResolvedValueOnce({ items: [], hasMore: false, nextCursor: null });

    renderPanel();

    await waitFor(() => {
      expect(screen.getByText("아직 글이 없어요")).toBeTruthy();
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

vi.mock("./fan-cafe-post-card", () => ({ default: ({ post }: { post: { title: string } }) => <article>{post.title}</article> }));
const cachedPost = { id: "cached", title: "이미 읽던 대화", tags: ["구도"], createdAt: "2026-09-28T00:00:00.000Z", replyCount: 0 };
describe("목록 복구와 필터 유지", () => {
  it("새로고침 실패가 마지막 대화를 숨기지 않는다", async () => {
    mocks.get.mockResolvedValueOnce({ items: [cachedPost], hasMore: false, nextCursor: null });
    renderPanel();
    await screen.findByText(cachedPost.title);
    mocks.get.mockRejectedValueOnce(new Error("offline"));
    pick(FEED, "menuitem", "새로고침");
    await screen.findByText("최신 글을 확인하지 못해 마지막으로 불러온 목록을 표시해요.");
    expect(screen.getByText(cachedPost.title)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("태그 숫자는 같은 글의 중복 태그를 한 번만 세고 현재 정렬을 다시 눌러도 목록을 유지한다", async () => {
    mocks.get.mockResolvedValueOnce({
      items: [{ ...cachedPost, tags: ["#구도", "구도"] }, { ...cachedPost, id: "other", title: "두 번째 글" }],
      hasMore: false, nextCursor: null,
    });
    render(<MemoryRouter><FanCafePanel scope="all" targetLabel="통합" compact hideSpaceGuide /></MemoryRouter>);
    await screen.findByText(/불러온 글 2개/u);
    fireEvent.keyDown(screen.getByRole("button", { name: TAGS }), { key: "Enter" });
    expect(screen.getByRole("menuitemcheckbox", { name: "#구도 2" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    const count = mocks.get.mock.calls.length;
    pick(FEED, "menuitemcheckbox", "최신순");
    pick(FEED, "menuitemcheckbox", "전체");
    expect(screen.getByText(/불러온 글 2개/u)).toBeTruthy();
    expect(mocks.get).toHaveBeenCalledTimes(count);
  });

  it("태그 검색 결과가 비어도 선택을 유지하고 초기화할 수 있다", async () => {
    mocks.get.mockResolvedValueOnce({ items: [cachedPost], hasMore: false, nextCursor: null });
    renderPanel();
    await screen.findByRole("button", { name: TAGS });
    mocks.get.mockResolvedValueOnce({ items: [], hasMore: false, nextCursor: null });
    pick(TAGS, "menuitemcheckbox", "#구도 1");
    await screen.findByText("조건에 맞는 글이 없어요.");
    // 단추에는 고른 태그가 적히고, 목록에서도 켜져 있다.
    const tags = screen.getByRole("button", { name: TAGS });
    expect(tags.textContent).toBe("#구도");
    fireEvent.keyDown(tags, { key: "Enter" });
    expect(screen.getByRole("menuitemcheckbox", { name: "#구도 0" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    const url = new URL(String(mocks.get.mock.calls.at(-1)?.[0]), "https://local.invalid");
    expect(url.searchParams.get("tag")).toBe("구도");
    mocks.get.mockResolvedValueOnce({ items: [cachedPost], hasMore: false, nextCursor: null });
    fireEvent.click(screen.getByRole("button", { name: "검색 조건 초기화" }));
    await screen.findByText(cachedPost.title);
    expect(new URL(String(mocks.get.mock.calls.at(-1)?.[0]), "https://local.invalid").searchParams.has("tag")).toBe(false);
  });
});

it("바뀐 필터 요청이 실패하면 이전 조건의 글을 결과처럼 표시하지 않는다", async () => {
  mocks.get.mockResolvedValueOnce({ items: [cachedPost], hasMore: false, nextCursor: null });
  renderPanel();
  await screen.findByRole("button", { name: TAGS });
  mocks.get.mockRejectedValueOnce(new Error("필터 조회 실패"));
  pick(TAGS, "menuitemcheckbox", "#구도 1");
  await screen.findByRole("alert");
  expect(screen.queryByText(cachedPost.title)).toBeNull();
});

function RoutedSearchPanel() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  return <>
    <FanCafePanel scope="all" targetLabel="통합" compact hideSpaceGuide routeSearch={{
      query: params.get("q") ?? "",
      onChange: (query) => {
        const next = new URLSearchParams(params);
        if (query) next.set("q", query);
        else next.delete("q");
        setParams(next, { replace: true });
      },
    }} />
    <output data-testid="route-query">{params.get("q") ?? ""}</output>
    <button type="button" onClick={() => navigate(-1)}>검색 기록 뒤로</button>
  </>;
}

function renderRoutedSearch() {
  return render(<MemoryRouter initialEntries={["/community?q=이전", "/community?q=Alpha"]}><RoutedSearchPanel /></MemoryRouter>);
}

function requestQuery(href: unknown) {
  return new URL(String(href), "https://local.invalid").searchParams;
}

describe("통합 커뮤니티 주소 검색", () => {
  it("공유 주소 첫 조회에 검색어를 넣고 조합 중에는 변경하지 않으며 지우면 입력으로 돌아간다", async () => {
    mocks.get.mockResolvedValue({ items: [], hasMore: false, nextCursor: null });
    renderRoutedSearch();
    const field = screen.getByRole("textbox", { name: /팬카페 글 검색/u });
    expect(field).toHaveProperty("value", "Alpha");
    expect(requestQuery(mocks.get.mock.calls[0]?.[0]).get("q")).toBe("alpha");
    expect(requestQuery(mocks.get.mock.calls[0]?.[0]).get("scope")).toBe("all");

    fireEvent.compositionStart(field);
    fireEvent.change(field, { target: { value: "별" } });
    await act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, 230)); });
    expect(screen.getByTestId("route-query").textContent).toBe("Alpha");
    expect(mocks.get).toHaveBeenCalledOnce();

    fireEvent.change(field, { target: { value: "별무리" } });
    fireEvent.compositionEnd(field);
    await waitFor(() => {
      expect(screen.getByTestId("route-query").textContent).toBe("별무리");
      expect(requestQuery(mocks.get.mock.lastCall?.[0]).get("q")).toBe("별무리");
    });

    fireEvent.click(screen.getByRole("button", { name: "검색어 지우기" }));
    expect(document.activeElement).toBe(field);
    expect(screen.getByTestId("route-query").textContent).toBe("");
    expect(requestQuery(mocks.get.mock.lastCall?.[0]).has("q")).toBe(false);
  });

  it("뒤로 가면 새 입력이 이전 주소를 덮지 않고 예전 커서 응답은 결과에 섞이지 않는다", async () => {
    const stalePost = { ...cachedPost, id: "stale", title: "이전 커서의 글" };
    const restoredPost = { ...cachedPost, id: "restored", title: "복귀 검색 결과" };
    let resolveStale = (_value: { items: unknown[]; nextCursor: null; hasMore: boolean }) => {};
    const stale = new Promise<{ items: unknown[]; nextCursor: null; hasMore: boolean }>((resolve) => { resolveStale = resolve; });
    mocks.get.mockImplementation((href) => {
      const query = requestQuery(href);
      if (query.get("cursor")) return stale;
      if (query.get("q") === "이전") return Promise.resolve({ items: [restoredPost], hasMore: false, nextCursor: null });
      return Promise.resolve({ items: [cachedPost], hasMore: true, nextCursor: "next-alpha" });
    });
    renderRoutedSearch();
    await screen.findByText(cachedPost.title);
    fireEvent.click(screen.getByRole("button", { name: /더 보기/u }));
    const cursorSignal: AbortSignal | undefined = mocks.get.mock.lastCall?.[1]?.signal;
    expect(requestQuery(mocks.get.mock.lastCall?.[0]).get("cursor")).toBe("next-alpha");

    const field = screen.getByRole("textbox", { name: /팬카페 글 검색/u });
    fireEvent.change(field, { target: { value: "아직 적용하지 않은 입력" } });
    fireEvent.click(screen.getByRole("button", { name: "검색 기록 뒤로" }));
    await screen.findByText(restoredPost.title);
    expect(field).toHaveProperty("value", "이전");
    expect(cursorSignal?.aborted).toBe(true);
    await act(async () => {
      resolveStale({ items: [stalePost], hasMore: false, nextCursor: null });
      await new Promise<void>((resolve) => setTimeout(resolve, 230));
    });
    expect(screen.queryByText(stalePost.title)).toBeNull();
    expect(screen.queryByText(cachedPost.title)).toBeNull();
    expect(screen.getByTestId("route-query").textContent).toBe("이전");
    expect(mocks.get.mock.calls.every(([href]) => requestQuery(href).get("q") !== "아직 적용하지 않은 입력")).toBe(true);
  });
  it("주소와 필터가 같아도 계정 전환 후 이전 응답을 최근 글로 합치지 않는다", async () => {
    const accountBPost = { ...cachedPost, id: "second", title: "새 계정 응답" };
    mocks.state.userId = "fixture-a";
    mocks.state.sessionToken = "fixture-a";
    mocks.get.mockResolvedValueOnce({ items: [cachedPost], hasMore: false, nextCursor: null });
    const tree = <MemoryRouter initialEntries={["/community?q=Alpha"]}><RoutedSearchPanel /></MemoryRouter>;
    const { rerender } = render(tree);
    await screen.findByText(cachedPost.title);

    mocks.state.userId = "fixture-b";
    mocks.state.sessionToken = "fixture-b";
    mocks.get.mockResolvedValueOnce({ items: [accountBPost], hasMore: false, nextCursor: null });
    rerender(<MemoryRouter initialEntries={["/community?q=Alpha"]}><RoutedSearchPanel /></MemoryRouter>);
    await screen.findByText(accountBPost.title);
    expect(screen.queryByText(cachedPost.title)).toBeNull();
  });

});

it("갈래와 정렬은 이름표 하나에서 고르고, 고른 값이 이름표에 적혀 같은 조건으로 요청한다", async () => {
  mocks.get.mockResolvedValue({ items: [cachedPost], hasMore: false, nextCursor: null });
  renderPanel();
  await screen.findByText(cachedPost.title);
  expect(screen.getByRole("button", { name: FEED }).textContent).toBe("갈래");
  pick(FEED, "menuitemcheckbox", "코스프레");
  pick(FEED, "menuitemcheckbox", "인기순");
  await waitFor(() => {
    const query = new URL(String(mocks.get.mock.calls.at(-1)?.[0]), "https://local.invalid").searchParams;
    expect([query.get("kind"), query.get("sort")]).toEqual(["cosplay", "popular"]);
  });
  expect(screen.getByRole("button", { name: FEED }).textContent).toBe("코스프레 · 인기순");
});
