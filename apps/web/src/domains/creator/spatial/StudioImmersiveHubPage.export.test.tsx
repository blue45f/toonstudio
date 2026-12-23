// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildStudioImmersiveHubCsv,
  escapeImmersiveHubCsvCell,
  parseImmersiveStageParam,
} from "./studio-immersive-hub-csv";
import { STUDIO_IMMERSIVE_WORKFLOWS } from "./studio-immersive-workflows";
import { StudioImmersiveHubPage } from "./StudioImmersiveHubPage";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

vi.mock("@/domains/creator/xr-webtoon/XrWebtoonStudioHost", () => ({
  XrWebtoonStudioHost: () => <p>xr host</p>,
}));

vi.mock("./SpatialWebtoonReaderLauncher", () => ({
  SpatialWebtoonReaderLauncher: () => <p>reader launcher</p>,
}));

vi.mock("./studio-immersive-capabilities", async (importOriginal) => {
  const original = await importOriginal<typeof import("./studio-immersive-capabilities")>();
  return {
    ...original,
    inspectStudioImmersiveCapabilities: vi.fn().mockRejectedValue(new Error("no probe")),
  };
});

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc-probe">{`${loc.pathname}${loc.search}${loc.hash}`}</output>;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("studio-immersive-hub-csv", () => {
  it("prepends UTF-8 BOM, guards formula injection, and filters workflows by stage", () => {
    expect(escapeImmersiveHubCsvCell("=CMD()")).toBe("'=CMD()");
    expect(parseImmersiveStageParam("scene")).toBe("scene");
    expect(parseImmersiveStageParam("invalid")).toBe("all");

    const csv = buildStudioImmersiveHubCsv(STUDIO_IMMERSIVE_WORKFLOWS, null, "scene");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("background-stage,scene");
    expect(csv).not.toContain("expressive-ink,draw");
  });
});

describe("StudioImmersiveHubPage stage URL sync & CSV export", () => {
  it("filters starter kits via ?stage=character, copies hub link, and downloads spatial CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:immersive-csv");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/studio/immersive?stage=character#immersive-kit-title"]}>
        <Routes>
          <Route
            path="/studio/immersive"
            element={
              <>
                <StudioImmersiveHubPage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("button", { name: "캐릭터" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("캐릭터 턴어라운드")).toBeTruthy();
    expect(screen.queryByText("세로 원고 깊이 3단")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "장면" }));
    expect(screen.getByTestId("loc-probe").textContent).toBe("/studio/immersive?stage=scene#immersive-kit-title");
    expect(screen.getByText("세로 원고 깊이 3단")).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "주소 복사" }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/studio/immersive?stage=scene#immersive-kit-title`,
      );
    });
    expect((await screen.findByText("주소를 복사했어요.")).getAttribute("role")).toBe("status");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "작업·진단 표 받기" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
