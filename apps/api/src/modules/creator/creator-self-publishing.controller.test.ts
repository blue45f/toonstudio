// 자체 연재(릴리스 승인·게시·예약 취소·예약 목록·통계) 컨트롤러 경계 테스트.
// 서비스는 mock으로 두고 DTO 검증과 위임을 검증한다. DB 로직은
// community-publishing-self-scheduling.test.ts에서 fake db로 검증한다.
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";

import { CreatorController } from "./creator.controller";
import {
  CreatorSeriesParamsDto,
  CreatorWorkParamsDto,
  CreatorWorkReleaseParamsDto,
  DecideCreatorWorkReleaseDto,
  PublishCreatorWorkReleaseDto,
} from "./creator.dto";
import { CreatorService } from "./creator.service";
import { CreatorSelfPublishingService } from "./creator-self-publishing.service";

const WORK_ID = "work-1";
const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const SERIES_ID = "series-1";
const USER_ID = "owner-1";

const { isAdminUser } = vi.hoisted(() => ({
  isAdminUser: vi.fn(),
}));

vi.mock("../../server/app-config", () => ({
  isAdminUser,
}));

const creatorService = {};

const selfPublishingService = {
  decideWorkRelease: vi.fn(),
  publishWorkRelease: vi.fn(),
  unpublishWork: vi.fn(),
  cancelScheduledPublication: vi.fn(),
  listScheduledPublications: vi.fn(),
  getSeriesStats: vi.fn(),
};

function createController(): CreatorController {
  return new CreatorController(
    creatorService as unknown as CreatorService,
    selfPublishingService as unknown as CreatorSelfPublishingService,
  );
}

const paramMetadata = { type: "param" as const, metatype: undefined, data: undefined };
const bodyMetadata = { type: "body" as const, metatype: undefined, data: undefined };

describe("CreatorController 자체 연재 DTO 검증", () => {
  it("릴리스 경로는 UUID 릴리스 ID와 trim된 작품 ID만 받는다", () => {
    expect(
      new ZodValidationPipe(CreatorWorkReleaseParamsDto).transform(
        { id: " work-1 ", releaseId: RELEASE_ID },
        paramMetadata,
      ),
    ).toEqual({ id: "work-1", releaseId: RELEASE_ID });
    expect(() =>
      new ZodValidationPipe(CreatorWorkReleaseParamsDto).transform(
        { id: WORK_ID, releaseId: "not-a-uuid" },
        paramMetadata,
      ),
    ).toThrow(BadRequestException);
  });

  it("승인 결정은 approve·reject만 받고 note는 500자까지 받는다", () => {
    expect(
      new ZodValidationPipe(DecideCreatorWorkReleaseDto).transform(
        { action: "approve", note: " 좋아요 " },
        bodyMetadata,
      ),
    ).toEqual({ action: "approve", note: "좋아요" });
    expect(
      new ZodValidationPipe(DecideCreatorWorkReleaseDto).transform(
        { action: "reject" },
        bodyMetadata,
      ),
    ).toEqual({ action: "reject" });
    expect(() =>
      new ZodValidationPipe(DecideCreatorWorkReleaseDto).transform(
        { decision: "approved" },
        bodyMetadata,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      new ZodValidationPipe(DecideCreatorWorkReleaseDto).transform(
        { action: "approve", note: "x".repeat(501) },
        bodyMetadata,
      ),
    ).toThrow(BadRequestException);
  });

  it("릴리스 게시는 public이 기본값이고 private은 받지 않는다", () => {
    expect(
      new ZodValidationPipe(PublishCreatorWorkReleaseDto).transform({}, bodyMetadata),
    ).toEqual({ visibility: "public" });
    expect(
      new ZodValidationPipe(PublishCreatorWorkReleaseDto).transform(
        { visibility: "unlisted", scheduledAt: "2026-12-02T10:00:00+09:00" },
        bodyMetadata,
      ),
    ).toEqual({ visibility: "unlisted", scheduledAt: "2026-12-02T10:00:00+09:00" });
    expect(() =>
      new ZodValidationPipe(PublishCreatorWorkReleaseDto).transform(
        { visibility: "private" },
        bodyMetadata,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      new ZodValidationPipe(PublishCreatorWorkReleaseDto).transform(
        { scheduledAt: "내일 오전" },
        bodyMetadata,
      ),
    ).toThrow(BadRequestException);
  });

  it("시리즈 경로는 trim된 시리즈 ID만 받는다", () => {
    expect(
      new ZodValidationPipe(CreatorSeriesParamsDto).transform(
        { seriesId: " series-1 " },
        paramMetadata,
      ),
    ).toEqual({ seriesId: "series-1" });
    expect(() =>
      new ZodValidationPipe(CreatorSeriesParamsDto).transform(
        { seriesId: "   " },
        paramMetadata,
      ),
    ).toThrow(BadRequestException);
  });
});

describe("CreatorController 자체 연재 위임", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("릴리스 승인 결정을 인증 사용자와 검증된 값만 서비스에 전달한다", async () => {
    selfPublishingService.decideWorkRelease.mockResolvedValue({ id: RELEASE_ID, state: "approved" });
    const params = new ZodValidationPipe(CreatorWorkReleaseParamsDto).transform(
      { id: WORK_ID, releaseId: RELEASE_ID },
      paramMetadata,
    );
    const body = new ZodValidationPipe(DecideCreatorWorkReleaseDto).transform(
      { action: "approve", note: "승인합니다" },
      bodyMetadata,
    );

    await expect(createController().decideWorkRelease(params, body, USER_ID)).resolves.toEqual({
      id: RELEASE_ID,
      state: "approved",
    });
    expect(selfPublishingService.decideWorkRelease).toHaveBeenCalledWith(
      USER_ID,
      WORK_ID,
      RELEASE_ID,
      { action: "approve", note: "승인합니다" },
    );
  });

  it("릴리스 게시(예약 포함)를 인증 사용자와 검증된 값만 서비스에 전달한다", async () => {
    selfPublishingService.publishWorkRelease.mockResolvedValue({ state: "scheduled" });
    const params = new ZodValidationPipe(CreatorWorkReleaseParamsDto).transform(
      { id: WORK_ID, releaseId: RELEASE_ID },
      paramMetadata,
    );
    const body = new ZodValidationPipe(PublishCreatorWorkReleaseDto).transform(
      { visibility: "public", scheduledAt: "2026-12-02T10:00:00+09:00" },
      bodyMetadata,
    );

    await expect(createController().publishWorkRelease(params, body, USER_ID)).resolves.toEqual({
      state: "scheduled",
    });
    expect(selfPublishingService.publishWorkRelease).toHaveBeenCalledWith(
      USER_ID,
      WORK_ID,
      RELEASE_ID,
      { visibility: "public", scheduledAt: "2026-12-02T10:00:00+09:00" },
    );
  });

  it("게시 취소와 예약 취소를 인증 사용자 범위로 서비스에 전달한다", async () => {
    selfPublishingService.unpublishWork.mockResolvedValue({ state: "unpublished" });
    selfPublishingService.cancelScheduledPublication.mockResolvedValue({
      workId: WORK_ID,
      source: "release",
      state: "unpublished",
    });
    const params = new ZodValidationPipe(CreatorWorkParamsDto).transform(
      { id: WORK_ID },
      paramMetadata,
    );

    await expect(createController().unpublishWork(params, USER_ID)).resolves.toEqual({
      state: "unpublished",
    });
    expect(selfPublishingService.unpublishWork).toHaveBeenCalledWith(USER_ID, WORK_ID);

    await expect(createController().cancelScheduledPublication(params, USER_ID)).resolves.toEqual({
      workId: WORK_ID,
      source: "release",
      state: "unpublished",
    });
    expect(selfPublishingService.cancelScheduledPublication).toHaveBeenCalledWith(USER_ID, WORK_ID);
  });

  it("예약 목록과 연재 통계를 인증 사용자 범위로 서비스에 전달한다", async () => {
    selfPublishingService.listScheduledPublications.mockResolvedValue({
      seriesId: SERIES_ID,
      seriesStatus: "ongoing",
      items: [],
    });
    selfPublishingService.getSeriesStats.mockResolvedValue({
      seriesId: SERIES_ID,
      episodes: [],
      totals: { episodes: 0, views: 0, likes: 0, comments: 0, bookmarks: 0, followers: 0 },
    });
    const params = new ZodValidationPipe(CreatorSeriesParamsDto).transform(
      { seriesId: SERIES_ID },
      paramMetadata,
    );

    await expect(createController().listScheduledPublications(params, USER_ID)).resolves.toEqual({
      seriesId: SERIES_ID,
      seriesStatus: "ongoing",
      items: [],
    });
    expect(selfPublishingService.listScheduledPublications).toHaveBeenCalledWith(USER_ID, SERIES_ID);

    await expect(createController().getSeriesStats(params, USER_ID)).resolves.toEqual({
      seriesId: SERIES_ID,
      episodes: [],
      totals: { episodes: 0, views: 0, likes: 0, comments: 0, bookmarks: 0, followers: 0 },
    });
    expect(selfPublishingService.getSeriesStats).toHaveBeenCalledWith(USER_ID, SERIES_ID);
  });

  it("자체 연재 API는 인증 헤더가 없으면 서비스 호출 전에 닫는다", async () => {
    const releaseParams = new ZodValidationPipe(CreatorWorkReleaseParamsDto).transform(
      { id: WORK_ID, releaseId: RELEASE_ID },
      paramMetadata,
    );
    const workParams = new ZodValidationPipe(CreatorWorkParamsDto).transform(
      { id: WORK_ID },
      paramMetadata,
    );
    const seriesParams = new ZodValidationPipe(CreatorSeriesParamsDto).transform(
      { seriesId: SERIES_ID },
      paramMetadata,
    );
    const decideBody = new ZodValidationPipe(DecideCreatorWorkReleaseDto).transform(
      { action: "approve" },
      bodyMetadata,
    );
    const publishBody = new ZodValidationPipe(PublishCreatorWorkReleaseDto).transform(
      {},
      bodyMetadata,
    );

    await expect(createController().decideWorkRelease(releaseParams, decideBody, undefined)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(createController().publishWorkRelease(releaseParams, publishBody, undefined)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(createController().unpublishWork(workParams, undefined)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(createController().cancelScheduledPublication(workParams, undefined)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(createController().listScheduledPublications(seriesParams, undefined)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(createController().getSeriesStats(seriesParams, undefined)).rejects.toThrow(
      ForbiddenException,
    );
    expect(selfPublishingService.decideWorkRelease).not.toHaveBeenCalled();
    expect(selfPublishingService.publishWorkRelease).not.toHaveBeenCalled();
    expect(selfPublishingService.unpublishWork).not.toHaveBeenCalled();
    expect(selfPublishingService.cancelScheduledPublication).not.toHaveBeenCalled();
    expect(selfPublishingService.listScheduledPublications).not.toHaveBeenCalled();
    expect(selfPublishingService.getSeriesStats).not.toHaveBeenCalled();
  });
});
