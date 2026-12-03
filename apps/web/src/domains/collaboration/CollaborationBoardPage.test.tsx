// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CollaborationBoardPage } from "./CollaborationBoardPage";
import { collabButton, collabPrimary } from "./collaboration-ui";

import type { CollaborationList } from "../../../../../packages/core/src/collaboration";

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
  const postLink = screen.getByTestId("collab-hero-post-btn");
  expect(postLink.textContent).toBe("공고 올리기");
  expect(postLink.className).toBe(collabButton);
  expect(screen.getAllByTestId("plaza-spatial-floor-canvas")).toHaveLength(1);
}

describe("구인·의뢰 게시판 상태", () => {
  it("구인 광장의 공개 대화와 프로젝트 작업실을 구분한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    expect(screen.queryByRole("link", { name: "프로젝트 작업실 찾기" })).toBeNull();
    fireEvent.click(screen.getByTestId("collab-hero-plaza-btn"));

    expect(await screen.findByText(/대화는 광장 전체 또는 공고에 공개돼요/)).toBeTruthy();
    const workspaceLink = screen.getByRole("link", { name: "프로젝트 작업실 찾기" });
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
    expect(screen.getByRole("link", { name: "첫 공고 작성하기" }).getAttribute("href")).toBe("/collaborate/new");
    expect(screen.getByRole("link", { name: "배경 작업 의뢰" }).getAttribute("href")).toBe("/collaborate/new?template=background");
  });

  it("사람을 찾는 곳에서 제작 관리로 이어지는 동선을 제공한다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    expect(await screen.findByText("조건에 맞는 공고가 아직 없어요.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "제작 관리" }).getAttribute("href")).toBe("/production");
  });

  it("첫 화면의 작업 분야 필터로 분야별 공고를 바로 거른다", async () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard();

    const chipGroup = screen.getByRole("group", { name: "작업 분야로 거르기" });
    expect(chipGroup).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "구인·의뢰" })).toBeTruthy();
    // 실제 권한·잠금과 연결되지 않던 "구성 미리보기" 버튼 묶음은 두지 않는다.
    expect(screen.queryByTestId("collaborate-rea-interactive-vcs-sla-bar")).toBeNull();
    // 히어로에 장식용 배경 그림을 깔지 않는다.
    expect(document.querySelector("header img")).toBeNull();

    fireEvent.click(within(chipGroup).getByRole("button", { name: "선화·펜선" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ role: "ink" }, expect.any(AbortSignal)));

    fireEvent.click(within(chipGroup).getByRole("button", { name: "3D·배경" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ role: "background" }, expect.any(AbortSignal)));

    fireEvent.click(within(chipGroup).getByRole("button", { name: "전체" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({}, expect.any(AbortSignal)));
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
    const postLink = screen.getByTestId("collab-hero-post-btn");
    expect(postLink.textContent).toBe("공고 올리기");
    expect(postLink.className).toBe(collabPrimary);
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

    // 이미 광장 보기에서 머리 카드의 [구인 광장 보기]를 누르면 보기 전환 줄로만 다시 옮긴다.
    fireEvent.click(screen.getByTestId("collab-hero-plaza-btn"));
    expect(scrolledIds).toEqual(["collab-view-switch", "collab-view-switch"]);

    fireEvent.click(screen.getByTestId("collab-view-tab-all"));
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate");
    expect(screen.queryByTestId("plaza-spatial-floor-canvas")).toBeNull();
    expect(screen.getByRole("group", { name: "작업 분야로 거르기" })).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "공고 검색어" })).toBeTruthy();
    expect(screen.getByTestId("collaboration-quick-match-strip")).toBeTruthy();
    await waitFor(() => expect(list).toHaveBeenCalledWith({}, expect.any(AbortSignal)), { timeout: 5000 });
  });

  it("광장 보기의 [공고 둘러보기]는 전체 공고 보기로 돌아간다", () => {
    list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
    renderBoard("/collaborate?view=plaza");

    fireEvent.click(screen.getByRole("button", { name: "공고 둘러보기" }));
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate");
    expect(screen.queryByTestId("plaza-spatial-floor-canvas")).toBeNull();
  });
});
