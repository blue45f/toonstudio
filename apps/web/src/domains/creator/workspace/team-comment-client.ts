import { z } from "zod";

import {
  STUDIO_COMMENTS_MAX_MENTIONS,
  StudioCommentActorSchema,
  StudioCommentAnchorSchema,
  StudioCommentReplySchema,
  StudioCommentThreadSchema,
  StudioCommentsDocumentSchema,
  type StudioCommentActor,
  type StudioCommentAnchor,
  type StudioCommentReply,
  type StudioCommentTarget,
  type StudioCommentThread,
  type StudioCommentVisibility,
  type StudioCommentsDocument,
} from "../review/comments";

import {
  StudioTeamCommentInputError,
  StudioTeamCommentResponseContractError,
  type StudioTeamCommentErrorCode,
} from "../status-i18n/studio-team-comment-error";

import { api, toApiError } from "@/platform/api";
import {
  MAX_MESSAGE_LIMIT,
  MAX_COMPLETE_SNAPSHOT_THREADS,
  MAX_COMPLETE_SNAPSHOT_MESSAGES,
  COMPLETE_SNAPSHOT_PAGE_SIZE,
  MAX_COMPLETE_SNAPSHOT_PAGES,
  StudioTeamCommentWorkIdSchema,
  StudioTeamCommentOpaqueIdSchema,
  StudioTeamCommentUserSchema,
  StudioTeamCommentMessageSchema,
  StudioTeamCommentThreadSchema,
  StudioTeamCommentCapabilitiesSchema,
  ListStudioTeamCommentsResponseSchema,
  AddStudioTeamCommentReplyResponseSchema,
  TransitionStudioTeamCommentResponseSchema,
  ReanchorStudioTeamCommentResponseSchema,
  ReadStudioTeamCommentResponseSchema,
  ReadAllStudioTeamCommentsResponseSchema,
  ListStudioTeamCommentsOptionsSchema,
  GetStudioTeamCommentThreadOptionsSchema,
  CreateStudioTeamCommentThreadInputSchema,
  SetStudioTeamCommentVisibilityInputSchema,
  StudioTeamCommentVisibilityResponseSchema,
  AddStudioTeamCommentReplyInputSchema,
  ReanchorStudioTeamCommentThreadInputSchema,
} from "./team-comment-client-schemas";

export {
  StudioTeamCommentInputError,
  StudioTeamCommentResponseContractError,
  type StudioTeamCommentErrorCode,
} from "../status-i18n/studio-team-comment-error";

const TEAM_COMMENTS_BASE = "/creator/works";

export type StudioTeamCommentAnchor = StudioCommentAnchor;
export type StudioTeamCommentUser = z.infer<typeof StudioTeamCommentUserSchema>;
export type StudioTeamCommentMessage = z.infer<typeof StudioTeamCommentMessageSchema>;
export type StudioTeamCommentThread = z.infer<typeof StudioTeamCommentThreadSchema>;
export type StudioTeamCommentCapabilities = z.infer<
  typeof StudioTeamCommentCapabilitiesSchema
>;
export type StudioTeamCommentListResponse = z.infer<
  typeof ListStudioTeamCommentsResponseSchema
>;
export type StudioTeamCommentReplyResponse = z.infer<
  typeof AddStudioTeamCommentReplyResponseSchema
>;
export type StudioTeamCommentTransitionResponse = z.infer<
  typeof TransitionStudioTeamCommentResponseSchema
>;
export type StudioTeamCommentReanchorResponse = z.infer<
  typeof ReanchorStudioTeamCommentResponseSchema
>;
export type StudioTeamCommentReadResponse = z.infer<
  typeof ReadStudioTeamCommentResponseSchema
>;
export type StudioTeamCommentReadAllResponse = z.infer<
  typeof ReadAllStudioTeamCommentsResponseSchema
>;
export type StudioTeamCommentListOptions = z.input<
  typeof ListStudioTeamCommentsOptionsSchema
>;
export type StudioTeamCommentThreadOptions = z.input<
  typeof GetStudioTeamCommentThreadOptionsSchema
>;
export interface StudioTeamCommentCompleteSnapshot {
  workId: string;
  capabilities: StudioTeamCommentCapabilities;
  items: StudioTeamCommentThread[];
  nextCursor: null;
}
export type CreateStudioTeamCommentThreadInput = Omit<
  z.input<typeof CreateStudioTeamCommentThreadInputSchema>,
  "mentions"
> & {
  // Callers hand over plan-owned mention lists, which are readonly by design.
  mentions?: readonly StudioCommentActor[];
};
export type AddStudioTeamCommentReplyInput = Omit<
  z.input<typeof AddStudioTeamCommentReplyInputSchema>,
  "mentions"
> & {
  mentions?: readonly StudioCommentActor[];
};
export type ReanchorStudioTeamCommentThreadInput = z.input<
  typeof ReanchorStudioTeamCommentThreadInputSchema
>;
export type SetStudioTeamCommentVisibilityInput = z.input<
  typeof SetStudioTeamCommentVisibilityInputSchema
>;
export type StudioTeamCommentVisibilityResponse = z.infer<
  typeof StudioTeamCommentVisibilityResponseSchema
>;
export type { StudioCommentTarget, StudioCommentVisibility };

export function createStudioTeamCommentMutationId(): string {
  const generated = globalThis.crypto?.randomUUID?.();
  if (!generated) throw new StudioTeamCommentInputError("mutationIdUnavailable");
  return generated;
}

export function isStudioTeamCommentResponseContractError(
  error: unknown
): error is StudioTeamCommentResponseContractError {
  return error instanceof StudioTeamCommentResponseContractError;
}

function parseInput<T>(schema: z.ZodType<T>, value: unknown, code: StudioTeamCommentErrorCode): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new StudioTeamCommentInputError(code);
  return parsed.data;
}

function parseResponse<T>(schema: z.ZodType<T>, value: unknown, code: StudioTeamCommentErrorCode): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new StudioTeamCommentResponseContractError(code);
  return parsed.data;
}

function commentCollectionPath(workId: string): string {
  return `${TEAM_COMMENTS_BASE}/${encodeURIComponent(workId)}/team/comments`;
}

function commentThreadPath(workId: string, threadId: string): string {
  return `${commentCollectionPath(workId)}/${encodeURIComponent(threadId)}`;
}

function canonicalWorkId(value: string): string {
  return parseInput(StudioTeamCommentWorkIdSchema, value, "invalidWorkId");
}

function canonicalThreadId(value: string): string {
  return parseInput(StudioTeamCommentOpaqueIdSchema, value, "invalidThreadId");
}

async function requestStudioTeamComment<T>({
  run,
  schema,
  validateScope,
  fallback,
  contractCode,
  signal,
}: {
  run: () => Promise<unknown>;
  schema: z.ZodType<T>;
  validateScope?: (response: T) => boolean;
  fallback: string;
  contractCode: StudioTeamCommentErrorCode;
  signal?: AbortSignal;
}): Promise<T> {
  let payload: unknown;
  try {
    payload = await run();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw await toApiError(error, fallback);
  }
  const response = parseResponse(schema, payload, contractCode);
  if (validateScope && !validateScope(response)) {
    throw new StudioTeamCommentResponseContractError("contractScopeMismatch");
  }
  return response;
}

export async function listStudioTeamComments(
  workIdValue: string,
  options: StudioTeamCommentListOptions = {},
  signal?: AbortSignal
): Promise<StudioTeamCommentListResponse> {
  const workId = canonicalWorkId(workIdValue);
  const query = parseInput(ListStudioTeamCommentsOptionsSchema, options, "invalidListOptions");
  const response = await requestStudioTeamComment({
    run: () =>
      api.get<unknown>(commentCollectionPath(workId), {
        params: {
          status: query.status,
          limit: query.limit,
          messageLimit: query.messageLimit,
          cursor: query.cursor,
        },
        signal,
      }),
    schema: ListStudioTeamCommentsResponseSchema,
    validateScope: (response) => response.workId === workId,
    fallback: "팀 댓글을 불러오지 못했어요.",
    contractCode: "contractListResponse",
    signal,
  });
  if (
    response.items.length > query.limit
    || response.items.some((thread) => thread.messages.length > query.messageLimit)
  ) {
    throw new StudioTeamCommentResponseContractError("contractPageRangeExceeded");
  }
  return response;
}

export async function getStudioTeamCommentThread(
  workIdValue: string,
  threadIdValue: string,
  optionsValue: StudioTeamCommentThreadOptions = {},
  signal?: AbortSignal
): Promise<StudioTeamCommentThread> {
  const workId = canonicalWorkId(workIdValue);
  const threadId = canonicalThreadId(threadIdValue);
  const options = parseInput(GetStudioTeamCommentThreadOptionsSchema, optionsValue, "invalidThreadOptions");
  const response = await requestStudioTeamComment({
    run: () => api.get<unknown>(commentThreadPath(workId, threadId), {
      params: { messageLimit: options.messageLimit },
      signal,
    }),
    schema: StudioTeamCommentThreadSchema,
    validateScope: (thread) => thread.workId === workId && thread.id === threadId,
    fallback: "팀 댓글을 불러오지 못했어요.",
    contractCode: "contractThreadResponse",
    signal,
  });
  if (response.messages.length > options.messageLimit) {
    throw new StudioTeamCommentResponseContractError("contractMessageRangeExceeded");
  }
  return response;
}

/**
 * Reads every bounded team-comment page with full per-thread history.
 *
 * The server's aggregate response guard permits 9 × 51 messages per request. Its opaque cursor is
 * based on immutable thread creation fields; after accumulation we restore latest-activity order.
 * Cursor cycles, changing capabilities, duplicate IDs, truncation, and quota overflow fail closed.
 */
export async function listAllStudioTeamComments(
  workIdValue: string,
  signal?: AbortSignal
): Promise<StudioTeamCommentCompleteSnapshot> {
  const workId = canonicalWorkId(workIdValue);
  const items: StudioTeamCommentThread[] = [];
  const threadIds = new Set<string>();
  const cursors = new Set<string>();
  let messageCount = 0;
  let cursor: string | undefined;
  let capabilities: StudioTeamCommentCapabilities | null = null;
  let complete = false;

  for (let pageIndex = 0; pageIndex < MAX_COMPLETE_SNAPSHOT_PAGES; pageIndex += 1) {
    if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
    const page = await listStudioTeamComments(workId, {
      status: "all",
      limit: COMPLETE_SNAPSHOT_PAGE_SIZE,
      messageLimit: MAX_MESSAGE_LIMIT,
      ...(cursor ? { cursor } : {}),
    }, signal);
    if (
      capabilities
      && (capabilities.comment !== page.capabilities.comment
        || capabilities.resolve !== page.capabilities.resolve
        || (capabilities.reanchor ?? false) !== (page.capabilities.reanchor ?? false)
        || (capabilities.internal ?? false) !== (page.capabilities.internal ?? false))
    ) {
      throw new StudioTeamCommentResponseContractError("contractCapabilitiesChanged");
    }
    capabilities = page.capabilities;
    for (const thread of page.items) {
      if (thread.messagesTruncated || thread.messageCount !== thread.messages.length) {
        throw new StudioTeamCommentResponseContractError("contractIncompleteHistory");
      }
      if (threadIds.has(thread.id)) {
        throw new StudioTeamCommentResponseContractError("contractDuplicateThread");
      }
      threadIds.add(thread.id);
      items.push(thread);
      messageCount += thread.messageCount;
      if (items.length > MAX_COMPLETE_SNAPSHOT_THREADS) {
        throw new StudioTeamCommentResponseContractError("contractSnapshotThreadLimit");
      }
      if (messageCount > MAX_COMPLETE_SNAPSHOT_MESSAGES) {
        throw new StudioTeamCommentResponseContractError("contractSnapshotMessageLimit");
      }
    }
    if (page.nextCursor === null) {
      complete = true;
      break;
    }
    if (cursors.has(page.nextCursor)) {
      throw new StudioTeamCommentResponseContractError("contractCursorCycle");
    }
    cursors.add(page.nextCursor);
    cursor = page.nextCursor;
  }

  if (!capabilities || !complete) {
    throw new StudioTeamCommentResponseContractError("contractSnapshotIncomplete");
  }
  items.sort((left, right) =>
    Date.parse(right.updatedAt) - Date.parse(left.updatedAt)
    || right.id.localeCompare(left.id)
  );
  return { workId, capabilities, items, nextCursor: null };
}

export async function createStudioTeamCommentThread(
  workIdValue: string,
  inputValue: CreateStudioTeamCommentThreadInput,
  signal?: AbortSignal
): Promise<StudioTeamCommentThread> {
  const workId = canonicalWorkId(workIdValue);
  const input = parseInput(CreateStudioTeamCommentThreadInputSchema, inputValue, "invalidCreateInput");
  const mutationId = input.mutationId ?? createStudioTeamCommentMutationId();
  const mentions = input.mentions
    ? studioCommentActorsToTeamCommentMentions(input.mentions)
    : [];
  const request = {
    anchor: input.anchor,
    body: input.body,
    visibility: input.visibility ?? "internal",
    target: input.target ?? null,
    // Sent only when non-empty: an older API still rejects unknown body fields, and an absent
    // field already means "no mentions" in the server contract.
    ...(mentions.length > 0 ? { mentions } : {}),
  };
  return requestStudioTeamComment({
    run: () => api.post<unknown>(commentCollectionPath(workId), request, {
      signal,
      headers: { "Idempotency-Key": mutationId },
    }),
    schema: StudioTeamCommentThreadSchema,
    validateScope: (response) => response.workId === workId,
    fallback: "팀 댓글을 등록하지 못했어요.",
    contractCode: "contractCreateResponse",
    signal,
  });
}

export async function addStudioTeamCommentReply(
  workIdValue: string,
  threadIdValue: string,
  inputValue: AddStudioTeamCommentReplyInput,
  signal?: AbortSignal
): Promise<StudioTeamCommentReplyResponse> {
  const workId = canonicalWorkId(workIdValue);
  const threadId = canonicalThreadId(threadIdValue);
  const input = parseInput(AddStudioTeamCommentReplyInputSchema, inputValue, "invalidReplyInput");
  const mutationId = input.mutationId ?? createStudioTeamCommentMutationId();
  const mentions = input.mentions
    ? studioCommentActorsToTeamCommentMentions(input.mentions)
    : [];
  const request = {
    body: input.body,
    ...(mentions.length > 0 ? { mentions } : {}),
  };
  return requestStudioTeamComment({
    run: () =>
      api.post<unknown>(`${commentThreadPath(workId, threadId)}/replies`, request, {
        signal,
        headers: { "Idempotency-Key": mutationId },
      }),
    schema: AddStudioTeamCommentReplyResponseSchema,
    validateScope: (response) => response.threadId === threadId,
    fallback: "팀 댓글에 답글을 등록하지 못했어요.",
    contractCode: "contractReplyResponse",
    signal,
  });
}

export async function reanchorStudioTeamCommentThread(
  workIdValue: string,
  threadIdValue: string,
  inputValue: ReanchorStudioTeamCommentThreadInput,
  signal?: AbortSignal
): Promise<StudioTeamCommentReanchorResponse> {
  const workId = canonicalWorkId(workIdValue);
  const threadId = canonicalThreadId(threadIdValue);
  const input = parseInput(ReanchorStudioTeamCommentThreadInputSchema, inputValue, "invalidReanchorInput");
  const mutationId = input.mutationId ?? createStudioTeamCommentMutationId();
  return requestStudioTeamComment({
    run: () => api.post<unknown>(`${commentThreadPath(workId, threadId)}/reanchor`, {
      anchor: input.anchor,
      expectedActivitySequence: input.expectedActivitySequence,
    }, {
      signal,
      headers: { "Idempotency-Key": mutationId },
    }),
    schema: ReanchorStudioTeamCommentResponseSchema,
    validateScope: (response) => response.threadId === threadId,
    fallback: "팀 댓글 위치를 바꾸지 못했어요.",
    contractCode: "contractReanchorResponse",
    signal,
  });
}

export async function setStudioTeamCommentVisibility(
  workIdValue: string,
  threadIdValue: string,
  inputValue: SetStudioTeamCommentVisibilityInput,
  signal?: AbortSignal
): Promise<StudioTeamCommentVisibilityResponse> {
  const workId = canonicalWorkId(workIdValue);
  const threadId = canonicalThreadId(threadIdValue);
  const input = parseInput(
    SetStudioTeamCommentVisibilityInputSchema,
    inputValue,
    "invalidCreateInput"
  );
  const mutationId = input.mutationId ?? createStudioTeamCommentMutationId();
  return requestStudioTeamComment({
    run: () => api.post<unknown>(`${commentThreadPath(workId, threadId)}/visibility`, {
      visibility: input.visibility,
      expectedActivitySequence: input.expectedActivitySequence,
    }, {
      signal,
      headers: { "Idempotency-Key": mutationId },
    }),
    schema: StudioTeamCommentVisibilityResponseSchema,
    validateScope: (response) =>
      response.threadId === threadId && response.visibility === input.visibility,
    fallback: "팀 댓글 공개 범위를 바꾸지 못했어요.",
    contractCode: "contractTransitionResponse",
    signal,
  });
}

async function transitionStudioTeamCommentThread(
  workIdValue: string,
  threadIdValue: string,
  action: "resolve" | "reopen",
  signal?: AbortSignal
): Promise<StudioTeamCommentTransitionResponse> {
  const workId = canonicalWorkId(workIdValue);
  const threadId = canonicalThreadId(threadIdValue);
  const expectedStatus = action === "resolve" ? "resolved" : "open";
  return requestStudioTeamComment({
    run: () =>
      api.post<unknown>(`${commentThreadPath(workId, threadId)}/${action}`, undefined, {
        signal,
      }),
    schema: TransitionStudioTeamCommentResponseSchema,
    validateScope: (response) =>
      response.threadId === threadId && response.status === expectedStatus,
    fallback: action === "resolve"
      ? "팀 댓글을 해결 처리하지 못했어요."
      : "팀 댓글을 다시 열지 못했어요.",
    contractCode: "contractTransitionResponse",
    signal,
  });
}

export async function resolveStudioTeamCommentThread(
  workId: string,
  threadId: string,
  signal?: AbortSignal
): Promise<StudioTeamCommentTransitionResponse> {
  return transitionStudioTeamCommentThread(workId, threadId, "resolve", signal);
}

export async function reopenStudioTeamCommentThread(
  workId: string,
  threadId: string,
  signal?: AbortSignal
): Promise<StudioTeamCommentTransitionResponse> {
  return transitionStudioTeamCommentThread(workId, threadId, "reopen", signal);
}

export async function markStudioTeamCommentRead(
  workIdValue: string,
  threadIdValue: string,
  signal?: AbortSignal
): Promise<StudioTeamCommentReadResponse> {
  const workId = canonicalWorkId(workIdValue);
  const threadId = canonicalThreadId(threadIdValue);
  return requestStudioTeamComment({
    run: () =>
      api.post<unknown>(`${commentThreadPath(workId, threadId)}/read`, undefined, { signal }),
    schema: ReadStudioTeamCommentResponseSchema,
    validateScope: (response) => response.threadId === threadId,
    fallback: "팀 댓글 읽음 상태를 저장하지 못했어요.",
    contractCode: "contractReadResponse",
    signal,
  });
}

export async function markAllStudioTeamCommentsRead(
  workIdValue: string,
  signal?: AbortSignal
): Promise<StudioTeamCommentReadAllResponse> {
  const workId = canonicalWorkId(workIdValue);
  return requestStudioTeamComment({
    run: () =>
      api.post<unknown>(`${commentCollectionPath(workId)}/read`, undefined, { signal }),
    schema: ReadAllStudioTeamCommentsResponseSchema,
    validateScope: (response) => response.workId === workId,
    fallback: "팀 댓글을 모두 읽음으로 처리하지 못했어요.",
    contractCode: "contractReadAllResponse",
    signal,
  });
}

/** Server and local v1 use the same semantic anchor union; no lossy coordinate guess is allowed. */
export function studioCommentAnchorToTeamCommentAnchor(
  value: unknown
): StudioTeamCommentAnchor | null {
  const parsed = StudioCommentAnchorSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Server and local v1 use the same semantic anchor union; no lossy coordinate guess is allowed. */
export function teamCommentAnchorToStudioCommentAnchor(
  value: unknown
): StudioCommentAnchor | null {
  const parsed = StudioCommentAnchorSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function studioTeamCommentUserToLocalActor(
  actor: StudioTeamCommentUser
): StudioCommentActor | null {
  const candidate = actor.userId
    ? { id: actor.userId, displayName: actor.name }
    : { displayName: actor.name };
  const parsed = StudioCommentActorSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/**
 * Converts local mention actors into the wire user shape. Duplicate identities collapse with
 * the local rule (account id first, otherwise the normalized display name) — the same rule the
 * server contract enforces — so a request built from local state is never rejected for a
 * duplicate the local model itself would have collapsed.
 */
export function studioCommentActorsToTeamCommentMentions(
  actors: readonly StudioCommentActor[]
): StudioTeamCommentUser[] {
  const mentions: StudioTeamCommentUser[] = [];
  const keys = new Set<string>();
  for (const actor of actors) {
    const key = actor.id
      ? `id:${actor.id}`
      : `name:${actor.displayName.normalize("NFKC").toLocaleLowerCase()}`;
    if (keys.has(key)) continue;
    keys.add(key);
    mentions.push({ userId: actor.id ?? null, name: actor.displayName });
    if (mentions.length >= STUDIO_COMMENTS_MAX_MENTIONS) break;
  }
  return mentions;
}

/** Returns null when any mention cannot be represented locally, like the author mapping. */
function studioTeamCommentMentionsToLocalActors(
  mentions: readonly StudioTeamCommentUser[]
): StudioCommentActor[] | null {
  const actors: StudioCommentActor[] = [];
  for (const mention of mentions) {
    const actor = studioTeamCommentUserToLocalActor(mention);
    if (!actor) return null;
    actors.push(actor);
  }
  return actors;
}

export function studioTeamCommentMessageToLocalReply(
  message: StudioTeamCommentMessage
): StudioCommentReply | null {
  const author = studioTeamCommentUserToLocalActor(message.author);
  if (!author) return null;
  const mentions = studioTeamCommentMentionsToLocalActors(message.mentions);
  if (!mentions) return null;
  const timestamp = canonicalLocalTimestamp(message.createdAt);
  const parsed = StudioCommentReplySchema.safeParse({
    id: message.id,
    author,
    body: message.body,
    mentions,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  return parsed.success ? parsed.data : null;
}

function canonicalLocalTimestamp(value: string): string {
  return new Date(value).toISOString();
}

/**
 * Projects a fully loaded server thread into the local persisted v1 shape.
 *
 * The local model cannot represent a truncated message history, unread frontier, activity
 * sequence, or server capabilities. Returning null instead of guessing prevents a partial remote
 * response from silently replacing durable local comments.
 */
export function studioTeamCommentThreadToLocalThread(
  thread: StudioTeamCommentThread
): StudioCommentThread | null {
  if (
    thread.messagesTruncated ||
    thread.messageCount !== thread.messages.length ||
    thread.messages.length === 0
  ) {
    return null;
  }
  const anchor = teamCommentAnchorToStudioCommentAnchor(thread.anchor);
  const firstMessage = thread.messages[0];
  const author = studioTeamCommentUserToLocalActor(firstMessage.author);
  if (!anchor || !author) return null;
  const mentions = studioTeamCommentMentionsToLocalActors(firstMessage.mentions);
  if (!mentions) return null;

  const replies: StudioCommentReply[] = [];
  for (const message of thread.messages.slice(1)) {
    const reply = studioTeamCommentMessageToLocalReply(message);
    if (!reply) return null;
    replies.push(reply);
  }

  const resolvedBy = thread.resolvedBy
    ? studioTeamCommentUserToLocalActor(thread.resolvedBy)
    : undefined;
  if (thread.status === "resolved" && !resolvedBy) return null;
  const candidate = {
    id: thread.id,
    anchor,
    author,
    body: firstMessage.body,
    mentions,
    createdAt: canonicalLocalTimestamp(thread.createdAt),
    updatedAt: canonicalLocalTimestamp(thread.updatedAt),
    replies,
    visibility: thread.visibility,
    ...(thread.target ? { target: thread.target } : {}),
    resolved: thread.status === "resolved",
    ...(thread.resolvedAt
      ? { resolvedAt: canonicalLocalTimestamp(thread.resolvedAt) }
      : {}),
    ...(resolvedBy ? { resolvedBy } : {}),
  };
  const parsed = StudioCommentThreadSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export interface StudioTeamCommentLocalProjectionOptions {
  /** True only after listing status=all through every cursor with untruncated message histories. */
  unfilteredSnapshotComplete: boolean;
}

/** Returns null unless replacing a local document would preserve the complete remote history. */
export function studioTeamCommentsToLocalDocument(
  response: StudioTeamCommentListResponse | StudioTeamCommentCompleteSnapshot,
  options: StudioTeamCommentLocalProjectionOptions
): StudioCommentsDocument | null {
  if (!options.unfilteredSnapshotComplete || response.nextCursor !== null) return null;
  const threads: StudioCommentThread[] = [];
  for (const remoteThread of response.items) {
    const thread = studioTeamCommentThreadToLocalThread(remoteThread);
    if (!thread) return null;
    threads.push(thread);
  }
  const parsed = StudioCommentsDocumentSchema.safeParse({ version: 1, threads });
  return parsed.success ? parsed.data : null;
}

/**
 * Keeps the existing canonical local v1 object by identity unless a complete server projection is
 * proven safe. This is the integration point for rolling deployments and offline/local projects.
 */
export function studioTeamCommentsOrLocalFallback(
  localDocument: StudioCommentsDocument,
  response: StudioTeamCommentListResponse | StudioTeamCommentCompleteSnapshot,
  options: StudioTeamCommentLocalProjectionOptions
): StudioCommentsDocument {
  if (!StudioCommentsDocumentSchema.safeParse(localDocument).success) {
    throw new StudioTeamCommentInputError("invalidLocalDocument");
  }
  return studioTeamCommentsToLocalDocument(response, options) ?? localDocument;
}
