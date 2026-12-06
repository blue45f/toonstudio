// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  buildPdfWorkbenchPlanCsv,
  escapePdfWorkbenchCsvCell,
  readPdfWorkbenchUrlState,
} from "./pdf-workbench-csv";
import { EMPTY_PDF_METADATA_FORM } from "./pdf-workbench-metadata";
import { addPdfSource, createPdfWorkbenchState } from "./pdf-workbench-model";
import { PdfWorkbenchPage } from "./PdfWorkbenchPage";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

beforeEach(() => {
  vi.clearAllMocks();
  useI18n.setState({ lang: "ko" });
  window.history.replaceState({}, "", "/studio/pdf-workbench");
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  window.history.replaceState({}, "", "/studio/pdf-workbench");
});

describe("pdf-workbench-csv", () => {
  it("prepends UTF-8 BOM, neutralizes formula injection, and parses URL specs", () => {
    expect(escapePdfWorkbenchCsvCell("=SUM(1,2)")).toBe('"\'=SUM(1,2)"');
    const parsed = readPdfWorkbenchUrlState("?trim=a5-tankobon-spread&ink=pdfx4-font-outline");
    expect(parsed).toEqual({
      trim: "a5-tankobon-spread",
      ink: "pdfx4-font-outline",
    });

    const state = addPdfSource(createPdfWorkbenchState(), {
      id: "src-1",
      name: "=단행본1권.pdf",
      sizeBytes: 1024,
      pageCount: 2,
    });
    const csv = buildPdfWorkbenchPlanCsv(
      state,
      "a5-tankobon-spread",
      "pdfx4-font-outline",
      { ...EMPTY_PDF_METADATA_FORM, title: "테스트 단행본", author: "+작가" },
    );

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("1,'=단행본1권.pdf,1,0,a5-tankobon-spread,pdfx4-font-outline,테스트 단행본,'+작가");
  });
});

describe("PdfWorkbenchPage URL sync & CSV export (router-less safe)", () => {
  it("hydrates trim/ink from window.location.search, updates URL, copies link, and exports CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:pdf-wb");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    window.history.replaceState({}, "", "/studio/pdf-workbench?trim=a5-tankobon-spread");
    render(<PdfWorkbenchPage />);

    expect(screen.getByTestId("pdf-rea-trim-a5-tankobon-spread").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("pdf-rea-ink-pdfx4-font-outline"));
    expect(window.location.search).toBe("?trim=a5-tankobon-spread&ink=pdfx4-font-outline");

    fireEvent.click(screen.getByRole("button", { name: "규격 링크 복사" }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/studio/pdf-workbench?trim=a5-tankobon-spread&ink=pdfx4-font-outline`,
      );
    });
    expect(screen.getByRole("button", { name: "규격 링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "페이지·인쇄 규격 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
