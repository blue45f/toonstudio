import { and, eq, inArray, lt, notExists, sql } from "drizzle-orm";

import {
  creatorPublicationCommentsAllowed,
  creatorPublicationRemixAllowed,
  isCreatorPublicationDirectlyReadable,
  isCreatorPublicationDue,
  isCreatorPublicationListable,
  markCreatorPublicationPublished,
  normalizeCreatorPublicationDirective,
  readCreatorPublicationDirective,
  resolveCreatorPublicationStatus,
  validateCreatorPublicationDirective,
  writeCreatorPublicationDirective,
  type CreatorPublicationDirective,
  type CreatorPublicationValidationIssue,
} from "@toonstudio/contracts/creator-publication-contract";
import type {
  CreatorCommunityContentGroup,
  CreatorCommunityProvenance,
} from "@toonstudio/contracts/creator-community-publication-contract";
import {
  assertSeriesNotOnHiatus,
  listHiatusSeriesIds,
  projectCreatorWorkDetailWithRelease,
  projectCreatorWorkListWithReleases,
  promoteDueCreatorCommunityPublications,
  resolvePublishedCreatorWorkIdBySlug,
  unpublishCreatorWork,
} from "../../modules/creator/community-publishing";
import {
  rethrowIfDatabaseCapabilityUnavailable,
  withDatabaseCapability,
} from "../../platform/http/service-availability";
import { creatorWorkPublications, creatorWorks, db } from "../../platform/database";
import {
  CREATOR_WORK_REVISION_MAX,
  CreatorWorkRevisionConflictError,
} from "../creator-work-revisions";

import {
  getChallenge as rawGetChallenge,
  listChallenges as rawListChallenges,
  type CreatorChallengeDetail,
  type CreatorChallengeSummary,
} from "../../modules/creator/challenges";
import { requireCreatorCommunitySchema } from "../../modules/creator/community-schema";
import { STUDIO_READER_CAPABILITIES } from "../../modules/creator/studio-bg3d-reader-capability";
import { creatorReleasePublicVisibility } from "../../modules/creator/creator-release-authority";
import {
  getSeries as rawGetSeries,
  listSeries as rawListSeries,
  touchSeries,
  type CreatorSeriesDetail,
  type CreatorSeriesSummary,
} from "../../modules/creator/series";
import {
  addComment as rawAddComment,
  listComments as rawListComments,
  toggleLike as rawToggleLike,
} from "../../modules/creator/work-social";
import {
  parseStatus,
  type CreatorEpisodeRef,
  type CreatorWorkDetail,
  type CreatorWorkInput,
  type CreatorWorkMutationResult,
  type CreatorWorkSort,
  type CreatorWorkStatus,
  type CreatorWorkSummary,
} from "../../modules/creator/works-contract";
import {
  bumpViews as rawBumpViews,
  createWork as rawCreateWork,
  deleteWork as rawDeleteWork,
  getWork as rawGetWork,
  listWorks as rawListWorks,
  updateWork as rawUpdateWork,
} from "./works";

export interface CreatorPublicationValidationErrorDetails {
  readonly issues: readonly CreatorPublicationValidationIssue[];
}

export class CreatorPublicationValidationError extends Error {
  readonly details: CreatorPublicationValidationErrorDetails;

  constructor(issues: readonly CreatorPublicationValidationIssue[]) {
    super(issues[0]?.message ?? "게시 설정을 확인해 주세요.");
    this.name = "CreatorPublicationValidationError";
    this.details = { issues: [...issues] };
  }
}

export interface PrepareCreatorPublicationMutationInput {
  input: CreatorWorkInput;
  existingDoc?: unknown;
  existingStatus?: CreatorWorkStatus;
  challengeLinked?: boolean;
  now?: Date;
}

export interface PreparedCreatorPublicationMutation {
  input: CreatorWorkInput;
  directive: CreatorPublicationDirective | null;
  effectiveStatus: CreatorWorkStatus | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function referenceId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Preserves a previously stored publication policy when legacy editor clients replace the rest of
 * `doc`, while still allowing the dedicated publishing surface to atomically update that policy.
 */
export function prepareCreatorPublicationMutation({
  input,
  existingDoc,
  existingStatus,
  challengeLinked = false,
  now = new Date(),
}: PrepareCreatorPublicationMutationInput): PreparedCreatorPublicationMutation {
  const next: CreatorWorkInput = { ...input };
  const docProvided = hasOwn(input, "doc");
  const inputDoc = isRecord(input.doc) ? input.doc : {};
  const publicationProvided = docProvided && hasOwn(inputDoc, "publication");
  const existingDirective = readCreatorPublicationDirective(existingDoc);
  const directive = publicationProvided
    ? normalizeCreatorPublicationDirective(inputDoc.publication)
    : existingDirective;

  if (docProvided && directive) {
    next.doc = writeCreatorPublicationDirective(input.doc, directive);
  }
  if (!directive) {
    return { input: next, directive: null, effectiveStatus: null };
  }

  const statusProvided = hasOwn(input, "status");
  const requestedStatus = statusProvided
    ? parseStatus(input.status)
    : existingStatus ?? "published";
  const policyTransitionRequested = statusProvided || publicationProvided;

  if (requestedStatus === "published" && policyTransitionRequested) {
    const validation = validateCreatorPublicationDirective(directive, {
      now,
      challengeLinked,
    });
    if (!validation.valid) {
      throw new CreatorPublicationValidationError(validation.errors);
    }
  }

  const effectiveStatus = resolveCreatorPublicationStatus(
    requestedStatus,
    directive,
    now,
  );
  let effectiveDirective = directive;
  if (effectiveStatus === "published" && directive.publishedAt === null) {
    effectiveDirective = markCreatorPublicationPublished(directive, now);
    next.doc = writeCreatorPublicationDirective(
      docProvided ? input.doc : existingDoc,
      effectiveDirective,
    );
  }
  if (policyTransitionRequested) next.status = effectiveStatus;

  return {
    input: next,
    directive: effectiveDirective,
    effectiveStatus,
  };
}

async function assertRemixPolicy(
  userId: string,
  remixFromId: unknown,
): Promise<void> {
  const parentId = referenceId(remixFromId);
  if (!parentId) return;
  const parent = await rawGetWork(parentId, userId);
  if (parent && !creatorPublicationRemixAllowed(parent.doc)) {
    throw new Error("원작자가 이 작품의 리믹스를 허용하지 않았어요.");
  }
}

export async function createWork(
  userId: string,
  input: CreatorWorkInput,
): Promise<CreatorWorkMutationResult> {
  await assertRemixPolicy(userId, input.remixFromId);
  const prepared = prepareCreatorPublicationMutation({
    input,
    challengeLinked: referenceId(input.challengeId) !== null,
  });
  await assertNewPublicationAllowed(
    prepared,
    null,
    null,
    typeof input.seriesId === "string" ? input.seriesId : null,
  );
  return rawCreateWork(userId, prepared.input);
}

export async function updateWork(
  userId: string,
  id: string,
  input: CreatorWorkInput,
): Promise<CreatorWorkMutationResult> {
  const existing = await rawGetWork(id, userId);
  if (!existing) throw new Error("작품을 찾을 수 없어요.");
  const nextChallengeId = hasOwn(input, "challengeId")
    ? referenceId(input.challengeId)
    : existing.challengeId;
  const prepared = prepareCreatorPublicationMutation({
    input,
    existingDoc: existing.doc,
    existingStatus: existing.status,
    challengeLinked: nextChallengeId !== null,
  });
  await assertNewPublicationAllowed(
    prepared,
    existing.status,
    readCreatorPublicationDirective(existing.doc)?.mode ?? null,
    existing.seriesId,
  );
  return rawUpdateWork(userId, id, prepared.input);
}

// 휴재 검사는 새 게시(즉시·예약)에만 적용한다. 이미 공개된 회차의 교체나
// 이미 예약된 회차의 재예약은 막지 않는다.
async function assertNewPublicationAllowed(
  prepared: PreparedCreatorPublicationMutation,
  existingStatus: CreatorWorkStatus | null,
  existingDirectiveMode: string | null,
  seriesId: string | null,
): Promise<void> {
  if (!seriesId) return;
  const willPublishOrSchedule =
    prepared.effectiveStatus === "published" ||
    prepared.directive?.mode === "scheduled";
  if (!willPublishOrSchedule) return;
  const alreadyPublishedOrScheduled =
    existingStatus === "published" || existingDirectiveMode === "scheduled";
  if (alreadyPublishedOrScheduled) return;
  await assertSeriesNotOnHiatus(db, seriesId);
}

export interface CancelScheduledCreatorPublicationResult {
  workId: string;
  source: "release" | "legacy";
  state: "unpublished";
}

// 예약된 공개를 취소한다. 릴리스 기반 예약은 공개 행을 비공개로 전환하고,
// 기존 문서 지시어 기반 예약은 지시어를 비공개 초안으로 되돌린다. 예약이
// 없으면 오류를 던진다.
export async function cancelScheduledCreatorPublication(
  userId: string,
  workId: string,
): Promise<CancelScheduledCreatorPublicationResult> {
  const existing = await rawGetWork(workId, userId);
  if (!existing) throw new Error("작품을 찾을 수 없어요.");
  const [publication] = await db
    .select({ state: creatorWorkPublications.state })
    .from(creatorWorkPublications)
    .where(eq(creatorWorkPublications.workId, workId))
    .limit(1);
  if (publication?.state === "scheduled") {
    await unpublishCreatorWork(userId, workId, { scheduledOnly: true });
    return { workId, source: "release", state: "unpublished" };
  }
  const directive = readCreatorPublicationDirective(existing.doc);
  if (publication || directive?.mode !== "scheduled") {
    throw new Error("예약된 공개가 없어요.");
  }
  const nextDirective = normalizeCreatorPublicationDirective({
    ...directive,
    visibility: "private",
    mode: "immediate",
    scheduledAt: null,
    publishedAt: null,
  });
  await rawUpdateWork(userId, workId, {
    status: "draft",
    doc: writeCreatorPublicationDirective(existing.doc, nextDirective),
    baseRevision: existing.revision,
    // 저장된 원고에서 공개 지시만 바꾸므로 잃을 내용이 없다.
    readerCapabilities: STUDIO_READER_CAPABILITIES,
  }, { legacyScheduleOnly: true });
  return { workId, source: "legacy", state: "unpublished" };
}

export interface CreatorPublicationListOptions {
  titleId?: string;
  userId?: string;
  sort?: CreatorWorkSort;
  tag?: string;
  viewerId?: string;
  includeHidden?: boolean;
  seriesId?: string;
  challengeId?: string;
  followedBy?: string;
  contentType?: CreatorCommunityContentGroup;
  portfolio?: boolean;
  provenance?: CreatorCommunityProvenance;
  bookmarkedBy?: string;
  limit?: number;
}

async function documentsByWorkId(
  ids: readonly string[],
): Promise<Map<string, unknown>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: creatorWorks.id, doc: creatorWorks.doc, publicationState: creatorWorkPublications.state,
      publicationVisibility: creatorWorkPublications.visibility })
    .from(creatorWorks)
    .leftJoin(creatorWorkPublications, eq(creatorWorkPublications.workId, creatorWorks.id))
    .where(inArray(creatorWorks.id, [...ids]));
  return new Map(rows.map(row => [row.id, row.publicationState === null ? row.doc : {
    publication: { visibility: creatorReleasePublicVisibility({ state: row.publicationState, visibility: row.publicationVisibility ?? "private" }) },
  }] as const));
}

export function filterCreatorPublicationSummaries<Work extends { id: string }>(
  works: readonly Work[],
  documents: ReadonlyMap<string, unknown>,
): Work[] {
  return works.filter(
    (work) =>
      documents.has(work.id) &&
      isCreatorPublicationListable(documents.get(work.id)),
  );
}

async function listableWorkSummaries<Work extends { id: string }>(
  works: readonly Work[],
): Promise<Work[]> {
  if (works.length === 0) return [];
  const documents = await documentsByWorkId(works.map((work) => work.id));
  return filterCreatorPublicationSummaries(works, documents);
}

async function promoteDueCreatorPublicationsSafely(): Promise<void> {
  try {
    await promoteDueCreatorPublications();
  } catch {
    // Request-path promotion is a resilience fallback. Read APIs remain available while the
    // dedicated scheduler or a later request retries the idempotent revision-fenced promotion.
  }
}

export async function listWorks(
  options: CreatorPublicationListOptions = {},
): Promise<CreatorWorkSummary[]> {
  await promoteDueCreatorPublicationsSafely();
  const works = await rawListWorks(options);
  const ownerView =
    Boolean(options.userId) &&
    Boolean(options.viewerId) &&
    options.userId === options.viewerId;
  if (ownerView || options.includeHidden || works.length === 0) return works;
  try {
    const visible = await listableWorkSummaries(works);
    return await projectCreatorWorkListWithReleases(visible);
  } catch (error) {
    rethrowIfDatabaseCapabilityUnavailable(error, "creator.publication.read");
    // Discovery fails closed so a non-availability metadata defect cannot leak an unlisted work.
    return [];
  }
}

async function publicationAwareNeighbors(
  work: CreatorWorkDetail,
  viewerId?: string,
): Promise<Pick<CreatorWorkDetail, "prevEpisode" | "nextEpisode">> {
  if (!work.seriesId || work.episodeNo === null) {
    return { prevEpisode: null, nextEpisode: null };
  }
  const episodes = await rawListWorks({ seriesId: work.seriesId, viewerId });
  const documents = await documentsByWorkId(
    episodes.map((episode) => episode.id),
  );
  const visible = episodes.filter(
    (episode) =>
      episode.id === work.id ||
      (documents.has(episode.id) &&
        isCreatorPublicationListable(documents.get(episode.id))),
  );
  const index = visible.findIndex((episode) => episode.id === work.id);
  const project = (
    episode: CreatorWorkSummary | undefined,
  ): CreatorEpisodeRef | null =>
    episode
      ? { id: episode.id, title: episode.title, episodeNo: episode.episodeNo }
      : null;
  return {
    prevEpisode: index > 0 ? project(visible[index - 1]) : null,
    nextEpisode: index >= 0 ? project(visible[index + 1]) : null,
  };
}

async function publicationAwareRemixRelations(
  work: CreatorWorkDetail,
): Promise<
  Pick<CreatorWorkDetail, "remixFromId" | "remixFromTitle" | "remixedChildren">
> {
  let remixFromId = work.remixFromId;
  let remixFromTitle = work.remixFromTitle;
  let remixedChildren = work.remixedChildren ?? [];
  const ids = [
    ...(remixFromId ? [remixFromId] : []),
    ...remixedChildren.map((child) => child.id),
  ];
  if (ids.length === 0) {
    return { remixFromId, remixFromTitle, remixedChildren };
  }
  const documents = await documentsByWorkId(ids);
  if (
    remixFromId &&
    (!documents.has(remixFromId) ||
      !isCreatorPublicationListable(documents.get(remixFromId)))
  ) {
    remixFromId = null;
    remixFromTitle = null;
  }
  remixedChildren = remixedChildren.filter(
    (child) =>
      documents.has(child.id) &&
      isCreatorPublicationListable(documents.get(child.id)),
  );
  return { remixFromId, remixFromTitle, remixedChildren };
}

export async function resolveCreatorWorkReference(
  reference: string,
  viewerId?: string,
): Promise<CreatorWorkDetail | null> {
  const direct = await rawGetWork(reference, viewerId);
  if (direct) return direct;
  try {
    const workId = await resolvePublishedCreatorWorkIdBySlug(reference);
    return workId && workId !== reference ? rawGetWork(workId, viewerId) : null;
  } catch (error) {
    rethrowIfDatabaseCapabilityUnavailable(error, "creator.publication.read");
    return null;
  }
}

export async function getWork(
  id: string,
  viewerId?: string,
): Promise<CreatorWorkDetail | null> {
  await promoteDueCreatorPublicationsSafely();
  const work = await resolveCreatorWorkReference(id, viewerId);
  if (!work || work.isOwner) return work;
  // Already-inconsistent raw drafts must not bypass explicit release visibility.
  const [explicit] = await db.select({ state: creatorWorkPublications.state, visibility: creatorWorkPublications.visibility })
    .from(creatorWorkPublications).where(eq(creatorWorkPublications.workId, work.id)).limit(1);
  if (explicit ? creatorReleasePublicVisibility(explicit) === "private" : !isCreatorPublicationDirectlyReadable(work.doc)) return null;
  try {
    const [neighbors, remixRelations] = await Promise.all([
      publicationAwareNeighbors(work, viewerId),
      publicationAwareRemixRelations(work),
    ]);
    return await projectCreatorWorkDetailWithRelease({
      ...work,
      ...neighbors,
      ...remixRelations,
    });
  } catch (error) {
    rethrowIfDatabaseCapabilityUnavailable(error, "creator.publication.read");
    // Exact-link access remains available for non-availability projection defects, while related
    // discovery fails closed.
    return projectCreatorWorkDetailWithRelease({
      ...work,
      prevEpisode: null,
      nextEpisode: null,
      remixFromId: null,
      remixFromTitle: null,
      remixedChildren: [],
    });
  }
}

function publicationAwareSeriesAggregate(
  detail: CreatorSeriesDetail,
  episodeList: CreatorWorkSummary[],
): CreatorSeriesDetail {
  const removedCovers = new Set(
    detail.episodeList
      .filter(
        (episode) =>
          !episodeList.some((visible) => visible.id === episode.id),
      )
      .map((episode) => episode.cover)
      .filter(Boolean),
  );
  const fallbackCover =
    episodeList.find((episode) => episode.cover)?.cover ?? "";
  const cover = removedCovers.has(detail.cover) ? fallbackCover : detail.cover;
  const latestEpisodeAt = episodeList.reduce<string | null>(
    (latest, episode) =>
      latest === null || episode.createdAt > latest ? episode.createdAt : latest,
    null,
  );
  return {
    ...detail,
    cover,
    episodeList,
    episodes: episodeList.length,
    views: episodeList.reduce((sum, episode) => sum + episode.views, 0),
    likes: episodeList.reduce((sum, episode) => sum + episode.likes, 0),
    latestEpisodeAt,
  };
}

async function getPublicSeries(
  id: string,
  viewerId?: string,
  forcePublicProjection = false,
): Promise<CreatorSeriesDetail | null> {
  const detail = await rawGetSeries(
    id,
    forcePublicProjection ? undefined : viewerId,
  );
  if (!detail) return null;
  if (detail.isOwner && !forcePublicProjection) return detail;
  const episodeList = await listableWorkSummaries(detail.episodeList);
  const projected = publicationAwareSeriesAggregate(detail, episodeList);
  return forcePublicProjection
    ? {
        ...projected,
        isOwner: Boolean(viewerId && detail.author.id === viewerId),
      }
    : projected;
}

export async function getSeries(
  id: string,
  viewerId?: string,
): Promise<CreatorSeriesDetail | null> {
  await promoteDueCreatorPublicationsSafely();
  try {
    return await getPublicSeries(id, viewerId);
  } catch (error) {
    rethrowIfDatabaseCapabilityUnavailable(error, "creator.series.read");
    return null;
  }
}

export async function listSeries(
  options: {
    userId?: string;
    sort?: Parameters<typeof rawListSeries>[0] extends {
      sort?: infer Sort;
    }
      ? Sort
      : never;
    viewerId?: string;
  } = {},
): Promise<CreatorSeriesSummary[]> {
  await promoteDueCreatorPublicationsSafely();
  const series = await rawListSeries(options);
  const ownerView =
    Boolean(options.userId) &&
    Boolean(options.viewerId) &&
    options.userId === options.viewerId;
  if (ownerView || series.length === 0) return series;
  const projected = await Promise.all(
    series.map(async (candidate) => {
      const detail = await getPublicSeries(
        candidate.id,
        options.viewerId,
        true,
      );
      if (!detail) return null;
      const { episodeList: _episodeList, ...summary } = detail;
      return {
        ...summary,
        isOwner: candidate.isOwner,
      } satisfies CreatorSeriesSummary;
    }),
  );
  return projected.filter(
    (candidate): candidate is CreatorSeriesSummary => candidate !== null,
  );
}

function publicationAwareChallengeAggregate(
  detail: CreatorChallengeDetail,
  works: CreatorWorkSummary[],
): CreatorChallengeDetail {
  return { ...detail, works, entries: works.length };
}

export async function getChallenge(
  key: string,
  viewerId?: string,
): Promise<CreatorChallengeDetail | null> {
  await promoteDueCreatorPublicationsSafely();
  const detail = await rawGetChallenge(key, viewerId);
  if (!detail) return null;
  try {
    return publicationAwareChallengeAggregate(
      detail,
      await listableWorkSummaries(detail.works),
    );
  } catch (error) {
    rethrowIfDatabaseCapabilityUnavailable(error, "creator.challenges.read");
    return { ...detail, works: [], entries: 0 };
  }
}

export async function listChallenges(): Promise<CreatorChallengeSummary[]> {
  await promoteDueCreatorPublicationsSafely();
  const challenges = await rawListChallenges();
  const projected = await Promise.all(
    challenges.map(async (challenge) => {
      const detail = await getChallenge(challenge.id);
      if (!detail) return null;
      const { works: _works, ...summary } = detail;
      return summary;
    }),
  );
  return projected.filter(
    (challenge): challenge is CreatorChallengeSummary => challenge !== null,
  );
}

export async function addComment(
  userId: string,
  workId: string,
  text: unknown,
) {
  await promoteDueCreatorPublicationsSafely();
  const work = await rawGetWork(workId, userId);
  if (work && !creatorPublicationCommentsAllowed(work.doc)) {
    throw new Error("이 작품은 새 댓글을 받지 않아요.");
  }
  return rawAddComment(userId, workId, text);
}

export async function listComments(
  workId: string,
  includeHidden = false,
) {
  await promoteDueCreatorPublicationsSafely();
  return rawListComments(workId, includeHidden);
}

export async function toggleLike(userId: string, workId: string) {
  await promoteDueCreatorPublicationsSafely();
  return rawToggleLike(userId, workId);
}

export interface PromoteDueCreatorPublicationsResult {
  promoted: number;
  workIds: string[];
  skipped: number;
}

/**
 * Promotes due schedules through the existing revision-fenced update transaction. Multiple API
 * replicas can race safely: one revision wins, later replicas observe a conflict and retry from a
 * fresh snapshot on the next bounded sweep.
 */
export async function promoteDueCreatorPublications(
  options: {
    now?: Date;
    limit?: number;
  } = {},
): Promise<PromoteDueCreatorPublicationsResult> {
  return withDatabaseCapability("creator.publication.write", async () => {
    await requireCreatorCommunitySchema("creator.publication.write");
    const now = options.now ?? new Date();
    const nowIso = now.toISOString();
    const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 50)));
    const explicitlyPromoted = await promoteDueCreatorCommunityPublications(now, limit);
    // 휴재 중인 시리즈의 예약은 건너뛴다. 예약은 유지돼 휴재 해제 뒤 다음
    // 순회 때 공개된다.
    const hiatusSeriesIds = await listHiatusSeriesIds();
    const candidates = await db
      .select({
        id: creatorWorks.id,
        ownerId: creatorWorks.userId,
        doc: creatorWorks.doc,
        revision: creatorWorks.revision,
        seriesId: creatorWorks.seriesId,
      })
      .from(creatorWorks)
      .where(
        and(
          eq(creatorWorks.status, "draft"),
          eq(creatorWorks.hidden, false),
          notExists(db.select({ id: creatorWorkPublications.id }).from(creatorWorkPublications).where(eq(creatorWorkPublications.workId, creatorWorks.id))),
          lt(creatorWorks.revision, CREATOR_WORK_REVISION_MAX),
          sql`${creatorWorks.doc} -> 'publication' ->> 'mode' = 'scheduled'`,
          sql`${creatorWorks.doc} -> 'publication' ->> 'publishedAt' is null`,
          sql`${creatorWorks.doc} -> 'publication' ->> 'scheduledAt' <= ${nowIso}`,
        ),
      )
      .orderBy(
        sql`${creatorWorks.doc} -> 'publication' ->> 'scheduledAt' ASC`,
        creatorWorks.id,
      )
      .limit(limit);

    const workIds: string[] = [...explicitlyPromoted];
    let skipped = 0;
    for (const candidate of candidates) {
      const directive = readCreatorPublicationDirective(candidate.doc);
      if (!directive || !isCreatorPublicationDue(directive, now)) {
        skipped += 1;
        continue;
      }
      if (candidate.seriesId && hiatusSeriesIds.has(candidate.seriesId)) {
        skipped += 1;
        continue;
      }
      const publishedDirective = markCreatorPublicationPublished(directive, now);
      try {
        await rawUpdateWork(candidate.ownerId, candidate.id, {
          baseRevision: candidate.revision,
          doc: writeCreatorPublicationDirective(
            candidate.doc,
            publishedDirective,
          ),
          status: "published",
          // 저장된 원고에서 공개 지시만 바꾸므로 잃을 내용이 없다.
          readerCapabilities: STUDIO_READER_CAPABILITIES,
        }, { legacyScheduleOnly: true });
        workIds.push(candidate.id);
        if (candidate.seriesId) await touchSeries(candidate.seriesId);
      } catch (error) {
        rethrowIfDatabaseCapabilityUnavailable(error, "creator.publication.write");
        skipped += 1;
        if (!(error instanceof CreatorWorkRevisionConflictError)) {
          // Invalid or removed candidates are intentionally skipped. A future edit/request sweep can
          // make them eligible again without blocking unrelated scheduled works.
        }
      }
    }
    return { promoted: workIds.length, workIds, skipped };
  });
}

export const bumpViews = rawBumpViews;
export const deleteWork = rawDeleteWork;
export const deleteTrashedWork = (userId: string, id: string, isAdmin: boolean) =>
  rawDeleteWork(userId, id, isAdmin, { requireTrashed: true });
