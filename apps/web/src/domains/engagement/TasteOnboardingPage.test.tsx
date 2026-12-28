// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { TasteOnboardingPage } from "./TasteOnboardingPage";

import type { Title } from "@/shared/lib/types";

const apiFetchMock = vi.fn();
vi.mock("@/platform/api", () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
  publicCatalogFetch: (...args: unknown[]) => apiFetchMock(...args),
}));

function makeTitle(id: string, title: string, genres: string[]): Title {
  return {
    id,
    slug: id,
    type: "webtoon",
    title,
    author: "테스트 작가",
    genres,
    tags: [],
    synopsis: "소개",
    cover: ["#111111", "#222222"],
    status: "ongoing",
    ageRating: "all",
    releaseYear: 2026,
    availability: [],
    stats: {
      views: 100,
      likes: 10,
      bookmarks: 5,
      ratingAvg: 4.5,
      ratingCount: 20,
      ratingDist: [0, 0, 0, 0, 20],
      rankDelta: 0,
      trendingScore: 50,
      completionRate: 80,
      bingeIndex: 50,
    },
  };
}

const popular = [
  makeTitle("t1", "판타지 대작", ["판타지"]),
  makeTitle("t2", "로맨스 소설", ["로맨스"]),
  makeTitle("t3", "판타지 후속", ["판타지", "액션"]),
  makeTitle("t4", "학원 드라마", ["학원", "드라마"]),
];

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/onboarding/taste"]}>
      <Routes>
        <Route path="/onboarding/taste" element={<TasteOnboardingPage />} />
        <Route path="/recommend" element={<div>추천 화면 도착</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiFetchMock.mockReset();
  apiFetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ items: popular }),
  });
});

afterEach(cleanup);

describe("TasteOnboardingPage", () => {
  it("3단계 이하로 진행하고 첫 화면 그림 카드 3종·건너뛰기·스펙트럼 바를 제공한다", async () => {
    renderPage();

    // 1단계: 첫 화면 시각 그림 카드는 3종 이하, 건너뛰기는 언제든 누를 수 있다
    const genreGroup = screen.getByRole("group", { name: "선호 장르" });
    expect(genreGroup.querySelectorAll("button")).toHaveLength(3);
    expect(screen.getByText("1/3단계")).toBeTruthy();
    expect(screen.getByRole("link", { name: "건너뛰기" }).getAttribute("href")).toBe("/recommend");
    expect(screen.getByRole("img", { name: /비어 있는 취향 스펙트럼/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /장르를 2개 이상 골라 주세요/ })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "판타지" }));
    fireEvent.click(screen.getByRole("button", { name: "로맨스" }));
    expect(screen.getByRole("button", { name: "판타지" }).style.backgroundColor).not.toContain(")18");
    expect(screen.getByRole("img", { name: /고른 장르 2개로 채워진 취향 스펙트럼/ })).toBeTruthy();

    // 2단계: 감상 기준(감상 강도 + 접힌 회피 태그)에서도 건너뛰기가 유지된다
    fireEvent.click(screen.getByRole("button", { name: /다음/ }));
    expect(await screen.findByRole("heading", { name: "감상 강도" })).toBeTruthy();
    expect(screen.getByText("2/3단계")).toBeTruthy();
    expect(screen.getByRole("link", { name: "건너뛰기" }).getAttribute("href")).toBe("/recommend");
    fireEvent.click(screen.getByRole("button", { name: /편안하게/ }));
    const avoidDetails = screen.getByText("회피 태그", { selector: "summary strong" }).closest("details") as HTMLDetailsElement;
    expect(avoidDetails.open).toBe(false);
    expect(avoidDetails.querySelector("details")).toBeNull();
    avoidDetails.open = true;
    fireEvent.click(screen.getByRole("button", { name: "공포" }));

    // 3단계: 완료 — 고른 장르와 겹치는 추천 작품 3개가 링크 카드로 제공된다
    fireEvent.click(screen.getByRole("button", { name: /다음/ }));
    expect(await screen.findByText("취향 스펙트럼이 완성됐어요")).toBeTruthy();
    expect(screen.getByText("3/3단계")).toBeTruthy();
    expect(screen.getByRole("link", { name: "건너뛰기" }).getAttribute("href")).toBe("/recommend");
    expect(screen.getByText("고른 장르로 골라 본 추천 작품")).toBeTruthy();
    expect(screen.getByRole("link", { name: /판타지 대작/ }).getAttribute("href")).toBe("/title/t1");
    expect(screen.getByText("로맨스 소설")).toBeTruthy();
    expect(screen.getByText("판타지 후속")).toBeTruthy();
    expect(screen.queryByText("학원 드라마")).toBeNull();

    // 완료하면 추천 화면으로 이동한다
    fireEvent.click(screen.getByRole("button", { name: /추천 화면으로 이동/ }));
    expect(await screen.findByText("추천 화면 도착")).toBeTruthy();
  });

  it("건너뛰기를 누르면 장르 선택 없이도 즉시 추천 화면으로 이동한다", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("link", { name: "건너뛰기" }));
    expect(await screen.findByText("추천 화면 도착")).toBeTruthy();
  });

  it("로딩 중에는 작품 카드 모양의 스켈레톤을 보여 주고 빈 결과와 구분한다", async () => {
    apiFetchMock.mockResolvedValue({ ok: true, json: async () => ({ items: [] }) });
    renderPage();

    expect(await screen.findByText(/지금은 보여 줄 인기 작품이 없어요/)).toBeTruthy();
    expect(screen.queryByText("인기 작품 목록을 불러오지 못했어요")).toBeNull();
  });

  it("응답이 오기 전에는 스켈레톤 상태를 표시한다", () => {
    apiFetchMock.mockReturnValue(new Promise(() => {}));
    renderPage();

    expect(screen.getByRole("status", { name: "작품 목록을 불러오는 중" })).toBeTruthy();
    expect(screen.queryByText(/지금은 보여 줄 인기 작품이 없어요/)).toBeNull();
  });

  it("인기 작품 로드가 실패하면 오류 상태와 재시도를 보여주고 장르만으로 완료할 수 있다", async () => {
    apiFetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    renderPage();

    expect(await screen.findByText("인기 작품 목록을 불러오지 못했어요")).toBeTruthy();
    // 실패를 빈 목록으로 위장하지 않고, 작품 선택 자리에도 실패를 알린다
    expect(screen.getByText(/작품 목록을 불러오지 못해 건너뛰어요/)).toBeTruthy();
  });

  it("Step 2 감상 강도와 Step 3 회피 태그 토글 그룹이 role=group·aria-label·aria-pressed·44px 터치 타깃·키보드 포커스 클래스를 제공한다 (GAP-R6-03)", async () => {
    const { useEngagement } = await import("./engagement-store");
    useEngagement.setState({ tastePreferences: null });
    renderPage();

    const genreGroup = screen.getByRole("group", { name: "선호 장르" });
    expect(genreGroup).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "판타지" }));
    fireEvent.click(screen.getByRole("button", { name: "로맨스" }));

    const nextBtn = screen.getByRole("button", { name: /다음/ });
    expect(nextBtn.className).toContain("min-h-11");
    expect(nextBtn.className).toContain("focus-visible:outline");
    fireEvent.click(nextBtn);

    // Step 2: 감상 강도 그룹 + 접힌 회피 태그 토글 그룹 검증
    const intensityGroup = await screen.findByRole("group", { name: "감상 강도" });
    expect(intensityGroup).toBeTruthy();
    const balancedBtn = screen.getByRole("button", { name: /균형 있게/ });
    const gentleBtn = screen.getByRole("button", { name: /편안하게/ });
    expect(balancedBtn.getAttribute("aria-pressed")).toBe("true");
    expect(gentleBtn.getAttribute("aria-pressed")).toBe("false");
    expect(gentleBtn.className).toContain("focus-visible:outline");

    fireEvent.click(gentleBtn);
    expect(gentleBtn.getAttribute("aria-pressed")).toBe("true");
    expect(balancedBtn.getAttribute("aria-pressed")).toBe("false");

    const avoidDetails = screen.getByText("회피 태그", { selector: "summary strong" }).closest("details") as HTMLDetailsElement;
    expect(avoidDetails.open).toBe(false);
    avoidDetails.open = true;
    const avoidGroup = screen.getByRole("group", { name: "회피 태그" });
    expect(avoidGroup).toBeTruthy();

    const avoidButtons = Array.from(avoidGroup.querySelectorAll("button"));
    expect(avoidButtons.length).toBe(8);
    for (const btn of avoidButtons) {
      expect(btn.className).toContain("min-h-11");
      expect(btn.style.minHeight).toBe("44px");
      expect(btn.className).toContain("focus-visible:outline");
      expect(btn.getAttribute("aria-pressed")).toBe("false");
    }

    const horrorBtn = screen.getByRole("button", { name: "공포" });
    fireEvent.click(horrorBtn);
    expect(horrorBtn.getAttribute("aria-pressed")).toBe("true");

    // Step 3: 접힌 선호 포맷·선호 상태 그룹 및 44px(min-h-11) 검증
    fireEvent.click(screen.getByRole("button", { name: /다음/ }));
    await screen.findByText("취향 스펙트럼이 완성됐어요");
    const optionDetails = screen.getByText("포맷·상태 설정 및 CSV 저장").closest("details") as HTMLDetailsElement;
    expect(optionDetails.open).toBe(false);
    expect(optionDetails.querySelector("details")).toBeNull();
    optionDetails.open = true;
    const formatGroup = screen.getByRole("group", { name: "선호 포맷" });
    const statusGroup = screen.getByRole("group", { name: "선호 상태" });
    expect(formatGroup).toBeTruthy();
    expect(statusGroup).toBeTruthy();
    for (const btn of [
      ...Array.from(formatGroup.querySelectorAll("button")),
      ...Array.from(statusGroup.querySelectorAll("button")),
    ]) {
      expect(btn.className).toContain("min-h-11");
      expect(btn.style.minHeight).toBe("44px");
      expect(btn.className).toContain("focus-visible:outline");
    }
  });
});

