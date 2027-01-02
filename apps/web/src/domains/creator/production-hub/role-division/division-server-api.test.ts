import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "@/platform/api";

import {
  fetchDivisionServerSlices,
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
