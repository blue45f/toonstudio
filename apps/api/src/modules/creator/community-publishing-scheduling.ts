// 자체 연재 예약 공개 목록 — 릴리스 기반 예약과 기존 문서 지시어 기반 예약을
// 합쳐 반환한다. community-publishing.ts의 파일 크기 래칫을 넘기지 않기 위해
// 분리했다.
import { and, eq, isNull, notExists, sql } from "drizzle-orm";

import {
  creatorSeries,
  creatorWorkPublications,
  creatorWorkReleases,
  creatorWorks,
  db,
} from "../../platform/database";

import { safeDate } from "./shared";

export interface ScheduledCreatorPublicationItem {
  workId: string;
  releaseId: string | null;
  releaseNo: number | null;
  episodeNo: number | null;
  title: string;
  scheduledAt: string;
  visibility: string;
  canonicalSlug: string;
  // release: 승인본 릴리스 예약, legacy: 기존 문서 지시어 예약(게시판 명령 센터 경유)
  source: "release" | "legacy";
}

export interface ScheduledCreatorPublicationList {
  seriesId: string;
  seriesStatus: string;
  items: ScheduledCreatorPublicationItem[];
}

// 시리즈 소유자 전용 예약 공개 목록. 릴리스 기반 예약과 기존 문서 지시어
// 기반 예약을 합쳐 scheduledAt 오름차순으로 반환한다. 공개 행이 있는 작품은
// 문서 지시어 쪽에서 제외해 중복을 막는다.
export async function listScheduledCreatorPublications(
  userId: string,
  seriesId: string,
): Promise<ScheduledCreatorPublicationList> {
  const [series] = await db
    .select({
      id: creatorSeries.id,
      userId: creatorSeries.userId,
      status: creatorSeries.status,
    })
    .from(creatorSeries)
    .where(eq(creatorSeries.id, seriesId))
    .limit(1);
  if (!series || series.userId !== userId) {
    throw new Error("시리즈를 찾을 수 없어요.");
  }
  const releaseRows = await db
    .select({
      workId: creatorWorkPublications.workId,
      releaseId: creatorWorkPublications.releaseId,
      releaseNo: creatorWorkReleases.releaseNo,
      episodeNo: creatorWorks.episodeNo,
      title: creatorWorks.title,
      scheduledAt: creatorWorkPublications.scheduledAt,
      visibility: creatorWorkPublications.visibility,
      canonicalSlug: creatorWorkPublications.canonicalSlug,
    })
    .from(creatorWorkPublications)
    .innerJoin(creatorWorks, eq(creatorWorks.id, creatorWorkPublications.workId))
    .leftJoin(creatorWorkReleases, eq(creatorWorkReleases.id, creatorWorkPublications.releaseId))
    .where(
      and(
        eq(creatorWorks.seriesId, seriesId),
        eq(creatorWorkPublications.state, "scheduled"),
        isNull(creatorWorks.deletedAt),
      ),
    );
  const legacyRows = await db
    .select({
      workId: creatorWorks.id,
      episodeNo: creatorWorks.episodeNo,
      title: creatorWorks.title,
      scheduledAt: sql<string | null>`${creatorWorks.doc} -> 'publication' ->> 'scheduledAt'`,
      visibility: sql<string | null>`${creatorWorks.doc} -> 'publication' ->> 'visibility'`,
      canonicalSlug: sql<string | null>`${creatorWorks.doc} -> 'publication' ->> 'canonicalSlug'`,
    })
    .from(creatorWorks)
    .where(
      and(
        eq(creatorWorks.seriesId, seriesId),
        eq(creatorWorks.status, "draft"),
        isNull(creatorWorks.deletedAt),
        sql`${creatorWorks.doc} -> 'publication' ->> 'mode' = 'scheduled'`,
        sql`${creatorWorks.doc} -> 'publication' ->> 'scheduledAt' is not null`,
        notExists(
          db
            .select({ one: sql`1` })
            .from(creatorWorkPublications)
            .where(eq(creatorWorkPublications.workId, creatorWorks.id)),
        ),
      ),
    );
  const items: ScheduledCreatorPublicationItem[] = [];
  for (const row of releaseRows) {
    if (!row.scheduledAt) continue;
    items.push({
      workId: row.workId,
      releaseId: row.releaseId,
      releaseNo: row.releaseNo,
      episodeNo: row.episodeNo,
      title: row.title,
      scheduledAt: safeDate(row.scheduledAt),
      visibility: row.visibility,
      canonicalSlug: row.canonicalSlug,
      source: "release",
    });
  }
  for (const row of legacyRows) {
    if (!row.scheduledAt) continue;
    const parsed = new Date(row.scheduledAt);
    if (Number.isNaN(parsed.getTime())) continue;
    items.push({
      workId: row.workId,
      releaseId: null,
      releaseNo: null,
      episodeNo: row.episodeNo,
      title: row.title,
      scheduledAt: parsed.toISOString(),
      visibility: row.visibility ?? "private",
      canonicalSlug: row.canonicalSlug ?? "",
      source: "legacy",
    });
  }
  items.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  return { seriesId: series.id, seriesStatus: series.status, items };
}

