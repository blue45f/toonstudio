import { BadRequestException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { FanCafePost } from "@toonstudio/contracts/types";

import { db, fanPosts, users } from "../../platform/database";
import type { ValidatedFanPostInput } from "../../server/community";
import { CommunityAttachmentAccess } from "./community-attachment-access";
import { CommunityAttachmentRepository } from "./community-attachment.repository";

/** 첨부 검증·결합이 실패하면 글을 남기지 않는다. 기존 무첨부 게시 경로는 그대로 유지한다. */
export async function createCommunityPost(userId: string, input: ValidatedFanPostInput): Promise<FanCafePost> {
  const id = crypto.randomUUID();
  const values = { id, userId, scope: input.scope, targetId: input.targetId, targetLabel: input.targetLabel,
    kind: input.kind, title: input.title, text: input.text, tags: input.tags, images: input.images };
  const ids = input.attachmentIds ?? [];
  if (ids.length) {
    if (input.scope !== "cafe") throw new BadRequestException("파일은 그룹 보드에 첨부할 수 있어요.");
    const access = new CommunityAttachmentAccess();
    const scope = await access.posting(input.targetId, userId);
    await db.transaction(async (transaction) => {
      await transaction.insert(fanPosts).values(values);
      await new CommunityAttachmentRepository().bind(transaction, scope, userId, id, ids);
      // 파일의 잠금을 기다리는 동안 변경된 쓰기 권한도 게시 전에 확인한다.
      const current = await access.posting(input.targetId, userId);
      if (current.cafeId !== scope.cafeId) throw new BadRequestException("게시할 그룹이 변경됐어요.");
    });
  } else await db.insert(fanPosts).values(values);
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return { id, scope: input.scope, targetId: input.targetId, targetLabel: input.targetLabel,
    kind: input.kind, title: input.title, text: input.text, tags: input.tags, images: input.images,
    author: { id: userId, name: user?.name ?? "익명", avatar: user?.avatar ?? "#7c5cfc" },
    createdAt: new Date().toISOString(), replyCount: 0 };
}
