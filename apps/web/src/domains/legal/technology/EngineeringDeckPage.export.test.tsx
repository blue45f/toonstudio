// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EngineeringDeckPage } from "./EngineeringDeckPage";
import { buildEngineeringDeckCueSheetCsv, escapeEngineeringDeckCsvCell } from "./engineering-deck-csv";
import { buildDeckTrack } from "./engineering-deck-model";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  sessionStorage.clear();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("EngineeringDeckPage Cue-Sheet CSV", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 포함해 발표 큐시트 CSV를 생성한다", () => {
    expect(escapeEngineeringDeckCsvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    const model = buildDeckTrack("talk", (text) => text.ko, { locale: "ko" });
    const csv = buildEngineeringDeckCueSheetCsv(model.slides, "talk", "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("순번,트랙,슬라이드ID,구간,레이아웃,제목,핵심메시지,계획시간(초),시작시각(초),연결챕터");
  });

  it("발표 도구 막대에서 현재 트랙의 큐시트 CSV를 내려받는다", () => {
    const createObjectURL = vi.fn(() => "blob:deck-csv");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function recordDownload(this: HTMLAnchorElement) {
        expect(this.download).toBe("toonstudio-talk-cue-sheet.csv");
      });

    window.history.replaceState(null, "", "/about/technology/deck");
    render(
      <MemoryRouter initialEntries={["/about/technology/deck"]}>
        <EngineeringDeckPage />
      </MemoryRouter>,
    );

    const exportBtn = screen.getByTestId("engineering-deck-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/큐시트 CSV를 내려받았습니다|cue-sheet CSV/u)).toBeTruthy();
  });
});
