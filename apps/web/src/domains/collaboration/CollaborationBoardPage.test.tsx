// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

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
  setStudioUiExperienceLevel("simple");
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
  setStudioUiExperienceLevel("simple");
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

function expectPlazaViewOnly() {
  expect(viewMenu().textContent).toBe("구인 광장");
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
  expect(viewMenu().closest("#collab-view-switch")?.nextElementSibling).toBe(plazaView);
  // 공고 전용 조작은 광장 보기에서 렌더하지 않는다.
  expect(screen.queryByTestId("collaboration-visual-hero-strip")).toBeNull();
  expect(screen.queryByTestId("collaboration-quick-match-strip")).toBeNull();
  expect(screen.queryByRole("group", { name: "작업 분야로 거르기" })).toBeNull();
  expect(screen.queryByRole("searchbox", { name: "공고 검색어" })).toBeNull();
  expect(screen.queryByText("상세 조건")).toBeNull();
  expect(screen.queryByRole("region", { name: "공고 목록" })).toBeNull();
  // 화면의 채움 단추는 광장 안의 주 단추 하나뿐이라, 머리 카드 단추는 테두리형이다.
  // 광장 보기에서는 광장 안의 주 단추가 채움 단추라, 머리의 [올리기]는 더보기로 물러난다.
  expect(screen.queryByRole("link", { name: "올리기" })).toBeNull();
  expect(screen.getAllByTestId("plaza-spatial-floor-canvas")).toHaveLength(1);
  // 광장과 공고를 오가는 길은 보기 메뉴 하나다. 협업 도구의 광장 줄은 "지금 보는 곳"이다.
  openMore();
  expect(screen.queryByRole("menuitem", { name: "구인 광장" })).toBeNull();
  expect(screen.queryByRole("menuitem", { name: "공고 둘러보기" })).toBeNull();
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
function viewMenu() { return within(document.getElementById("collab-view-switch")!).getByRole("button", { name: /공고 보기/u }); }
function openViews() { fireEvent.keyDown(viewMenu(), { key: "Enter" }); }
function viewItems() { return screen.getAllByRole("menuitemcheckbox").map((item) => [item.textContent, item.getAttribute("aria-checked")]); }
function pickView(name: string) { openViews(); fireEvent.click(screen.getByRole("menuitemcheckbox", { name })); }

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
    pickView("구인 광장");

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

  it("보기와 공고 종류는 지금 값이 적힌 단추 하나에 모이고, 종류를 고르면 거르고 다시 누르면 푼다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard("/collaborate?cursor=c1");

    expect(viewMenu().textContent).toBe("전체 공고");
    expect(screen.queryByRole("group", { name: "공고 종류" })).toBeNull();
    openViews();
    expect(viewItems()).toEqual([
      ["전체 공고", "true"], ["팀원 모집", "false"], ["작업 의뢰", "false"], ["작업자 홍보", "false"], ["구인 광장", "false"],
    ]);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "작업 의뢰" }));
    expect(viewMenu().textContent).toBe("작업 의뢰");
    // 조건이 하나면 이름표에서 풀고, 한 번에 푸는 단추는 겹치지 않게 감춘다.
    expect(screen.getByTestId("collab-clear-chip-type")).toBeTruthy();
    expect(screen.queryByTestId("collaboration-quick-match-reset")).toBeNull();
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate?type=commission");
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ type: "commission" }, expect.any(AbortSignal)));
    openViews();
    expect(screen.getByRole("menuitemcheckbox", { name: "작업 의뢰" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menuitemcheckbox", { name: "전체 공고" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "작업 의뢰" }));
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate");
    // 광장에서 종류를 고르면 그 종류의 공고 목록으로 간다.
    pickView("구인 광장");
    pickView("팀원 모집");
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate?type=team");
    pickView("전체 공고");
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate");
  });

  it("상황으로 찾기는 필터를 펼치면 바로 고를 수 있고, 고른 상황은 접어도 남는다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    expect(screen.queryByTestId("collaboration-quick-match-strip")).toBeNull();
    fireEvent.click(screen.getByTestId("collab-filter-toggle"));
    const situations = within(screen.getByTestId("collaboration-quick-match-strip")).getByRole("group", { name: "상황 고르기" });
    expect(situations.closest("details")?.open).toBe(true);
    fireEvent.click(within(situations).getAllByRole("button")[0]!);
    fireEvent.click(screen.getByTestId("collab-filter-toggle"));
    expect(screen.queryByTestId("collab-filter-sheet")).toBeNull();
    expect(within(screen.getByTestId("collaboration-quick-match-strip")).getByTestId("collaboration-quick-match-active-guide")).toBeTruthy();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  it("공고 종류와 구인 광장은 그림으로 고르고, 폰에서는 필터도 같은 목록에서 연다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width: 47.99rem"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
    }));
    try {
      list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
      renderBoard();
      expect(screen.queryByTestId("collab-filter-toggle")).toBeNull();
      const trigger = document.querySelector<HTMLElement>("#collab-view-switch button")!;
      fireEvent.click(trigger);
      const sheet = within(screen.getByRole("dialog", { name: "공고 보기" }));
      const pictures = ["전체 공고", "팀원 모집", "작업 의뢰", "작업자 홍보", "구인 광장"]
        .map((name) => sheet.getByRole("button", { name }).querySelector("img")?.getAttribute("src"));
      expect(pictures.every(Boolean)).toBe(true);
      expect(new Set(pictures).size).toBe(pictures.length);
      fireEvent.click(sheet.getByRole("button", { name: "필터" }));
      const filters = await screen.findByTestId("collab-filter-sheet");
      const viewButton = () => document.querySelector<HTMLElement>("#collab-view-switch button")!;
      // 열린 판이 초점을 받아 Escape가 바로 듣고, [닫기]는 판에서 처음 만나는 단추다.
      await waitFor(() => expect(document.activeElement).toBe(filters));
      expect(within(filters).getAllByRole("button")[0]).toBe(within(filters).getByRole("button", { name: "닫기" }));
      fireEvent.keyDown(filters, { key: "Escape" });
      expect(screen.queryByTestId("collab-filter-sheet")).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(viewButton()));

      const chooseFilter = () => {
        fireEvent.click(viewButton());
        fireEvent.click(within(screen.getByRole("dialog", { name: "공고 보기" })).getByRole("button", { name: "필터" }));
      };
      chooseFilter();
      await screen.findByTestId("collab-filter-sheet");
      // 메뉴에서 다시 고르면 닫힌다.
      chooseFilter();
      await waitFor(() => expect(screen.queryByTestId("collab-filter-sheet")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(viewButton()));

      chooseFilter();
      fireEvent.click(within(await screen.findByTestId("collab-filter-sheet")).getByRole("button", { name: "닫기" }));
      expect(screen.queryByTestId("collab-filter-sheet")).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(viewButton()));

      // 키보드 사용자가 판의 닫기 단추까지 이동해도 제거된 단추에 초점이 남지 않는다.
      chooseFilter();
      const close = within(await screen.findByTestId("collab-filter-sheet")).getByRole("button", { name: "닫기" });
      close.focus();
      expect(document.activeElement).toBe(close);
      fireEvent.click(close);
      expect(screen.queryByTestId("collab-filter-sheet")).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(viewButton()));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("모바일 필터 판이 초점을 얻는 순간 첫 Escape도 닫히고 보기 단추로 돌아온다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width: 47.99rem"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
    }));
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();
    const trigger = document.querySelector<HTMLElement>("#collab-view-switch button")!;
    let focused = false;
    const escapeOnFocus = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement) || event.target.dataset.testid !== "collab-filter-sheet") return;
      focused = true;
      event.target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    };
    document.addEventListener("focusin", escapeOnFocus);
    try {
      fireEvent.click(trigger);
      fireEvent.click(within(screen.getByRole("dialog", { name: "공고 보기" })).getByRole("button", { name: "필터" }));
      await waitFor(() => expect(focused).toBe(true));
      expect(screen.queryByTestId("collab-filter-sheet")).toBeNull();
      expect(document.activeElement).toBe(trigger);
    } finally {
      document.removeEventListener("focusin", escapeOnFocus);
      vi.unstubAllGlobals();
    }
  });

  it("필터 판을 닫을 때 이미 검색창에 초점이 있다면 그대로 유지한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();
    fireEvent.click(screen.getByTestId("collab-filter-toggle"));
    const filters = screen.getByTestId("collab-filter-sheet");
    const search = screen.getByRole("searchbox", { name: "공고 검색어" });
    search.focus();
    fireEvent.click(within(filters).getByRole("button", { name: "닫기" }));
    expect(screen.queryByTestId("collab-filter-sheet")).toBeNull();
    expect(document.activeElement).toBe(search);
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
    expect(screen.getByTestId("collaboration-visual-hero-strip")).toBeTruthy();
    expect(viewMenu().textContent).toBe("전체 공고");
    expect(screen.queryByTestId("plaza-spatial-floor-canvas")).toBeNull();
    expect(screen.queryByTestId("collab-plaza-view")).toBeNull();
    expect(document.getElementById("collab-suite-plaza")).toBeNull();
    expect(plazaApi.listPlazaParties).not.toHaveBeenCalled();
    expect(scrolledIds).toEqual([]);
    expect(screen.getByRole("link", { name: "올리기" }).getAttribute("href")).toBe("/collaborate/new");
    expect(screen.queryByText("모집 글 올리기")).toBeNull();
  });

  it("보기를 오가면 광장이 붙었다 떨어지고 공고 조작이 돌아온다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    pickView("구인 광장");
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate?view=plaza");
    expectPlazaViewOnly();
    expect(scrolledIds).toEqual(["collab-view-switch"]);
    await waitFor(() => expect(plazaApi.listPlazaParties).toHaveBeenCalledTimes(1));

    // 이미 광장 보기에서 보기 메뉴의 광장이나 협업 도구의 광장 줄을 누르면 보기 전환 줄로만 다시 옮긴다.
    pickView("구인 광장");
    fireEvent.click(screen.getByTestId("collab-suite-jump-recruitment-plaza"));
    expect(scrolledIds).toEqual(["collab-view-switch", "collab-view-switch", "collab-view-switch"]);
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate?view=plaza");

    pickView("전체 공고");
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate");
    expect(screen.getByTestId("collaboration-visual-hero-strip")).toBeTruthy();
    expect(screen.queryByTestId("plaza-spatial-floor-canvas")).toBeNull();
    expect(screen.getByTestId("collab-filter-toggle")).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "공고 검색어" })).toBeTruthy();
    expect(screen.getByTestId("collab-suite-jump-recruitment-plaza").getAttribute("aria-current")).toBeNull();
    fireEvent.click(screen.getByTestId("collab-filter-toggle"));
    expect(screen.getByTestId("collaboration-quick-match-strip")).toBeTruthy();
    await waitFor(() => expect(list).toHaveBeenCalledWith({}, expect.any(AbortSignal)), { timeout: 5000 });
  });

  it("광장 보기의 보기 메뉴에서 [전체 공고]를 고르면 전체 공고 보기로 돌아간다", () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard("/collaborate?view=plaza");

    pickView("전체 공고");
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate");
    expect(screen.getByTestId("collaboration-visual-hero-strip")).toBeTruthy();
    expect(screen.queryByTestId("plaza-spatial-floor-canvas")).toBeNull();
  });

  it("첫 화면은 단일 주 CTA와 3개 시각 협업 카드를 먼저 보이고, 통계·수칙·보조 이동은 접힌 단일 깊이 <details>에 둔다", async () => {
    list.mockResolvedValue({ items: [listing("선화 모집", "2032-05-06")], nextCursor: null, hasMore: false, canModerate: false });
    const { container } = renderBoard();

    expect(screen.getByRole("link", { name: "올리기" }).getAttribute("href")).toBe("/collaborate/new");
    const workflowSection = screen.getByTestId("collab-workflow-cards");
    const cards = within(workflowSection).getAllByRole("button");
    expect(cards).toHaveLength(3);
    expect(cards.map((card) => card.getAttribute("data-testid"))).toEqual([
      "collab-workflow-card-team",
      "collab-workflow-card-commission",
      "collab-workflow-card-available",
    ]);

    fireEvent.click(screen.getByTestId("collab-workflow-card-commission"));
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate?type=commission");
    expect(screen.getByTestId("collab-workflow-card-commission").getAttribute("aria-pressed")).toBe("true");

    const statsDisclosure = await screen.findByTestId("collab-stats-disclosure") as HTMLDetailsElement;
    expect(statsDisclosure.open).toBe(false);
    const guideDisclosure = screen.getByTestId("collab-guidelines-disclosure") as HTMLDetailsElement;
    expect(guideDisclosure.open).toBe(false);
    const toolsDisclosure = screen.getByTestId("collab-advanced-tools-disclosure") as HTMLDetailsElement;
    expect(toolsDisclosure.open).toBe(false);
    const auxDisclosure = screen.getByTestId("collab-aux-links-disclosure") as HTMLDetailsElement;
    expect(auxDisclosure.open).toBe(false);
    expect(container.querySelector("details details")).toBeNull();
    // 전역 site-experience.css의 :not([class*="rotate-"])와 겹치지 않도록 모든 <details> 화살표가 단일 group-open:rotate-180을 사용한다.
    for (const disclosure of [statsDisclosure, guideDisclosure, toolsDisclosure, auxDisclosure]) {
      const chevron = disclosure.querySelector("summary > svg:last-child");
      expect(chevron).toBeTruthy();
      const cls = chevron?.getAttribute("class") ?? "";
      expect(cls).toContain("group-open:rotate-180");
      expect(cls).toContain("motion-reduce:transition-none");
    }
  });

  it("표시 밀도(simple ↔ expert)와 URL 스위트 지정에 따라 협업 도구·통계 접힘이 반응한다", async () => {
    list.mockResolvedValue({ items: [listing("채색 어시", "2032-05-06")], nextCursor: null, hasMore: false, canModerate: false });
    const { container } = renderBoard();

    const root = container.querySelector("[data-ui-experience]");
    expect(root?.getAttribute("data-ui-experience")).toBe("simple");
    const statsDisclosure = await screen.findByTestId("collab-stats-disclosure") as HTMLDetailsElement;
    const toolsDisclosure = screen.getByTestId("collab-advanced-tools-disclosure") as HTMLDetailsElement;
    expect(statsDisclosure.open).toBe(false);
    expect(toolsDisclosure.open).toBe(false);

    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(root?.getAttribute("data-ui-experience")).toBe("expert");
    expect(statsDisclosure.open).toBe(true);
    expect(toolsDisclosure.open).toBe(true);
    expect(container.querySelector("details details")).toBeNull();

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(root?.getAttribute("data-ui-experience")).toBe("simple");
    expect(statsDisclosure.open).toBe(false);
    expect(toolsDisclosure.open).toBe(false);
  });

  it("simple 모드에서도 URL 해시 또는 suite 쿼리가 스위트를 지정하면 협업 도구와 해당 스위트를 기본으로 연다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    const hashRender = renderBoard("/collaborate#collab-suite-quote");

    const hashTools = screen.getByTestId("collab-advanced-tools-disclosure") as HTMLDetailsElement;
    expect(hashTools.open).toBe(true);
    expect(screen.getByTestId("collab-suite-jump-instant-quote").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("collab-suite-disclosure-instant-quote").getAttribute("data-open")).toBe("true");
    expect(hashRender.container.querySelector("details details")).toBeNull();

    cleanup();
    const queryRender = renderBoard("/collaborate?suite=crew-planner");
    const queryTools = screen.getByTestId("collab-advanced-tools-disclosure") as HTMLDetailsElement;
    expect(queryTools.open).toBe(true);
    expect(screen.getByTestId("collab-suite-jump-crew-planner").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("collab-suite-disclosure-crew-planner").getAttribute("data-open")).toBe("true");
    expect(queryRender.container.querySelector("details details")).toBeNull();
  });

  it("협업 도구와 개별 스위트를 접었다 열어도 입력 중인 분업 계획을 보존한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard("/collaborate?suite=crew-planner");

    const tools = screen.getByTestId("collab-advanced-tools-disclosure") as HTMLDetailsElement;
    const summary = tools.querySelector("summary") as HTMLElement;
    const toggle = screen.getByTestId("collab-suite-jump-crew-planner");
    const panel = screen.getByTestId("collab-suite-disclosure-crew-planner");
    const target = () => within(panel).getByRole("spinbutton", { name: /회차 목표 컷 수/u }) as HTMLInputElement;
    fireEvent.change(target(), { target: { value: "95" } });
    expect(target().value).toBe("95");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(panel).queryByRole("spinbutton", { name: /회차 목표 컷 수/u })).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(target().value).toBe("95");

    fireEvent.click(summary);
    await waitFor(() => expect(tools.open).toBe(false));
    fireEvent.click(summary);
    await waitFor(() => expect(tools.open).toBe(true));
    expect(target().value).toBe("95");
  });

  it("공고 카드·비교 행·작업 분야 타일에 1px 썸네일 헤어라인, tabular-nums, 44px 터치 영역을 적용한다", async () => {
    const hairline =
      "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10";
    list.mockResolvedValue({ items: [listing("배경 리터칭", "2032-05-06")], nextCursor: null, hasMore: false, canModerate: false });
    const { container } = renderBoard();

    const titleLink = await screen.findByRole("link", { name: "배경 리터칭" });
    expect(titleLink.className).toContain("min-h-11");
    expect(titleLink.className).toContain("[word-break:keep-all]");
    expect(titleLink.className).toContain("motion-reduce:transition-none");

    const cardArt = container.querySelector(".pin-note__art");
    expect(cardArt?.className).toContain(hairline);
    const budget = container.querySelector(".job-budget");
    expect(budget?.className).toContain("tabular-nums");
    const ring = container.querySelector(".pin-note__ring");
    expect(ring?.className).toContain("tabular-nums");
    const saveButton = screen.getByRole("button", { name: "배경 리터칭 저장" });
    expect(saveButton.className).toContain("min-h-11");

    fireEvent.click(screen.getByTestId("collab-filter-toggle"));
    const roleGroup = screen.getByRole("group", { name: "작업 분야로 거르기" });
    const inkTile = within(roleGroup).getByRole("button", { name: "선화·펜선" });
    expect(inkTile.className).toContain("min-h-11");
    expect(inkTile.className).toContain("[word-break:keep-all]");
    expect(inkTile.querySelector("img")?.className).toContain(hairline);
    const allTile = within(roleGroup).getByRole("button", { name: "전체" });
    expect(allTile.querySelector(".picture-tile__art > span")?.className).toContain(hairline);
  });
});
