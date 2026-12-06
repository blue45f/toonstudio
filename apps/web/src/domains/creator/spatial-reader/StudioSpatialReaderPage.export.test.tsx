// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { parseSpatialBook } from "./spatial-book";
import {
  buildSpatialBookPanelsCsv,
  escapeSpatialReaderCsvCell,
  parseSpatialReaderSearch,
} from "./spatial-reader-csv";
import { StudioSpatialReaderPage } from "./StudioSpatialReaderPage";

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  window.history.replaceState(null, "", "/studio/spatial-reader");
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/studio/spatial-reader");
  vi.restoreAllMocks();
});

describe("StudioSpatialReaderPage CSV & View Link", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 적용해 공간 컷 큐시트 CSV를 생성하고 URL 설정을 파싱한다", () => {
    expect(escapeSpatialReaderCsvCell("-SPATIAL()")).toBe("'-SPATIAL()");
    expect(
      parseSpatialReaderSearch("?curve=dome-120deg-cinema&gaze=current-panel"),
    ).toEqual({
      curve: "dome-120deg-cinema",
      gaze: "current-panel",
    });
    const book = parseSpatialBook({
      format: "toonstudio-spatial-book",
      version: 1,
      id: "sp-1",
      title: "공간 샘플",
      panels: [
        {
          id: "p-1",
          title: "1컷",
          caption: "대사",
          alt: "장면",
          src: PIXEL,
          seconds: 6,
          layers: [],
        },
      ],
    });
    const csv = buildSpatialBookPanelsCsv({
      book,
      curvature: "dome-120deg-cinema",
      gaze: "current-panel",
      isKo: true,
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("작품ID,작품제목,컷순번,컷제목");
    expect(csv).toContain("sp-1,공간 샘플,1,1컷,대사,장면,6,0,dome-120deg-cinema,current-panel");
  });

  it("초기 쿼리 곡률·시선 포커스를 복원하고 44px 이상 CSV·링크 복사 버튼을 제공한다", () => {
    window.history.replaceState(
      null,
      "",
      "/studio/spatial-reader?curve=dome-120deg-cinema&gaze=all-panels",
    );
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter>
        <StudioSpatialReaderPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("spatial-reader-rea-status").textContent).toContain("120° 돔");
    expect(screen.getByTestId("spatial-reader-rea-status").textContent).toContain("모든 컷 보기");

    const exportBtn = screen.getByTestId("spatial-reader-export-csv");
    const copyBtn = screen.getByTestId("spatial-reader-copy-link");
    expect(exportBtn.className).toContain("min-h-11");
    expect(copyBtn.className).toContain("min-h-11");

    fireEvent.click(exportBtn);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
