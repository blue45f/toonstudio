import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";

import {
  normalizeCollectionClientId,
  normalizeCollectionEmoji,
  normalizeCollectionName,
} from "@toonstudio/contracts/collection-contract";
import { parseCreatorRoleProfileInput } from "@toonstudio/contracts/creator-role-contract";
import { parseRegionSettings } from "@toonstudio/contracts/region-settings";
import { db, ratings, reviews, reviewLikes, reads, subscriptions } from "../../platform/database";
import { deleteMyAccount, loadMe, updateProfile, type UpdateProfileInput } from "../../server/me";
import { loadAccountDeletionReadiness } from "../../server/account-deletion-readiness";
import { requireVisibleCommunityReview } from "../community/community-member-access";
import type { StudioRealtimeRevocationService } from "../../platform/adapters/studio-realtime-revocation/studio-realtime-revocation.client";
import type { MembershipRewardService } from "../membership-wallet/membership-wallet.tokens";

import { type MeCollectionRepository } from "./me-collection.repository";
import { type CollectionMutation } from "./me.dto";

export {
  MAX_COLLECTION_EMOJI_LENGTH,
  MAX_COLLECTION_NAME_LENGTH,
  normalizeCollectionEmoji,
  normalizeCollectionName,
} from "@toonstudio/contracts/collection-contract";

type MergeMapValue = Record<string, unknown>;

interface ReviewPayload {
  titleId?: unknown;
  rating?: unknown;
  text?: unknown;
  tags?: unknown;
  spoiler?: unknown;
}

interface ReviewLikePayload {
  reviewId?: unknown;
}

interface RatingPayload {
  titleId?: unknown;
  value?: unknown;
}

interface ReadPayload {
  titleId?: unknown;
  state?: unknown;
}

interface SubscriptionPayload {
  titleId?: unknown;
}

interface ProfilePayload {
  name?: unknown;
  bio?: unknown;
  image?: unknown;
  creatorRoleProfile?: unknown;
  regionSettings?: unknown;
}

type MergePayload = {
  ratings?: MergeMapValue;
  reads?: MergeMapValue;
  subscriptions?: MergeMapValue;
  reviews?: MergeMapValue;
  likedReviews?: MergeMapValue;
  collections?: unknown[];
};

interface CollectionInput {
  name?: unknown;
  emoji?: unknown;
  id?: unknown;
  titleId?: unknown;
  titleIds?: unknown;
}

function toValidTitleId(value: unknown): string {
  const titleId = String(value ?? "").trim();
  if (!titleId) throw new BadRequestException("titleId 필요");
  return titleId;
}

function toCleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 5);
}

function parseSpoiler(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return ["1", "true", "on", "yes", "y"].includes(normalized);
  }
  return false;
}

function parseFiniteRating(value: unknown): number {
  const rating = Number(value);
  if (!Number.isFinite(rating) || rating < 0.5 || rating > 5) {
    throw new BadRequestException("rating은 0.5~5 사이여야 해요.");
  }
  return rating;
}

const toDb = (v: number) => Math.round(v * 10);

export const MAX_MERGE_MAP_ITEMS = 500;
export const MAX_MERGE_COLLECTIONS = 50;
export const MAX_MERGE_COLLECTION_TITLE_IDS = 200;
export const MAX_MERGE_ID_LENGTH = 120;
export const MAX_MERGE_REVIEW_TEXT_LENGTH = 2000;
export const MAX_MERGE_TAGS = 5;
export const MAX_MERGE_TAG_LENGTH = 32;
const VALID_READ_STATES = new Set(["want", "reading", "paused", "hiatus", "done", "dropped"]);

interface NormalizedMergePayload {
  ratings: { titleId: string; value: number }[];
  reads: { titleId: string; state: string }[];
  subscriptions: { titleId: string }[];
  reviews: { titleId: string; rating: number; text: string; tags: string[]; spoiler: boolean }[];
  likedReviews: { reviewId: string }[];
  collections: { clientId?: string; name: string; emoji: string; titleIds: string[] }[];
}

function clampText(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function clampMultiline(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function normalizeMergeId(value: unknown): string {
  return clampText(value, MAX_MERGE_ID_LENGTH);
}

function mergeEntries(value: unknown): [string, unknown][] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>).slice(0, MAX_MERGE_MAP_ITEMS);
}

function normalizeRatingValue(value: unknown): number | null {
  const rating = Number(value);
  if (!Number.isFinite(rating)) return null;
  return Math.min(5, Math.max(0.5, rating));
}

function normalizeReviewTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const tags: string[] = [];
  for (const raw of value) {
    const tag = clampText(raw, MAX_MERGE_TAG_LENGTH);
    if (tag) tags.push(tag);
    if (tags.length >= MAX_MERGE_TAGS) break;
  }
  return tags;
}

export function normalizeMergePayload(payload: MergePayload): NormalizedMergePayload {
  const ratings = mergeEntries(payload.ratings).flatMap(([rawTitleId, rawValue]) => {
    const titleId = normalizeMergeId(rawTitleId);
    const value = normalizeRatingValue(rawValue);
    return titleId && value !== null ? [{ titleId, value }] : [];
  });

  const reads = mergeEntries(payload.reads).flatMap(([rawTitleId, rawState]) => {
    const titleId = normalizeMergeId(rawTitleId);
    const state = typeof rawState === "string" ? rawState.trim() : "";
    return titleId && VALID_READ_STATES.has(state) ? [{ titleId, state }] : [];
  });

  const subscriptions = mergeEntries(payload.subscriptions).flatMap(([rawTitleId, enabled]) => {
    const titleId = normalizeMergeId(rawTitleId);
    return titleId && enabled ? [{ titleId }] : [];
  });

  const reviews = mergeEntries(payload.reviews).flatMap(([rawTitleId, rawReview]) => {
    const titleId = normalizeMergeId(rawTitleId);
    if (!titleId || !rawReview || typeof rawReview !== "object" || Array.isArray(rawReview)) return [];
    const review = rawReview as MergeMapValue;
    const rating = normalizeRatingValue(review.rating) ?? 0.5;
    return [
      {
        titleId,
        rating,
        text: clampMultiline(review.text, MAX_MERGE_REVIEW_TEXT_LENGTH),
        tags: normalizeReviewTags(review.tags),
        spoiler: !!review.spoiler,
      },
    ];
  });

  const likedReviews = mergeEntries(payload.likedReviews).flatMap(([rawReviewId, enabled]) => {
    const reviewId = normalizeMergeId(rawReviewId);
    return reviewId && enabled ? [{ reviewId }] : [];
  });

  const collections = (Array.isArray(payload.collections) ? payload.collections : [])
    .slice(0, MAX_MERGE_COLLECTIONS)
    .flatMap((rawCollection) => {
      if (!rawCollection || typeof rawCollection !== "object" || Array.isArray(rawCollection)) return [];
      const collection = rawCollection as CollectionInput;
      const clientId = normalizeCollectionClientId(collection.id);
      const name = normalizeCollectionName(collection.name);
      const titleIds = Array.isArray(collection.titleIds) ? collection.titleIds : [];
      const seen = new Set<string>();
      const normalizedTitleIds: string[] = [];
      for (const rawTitleId of titleIds) {
        const titleId = normalizeMergeId(rawTitleId);
        if (titleId && !seen.has(titleId)) {
          seen.add(titleId);
          normalizedTitleIds.push(titleId);
        }
        if (normalizedTitleIds.length >= MAX_MERGE_COLLECTION_TITLE_IDS) break;
      }
      return name
        ? [{
            ...(clientId ? { clientId } : {}),
            name,
            emoji: normalizeCollectionEmoji(collection.emoji),
            titleIds: normalizedTitleIds,
          }]
        : [];
    });

  return { ratings, reads, subscriptions, reviews, likedReviews, collections };
}

function requirePayloadObject<T extends object>(payload: unknown): T {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new BadRequestException("요청 본문(JSON 객체)이 필요해요.");
  }
  return payload as T;
}

@Injectable()
export class MeService {
  constructor(
    private readonly collectionRepository: MeCollectionRepository,
    private readonly membershipWallet?: MembershipRewardService,
    private readonly realtimeRevocation?: Pick<
      StudioRealtimeRevocationService,
      "revokeSessionVersion"
    >,
  ) {}

  async getMe(uid: string) {
    return loadMe(uid);
  }

  async updateProfile(uid: string, rawPayload: ProfilePayload) {
    const payload = requirePayloadObject<ProfilePayload>(rawPayload);
    const input: UpdateProfileInput = {};
    if (typeof payload.name === "string") input.name = payload.name;
    if (typeof payload.bio === "string") input.bio = payload.bio;
    if (payload.image !== undefined) {
      input.image = payload.image === null ? null : String(payload.image ?? "");
    }
    if (payload.creatorRoleProfile !== undefined) {
      const creatorRoleProfile = parseCreatorRoleProfileInput(payload.creatorRoleProfile);
      if (!creatorRoleProfile) {
        throw new BadRequestException("직무 프로필 형식이 올바르지 않아요.");
      }
      input.creatorRoleProfile = creatorRoleProfile;
    }
    if (payload.regionSettings !== undefined) {
      const parsed = parseRegionSettings(payload.regionSettings);
      if (!parsed) throw new BadRequestException("Invalid regional preference.");
      input.regionSettings = {
        ...parsed,
        updatedAt: new Date().toISOString(),
      };
    }
    const result = await updateProfile(uid, input);
    if ("error" in result) throw new BadRequestException(result.error);
    if (
      this.membershipWallet
      && result.profile.name?.trim()
      && result.profile.bio?.trim()
    ) {
      try {
        await this.membershipWallet.grantRewardMilestone(
          uid,
          "profile-complete",
          uid,
        );
      } catch {
        // Profile updates remain authoritative when reward accounting is unavailable.
      }
    }
    return result;
  }

  async getAccountDeletionReadiness(uid: string) {
    return loadAccountDeletionReadiness(uid);
  }

  async deleteAccount(uid: string) {
    const readiness = await loadAccountDeletionReadiness(uid);
    if (!readiness.ready) {
      throw new ConflictException({
        code: "account_deletion_blocked",
        message: readiness.blockers[0]?.message
          ?? "정리할 항목이 있어 아직 탈퇴할 수 없어요.",
        blockers: readiness.blockers,
        warnings: readiness.warnings,
      });
    }
    const result = await deleteMyAccount(uid);
    if ("error" in result) throw new BadRequestException(result.error);
    // 연결된 실시간 소켓을 즉시 끊는다. 삭제는 이미 커밋됐으므로 회수
    // 실패가 탈퇴 결과를 되돌리지는 않는다(연결 해제·비밀번호 재설정 선례).
    if (this.realtimeRevocation && result.sessionVersion !== null) {
      await this.realtimeRevocation
        .revokeSessionVersion(uid, result.sessionVersion)
        .catch(() => undefined);
    }
    return { ok: result.ok, deletedAt: result.deletedAt };
  }

  async upsertReview(uid: string, rawPayload: ReviewPayload) {
    const payload = requirePayloadObject<ReviewPayload>(rawPayload);
    const titleId = toValidTitleId(payload.titleId);
    const rating = parseFiniteRating(payload.rating);
    const dbRating = toDb(rating);
    const text = String(payload.text ?? "");
    const tags = toCleanTags(payload.tags);
    const spoiler = parseSpoiler(payload.spoiler);

    await db
      .insert(reviews)
      .values({ userId: uid, titleId, rating: dbRating, text, tags, spoiler })
      .onConflictDoUpdate({
        target: [reviews.userId, reviews.titleId],
        set: { rating: dbRating, text, tags, spoiler },
      });

    await db
      .insert(ratings)
      .values({ userId: uid, titleId, value: dbRating })
      .onConflictDoUpdate({ target: [ratings.userId, ratings.titleId], set: { value: dbRating, updatedAt: new Date() } });

    return { ok: true };
  }

  async deleteReview(uid: string, rawPayload: ReviewPayload) {
    const payload = requirePayloadObject<ReviewPayload>(rawPayload);
    const titleId = toValidTitleId(payload.titleId);
    await db.delete(reviews).where(and(eq(reviews.userId, uid), eq(reviews.titleId, titleId)));
    return { ok: true };
  }

  async toggleReviewLike(uid: string, rawPayload: ReviewLikePayload) {
    const payload = requirePayloadObject<ReviewLikePayload>(rawPayload);
    const reviewId = String(payload.reviewId ?? "").trim();
    if (!reviewId) throw new BadRequestException("reviewId 필요");
    await requireVisibleCommunityReview(reviewId, uid);

    const [existing] = await db
      .select()
      .from(reviewLikes)
      .where(and(eq(reviewLikes.userId, uid), eq(reviewLikes.reviewId, reviewId)))
      .limit(1);

    if (existing) {
      await db.delete(reviewLikes).where(and(eq(reviewLikes.userId, uid), eq(reviewLikes.reviewId, reviewId)));
      return { ok: true, liked: false };
    }

    await db.insert(reviewLikes).values({ userId: uid, reviewId });
    return { ok: true, liked: true };
  }

  async upsertRating(uid: string, rawPayload: RatingPayload) {
    const payload = requirePayloadObject<RatingPayload>(rawPayload);
    const titleId = toValidTitleId(payload.titleId);
    if (payload.value == null) {
      await db.delete(ratings).where(and(eq(ratings.userId, uid), eq(ratings.titleId, titleId)));
      return { ok: true };
    }

    const value = parseFiniteRating(payload.value);
    await db
      .insert(ratings)
      .values({ userId: uid, titleId, value: toDb(value) })
      .onConflictDoUpdate({
        target: [ratings.userId, ratings.titleId],
        set: { value: toDb(value), updatedAt: new Date() },
      });

    return { ok: true };
  }

  async upsertRead(uid: string, rawPayload: ReadPayload) {
    const payload = requirePayloadObject<ReadPayload>(rawPayload);
    const titleId = toValidTitleId(payload.titleId);
    const state = String(payload.state ?? "").trim();
    const validStates = ["want", "reading", "paused", "hiatus", "done", "dropped", ""];

    if (!state) {
      await db.delete(reads).where(and(eq(reads.userId, uid), eq(reads.titleId, titleId)));
      return { ok: true };
    }

    if (!validStates.includes(state)) throw new BadRequestException("잘못된 state");
    await db
      .insert(reads)
      .values({ userId: uid, titleId, state })
      .onConflictDoUpdate({ target: [reads.userId, reads.titleId], set: { state } });
    return { ok: true };
  }

  async toggleSubscription(uid: string, rawPayload: SubscriptionPayload) {
    const payload = requirePayloadObject<SubscriptionPayload>(rawPayload);
    const titleId = toValidTitleId(payload.titleId);

    const [existing] = await db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.userId, uid), eq(subscriptions.titleId, titleId)))
      .limit(1);

    if (existing) {
      await db.delete(subscriptions).where(and(eq(subscriptions.userId, uid), eq(subscriptions.titleId, titleId)));
      return { ok: true, subscribed: false };
    }

    await db.insert(subscriptions).values({ userId: uid, titleId });
    return { ok: true, subscribed: true };
  }

  async updateCollection(uid: string, payload: CollectionMutation) {
    if (payload.action === "create") {
      const name = normalizeCollectionName(payload.name);
      if (!name) throw new BadRequestException("이름 필요");
      const emoji = normalizeCollectionEmoji(payload.emoji);
      const result = await this.collectionRepository.createOwned({
        ...(payload.id ? { id: payload.id } : {}),
        userId: uid,
        name,
        emoji,
      });
      if (result.status === "conflict") {
        throw new ConflictException("컬렉션 생성 요청이 기존 데이터와 충돌해요.");
      }
      return { ok: true, id: result.id, created: result.status === "created" };
    }

    if (payload.action === "rename") {
      const id = payload.id;
      const name = normalizeCollectionName(payload.name);
      await this.collectionRepository.renameOwned(uid, id, name);
      return { ok: true, id };
    }

    if (payload.action === "delete") {
      await this.collectionRepository.deleteOwned(uid, payload.id);
      return { ok: true, id: payload.id };
    }

    const { id, titleId } = payload;

    if (payload.action === "set-item") {
      const result = await this.collectionRepository.setItem(
        uid,
        id,
        titleId,
        payload.included
      );
      if (result.status === "not_found") throw new BadRequestException("권한 없음");
      return { ok: true, id, titleId, included: result.included };
    }

    if (payload.action === "toggle") {
      const result = await this.collectionRepository.toggleItem(uid, id, titleId);
      if (result.status === "not_found") throw new BadRequestException("권한 없음");
      return { ok: true, id, titleId, included: result.included };
    }

    payload satisfies never;
    throw new BadRequestException("알 수 없는 action");
  }

  async merge(uid: string, payload: MergePayload) {
    const body = normalizeMergePayload((payload ?? {}) as MergePayload);
    const tryInsert = async (label: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (error) {
        console.error(`/api/me/merge ${label} 실패:`, error);
      }
    };

    const ratingRows = body.ratings.map(({ titleId, value }) => ({ userId: uid, titleId, value: toDb(value) }));
    if (ratingRows.length) {
      await tryInsert("ratings", () => db.insert(ratings).values(ratingRows).onConflictDoNothing());
    }

    const readRows = body.reads.map(({ titleId, state }) => ({ userId: uid, titleId, state }));
    if (readRows.length) {
      await tryInsert("reads", () => db.insert(reads).values(readRows).onConflictDoNothing());
    }

    const subscriptionRows = body.subscriptions.map(({ titleId }) => ({ userId: uid, titleId }));
    if (subscriptionRows.length) {
      await tryInsert("subscriptions", () =>
        db.insert(subscriptions).values(subscriptionRows).onConflictDoNothing()
      );
    }

    const reviewRows = body.reviews.map(({ titleId, rating, text, tags, spoiler }) => ({
      userId: uid,
      titleId,
      rating: toDb(rating),
      text,
      tags,
      spoiler,
    }));
    if (reviewRows.length) {
      await tryInsert("reviews", () => db.insert(reviews).values(reviewRows).onConflictDoNothing());
    }

    const likeRows = body.likedReviews.map(({ reviewId }) => ({ userId: uid, reviewId }));
    if (likeRows.length) {
      await tryInsert("reviewLikes", () => db.insert(reviewLikes).values(likeRows).onConflictDoNothing());
    }

    const collectionIdMap = await this.collectionRepository.mergeOwned(uid, body.collections);

    return { ...await this.getMe(uid), collectionIdMap };
  }
}
