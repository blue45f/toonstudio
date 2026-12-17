import { createHash, randomUUID } from "node:crypto";

import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import {
  creatorWorkCollaborators,
  creatorWorks,
  creatorWorkTeamCommentActivities,
  creatorWorkTeamCommentMessages,
  creatorWorkTeamCommentMutations,
  creatorWorkTeamCommentReads,
  creatorWorkTeamCommentThreads,
  db,
  users,
} from "../../platform/database";

import { resolveCreatorCollaborationAccess } from "./creator-collaboration.policy";

import type {
  CreatorCollaborationMembershipLike,
} from "./creator-collaboration.policy";
import type {
  StudioTeamCommentAnchor,
  StudioTeamCommentListResponse,
  StudioTeamCommentMention,
  StudioTeamCommentMessage,
  StudioTeamCommentReadAllResponse,
  StudioTeamCommentReadResponse,
  StudioTeamCommentReanchorResponse,
  StudioTeamCommentReplyResponse,
  StudioTeamCommentTarget,
  StudioTeamCommentThread,
  StudioTeamCommentTransitionResponse,
  StudioTeamCommentVisibility,
  StudioTeamCommentVisibilityResponse,
} from "./studio-team-comment.dto";

export const STUDIO_TEAM_COMMENT_REPOSITORY = Symbol("STUDIO_TEAM_COMMENT_REPOSITORY");
export const STUDIO_TEAM_COMMENT_MAX_THREADS_PER_WORK = 200;
export const STUDIO_TEAM_COMMENT_MAX_MESSAGES_PER_THREAD = 51;
export const STUDIO_TEAM_COMMENT_MAX_MESSAGES_PER_WORK = 1_000;

const COMMENT_CURSOR_VERSION = 2;
const COMMENT_CURSOR_MAX_LENGTH = 512;
const COMMENT_CURSOR_PATTERN = /^[A-Za-z0-9_-]+$/u;
const DELETED_COMMENT_USER_NAME = "탈퇴한 사용자";
const UNKNOWN_COMMENT_USER_NAME = "알 수 없는 사용자";

type StudioTeamCommentTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type StudioTeamCommentStatusFilter = "all" | "open" | "resolved";
type StudioTeamCommentActivityAction =
  | "thread_created"
  | "reply_added"
  | "resolved"
  | "reopened"
  | "reanchored"
  | "visibility_changed";
type StudioTeamCommentMutationOperation =
  | "thread_create"
  | "reply_add"
  | "thread_reanchor"
  | "thread_visibility";

export interface StudioTeamCommentAccess {
  view: boolean;
  comment: boolean;
  resolve: boolean;
  /** May move any thread. A thread author is additionally allowed by the row-level contract. */
  reanchor: boolean;
  /** 내부 댓글 열람·작성·공개 범위 변경. 거짓이면 게스트 레인(외부 댓글만)이다. */
  internal: boolean;
}

export interface ListStudioTeamCommentsInput {
  status: StudioTeamCommentStatusFilter;
  limit: number;
  messageLimit: number;
  cursor?: string;
}

export interface CreateStudioTeamCommentThreadInput {
  mutationId: string;
  anchor: StudioTeamCommentAnchor;
  body: string;
  mentions: readonly StudioTeamCommentMention[];
  visibility: StudioTeamCommentVisibility;
  target: StudioTeamCommentTarget | null;
}

export interface SetStudioTeamCommentVisibilityInput {
  mutationId: string;
  visibility: StudioTeamCommentVisibility;
  expectedActivitySequence: string;
}

export interface AddStudioTeamCommentReplyInput {
  mutationId: string;
  body: string;
  mentions: readonly StudioTeamCommentMention[];
}

export interface ReanchorStudioTeamCommentThreadInput {
  mutationId: string;
  anchor: StudioTeamCommentAnchor;
  expectedActivitySequence: string;
}

export interface StudioTeamCommentRepository {
  list(
    actorUserId: string,
    workId: string,
    input: ListStudioTeamCommentsInput
  ): Promise<StudioTeamCommentListResponse>;
  getThread(
    actorUserId: string,
    workId: string,
    threadId: string,
    messageLimit: number
  ): Promise<StudioTeamCommentThread>;
  createThread(
    actorUserId: string,
    workId: string,
    input: CreateStudioTeamCommentThreadInput
  ): Promise<StudioTeamCommentThread>;
  addReply(
    actorUserId: string,
    workId: string,
    threadId: string,
    input: AddStudioTeamCommentReplyInput
  ): Promise<StudioTeamCommentReplyResponse>;
  resolve(
    actorUserId: string,
    workId: string,
    threadId: string
  ): Promise<StudioTeamCommentTransitionResponse>;
  reopen(
    actorUserId: string,
    workId: string,
    threadId: string
  ): Promise<StudioTeamCommentTransitionResponse>;
  reanchor(
    actorUserId: string,
    workId: string,
    threadId: string,
    input: ReanchorStudioTeamCommentThreadInput
  ): Promise<StudioTeamCommentReanchorResponse>;
  setVisibility(
    actorUserId: string,
    workId: string,
    threadId: string,
    input: SetStudioTeamCommentVisibilityInput
  ): Promise<StudioTeamCommentVisibilityResponse>;
  markRead(
    actorUserId: string,
    workId: string,
    threadId: string
  ): Promise<StudioTeamCommentReadResponse>;
  markAllRead(
    actorUserId: string,
    workId: string
  ): Promise<StudioTeamCommentReadAllResponse>;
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

export class StudioTeamCommentCursorError extends Error {
  constructor() {
    super("studio_team_comment_invalid_cursor");
    this.name = "StudioTeamCommentCursorError";
  }
}

export class StudioTeamCommentQuotaError extends Error {
  constructor(readonly quota: "threads" | "thread_messages" | "work_messages") {
    super(`studio_team_comment_${quota}_quota`);
    this.name = "StudioTeamCommentQuotaError";
  }
}

interface StudioTeamCommentCursorKey {
  createdAt: Date;
  threadId: string;
}

interface StudioTeamCommentRepositoryOptions {
  now?: () => Date;
  createThreadId?: () => string;
  createMessageId?: () => string;
  createActivityId?: () => string;
}

interface StudioTeamCommentContext {
  access: StudioTeamCommentAccess;
}

interface StudioTeamCommentMutationReceipt {
  operation: string;
  requestHash: string;
  response: unknown;
}

const threadCreators = alias(users, "studio_team_comment_thread_creator");
const threadResolvers = alias(users, "studio_team_comment_thread_resolver");
const messageAuthors = alias(users, "studio_team_comment_message_author");
const workOwners = alias(users, "studio_team_comment_work_owner");

function canonicalStudioTeamCommentAnchor(anchor: StudioTeamCommentAnchor): readonly unknown[] {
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

function requireStudioTeamCommentAccess(
  access: StudioTeamCommentAccess,
  operation: keyof StudioTeamCommentAccess
): void {
  if (!access[operation]) throw new StudioTeamCommentForbiddenError(operation);
}

/**
 * 게스트 레인에서는 내부 댓글의 존재 자체를 드러내지 않는다.
 * 목록은 쿼리에서 거르고, 단건 경로는 찾지 못한 것으로 답한다.
 */
function requireStudioTeamCommentThreadVisible(
  access: StudioTeamCommentAccess,
  visibility: string
): void {
  if (visibility === "internal" && !access.internal) {
    throw new StudioTeamCommentNotFoundError("thread");
  }
}

function projectStudioTeamCommentVisibility(
  value: string
): StudioTeamCommentVisibility {
  return value === "external" ? "external" : "internal";
}

async function loadStudioTeamCommentContext(
  transaction: StudioTeamCommentTransaction,
  actorUserId: string,
  workId: string,
  lock: "share" | "update" = "share"
): Promise<StudioTeamCommentContext> {
  // Every comments operation takes this shared work/owner fence first. Collaboration role changes
  // lock the work row and account lifecycle changes update the owner row, so FOR SHARE prevents
  // either authorization source from changing midway while still allowing independent comments to
  // progress concurrently. Quota mutations upgrade this to FOR UPDATE to serialize work totals.
  const [work] = await transaction
    .select({ ownerUserId: creatorWorks.userId, ownerStatus: workOwners.status })
    .from(creatorWorks)
    .innerJoin(workOwners, eq(workOwners.id, creatorWorks.userId))
    .where(eq(creatorWorks.id, workId))
    .limit(1)
    .for(lock);
  if (!work) throw new StudioTeamCommentNotFoundError("work");

  if (work.ownerStatus !== "active") {
    return {
      access: {
        view: false, comment: false, resolve: false, reanchor: false, internal: false,
      },
    };
  }

  const [membership] = actorUserId === work.ownerUserId
    ? []
    : await transaction
        .select({
          userId: creatorWorkCollaborators.userId,
          role: creatorWorkCollaborators.role,
          status: creatorWorkCollaborators.status,
        })
        .from(creatorWorkCollaborators)
        .where(
          and(
            eq(creatorWorkCollaborators.workId, workId),
            eq(creatorWorkCollaborators.userId, actorUserId)
          )
        )
        .limit(1);
  return {
    access: resolveStudioTeamCommentAccess({
      actorUserId,
      ownerUserId: work.ownerUserId,
      membership: membership ?? null,
    }),
  };
}

async function loadActor(
  transaction: StudioTeamCommentTransaction,
  actorUserId: string
): Promise<StudioTeamCommentMessage["author"]> {
  const [actor] = await transaction
    .select({ userId: users.id, name: users.name, status: users.status })
    .from(users)
    .where(eq(users.id, actorUserId))
    .limit(1);
  if (!actor || actor.status !== "active") {
    throw new StudioTeamCommentForbiddenError("view");
  }
  return projectStudioTeamCommentUser(actor.userId, actor.name, actor.status);
}

async function appendStudioTeamCommentActivity(
  transaction: StudioTeamCommentTransaction,
  input: {
    id: string;
    workId: string;
    threadId: string;
    actorUserId: string;
    messageId: string | null;
    action: StudioTeamCommentActivityAction;
    createdAt: Date;
  }
): Promise<bigint> {
  const [activity] = await transaction
    .insert(creatorWorkTeamCommentActivities)
    .values(input)
    .returning({ sequence: creatorWorkTeamCommentActivities.sequence });
  if (!activity || typeof activity.sequence !== "bigint") {
    throw new Error("invalid Studio team comment activity sequence");
  }
  return activity.sequence;
}

async function recordStudioTeamCommentRead(
  transaction: StudioTeamCommentTransaction,
  threadId: string,
  actorUserId: string,
  sequence: bigint,
  readAt: Date
): Promise<void> {
  await transaction
    .insert(creatorWorkTeamCommentReads)
    .values({
      threadId,
      userId: actorUserId,
      lastReadActivitySequence: sequence,
      readAt,
    })
    .onConflictDoUpdate({
      target: [creatorWorkTeamCommentReads.threadId, creatorWorkTeamCommentReads.userId],
      set: {
        lastReadActivitySequence: sequence,
        readAt,
      },
    });
}

async function loadStudioTeamCommentMutationReceipt(
  transaction: StudioTeamCommentTransaction,
  workId: string,
  actorUserId: string,
  mutationId: string
): Promise<StudioTeamCommentMutationReceipt | null> {
  const [receipt] = await transaction
    .select({
      operation: creatorWorkTeamCommentMutations.operation,
      requestHash: creatorWorkTeamCommentMutations.requestHash,
      response: creatorWorkTeamCommentMutations.response,
    })
    .from(creatorWorkTeamCommentMutations)
    .where(
      and(
        eq(creatorWorkTeamCommentMutations.workId, workId),
        eq(creatorWorkTeamCommentMutations.actorUserId, actorUserId),
        eq(creatorWorkTeamCommentMutations.mutationId, mutationId)
      )
    )
    .limit(1);
  return receipt ?? null;
}

function replayStudioTeamCommentMutation<T>(
  receipt: StudioTeamCommentMutationReceipt | null,
  operation: StudioTeamCommentMutationOperation,
  requestHash: string
): T | null {
  if (!receipt) return null;
  if (receipt.operation !== operation || receipt.requestHash !== requestHash) {
    throw new StudioTeamCommentMutationConflictError();
  }
  return receipt.response as T;
}

async function recordStudioTeamCommentMutation(
  transaction: StudioTeamCommentTransaction,
  input: {
    workId: string;
    actorUserId: string;
    mutationId: string;
    operation: StudioTeamCommentMutationOperation;
    requestHash: string;
    threadId: string;
    messageId: string | null;
    response: unknown;
    createdAt: Date;
  }
): Promise<void> {
  await transaction.insert(creatorWorkTeamCommentMutations).values(input);
}

const STUDIO_TEAM_COMMENT_MAX_MENTIONS = 20;

/**
 * Projects the stored mentions JSON back into the wire shape. The column is written only from
 * DTO-validated input and guarded by a CHECK constraint, but reads stay defensive: malformed
 * entries are dropped and the list is re-capped instead of failing the whole comment list.
 * Duplicate identities collapse with the same rule the DTO enforces on write.
 */
export function projectStudioTeamCommentMentions(
  value: unknown
): StudioTeamCommentMention[] {
  if (!Array.isArray(value)) return [];
  const mentions: StudioTeamCommentMention[] = [];
  const keys = new Set<string>();
  for (const candidate of value) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const record = candidate as Record<string, unknown>;
    const userId = typeof record.userId === "string" && record.userId.length > 0
      ? record.userId
      : null;
    const name = typeof record.name === "string" ? record.name.trim() : "";
    if (!name) continue;
    const mention = { userId, name: name.slice(0, 160) };
    const key = mention.userId
      ? `id:${mention.userId}`
      : `name:${mention.name.normalize("NFKC").toLocaleLowerCase()}`;
    if (keys.has(key)) continue;
    keys.add(key);
    mentions.push(mention);
    if (mentions.length >= STUDIO_TEAM_COMMENT_MAX_MENTIONS) break;
  }
  return mentions;
}

function studioTeamCommentMessageFromRow(row: {
  id: string;
  authorUserId: string | null;
  authorName: string | null;
  authorStatus: string | null;
  body: string;
  mentions: unknown;
  createdAt: Date;
}): StudioTeamCommentMessage {
  return {
    id: row.id,
    author: projectStudioTeamCommentUser(
      row.authorUserId,
      row.authorName,
      row.authorStatus
    ),
    body: row.body,
    mentions: projectStudioTeamCommentMentions(row.mentions),
    createdAt: row.createdAt.toISOString(),
  };
}

export class DrizzleStudioTeamCommentRepository implements StudioTeamCommentRepository {
  private readonly now: () => Date;
  private readonly createThreadId: () => string;
  private readonly createMessageId: () => string;
  private readonly createActivityId: () => string;

  constructor(options: StudioTeamCommentRepositoryOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.createThreadId = options.createThreadId ?? randomUUID;
    this.createMessageId = options.createMessageId ?? randomUUID;
    this.createActivityId = options.createActivityId ?? randomUUID;
  }

  async list(
    actorUserId: string,
    workId: string,
    input: ListStudioTeamCommentsInput
  ): Promise<StudioTeamCommentListResponse> {
    return db.transaction(async (transaction) => {
      const context = await loadStudioTeamCommentContext(transaction, actorUserId, workId);
      requireStudioTeamCommentAccess(context.access, "view");
      const cursor = input.cursor ? decodeStudioTeamCommentCursor(input.cursor) : null;
      // Pagination must use immutable fields. updatedAt/lastActivitySequence move when replies or
      // resolution events arrive and can otherwise skip a thread between cursor pages.
      const sortAt = sql<Date>`date_trunc('milliseconds', ${creatorWorkTeamCommentThreads.createdAt})`;
      const afterCursor = cursor
        ? or(
            lt(sortAt, cursor.createdAt),
            and(
              eq(sortAt, cursor.createdAt),
              lt(creatorWorkTeamCommentThreads.id, cursor.threadId)
            )
          )
        : undefined;
      const threadRows = await transaction
        .select({
          id: creatorWorkTeamCommentThreads.id,
          workId: creatorWorkTeamCommentThreads.workId,
          anchor: creatorWorkTeamCommentThreads.anchor,
          status: creatorWorkTeamCommentThreads.status,
          visibility: creatorWorkTeamCommentThreads.visibility,
          target: creatorWorkTeamCommentThreads.target,
          createdByUserId: creatorWorkTeamCommentThreads.createdBy,
          createdByName: threadCreators.name,
          createdByStatus: threadCreators.status,
          resolvedByUserId: creatorWorkTeamCommentThreads.resolvedBy,
          resolvedByName: threadResolvers.name,
          resolvedByStatus: threadResolvers.status,
          resolvedAt: creatorWorkTeamCommentThreads.resolvedAt,
          latestActivitySequence: creatorWorkTeamCommentThreads.lastActivitySequence,
          lastReadActivitySequence: creatorWorkTeamCommentReads.lastReadActivitySequence,
          createdAt: creatorWorkTeamCommentThreads.createdAt,
          updatedAt: creatorWorkTeamCommentThreads.updatedAt,
          messageCount: sql<number>`(
            select count(*)::int
            from ${creatorWorkTeamCommentMessages}
            where ${creatorWorkTeamCommentMessages.threadId} = ${creatorWorkTeamCommentThreads.id}
          )`,
        })
        .from(creatorWorkTeamCommentThreads)
        .leftJoin(threadCreators, eq(threadCreators.id, creatorWorkTeamCommentThreads.createdBy))
        .leftJoin(threadResolvers, eq(threadResolvers.id, creatorWorkTeamCommentThreads.resolvedBy))
        .leftJoin(
          creatorWorkTeamCommentReads,
          and(
            eq(creatorWorkTeamCommentReads.threadId, creatorWorkTeamCommentThreads.id),
            eq(creatorWorkTeamCommentReads.userId, actorUserId)
          )
        )
        .where(
          and(
            eq(creatorWorkTeamCommentThreads.workId, workId),
            input.status === "all"
              ? undefined
              : eq(creatorWorkTeamCommentThreads.status, input.status),
            context.access.internal
              ? undefined
              : eq(creatorWorkTeamCommentThreads.visibility, "external"),
            afterCursor
          )
        )
        .orderBy(desc(sortAt), desc(creatorWorkTeamCommentThreads.id))
        .limit(input.limit + 1);

      const hasNextPage = threadRows.length > input.limit;
      const selectedRows = hasNextPage ? threadRows.slice(0, input.limit) : threadRows;
      const threadIds = selectedRows.map((thread) => thread.id);
      const messagesByThread = new Map<string, StudioTeamCommentMessage[]>();

      if (threadIds.length > 0) {
        const rankedMessages = transaction
          .select({
            id: creatorWorkTeamCommentMessages.id,
            threadId: creatorWorkTeamCommentMessages.threadId,
            authorUserId: creatorWorkTeamCommentMessages.authorUserId,
            body: creatorWorkTeamCommentMessages.body,
            mentions: creatorWorkTeamCommentMessages.mentions,
            createdAt: creatorWorkTeamCommentMessages.createdAt,
            activitySequence: creatorWorkTeamCommentActivities.sequence,
            threadRank: sql<number>`row_number() over (
              partition by ${creatorWorkTeamCommentMessages.threadId}
              order by ${creatorWorkTeamCommentActivities.sequence} desc,
                ${creatorWorkTeamCommentMessages.id} desc
            )`.as("thread_message_rank"),
          })
          .from(creatorWorkTeamCommentMessages)
          .innerJoin(
            creatorWorkTeamCommentActivities,
            and(
              eq(
                creatorWorkTeamCommentActivities.threadId,
                creatorWorkTeamCommentMessages.threadId
              ),
              eq(
                creatorWorkTeamCommentActivities.messageId,
                creatorWorkTeamCommentMessages.id
              )
            )
          )
          .where(inArray(creatorWorkTeamCommentMessages.threadId, threadIds))
          .as("ranked_studio_team_comment_message");
        const messageRows = await transaction
          .select({
            id: rankedMessages.id,
            threadId: rankedMessages.threadId,
            authorUserId: rankedMessages.authorUserId,
            authorName: messageAuthors.name,
            authorStatus: messageAuthors.status,
            body: rankedMessages.body,
            mentions: rankedMessages.mentions,
            createdAt: rankedMessages.createdAt,
            activitySequence: rankedMessages.activitySequence,
          })
          .from(rankedMessages)
          .leftJoin(messageAuthors, eq(messageAuthors.id, rankedMessages.authorUserId))
          .where(lte(rankedMessages.threadRank, input.messageLimit))
          .orderBy(
            asc(rankedMessages.threadId),
            asc(rankedMessages.activitySequence),
            asc(rankedMessages.id)
          );
        for (const row of messageRows) {
          const bucket = messagesByThread.get(row.threadId) ?? [];
          bucket.push(studioTeamCommentMessageFromRow(row));
          messagesByThread.set(row.threadId, bucket);
        }
      }

      const items: StudioTeamCommentThread[] = selectedRows.map((thread) => {
        const messages = messagesByThread.get(thread.id) ?? [];
        const messageCount = Number(thread.messageCount);
        const lastRead = thread.lastReadActivitySequence ?? BigInt(0);
        return {
          id: thread.id,
          workId: thread.workId,
          anchor: thread.anchor,
          status: thread.status as "open" | "resolved",
          visibility: projectStudioTeamCommentVisibility(thread.visibility),
          target: thread.target ?? null,
          createdBy: projectStudioTeamCommentUser(
            thread.createdByUserId,
            thread.createdByName,
            thread.createdByStatus
          ),
          resolvedBy: thread.resolvedAt
            ? projectStudioTeamCommentUser(
                thread.resolvedByUserId,
                thread.resolvedByName,
                thread.resolvedByStatus
              )
            : null,
          resolvedAt: thread.resolvedAt?.toISOString() ?? null,
          createdAt: thread.createdAt.toISOString(),
          updatedAt: thread.updatedAt.toISOString(),
          latestActivitySequence: thread.latestActivitySequence.toString(),
          unread: lastRead < thread.latestActivitySequence,
          messageCount,
          messages,
          messagesTruncated: messageCount > messages.length,
        };
      });
      const last = selectedRows.at(-1);
      return {
        workId,
        capabilities: {
          view: true,
          comment: context.access.comment,
          resolve: context.access.resolve,
          reanchor: context.access.reanchor,
          internal: context.access.internal,
        },
        items,
        nextCursor: hasNextPage && last
          ? encodeStudioTeamCommentCursor({ createdAt: last.createdAt, threadId: last.id })
          : null,
      };
    }, { isolationLevel: "repeatable read" });
  }

  async getThread(
    actorUserId: string,
    workId: string,
    threadId: string,
    messageLimit: number
  ): Promise<StudioTeamCommentThread> {
    return db.transaction(async (transaction) => {
      const context = await loadStudioTeamCommentContext(transaction, actorUserId, workId);
      requireStudioTeamCommentAccess(context.access, "view");
      const [thread] = await transaction
        .select({
          id: creatorWorkTeamCommentThreads.id,
          workId: creatorWorkTeamCommentThreads.workId,
          anchor: creatorWorkTeamCommentThreads.anchor,
          status: creatorWorkTeamCommentThreads.status,
          visibility: creatorWorkTeamCommentThreads.visibility,
          target: creatorWorkTeamCommentThreads.target,
          createdByUserId: creatorWorkTeamCommentThreads.createdBy,
          createdByName: threadCreators.name,
          createdByStatus: threadCreators.status,
          resolvedByUserId: creatorWorkTeamCommentThreads.resolvedBy,
          resolvedByName: threadResolvers.name,
          resolvedByStatus: threadResolvers.status,
          resolvedAt: creatorWorkTeamCommentThreads.resolvedAt,
          latestActivitySequence: creatorWorkTeamCommentThreads.lastActivitySequence,
          lastReadActivitySequence: creatorWorkTeamCommentReads.lastReadActivitySequence,
          createdAt: creatorWorkTeamCommentThreads.createdAt,
          updatedAt: creatorWorkTeamCommentThreads.updatedAt,
          messageCount: sql<number>`(
            select count(*)::integer
            from ${creatorWorkTeamCommentMessages}
            where ${creatorWorkTeamCommentMessages.threadId} = ${creatorWorkTeamCommentThreads.id}
          )`,
        })
        .from(creatorWorkTeamCommentThreads)
        .leftJoin(threadCreators, eq(threadCreators.id, creatorWorkTeamCommentThreads.createdBy))
        .leftJoin(threadResolvers, eq(threadResolvers.id, creatorWorkTeamCommentThreads.resolvedBy))
        .leftJoin(
          creatorWorkTeamCommentReads,
          and(
            eq(creatorWorkTeamCommentReads.threadId, creatorWorkTeamCommentThreads.id),
            eq(creatorWorkTeamCommentReads.userId, actorUserId)
          )
        )
        .where(and(
          eq(creatorWorkTeamCommentThreads.workId, workId),
          eq(creatorWorkTeamCommentThreads.id, threadId)
        ))
        .limit(1);
      if (!thread) throw new StudioTeamCommentNotFoundError("thread");
      requireStudioTeamCommentThreadVisible(context.access, thread.visibility);

      const newestMessages = await transaction
        .select({
          id: creatorWorkTeamCommentMessages.id,
          authorUserId: creatorWorkTeamCommentMessages.authorUserId,
          authorName: messageAuthors.name,
          authorStatus: messageAuthors.status,
          body: creatorWorkTeamCommentMessages.body,
          mentions: creatorWorkTeamCommentMessages.mentions,
          createdAt: creatorWorkTeamCommentMessages.createdAt,
          activitySequence: creatorWorkTeamCommentActivities.sequence,
        })
        .from(creatorWorkTeamCommentMessages)
        .innerJoin(
          creatorWorkTeamCommentActivities,
          and(
            eq(creatorWorkTeamCommentActivities.threadId, creatorWorkTeamCommentMessages.threadId),
            eq(creatorWorkTeamCommentActivities.messageId, creatorWorkTeamCommentMessages.id)
          )
        )
        .leftJoin(messageAuthors, eq(messageAuthors.id, creatorWorkTeamCommentMessages.authorUserId))
        .where(eq(creatorWorkTeamCommentMessages.threadId, threadId))
        .orderBy(
          desc(creatorWorkTeamCommentActivities.sequence),
          desc(creatorWorkTeamCommentMessages.id)
        )
        .limit(messageLimit);
      newestMessages.reverse();
      const messages = newestMessages.map(studioTeamCommentMessageFromRow);
      const messageCount = Number(thread.messageCount);
      const lastRead = thread.lastReadActivitySequence ?? BigInt(0);
      return {
        id: thread.id,
        workId: thread.workId,
        anchor: thread.anchor,
        status: thread.status as "open" | "resolved",
        visibility: projectStudioTeamCommentVisibility(thread.visibility),
        target: thread.target ?? null,
        createdBy: projectStudioTeamCommentUser(
          thread.createdByUserId,
          thread.createdByName,
          thread.createdByStatus
        ),
        resolvedBy: thread.resolvedAt
          ? projectStudioTeamCommentUser(
              thread.resolvedByUserId,
              thread.resolvedByName,
              thread.resolvedByStatus
            )
          : null,
        resolvedAt: thread.resolvedAt?.toISOString() ?? null,
        createdAt: thread.createdAt.toISOString(),
        updatedAt: thread.updatedAt.toISOString(),
        latestActivitySequence: thread.latestActivitySequence.toString(),
        unread: lastRead < thread.latestActivitySequence,
        messageCount,
        messages,
        messagesTruncated: messageCount > messages.length,
      };
    }, { isolationLevel: "repeatable read" });
  }

  async createThread(
    actorUserId: string,
    workId: string,
    input: CreateStudioTeamCommentThreadInput
  ): Promise<StudioTeamCommentThread> {
    const requestHash = hashStudioTeamCommentMutation({
      operation: "thread_create",
      anchor: input.anchor,
      body: input.body,
      mentions: input.mentions,
      visibility: input.visibility,
      target: input.target,
    });
    return db.transaction(async (transaction) => {
      const context = await loadStudioTeamCommentContext(
        transaction,
        actorUserId,
        workId,
        "update"
      );
      requireStudioTeamCommentAccess(context.access, "comment");
      if (input.visibility === "internal" && !context.access.internal) {
        throw new StudioTeamCommentForbiddenError("internal");
      }
      const replay = replayStudioTeamCommentMutation<StudioTeamCommentThread>(
        await loadStudioTeamCommentMutationReceipt(
          transaction,
          workId,
          actorUserId,
          input.mutationId
        ),
        "thread_create",
        requestHash
      );
      if (replay) return replay;
      const actor = await loadActor(transaction, actorUserId);
      const [threadUsage] = await transaction
        .select({ value: count() })
        .from(creatorWorkTeamCommentThreads)
        .where(eq(creatorWorkTeamCommentThreads.workId, workId));
      if ((threadUsage?.value ?? 0) >= STUDIO_TEAM_COMMENT_MAX_THREADS_PER_WORK) {
        throw new StudioTeamCommentQuotaError("threads");
      }
      const [workMessageUsage] = await transaction
        .select({ value: count() })
        .from(creatorWorkTeamCommentMessages)
        .innerJoin(
          creatorWorkTeamCommentThreads,
          eq(creatorWorkTeamCommentThreads.id, creatorWorkTeamCommentMessages.threadId)
        )
        .where(eq(creatorWorkTeamCommentThreads.workId, workId));
      if ((workMessageUsage?.value ?? 0) >= STUDIO_TEAM_COMMENT_MAX_MESSAGES_PER_WORK) {
        throw new StudioTeamCommentQuotaError("work_messages");
      }
      const now = this.now();
      const threadId = this.createThreadId();
      const messageId = this.createMessageId();
      await transaction.insert(creatorWorkTeamCommentThreads).values({
        id: threadId,
        workId,
        anchor: input.anchor,
        status: "open",
        visibility: input.visibility,
        target: input.target,
        createdBy: actorUserId,
        lastActivitySequence: BigInt(0),
        createdAt: now,
        updatedAt: now,
      });
      await transaction.insert(creatorWorkTeamCommentMessages).values({
        id: messageId,
        threadId,
        authorUserId: actorUserId,
        body: input.body,
        mentions: [...input.mentions],
        createdAt: now,
      });
      const sequence = await appendStudioTeamCommentActivity(transaction, {
        id: this.createActivityId(),
        workId,
        threadId,
        actorUserId,
        messageId,
        action: "thread_created",
        createdAt: now,
      });
      await transaction
        .update(creatorWorkTeamCommentThreads)
        .set({ lastActivitySequence: sequence, updatedAt: now })
        .where(eq(creatorWorkTeamCommentThreads.id, threadId));
      await recordStudioTeamCommentRead(transaction, threadId, actorUserId, sequence, now);

      const response: StudioTeamCommentThread = {
        id: threadId,
        workId,
        anchor: input.anchor,
        status: "open",
        visibility: input.visibility,
        target: input.target,
        createdBy: actor,
        resolvedBy: null,
        resolvedAt: null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        latestActivitySequence: sequence.toString(),
        unread: false,
        messageCount: 1,
        messages: [{
          id: messageId,
          author: actor,
          body: input.body,
          mentions: [...input.mentions],
          createdAt: now.toISOString(),
        }],
        messagesTruncated: false,
      };
      await recordStudioTeamCommentMutation(transaction, {
        workId,
        actorUserId,
        mutationId: input.mutationId,
        operation: "thread_create",
        requestHash,
        threadId,
        messageId,
        response,
        createdAt: now,
      });
      return response;
    });
  }

  async addReply(
    actorUserId: string,
    workId: string,
    threadId: string,
    input: AddStudioTeamCommentReplyInput
  ): Promise<StudioTeamCommentReplyResponse> {
    const requestHash = hashStudioTeamCommentMutation({
      operation: "reply_add",
      threadId,
      body: input.body,
      mentions: input.mentions,
    });
    return db.transaction(async (transaction) => {
      const context = await loadStudioTeamCommentContext(
        transaction,
        actorUserId,
        workId,
        "update"
      );
      requireStudioTeamCommentAccess(context.access, "comment");
      const replay = replayStudioTeamCommentMutation<StudioTeamCommentReplyResponse>(
        await loadStudioTeamCommentMutationReceipt(
          transaction,
          workId,
          actorUserId,
          input.mutationId
        ),
        "reply_add",
        requestHash
      );
      if (replay) return replay;
      const thread = await this.lockThread(transaction, workId, threadId);
      requireStudioTeamCommentThreadVisible(context.access, thread.visibility);
      if (thread.status === "resolved") {
        throw new StudioTeamCommentStateConflictError("resolved");
      }
      if (thread.status !== "open") throw new Error("invalid Studio team comment status");
      const [workMessageUsage] = await transaction
        .select({ value: count() })
        .from(creatorWorkTeamCommentMessages)
        .innerJoin(
          creatorWorkTeamCommentThreads,
          eq(creatorWorkTeamCommentThreads.id, creatorWorkTeamCommentMessages.threadId)
        )
        .where(eq(creatorWorkTeamCommentThreads.workId, workId));
      if ((workMessageUsage?.value ?? 0) >= STUDIO_TEAM_COMMENT_MAX_MESSAGES_PER_WORK) {
        throw new StudioTeamCommentQuotaError("work_messages");
      }
      const [messageUsage] = await transaction
        .select({ value: count() })
        .from(creatorWorkTeamCommentMessages)
        .where(eq(creatorWorkTeamCommentMessages.threadId, threadId));
      if ((messageUsage?.value ?? 0) >= STUDIO_TEAM_COMMENT_MAX_MESSAGES_PER_THREAD) {
        throw new StudioTeamCommentQuotaError("thread_messages");
      }
      const actor = await loadActor(transaction, actorUserId);
      const now = this.now();
      const messageId = this.createMessageId();
      await transaction.insert(creatorWorkTeamCommentMessages).values({
        id: messageId,
        threadId,
        authorUserId: actorUserId,
        body: input.body,
        mentions: [...input.mentions],
        createdAt: now,
      });
      const sequence = await appendStudioTeamCommentActivity(transaction, {
        id: this.createActivityId(),
        workId,
        threadId,
        actorUserId,
        messageId,
        action: "reply_added",
        createdAt: now,
      });
      await transaction
        .update(creatorWorkTeamCommentThreads)
        .set({ lastActivitySequence: sequence, updatedAt: now })
        .where(eq(creatorWorkTeamCommentThreads.id, threadId));
      await recordStudioTeamCommentRead(transaction, threadId, actorUserId, sequence, now);
      const response: StudioTeamCommentReplyResponse = {
        threadId,
        message: {
          id: messageId,
          author: actor,
          body: input.body,
          mentions: [...input.mentions],
          createdAt: now.toISOString(),
        },
        latestActivitySequence: sequence.toString(),
      };
      await recordStudioTeamCommentMutation(transaction, {
        workId,
        actorUserId,
        mutationId: input.mutationId,
        operation: "reply_add",
        requestHash,
        threadId,
        messageId,
        response,
        createdAt: now,
      });
      return response;
    });
  }

  resolve(
    actorUserId: string,
    workId: string,
    threadId: string
  ): Promise<StudioTeamCommentTransitionResponse> {
    return this.transition(actorUserId, workId, threadId, "resolved");
  }

  reopen(
    actorUserId: string,
    workId: string,
    threadId: string
  ): Promise<StudioTeamCommentTransitionResponse> {
    return this.transition(actorUserId, workId, threadId, "open");
  }

  async reanchor(
    actorUserId: string,
    workId: string,
    threadId: string,
    input: ReanchorStudioTeamCommentThreadInput
  ): Promise<StudioTeamCommentReanchorResponse> {
    const requestHash = hashStudioTeamCommentMutation({
      operation: "thread_reanchor",
      threadId,
      anchor: input.anchor,
      expectedActivitySequence: input.expectedActivitySequence,
    });
    return db.transaction(async (transaction) => {
      const context = await loadStudioTeamCommentContext(transaction, actorUserId, workId);
      requireStudioTeamCommentAccess(context.access, "view");
      const thread = await this.lockThread(transaction, workId, threadId);
      requireStudioTeamCommentThreadVisible(context.access, thread.visibility);
      if (thread.createdBy !== actorUserId && !context.access.reanchor) {
        throw new StudioTeamCommentForbiddenError("reanchor");
      }

      const replay = replayStudioTeamCommentMutation<StudioTeamCommentReanchorResponse>(
        await loadStudioTeamCommentMutationReceipt(
          transaction,
          workId,
          actorUserId,
          input.mutationId
        ),
        "thread_reanchor",
        requestHash
      );
      if (replay) return replay;

      const expectedSequence = BigInt(input.expectedActivitySequence);
      if (thread.lastActivitySequence !== expectedSequence) {
        throw new StudioTeamCommentActivityConflictError(
          input.expectedActivitySequence,
          thread.lastActivitySequence.toString()
        );
      }

      const now = this.now();
      const anchorsEqual = JSON.stringify(canonicalStudioTeamCommentAnchor(thread.anchor))
        === JSON.stringify(canonicalStudioTeamCommentAnchor(input.anchor));
      if (anchorsEqual) {
        const response: StudioTeamCommentReanchorResponse = {
          threadId,
          anchor: thread.anchor,
          updatedAt: thread.updatedAt.toISOString(),
          latestActivitySequence: thread.lastActivitySequence.toString(),
        };
        await recordStudioTeamCommentRead(
          transaction,
          threadId,
          actorUserId,
          thread.lastActivitySequence,
          now
        );
        await recordStudioTeamCommentMutation(transaction, {
          workId,
          actorUserId,
          mutationId: input.mutationId,
          operation: "thread_reanchor",
          requestHash,
          threadId,
          messageId: null,
          response,
          createdAt: now,
        });
        return response;
      }

      const sequence = await appendStudioTeamCommentActivity(transaction, {
        id: this.createActivityId(),
        workId,
        threadId,
        actorUserId,
        messageId: null,
        action: "reanchored",
        createdAt: now,
      });
      const [updated] = await transaction
        .update(creatorWorkTeamCommentThreads)
        .set({
          anchor: input.anchor,
          updatedAt: now,
          lastActivitySequence: sequence,
        })
        .where(and(
          eq(creatorWorkTeamCommentThreads.id, threadId),
          eq(creatorWorkTeamCommentThreads.workId, workId),
          eq(creatorWorkTeamCommentThreads.lastActivitySequence, expectedSequence)
        ))
        .returning({ id: creatorWorkTeamCommentThreads.id });
      if (!updated) {
        throw new StudioTeamCommentActivityConflictError(
          input.expectedActivitySequence,
          thread.lastActivitySequence.toString()
        );
      }
      await recordStudioTeamCommentRead(transaction, threadId, actorUserId, sequence, now);
      const response: StudioTeamCommentReanchorResponse = {
        threadId,
        anchor: input.anchor,
        updatedAt: now.toISOString(),
        latestActivitySequence: sequence.toString(),
      };
      await recordStudioTeamCommentMutation(transaction, {
        workId,
        actorUserId,
        mutationId: input.mutationId,
        operation: "thread_reanchor",
        requestHash,
        threadId,
        messageId: null,
        response,
        createdAt: now,
      });
      return response;
    });
  }

  async setVisibility(
    actorUserId: string,
    workId: string,
    threadId: string,
    input: SetStudioTeamCommentVisibilityInput
  ): Promise<StudioTeamCommentVisibilityResponse> {
    const requestHash = hashStudioTeamCommentMutation({
      operation: "thread_visibility",
      threadId,
      visibility: input.visibility,
      expectedActivitySequence: input.expectedActivitySequence,
    });
    return db.transaction(async (transaction) => {
      const context = await loadStudioTeamCommentContext(transaction, actorUserId, workId);
      requireStudioTeamCommentAccess(context.access, "view");
      const thread = await this.lockThread(transaction, workId, threadId);
      requireStudioTeamCommentThreadVisible(context.access, thread.visibility);
      // 공개 범위 변경은 내부 댓글을 다룰 수 있는 편집 권한자만 한다.
      if (!context.access.internal) {
        throw new StudioTeamCommentForbiddenError("internal");
      }
      const replay = replayStudioTeamCommentMutation<StudioTeamCommentVisibilityResponse>(
        await loadStudioTeamCommentMutationReceipt(
          transaction,
          workId,
          actorUserId,
          input.mutationId
        ),
        "thread_visibility",
        requestHash
      );
      if (replay) return replay;
      const expectedSequence = BigInt(input.expectedActivitySequence);
      if (thread.lastActivitySequence !== expectedSequence) {
        throw new StudioTeamCommentActivityConflictError(
          input.expectedActivitySequence,
          thread.lastActivitySequence.toString()
        );
      }
      const now = this.now();
      if (projectStudioTeamCommentVisibility(thread.visibility) === input.visibility) {
        const response: StudioTeamCommentVisibilityResponse = {
          threadId,
          visibility: input.visibility,
          updatedAt: thread.updatedAt.toISOString(),
          latestActivitySequence: thread.lastActivitySequence.toString(),
        };
        await recordStudioTeamCommentMutation(transaction, {
          workId,
          actorUserId,
          mutationId: input.mutationId,
          operation: "thread_visibility",
          requestHash,
          threadId,
          messageId: null,
          response,
          createdAt: now,
        });
        return response;
      }
      const sequence = await appendStudioTeamCommentActivity(transaction, {
        id: this.createActivityId(),
        workId,
        threadId,
        actorUserId,
        messageId: null,
        action: "visibility_changed",
        createdAt: now,
      });
      const [updated] = await transaction
        .update(creatorWorkTeamCommentThreads)
        .set({
          visibility: input.visibility,
          updatedAt: now,
          lastActivitySequence: sequence,
        })
        .where(and(
          eq(creatorWorkTeamCommentThreads.id, threadId),
          eq(creatorWorkTeamCommentThreads.workId, workId),
          eq(creatorWorkTeamCommentThreads.lastActivitySequence, expectedSequence)
        ))
        .returning({ id: creatorWorkTeamCommentThreads.id });
      if (!updated) {
        throw new StudioTeamCommentActivityConflictError(
          input.expectedActivitySequence,
          thread.lastActivitySequence.toString()
        );
      }
      await recordStudioTeamCommentRead(transaction, threadId, actorUserId, sequence, now);
      const response: StudioTeamCommentVisibilityResponse = {
        threadId,
        visibility: input.visibility,
        updatedAt: now.toISOString(),
        latestActivitySequence: sequence.toString(),
      };
      await recordStudioTeamCommentMutation(transaction, {
        workId,
        actorUserId,
        mutationId: input.mutationId,
        operation: "thread_visibility",
        requestHash,
        threadId,
        messageId: null,
        response,
        createdAt: now,
      });
      return response;
    });
  }

  async markRead(
    actorUserId: string,
    workId: string,
    threadId: string
  ): Promise<StudioTeamCommentReadResponse> {
    return db.transaction(async (transaction) => {
      const context = await loadStudioTeamCommentContext(transaction, actorUserId, workId);
      requireStudioTeamCommentAccess(context.access, "view");
      const thread = await this.lockThread(transaction, workId, threadId);
      requireStudioTeamCommentThreadVisible(context.access, thread.visibility);
      const readAt = this.now();
      await recordStudioTeamCommentRead(
        transaction,
        threadId,
        actorUserId,
        thread.lastActivitySequence,
        readAt
      );
      return {
        threadId,
        lastReadActivitySequence: thread.lastActivitySequence.toString(),
        readAt: readAt.toISOString(),
      };
    });
  }

  async markAllRead(
    actorUserId: string,
    workId: string
  ): Promise<StudioTeamCommentReadAllResponse> {
    return db.transaction(async (transaction) => {
      const context = await loadStudioTeamCommentContext(transaction, actorUserId, workId);
      requireStudioTeamCommentAccess(context.access, "view");

      // Work mutations take the same work row first, and state transitions take one of these
      // thread rows next. A deterministic lock order gives this bulk receipt one stable snapshot
      // without introducing a bulk/bulk deadlock when several collaborators acknowledge at once.
      const threads = await transaction
        .select({
          threadId: creatorWorkTeamCommentThreads.id,
          latestActivitySequence: creatorWorkTeamCommentThreads.lastActivitySequence,
        })
        .from(creatorWorkTeamCommentThreads)
        .where(and(
          eq(creatorWorkTeamCommentThreads.workId, workId),
          context.access.internal
            ? undefined
            : eq(creatorWorkTeamCommentThreads.visibility, "external")
        ))
        .orderBy(asc(creatorWorkTeamCommentThreads.id))
        .for("update");
      const readAt = this.now();

      if (threads.length > 0) {
        await transaction
          .insert(creatorWorkTeamCommentReads)
          .values(threads.map((thread) => ({
            threadId: thread.threadId,
            userId: actorUserId,
            lastReadActivitySequence: thread.latestActivitySequence,
            readAt,
          })))
          .onConflictDoUpdate({
            target: [
              creatorWorkTeamCommentReads.threadId,
              creatorWorkTeamCommentReads.userId,
            ],
            set: {
              // Never move a read frontier or its observation time backwards, even if a receipt
              // created by another request already won this user's conflict row.
              lastReadActivitySequence: sql`greatest(
                ${creatorWorkTeamCommentReads.lastReadActivitySequence},
                excluded."lastReadActivitySequence"
              )`,
              readAt: sql`greatest(
                ${creatorWorkTeamCommentReads.readAt},
                excluded."readAt"
              )`,
            },
          });
      }

      return {
        workId,
        readCount: threads.length,
        readAt: readAt.toISOString(),
      };
    });
  }

  private async transition(
    actorUserId: string,
    workId: string,
    threadId: string,
    targetStatus: "open" | "resolved"
  ): Promise<StudioTeamCommentTransitionResponse> {
    return db.transaction(async (transaction) => {
      const context = await loadStudioTeamCommentContext(transaction, actorUserId, workId);
      requireStudioTeamCommentAccess(context.access, "resolve");
      const thread = await this.lockThread(transaction, workId, threadId);
      if (thread.status !== "open" && thread.status !== "resolved") {
        throw new Error("invalid Studio team comment status");
      }
      const now = this.now();
      if (thread.status === targetStatus) {
        await recordStudioTeamCommentRead(
          transaction,
          threadId,
          actorUserId,
          thread.lastActivitySequence,
          now
        );
        return this.transitionProjection(transaction, thread);
      }

      const resolvedBy = targetStatus === "resolved" ? actorUserId : null;
      const resolvedAt = targetStatus === "resolved" ? now : null;
      await transaction
        .update(creatorWorkTeamCommentThreads)
        .set({
          status: targetStatus,
          resolvedBy,
          resolvedAt,
          updatedAt: now,
        })
        .where(eq(creatorWorkTeamCommentThreads.id, threadId));
      const sequence = await appendStudioTeamCommentActivity(transaction, {
        id: this.createActivityId(),
        workId,
        threadId,
        actorUserId,
        messageId: null,
        action: targetStatus === "resolved" ? "resolved" : "reopened",
        createdAt: now,
      });
      await transaction
        .update(creatorWorkTeamCommentThreads)
        .set({ lastActivitySequence: sequence })
        .where(eq(creatorWorkTeamCommentThreads.id, threadId));
      await recordStudioTeamCommentRead(transaction, threadId, actorUserId, sequence, now);
      return {
        threadId,
        status: targetStatus,
        resolvedBy: targetStatus === "resolved"
          ? await loadActor(transaction, actorUserId)
          : null,
        resolvedAt: resolvedAt?.toISOString() ?? null,
        updatedAt: now.toISOString(),
        latestActivitySequence: sequence.toString(),
      };
    });
  }

  private async transitionProjection(
    transaction: StudioTeamCommentTransaction,
    thread: {
      id: string;
      status: string;
      resolvedBy: string | null;
      resolvedAt: Date | null;
      updatedAt: Date;
      lastActivitySequence: bigint;
    }
  ): Promise<StudioTeamCommentTransitionResponse> {
    let resolver: StudioTeamCommentTransitionResponse["resolvedBy"] = null;
    if (thread.resolvedAt) {
      const [user] = thread.resolvedBy
        ? await transaction
            .select({ userId: users.id, name: users.name, status: users.status })
            .from(users)
            .where(eq(users.id, thread.resolvedBy))
            .limit(1)
        : [];
      resolver = projectStudioTeamCommentUser(
        user?.userId ?? null,
        user?.name ?? null,
        user?.status ?? null
      );
    }
    return {
      threadId: thread.id,
      status: thread.status as "open" | "resolved",
      resolvedBy: resolver,
      resolvedAt: thread.resolvedAt?.toISOString() ?? null,
      updatedAt: thread.updatedAt.toISOString(),
      latestActivitySequence: thread.lastActivitySequence.toString(),
    };
  }

  private async lockThread(
    transaction: StudioTeamCommentTransaction,
    workId: string,
    threadId: string
  ): Promise<{
    id: string;
    anchor: StudioTeamCommentAnchor;
    createdBy: string | null;
    status: string;
    visibility: string;
    resolvedBy: string | null;
    resolvedAt: Date | null;
    updatedAt: Date;
    lastActivitySequence: bigint;
  }> {
    const [thread] = await transaction
      .select({
        id: creatorWorkTeamCommentThreads.id,
        anchor: creatorWorkTeamCommentThreads.anchor,
        createdBy: creatorWorkTeamCommentThreads.createdBy,
        status: creatorWorkTeamCommentThreads.status,
        visibility: creatorWorkTeamCommentThreads.visibility,
        resolvedBy: creatorWorkTeamCommentThreads.resolvedBy,
        resolvedAt: creatorWorkTeamCommentThreads.resolvedAt,
        updatedAt: creatorWorkTeamCommentThreads.updatedAt,
        lastActivitySequence: creatorWorkTeamCommentThreads.lastActivitySequence,
      })
      .from(creatorWorkTeamCommentThreads)
      .where(
        and(
          eq(creatorWorkTeamCommentThreads.workId, workId),
          eq(creatorWorkTeamCommentThreads.id, threadId)
        )
      )
      .limit(1)
      .for("update");
    if (!thread) throw new StudioTeamCommentNotFoundError("thread");
    return thread;
  }
}

export const studioTeamCommentRepositoryProvider = {
  provide: STUDIO_TEAM_COMMENT_REPOSITORY,
  useFactory: (): StudioTeamCommentRepository => new DrizzleStudioTeamCommentRepository(),
};
