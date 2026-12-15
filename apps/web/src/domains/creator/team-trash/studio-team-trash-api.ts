import { z } from "zod";

import { api, apiPath } from "@/platform/api";

/**
 * 서버 휴지통 — 웹 클라이언트.
 *
 * 작품 라이브러리의 브라우저 localStorage 휴지통과 별개다. 이 클라이언트는
 * 서버 작품(creator_work) 휴지통을 다룬다. 삭제된 작품은 30일 뒤 자동 완전
 * 삭제되고, 완전 삭제는 휴지통에 있는 작품에만 허용한다.
 */

export const STUDIO_TEAM_TRASH_RETENTION_DAYS = 30;

const trashItemSchema = z
  .object({
    workId: z.string(),
    title: z.string(),
    deletedBy: z.string().nullable(),
    deletedAt: z.string(),
    purgeAt: z.string(),
    daysLeft: z.number(),
  })
  .strict();

export type StudioTeamTrashItem = z.infer<typeof trashItemSchema>;

const trashListSchema = z
  .object({
    items: z.array(trashItemSchema),
    retentionDays: z.number(),
  })
  .strict();

export type StudioTeamTrashList = z.infer<typeof trashListSchema>;

const restoreSchema = z
  .object({
    workId: z.string(),
    title: z.string(),
    restored: z.boolean(),
  })
  .strict();

const permanentDeleteSchema = z
  .object({
    workId: z.string(),
    deleted: z.boolean(),
  })
  .strict();

/** ISO 날짜를 "2026년 12월 31일"처럼 읽기 쉬운 날짜로 표기한다. */
export function formatTrashDate(isoDate: string, locale = "ko-KR"): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

/** 남은 일수를 "30일 남았어요"처럼 표기한다. 0일이면 "오늘 삭제돼요"다. */
export function formatTrashDaysLeft(daysLeft: number): string {
  if (daysLeft <= 0) return "오늘 삭제돼요";
  return `${daysLeft}일 남았어요`;
}

export async function listStudioTeamTrash(signal?: AbortSignal): Promise<StudioTeamTrashList> {
  const response = await api.raw.get(apiPath("/creator/trash"), { signal });
  return trashListSchema.parse(await response.json<unknown>());
}

export async function restoreStudioTeamTrashWork(
  workId: string,
  signal?: AbortSignal,
): Promise<{ workId: string; title: string; restored: boolean }> {
  const response = await api.raw.post(
    apiPath(`/creator/works/${encodeURIComponent(workId)}/restore`),
    { signal },
  );
  return restoreSchema.parse(await response.json<unknown>());
}

export async function permanentlyDeleteStudioTeamTrashWork(
  workId: string,
  signal?: AbortSignal,
): Promise<{ workId: string; deleted: boolean }> {
  const response = await api.raw.delete(
    apiPath(`/creator/works/${encodeURIComponent(workId)}/permanent`),
    { signal },
  );
  return permanentDeleteSchema.parse(await response.json<unknown>());
}
