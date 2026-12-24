import { and, eq, isNull, sql } from "drizzle-orm";

import { isCreatorPublicationDirectlyReadable, normalizeCreatorPublicationDirective, type CreatorPublicationDirective } from "@toonstudio/contracts/creator-publication-contract";
import type { CreatorCommunityReleaseManifest } from "@toonstudio/contracts/creator-community-publication-contract";
import { creatorSeries, creatorWorkPublications, creatorWorks, db, users } from "../../platform/database";

import { studioCrdtWorkAdvisoryLockQuery } from "./studio-crdt.repository";
import { creatorReleasePublicVisibility } from "./creator-release-authority";
import type { CreatorCommunityTransaction } from "./shared";

export const CREATOR_WORK_REPORT_REASONS = [
  "copyright",
  "unsafe",
  "spam",
  "misleading",
  "ai_disclosure",
  "other",
] as const;
export type CreatorWorkReportReason =
  (typeof CREATOR_WORK_REPORT_REASONS)[number];

export interface ReleaseSource {
  id: string;
  userId: string;
  authorName: string | null;
  authorAvatar: string | null;
  title: string;
  description: string | null;
  tags: unknown;
  format: string;
  cover: string | null;
  pages: unknown;
  doc: unknown;
  status: string;
  hidden: boolean;
  publicationState?: string | null;
  publicationVisibility?: string | null;
  revision: number;
  seriesId: string | null;
  episodeNo: number | null;
  challengeId: string | null;
  remixFromId: string | null;
}

export function workIsDirectlyReadable(
  source: Pick<ReleaseSource, "status" | "hidden" | "doc" | "publicationState" | "publicationVisibility">,
): boolean {
  return (
    source.status === "published" &&
    !source.hidden &&
    (source.publicationState == null ? isCreatorPublicationDirectlyReadable(source.doc)
      : creatorReleasePublicVisibility({ state: source.publicationState, visibility: source.publicationVisibility ?? "private" }) !== "private")
  );
}

// 휴재 중인 시리즈는 새 회차 게시(즉시·예약)만 막는다. 이미 공개된 회차의 교체·
// 재예약은 허용한다. 시리즈가 없거나(시리즈 미지정 작품) 휴재가 아니면 통과한다.
export async function assertSeriesNotOnHiatus(
  executor: CreatorCommunityTransaction | typeof db,
  seriesId: string | null | undefined,
): Promise<void> {
  if (!seriesId) return;
  const [series] = await executor
    .select({ status: creatorSeries.status })
    .from(creatorSeries)
    .where(eq(creatorSeries.id, seriesId))
    .limit(1);
  if (series?.status === "hiatus") {
    throw new Error("휴재 중인 시리즈는 새 회차를 게시할 수 없어요. 휴재를 해제한 뒤 다시 시도해 주세요.");
  }
}

export async function listHiatusSeriesIds(): Promise<Set<string>> {
  const rows = await db
    .select({ id: creatorSeries.id })
    .from(creatorSeries)
    .where(eq(creatorSeries.status, "hiatus"));
  return new Set(rows.map((row) => row.id));
}

export async function selectReleaseSource(
  executor: typeof db | CreatorCommunityTransaction,
  workId: string,
): Promise<ReleaseSource | null> {
  const [row] = await executor
    .select({
      id: creatorWorks.id,
      userId: creatorWorks.userId,
      authorName: users.name,
      authorAvatar: users.avatar,
      title: creatorWorks.title,
      description: creatorWorks.description,
      tags: creatorWorks.tags,
      format: creatorWorks.format,
      cover: creatorWorks.cover,
      pages: creatorWorks.pages,
      doc: creatorWorks.doc,
      status: creatorWorks.status,
      hidden: creatorWorks.hidden,
      publicationState: creatorWorkPublications.state,
      publicationVisibility: creatorWorkPublications.visibility,
      revision: creatorWorks.revision,
      seriesId: creatorWorks.seriesId,
      episodeNo: creatorWorks.episodeNo,
      challengeId: creatorWorks.challengeId,
      remixFromId: creatorWorks.remixFromId,
    })
    .from(creatorWorks)
    .innerJoin(users, eq(creatorWorks.userId, users.id))
    .leftJoin(creatorWorkPublications, eq(creatorWorkPublications.workId, creatorWorks.id))
    .where(and(eq(creatorWorks.id, workId), isNull(creatorWorks.deletedAt)))
    .limit(1);
  return row ?? null;
}

/** Match raw manuscript/CRDT writes: work advisory lock, then work row, then publication row. */
export async function lockCreatorReleaseSource(
  transaction: CreatorCommunityTransaction,
  workId: string,
): Promise<ReleaseSource | null> {
  await transaction.execute(studioCrdtWorkAdvisoryLockQuery(workId));
  const [locked] = await transaction.select({ id: creatorWorks.id }).from(creatorWorks)
    .where(and(eq(creatorWorks.id, workId), isNull(creatorWorks.deletedAt))).limit(1).for("update");
  if (!locked) return null;
  const source = await selectReleaseSource(transaction, workId);
  if (source && (source.doc === null || typeof source.doc !== "object" || Array.isArray(source.doc))) {
    throw new Error("원고 문서가 올바르지 않아 공개 상태만 변경할 수 없어요.");
  }
  return source;
}

/** Only the publication directive is owned by the release operation, never the manuscript. */
export function creatorPublicationDirectiveSql(directive: CreatorPublicationDirective) {
  return sql`jsonb_set(${creatorWorks.doc}, '{publication}', ${JSON.stringify(normalizeCreatorPublicationDirective(directive))}::jsonb, true)`;
}

export function parseManifest(value: unknown): CreatorCommunityReleaseManifest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const manifest = value as Partial<CreatorCommunityReleaseManifest>;
  if (manifest.version !== 1 || typeof manifest.workId !== "string") return null;
  if (!Array.isArray(manifest.pages) || !manifest.community || !manifest.author) {
    return null;
  }
  return manifest as CreatorCommunityReleaseManifest;
}
