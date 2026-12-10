import {
  ConflictException, HttpException, Inject, Injectable, Logger,
  ServiceUnavailableException, type OnModuleDestroy, type OnModuleInit,
} from "@nestjs/common";
import { and, eq, inArray, sql } from "drizzle-orm";

import {
  CreatorMarketplaceReviewAttachmentIntentSchema,
  type CreatorMarketplaceReviewAttachment,
} from "@toonstudio/contracts/creator-marketplace-review-attachment-contract";
import {
  CreatorMarketplacePhotoReviewListQuerySchema, CreatorMarketplacePhotoReviewPageSchema,
  type CreatorMarketplacePhotoReviewListQuery,
} from "@toonstudio/contracts/creator-marketplace-review-photo-page";
import type { CreatorMarketplaceResourceRecord } from "@toonstudio/contracts/creator-marketplace-resource-contract";

import {
  MARKETPLACE_REVIEW_IMAGE_STORAGE,
  type MarketplaceReviewImageStoragePort,
  type MarketplaceReviewImageObject,
} from "../../platform/adapters/private-object-storage/marketplace-review-image-storage.port";
import { db, reviewLikes } from "../../platform/database";

import { CreatorMarketplaceService } from "./creator-marketplace.service";
import {
  assertMarketplaceReviewEligible, loadMarketplaceReviewMembership,
  marketplaceReviewFromRow, socialKey,
} from "./creator-marketplace-review-context";
import {
  CreatorMarketplaceReviewAttachmentRepository,
  type MarketplaceReviewTransaction,
} from "./creator-marketplace-review-attachment.repository";
import {
  assertTemporaryReviewAttachment, publicReviewAttachment, reviewAttachmentObject,
  type MarketplaceReviewAttachmentScope,
} from "./creator-marketplace-review-attachment-policy";
import { prepareMarketplaceReviewImage, type MarketplaceReviewUploadFile } from "./creator-marketplace-review-image";
import { loadMarketplacePhotoReviewRows } from "./creator-marketplace-review-photo-query";
import { loadCreatorMarketplaceReviewCurations } from "./creator-marketplace-review-curation-query";
import { loadVerifiedMarketplaceReviewAuthors } from "./creator-marketplace-review-purchase";
import type { MarketplaceSocialRepresentation } from "./creator-marketplace-social-representation";

interface PhotoProjection {
  readonly enabled: boolean;
  readonly attachments: ReadonlyMap<string, CreatorMarketplaceReviewAttachment[]>;
}

@Injectable()
export class CreatorMarketplaceReviewAttachmentService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CreatorMarketplaceReviewAttachmentService.name);
  private availability: { readonly until: number; readonly ready: boolean } | null = null;
  private availabilityCheck: Promise<boolean> | null = null;
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;
  private cleaning = false;

  constructor(
    @Inject(CreatorMarketplaceService) private readonly marketplace: CreatorMarketplaceService,
    @Inject(CreatorMarketplaceReviewAttachmentRepository)
    private readonly repository: CreatorMarketplaceReviewAttachmentRepository,
    @Inject(MARKETPLACE_REVIEW_IMAGE_STORAGE)
    private readonly storage: MarketplaceReviewImageStoragePort | null,
  ) {}

  async available(): Promise<boolean> {
    if (!this.storage) return false;
    if (this.availability && this.availability.until > Date.now()) return this.availability.ready;
    this.availabilityCheck ??= this.repository.available().then((ready) => {
      this.availability = { until: Date.now() + 15_000, ready };
      return ready;
    }).finally(() => { this.availabilityCheck = null; });
    return this.availabilityCheck;
  }

  async requireAvailable(): Promise<MarketplaceReviewImageStoragePort> {
    if (!this.storage || !await this.available()) {
      throw new ServiceUnavailableException({ code: "review_photos_unavailable" });
    }
    return this.storage;
  }

  private scope(resource: CreatorMarketplaceResourceRecord): MarketplaceReviewAttachmentScope {
    return { titleId: socialKey(resource), resourceId: resource.id };
  }

  private async eligibleScope(resourceId: string, userId: string) {
    await this.requireAvailable();
    const resource = await this.marketplace.getById(resourceId);
    await assertMarketplaceReviewEligible(resource, userId);
    return this.scope(resource);
  }

  async intent(resourceId: string, userId: string, operationId: string) {
    const scope = await this.eligibleScope(resourceId, userId);
    const row = await this.repository.reserve(scope, userId, operationId);
    return CreatorMarketplaceReviewAttachmentIntentSchema.parse({
      attachmentId: row.id, expiresAt: row.expiresAt.toISOString(),
    });
  }

  /** Multer 이전 guard에서도 호출하여 남의 예약/만료 예약에 큰 본문을 받지 않는다. */
  async authorizeUpload(resourceId: string, userId: string, attachmentId: string): Promise<void> {
    const scope = await this.eligibleScope(resourceId, userId);
    const row = await this.repository.owned(scope, userId, attachmentId);
    assertTemporaryReviewAttachment(row);
    if (row.expiresAt.getTime() <= Date.now() || !["reserved", "ready"].includes(row.state)) {
      throw new ConflictException({ code: "review_attachment_not_uploadable" });
    }
  }

  async upload(resourceId: string, userId: string, attachmentId: string, file: MarketplaceReviewUploadFile | undefined) {
    const scope = await this.eligibleScope(resourceId, userId);
    const storage = await this.requireAvailable();
    const claimed = await this.repository.claimUpload(scope, userId, attachmentId);
    const token = claimed.leaseToken;
    let attemptedObject: MarketplaceReviewImageObject | null = null;
    try {
      const image = prepareMarketplaceReviewImage(file);
      if (claimed.state === "ready") {
        if (claimed.digest !== image.digest || claimed.byteLength !== image.byteLength) {
          throw new ConflictException({ code: "review_attachment_retry_mismatch" });
        }
        return publicReviewAttachment(claimed, resourceId);
      }
      if (!token || !claimed.leaseExpiresAt) throw new ConflictException({ code: "review_attachment_upload_expired" });
      const object = storage.reference(attachmentId, image.digest, image.byteLength);
      await this.repository.prepareUpload(attachmentId, token, object, image);
      attemptedObject = object;
      await storage.upload(object, image.bytes, claimed.leaseExpiresAt.getTime());
      await this.repository.observeRetiredUpload(object);
      const completed = await this.repository.finishUpload(attachmentId, token);
      return publicReviewAttachment(completed, resourceId);
    } catch (error) {
      if (token) {
        try {
          await this.repository.failUpload(attachmentId, token);
          if (attemptedObject) await this.repository.observeRetiredUpload(attemptedObject);
        }
        catch { this.logger.warn("review_attachment_cleanup_lease_retained"); }
      }
      if (error instanceof HttpException) throw error;
      this.logger.warn("review_attachment_upload_unavailable");
      throw new ServiceUnavailableException({ code: "review_attachment_upload_unavailable" });
    }
  }

  async cancel(resourceId: string, userId: string, attachmentId: string) {
    await this.requireAvailable();
    // 자격이 바뀌었어도 본인의 임시 파일은 정리할 수 있다. 공개 상품 범위와 소유권은 계속 검사한다.
    const resource = await this.marketplace.getById(resourceId);
    await this.repository.cancel(this.scope(resource), userId, attachmentId);
    return { deleted: true as const };
  }

  async content(resourceId: string, attachmentId: string, viewerId: string | null): Promise<Buffer> {
    const storage = await this.requireAvailable();
    const resource = await this.marketplace.getById(resourceId);
    const row = await this.repository.readable(this.scope(resource), attachmentId, viewerId);
    let bytes: Buffer;
    try {
      bytes = await storage.read(reviewAttachmentObject(row));
    } catch {
      throw new ServiceUnavailableException({ code: "review_attachment_content_unavailable" });
    }
    // 느린 저장소 응답을 기다리는 동안 숨김/삭제/상품 비공개로 바뀐 사진을 내보내지 않는다.
    await this.marketplace.getById(resourceId);
    await this.repository.readable(this.scope(resource), attachmentId, viewerId);
    return bytes;
  }

  async loadForReviews(resource: CreatorMarketplaceResourceRecord, reviewIds: readonly string[]): Promise<PhotoProjection> {
    if (!await this.available()) return { enabled: false, attachments: new Map() };
    try {
      return { enabled: true, attachments: await this.repository.publicForReviews(this.scope(resource), reviewIds) };
    } catch {
      // 사진 전용 장애를 텍스트 후기/구매 인증 조회 장애로 확대하지 않는다. 빈 사진 목록으로 성공을 가장하지 않는다.
      this.availability = { until: Date.now() + 15_000, ready: false };
      this.logger.warn("review_photo_projection_unavailable");
      return { enabled: false, attachments: new Map() };
    }
  }

  async bind(
    transaction: MarketplaceReviewTransaction,
    resource: CreatorMarketplaceResourceRecord,
    userId: string,
    reviewId: string,
    ids: readonly string[],
  ): Promise<void> {
    await this.repository.bind(transaction, this.scope(resource), userId, reviewId, ids);
  }

  async photoPage(
    resourceId: string, viewerId: string | null, queryValue: CreatorMarketplacePhotoReviewListQuery,
    representation: MarketplaceSocialRepresentation = {},
  ) {
    await this.requireAvailable();
    const query = CreatorMarketplacePhotoReviewListQuerySchema.parse(queryValue);
    const resource = await this.marketplace.getById(resourceId);
    const page = await loadMarketplacePhotoReviewRows(this.scope(resource), { ...query, curated: representation.includeReviewCuration === true });
    const reviewIds = page.rows.map((row) => row.id);
    const [photos, evidence, verifiedPurchasers, counts, viewerReactions, curations] = await Promise.all([
      this.repository.publicForReviews(this.scope(resource), reviewIds),
      loadMarketplaceReviewMembership(resource, page.rows.map((row) => row.userId)),
      representation.includePurchaseVerification
        ? loadVerifiedMarketplaceReviewAuthors({ publisherId: resource.publisher.id, packageId: resource.packageId },
            page.rows.map((row) => row.userId)) : Promise.resolve(new Set<string>()),
      reviewIds.length ? db.select({ id: reviewLikes.reviewId, count: sql<number>`count(*)` })
        .from(reviewLikes).where(inArray(reviewLikes.reviewId, reviewIds)).groupBy(reviewLikes.reviewId) : Promise.resolve([]),
      viewerId && reviewIds.length ? db.select({ id: reviewLikes.reviewId }).from(reviewLikes)
        .where(and(eq(reviewLikes.userId, viewerId), inArray(reviewLikes.reviewId, reviewIds))) : Promise.resolve([]),
      representation.includeReviewCuration ? loadCreatorMarketplaceReviewCurations(reviewIds) : Promise.resolve(null),
    ]);
    const likeCounts = new Map(counts.map((row) => [row.id, Number(row.count)]));
    const viewerLikes = new Set(viewerReactions.map((row) => row.id));
    return CreatorMarketplacePhotoReviewPageSchema.parse({
      resourceId,
      items: page.rows.flatMap((row) => {
        const imageList = photos.get(row.id);
        // 조회 사이에 삭제/비공개가 된 후기는 다시 공개하지 않는다. 커서는 선택된 원래 경계를 유지한다.
        return imageList?.length ? [{
          review: { ...marketplaceReviewFromRow(row, {
            resourceId, resource, viewerId, evidence, representation, verifiedPurchasers, likeCounts, viewerLikes,
          }), ...(curations ? { curation: curations.get(row.id) ?? { placement: "normal", revision: 0 } } : {}) },
          attachments: imageList,
        }] : [];
      }),
      totalCount: page.totalCount,
      nextCursor: page.nextCursor,
      generatedAt: new Date().toISOString(),
    });
  }

  onModuleInit(): void {
    if (!this.storage) return;
    this.cleanupTimer = setInterval(() => {
      void this.cleanup().catch(() => this.logger.warn("review_attachment_cleanup_unavailable"));
    }, 60_000);
    this.cleanupTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    this.cleanupTimer = null;
  }

  async cleanup(): Promise<void> {
    if (this.cleaning || !this.storage || !await this.available()) return;
    this.cleaning = true;
    try {
      for (const row of await this.repository.claimCleanup()) {
        let deleted = false;
        try {
          if (row.objectPath) await this.storage.delete(reviewAttachmentObject(row));
          deleted = true;
        } catch {
          this.logger.warn("review_attachment_cleanup_retry_scheduled");
        }
        await this.repository.finishCleanup(row, deleted);
      }
    } finally {
      this.cleaning = false;
    }
  }
}
