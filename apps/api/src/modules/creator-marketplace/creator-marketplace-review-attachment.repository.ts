import { ConflictException, ForbiddenException, HttpException, NotFoundException } from "@nestjs/common";
import { and, asc, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";

import { CreatorMarketplaceReviewAttachmentIdsSchema } from "@toonstudio/contracts/creator-marketplace-review-attachment-contract";

import type { MarketplaceReviewImageObject } from "../../platform/adapters/private-object-storage/marketplace-review-image-storage.port";
import { db, reviews, users } from "../../platform/database";
import {
  creatorMarketplaceReviewAttachments as attachments,
  type MarketplaceReviewAttachmentRow,
} from "../../platform/database/creator-marketplace-review-attachment.schema";

import {
  assertTemporaryReviewAttachment,
  publicReviewAttachment,
  requireAttachableReviewAttachment,
  requireOwnedReviewAttachment,
  REVIEW_ATTACHMENT_DAILY_LIMIT,
  REVIEW_ATTACHMENT_LEASE_MS,
  REVIEW_ATTACHMENT_PENDING_LIMIT,
  REVIEW_ATTACHMENT_TTL_MS,
  reviewAttachmentRetirementAt,
  type MarketplaceReviewAttachmentScope,
} from "./creator-marketplace-review-attachment-policy";
import type { PreparedMarketplaceReviewImage } from "./creator-marketplace-review-image";

export type MarketplaceReviewTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class CreatorMarketplaceReviewAttachmentRepository {
  constructor(
    private readonly database: typeof db = db,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async available(): Promise<boolean> {
    try {
      // LIMIT 0도 실제 relation/컬럼/SELECT 권한을 검증한다. 미적용 migration의 오류를 이 handler의 사진 조회 안에서 처리한다. 전역 readiness는 migration을 요구한다.
      await this.database.select().from(attachments).limit(0);
      return true;
    } catch {
      return false;
    }
  }

  async reserve(scope: MarketplaceReviewAttachmentScope, userId: string, operationId: string) {
    const now = this.now();
    return this.database.transaction(async (transaction) => {
      const [owner] = await transaction.select({ id: users.id }).from(users)
        .where(and(eq(users.id, userId), eq(users.status, "active"), isNull(users.deletedAt))).for("update");
      if (!owner) throw new ForbiddenException({ code: "review_attachment_account_unavailable" });
      const [existing] = await transaction.select().from(attachments)
        .where(and(eq(attachments.ownerId, userId), eq(attachments.operationId, operationId))).limit(1);
      if (existing) {
        requireOwnedReviewAttachment(existing, scope, userId);
        if (existing.expiresAt <= now || existing.state === "deleting" || existing.state === "deleted") {
          throw new ConflictException({ code: "review_attachment_intent_expired" });
        }
        return existing;
      }
      const [counts] = await transaction.select({
        daily: sql<number>`count(*) filter (where ${attachments.createdAt} >= ${new Date(now.getTime() - REVIEW_ATTACHMENT_TTL_MS)})`,
        pending: sql<number>`count(*) filter (where ${attachments.reviewId} is null and ${attachments.state} in ('reserved','uploading','ready') and ${attachments.expiresAt} > ${now})`,
      }).from(attachments).where(eq(attachments.ownerId, userId));
      if (Number(counts?.daily ?? 0) >= REVIEW_ATTACHMENT_DAILY_LIMIT
        || Number(counts?.pending ?? 0) >= REVIEW_ATTACHMENT_PENDING_LIMIT) {
        throw new HttpException({ code: "review_attachment_quota_exceeded" }, 429);
      }
      const expiresAt = new Date(now.getTime() + REVIEW_ATTACHMENT_TTL_MS);
      const [created] = await transaction.insert(attachments).values({
        id: crypto.randomUUID(), ownerId: userId, operationId,
        titleId: scope.titleId, resourceId: scope.resourceId,
        expiresAt, cleanupAt: expiresAt, createdAt: now, updatedAt: now,
      }).returning();
      if (!created) throw new ConflictException({ code: "review_attachment_intent_failed" });
      return created;
    });
  }

  async owned(scope: MarketplaceReviewAttachmentScope, userId: string, id: string) {
    const [row] = await this.database.select().from(attachments).where(eq(attachments.id, id)).limit(1);
    return requireOwnedReviewAttachment(row, scope, userId);
  }

  async claimUpload(scope: MarketplaceReviewAttachmentScope, userId: string, id: string) {
    const now = this.now();
    return this.database.transaction(async (transaction) => {
      const [candidate] = await transaction.select().from(attachments)
        .where(eq(attachments.id, id)).for("update");
      const row = requireOwnedReviewAttachment(candidate, scope, userId);
      assertTemporaryReviewAttachment(row);
      if (row.expiresAt <= now) throw new ConflictException({ code: "review_attachment_intent_expired" });
      if (row.state === "ready") return row;
      if (row.state !== "reserved") throw new ConflictException({ code: "review_attachment_upload_in_progress" });
      const leaseExpiresAt = new Date(now.getTime() + REVIEW_ATTACHMENT_LEASE_MS);
      const [claimed] = await transaction.update(attachments).set({
        state: "uploading", leaseToken: crypto.randomUUID(), leaseExpiresAt,
        cleanupAt: reviewAttachmentRetirementAt({ ...row, leaseExpiresAt }, now), updatedAt: now,
      }).where(eq(attachments.id, id)).returning();
      if (!claimed) throw new ConflictException({ code: "review_attachment_upload_in_progress" });
      return claimed;
    });
  }

  async prepareUpload(id: string, token: string, object: MarketplaceReviewImageObject, image: PreparedMarketplaceReviewImage) {
    const now = this.now();
    const [row] = await this.database.update(attachments).set({
      providerId: object.providerId, bucket: object.bucket, objectPath: object.objectPath,
      digest: object.digest, byteLength: object.byteLength, contentType: object.contentType,
      width: image.width, height: image.height, updatedAt: now,
    }).where(and(eq(attachments.id, id), eq(attachments.state, "uploading"),
      eq(attachments.leaseToken, token), gt(attachments.leaseExpiresAt, now),
      isNull(attachments.digest), isNull(attachments.reviewId))).returning();
    if (!row) throw new ConflictException({ code: "review_attachment_upload_expired" });
    return row;
  }

  async finishUpload(id: string, token: string) {
    const now = this.now();
    const [row] = await this.database.update(attachments).set({
      state: "ready", leaseToken: null, leaseExpiresAt: null,
      cleanupAt: attachments.expiresAt, updatedAt: now,
    }).where(and(eq(attachments.id, id), eq(attachments.state, "uploading"),
      eq(attachments.leaseToken, token), gt(attachments.leaseExpiresAt, now),
      isNull(attachments.reviewId))).returning();
    if (!row) throw new ConflictException({ code: "review_attachment_upload_expired" });
    return row;
  }

  async failUpload(id: string, token: string): Promise<void> {
    // 앞서 기록한 cleanupAt은 진행 중 PUT의 lease+유예 뒤다. 즉시 물리 삭제와 경쟁시키지 않는다.
    await this.database.update(attachments).set({
      state: "deleting", leaseToken: null, updatedAt: this.now(),
    }).where(and(eq(attachments.id, id), eq(attachments.state, "uploading"),
      eq(attachments.leaseToken, token), isNull(attachments.reviewId)));
  }

  /** 완료를 늦게 관찰한 PUT만 동일 불변 주소의 삭제 주기를 다시 연다. 결합/정상 ready 사진은 건드리지 않는다. */
  async observeRetiredUpload(object: MarketplaceReviewImageObject): Promise<void> {
    const now = this.now();
    await this.database.update(attachments).set({
      state: "deleting", leaseToken: null, deletedAt: null,
      cleanupAt: sql`greatest(coalesce(${attachments.leaseExpiresAt}, ${now}::timestamptz), ${now}::timestamptz) + interval '60 seconds'`,
      updatedAt: now,
    }).where(and(eq(attachments.id, object.id), inArray(attachments.state, ["deleting", "deleted"]),
      isNull(attachments.reviewId), eq(attachments.digest, object.digest),
      eq(attachments.bucket, object.bucket), eq(attachments.providerId, object.providerId),
      eq(attachments.objectPath, object.objectPath)));
  }

  async cancel(scope: MarketplaceReviewAttachmentScope, userId: string, id: string): Promise<void> {
    const now = this.now();
    await this.database.transaction(async (transaction) => {
      const [candidate] = await transaction.select().from(attachments)
        .where(eq(attachments.id, id)).for("update");
      const row = requireOwnedReviewAttachment(candidate, scope, userId);
      assertTemporaryReviewAttachment(row);
      if (row.state === "deleting" || row.state === "deleted") return;
      await transaction.update(attachments).set({
        state: "deleting", leaseToken: null,
        cleanupAt: reviewAttachmentRetirementAt(row, now), updatedAt: now,
      }).where(eq(attachments.id, id));
    });
  }

  /** 후기 쓰기와 같은 transaction에서 호출한다. undefined는 호출하지 않으며 []만 명시적 전체 제거다. */
  async bind(
    transaction: MarketplaceReviewTransaction,
    scope: MarketplaceReviewAttachmentScope,
    userId: string,
    reviewId: string,
    idsValue: readonly string[],
  ): Promise<void> {
    const ids = CreatorMarketplaceReviewAttachmentIdsSchema.parse(idsValue);
    const now = this.now();
    // 호출자가 upsert한 경우에도 같은 잠금을 재확인해 모든 결합 경로의 사진 수/소유권을 직렬화한다.
    const [review] = await transaction.select({ id: reviews.id }).from(reviews)
      .where(and(eq(reviews.id, reviewId), eq(reviews.userId, userId), eq(reviews.titleId, scope.titleId)))
      .for("update");
    if (!review) throw new NotFoundException({ code: "review_attachment_review_not_found" });
    const current = await transaction.select().from(attachments).where(eq(attachments.reviewId, reviewId));
    const allIds = [...new Set([...current.map((row) => row.id), ...ids])].sort();
    const locked = allIds.length ? await transaction.select().from(attachments)
      .where(inArray(attachments.id, allIds)).orderBy(asc(attachments.id)).for("update") : [];
    const byId = new Map(locked.map((row) => [row.id, row]));
    ids.forEach((id) => requireAttachableReviewAttachment(byId.get(id), scope, userId, reviewId, now));
    const selected = new Set(ids);
    for (const row of locked) {
      if (row.reviewId === reviewId && !selected.has(row.id)) {
        await transaction.update(attachments).set({
          reviewId: null, state: "deleting", leaseToken: null,
          cleanupAt: reviewAttachmentRetirementAt(row, now), updatedAt: now,
        }).where(eq(attachments.id, row.id));
      }
    }
    for (const [position, id] of ids.entries()) {
      await transaction.update(attachments).set({
        reviewId, reviewKey: reviewId, position, updatedAt: now,
      }).where(eq(attachments.id, id));
    }
  }

  async publicForReviews(scope: MarketplaceReviewAttachmentScope, reviewIds: readonly string[]) {
    const result = new Map<string, ReturnType<typeof publicReviewAttachment>[]>();
    if (reviewIds.length === 0) return result;
    const rows = await this.database.select({ attachment: attachments }).from(attachments)
      .innerJoin(reviews, eq(attachments.reviewId, reviews.id))
      .where(and(inArray(reviews.id, [...new Set(reviewIds)]), eq(reviews.titleId, scope.titleId),
        eq(reviews.hidden, false), eq(attachments.titleId, scope.titleId),
        eq(attachments.ownerId, reviews.userId), eq(attachments.state, "ready")))
      .orderBy(asc(attachments.position), asc(attachments.id)).limit(505);
    for (const { attachment } of rows) {
      if (attachment.reviewId === null) continue;
      const values = result.get(attachment.reviewId) ?? [];
      values.push(publicReviewAttachment(attachment, scope.resourceId));
      result.set(attachment.reviewId, values);
    }
    return result;
  }

  async readable(scope: MarketplaceReviewAttachmentScope, id: string, viewerId: string | null) {
    const [candidate] = await this.database.select({
      attachment: attachments, reviewId: reviews.id, hidden: reviews.hidden,
      reviewTitleId: reviews.titleId, reviewOwnerId: reviews.userId,
    }).from(attachments).leftJoin(reviews, eq(attachments.reviewId, reviews.id))
      .where(and(eq(attachments.id, id), eq(attachments.titleId, scope.titleId))).limit(1);
    const row = candidate?.attachment;
    const publicReview = candidate && row?.reviewId !== null && candidate.reviewId !== null
      && candidate.hidden === false && candidate.reviewTitleId === scope.titleId
      && row?.ownerId === candidate.reviewOwnerId;
    const ownDraft = row && row.reviewId === null && row.reviewKey === null
      && row.ownerId === viewerId && viewerId !== null && row.expiresAt > this.now();
    if (!row || row.state !== "ready" || (!publicReview && !ownDraft)) {
      throw new NotFoundException({ code: "review_attachment_not_found" });
    }
    return row;
  }

  async claimCleanup(limit = 20): Promise<MarketplaceReviewAttachmentRow[]> {
    const now = this.now();
    return this.database.transaction(async (transaction) => {
      const rows = await transaction.select().from(attachments)
        .where(and(isNull(attachments.reviewId), lte(attachments.cleanupAt, now)))
        .orderBy(asc(attachments.cleanupAt), asc(attachments.id)).limit(Math.min(20, Math.max(1, limit)))
        .for("update", { skipLocked: true });
      const claimed: MarketplaceReviewAttachmentRow[] = [];
      for (const row of rows) {
        const leaseExpiresAt = new Date(now.getTime() + 15 * 60 * 1000);
        const [next] = await transaction.update(attachments).set({
          state: "deleting", leaseToken: crypto.randomUUID(), leaseExpiresAt,
          cleanupAt: leaseExpiresAt, updatedAt: now,
        }).where(and(eq(attachments.id, row.id), isNull(attachments.reviewId))).returning();
        if (next) claimed.push(next);
      }
      return claimed;
    });
  }

  async finishCleanup(row: MarketplaceReviewAttachmentRow, success: boolean): Promise<void> {
    if (!row.leaseToken) return;
    const now = this.now();
    // PUT은 lease deadline 안에서만 시작한다. 첫 삭제 뒤 한 번 더 정리하고 tombstone만 보존한다.
    const needsReconciliation = row.objectPath && (!success || row.deletedAt === null);
    const cleanupAt = needsReconciliation
      ? new Date(now.getTime() + (success ? REVIEW_ATTACHMENT_TTL_MS : 60 * 60 * 1000))
      : new Date("9999-12-31T00:00:00.000Z");
    await this.database.update(attachments).set({
      state: success ? "deleted" : "deleting", leaseToken: null, leaseExpiresAt: null,
      deletedAt: success ? sql`coalesce(${attachments.deletedAt}, ${now})` : attachments.deletedAt,
      cleanupAt, updatedAt: now,
    }).where(and(eq(attachments.id, row.id), eq(attachments.state, "deleting"),
      eq(attachments.leaseToken, row.leaseToken), isNull(attachments.reviewId)));
  }
}

export const creatorMarketplaceReviewAttachmentRepositoryProvider = {
  provide: CreatorMarketplaceReviewAttachmentRepository,
  useFactory: () => new CreatorMarketplaceReviewAttachmentRepository(),
};
