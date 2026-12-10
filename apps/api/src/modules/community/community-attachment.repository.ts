import { ConflictException, ForbiddenException, HttpException, NotFoundException } from "@nestjs/common";
import { and, asc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { CommunityAttachmentIdsSchema, type CreateCommunityAttachmentIntent } from "@toonstudio/contracts/community-attachments";

import type { CommunityAttachmentObject } from "../../platform/adapters/private-object-storage/community-attachments/community-attachment-storage.port";
import { db, fanPosts, users } from "../../platform/database";
import { communityPostAttachments as attachments, type CommunityAttachmentRow } from "../../platform/database/schema/community-attachments.schema";
import {
  assertCommunityAttachmentIntentMatches, assertTemporaryCommunityAttachment,
  COMMUNITY_ATTACHMENT_DAILY_LIMIT, COMMUNITY_ATTACHMENT_LEASE_MS,
  COMMUNITY_ATTACHMENT_PENDING_LIMIT, COMMUNITY_ATTACHMENT_TTL_MS,
  communityAttachmentRetirementAt, publicCommunityAttachment,
  requireAttachableCommunityAttachment, requireOwnedCommunityAttachment, type CommunityAttachmentScope,
} from "./community-attachment-policy";

export type CommunityAttachmentTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class CommunityAttachmentRepository {
  constructor(private readonly database: typeof db = db, private readonly now: () => Date = () => new Date()) {}

  async available(): Promise<boolean> {
    try { await this.database.select().from(attachments).limit(0); return true; }
    catch { return false; }
  }

  async reserve(scope: CommunityAttachmentScope, userId: string, input: CreateCommunityAttachmentIntent) {
    const now = this.now();
    return this.database.transaction(async (transaction) => {
      const [owner] = await transaction.select({ id: users.id }).from(users)
        .where(and(eq(users.id, userId), eq(users.status, "active"), isNull(users.deletedAt))).for("update");
      if (!owner) throw new ForbiddenException({ code: "community_attachment_account_unavailable" });
      const [existing] = await transaction.select().from(attachments)
        .where(and(eq(attachments.ownerId, userId), eq(attachments.operationId, input.operationId))).limit(1);
      if (existing) {
        requireOwnedCommunityAttachment(existing, scope, userId);
        assertTemporaryCommunityAttachment(existing);
        assertCommunityAttachmentIntentMatches(existing, input);
        if (existing.expiresAt <= now || existing.state === "deleting" || existing.state === "deleted") {
          throw new ConflictException({ code: "community_attachment_intent_expired" });
        }
        return existing;
      }
      const [counts] = await transaction.select({
        daily: sql<number>`count(*) filter (where ${attachments.createdAt} >= ${new Date(now.getTime() - COMMUNITY_ATTACHMENT_TTL_MS)})`,
        pending: sql<number>`count(*) filter (where ${attachments.postKey} is null and ${attachments.state} in ('reserved','uploading','ready') and ${attachments.expiresAt} > ${now})`,
      }).from(attachments).where(eq(attachments.ownerId, userId));
      if (Number(counts?.daily ?? 0) >= COMMUNITY_ATTACHMENT_DAILY_LIMIT
        || Number(counts?.pending ?? 0) >= COMMUNITY_ATTACHMENT_PENDING_LIMIT) {
        throw new HttpException({ code: "community_attachment_quota_exceeded" }, 429);
      }
      const expiresAt = new Date(now.getTime() + COMMUNITY_ATTACHMENT_TTL_MS);
      const [row] = await transaction.insert(attachments).values({
        id: crypto.randomUUID(), ownerId: userId, operationId: input.operationId,
        cafeId: scope.cafeId, cafeKey: scope.cafeId, targetSlug: scope.targetSlug,
        fileName: input.fileName, contentType: input.contentType, byteLength: input.byteLength,
        expiresAt, cleanupAt: expiresAt, createdAt: now, updatedAt: now,
      }).returning();
      if (!row) throw new ConflictException({ code: "community_attachment_intent_failed" });
      return row;
    });
  }

  async owned(scope: CommunityAttachmentScope, userId: string, id: string) {
    const [row] = await this.database.select().from(attachments).where(eq(attachments.id, id)).limit(1);
    return requireOwnedCommunityAttachment(row, scope, userId);
  }

  async claimUpload(scope: CommunityAttachmentScope, userId: string, id: string) {
    const now = this.now();
    return this.database.transaction(async (transaction) => {
      const [candidate] = await transaction.select().from(attachments).where(eq(attachments.id, id)).for("update");
      const row = requireOwnedCommunityAttachment(candidate, scope, userId);
      assertTemporaryCommunityAttachment(row);
      if (row.expiresAt <= now) throw new ConflictException({ code: "community_attachment_intent_expired" });
      if (row.state === "ready") return row;
      if (row.state !== "reserved") throw new ConflictException({ code: "community_attachment_upload_in_progress" });
      const leaseExpiresAt = new Date(now.getTime() + COMMUNITY_ATTACHMENT_LEASE_MS);
      const [claimed] = await transaction.update(attachments).set({
        state: "uploading", leaseToken: crypto.randomUUID(), leaseExpiresAt,
        cleanupAt: communityAttachmentRetirementAt({ ...row, leaseExpiresAt }, now), updatedAt: now,
      }).where(eq(attachments.id, id)).returning();
      if (!claimed) throw new ConflictException({ code: "community_attachment_upload_in_progress" });
      return claimed;
    });
  }

  async prepareUpload(id: string, token: string, object: CommunityAttachmentObject) {
    const now = this.now();
    const [row] = await this.database.update(attachments).set({
      providerId: object.providerId, bucket: object.bucket, objectPath: object.objectPath, digest: object.digest, updatedAt: now,
    }).where(and(eq(attachments.id, id), eq(attachments.state, "uploading"), eq(attachments.leaseToken, token),
      gt(attachments.leaseExpiresAt, now), isNull(attachments.digest), isNull(attachments.postKey),
      eq(attachments.byteLength, object.byteLength), eq(attachments.contentType, object.contentType))).returning();
    if (!row) throw new ConflictException({ code: "community_attachment_upload_expired" });
  }

  async finishUpload(id: string, token: string) {
    const now = this.now();
    const [row] = await this.database.update(attachments).set({
      state: "ready", leaseToken: null, leaseExpiresAt: null, cleanupAt: attachments.expiresAt, updatedAt: now,
    }).where(and(eq(attachments.id, id), eq(attachments.state, "uploading"), eq(attachments.leaseToken, token),
      gt(attachments.leaseExpiresAt, now), isNull(attachments.postKey))).returning();
    if (!row) throw new ConflictException({ code: "community_attachment_upload_expired" });
    return row;
  }

  async failUpload(id: string, token: string): Promise<void> {
    await this.database.update(attachments).set({ state: "deleting", leaseToken: null, updatedAt: this.now() })
      .where(and(eq(attachments.id, id), eq(attachments.state, "uploading"), eq(attachments.leaseToken, token), isNull(attachments.postKey)));
  }

  async observeRetiredUpload(object: CommunityAttachmentObject): Promise<void> {
    const now = this.now();
    await this.database.update(attachments).set({
      state: "deleting", leaseToken: null, deletedAt: null,
      cleanupAt: sql`greatest(coalesce(${attachments.leaseExpiresAt}, ${now}::timestamptz), ${now}::timestamptz) + interval '60 seconds'`,
      updatedAt: now,
    }).where(and(eq(attachments.id, object.id), inArray(attachments.state, ["deleting", "deleted"]),
      isNull(attachments.postKey), eq(attachments.digest, object.digest), eq(attachments.bucket, object.bucket),
      eq(attachments.providerId, object.providerId), eq(attachments.objectPath, object.objectPath)));
  }

  async cancel(userId: string, slug: string, id: string): Promise<void> {
    const now = this.now();
    await this.database.transaction(async (transaction) => {
      const [row] = await transaction.select().from(attachments).where(eq(attachments.id, id)).for("update");
      // 탈퇴/그룹 삭제 후에도 소유자만 임시 파일을 취소할 수 있다.
      if (!row || row.ownerId !== userId || row.targetSlug !== slug) throw new NotFoundException({ code: "community_attachment_not_found" });
      assertTemporaryCommunityAttachment(row);
      if (row.state === "deleting" || row.state === "deleted") return;
      await transaction.update(attachments).set({ state: "deleting", leaseToken: null,
        cleanupAt: communityAttachmentRetirementAt(row, now), updatedAt: now }).where(eq(attachments.id, id));
    });
  }

  /** 글 생성과 동일한 transaction에서 결합하여 실패하면 글도 생성하지 않는다. */
  async bind(transaction: CommunityAttachmentTransaction, scope: CommunityAttachmentScope,
    userId: string, postId: string, values: readonly string[]): Promise<void> {
    const ids = CommunityAttachmentIdsSchema.parse(values);
    if (!ids.length) return;
    const [post] = await transaction.select({ id: fanPosts.id }).from(fanPosts)
      .where(and(eq(fanPosts.id, postId), eq(fanPosts.userId, userId), eq(fanPosts.scope, "cafe"), eq(fanPosts.targetId, scope.targetSlug))).for("update");
    if (!post) throw new NotFoundException({ code: "community_attachment_post_not_found" });
    const rows = await transaction.select().from(attachments).where(inArray(attachments.id, ids))
      .orderBy(asc(attachments.id)).for("update");
    const byId = new Map(rows.map((row) => [row.id, row]));
    ids.forEach((id) => requireAttachableCommunityAttachment(byId.get(id), scope, userId, postId, this.now()));
    for (const [position, id] of ids.entries()) {
      await transaction.update(attachments).set({ postId, postKey: postId, position, updatedAt: this.now() }).where(eq(attachments.id, id));
    }
  }

  async forPosts(postIds: readonly string[]) {
    const result = new Map<string, ReturnType<typeof publicCommunityAttachment>[]>();
    if (!postIds.length) return result;
    const rows = await this.database.select({ attachment: attachments }).from(attachments)
      .innerJoin(fanPosts, eq(attachments.postId, fanPosts.id))
      .where(and(inArray(fanPosts.id, [...new Set(postIds)]), eq(fanPosts.hidden, false), eq(fanPosts.scope, "cafe"),
        eq(attachments.targetSlug, fanPosts.targetId), eq(attachments.ownerId, fanPosts.userId), eq(attachments.state, "ready")))
      .orderBy(asc(attachments.position), asc(attachments.id)).limit(300);
    for (const { attachment } of rows) {
      if (!attachment.postId) continue;
      const current = result.get(attachment.postId) ?? [];
      current.push(publicCommunityAttachment(attachment)); result.set(attachment.postId, current);
    }
    return result;
  }

  async bound(postId: string, id: string): Promise<CommunityAttachmentRow> {
    const [candidate] = await this.database.select({ attachment: attachments }).from(attachments)
      .innerJoin(fanPosts, eq(attachments.postId, fanPosts.id))
      .where(and(eq(attachments.id, id), eq(attachments.postId, postId), eq(attachments.postKey, postId),
        eq(attachments.state, "ready"), eq(fanPosts.hidden, false), eq(fanPosts.scope, "cafe"),
        eq(attachments.ownerId, fanPosts.userId), eq(attachments.targetSlug, fanPosts.targetId))).limit(1);
    if (!candidate?.attachment.cafeId) throw new NotFoundException({ code: "community_attachment_not_found" });
    return candidate.attachment;
  }

  async claimCleanup(): Promise<CommunityAttachmentRow[]> {
    const now = this.now();
    return this.database.transaction(async (transaction) => {
      const rows = await transaction.select().from(attachments)
        .where(and(or(isNull(attachments.postId), isNull(attachments.cafeId)), lte(attachments.cleanupAt, now)))
        .orderBy(asc(attachments.cleanupAt), asc(attachments.id)).limit(20).for("update", { skipLocked: true });
      const result: CommunityAttachmentRow[] = [];
      for (const row of rows) {
        const leaseExpiresAt = new Date(now.getTime() + 15 * 60 * 1000);
        const [next] = await transaction.update(attachments).set({
          postId: null, state: "deleting", leaseToken: crypto.randomUUID(), leaseExpiresAt,
          cleanupAt: leaseExpiresAt, updatedAt: now,
        }).where(eq(attachments.id, row.id)).returning();
        if (next) result.push(next);
      }
      return result;
    });
  }

  async finishCleanup(row: CommunityAttachmentRow, success: boolean): Promise<void> {
    if (!row.leaseToken) return;
    const now = this.now();
    const reconcile = row.objectPath && (!success || row.deletedAt === null);
    await this.database.update(attachments).set({
      state: success ? "deleted" : "deleting", leaseToken: null, leaseExpiresAt: null,
      deletedAt: success ? sql`coalesce(${attachments.deletedAt}, ${now})` : attachments.deletedAt,
      cleanupAt: reconcile ? new Date(now.getTime() + (success ? COMMUNITY_ATTACHMENT_TTL_MS : 60 * 60 * 1000)) : new Date("9999-12-31T00:00:00.000Z"),
      updatedAt: now,
    }).where(and(eq(attachments.id, row.id), eq(attachments.state, "deleting"), eq(attachments.leaseToken, row.leaseToken), isNull(attachments.postId)));
  }
}

export const communityAttachmentRepositoryProvider = {
  provide: CommunityAttachmentRepository, useFactory: () => new CommunityAttachmentRepository(),
};
