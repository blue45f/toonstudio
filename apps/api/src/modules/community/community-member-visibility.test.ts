import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { fanPosts } from "../../platform/database/schema/community.schema";
import { communityMemberVisibilityCondition } from "./community-member-visibility";
import { buildReplyTree, countReplyTree, maskDeletedReply } from "./community-reply-tree";

describe("community member visibility", () => {
  it("keeps public anonymous reads separate from personal account blocks", () => {
    expect(communityMemberVisibilityCondition(fanPosts.userId, null)).toBeUndefined();
    expect(communityMemberVisibilityCondition(fanPosts.userId)).toBeUndefined();
  });

  it("binds an actor as SQL parameters and checks the existing relation in both directions", () => {
    const actor = "actor' OR true --";
    const condition = communityMemberVisibilityCondition(fanPosts.userId, actor);
    if (!condition) throw new Error("missing authenticated visibility condition");
    const query = new PgDialect().sqlToQuery(condition);
    expect(query.sql).toContain('"member_message_block"');
    expect(query.sql).toContain('"fan_post"."userId"');
    expect(query.sql).not.toContain(actor);
    expect(query.params).toEqual([actor, actor]);
  });

  it("retains visible descendants when a blocked parent was excluded and counts only visible nodes", () => {
    const replies = buildReplyTree([
      { id: "child", parentId: "excluded", text: "visible", author: { id: "reader", name: "독자", avatar: "#fff" }, createdAt: 1 },
      { id: "grandchild", parentId: "child", text: "also visible", author: { id: "other", name: "다른 독자", avatar: "#000" }, createdAt: 2 },
    ]);
    expect(replies).toHaveLength(1);
    expect(replies[0]?.id).toBe("child");
    expect(countReplyTree(replies)).toBe(2);
    expect(maskDeletedReply(replies[0]!, true)).toMatchObject({ deleted: true, text: "", author: { name: "삭제됨" } });
    expect(maskDeletedReply(replies[0]!, true).author.id).toBeUndefined();
  });
});
