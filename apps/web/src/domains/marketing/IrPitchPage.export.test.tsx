// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  buildIrPitchSummaryCsv,
  parseIrPresentSceneParam,
} from "./ir-pitch-csv";
import { BUSINESS_MODEL, CAPABILITIES, VALIDATION_GOALS } from "./ir-pitch-data";
import { IrPitchPage } from "./IrPitchPage";

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("IrPitchPage ?presentScene= deep-link & IR metrics CSV export", () => {
  it("parses presentScene param and escapes spreadsheet formula prefixes in CSV", () => {
    expect(parseIrPresentSceneParam("?present=1&presentScene=4", 10)).toBe(3);
    expect(parseIrPresentSceneParam("", 10)).toBe(0);

    const csv = buildIrPitchSummaryCsv(
      CAPABILITIES,
      BUSINESS_MODEL,
      [{ ...VALIDATION_GOALS[0]!, value: "=5,000" }],
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=5,000");
  });

  it("opens presentation at ?present=1&presentScene=3, copies IR link, and exports CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:ir-pitch");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/ir?present=1&presentScene=3"]}>
        <IrPitchPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("dialog", { name: "IR 발표 모드" }).textContent).toContain("3 / 10");
    fireEvent.keyDown(window, { key: "Escape" });

    const copyBtn = screen.getByTestId("ir-pitch-copy-link");
    const exportBtn = screen.getByTestId("ir-pitch-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("presentScene=3");

    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
