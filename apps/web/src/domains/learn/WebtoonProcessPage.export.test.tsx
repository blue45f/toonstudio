// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { WebtoonProcessPage } from "./WebtoonProcessPage";
import {
  buildWebtoonProcessCsv,
  escapeWebtoonProcessCsvCell,
  parseProcessGuideViewParam,
  parseProductionModelParam,
} from "./webtoon-process-csv";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
});

describe("WebtoonProcessPage view/model deep-link & process CSV", () => {
  it("parses view/model params and builds BOM-prefixed process CSV", () => {
    expect(parseProcessGuideViewParam("rolling")).toBe("rolling");
    expect(parseProcessGuideViewParam("invalid")).toBe("lifecycle");
    expect(parseProductionModelParam("studio")).toBe("studio");
    expect(parseProductionModelParam("invalid")).toBe("solo");
    expect(escapeWebtoonProcessCsvCell("=GATE()")).toBe("'=GATE()");

    const csv = buildWebtoonProcessCsv("studio", "rolling");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("생애주기");
    expect(csv).toContain("회차파이프라인");
  });

  it("hydrates model and view from URL and triggers process CSV download", () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:process-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/learn/process?model=studio&view=rolling"]}>
        <WebtoonProcessPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "CP·스튜디오 분업형" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /실제 연재는 한 회차가 아니라/u })).toBeTruthy();

    const exportBtn = screen.getByRole("button", { name: /생애주기·회차 공정 CSV/u });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
