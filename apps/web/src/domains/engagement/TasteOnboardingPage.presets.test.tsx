// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildTasteSpectrumCsv } from "./taste-spectrum-csv";
import { TasteOnboardingPage } from "./TasteOnboardingPage";
import { useEngagement } from "./engagement-store";
import type { Title } from "@/shared/lib/types";

const apiFetchMock = vi.fn();
vi.mock("@/platform/api", () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
  publicCatalogFetch: (...args: unknown[]) => apiFetchMock(...args),
}));

function makeTitle(id: string, title: string, author: string, genres: string[]): Title {
  return {
    id,
    slug: id,
    type: "webtoon",
    title,
    author,
    genres,
    tags: [],
    synopsis: "소개",
    cover: ["var(--accent)", "var(--cool)"],
    status: "ongoing",
    ageRating: "all",
    releaseYear: 2026,
    availability: [],
    stats: {
      views: 120,
      likes: 15,
      bookmarks: 7,
      ratingAvg: 4.7,
      ratingCount: 30,
      ratingDist: [0, 0, 0, 0, 30],
      rankDelta: 0,
      trendingScore: 60,
      completionRate: 85,
      bingeIndex: 55,
    },
  };
}

const popularFixtures: Title[] = [
  makeTitle("t-fan", "창공의 회귀자", "김판타", ["판타지", "액션"]),
  makeTitle("t-rom", "별빛 아틀리에", "박로맨", ["로맨스", "드라마"]),
  makeTitle("t-com", "매일 웃는 화실", "최코미", ["코미디", "일상"]),
];

beforeEach(() => {
  useEngagement.setState({ tastePreferences: null });
  apiFetchMock.mockReset();
  apiFetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ items: popularFixtures }),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
}

describe("TasteOnboardingPage 빠른 프리셋·작품 검색·CSV 내보내기", () => {
  it("buildTasteSpectrumCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildTasteSpectrumCsv({
      exportedAt: "2026-12-05T00:00:00.000Z",
      genres: ["=판타지", "액션"],
      codes: ["@regression"],
      contentIntensity: "balanced",
      format: "webtoon",
      status: "ongoing",
      avoidTags: ["+공포"],
      selectedTitleIds: ["-t1"],
      recommendedTitles: [
        { id: "t-1", title: "=SUM(1,2)", author: "작가A", genres: ["판타지"] },
      ],
    });

    expect(csv.startsWith("\uFEFFcategory,key,value,extra\r\n")).toBe(true);
    expect(csv).toContain("preference,genres,'=판타지 | 액션,2");
    expect(csv).toContain("preference,codes,'@regression,1");
    expect(csv).toContain("preference,avoidTags,'+공포,1");
    expect(csv).toContain(`recommendedTitle,t-1,"'=SUM(1,2)",작가A | 판타지`);
  });

  it("빠른 취향 프리셋 선택 시 장르 2개 이상이 즉시 채워지고 선택 초기화로 되돌릴 수 있다", async () => {
    render(
      <MemoryRouter initialEntries={["/onboarding/taste"]}>
        <Routes>
          <Route path="/onboarding/taste" element={<TasteOnboardingPage />} />
        </Routes>
      </MemoryRouter>,
    );

    openMenu("더보기");
    expect(screen.getByRole("menuitem", { name: "선택 초기화" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "판타지·액션 사이다" }));

    expect(screen.getByRole("img", { name: /고른 장르 2개로 채워진 취향 스펙트럼/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /다음/ })).toHaveProperty("disabled", false);

    openMenu("더보기");
    expect(screen.getByRole("menuitemcheckbox", { name: "판타지·액션 사이다" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("menuitem", { name: "선택 초기화" }));
    expect(screen.getByRole("img", { name: /비어 있는 취향 스펙트럼/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /장르를 2개 이상 골라 주세요/ })).toHaveProperty("disabled", true);
  });

  it("인기 작품 검색으로 카드를 필터링하고 3단계 완료에서 취향 스펙트럼 CSV를 내려받는다", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:taste-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/onboarding/taste"]}>
        <Routes>
          <Route path="/onboarding/taste" element={<TasteOnboardingPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const step1More = screen.getByText("장르·전개·작품 더 고르기").closest("details") as HTMLDetailsElement;
    expect(step1More.open).toBe(false);
    step1More.open = true;

    expect(await screen.findByText("창공의 회귀자")).toBeTruthy();
    expect(screen.getByText("별빛 아틀리에")).toBeTruthy();

    const searchInput = screen.getByTestId("taste-popular-search");
    fireEvent.change(searchInput, { target: { value: "아틀리에" } });
    expect(screen.getByText("별빛 아틀리에")).toBeTruthy();
    expect(screen.queryByText("창공의 회귀자")).toBeNull();

    openMenu("더보기");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "로맨스·로판 감성" }));
    fireEvent.click(screen.getByRole("button", { name: /다음/ }));
    await screen.findByRole("heading", { name: "감상 강도" });
    fireEvent.click(screen.getByRole("button", { name: /다음/ }));
    await screen.findByText("취향 스펙트럼이 완성됐어요");

    const step3Options = screen.getByText("포맷·상태 설정 및 CSV 저장").closest("details") as HTMLDetailsElement;
    expect(step3Options.open).toBe(false);
    step3Options.open = true;
    const exportBtn = screen.getByTestId("taste-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
