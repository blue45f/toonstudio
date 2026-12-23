// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_PRODUCTION_TOOLS } from "./studio-production-toolchain";
import {
  buildStudioProductionToolchainCsv,
  escapeToolchainCsvCell,
  parseBridgeTrackParam,
  parseToolchainStateFilterParam,
} from "./studio-production-toolchain-csv";
import {
  StudioEngineCenterPage,
  StudioProductionToolchainPage,
} from "./StudioProductionToolchainPage";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</output>;
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.clearAllMocks();
});

describe("studio-production-toolchain-csv", () => {
  it("prepends UTF-8 BOM, guards formula cells, and parses track/status params", () => {
    expect(escapeToolchainCsvCell("@IMPORTXML()")).toBe("'@IMPORTXML()");
    expect(parseBridgeTrackParam("comfy-deterministic-seed")).toBe("comfy-deterministic-seed");
    expect(parseBridgeTrackParam("invalid")).toBe("flamenco-render-queue");
    expect(parseToolchainStateFilterParam("blocked")).toBe("blocked");
    expect(parseToolchainStateFilterParam("invalid")).toBe("all");

    const sampleTools = STUDIO_PRODUCTION_TOOLS.slice(0, 2);
    const states = new Map([[sampleTools[0]!.id, "available" as const]]);
    const csv = buildStudioProductionToolchainCsv(sampleTools, states, "open");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(`${sampleTools[0]!.id},${sampleTools[0]!.name}`);
  });
});

describe("StudioProductionToolchainPage & StudioEngineCenterPage URL sync & CSV export", () => {
  it("syncs ?track= in overview, copies link, exports CSV, and syncs ?status= in engines", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:toolchain-csv");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/studio/toolchain?track=comfy-deterministic-seed"]}>
        <Routes>
          <Route
            path="/studio/toolchain"
            element={
              <>
                <StudioProductionToolchainPage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText("전문 실행 트랙과 영수증 안내"));
    expect(
      screen.getByTestId("toolchain-rea-track-comfy-deterministic-seed").getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(screen.getByTestId("toolchain-rea-track-scribus-cmyk-preflight"));
    expect(screen.getByTestId("loc-probe").textContent).toBe(
      "/studio/toolchain?track=scribus-cmyk-preflight",
    );

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "도구체인 링크 복사" }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/studio/toolchain?track=scribus-cmyk-preflight`,
      );
    });
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "도구체인 링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitem", { name: "제작 도구·라이선스 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    cleanup();

    render(
      <MemoryRouter initialEntries={["/studio/engines?status=blocked"]}>
        <Routes>
          <Route path="/studio/engines" element={<StudioEngineCenterPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Mixbox" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Tesseract OCR" })).toBeNull();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
