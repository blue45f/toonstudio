import { NotFoundException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";

import { db, fanPostReplies, fanPosts, reviews } from "../../platform/database";
import { communityMemberVisibilityCondition } from "./community-member-visibility";

export async function requireVisibleCommunityPost(postId: string, viewerId?: string | null): Promise<void> {
  const [post] = await db.select({ id: fanPosts.id }).from(fanPosts).where(and(
    eq(fanPosts.id, postId), eq(fanPosts.hidden, false),
    communityMemberVisibilityCondition(fanPosts.userId, viewerId),
  )).limit(1);
  if (!post) throw new NotFoundException("토론 글을 찾을 수 없어요.");
}

export async function requireVisibleCommunityReview(reviewId: string, viewerId?: string | null): Promise<void> {
  const [review] = await db.select({ id: reviews.id }).from(reviews).where(and(
    eq(reviews.id, reviewId), eq(reviews.hidden, false),
    communityMemberVisibilityCondition(reviews.userId, viewerId),
  )).limit(1);
  if (!review) throw new NotFoundException("리뷰를 찾을 수 없어요.");
}

/** 삭제·보상 회수는 작성자별 표시 여부와 무관하게 모든 댓글을 포함한다. */
export async function listAllCommunityPostReplyIds(postId: string): Promise<string[]> {
  const rows = await db.select({ id: fanPostReplies.id }).from(fanPostReplies).where(eq(fanPostReplies.postId, postId));
  return rows.map((row) => row.id);
}
