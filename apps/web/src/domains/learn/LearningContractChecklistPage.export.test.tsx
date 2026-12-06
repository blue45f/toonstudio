// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LearningContractChecklistPage } from "./LearningContractChecklistPage";
import {
  buildContractChecklistSummaryCsv,
  escapeContractChecklistCsvCell,
  parseContractClauseParam,
  parseContractRsRatioParam,
} from "./learning-contract-checklist-csv";

afterEach(() => {
  cleanup();
});

describe("LearningContractChecklistPage deep-link & clause CSV", () => {
  it("parses clause/rs query params and builds BOM-prefixed CSV", () => {
    expect(parseContractClauseParam("secondary-ip-split")).toBe("secondary-ip-split");
    expect(parseContractClauseParam("invalid")).toBe("mg-recoup-net");
    expect(parseContractRsRatioParam("60-40")).toBe("60-40");
    expect(parseContractRsRatioParam("invalid")).toBe("70-30");
    expect(escapeContractChecklistCsvCell("=RS()")).toBe("'=RS()");

    const csv = buildContractChecklistSummaryCsv("secondary-ip-split", "60-40");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("60:40");
    expect(csv).toContain("선택됨");
  });

  it("hydrates clause and RS ratio from URL and exports CSV", () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:contract-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/learn/contract-checklist?clause=hiatus-welfare&rs=50-50"]}>
        <LearningContractChecklistPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("contract-rea-clause-hiatus-welfare").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("contract-rea-rs-50-50").getAttribute("aria-pressed")).toBe("true");

    const exportBtn = screen.getByRole("button", { name: "계약 조항 요약 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
