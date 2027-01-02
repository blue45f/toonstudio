// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DivisionServerInsightsPanel } from "./DivisionServerInsightsPanel";
import type { DivisionPipelineMatrix, DivisionRoyaltyLedger } from "./division-server-api";

const { fetchDivisionBinaryLocks, fetchDivisionPipelineMatrix, fetchDivisionRoyaltyLedger, koOnly } = vi.hoisted(() => ({
  fetchDivisionBinaryLocks: vi.fn(),
  fetchDivisionPipelineMatrix: vi.fn(),
  fetchDivisionRoyaltyLedger: vi.fn(),
  koOnly: (ko: string) => ko,
}));

vi.mock("./division-server-api", () => ({
  fetchDivisionBinaryLocks,
  fetchDivisionPipelineMatrix,
  fetchDivisionRoyaltyLedger,
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => koOnly,
  formatI18nTemplate: (template: string, values: Record<string, string | number>) =>
    template.replace(/\{(\w+)\}/gu, (_match, key: string) => String(values[key] ?? "")),
}));

const MATRIX: DivisionPipelineMatrix = {
  projectId: "project-1",
  generatedAt: "2027-01-02T00:00:00.000Z",
  windowWeeks: 5,
  stages: ["line"],
  episodes: [
    {
      episodeId: "episode-1",
      weekSlot: "2027-W01",
      totalSlices: 1,
      totalCuts: 20,
      completedCuts: 20,
      completionRate: 1,
      overdueCount: 0,
      retakeCount: 0,
      stages: [
        {
          stageCode: "line",
          sliceCount: 1,
          totalCuts: 20,
          approvedCuts: 20,
          stitchedCuts: 0,
          retakeCount: 0,
          overdueSliceCount: 0,
          expiredLeaseCount: 0,
          completionRate: 1,
          status: "approved",
          earliestDueAt: null,
          assigneeUserIds: ["user-1"],
        },
      ],
    },
  ],
  riskSummary: {
    overallHealth: "healthy",
    totalEpisodes: 1,
    totalSlices: 1,
    overdueSlices: 0,
    retakeSlices: 0,
    expiredLeases: 0,
    activeLocksCount: 0,
  },
};

const LEDGER: DivisionRoyaltyLedger = {
  projectId: "project-1",
  viewerScope: "self",
  parameters: { grossRevenueKrw: 0, platformFeeBps: 3_500, netRevenueKrw: 0, withholdingTaxBps: 330 },
  entries: [
    {
      id: "ledger-1",
      episodeId: "episode-1",
      payeeUserId: "user-1",
      roleCode: "line",
      settlementModel: "hybrid-base-plus-royalty",
      approvedCuts: 20,
      baseAmountKrw: 100_000,
      royaltyBps: 500,
      status: "accruing",
      settledAt: null,
      grossPayoutKrw: 100_000,
      withholdingTaxKrw: 3_300,
      netPayoutKrw: 96_700,
    },
  ],
  summary: {
    entryCount: 1,
    totalApprovedCuts: 20,
    totalGrossPayoutKrw: 100_000,
    totalWithholdingTaxKrw: 3_300,
    totalNetPayoutKrw: 96_700,
  },
};

describe("DivisionServerInsightsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("서버 매트릭스와 본인 원장을 보여준다", async () => {
    fetchDivisionPipelineMatrix.mockResolvedValue(MATRIX);
    fetchDivisionRoyaltyLedger.mockResolvedValue(LEDGER);
    fetchDivisionBinaryLocks.mockResolvedValue([
      {
        assetKey: "ep05/palace_hall.blend",
        projectId: "project-1",
        holderUserId: "user-1",
        lockReason: "조명 보정",
        expiresAt: "2027-01-02T12:00:00.000Z",
      },
    ]);
    render(
      <DivisionServerInsightsPanel
        projectId="project-1"
        episodeIds={["episode-1"]}
        partyNamesByUserId={new Map([["user-1", "박서윤"]])}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("승인됨")).not.toBeNull();
    });
    const matrixRegion = screen.getByRole("region", { name: "회차별 공정 진행 표" });
    expect(matrixRegion.tabIndex).toBe(0);
    matrixRegion.focus();
    expect(document.activeElement).toBe(matrixRegion);
    expect(matrixRegion.querySelector("table")).not.toBeNull();
    expect(fetchDivisionPipelineMatrix).toHaveBeenCalledWith("project-1", ["episode-1"]);
    expect(screen.getAllByText("박서윤").length).toBeGreaterThan(0);
    expect(screen.getByText(/본인 원장만 보고 있어요/u)).not.toBeNull();
    expect(screen.getByText(/합계 실지급 96,700원/u)).not.toBeNull();
    expect(screen.getByText("ep05/palace_hall.blend")).not.toBeNull();
    expect(fetchDivisionBinaryLocks).toHaveBeenCalledWith("project-1");
  });

  it("샘플 프로젝트는 서버를 조회하지 않는다", () => {
    render(
      <DivisionServerInsightsPanel
        projectId="sample-project"
        episodeIds={["episode-1"]}
        partyNamesByUserId={new Map()}
      />,
    );
    expect(fetchDivisionPipelineMatrix).not.toHaveBeenCalled();
    expect(fetchDivisionRoyaltyLedger).not.toHaveBeenCalled();
    expect(screen.getByText(/샘플 프로젝트에는 서버 매트릭스와 원장이 없어요/u)).not.toBeNull();
  });
});
