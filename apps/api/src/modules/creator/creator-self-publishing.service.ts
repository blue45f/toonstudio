// 자체 연재 서비스 — 릴리스 승인·게시(즉시/예약)·게시 취소·예약 목록·예약
// 취소·연재 통계. CreatorService의 파일 크기 래칫을 넘기지 않기 위해 분리했다.
import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import { rateLimit } from "@toonstudio/contracts/rate-limit";

import {
  cancelScheduledCreatorPublication,
  decideCreatorWorkRelease,
  getSeriesStats as getSeriesStatsFromStore,
  listScheduledCreatorPublications,
  publishCreatorWorkRelease,
  unpublishCreatorWork,
} from "../../server/creator";

import { userFacingException } from "./user-facing-error";

import type {
  DecideCreatorWorkReleaseDto,
  PublishCreatorWorkReleaseDto,
} from "./creator.dto";

function rateLimited(code: string, message: string): HttpException {
  return new HttpException({ code, message }, HttpStatus.TOO_MANY_REQUESTS);
}

@Injectable()
export class CreatorSelfPublishingService {
  async decideWorkRelease(
    userId: string,
    workId: string,
    releaseId: string,
    body: DecideCreatorWorkReleaseDto,
  ) {
    if (!rateLimit(`creator-work-release-decide:${userId}`, 60, 60 * 60_000)) {
      throw rateLimited(
        "creator_work_release_decide_rate_limited",
        "승인 결정을 너무 자주 시도하고 있어요. 잠시 뒤 다시 시도해 주세요.",
      );
    }
    try {
      return await decideCreatorWorkRelease(userId, workId, releaseId, {
        action: body.action,
        note: body.note,
      });
    } catch (error) {
      throw userFacingException(error, "릴리스 승인 결정을 처리할 수 없어요.");
    }
  }

  async publishWorkRelease(
    userId: string,
    workId: string,
    releaseId: string,
    body: PublishCreatorWorkReleaseDto,
  ) {
    if (!rateLimit(`creator-work-release-publish:${userId}`, 60, 60 * 60_000)) {
      throw rateLimited(
        "creator_work_release_publish_rate_limited",
        "릴리스 게시를 너무 자주 시도하고 있어요. 잠시 뒤 다시 시도해 주세요.",
      );
    }
    try {
      return await publishCreatorWorkRelease(userId, workId, releaseId, {
        visibility: body.visibility,
        scheduledAt: body.scheduledAt,
        canonicalSlug: body.canonicalSlug,
      });
    } catch (error) {
      throw userFacingException(error, "릴리스를 게시할 수 없어요.");
    }
  }

  async unpublishWork(userId: string, workId: string) {
    if (!rateLimit(`creator-work-unpublish:${userId}`, 60, 60 * 60_000)) {
      throw rateLimited(
        "creator_work_unpublish_rate_limited",
        "게시 취소를 너무 자주 시도하고 있어요. 잠시 뒤 다시 시도해 주세요.",
      );
    }
    try {
      return await unpublishCreatorWork(userId, workId);
    } catch (error) {
      throw userFacingException(error, "게시 취소를 처리할 수 없어요.");
    }
  }

  async listScheduledPublications(userId: string, seriesId: string) {
    try {
      return await listScheduledCreatorPublications(userId, seriesId);
    } catch (error) {
      throw userFacingException(error, "예약 공개 목록을 찾을 수 없어요.", (message) => new NotFoundException(message));
    }
  }

  async cancelScheduledPublication(userId: string, workId: string) {
    if (!rateLimit(`creator-scheduled-publication-cancel:${userId}`, 60, 60 * 60_000)) {
      throw rateLimited(
        "creator_scheduled_publication_cancel_rate_limited",
        "예약 취소를 너무 자주 시도하고 있어요. 잠시 뒤 다시 시도해 주세요.",
      );
    }
    try {
      return await cancelScheduledCreatorPublication(userId, workId);
    } catch (error) {
      throw userFacingException(error, "예약 공개를 취소할 수 없어요.");
    }
  }

  async getSeriesStats(userId: string, seriesId: string) {
    try {
      return await getSeriesStatsFromStore(userId, seriesId);
    } catch (error) {
      throw userFacingException(error, "연재 통계를 찾을 수 없어요.", (message) => new NotFoundException(message));
    }
  }
}
