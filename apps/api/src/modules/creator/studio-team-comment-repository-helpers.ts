/**
 * 팀 댓글 리포지토리의 순수 도우미: 멱등 해시, 접근 판정, 커서, 사용자 투영.
 * DB 접근은 studio-team-comment.repository.ts에 남긴다.
 */
import { createHash } from "node:crypto";

import { resolveCreatorCollaborationAccess } from "./creator-collaboration.policy";
import type { CreatorCollaborationMembershipLike } from "./creator-collaboration.policy";
import type {
  StudioTeamCommentAnchor,
  StudioTeamCommentMention,
  StudioTeamCommentMessage,
  StudioTeamCommentTarget,
  StudioTeamCommentVisibility,
} from "./studio-team-comment.dto";

const COMMENT_CURSOR_VERSION = 2;
const COMMENT_CURSOR_MAX_LENGTH = 512;
const COMMENT_CURSOR_PATTERN = /^[A-Za-z0-9_-]+$/u;
const DELETED_COMMENT_USER_NAME = "탈퇴한 사용자";
const UNKNOWN_COMMENT_USER_NAME = "알 수 없는 사용자";

export interface StudioTeamCommentAccess {
  view: boolean;
  comment: boolean;
  resolve: boolean;
  /** May move any thread. A thread author is additionally allowed by the row-level contract. */
  reanchor: boolean;
  /** 내부 댓글 열람·작성·공개 범위 변경. 거짓이면 게스트 레인(외부 댓글만)이다. */
  internal: boolean;
}

export interface StudioTeamCommentCursorKey {
  createdAt: Date;
  threadId: string;
}

export class StudioTeamCommentCursorError extends Error {
  constructor() {
    super("Studio team comment cursor is invalid");
    this.name = "StudioTeamCommentCursorError";
  }
}

export function canonicalStudioTeamCommentAnchor(anchor: StudioTeamCommentAnchor): readonly unknown[] {
  if (anchor.type === "page") return ["page", anchor.pageId];
  if (anchor.type === "frame") return ["frame", anchor.pageId, anchor.frameId];
  if (anchor.type === "element") return ["element", anchor.pageId, anchor.frameId ?? null, anchor.elementId];
  if (anchor.type === "region") return ["region", anchor.pageId, anchor.x, anchor.y, anchor.width, anchor.height];
  return ["point", anchor.pageId, anchor.x, anchor.y];
}

function canonicalStudioTeamCommentMentions(
  mentions: readonly StudioTeamCommentMention[]
): readonly (readonly [string | null, string])[] {
  return mentions.map((mention) => [mention.userId, mention.name] as const);
}

export function hashStudioTeamCommentMutation(
  input:
    | {
        operation: "thread_create";
        anchor: StudioTeamCommentAnchor;
        body: string;
        mentions: readonly StudioTeamCommentMention[];
        visibility?: StudioTeamCommentVisibility;
        target?: StudioTeamCommentTarget | null;
      }
    | {
        operation: "reply_add";
        threadId: string;
        body: string;
        mentions: readonly StudioTeamCommentMention[];
      }
    | {
        operation: "thread_reanchor";
        threadId: string;
        anchor: StudioTeamCommentAnchor;
        expectedActivitySequence: string;
      }
    | {
        operation: "thread_visibility";
        threadId: string;
        visibility: StudioTeamCommentVisibility;
        expectedActivitySequence: string;
      }
): string {
  // Mentions join the canonical form only when present: receipts recorded before mentions
  // existed hashed the bare (operation, anchor, body) triple, and a retry that straddles the
  // deploy must still replay instead of surfacing as a payload conflict. A mention-bearing
  // payload appends a fourth element, which can never collide with the legacy triple because
  // the first three elements would have to be identical — i.e. the same payload plus mentions,
  // which is exactly the difference the hash has to catch.
  const canonical = input.operation === "thread_create"
    ? [
        input.operation,
        canonicalStudioTeamCommentAnchor(input.anchor),
        input.body,
        ...(input.mentions.length > 0
          ? [canonicalStudioTeamCommentMentions(input.mentions)]
          : []),
        // 기본값(내부·대상 없음)은 옛 영수증 해시와 같게 유지하고,
        // 달라질 때만 덧붙여 같은 mutationId의 다른 내용을 구분한다.
        ...((input.visibility ?? "internal") !== "internal" || input.target
          ? [[
              input.visibility ?? "internal",
              input.target
                ? [
                    input.target.versionId ?? null,
                    input.target.episodeId ?? null,
                    input.target.cutId ?? null,
                  ]
                : null,
            ]]
          : []),
      ]
    : input.operation === "reply_add"
      ? [
          input.operation,
          input.threadId,
          input.body,
          ...(input.mentions.length > 0
            ? [canonicalStudioTeamCommentMentions(input.mentions)]
            : []),
        ]
      : input.operation === "thread_reanchor"
        ? [
            input.operation,
            input.threadId,
            canonicalStudioTeamCommentAnchor(input.anchor),
            input.expectedActivitySequence,
          ]
        : [
            input.operation,
            input.threadId,
            input.visibility,
            input.expectedActivitySequence,
          ];
  return createHash("sha256").update(JSON.stringify(canonical), "utf8").digest("hex");
}

export function resolveStudioTeamCommentAccess(input: {
  actorUserId: string;
  ownerUserId: string;
  membership?: CreatorCollaborationMembershipLike | null;
}): StudioTeamCommentAccess {
  const access = resolveCreatorCollaborationAccess(input);
  return {
    view: access.view,
    comment: access.comment,
    // Resolving changes team review state. Keep commenter-only members able to discuss, while
    // owner/admin/editor retain the final review-decision capability through the existing edit bit.
    resolve: access.edit,
    reanchor: access.edit,
    // 내부 댓글은 편집 권한자(소유자·관리자·편집자)만 본다.
    // 댓글·열람 역할은 게스트 레인으로 외부 댓글만 본다.
    internal: access.edit,
  };
}

export function encodeStudioTeamCommentCursor(key: StudioTeamCommentCursorKey): string {
  return Buffer.from(JSON.stringify({
    v: COMMENT_CURSOR_VERSION,
    c: key.createdAt.toISOString(),
    i: key.threadId,
  }), "utf8").toString("base64url");
}

export function decodeStudioTeamCommentCursor(value: string): StudioTeamCommentCursorKey {
  if (
    value.length < 1 ||
    value.length > COMMENT_CURSOR_MAX_LENGTH ||
    !COMMENT_CURSOR_PATTERN.test(value)
  ) {
    throw new StudioTeamCommentCursorError();
  }
  try {
    const bytes = Buffer.from(value, "base64url");
    if (bytes.toString("base64url") !== value) throw new Error("non-canonical cursor");
    const parsed: unknown = JSON.parse(bytes.toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("invalid cursor object");
    }
    const record = parsed as Record<string, unknown>;
    if (
      Object.keys(record).length !== 3 ||
      record.v !== COMMENT_CURSOR_VERSION ||
      typeof record.c !== "string" ||
      typeof record.i !== "string" ||
      record.i.length < 1 ||
      record.i.length > 160
    ) {
      throw new Error("invalid cursor fields");
    }
    const createdAt = new Date(record.c);
    if (!Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== record.c) {
      throw new Error("invalid cursor timestamp");
    }
    return { createdAt, threadId: record.i };
  } catch (error) {
    if (error instanceof StudioTeamCommentCursorError) throw error;
    throw new StudioTeamCommentCursorError();
  }
}

function safeCommentUserName(name: string | null, userId: string | null): string {
  const normalized = name?.trim();
  if (normalized) return normalized.slice(0, 160);
  if (userId) return userId.slice(0, 160);
  return DELETED_COMMENT_USER_NAME;
}

export function projectStudioTeamCommentUser(
  userId: string | null,
  name: string | null,
  status: string | null
): StudioTeamCommentMessage["author"] {
  if (status === "deleted") {
    return { userId: null, name: DELETED_COMMENT_USER_NAME };
  }
  if (userId === null || (status !== "active" && status !== "suspended")) {
    return { userId: null, name: UNKNOWN_COMMENT_USER_NAME };
  }
  return {
    userId,
    name: safeCommentUserName(name, userId),
  };
}

export class StudioTeamCommentNotFoundError extends Error {
  constructor(readonly target: "work" | "thread") {
    super(`studio_team_comment_${target}_not_found`);
    this.name = "StudioTeamCommentNotFoundError";
  }
}

export class StudioTeamCommentForbiddenError extends Error {
  constructor(
    readonly operation: "view" | "comment" | "resolve" | "reanchor" | "internal"
  ) {
    super(`studio_team_comment_${operation}_forbidden`);
    this.name = "StudioTeamCommentForbiddenError";
  }
}

export class StudioTeamCommentActivityConflictError extends Error {
  constructor(
    readonly expectedActivitySequence: string,
    readonly currentActivitySequence: string
  ) {
    super("studio_team_comment_activity_sequence_conflict");
    this.name = "StudioTeamCommentActivityConflictError";
  }
}

export class StudioTeamCommentStateConflictError extends Error {
  constructor(readonly state: "resolved") {
    super(`studio_team_comment_${state}_conflict`);
    this.name = "StudioTeamCommentStateConflictError";
  }
}

export class StudioTeamCommentMutationConflictError extends Error {
  constructor() {
    super("studio_team_comment_mutation_payload_conflict");
    this.name = "StudioTeamCommentMutationConflictError";
  }
}


export class StudioTeamCommentQuotaError extends Error {
  constructor(readonly quota: "threads" | "thread_messages" | "work_messages") {
    super(`studio_team_comment_${quota}_quota`);
    this.name = "StudioTeamCommentQuotaError";
  }
}
