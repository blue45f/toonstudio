import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CreateStudioTeamCommentThreadSchema,
  SetStudioTeamCommentVisibilitySchema,
} from "./studio-team-comment.dto";
import {
  hashStudioTeamCommentMutation,
  resolveStudioTeamCommentAccess,
} from "./studio-team-comment.repository";

describe("팀 댓글 공개 범위와 대상", () => {
  it("생성 기본값은 내부·대상 없음이고 대상은 하나 이상 있어야 한다", () => {
    const base = {
      anchor: { type: "page" as const, pageId: "page-1" },
      body: "검수",
    };
    expect(CreateStudioTeamCommentThreadSchema.parse(base)).toMatchObject({
      visibility: "internal",
      target: null,
    });
    expect(CreateStudioTeamCommentThreadSchema.parse({
      ...base,
      visibility: "external",
      target: { versionId: "rev-7", cutId: "cut-3" },
    })).toMatchObject({
      visibility: "external",
      target: { versionId: "rev-7", cutId: "cut-3" },
    });
    expect(CreateStudioTeamCommentThreadSchema.safeParse({
      ...base,
      target: {},
    }).success).toBe(false);
    expect(CreateStudioTeamCommentThreadSchema.safeParse({
      ...base,
      visibility: "public",
    }).success).toBe(false);
  });

  it("내부 댓글은 편집 권한자만 다루고 게스트 레인은 외부만 본다", () => {
    const access = (role: string) => resolveStudioTeamCommentAccess({
      actorUserId: "actor",
      ownerUserId: "owner",
      membership: { userId: "actor", role, status: "active" },
    });
    expect(access("editor").internal).toBe(true);
    expect(access("admin").internal).toBe(true);
    expect(access("commenter")).toMatchObject({ comment: true, internal: false });
    expect(access("viewer")).toMatchObject({ view: true, internal: false });
  });

  it("공개 범위·대상이 다르면 멱등 해시가 달라지고 기본값은 옛 해시와 같다", () => {
    const anchor = { type: "page" as const, pageId: "page-1" };
    const legacy = hashStudioTeamCommentMutation({
      operation: "thread_create", anchor, body: "검수", mentions: [],
    });
    const explicitDefault = hashStudioTeamCommentMutation({
      operation: "thread_create", anchor, body: "검수", mentions: [],
      visibility: "internal", target: null,
    });
    const external = hashStudioTeamCommentMutation({
      operation: "thread_create", anchor, body: "검수", mentions: [],
      visibility: "external", target: { cutId: "cut-3" },
    });
    expect(explicitDefault).toBe(legacy);
    expect(external).not.toBe(legacy);
  });

  it("공개 범위 변경은 활동 순서를 요구한다", () => {
    expect(SetStudioTeamCommentVisibilitySchema.safeParse({
      visibility: "external",
    }).success).toBe(false);
    expect(SetStudioTeamCommentVisibilitySchema.parse({
      visibility: "external",
      expectedActivitySequence: "3",
    })).toMatchObject({ visibility: "external" });
  });

  it("마이그레이션 0169는 추가형이고 기존 스레드를 내부로 둔다", () => {
    const sql = readFileSync(
      new URL(
        "../../platform/database/migrations/0169_studio_team_comment_visibility_target.sql",
        import.meta.url
      ),
      "utf8"
    );
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS \"visibility\"");
    expect(sql).toContain("DEFAULT 'internal'");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS \"target\"");
    expect(sql).not.toMatch(/DROP TABLE|DROP COLUMN|DELETE FROM/iu);
  });
});
