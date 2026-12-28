// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Title } from "@/shared/lib/types";

import { DiscoverRecentShelf, DISCOVER_RECENT_LIMIT } from "./DiscoverRecentShelf";

const mocks = vi.hoisted(() => ({ recentlyViewed: [] as string[], hydrated: true, read: vi.fn(), reload: vi.fn() }));
vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: { recentlyViewed: string[] }) => unknown) => selector({ recentlyViewed: mocks.recentlyViewed }),
  useHydrated: () => mocks.hydrated,
}));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: mocks.read }));
// 로컬 대체 데이터 계약은 전용 테스트에서 다루며 여기서는 표시 상태와 방문 순서를 검증한다.
vi.mock("./local-catalog-fallback", () => ({ useLocalCatalogFallback: (_url: string | null, resource: unknown) => resource }));

function title(id: string, type: Title["type"] = "webtoon"): Title {
  return { id, slug: id, title: `작품-${id}`, type } as Title;
}
function state(overrides: { data?: { items: Title[] } | null; loading?: boolean; error?: string | null } = {}) {
  mocks.read.mockReturnValue({ data: null, loading: false, error: null, reload: mocks.reload, ...overrides });
}
function renderShelf() { return render(<MemoryRouter><DiscoverRecentShelf /></MemoryRouter>); }
beforeEach(() => { mocks.read.mockReset(); mocks.reload.mockReset(); mocks.recentlyViewed = []; mocks.hydrated = true; state(); });
afterEach(cleanup);

describe("DiscoverRecentShelf", () => {
  it("기기에 방문 기록이 없거나 아직 복원 전이면 요청하지 않고 숨긴다", () => {
    const view = renderShelf();
    expect(mocks.read).toHaveBeenCalledWith(null, expect.any(String));
    expect(view.container.textContent).toBe("");
    mocks.hydrated = false;
    mocks.recentlyViewed = ["private"];
    view.rerender(<MemoryRouter><DiscoverRecentShelf /></MemoryRouter>);
    expect(mocks.read).toHaveBeenLastCalledWith(null, expect.any(String));
    expect(view.container.textContent).toBe("");
  });

  it("원래 방문 순서와 작품 ID를 유지하고 읽기 진도로 꾸미지 않는다", () => {
    mocks.recentlyViewed = ["b", "a"];
    state({ data: { items: [title("a"), title("b")] } });
    renderShelf();
    expect(mocks.read).toHaveBeenCalledWith(`/api/titles?ids=${encodeURIComponent("b,a")}`, expect.any(String));
    const list = screen.getByRole("list", { name: "최근 본 작품" });
    const links = within(list).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/title/b", "/title/a"]);
    expect(links.map((a) => a.querySelector("strong")?.textContent)).toEqual(["작품-b", "작품-a"]);
    expect(screen.getByRole("link", { name: /내 서재/ }).getAttribute("href")).toBe("/library");
    expect(screen.queryByText(/이어서 읽기|% 읽음|저장됨/u)).toBeNull();
    expect(document.querySelector('a[href*="/read/"]')).toBeNull();
  });

  it("혼합 방문 기록에서는 웹툰만 원래 순서대로 표시하고 다른 작품 기록은 지우지 않는다", () => {
    mocks.recentlyViewed = ["b", "novel", "a"];
    state({ data: { items: [title("novel", "webnovel"), title("a"), title("b")] } });
    renderShelf();
    const list = screen.getByRole("list", { name: "최근 본 작품" });
    expect(within(list).getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(["/title/b", "/title/a"]);
    expect(mocks.recentlyViewed).toEqual(["b", "novel", "a"]);
  });

  it("웹툰 아닌 기록만 정상 확인되면 빈 최근 작품 선반을 만들지 않는다", () => {
    mocks.recentlyViewed = ["novel"];
    state({ data: { items: [title("novel", "webnovel")] } });
    renderShelf();
    expect(screen.queryByRole("heading", { name: "최근 본 작품" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("불러오기 실패는 빈 기록으로 숨기지 않고 동일 요청을 재시도한다", () => {
    mocks.recentlyViewed = ["a"];
    state({ error: "실패" });
    const view = renderShelf();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("불러오지 못했어요");
    fireEvent.click(within(alert).getByRole("button", { name: "다시 시도" }));
    expect(mocks.reload).toHaveBeenCalledTimes(1);
    expect(mocks.recentlyViewed).toEqual(["a"]);
    state({ data: { items: [title("a")] } });
    view.rerender(<MemoryRouter><DiscoverRecentShelf /></MemoryRouter>);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("link", { name: /작품-a.*작품으로 돌아가기/u }).getAttribute("href")).toBe("/title/a");
  });

  it("로딩과 응답에 작품이 없는 상태를 구분하며 서재 출구는 유지한다", () => {
    mocks.recentlyViewed = ["a"];
    state({ loading: true });
    const view = renderShelf();
    expect(screen.getByRole("status", { name: "최근 본 작품을 불러오는 중" }).getAttribute("aria-busy")).toBe("true");
    state({ data: { items: [] } });
    view.rerender(<MemoryRouter><DiscoverRecentShelf /></MemoryRouter>);
    expect(screen.queryByRole("status", { name: "최근 본 작품을 불러오는 중" })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("이전에 본 작품 정보를 찾을 수 없어요");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("link", { name: /내 서재/ }).getAttribute("href")).toBe("/library");
  });

  it("기기 방문 목록은 최대 24개 조회하고 웹툰 최대 10개만 표시한다", () => {
    mocks.recentlyViewed = Array.from({ length: 26 }, (_, i) => `work-${i}`);
    state({ data: { items: mocks.recentlyViewed.map(id => title(id)) } });
    renderShelf();
    expect(mocks.read).toHaveBeenCalledWith(`/api/titles?ids=${encodeURIComponent(mocks.recentlyViewed.slice(0, 24).join(","))}`, expect.any(String));
    expect(within(screen.getByRole("list", { name: "최근 본 작품" })).getAllByRole("link")).toHaveLength(DISCOVER_RECENT_LIMIT);
  });
  it("최근 비웹툰 열 건 다음에 본 웹툰도 빠뜨리지 않는다", () => {
    const novels = Array.from({ length: 10 }, (_, i) => title(`novel-${i}`, "webnovel"));
    mocks.recentlyViewed = [...novels.map(({ id }) => id), "webtoon-last"];
    state({ data: { items: [title("webtoon-last"), ...novels] } });
    renderShelf();
    const links = within(screen.getByRole("list", { name: "최근 본 작품" })).getAllByRole("link");
    expect(links.map(link => link.getAttribute("href"))).toEqual(["/title/webtoon-last"]);
    expect(mocks.recentlyViewed).toHaveLength(11);
  });
  it("갱신 오류가 나도 이미 받은 최근 작품은 지우지 않는다", () => {
    mocks.recentlyViewed = ["a"];
    state({ data: { items: [title("a")] }, error: "갱신 실패" });
    renderShelf();
    expect(screen.getByRole("alert").textContent).toContain("불러오지 못했어요");
    expect(screen.getByRole("link", { name: /작품-a.*작품으로 돌아가기/u }).getAttribute("href")).toBe("/title/a");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("표지가 없는 최근 작품 썸네일에 중복 제목·배지를 넣지 않고 동심 곡률·1px 헤어라인·150ms 감속 가드를 적용한다", () => {
    mocks.recentlyViewed = ["no-cover"];
    state({ data: { items: [{ ...title("no-cover"), title: "달빛 기행", genres: ["판타지"], coverImage: undefined }] } });
    const { container } = renderShelf();
    const link = screen.getByRole("link", { name: /달빛 기행.*작품으로 돌아가기/u });
    expect(link.className).toContain("rounded-[0.875rem]");
    expect(link.className).toContain("duration-150");
    expect(link.className).toContain("motion-reduce:transition-none");
    expect(link.className).not.toContain("transition-all");

    const art = container.querySelector<HTMLElement>(".discover-recent-art");
    expect(art).not.toBeNull();
    expect(art?.className).toContain("rounded-lg");
    expect(art?.className).toContain("outline-1");
    expect(art?.className).toContain("-outline-offset-1");
    expect(art?.className).toContain("outline-black/10");
    expect(art?.className).toContain("dark:outline-white/10");
    expect(art?.className).toContain("[[data-theme=light]_&]:outline-black/10");
    expect(art?.textContent?.trim()).toBe("");
    expect(art?.querySelector('img[data-cover-fallback="true"]')).not.toBeNull();
    expect((link.textContent ?? "").split("달빛 기행").length - 1).toBe(1);
  });

});
