import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  sql,
} from "drizzle-orm";

import {
  CREATOR_MARKETPLACE_SOCIAL_COMMENT_MAX_CHARACTERS,
  CREATOR_MARKETPLACE_SOCIAL_COMMENT_PAGE_SIZE,
  CREATOR_MARKETPLACE_SOCIAL_REVIEW_PAGE_SIZE,
  CreatorMarketplaceSocialPageSchema,
} from "@toonstudio/contracts/creator-marketplace-social-contract";
import {
  db,
  reviewLikes,
  reviewReplies,
  reviews,
  users,
} from "../../platform/database";
import { isAdminUser } from "../../server/app-config";

import { CreatorMarketplaceService } from "./creator-marketplace.service";
import { CreatorMarketplaceReviewAttachmentService } from "./creator-marketplace-review-attachment.service";
import {
  assertMarketplaceReviewEligible, authorFromRow, isoDate, loadMarketplaceReviewMembership,
  marketplaceReviewFromRow, socialKey, studioVerificationSupported, uniqueStrings,
} from "./creator-marketplace-review-context";
import { loadVerifiedMarketplaceReviewAuthors } from "./creator-marketplace-review-purchase";
import { creatorMarketplaceReviewCurationPrioritySql, loadCreatorMarketplaceReviewCurations } from "./creator-marketplace-review-curation-query";
import type { MarketplaceSocialRepresentation } from "./creator-marketplace-social-representation";
import {
  boundedText,
  serializeReview,
} from "./creator-marketplace-social-review-payload";

import type { CreatorMarketplaceResourceRecord } from "@toonstudio/contracts/creator-marketplace-resource-contract";
import type {
  CreateCreatorMarketplaceSocialComment,
  CreatorMarketplaceSocialPage,
  UpsertCreatorMarketplaceSocialReview,
} from "@toonstudio/contracts/creator-marketplace-social-contract";

@Injectable()
export class CreatorMarketplaceSocialService {
  constructor(
    @Inject(CreatorMarketplaceService)
    private readonly marketplaceService: CreatorMarketplaceService,
    @Inject(CreatorMarketplaceReviewAttachmentService)
    private readonly photos: CreatorMarketplaceReviewAttachmentService,
  ) {}

  private async visibleResource(
    resourceId: string,
  ): Promise<CreatorMarketplaceResourceRecord> {
    return this.marketplaceService.getById(resourceId);
  }

  async page(
    resourceId: string,
    viewerId: string | null,
    representation: MarketplaceSocialRepresentation = {},
  ): Promise<CreatorMarketplaceSocialPage> {
    const resource = await this.visibleResource(resourceId);
    const key = socialKey(resource);
    const rootLimit = CREATOR_MARKETPLACE_SOCIAL_COMMENT_PAGE_SIZE;
    const replyLimit = rootLimit * 5;
    const reviewLimit = CREATOR_MARKETPLACE_SOCIAL_REVIEW_PAGE_SIZE;

    const commentSelect = {
      id: reviewReplies.id,
      parentId: reviewReplies.parentId,
      text: reviewReplies.text,
      deletedAt: reviewReplies.deletedAt,
      createdAt: reviewReplies.createdAt,
      userId: users.id,
      authorName: users.name,
      avatarImage: users.image,
      avatarColor: users.avatar,
    };
    const reviewSelect = {
      id: reviews.id,
      rating: reviews.rating,
      text: reviews.text,
      tags: reviews.tags,
      createdAt: reviews.createdAt,
      userId: users.id,
      authorName: users.name,
      avatarImage: users.image,
      avatarColor: users.avatar,
    };

    const [
      rootRows,
      reviewRowsWithSentinel,
      myReviewRows,
      commentCountRows,
      statsRows,
    ] = await Promise.all([
      db
        .select(commentSelect)
        .from(reviewReplies)
        .innerJoin(users, eq(reviewReplies.userId, users.id))
        .where(and(
          eq(reviewReplies.reviewId, key),
          isNull(reviewReplies.parentId),
        ))
        .orderBy(desc(reviewReplies.createdAt), desc(reviewReplies.id))
        .limit(rootLimit + 1),
      db
        .select(reviewSelect)
        .from(reviews)
        .innerJoin(users, eq(reviews.userId, users.id))
        .where(and(
          eq(reviews.titleId, key),
          eq(reviews.hidden, false),
        ))
        .orderBy(...(representation.includeReviewCuration ? [asc(creatorMarketplaceReviewCurationPrioritySql(reviews.id))] : []), desc(reviews.createdAt), desc(reviews.id))
        .limit(reviewLimit + 1),
      viewerId
        ? db
            .select(reviewSelect)
            .from(reviews)
            .innerJoin(users, eq(reviews.userId, users.id))
            .where(and(
              eq(reviews.titleId, key),
              eq(reviews.userId, viewerId),
              eq(reviews.hidden, false),
            ))
            .limit(1)
        : Promise.resolve([]),
      db
        .select({ count: sql<number>`count(*)` })
        .from(reviewReplies)
        .where(eq(reviewReplies.reviewId, key)),
      db
        .select({
          total: sql<number>`count(*)`,
          average: sql<number>`coalesce(avg(${reviews.rating}) / 10.0, 0)`,
          recommend: sql<number>`count(*) filter (where ${reviews.rating} >= 40)`,
          one: sql<number>`count(*) filter (where ${reviews.rating} = 10)`,
          two: sql<number>`count(*) filter (where ${reviews.rating} = 20)`,
          three: sql<number>`count(*) filter (where ${reviews.rating} = 30)`,
          four: sql<number>`count(*) filter (where ${reviews.rating} = 40)`,
          five: sql<number>`count(*) filter (where ${reviews.rating} = 50)`,
        })
        .from(reviews)
        .where(and(
          eq(reviews.titleId, key),
          eq(reviews.hidden, false),
        )),
    ]);

    const rootPage = rootRows.slice(0, rootLimit);
    const rootIds = rootPage.map((row) => row.id);
    const replyRows = rootIds.length > 0
      ? await db
          .select(commentSelect)
          .from(reviewReplies)
          .innerJoin(users, eq(reviewReplies.userId, users.id))
          .where(and(
            eq(reviewReplies.reviewId, key),
            inArray(reviewReplies.parentId, rootIds),
          ))
          .orderBy(asc(reviewReplies.createdAt), asc(reviewReplies.id))
          .limit(replyLimit + 1)
      : [];
    const replyPage = replyRows.slice(0, replyLimit);
    const commentRows = [...rootPage, ...replyPage];
    const reviewRows = reviewRowsWithSentinel.slice(0, reviewLimit);
    const myReviewRow = myReviewRows[0];
    if (
      myReviewRow
      && !reviewRows.some((candidate) => candidate.id === myReviewRow.id)
    ) {
      reviewRows.push(myReviewRow);
    }

    const authorIds = uniqueStrings([
      ...commentRows.map((row) => row.userId),
      ...reviewRows.map((row) => row.userId),
      ...(viewerId ? [viewerId] : []),
    ]);
    const [evidence, verifiedPurchasers, photoProjection, curations] = await Promise.all([
      loadMarketplaceReviewMembership(resource, authorIds),
      representation.includePurchaseVerification
        ? loadVerifiedMarketplaceReviewAuthors({
            publisherId: resource.publisher.id,
            packageId: resource.packageId,
          }, reviewRows.map((row) => row.userId))
        : Promise.resolve(new Set<string>()),
      representation.includeReviewPhotos
        ? this.photos.loadForReviews(resource, reviewRows.map((row) => row.id))
        : Promise.resolve(null),
      representation.includeReviewCuration
        ? loadCreatorMarketplaceReviewCurations(reviewRows.map((row) => row.id))
        : Promise.resolve(null),
    ]);
    const interactionIds = uniqueStrings([
      ...commentRows.map((row) => row.id),
      ...reviewRows.map((row) => row.id),
    ]);

    const [likeCountRows, viewerLikeRows, viewerIsAdmin] = await Promise.all([
      interactionIds.length > 0
        ? db
            .select({
              interactionId: reviewLikes.reviewId,
              count: sql<number>`count(*)`,
            })
            .from(reviewLikes)
            .where(inArray(reviewLikes.reviewId, interactionIds))
            .groupBy(reviewLikes.reviewId)
        : Promise.resolve([]),
      viewerId && interactionIds.length > 0
        ? db
            .select({ interactionId: reviewLikes.reviewId })
            .from(reviewLikes)
            .where(and(
              eq(reviewLikes.userId, viewerId),
              inArray(reviewLikes.reviewId, interactionIds),
            ))
        : Promise.resolve([]),
      isAdminUser(viewerId),
    ]);
    const likeCounts = new Map(likeCountRows.map((row) => [
      row.interactionId,
      Number(row.count),
    ]));
    const viewerLikes = new Set(
      viewerLikeRows.map((row) => row.interactionId),
    );

    const viewerEvidence = viewerId ? evidence.get(viewerId) : undefined;
    const viewerIsPublisher = viewerId === resource.publisher.id;
    const verificationSupported = studioVerificationSupported(resource);
    const reviewRequirement = !viewerId
      ? "login"
      : viewerIsPublisher
        ? "publisher-cannot-review"
        : !viewerEvidence
          ? "add-to-library"
          : verificationSupported && !viewerEvidence.studioInstallVerified
            ? "open-in-studio"
            : "none";
    const reviewQualification = reviewRequirement !== "none"
      ? "none"
      : viewerEvidence?.studioInstallVerified
        ? "studio"
        : "library";
    const totalReviews = Number(statsRows[0]?.total ?? 0);
    const recommended = Number(statsRows[0]?.recommend ?? 0);
    const totalCommentCount = Number(commentCountRows[0]?.count ?? 0);

    return CreatorMarketplaceSocialPageSchema.parse({
      resourceId,
      publisherId: resource.publisher.id,
      packageId: resource.packageId,
      resourceVersion: resource.resourceVersion,
      comments: commentRows.map((row) => {
        const deleted = Boolean(row.deletedAt);
        return {
          id: row.id,
          resourceId,
          parentId: row.parentId,
          depth: row.parentId ? 1 : 0,
          author: authorFromRow(row, resource, evidence, deleted),
          content: deleted
            ? ""
            : boundedText(
                row.text,
                "",
                CREATOR_MARKETPLACE_SOCIAL_COMMENT_MAX_CHARACTERS,
              ),
          deleted,
          likeCount: deleted ? 0 : (likeCounts.get(row.id) ?? 0),
          likedByViewer: !deleted && viewerLikes.has(row.id),
          canDelete: !deleted && Boolean(
            viewerId && (viewerId === row.userId || viewerIsAdmin),
          ),
          createdAt: isoDate(row.createdAt),
        };
      }),
      reviews: reviewRows.map((row) => ({
        ...marketplaceReviewFromRow(row, {
          resourceId, resource, evidence, viewerId, representation, verifiedPurchasers, likeCounts, viewerLikes,
        }),
        ...(photoProjection?.enabled ? { attachments: photoProjection.attachments.get(row.id) ?? [] } : {}),
        ...(curations ? { curation: curations.get(row.id) ?? { placement: "normal", revision: 0 } } : {}),
      })),
      ...(representation.includeReviewPhotos ? { reviewPhotos: { enabled: photoProjection?.enabled === true } } : {}),
      stats: {
        average: Number(statsRows[0]?.average ?? 0),
        totalCount: totalReviews,
        recommendPercentage: totalReviews > 0
          ? Math.round((recommended / totalReviews) * 100)
          : 0,
        distribution: {
          "1": Number(statsRows[0]?.one ?? 0),
          "2": Number(statsRows[0]?.two ?? 0),
          "3": Number(statsRows[0]?.three ?? 0),
          "4": Number(statsRows[0]?.four ?? 0),
          "5": Number(statsRows[0]?.five ?? 0),
        },
      },
      viewer: {
        authenticated: Boolean(viewerId),
        libraryMembership: viewerEvidence?.membership ?? "none",
        studioVerificationSupported: verificationSupported,
        studioInstallVerified: viewerEvidence?.studioInstallVerified ?? false,
        canComment: Boolean(viewerId),
        canReview: reviewRequirement === "none",
        ...(representation.includeReviewCuration ? { canCurateReviews: viewerIsAdmin } : {}),
        reviewQualification,
        reviewRequirement,
        myReviewId: myReviewRow?.id ?? null,
      },
      totalCommentCount,
      generatedAt: new Date().toISOString(),
      truncated: {
        comments: rootRows.length > rootLimit
          || replyRows.length > replyLimit
          || totalCommentCount > commentRows.length,
        reviews: reviewRowsWithSentinel.length > reviewLimit,
      },
    });
  }

  async createComment(
    resourceId: string,
    userId: string,
    input: CreateCreatorMarketplaceSocialComment,
  ): Promise<CreatorMarketplaceSocialPage> {
    const resource = await this.visibleResource(resourceId);
    const key = socialKey(resource);
    const parentId = input.parentId ?? null;

    if (parentId) {
      const [parent] = await db
        .select({
          id: reviewReplies.id,
          parentId: reviewReplies.parentId,
          deletedAt: reviewReplies.deletedAt,
        })
        .from(reviewReplies)
        .where(and(
          eq(reviewReplies.id, parentId),
          eq(reviewReplies.reviewId, key),
        ))
        .limit(1);
      if (!parent) {
        throw new NotFoundException("답글 대상 댓글을 찾을 수 없어요.");
      }
      if (parent.parentId) {
        throw new BadRequestException(
          "답글은 한 단계까지만 작성할 수 있어요.",
        );
      }
      if (parent.deletedAt) {
        throw new BadRequestException(
          "삭제된 댓글에는 답글을 작성할 수 없어요.",
        );
      }
    }

    await db.insert(reviewReplies).values({
      id: crypto.randomUUID(),
      reviewId: key,
      parentId,
      userId,
      text: input.content,
      spoiler: false,
    });
    return this.page(resourceId, userId);
  }

  async deleteComment(
    resourceId: string,
    commentId: string,
    userId: string,
  ): Promise<CreatorMarketplaceSocialPage> {
    const resource = await this.visibleResource(resourceId);
    const key = socialKey(resource);
    const [comment] = await db
      .select({
        id: reviewReplies.id,
        ownerId: reviewReplies.userId,
        deletedAt: reviewReplies.deletedAt,
      })
      .from(reviewReplies)
      .where(and(
        eq(reviewReplies.id, commentId),
        eq(reviewReplies.reviewId, key),
      ))
      .limit(1);
    if (!comment) throw new NotFoundException("댓글을 찾을 수 없어요.");
    if (comment.deletedAt) return this.page(resourceId, userId);
    if (comment.ownerId !== userId && !(await isAdminUser(userId))) {
      throw new ForbiddenException("작성자만 댓글을 삭제할 수 있어요.");
    }

    await db.transaction(async (transaction) => {
      const [child] = await transaction
        .select({ id: reviewReplies.id })
        .from(reviewReplies)
        .where(and(
          eq(reviewReplies.reviewId, key),
          eq(reviewReplies.parentId, commentId),
        ))
        .limit(1);
      await transaction
        .delete(reviewLikes)
        .where(eq(reviewLikes.reviewId, commentId));
      if (child) {
        await transaction
          .update(reviewReplies)
          .set({ text: "", deletedAt: new Date() })
          .where(eq(reviewReplies.id, commentId));
      } else {
        await transaction
          .delete(reviewReplies)
          .where(eq(reviewReplies.id, commentId));
      }
    });
    return this.page(resourceId, userId);
  }

  async toggleCommentLike(
    resourceId: string,
    commentId: string,
    userId: string,
  ): Promise<CreatorMarketplaceSocialPage> {
    const resource = await this.visibleResource(resourceId);
    const key = socialKey(resource);
    const [comment] = await db
      .select({ id: reviewReplies.id, deletedAt: reviewReplies.deletedAt })
      .from(reviewReplies)
      .where(and(
        eq(reviewReplies.id, commentId),
        eq(reviewReplies.reviewId, key),
      ))
      .limit(1);
    if (!comment || comment.deletedAt) {
      throw new NotFoundException("댓글을 찾을 수 없어요.");
    }

    await db.transaction(async (transaction) => {
      const [existing] = await transaction
        .select({ userId: reviewLikes.userId })
        .from(reviewLikes)
        .where(and(
          eq(reviewLikes.userId, userId),
          eq(reviewLikes.reviewId, commentId),
        ))
        .limit(1);
      if (existing) {
        await transaction.delete(reviewLikes).where(and(
          eq(reviewLikes.userId, userId),
          eq(reviewLikes.reviewId, commentId),
        ));
      } else {
        await transaction.insert(reviewLikes).values({
          userId,
          reviewId: commentId,
        }).onConflictDoNothing();
      }
    });
    return this.page(resourceId, userId);
  }

  async upsertReview(
    resourceId: string,
    userId: string,
    input: UpsertCreatorMarketplaceSocialReview,
  ): Promise<CreatorMarketplaceSocialPage> {
    const resource = await this.visibleResource(resourceId);
    const eligibility = await assertMarketplaceReviewEligible(resource, userId);
    const key = socialKey(resource);

    if (input.attachmentIds !== undefined) await this.photos.requireAvailable();
    await db.transaction(async (transaction) => {
      const [review] = await transaction
      .insert(reviews)
      .values({
        id: crypto.randomUUID(),
        userId,
        titleId: key,
        rating: input.rating * 10,
        text: serializeReview(input, resource, eligibility),
        tags: input.tags,
        spoiler: false,
        hidden: false,
      })
      .onConflictDoUpdate({
        target: [reviews.userId, reviews.titleId],
        set: {
          rating: input.rating * 10,
          text: serializeReview(input, resource, eligibility),
          tags: input.tags,
          spoiler: false,
          hidden: false,
        },
      }).returning({ id: reviews.id });
      if (!review) throw new NotFoundException("리뷰를 저장할 수 없어요.");
      if (input.attachmentIds !== undefined) {
        await this.photos.bind(transaction, resource, userId, review.id, input.attachmentIds);
      }
    });
    return this.page(resourceId, userId);
  }

  async deleteReview(
    resourceId: string,
    userId: string,
  ): Promise<CreatorMarketplaceSocialPage> {
    const resource = await this.visibleResource(resourceId);
    const key = socialKey(resource);
    const [review] = await db
      .select({ id: reviews.id })
      .from(reviews)
      .where(and(
        eq(reviews.titleId, key),
        eq(reviews.userId, userId),
      ))
      .limit(1);
    if (!review) throw new NotFoundException("내 리뷰를 찾을 수 없어요.");

    await db.transaction(async (transaction) => {
      await transaction
        .delete(reviewLikes)
        .where(eq(reviewLikes.reviewId, review.id));
      await transaction.delete(reviews).where(eq(reviews.id, review.id));
    });
    return this.page(resourceId, userId);
  }

  async toggleReviewHelpful(
    resourceId: string,
    reviewId: string,
    userId: string,
  ): Promise<CreatorMarketplaceSocialPage> {
    const resource = await this.visibleResource(resourceId);
    const key = socialKey(resource);
    const [review] = await db
      .select({ id: reviews.id, ownerId: reviews.userId })
      .from(reviews)
      .where(and(
        eq(reviews.id, reviewId),
        eq(reviews.titleId, key),
        eq(reviews.hidden, false),
      ))
      .limit(1);
    if (!review) throw new NotFoundException("리뷰를 찾을 수 없어요.");
    if (review.ownerId === userId) {
      throw new ForbiddenException(
        "자신의 리뷰에는 도움 반응을 남길 수 없어요.",
      );
    }

    await db.transaction(async (transaction) => {
      const [existing] = await transaction
        .select({ userId: reviewLikes.userId })
        .from(reviewLikes)
        .where(and(
          eq(reviewLikes.userId, userId),
          eq(reviewLikes.reviewId, reviewId),
        ))
        .limit(1);
      if (existing) {
        await transaction.delete(reviewLikes).where(and(
          eq(reviewLikes.userId, userId),
          eq(reviewLikes.reviewId, reviewId),
        ));
      } else {
        await transaction.insert(reviewLikes).values({
          userId,
          reviewId,
        }).onConflictDoNothing();
      }
    });
    return this.page(resourceId, userId);
  }
}
