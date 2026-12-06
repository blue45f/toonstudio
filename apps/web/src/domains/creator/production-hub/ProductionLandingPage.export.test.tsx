// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";

import { ProductionLandingPage } from "./ProductionLandingPage";
import {
  buildProductionPortfolioCsv,
  escapeProductionLandingCsvCell,
  parsePortfolioHealthFilterParam,
} from "./production-landing-csv";

vi.mock("./production-dashboard-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./production-dashboard-api")>();
  return {
    ...actual,
    listProductionProjects: vi.fn().mockResolvedValue({
      projects: [
        {
          projectId: "proj-risk",
          workId: "work-risk",
          title: "위험 프로젝트",
          coverImageUrl: null,
          collaborationModel: "studio-production",
          revision: 1,
          updatedAt: "2026-12-01T00:00:00.000Z",
          access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
          healthScore: 45,
          activeEpisodeCount: 2,
          readyBufferCount: 0,
          criticalRiskCount: 1,
          overdueTaskCount: 1,
          blockedTaskCount: 1,
          unassignedTaskCount: 0,
          reviewTaskCount: 1,
          nextReleaseAt: "2026-12-10T00:00:00.000Z",
          forecastFinishAt: "2026-12-11T00:00:00.000Z",
          scheduleConfidencePercent: 50,
        },
        {
          projectId: "proj-ok",
          workId: "work-ok",
          title: "안정 프로젝트",
          coverImageUrl: null,
          collaborationModel: "studio-production",
          revision: 1,
          updatedAt: "2026-12-01T00:00:00.000Z",
          access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
          healthScore: 90,
          activeEpisodeCount: 1,
          readyBufferCount: 3,
          criticalRiskCount: 0,
          overdueTaskCount: 0,
          blockedTaskCount: 0,
          unassignedTaskCount: 0,
          reviewTaskCount: 0,
          nextReleaseAt: "2026-12-15T00:00:00.000Z",
          forecastFinishAt: "2026-12-14T00:00:00.000Z",
          scheduleConfidencePercent: 92,
        },
      ],
    }),
    getProductionPersonalInbox: vi.fn().mockResolvedValue({
      items: [],
      counts: { dueToday: 0, inProgress: 0, review: 0, ready: 0, waitingInput: 0, blockingOthers: 0 },
    }),
    getProductionProjectCollabRecord: vi.fn().mockResolvedValue({
      aggregate: {
        projectId: "proj-risk",
        title: "위험 프로젝트",
        parties: [],
        assignments: [],
        notifications: [],
        reviewDecisions: [],
        handoffs: [],
      },
    }),
  };
});

vi.mock("../studio-team-comment-client", () => ({
  listStudioTeamComments: vi.fn().mockResolvedValue({ items: [] }),
}));

beforeEach(() => {
  useApp.setState({ userId: "user-1", sessionToken: "tok" });
});

afterEach(() => {
  cleanup();
  useApp.setState({ userId: null, sessionToken: null });
});

describe("ProductionLandingPage health filter & portfolio CSV", () => {
  it("parses health filter param and builds BOM-prefixed portfolio CSV", () => {
    expect(parsePortfolioHealthFilterParam("risk")).toBe("risk");
    expect(parsePortfolioHealthFilterParam("healthy")).toBe("healthy");
    expect(parsePortfolioHealthFilterParam("other")).toBe("all");
    expect(escapeProductionLandingCsvCell("@작업")).toBe("'@작업");

    const csv = buildProductionPortfolioCsv(
      [
        {
          projectId: "p-1",
          workId: "w-1",
          title: "=위험원고",
          coverImageUrl: null,
          collaborationModel: "studio-production",
          revision: 1,
          updatedAt: "2026-12-01T00:00:00.000Z",
          access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
          healthScore: 55,
          activeEpisodeCount: 2,
          readyBufferCount: 1,
          criticalRiskCount: 1,
          overdueTaskCount: 1,
          blockedTaskCount: 0,
          unassignedTaskCount: 0,
          reviewTaskCount: 1,
          nextReleaseAt: null,
          forecastFinishAt: null,
          scheduleConfidencePercent: 60,
        },
      ],
      [],
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=위험원고");
  });

  it("filters portfolio cards by health query param and exports CSV", async () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:portfolio-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/production?health=healthy"]}>
        <ProductionLandingPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("안정 프로젝트")).toBeTruthy();

    const exportBtn = screen.getByRole("button", { name: "포트폴리오·작업함 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
