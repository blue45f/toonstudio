import { Injectable, NotFoundException } from "@nestjs/common";

import type { CommunityAttachmentRow } from "../../platform/database/schema/community-attachments.schema";
import { assertCafePostAccess, assertCommunityPostingAccess, getGovernedCafeBySlug } from "./community-governance";
import { requireVisibleCommunityPost } from "./community-member-access";
import type { CommunityAttachmentScope } from "./community-attachment-policy";

@Injectable()
export class CommunityAttachmentAccess {
  async posting(slug: string, userId: string): Promise<CommunityAttachmentScope> {
    const cafe = await assertCommunityPostingAccess(slug, userId);
    return { cafeId: cafe.id, targetSlug: cafe.slug };
  }

  async reading(row: CommunityAttachmentRow, viewerId: string | null): Promise<void> {
    if (!row.postId || row.postKey !== row.postId) throw new NotFoundException({ code: "community_attachment_not_found" });
    await assertCafePostAccess(row.postId, viewerId);
    await requireVisibleCommunityPost(row.postId, viewerId);
    const cafe = await getGovernedCafeBySlug(row.targetSlug, viewerId);
    if (!cafe || !cafe.viewerCanViewContent || cafe.id !== row.cafeId || cafe.id !== row.cafeKey) {
      throw new NotFoundException({ code: "community_attachment_not_found" });
    }
  }
}
