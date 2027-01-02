/**
 * studio-team-trash.service.ts — 작품 휴지통.
 *
 * 1차 범위는 본인 소유 작품의 서버 휴지통이다. 휴지통으로 이동하면 일반 목록·
 * 공개 보드·검색에서 사라지고, 30일 뒤 자동 완전 삭제된다. 복원은 휴지통에서만
 * 가능하고, 완전 삭제도 휴지통에 있는 작품에만 허용한다(실수 방지).
 * 완전 삭제 시 원본(source) 객체는 보존 정책대로 남기고 생성/내보내기 객체만
 * 정리한 뒤 작품 행을 삭제한다.
 */
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import { StudioWorkAssetService } from "../creator/studio-work-asset.service";

import {
  STUDIO_TEAM_TRASH_STORE,
  type StudioTeamTrashStore,
  type StudioTrashWorkRecord,
} from "./studio-team-trash.store";
import {
  STUDIO_TRASH_RETENTION_DAYS,
  studioTrashDaysLeft,
  studioTrashPurgeAt,
  type StudioTeamTrashItemResponse,
  type StudioTeamTrashListResponse,
  type StudioTeamTrashPurgeResponse,
} from "./studio-team-trash.types";

export const STUDIO_TEAM_TRASH_SERVICE = Symbol("STUDIO_TEAM_TRASH_SERVICE");

/** 작품 행 완전 삭제(생성물 정리 뒤 행 삭제). 기본값은 server/creator의 deleteWork이다. */
export const STUDIO_TEAM_TRASH_PERMANENT_DELETE = Symbol(
  "STUDIO_TEAM_TRASH_PERMANENT_DELETE",
);

export type StudioTeamTrashPermanentDelete = (
  actorUserId: string,
  workId: string,
  isAdmin: boolean,
) => Promise<{ deleted: boolean }>;

function toTrashItem(
  work: StudioTrashWorkRecord,
): StudioTeamTrashItemResponse {
  if (!work.deletedAt) {
    throw new Error("휴지통에 없는 작품은 휴지통 항목으로 바꿀 수 없습니다.");
  }
  return {
    workId: work.id,
    title: work.title,
    deletedBy: work.deletedBy,
    deletedAt: work.deletedAt.toISOString(),
    purgeAt: studioTrashPurgeAt(work.deletedAt).toISOString(),
    daysLeft: studioTrashDaysLeft(work.deletedAt),
  };
}

@Injectable()
export class StudioTeamTrashService {
  constructor(
    @Inject(STUDIO_TEAM_TRASH_STORE)
    private readonly store: StudioTeamTrashStore,
    @Inject(StudioWorkAssetService)
    private readonly workAssetService: StudioWorkAssetService,
    @Inject(STUDIO_TEAM_TRASH_PERMANENT_DELETE)
    private readonly deleteWorkPermanently: StudioTeamTrashPermanentDelete,
  ) {}

  private async loadOwnedWork(
    ownerUserId: string,
    workId: string,
  ): Promise<StudioTrashWorkRecord> {
    const work = await this.store.findWorkById(workId);
    if (!work) {
      throw new NotFoundException("작품을 찾을 수 없습니다.");
    }
    if (work.userId !== ownerUserId) {
      throw new ForbiddenException("본인의 작품만 휴지통으로 관리할 수 있어요.");
    }
    return work;
  }

  async listTrash(
    ownerUserId: string,
  ): Promise<StudioTeamTrashListResponse> {
    const works = await this.store.listTrashByOwner(ownerUserId);
    return {
      items: works.map(toTrashItem),
      retentionDays: STUDIO_TRASH_RETENTION_DAYS,
    };
  }

  async moveToTrash(
    ownerUserId: string,
    workId: string,
  ): Promise<StudioTeamTrashItemResponse> {
    const work = await this.loadOwnedWork(ownerUserId, workId);
    if (work.deletedAt) {
      throw new ConflictException("이미 휴지통에 있는 작품이에요.");
    }
    const trashed = await this.store.moveToTrash(workId, ownerUserId);
    if (!trashed) {
      throw new ConflictException("이미 휴지통에 있는 작품이에요.");
    }
    return toTrashItem(trashed);
  }

  async restore(
    ownerUserId: string,
    workId: string,
  ): Promise<{ workId: string; title: string; restored: boolean }> {
    const work = await this.loadOwnedWork(ownerUserId, workId);
    if (!work.deletedAt) {
      throw new ConflictException("휴지통에 없는 작품은 복원할 수 없어요.");
    }
    const restored = await this.store.restore(workId);
    if (!restored) {
      throw new ConflictException("휴지통에 없는 작품은 복원할 수 없어요.");
    }
    return { workId: restored.id, title: restored.title, restored: true };
  }

  async permanentDelete(
    ownerUserId: string,
    workId: string,
  ): Promise<{ workId: string; deleted: boolean }> {
    const work = await this.loadOwnedWork(ownerUserId, workId);
    if (!work.deletedAt) {
      throw new ConflictException(
        "휴지통에 있는 작품만 완전히 삭제할 수 있어요. 먼저 휴지통으로 옮겨주세요.",
      );
    }
    const claim = await this.store.claimPurge(workId);
    if (!claim) {
      throw new ConflictException("복원되었거나 이미 삭제가 진행 중인 작품이에요.");
    }
    try {
      await this.workAssetService.deleteGeneratedObjectsForWork(
        ownerUserId,
        workId,
        false,
      );
      const result = await this.deleteWorkPermanently(ownerUserId, workId, false);
      return { workId, deleted: result.deleted };
    } catch (error) {
      await this.store.releasePurge(workId, claim);
      throw error;
    }
  }

  async purgeExpired(
    adminUserId: string,
    now: Date,
  ): Promise<StudioTeamTrashPurgeResponse> {
    const expired = await this.store.listExpiredTrash(now);
    const purgedWorkIds: string[] = [];
    const failedWorkIds: string[] = [];
    for (const work of expired) {
      const claim = await this.store.claimPurge(work.id);
      if (!claim) continue;
      try {
        await this.workAssetService.deleteGeneratedObjectsForWork(
          adminUserId,
          work.id,
          true,
        );
        const result = await this.deleteWorkPermanently(adminUserId, work.id, true);
        if (result.deleted) purgedWorkIds.push(work.id);
        else await this.store.releasePurge(work.id, claim);
      } catch {
        await this.store.releasePurge(work.id, claim);
        failedWorkIds.push(work.id);
      }
    }
    return {
      purgedWorkIds,
      purgedCount: purgedWorkIds.length,
      failedWorkIds,
    };
  }
}
