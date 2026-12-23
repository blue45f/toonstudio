// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildBetaFeedbackCsv,
  buildContinuityFactsCsv,
  buildLocalizationDialogueCsv,
  parseEcosystemGenreParam,
} from "./creator-ecosystem-csv";
import { CreatorEcosystemPage } from "./CreatorEcosystemPage";

vi.mock("./CreatorEcosystemWorkbench", () => ({
  CreatorEcosystemWorkbench: () => <div data-testid="mock-ecosystem-workbench" />,
}));

vi.mock("./ReaderFeedbackSummaryPanel", () => ({
  ReaderFeedbackSummaryPanel: () => <div data-testid="mock-reader-feedback-summary" />,
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="ecosystem-location">{location.pathname}{location.search}</output>;
}

function openSection(name: string) {
  fireEvent.click(screen.getByRole("button", { name: /^구역 고르기/u }));
  fireEvent.click(screen.getByRole("tab", { name }));
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("창작 생태계 작업대 장르 URL 동기화 및 설정·번역·베타 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 연속성·번역·베타 CSV 3종을 생성한다", () => {
    const continuityCsv = buildContinuityFactsCsv(
      [
        {
          id: "fact-1",
          episode: 2,
          entity: "=주인공",
          field: "의상",
          value: "@검은 코트",
          transitionReason: "",
        },
      ],
      [{ key: "=주인공:의상", previousId: "fact-0", currentId: "fact-1", message: "변경 경고" }],
    );
    expect(continuityCsv.startsWith("\uFEFF기록ID,회차,대상,필드,설정값,변경이유,충돌경고\r\n")).toBe(true);
    expect(continuityCsv).toContain("'=주인공");
    expect(continuityCsv).toContain("'@검은 코트");
    expect(continuityCsv).toContain("설명없는변경경고");

    const localizationCsv = buildLocalizationDialogueCsv(
      [
        {
          id: "line-1",
          source: "=내일 만나자",
          sourceRevision: 1,
          translations: { en: { text: "+See you tomorrow", sourceRevision: 1, approved: true } },
        },
      ],
      "en",
    );
    expect(localizationCsv.startsWith("\uFEFF대사ID,원문,대상로케일,번역문,검토상태,원문리비전\r\n")).toBe(true);
    expect(localizationCsv).toContain("'=내일 만나자");
    expect(localizationCsv).toContain("'+See you tomorrow");

    const betaCsv = buildBetaFeedbackCsv([
      {
        id: "fb-1",
        packageId: "pkg-1",
        pageId: "page-1",
        clarity: 5,
        readability: 4,
        curiosity: 5,
        comment: "-대사가 잘 읽혀요",
      },
    ]);
    expect(betaCsv.startsWith("\uFEFF응답ID,페이지ID,이해도(5점),가독성(5점),다음기대(5점),독자의견\r\n")).toBe(true);
    expect(betaCsv).toContain("'-대사가 잘 읽혀요");

    expect(parseEcosystemGenreParam("미스터리")).toBe("미스터리");
    expect(parseEcosystemGenreParam("unknown")).toBe("로맨스");
  });

  it("관심 장르를 URL 쿼리와 동기화하고 설정 기록·번역 대사표 CSV를 다운로드한다", () => {
    const createUrl = vi.fn(() => "blob:ecosystem-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/studio/ecosystem?genre=미스터리#ecosystem-continuity"]}>
        <CreatorEcosystemPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    openSection("설정 변경");
    fireEvent.click(screen.getByRole("button", { name: "설정 기록 추가" }));
    fireEvent.click(screen.getByRole("button", { name: "설정 기록 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-ecosystem-continuity.csv");

    openSection("번역 관리");
    fireEvent.click(screen.getByRole("button", { name: "원문 저장" }));
    fireEvent.click(screen.getByRole("button", { name: "번역 대사표 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(2);
    expect(anchorClick.mock.instances[1]).toHaveProperty("download", "toonstudio-ecosystem-localization.csv");

    openSection("보고 그리기");
    const genreSelect = screen.getByLabelText("관심 장르") as HTMLSelectElement;
    expect(genreSelect.value).toBe("미스터리");
    fireEvent.change(genreSelect, { target: { value: "판타지" } });
    expect(decodeURIComponent(screen.getByTestId("ecosystem-location").textContent ?? "")).toContain("genre=판타지");
  });
});
