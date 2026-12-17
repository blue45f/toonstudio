import { beforeEach, describe, expect, it, vi } from "vitest";

import { CommunityService } from "./community.service";

const { getReviewsData } = vi.hoisted(() => ({
  getReviewsData: vi.fn(async () => ({ feed: [] })),
}));

vi.mock("../../server/reviews", () => ({ getReviewsData }));

// 공개 리뷰 피드는 limit 생략·비정상 값에서도 전체를 반환하면 안 된다.
// 서비스 경계에서 기본값 30, 상한 100으로 정규화되는지 확인한다.
describe("CommunityService 리뷰 피드 limit 정규화", () => {
  beforeEach(() => {
    getReviewsData.mockClear();
  });

  it.each([undefined, null, "", "  ", "abc", "0", "-5", "0.5", "Infinity", "NaN"])(
    "limit=%s 이면 기본값 30을 전달한다",
    async (limit) => {
      const service = new CommunityService();

      await service.getReviewsData({ limit }, null);

      expect(getReviewsData).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 30 }),
      );
    },
  );

  it("상한을 넘는 limit 은 100으로 제한한다", async () => {
    const service = new CommunityService();

    await service.getReviewsData({ limit: "1000" }, null);

    expect(getReviewsData).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 100 }),
    );
  });

  it("정상 limit 은 소수점을 버리고 그대로 전달한다", async () => {
    const service = new CommunityService();

    await service.getReviewsData({ limit: "7.9", offset: "3" }, "viewer-1");

    expect(getReviewsData).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 7, offset: 3, viewerId: "viewer-1" }),
    );
  });
});
