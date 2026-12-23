// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { COLLABORATION_LIST_TIMEOUT_MS, CollaborationBoardPage } from "./CollaborationBoardPage";

import type { CollaborationList, CollaborationPost } from "@toonstudio/contracts/collaboration";

const list = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<CollaborationList>>());
const plazaApi = vi.hoisted(() => ({ listPlazaParties: vi.fn(async () => ({ items: [] })) }));

vi.mock("@/platform/collaboration-client", () => ({
  collaborationClient: { list, save: vi.fn(async () => undefined) },
}));

// 진입 구조만 본다: 광장 패널은 마운트되면 광장 API를 한 번 부르는 가짜로 바꿔 끼운다
// (옛 패널이든 새 패널이든 이 시험은 같은 약속을 고정한다).
vi.mock("./hiring/MmorpgRecruitmentPlazaPanel", () => ({
  MmorpgRecruitmentPlazaPanel: function FakePlazaPanel() {
    useEffect(() => {
      void plazaApi.listPlazaParties();
    }, []);
    return (
      <section aria-label="구인 광장">
        <div data-testid="plaza-spatial-floor-canvas" />
      </section>
    );
  },
}));

const scrolledIds = vi.hoisted(() => [] as string[]);

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="collab-location">{location.pathname}{location.search}{location.hash}</output>;
}

function renderBoard(initialEntry = "/collaborate") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <CollaborationBoardPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

const originalScrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  list.mockReset();
  plazaApi.listPlazaParties.mockClear();
  scrolledIds.length = 0;
  Element.prototype.scrollIntoView = vi.fn(function record(this: Element, options?: boolean | ScrollIntoViewOptions) {
    expect(options).toEqual({ behavior: "instant", block: "start" });
    scrolledIds.push(this.id);
  });
});

afterEach(() => {
  cleanup();
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

function expectPlazaViewOnly() {
  expect(screen.getByTestId("collab-view-tab-plaza").getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByTestId("collab-view-tab-all").getAttribute("aria-pressed")).toBe("false");
  const plazaView = screen.getByTestId("collab-plaza-view");
  expect(plazaView.id).toBe("collab-suite-plaza");
  expect(plazaView.firstElementChild?.id).toBe("plaza");
  // 닻은 머리 높이를 다시 더하지 않는다(전역 scroll-padding이 이미 머리 높이를 비운다 — 두 번 더하면 머리 아래 빈 띠가 생긴다).
  expect(plazaView.className).not.toContain("scroll-mt-[var(--site-header-height");
  expect(document.getElementById("collab-view-switch")?.className).toContain("scroll-mt-3");
  expect(within(plazaView).getByTestId("plaza-spatial-floor-canvas")).toBeTruthy();
  // 보기 전환 줄 바로 아래에 직접: 접힘 상자·안내 띠·[광장으로 이동]이 없다.
  expect(plazaView.closest("details")).toBeNull();
  expect(screen.queryByTestId("collab-suite-disclosure-recruitment-plaza")).toBeNull();
  expect(screen.queryByTestId("collab-plaza-focus-banner")).toBeNull();
  expect(screen.queryByRole("button", { name: "광장으로 이동" })).toBeNull();
  expect(screen.getByTestId("collab-view-tab-plaza").closest("[role=group]")?.nextElementSibling).toBe(plazaView);
  // 공고 전용 조작은 광장 보기에서 렌더하지 않는다.
  expect(screen.queryByTestId("collaboration-quick-match-strip")).toBeNull();
  expect(screen.queryByRole("group", { name: "공고 종류" })).toBeNull();
  expect(screen.queryByRole("group", { name: "작업 분야로 거르기" })).toBeNull();
  expect(screen.queryByRole("searchbox", { name: "공고 검색어" })).toBeNull();
  expect(screen.queryByText("상세 조건")).toBeNull();
  expect(screen.queryByRole("region", { name: "공고 목록" })).toBeNull();
  // 화면의 채움 단추는 광장 안의 주 단추 하나뿐이라, 머리 카드 단추는 테두리형이다.
  // 광장 보기에서는 광장 안의 주 단추가 채움 단추라, 머리의 [올리기]는 더보기로 물러난다.
  expect(screen.queryByRole("link", { name: "올리기" })).toBeNull();
  expect(screen.getAllByTestId("plaza-spatial-floor-canvas")).toHaveLength(1);
  // 이미 광장 보기다: 머리 카드의 [구인 광장 보기]는 없고, 협업 도구의 광장 줄은 "지금 보는 곳"이다.
  openMore();
  expect(screen.queryByRole("menuitem", { name: "구인 광장" })).toBeNull();
  expect(menuItem("올리기").getAttribute("href")).toBe("/collaborate/new");
  fireEvent.keyDown(menuItem("올리기"), { key: "Escape" });
  expect(screen.getByTestId("collab-suite-jump-recruitment-plaza").getAttribute("aria-current")).toBe("true");
  // 광장 작업대 높이 식이 쓰는 위쪽 거리(보기 전환 줄 + 간격)를 진입 쪽이 준다.
  expect(plazaView.style.getPropertyValue("--plaza-top-offset")).toBe("calc(4.25rem + 1px)");
  // 전역 [id] scroll-margin 규칙에 밀리지 않게 인라인으로 머리 바로 아래에 세운다.
  expect((document.getElementById("collab-view-switch") as HTMLElement).style.scrollMarginTop).toBe("0.75rem");
}

function listing(id: string, deadline: string, overrides: Partial<CollaborationPost> = {}): CollaborationPost {
  return {
    id, title: id, author: { id: "creator", name: "작가" }, type: "commission", role: "ink", payType: "paid",
    workMode: "remote", status: "open", version: 1, hidden: false, saved: false, expired: false,
    createdAt: "2026-01-01", updatedAt: "2026-01-01",
    details: {
      deadline, location: "", genre: "", tools: ["CLIP"], portfolioUrl: "", description: "선화 보조",
      compensation: "", terms: "", deliverables: "회차", budgetMin: 5000, budgetMax: 8000, budgetUnit: "cut",
    },
    ...overrides,
  };
}

function openMore() { fireEvent.keyDown(screen.getAllByRole("button", { name: "더보기" })[0]!, { key: "Enter" }); }
function menuItem(name: string | RegExp) { return screen.getByRole("menuitem", { name }); }

describe("구인·의뢰 게시판 상태", () => {
  it("불러온 공고만 마감순으로 비교하고 비공개·마감·상시 접수를 구별한다", async () => {
    const items = [
      listing("상시", ""), listing("종료", "2026-01-01", { expired: true }), listing("다음", "2032-05-06"),
      listing("먼저", "2032-04-01", { saved: true }), listing("숨김", "2032-03-01", { hidden: true }),
    ];
    list.mockResolvedValue({ items, nextCursor: null, hasMore: false, canModerate: false });
    renderBoard("/collaborate?status=all#selection");
    await screen.findByRole("button", { name: "조건 비교" });
    const requests = list.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "조건 비교" }));
    const rail = screen.getByRole("region", { name: "공고 조건 비교" });
    expect(rail.tabIndex).toBe(0);
    const comparison = within(within(rail).getByRole("table", { name: "불러온 공고의 작업 조건" }));
    fireEvent.click(comparison.getByRole("button", { name: "마감일순" }));
    expect(comparison.getAllByRole("link").map((link) => link.textContent)).toEqual(["먼저", "다음", "상시", "종료", "숨김"]);
    expect(decodeURI(comparison.getByRole("link", { name: "먼저" }).getAttribute("href") ?? "")).toBe("/collaborate/먼저");
    expect(comparison.getByText("상시 접수")).toBeTruthy();
    expect(comparison.getByText("마감")).toBeTruthy();
    expect(comparison.getByText("운영자 비공개")).toBeTruthy();
    expect(comparison.getByRole("button", { name: "먼저 저장 취소" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "요약 보기" }));
    expect(screen.queryByRole("table", { name: "불러온 공고의 작업 조건" })).toBeNull();
    expect(items[0]?.id).toBe("상시");
    expect(list).toHaveBeenCalledTimes(requests);
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate?status=all#selection");
  });

  it("분야 변경 시 페이지 커서만 초기화하고 기존 복귀 주소를 유지한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard("/collaborate?cursor=old&from=studio#selection");
    fireEvent.click(screen.getByTestId("collab-filter-toggle"));
    const roles = within(screen.getByRole("group", { name: "작업 분야로 거르기" }));
    fireEvent.click(roles.getByRole("button", { name: "선화·펜선" }));
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate?from=studio&role=ink#selection");
    await screen.findByText("조건에 맞는 공고가 아직 없어요.");
  });

  it("구인 광장의 공개 대화와 프로젝트 작업실을 구분한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    expect(screen.queryByRole("link", { name: "작업실 찾기" })).toBeNull();
    openMore();
    fireEvent.click(menuItem("구인 광장"));

    expect(await screen.findByText(/대화는 광장 전체 또는 공고에 공개돼요/)).toBeTruthy();
    const workspaceLink = screen.getByRole("link", { name: "작업실 찾기" });
    expect(workspaceLink.getAttribute("href")).toBe("/studio");
    // 스튜디오 경계에서는 브라우저가 문서를 다시 열므로 jsdom에서는 목적지만 확인한다.
  });

  it("목록을 못 불러오면 막다른 안내 대신 재시도와 작성 예시를 함께 보여 준다", async () => {
    list.mockRejectedValueOnce(new Error("offline"));
    list.mockResolvedValueOnce({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading", { name: "공고 목록을 지금 불러올 수 없어요" })).toBeTruthy();
    const templateHrefs = within(alert).getAllByRole("link")
      .map((link) => link.getAttribute("href"))
      .filter((href): href is string => typeof href === "string" && href.startsWith("/collaborate/new"));
    expect(templateHrefs).toEqual([
      "/collaborate/new?template=ink",
      "/collaborate/new?template=background",
      "/collaborate/new?template=team",
    ]);

    fireEvent.click(within(alert).getByRole("button", { name: "다시 불러오기" }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("조건에 맞는 공고가 아직 없어요.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("공고가 없으면 첫 공고 작성과 작성 예시 링크를 안내한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    expect(await screen.findByText("조건에 맞는 공고가 아직 없어요.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "올리기" }).getAttribute("href")).toBe("/collaborate/new");
    expect(screen.getByRole("link", { name: "배경 작업 의뢰" }).getAttribute("href")).toBe("/collaborate/new?template=background");
  });

  it("사람을 찾는 곳에서 연재 관리로 이어지는 동선을 제공한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    expect(await screen.findByText("조건에 맞는 공고가 아직 없어요.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "연재 관리" }).getAttribute("href")).toBe("/production");
  });

  it("검색 줄의 [필터]가 작업 분야와 상세 조건을 한 시트로 열고, 분야 칩으로 공고를 거른다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    // 폰 첫 화면을 줄이려고 분야 칩과 상세 조건은 접힌 시트 하나에 있다(검색과 같은 줄의 [필터]).
    expect(screen.queryByRole("group", { name: "작업 분야로 거르기" })).toBeNull();
    expect(screen.queryByText("상세 조건")).toBeNull();
    const filterToggle = screen.getByTestId("collab-filter-toggle");
    expect(filterToggle.closest("form")).toBe(screen.getByRole("searchbox", { name: "공고 검색어" }).closest("form"));
    expect(filterToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(filterToggle);
    expect(filterToggle.getAttribute("aria-expanded")).toBe("true");
    const sheet = screen.getByTestId("collab-filter-sheet");
    const chipGroup = within(sheet).getByRole("group", { name: "작업 분야로 거르기" });
    // 분야 고르는 곳은 칩 한 곳이다(같은 뜻의 '작업 분야' 선택 상자를 두지 않는다). 칩은 모든 분야를 담는다.
    expect(within(sheet).queryByRole("combobox", { name: "작업 분야" })).toBeNull();
    expect(within(chipGroup).getAllByRole("button")).toHaveLength(11);
    expect(within(sheet).getByRole("combobox", { name: "보수 방식" })).toBeTruthy();
    expect(within(sheet).getByRole("combobox", { name: "작업 방식" })).toBeTruthy();
    expect(within(sheet).getByRole("combobox", { name: "모집 상태" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "구인" })).toBeTruthy();
    // 실제 권한·잠금과 연결되지 않던 "구성 미리보기" 버튼 묶음은 두지 않는다.
    expect(screen.queryByTestId("collaborate-rea-interactive-vcs-sla-bar")).toBeNull();
    // 히어로에 장식용 배경 그림을 깔지 않는다.
    // 머리 그림은 장면 하나뿐이다.
    expect(document.querySelectorAll("header img:not(.page-extras__panel img)").length).toBe(1);

    fireEvent.click(within(chipGroup).getByRole("button", { name: "선화·펜선" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ role: "ink" }, expect.any(AbortSignal)));

    fireEvent.click(within(chipGroup).getByRole("button", { name: "3D·배경" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ role: "background" }, expect.any(AbortSignal)));

    expect(screen.getByTestId("collab-filter-toggle").textContent).toContain("1");

    fireEvent.click(within(chipGroup).getByRole("button", { name: "전체" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({}, expect.any(AbortSignal)));

    // Escape는 시트를 닫고 초점을 [필터]로 돌려준다.
    fireEvent.keyDown(within(screen.getByTestId("collab-filter-sheet")).getByRole("button", { name: "전체" }), { key: "Escape" });
    expect(screen.queryByTestId("collab-filter-sheet")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("collab-filter-toggle"));
  });

  it("보기 전환 줄은 지금 보는 보기를 색만이 아니라 밑줄로도 가른다(눌린 변형이 기본 테두리에 밀리지 않는다)", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    const allTab = screen.getByTestId("collab-view-tab-all");
    const plazaTab = screen.getByTestId("collab-view-tab-plaza");
    expect(allTab.getAttribute("aria-pressed")).toBe("true");
    // 눌린 탭: 주홍 밑줄 + 진한 글자. 기본 테두리 클래스와 섞이지 않는다(섞이면 CSS 순서에 따라 눌린 표시가 사라진다).
    expect(allTab.className).toContain("border-accent");
    expect(allTab.className).not.toMatch(/\bborder-(?:transparent|line-strong)\b/u);
    expect(allTab.className).toContain("text-fg");
    expect(plazaTab.className).toContain("border-transparent");
    expect(plazaTab.className).not.toContain("border-accent");
    expect(plazaTab.className).toContain("text-fg-2");
    // 보기 전환 줄은 한 줄이다(줄바꿈하지 않고 넘친 보기는 가로로 넘긴다).
    expect(allTab.parentElement?.className).toContain("overflow-x-auto");
    expect(allTab.parentElement?.className).not.toContain("flex-wrap");
    // 공고 종류도 한 줄이고, 고른 종류는 같은 방식으로 표시된다.
    const typeGroup = screen.getByRole("group", { name: "공고 종류" });
    expect(typeGroup.getAttribute("data-flow")).toBe("row");
    fireEvent.click(within(typeGroup).getByRole("button", { name: /작업 의뢰/u }));
    const selectedType = within(screen.getByRole("group", { name: "공고 종류" })).getByRole("button", { name: /작업 의뢰/u });
    expect(selectedType.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ type: "commission" }, expect.any(AbortSignal)));
  });

  it("목록이 정해진 시간 안에 오지 않으면 골격을 멈추고 실패 상태와 [다시 불러오기]를 보여 준다", async () => {
    vi.useFakeTimers();
    try {
      let firstSignal: AbortSignal | undefined;
      list.mockImplementationOnce((_query, signal) => {
        firstSignal = signal as AbortSignal;
        return new Promise<CollaborationList>(() => undefined);
      });
      list.mockResolvedValueOnce({ items: [], nextCursor: null, hasMore: false, canModerate: false });
      renderBoard();

      // 골격의 빛 지나감은 횟수가 정해져 있다(infinite 아님).
      const skeleton = screen.getByRole("status", { name: "공고를 불러오는 중" });
      expect(skeleton.style.getPropertyValue("--animate-shimmer")).toMatch(/ 3$/u);
      expect(skeleton.style.getPropertyValue("--animate-shimmer")).not.toContain("infinite");
      await act(async () => { vi.advanceTimersByTime(COLLABORATION_LIST_TIMEOUT_MS - 1); });
      expect(screen.getByRole("status", { name: "공고를 불러오는 중" })).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
      await act(async () => { vi.advanceTimersByTime(1); });

      expect(screen.queryByRole("status", { name: "공고를 불러오는 중" })).toBeNull();
      const alert = screen.getByRole("alert");
      expect(within(alert).getByText("서버가 응답하지 않아요.")).toBeTruthy();
      expect(firstSignal?.aborted).toBe(true);
      // 실패 화면의 다시 시도는 테두리형이다(채움 단추는 머리 카드의 [공고 올리기] 하나).
      const retry = within(alert).getByRole("button", { name: "다시 불러오기" });
      expect(retry.dataset.tone).toBe("line");
      expect(document.querySelectorAll(".scene-action[data-tone='fill']")).toHaveLength(1);

      vi.useRealTimers();
      fireEvent.click(retry);
      expect(await screen.findByText("조건에 맞는 공고가 아직 없어요.")).toBeTruthy();
      expect(list).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("목록이 오면 골격이 사라지고 공고 수를 실제 불러온 값으로 쓴다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    expect(screen.getByRole("status", { name: "공고를 불러오는 중" })).toBeTruthy();
    expect(await screen.findByText("불러온 공고 0개 · 최신 등록순")).toBeTruthy();
    expect(screen.queryByRole("status", { name: "공고를 불러오는 중" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("?view=plaza로 바로 열면 광장이 보기 전환 줄 바로 아래에 서고, 공고 조작은 없으며, 보기 전환 줄로 한 번 옮긴다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard("/collaborate?view=plaza");

    expectPlazaViewOnly();
    expect(scrolledIds).toEqual(["collab-view-switch"]);
    await waitFor(() => expect(plazaApi.listPlazaParties).toHaveBeenCalledTimes(1));
    // 공고 목록을 그리지 않으니 공고 API도 부르지 않는다.
    expect(list).not.toHaveBeenCalled();
  });

  it("#plaza 주소로 들어와도 같은 광장 보기가 된다", () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard("/collaborate#plaza");

    expectPlazaViewOnly();
    expect(scrolledIds).toEqual(["collab-view-switch"]);
  });

  it("전체 공고 보기에서는 광장 패널을 마운트하지 않고 광장 API도 부르지 않는다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    expect(await screen.findByText("조건에 맞는 공고가 아직 없어요.", undefined, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByTestId("collab-view-tab-all").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("collab-view-tab-plaza").getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("plaza-spatial-floor-canvas")).toBeNull();
    expect(screen.queryByTestId("collab-plaza-view")).toBeNull();
    expect(document.getElementById("collab-suite-plaza")).toBeNull();
    expect(plazaApi.listPlazaParties).not.toHaveBeenCalled();
    expect(scrolledIds).toEqual([]);
    expect(screen.getByRole("link", { name: "올리기" }).getAttribute("href")).toBe("/collaborate/new");
    expect(screen.queryByText("모집 글 올리기")).toBeNull();
  });

  it("보기 탭을 오가면 광장이 붙었다 떨어지고 공고 조작이 돌아온다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    fireEvent.click(screen.getByTestId("collab-view-tab-plaza"));
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate?view=plaza");
    expectPlazaViewOnly();
    expect(scrolledIds).toEqual(["collab-view-switch"]);
    await waitFor(() => expect(plazaApi.listPlazaParties).toHaveBeenCalledTimes(1));

    // 이미 광장 보기에서 광장 탭이나 협업 도구의 광장 줄을 누르면 보기 전환 줄로만 다시 옮긴다.
    fireEvent.click(screen.getByTestId("collab-view-tab-plaza"));
    fireEvent.click(screen.getByTestId("collab-suite-jump-recruitment-plaza"));
    expect(scrolledIds).toEqual(["collab-view-switch", "collab-view-switch", "collab-view-switch"]);
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate?view=plaza");

    fireEvent.click(screen.getByTestId("collab-view-tab-all"));
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate");
    expect(screen.queryByTestId("plaza-spatial-floor-canvas")).toBeNull();
    expect(screen.getByTestId("collab-filter-toggle")).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "공고 검색어" })).toBeTruthy();
    openMore();
    expect(menuItem("구인 광장")).toBeTruthy();
    fireEvent.keyDown(menuItem("구인 광장"), { key: "Escape" });
    expect(screen.getByTestId("collab-suite-jump-recruitment-plaza").getAttribute("aria-current")).toBeNull();
    expect(screen.getByTestId("collaboration-quick-match-strip")).toBeTruthy();
    await waitFor(() => expect(list).toHaveBeenCalledWith({}, expect.any(AbortSignal)), { timeout: 5000 });
  });

  it("광장 보기의 [공고 둘러보기]는 전체 공고 보기로 돌아간다", () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard("/collaborate?view=plaza");

    openMore();
    fireEvent.click(menuItem("공고 둘러보기"));
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate");
    expect(screen.queryByTestId("plaza-spatial-floor-canvas")).toBeNull();
  });
});
