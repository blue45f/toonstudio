// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildRecommendTasteProfileCsv,
  RECOMMEND_QUICK_GENRES,
  toggleRecommendGenre,
} from "./recommend-taste-csv";
import { RecommendPage } from "./RecommendPage";

vi.mock("./RecommendSwipeDeck", () => ({ RecommendSwipeDeck: () => <div data-testid="mock-swipe-deck" /> }));
vi.mock("@/shared/components/recommend-view", () => ({
  RecommendView: ({ initialGenres }: { initialGenres: readonly string[] }) => (
    <div data-testid="mock-recommend-view">{initialGenres.join("|")}</div>
  ),
}));

vi.mock("@/domains/engagement/public/engagement-store", () => ({
  useEngagement: (selector: (state: { tastePreferences: { genres: string[] } | null }) => unknown) =>
    selector({ tastePreferences: { genres: [] } }),
}));

const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="recommend-location">{location.pathname}{location.search}</output>;
}

function renderRecommend(entry = "/recommend") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <RecommendPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    clipboard: { writeText: clipboardWrite },
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("맞춤 추천 빠른 장르 필터 및 취향 프로필 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 취향 프로필 CSV를 생성한다", () => {
    const csv = buildRecommendTasteProfileCsv({
      activeGenres: ["=로맨스"],
      savedGenres: ["@판타지"],
      savedMoods: ["+몰입감"],
    });

    expect(csv.startsWith("\uFEFF구분,항목값,적용상태,비고\r\n")).toBe(true);
    expect(csv).toContain("'=로맨스");
    expect(csv).toContain("'@판타지");
    expect(csv).toContain("'+몰입감");

    const toggled = toggleRecommendGenre([], "로맨스");
    expect(toggled).toEqual(["로맨스"]);
    expect(toggleRecommendGenre(toggled, "로맨스")).toEqual([]);
  });

  it("빠른 장르 선택을 URL의 taste 쿼리와 동기화하고 링크 복사 및 CSV 내보내기를 수행한다", async () => {
    const createUrl = vi.fn(() => "blob:recommend-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const firstGenre = RECOMMEND_QUICK_GENRES[0]!;
    renderRecommend("/recommend");

    fireEvent.click(screen.getByRole("button", { name: firstGenre }));
    expect(decodeURIComponent(screen.getByTestId("recommend-location").textContent ?? "")).toContain(`taste=${firstGenre}`);
    // 전체 추천은 접어 두었다가 펼칠 때만 그린다.
    expect(screen.queryByTestId("mock-recommend-view")).toBeNull();
    fireEvent.click(screen.getByText("전체 추천"));
    const details = screen.getByText("전체 추천").closest("details") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(screen.getByTestId("mock-recommend-view").textContent).toContain(firstGenre);

    const openMore = () => fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "추천 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(decodeURIComponent(clipboardWrite.mock.calls[0]![0])).toContain(`taste=${firstGenre}`);
    openMore();
    expect(screen.getByRole("menuitem", { name: "추천 링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitem", { name: "취향 프로필 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-recommend-taste-profile.csv");

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "장르 초기화" }));
    expect(screen.getByTestId("recommend-location").textContent).toBe("/recommend");
  });
});
