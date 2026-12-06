// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RECIPES, type Recipe } from "./recipes";
import { buildRecipesProgressCsv, parseRecipeAmountParam } from "./recipes-progress-csv";
import { RecipesPage } from "./RecipesPage";

const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="recipes-location">{location.pathname}{location.search}</output>;
}

function renderRecipesPage(entry = "/learn/recipes") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <RecipesPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    clipboard: { writeText: clipboardWrite },
    locks: { request: async (_key: string, _opts: unknown, op: () => unknown) => op() },
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("웹툰 제작 레시피 슬라이더 URL 동기화 및 진도 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 실습 진도 CSV를 생성한다", () => {
    const customRecipe = {
      ...RECIPES[0],
      title: "=위험한 실습명",
      steps: ["@1단계 실습", "2단계 실습", "3단계 실습", "4단계 실습"],
    } as unknown as Recipe;

    const csv = buildRecipesProgressCsv([customRecipe], new Set(["recipe-scroll-0"]), {
      id: "scroll",
      amount: 96,
    });

    expect(csv.startsWith("\uFEFF레시피ID,태그,실습제목,소요시간(분),조절지표,적용값,단계번호,실습내용,체크상태\r\n")).toBe(true);
    expect(csv).toContain("'=위험한 실습명");
    expect(csv).toContain("'@1단계 실습");
    expect(csv).toContain(",96,1,");
    expect(csv).toContain("완료");

    expect(parseRecipeAmountParam("500", RECIPES[0])).toBe(RECIPES[0].max);
    expect(parseRecipeAmountParam("bad", RECIPES[0])).toBe(RECIPES[0].initial);
  });

  it("URL의 lesson·amount 값을 복원·갱신하고 실습 설정 링크 복사 및 CSV 내보내기를 수행한다", async () => {
    const createUrl = vi.fn(() => "blob:recipes-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    renderRecipesPage("/learn/recipes?lesson=camera&amount=140");
    expect(screen.getByText("인물 확대 비율: 140")).toBeTruthy();

    const slider = screen.getByLabelText(/인물 확대 비율/u);
    fireEvent.change(slider, { target: { value: "160" } });
    expect(screen.getByTestId("recipes-location").textContent).toContain("amount=160");

    fireEvent.click(screen.getByRole("button", { name: "실습 설정 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain("lesson=camera");
    expect(clipboardWrite.mock.calls[0]![0]).toContain("amount=160");
    expect(screen.getByRole("button", { name: "실습 링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "전체 실습 체크 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-webtoon-recipes-progress.csv");
  });
});
