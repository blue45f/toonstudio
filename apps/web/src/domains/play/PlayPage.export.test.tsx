// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayPage } from "./PlayPage";
import { PLAY_GAMES } from "./game-registry";
import { buildPlayCatalogCsv, escapePlayCatalogCsvCell } from "./play-catalog-csv";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("PlayPage filter link copy & catalog CSV export", () => {
  it("escapes CSV formula cells and prepends UTF-8 BOM", () => {
    expect(escapePlayCatalogCsvCell("+스케치")).toBe("'+스케치");
    const csv = buildPlayCatalogCsv(PLAY_GAMES.slice(0, 2), [PLAY_GAMES[0]?.id ?? ""], 1, 5);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("콘텐츠명");
  });

  it("renders 44px copy and CSV export controls in the play library header", () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:play-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/play?tab=draw"]}>
        <PlayPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("play-filter-chip-draw").getAttribute("aria-pressed")).toBe("true");

    const exportBtn = screen.getByRole("button", { name: /콘텐츠·기록 요약 CSV/u });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
