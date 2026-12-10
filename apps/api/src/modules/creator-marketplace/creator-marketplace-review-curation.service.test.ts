import "reflect-metadata";

import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { isAdminUser } from "../../server/app-config";
import { CreatorMarketplaceReviewCurationRepository } from "./creator-marketplace-review-curation.repository";
import { CreatorMarketplaceReviewCurationService } from "./creator-marketplace-review-curation.service";

vi.mock("../../server/app-config", () => ({ isAdminUser: vi.fn() }));

const initial = { reviewId: "legacy-review", placement: "normal" as const, revision: 0,
  reason: null, updatedBy: null, updatedAt: null };
const command = { placement: "featured", expectedRevision: 0, reason: "실제 사용 경험이 구체적입니다." };

describe("마켓 후기 큐레이션 서비스 권한과 입력 경계", () => {
  const repository = new CreatorMarketplaceReviewCurationRepository();
  const get = vi.spyOn(repository, "get");
  const set = vi.spyOn(repository, "set");
  const service = new CreatorMarketplaceReviewCurationService(repository);

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(isAdminUser).mockImplementation(async (userId) => userId === "admin" || userId === "operator");
    get.mockResolvedValue(initial);
    set.mockResolvedValue({ ...initial, placement: "featured", revision: 1,
      reason: command.reason, updatedBy: "admin", updatedAt: "2026-12-09T00:00:00.000Z" });
  });

  it.each([null, "owner", "publisher", "ordinary-user"])("계정 %s는 소유자여도 관리자 상태를 읽거나 바꾸지 못한다", async (actor) => {
    await expect(service.get(initial.reviewId, actor)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.set(initial.reviewId, actor, command)).rejects.toBeInstanceOf(ForbiddenException);
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it.each(["admin", "operator"])("정본 권한을 가진 %s만 저장소로 전달한다", async (actor) => {
    expect(await service.get(initial.reviewId, actor)).toEqual(initial);
    await service.set(initial.reviewId, actor, { ...command, reason: "  유용한 후기  " });
    expect(set).toHaveBeenCalledWith(initial.reviewId, actor, { ...command, reason: "유용한 후기" });
  });

  it("서비스 직접 호출도 잘못된 id와 추가 필드를 거부한다", async () => {
    await expect(service.get("", "admin")).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(initial.reviewId, "admin", { ...command, hidden: true })).rejects.toBeInstanceOf(BadRequestException);
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("잠금 시점에 철회된 관리자 권한의 403을 그대로 유지한다", async () => {
    set.mockRejectedValueOnce(new ForbiddenException({ code: "market_review_curation_forbidden" }));
    await expect(service.set(initial.reviewId, "admin", command)).rejects.toBeInstanceOf(ForbiddenException);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("409 충돌을 자동으로 다시 저장하지 않는다", async () => {
    const error = new ConflictException({ code: "market_review_curation_conflict", currentRevision: 4 });
    set.mockRejectedValueOnce(error);
    await expect(service.set(initial.reviewId, "admin", command)).rejects.toBe(error);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it("데이터베이스 오류 원문 대신 명시적인 일시 불가 코드를 돌려준다", async () => {
    get.mockRejectedValueOnce(new Error("private-database-host"));
    const error = await service.get(initial.reviewId, "admin").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    if (!(error instanceof ServiceUnavailableException)) throw new Error("서비스 오류가 필요합니다.");
    expect(error.getResponse()).toEqual({ code: "market_review_curation_unavailable" });
    expect(JSON.stringify(error.getResponse())).not.toContain("private-database-host");
  });
});
