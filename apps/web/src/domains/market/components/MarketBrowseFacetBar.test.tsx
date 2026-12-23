// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarketBrowseFacetBar } from "./MarketBrowseFacetBar";

afterEach(cleanup);

describe("MarketBrowseFacetBar", () => {
  it("renders 44px team & studio license scope presets and toggles license + commercial params", () => {
    const onPatchParams = vi.fn();
    render(
      <MemoryRouter>
        <MarketBrowseFacetBar
          query={{}}
          hasActiveFilters={false}
          displaySort="server"
          onChangeDisplaySort={vi.fn()}
          onPatchParams={onPatchParams}
          onApplyPresetSearch={vi.fn()}
        />
      </MemoryRouter>,
    );

    const group = screen.getByTestId("market-usage-scope-presets");
    expect(group).toBeTruthy();

    const cc0Btn = screen.getByTestId("market-scope-team-open-cc0");
    expect(cc0Btn.className).toContain("min-h-11");
    expect(cc0Btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(cc0Btn);
    expect(onPatchParams).toHaveBeenCalledWith({
      license: "cc0-1.0",
      commercial: "true",
    });
  });

  it("clears active team license scope preset when clicked again", () => {
    const onPatchParams = vi.fn();
    render(
      <MemoryRouter>
        <MarketBrowseFacetBar
          query={{ license: "cc-by-4.0", commercial: true }}
          hasActiveFilters
          displaySort="server"
          onChangeDisplaySort={vi.fn()}
          onPatchParams={onPatchParams}
          onApplyPresetSearch={vi.fn()}
        />
      </MemoryRouter>,
    );

    const ccbyBtn = screen.getByTestId("market-scope-team-attr-ccby");
    expect(ccbyBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(ccbyBtn);
    expect(onPatchParams).toHaveBeenCalledWith({
      license: null,
      commercial: null,
    });
  });

  it("maps kind, license, and engine to Korean labels when saving a filter preset", () => {
    localStorage.clear();
    render(
      <MemoryRouter>
        <MarketBrowseFacetBar
          query={{ kind: "brush", license: "toonstudio-standard", engine: "canvas2d" }}
          hasActiveFilters
          displaySort="server"
          onChangeDisplaySort={vi.fn()}
          onPatchParams={vi.fn()}
          onApplyPresetSearch={vi.fn()}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "필터 프리셋 저장" }));
    expect(
      screen.getByRole("button", { name: "브러시 · 2D 캔버스 · ToonStudio 표준 사용권" }),
    ).toBeTruthy();
    localStorage.clear();
  });
});
