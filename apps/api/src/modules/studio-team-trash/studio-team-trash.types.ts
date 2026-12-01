import { createZodDto } from "nestjs-zod";
import { z } from "zod";

/**
 * 팀 휴지통 — 상수.
 *
 * 1차 범위는 본인 소유 작품의 서버 휴지통이다. 삭제된 작품은 30일 뒤 자동 완전
 * 삭제된다. 완전 삭제는 휴지통에 있는 작품에만 허용한다(실수 방지).
 * 원본(source) 객체는 보존 정책대로 남기고 생성/내보내기 객체만 정리한다.
 */
export const STUDIO_TRASH_RETENTION_DAYS = 30;
export const STUDIO_TRASH_RETENTION_MS =
  STUDIO_TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function studioTrashPurgeAt(deletedAt: Date): Date {
  return new Date(deletedAt.getTime() + STUDIO_TRASH_RETENTION_MS);
}

export function studioTrashDaysLeft(deletedAt: Date, now = new Date()): number {
  const remainingMs = studioTrashPurgeAt(deletedAt).getTime() - now.getTime();
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
}

export const StudioTeamTrashWorkParamsSchema = z
  .object({
    id: z.string().trim().min(1).max(160),
  })
  .strict();

export class StudioTeamTrashWorkParamsDto extends createZodDto(
  StudioTeamTrashWorkParamsSchema,
) {}

export interface StudioTeamTrashItemResponse {
  readonly workId: string;
  readonly title: string;
  readonly deletedBy: string | null;
  readonly deletedAt: string;
  readonly purgeAt: string;
  readonly daysLeft: number;
}

export interface StudioTeamTrashListResponse {
  readonly items: readonly StudioTeamTrashItemResponse[];
  readonly retentionDays: number;
}

export interface StudioTeamTrashPurgeResponse {
  readonly purgedWorkIds: readonly string[];
  readonly purgedCount: number;
  readonly failedWorkIds: readonly string[];
}
