// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TracePracticePage } from "./TracePracticePage";
import {
  buildTracePracticeGuideCsv,
  escapeTracePracticeCsvCell,
  parseTraceFocusParam,
  parseTraceGuideCheckParam,
} from "./trace-practice-csv";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
});

describe("TracePracticePage deep-link & guide CSV", () => {
  it("parses focus/guide params and builds BOM-prefixed guide CSV", () => {
    expect(parseTraceFocusParam("perspective")).toBe("perspective");
    expect(parseTraceFocusParam("bad")).toBe("gesture");
    expect(parseTraceGuideCheckParam("contrast")).toBe("contrast");
    expect(parseTraceGuideCheckParam("bad")).toBe("balanced");
    expect(escapeTracePracticeCsvCell("=TRACE()")).toBe("'=TRACE()");

    const csv = buildTracePracticeGuideCsv(
      [{ id: "gesture", ko: "=30초 동세", en: "Gesture", tipKo: "큰 흐름" }],
      [{ id: "light", ko: "옅은 가이드", en: "Faint", tipKo: "낮은 불투명도" }],
      "gesture",
      "light",
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=30초 동세");
    expect(csv).toContain("선택됨");
  });

  it("hydrates focus and guide options from URL and exports CSV", () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:trace-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/learn/trace?focus=perspective&guide=contrast"]}>
        <TracePracticePage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText("연습 방법과 가이드 도구 알아보기"));
    const guide = within(screen.getByRole("region", { name: "연습 방법 참고" }));
    expect(guide.getByRole("button", { name: "투시 확인" }).getAttribute("aria-pressed")).toBe("true");
    expect(guide.getByRole("button", { name: "흑백·반전 비교" }).getAttribute("aria-pressed")).toBe("true");

    const exportBtn = screen.getByRole("button", { name: "따라 그리기 가이드 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
