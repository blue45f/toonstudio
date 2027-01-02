import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "@/platform/api";

import {
  fetchDivisionPipelineMatrix,
  fetchDivisionRoyaltyLedger,
  fetchDivisionServerSlices,
  parseDivisionPipelineMatrix,
  parseDivisionRoyaltyLedger,
  parseDivisionServerSlices,
  transitionDivisionServerSlice,
} from "./division-server-api";

vi.mock("@/platform/api", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

const get = vi.mocked(api.get);
const post = vi.mocked(api.post);

const ROW = {
  id: "slice-1",
  projectId: "project-1",
  episodeId: "episode-1",
  stageCode: "line",
  cutStart: 1,
  cutEnd: 20,
  allowedFolders: ["20_LINE", "unknown-folder"],
  assigneeUserId: "user-1",
  status: "assigned",
  leaseExpiresAt: null,
  latestRevHash: null,
  dueAt: null,
  updatedAt: "2027-01-02T00:00:00.000Z",
};

describe("division-server-api", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("계약에 맞는 행만 남긴다", () => {
    expect(parseDivisionServerSlices({ slices: [ROW, { ...ROW, status: "leased" }] })).toEqual([
      { ...ROW, allowedFolders: ["20_LINE"] },
    ]);
    expect(() => parseDivisionServerSlices({})).toThrow("서버 슬라이스 목록");
  });

  it("프로젝트와 회차 식별자를 인코딩해 조회한다", async () => {
    get.mockResolvedValue({ slices: [ROW] });
    await expect(fetchDivisionServerSlices("project/1", "episode #1")).resolves.toHaveLength(1);
    expect(get).toHaveBeenCalledWith(
      "/production/projects/project%2F1/episodes/episode%20%231/slices",
    );
  });

  it("파이프라인 매트릭스를 검증하고 회차 목록을 쿼리로 넘긴다", async () => {
    const matrix = {
      projectId: "project-1",
      generatedAt: "2027-01-02T00:00:00.000Z",
      windowWeeks: 5,
      stages: ["line", "unknown-stage"],
      episodes: [
        {
          episodeId: "episode-1",
          weekSlot: "2027-W01",
          totalSlices: 1,
          totalCuts: 20,
          completedCuts: 0,
          completionRate: 0,
          overdueCount: 0,
          retakeCount: 0,
          stages: [
            {
              stageCode: "line",
              sliceCount: 1,
              totalCuts: 20,
              approvedCuts: 0,
              stitchedCuts: 0,
              retakeCount: 0,
              overdueSliceCount: 0,
              expiredLeaseCount: 0,
              completionRate: 0,
              status: "in_progress",
              earliestDueAt: null,
              assigneeUserIds: ["user-1", 42],
            },
          ],
        },
        { episodeId: 42 },
      ],
      riskSummary: {
        overallHealth: "watch",
        totalEpisodes: 1,
        totalSlices: 1,
        overdueSlices: 0,
        retakeSlices: 0,
        expiredLeases: 0,
        activeLocksCount: 2,
      },
    };
    const parsed = parseDivisionPipelineMatrix(matrix);
    expect(parsed.stages).toEqual(["line"]);
    expect(parsed.episodes).toHaveLength(1);
    expect(parsed.episodes[0]?.stages[0]?.assigneeUserIds).toEqual(["user-1"]);
    expect(() => parseDivisionPipelineMatrix({})).toThrow("파이프라인 매트릭스");

    get.mockResolvedValue(matrix);
    await fetchDivisionPipelineMatrix("project/1", ["episode-1", "episode-2"]);
    expect(get).toHaveBeenCalledWith(
      "/production/projects/project%2F1/pipeline-matrix?weeks=5&episodeIds=episode-1%2Cepisode-2",
    );
  });

  it("정산 원장을 검증하고 계산 입력을 쿼리로 넘긴다", async () => {
    const ledger = {
      projectId: "project-1",
      viewerScope: "self",
      parameters: { grossRevenueKrw: 1_000_000, platformFeeBps: 3_500, netRevenueKrw: 650_000, withholdingTaxBps: 330 },
      entries: [
        {
          id: "ledger-1",
          episodeId: "episode-1",
          payeeUserId: "user-1",
          roleCode: "line",
          settlementModel: "per-cut",
          approvedCuts: 20,
          baseAmountKrw: 100_000,
          royaltyBps: 0,
          status: "accruing",
          settledAt: null,
          grossPayoutKrw: 100_000,
          withholdingTaxKrw: 3_300,
          netPayoutKrw: 96_700,
        },
        { id: "ledger-2", roleCode: "unknown-role" },
      ],
      summary: {
        entryCount: 1,
        totalApprovedCuts: 20,
        totalGrossPayoutKrw: 100_000,
        totalWithholdingTaxKrw: 3_300,
        totalNetPayoutKrw: 96_700,
      },
    };
    expect(parseDivisionRoyaltyLedger(ledger).entries).toHaveLength(1);
    expect(() => parseDivisionRoyaltyLedger({})).toThrow("정산 원장");

    get.mockResolvedValue(ledger);
    await fetchDivisionRoyaltyLedger("project-1", { grossRevenueKrw: 1_000_000.9, platformFeeBps: 99_999 });
    expect(get).toHaveBeenCalledWith(
      "/production/projects/project-1/royalty-ledger?grossRevenueKrw=1000000&platformFeeBps=9000",
    );
  });

  it("상태 전이 결과를 검증해 돌려준다", async () => {
    post.mockResolvedValue({ slice: { ...ROW, status: "in_progress" } });
    await expect(transitionDivisionServerSlice("slice/1", "in_progress")).resolves.toMatchObject({
      status: "in_progress",
    });
    expect(post).toHaveBeenCalledWith("/production/slices/slice%2F1/transition", {
      toStatus: "in_progress",
    });
  });
});
