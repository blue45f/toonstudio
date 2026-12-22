// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioAssetHubPage } from "./StudioAssetHubPage";
import { resolveStudioAssetHubView } from "./studio-asset-hub-view";

vi.mock("./StudioFrontDoorPages", () => ({
  StudioAssetsPage: () => <div>asset overview content</div>,
}));
vi.mock("./StudioSeriesKitPanel", () => ({
  StudioSeriesKitPanel: ({ projectId }: { projectId: string }) => <div>series kit for {projectId}</div>,
}));
vi.mock("@/domains/market/public/market-browse-page", () => ({
  MarketBrowsePage: () => <div>market browse content</div>,
}));
vi.mock("@/domains/market/public/market-cloud-library-page", () => ({
  MarketLibraryPage: ({ embedded }: { embedded?: boolean }) => <div data-embedded={embedded}>cloud library content</div>,
}));
vi.mock("@/domains/market/public/market-owned-resources-page", () => ({
  MarketManagePage: () => <div>seller center content</div>,
}));

const openMenu = (name: RegExp) => fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });

beforeEach(() => useI18n.getState().setLang("ko"));
afterEach(cleanup);

describe("StudioAssetHubPage", () => {
  it("normalizes unknown view names to the asset overview", () => {
    expect(resolveStudioAssetHubView(null)).toBe("overview");
    expect(resolveStudioAssetHubView("unknown")).toBe("overview");
    expect(resolveStudioAssetHubView("library")).toBe("library");
    expect(resolveStudioAssetHubView("series-kit")).toBe("series-kit");
  });

  it("keeps project context while switching between one canonical set of asset views", async () => {
    render(
      <MemoryRouter initialEntries={["/studio/assets?view=library&project=project-12"]}>
        <StudioAssetHubPage />
      </MemoryRouter>,
    );

    expect((await screen.findByText("cloud library content")).getAttribute("data-embedded")).toBe("true");
    expect(screen.getByText("프로젝트 project-12에 연결")).toBeTruthy();
    openMenu(/^내 소재, 소재 화면$/u);
    expect(screen.getByRole("menuitem", { name: /마켓에서 찾기/u }).getAttribute("href"))
      .toBe("/studio/assets?project=project-12&view=market");
    expect(screen.getByRole("menuitem", { name: /내 소재/u }).getAttribute("aria-current"))
      .toBe("page");
    expect(screen.getByRole("menuitem", { name: "Series Kit" }).getAttribute("href"))
      .toBe("/studio/assets?project=project-12&view=series-kit");
  });

  it("renders a project Series Kit without creating a second settings route", () => {
    render(
      <MemoryRouter initialEntries={["/studio/assets?view=series-kit&project=project-12"]}>
        <StudioAssetHubPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("series kit for project-12")).toBeTruthy();
  });

  it("does not offer project style editing without an explicit project", () => {
    render(
      <MemoryRouter initialEntries={["/studio/assets?view=series-kit"]}>
        <StudioAssetHubPage />
      </MemoryRouter>,
    );

    expect(screen.getByText("프로젝트에서 Series Kit를 열어 주세요")).toBeTruthy();
    openMenu(/소재 화면/u);
    expect(screen.getAllByRole("menuitem").length).toBeGreaterThan(1);
    expect(screen.queryByRole("menuitem", { name: "Series Kit" })).toBeNull();
  });

  it("renders seller capabilities without creating a second Studio asset route", async () => {
    render(
      <MemoryRouter initialEntries={["/studio/assets?view=seller"]}>
        <StudioAssetHubPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("seller center content")).toBeTruthy();
    openMenu(/^배포 관리, 소재 화면$/u);
    expect(screen.getByRole("menuitem", { name: /소재 홈/u }).getAttribute("href"))
      .toBe("/studio/assets");
  });
});
