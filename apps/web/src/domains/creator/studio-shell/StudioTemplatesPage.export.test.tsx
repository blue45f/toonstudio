// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_TEMPLATE_CATALOG } from "../project/template-catalog";
import {
  buildStudioTemplatesCsv,
  escapeStudioTemplatesCsvCell,
  parseTemplateCategoryParam,
  parseTemplateSpecPresetParam,
} from "./studio-templates-csv";
import { StudioTemplatesPage } from "./StudioTemplatesPage";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("studio-templates-csv", () => {
  it("prepends UTF-8 BOM, guards formula cells, and parses URL filter params", () => {
    expect(escapeStudioTemplatesCsvCell("=CMD()")).toBe("'=CMD()");
    expect(parseTemplateCategoryParam("webtoon")).toBe("webtoon");
    expect(parseTemplateCategoryParam("invalid")).toBe("all");
    expect(parseTemplateSpecPresetParam("shortform-square")).toBe("shortform-square");

    const sample = STUDIO_TEMPLATE_CATALOG.slice(0, 2);
    const csv = buildStudioTemplatesCsv(sample, [sample[0]!.id]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(`${sample[0]!.id},${sample[0]!.category}`);
    expect(csv).toContain(",예,");
  });
});

describe("StudioTemplatesPage URL filter sync & CSV export", () => {
  it("hydrates ?cat=presentation&q=피칭, updates URL on category switch, copies link, and exports CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:templates-csv");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/studio/templates?cat=presentation&q=%ED%94%BC%EC%B9%AD"]}>
        <Routes>
          <Route
            path="/studio/templates"
            element={
              <>
                <StudioTemplatesPage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const openMenu = (name: RegExp) => fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
    openMenu(/종류 고르기|Choose a kind/u);
    expect(screen.getByRole("menuitemcheckbox", { name: /^발표 자료$|^Presentation$/u }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("피칭");

    openMenu(/종류 고르기|Choose a kind/u);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /^전체$|^All$/u }));
    expect(screen.getByTestId("loc-probe").textContent).toBe("/studio/templates?q=%ED%94%BC%EC%B9%AD");

    openMenu(/^더보기$|^More$/u);
    fireEvent.click(screen.getByRole("menuitem", { name: /필터 링크 복사|Copy filter link/u }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/studio/templates?q=%ED%94%BC%EC%B9%AD`,
      );
    });
    expect(await screen.findByText(/필터 링크를 복사했어요|Copied the filter link/u)).toBeTruthy();

    openMenu(/^더보기$|^More$/u);
    fireEvent.click(screen.getByRole("menuitem", { name: /템플릿 목록 CSV|Export templates CSV/u }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
