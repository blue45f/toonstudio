import { z } from "zod";

import {
  BodySchema,
  canonicalStudioCommentAnchorKey,
  IdSchema,
  isRecord,
  STUDIO_COMMENTS_MAX_BODY_LENGTH,
  STUDIO_COMMENTS_MAX_DISPLAY_NAME_LENGTH,
  STUDIO_COMMENTS_MAX_ID_LENGTH,
  STUDIO_COMMENTS_MAX_MENTIONS,
  STUDIO_COMMENTS_MAX_REPLIES_PER_THREAD,
  STUDIO_COMMENTS_MAX_THREADS,
  STUDIO_COMMENTS_MAX_TOTAL_MESSAGES,
  STUDIO_COMMENTS_VERSION,
  StudioCommentActorSchema,
  StudioCommentAnchorSchema,
  TimestampSchema,
  type StudioCommentActor,
  type StudioCommentAnchor,
} from "../contracts/studio-comments-primitives";
import { StudioCommentError, type StudioCommentActorLabelCode } from "../status-i18n/studio-comments-error";

export { StudioCommentError, type StudioCommentActorLabelCode, type StudioCommentErrorCode } from "../status-i18n/studio-comments-error";
/**
 * Local-first editorial comment threads for Studio documents.
 *
 * This module deliberately models persisted document state only. It does not imply realtime
 * collaboration, remote delivery, account lookup, or server-side authorization.
 */

// 한도 상수·메시지 ID·작성자/앵커 스키마는 contracts/studio-comments-primitives 가 소유한다. 기존 소비자가
// 계속 이 경로에서 가져오도록 공개 이름을 그대로 다시 내보낸다.
export {
  canonicalStudioCommentAnchorKey,
  createStudioCommentMessageId,
  STUDIO_COMMENTS_MAX_BODY_LENGTH,
  STUDIO_COMMENTS_MAX_DISPLAY_NAME_LENGTH,
  STUDIO_COMMENTS_MAX_ID_LENGTH,
  STUDIO_COMMENTS_MAX_MENTIONS,
  STUDIO_COMMENTS_MAX_REPLIES_PER_THREAD,
  STUDIO_COMMENTS_MAX_THREADS,
  STUDIO_COMMENTS_MAX_TOTAL_MESSAGES,
  STUDIO_COMMENTS_VERSION,
  studioCommentMutationReceiptOwnsDraft,
  StudioCommentActorSchema,
  StudioCommentAnchorSchema,
  type StudioCommentActor,
  type StudioCommentAnchor,
} from "../contracts/studio-comments-primitives";

/** 피드백 3요소 패킷(설명+영역+레퍼런스)의 레퍼런스 첨부 상한 — 스레드당 최대 4개. */
export const STUDIO_COMMENTS_MAX_REFERENCES_PER_THREAD = 4;
export const STUDIO_COMMENTS_MAX_REFERENCE_LABEL_LENGTH = 120;
export const STUDIO_COMMENTS_MAX_REFERENCE_URL_LENGTH = 2_048;

/**
 * 레퍼런스 첨부 출처. url=직접 링크, upload=업로드 이미지, reference-board=회차/개인
 * 레퍼런스 보드 항목, compare-pool=비교 검수 풀 항목. 보드·풀 출처는 sourceId로
 * 원본 항목과 연결돼 비교 검수 핀에서도 같은 레퍼런스를 따라갈 수 있다.
 */
export const StudioCommentReferenceSourceKindSchema = z.enum([
  "url",
  "upload",
  "reference-board",
  "compare-pool",
]);

export type StudioCommentReferenceSourceKind = z.infer<
  typeof StudioCommentReferenceSourceKindSchema
>;

/**
 * 피드백 레퍼런스 첨부 1건 — "어떻게 바꿔야 하는지"를 보여 주는 기준 이미지.
 * We-toon 실증(Ko et al., UIST '22): 텍스트 모호함과 부적절한 레퍼런스가 수정
 * 왕복 반복의 주원인이므로, 레퍼런스는 본문과 분리된 구조화 필드로 저장한다.
 */
export const StudioCommentReferenceSchema = z
  .object({
    id: IdSchema,
    label: z
      .string()
      .trim()
      .min(1)
      .max(STUDIO_COMMENTS_MAX_REFERENCE_LABEL_LENGTH),
    sourceKind: StudioCommentReferenceSourceKindSchema,
    sourceId: IdSchema.optional(),
    imageUrl: z
      .string()
      .trim()
      .min(1)
      .max(STUDIO_COMMENTS_MAX_REFERENCE_URL_LENGTH)
      .optional(),
  })
  .strict()
  .superRefine((reference, context) => {
    if (
      (reference.sourceKind === "reference-board" ||
        reference.sourceKind === "compare-pool") &&
      !reference.sourceId
    ) {
      context.addIssue({
        code: "custom",
        message: "board and compare-pool references require sourceId",
        path: ["sourceId"],
      });
    }
    if (
      (reference.sourceKind === "url" || reference.sourceKind === "upload") &&
      !reference.imageUrl
    ) {
      context.addIssue({
        code: "custom",
        message: "url and upload references require imageUrl",
        path: ["imageUrl"],
      });
    }
  });

export type StudioCommentReference = z.infer<typeof StudioCommentReferenceSchema>;

const CommentMessageShape = {
  id: IdSchema,
  author: StudioCommentActorSchema,
  body: BodySchema,
  mentions: z.array(StudioCommentActorSchema).max(STUDIO_COMMENTS_MAX_MENTIONS),
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
} as const;

function actorKey(actor: StudioCommentActor): string {
  return actor.id
    ? `id:${actor.id}`
    : `name:${actor.displayName.normalize("NFKC").toLocaleLowerCase()}`;
}

function validateMessageFields(
  message: {
    mentions: StudioCommentActor[];
    createdAt: string;
    updatedAt: string;
  },
  context: z.RefinementCtx
): void {
  if (Date.parse(message.updatedAt) < Date.parse(message.createdAt)) {
    context.addIssue({
      code: "custom",
      message: "updatedAt must not precede createdAt",
      path: ["updatedAt"],
    });
  }

  const mentionKeys = new Set<string>();
  for (let index = 0; index < message.mentions.length; index += 1) {
    const key = actorKey(message.mentions[index]);
    if (mentionKeys.has(key)) {
      context.addIssue({
        code: "custom",
        message: "duplicate mention",
        path: ["mentions", index],
      });
      continue;
    }
    mentionKeys.add(key);
  }
}

export const StudioCommentReplySchema = z
  .object(CommentMessageShape)
  .strict()
  .superRefine(validateMessageFields);

export type StudioCommentReply = z.infer<typeof StudioCommentReplySchema>;

/**
 * 핀 그리기 주석 — 말 대신 그림으로 가리키는 획 묶음.
 * 좌표는 앵커 이미지의 정규화 좌표(0..1)이며, 핀 본문과 함께 저장돼
 * "어디를 어떻게"를 한 번에 보여 준다. 획이 없으면 필드 자체를 두지 않는다.
 */
export const StudioCommentDrawingStrokeSchema = z
  .object({
    points: z
      .array(
        z
          .object({
            x: z.number().finite().min(0).max(1),
            y: z.number().finite().min(0).max(1),
          })
          .strict(),
      )
      .min(1),
    color: z.string().min(1).max(64),
    width: z.number().finite().positive(),
  })
  .strict();

export const StudioCommentDrawingSchema = z
  .object({
    strokes: z.array(StudioCommentDrawingStrokeSchema).min(1),
  })
  .strict();

export type StudioCommentDrawing = z.infer<typeof StudioCommentDrawingSchema>;

export const StudioCommentThreadSchema = z
  .object({
    ...CommentMessageShape,
    anchor: StudioCommentAnchorSchema,
    replies: z.array(StudioCommentReplySchema).max(STUDIO_COMMENTS_MAX_REPLIES_PER_THREAD),
    resolved: z.boolean(),
    resolvedAt: TimestampSchema.optional(),
    resolvedBy: StudioCommentActorSchema.optional(),
    assignee: StudioCommentActorSchema.optional(),
    references: z
      .array(StudioCommentReferenceSchema)
      .max(STUDIO_COMMENTS_MAX_REFERENCES_PER_THREAD)
      .optional(),
    drawing: StudioCommentDrawingSchema.optional(),
  })
  .strict()
  .superRefine((thread, context) => {
    validateMessageFields(thread, context);
    const referenceIds = new Set<string>();
    for (let index = 0; index < (thread.references?.length ?? 0); index += 1) {
      const referenceId = thread.references?.[index]?.id;
      if (!referenceId) continue;
      if (referenceIds.has(referenceId)) {
        context.addIssue({
          code: "custom",
          message: "duplicate reference id",
          path: ["references", index, "id"],
        });
      }
      referenceIds.add(referenceId);
    }
    if (thread.resolved && !thread.resolvedAt) {
      context.addIssue({
        code: "custom",
        message: "resolved threads require resolvedAt",
        path: ["resolvedAt"],
      });
    }
    if (!thread.resolved && (thread.resolvedAt || thread.resolvedBy)) {
      context.addIssue({
        code: "custom",
        message: "open threads cannot keep resolution metadata",
        path: ["resolved"],
      });
    }
    const latestActivity = Math.max(
      Date.parse(thread.createdAt),
      ...thread.replies.map((reply) => Date.parse(reply.updatedAt)),
      ...(thread.resolvedAt ? [Date.parse(thread.resolvedAt)] : [])
    );
    if (Date.parse(thread.updatedAt) < latestActivity) {
      context.addIssue({
        code: "custom",
        message: "thread updatedAt must include reply and resolution activity",
        path: ["updatedAt"],
      });
    }
  });

export type StudioCommentThread = z.infer<typeof StudioCommentThreadSchema>;

export const StudioCommentsDocumentSchema = z
  .object({
    version: z.literal(STUDIO_COMMENTS_VERSION),
    threads: z.array(StudioCommentThreadSchema).max(STUDIO_COMMENTS_MAX_THREADS),
  })
  .strict()
  .superRefine((document, context) => {
    const messageIds = new Set<string>();
    let messageCount = 0;
    for (let threadIndex = 0; threadIndex < document.threads.length; threadIndex += 1) {
      const thread = document.threads[threadIndex];
      const messages: ReadonlyArray<{ id: string }> = [thread, ...thread.replies];
      for (let messageIndex = 0; messageIndex < messages.length; messageIndex += 1) {
        const message = messages[messageIndex];
        messageCount += 1;
        if (messageIds.has(message.id)) {
          context.addIssue({
            code: "custom",
            message: "comment and reply IDs must be globally unique",
            path: ["threads", threadIndex, ...(messageIndex ? ["replies", messageIndex - 1] : []), "id"],
          });
        }
        messageIds.add(message.id);
      }
    }
    if (messageCount > STUDIO_COMMENTS_MAX_TOTAL_MESSAGES) {
      context.addIssue({
        code: "too_big",
        origin: "array",
        maximum: STUDIO_COMMENTS_MAX_TOTAL_MESSAGES,
        inclusive: true,
        message: `A Studio comment document supports at most ${STUDIO_COMMENTS_MAX_TOTAL_MESSAGES} messages`,
        path: ["threads"],
      });
    }
  });

export type StudioCommentsDocument = z.infer<typeof StudioCommentsDocumentSchema>;

export interface StudioCommentThreadInput {
  id: string;
  anchor: StudioCommentAnchor;
  author: StudioCommentActor;
  body: string;
  mentions?: readonly StudioCommentActor[];
  /** 피드백 3요소 패킷의 레퍼런스 첨부. 없거나 비어 있으면 필드 자체를 저장하지 않는다. */
  references?: readonly StudioCommentReference[];
  /** 핀 그리기 주석. 없으면 필드 자체를 저장하지 않는다. */
  drawing?: StudioCommentDrawing;
}

export interface StudioCommentReplyInput {
  id: string;
  author: StudioCommentActor;
  body: string;
  mentions?: readonly StudioCommentActor[];
}

export interface StudioCommentMessagePatch {
  body?: string;
  mentions?: readonly StudioCommentActor[];
}

const MESSAGE_PATCH_KEYS = new Set(["body", "mentions"]);

function normalizeText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function normalizeId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return id && id.length <= STUDIO_COMMENTS_MAX_ID_LENGTH ? id : null;
}

function normalizeTimestamp(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 80 || !Number.isFinite(Date.parse(value))) {
    return null;
  }
  try {
    return new Date(value).toISOString();
  } catch {
    return null;
  }
}

function firstValue(record: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

function normalizeActor(value: unknown, stripMentionPrefix = false): StudioCommentActor | null {
  if (typeof value === "string") {
    const candidate = stripMentionPrefix ? value.trim().replace(/^@/u, "") : value;
    const displayName = normalizeText(candidate, STUDIO_COMMENTS_MAX_DISPLAY_NAME_LENGTH);
    return displayName ? { displayName } : null;
  }
  if (!isRecord(value)) return null;

  const rawDisplayName = firstValue(value, ["displayName", "name", "label", "username"]);
  const displayName = normalizeText(rawDisplayName, STUDIO_COMMENTS_MAX_DISPLAY_NAME_LENGTH);
  if (!displayName) return null;
  const id = normalizeId(firstValue(value, ["id", "userId", "authorId"]));
  return id ? { id, displayName } : { displayName };
}

function actorFromRecord(record: Record<string, unknown>): StudioCommentActor | null {
  const explicit = firstValue(record, ["author", "creator", "user"]);
  if (explicit !== undefined) return normalizeActor(explicit);
  return normalizeActor({
    id: firstValue(record, ["authorId", "userId"]),
    displayName: firstValue(record, ["authorDisplayName", "authorName", "displayName"]),
  });
}

function normalizeMentions(value: unknown): StudioCommentActor[] {
  if (!Array.isArray(value)) return [];
  const mentions: StudioCommentActor[] = [];
  const keys = new Set<string>();
  for (const candidate of value) {
    const actor = normalizeActor(candidate, true);
    if (!actor) continue;
    const key = actorKey(actor);
    if (keys.has(key)) continue;
    keys.add(key);
    mentions.push(actor);
    if (mentions.length >= STUDIO_COMMENTS_MAX_MENTIONS) break;
  }
  return mentions;
}

const REFERENCE_SOURCE_KIND_ALIASES: Readonly<Record<string, StudioCommentReferenceSourceKind>> = {
  url: "url",
  link: "url",
  upload: "upload",
  file: "upload",
  image: "upload",
  "reference-board": "reference-board",
  referenceboard: "reference-board",
  board: "reference-board",
  reference: "reference-board",
  "compare-pool": "compare-pool",
  comparepool: "compare-pool",
  compare: "compare-pool",
  pool: "compare-pool",
};

function normalizeReference(value: unknown): StudioCommentReference | null {
  if (!isRecord(value)) return null;
  const id = normalizeId(firstValue(value, ["id", "referenceId"]));
  const label = normalizeText(
    firstValue(value, ["label", "name", "title"]),
    STUDIO_COMMENTS_MAX_REFERENCE_LABEL_LENGTH
  );
  const sourceId = normalizeId(
    firstValue(value, ["sourceId", "itemId", "boardItemId", "poolItemId", "compareItemId"])
  );
  const rawImageUrl = normalizeText(
    firstValue(value, ["imageUrl", "url", "src"]),
    STUDIO_COMMENTS_MAX_REFERENCE_URL_LENGTH
  );
  const imageUrl = rawImageUrl || undefined;
  const rawKind = firstValue(value, ["sourceKind", "kind", "source"]);
  const aliasKind =
    typeof rawKind === "string"
      ? REFERENCE_SOURCE_KIND_ALIASES[rawKind.trim().toLowerCase()]
      : undefined;
  // 출처 표기가 없으면 식별자 형태로 추정한다: 풀/보드 ID가 있으면 그 출처, 이미지만 있으면 url.
  const sourceKind =
    aliasKind ??
    (sourceId
      ? firstValue(value, ["poolItemId", "compareItemId"]) !== undefined
        ? "compare-pool"
        : "reference-board"
      : imageUrl
        ? "url"
        : undefined);
  if (!id || !label || !sourceKind) return null;
  const parsed = StudioCommentReferenceSchema.safeParse({
    id,
    label,
    sourceKind,
    ...(sourceId ? { sourceId } : {}),
    ...(imageUrl ? { imageUrl } : {}),
  });
  return parsed.success ? parsed.data : null;
}

/**
 * 레퍼런스 목록 정규화 — 불량 항목만 떨구고 스레드 자체는 유지한다(읽기 경로 관대성).
 * id 중복은 첫 항목 우선, 상한 초과분은 입력 순서대로 자른다.
 */
function normalizeReferences(value: unknown): StudioCommentReference[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const references: StudioCommentReference[] = [];
  const seenIds = new Set<string>();
  for (const candidate of value) {
    if (references.length >= STUDIO_COMMENTS_MAX_REFERENCES_PER_THREAD) break;
    const reference = normalizeReference(candidate);
    if (!reference || seenIds.has(reference.id)) continue;
    seenIds.add(reference.id);
    references.push(reference);
  }
  return references.length > 0 ? references : undefined;
}

function normalizeAnchor(value: unknown): StudioCommentAnchor | null {
  if (!isRecord(value)) return null;
  const nestedAnchor = firstValue(value, ["anchor", "target"]);
  const source = isRecord(nestedAnchor) ? nestedAnchor : value;
  const canonical = StudioCommentAnchorSchema.safeParse(source);
  if (canonical.success) return canonical.data;
  const rawType = firstValue(source, ["type", "kind", "anchorType", "targetType"]);
  const type = typeof rawType === "string" ? rawType.trim().toLowerCase() : "";

  if (["pdf-page", "pdfpage", "pdf"].includes(type)) {
    // PDF anchors key on the file fingerprint instead of a studio pageId, so they must be
    // resolved before the pageId requirement below. Coordinates stay independently optional
    // to match the persisted shape: a pin needs both, a page anchor needs neither.
    const documentId = normalizeId(
      firstValue(source, ["documentId", "document", "fingerprint"])
    );
    const rawPageIndex = firstValue(source, ["sourcePageIndex", "pageIndex", "sourcePage"]);
    if (
      !documentId
      || typeof rawPageIndex !== "number"
      || !Number.isInteger(rawPageIndex)
      || rawPageIndex < 0
    ) {
      return null;
    }
    const x = firstValue(source, ["x", "nx"]);
    const y = firstValue(source, ["y", "ny"]);
    const isValidCoordinate = (coordinate: unknown): boolean =>
      coordinate === undefined
      || (typeof coordinate === "number" && Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 1);
    if (!isValidCoordinate(x) || !isValidCoordinate(y)) return null;
    return {
      type: "pdf-page",
      documentId,
      sourcePageIndex: rawPageIndex,
      ...(typeof x === "number" ? { x } : {}),
      ...(typeof y === "number" ? { y } : {}),
    };
  }

  const pageId = normalizeId(firstValue(source, ["pageId", "page"]));
  if (!pageId) return null;
  const frameId = normalizeId(firstValue(source, ["frameId", "panelId", "frame"]));
  const elementId = normalizeId(
    firstValue(source, ["elementId", "layerId", "nodeId", "objectId", "element"])
  );

  if (["point", "position", "pin"].includes(type)) {
    const x = firstValue(source, ["x", "nx"]);
    const y = firstValue(source, ["y", "ny"]);
    if (
      typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > 1 ||
      typeof y !== "number" || !Number.isFinite(y) || y < 0 || y > 1
    ) {
      return null;
    }
    return { type: "point", pageId, x, y };
  }
  if (["element", "layer", "node", "object"].includes(type) || (!type && elementId)) {
    if (!elementId) return null;
    return frameId
      ? { type: "element", pageId, frameId, elementId }
      : { type: "element", pageId, elementId };
  }
  if (["frame", "panel"].includes(type) || (!type && frameId)) {
    return frameId ? { type: "frame", pageId, frameId } : null;
  }
  if (type && type !== "page") return null;
  return { type: "page", pageId };
}

function normalizeReply(value: unknown): StudioCommentReply | null {
  if (!isRecord(value)) return null;
  const id = normalizeId(firstValue(value, ["id", "replyId", "commentId"]));
  const author = actorFromRecord(value);
  const body = normalizeText(
    firstValue(value, ["body", "text", "content"]),
    STUDIO_COMMENTS_MAX_BODY_LENGTH
  );
  const createdAt = normalizeTimestamp(firstValue(value, ["createdAt", "created_at", "timestamp"]));
  if (!id || !author || !body || !createdAt) return null;
  const candidateUpdatedAt =
    normalizeTimestamp(firstValue(value, ["updatedAt", "updated_at", "editedAt"])) ?? createdAt;
  const updatedAt = Date.parse(candidateUpdatedAt) < Date.parse(createdAt)
    ? createdAt
    : candidateUpdatedAt;

  return StudioCommentReplySchema.parse({
    id,
    author,
    body,
    mentions: normalizeMentions(value.mentions),
    createdAt,
    updatedAt,
  });
}

function normalizeThread(
  value: unknown,
  unavailableIds: ReadonlySet<string>,
  replyLimit: number
): StudioCommentThread | null {
  if (!isRecord(value)) return null;
  const nestedComment = isRecord(value.comment) ? value.comment : value;
  const id = normalizeId(
    firstValue(value, ["id", "threadId"]) ?? firstValue(nestedComment, ["id", "commentId"])
  );
  const anchor = normalizeAnchor(firstValue(value, ["anchor", "target"]) ?? value);
  const author = actorFromRecord(nestedComment) ?? actorFromRecord(value);
  const body = normalizeText(
    firstValue(nestedComment, ["body", "text", "content"]),
    STUDIO_COMMENTS_MAX_BODY_LENGTH
  );
  const createdAt = normalizeTimestamp(
    firstValue(nestedComment, ["createdAt", "created_at", "timestamp"])
      ?? firstValue(value, ["createdAt", "created_at"])
  );
  if (!id || unavailableIds.has(id) || !anchor || !author || !body || !createdAt) return null;

  const localIds = new Set<string>([id]);
  const rawReplies = firstValue(value, ["replies", "responses"])
    ?? firstValue(nestedComment, ["replies", "responses"]);
  const replies: StudioCommentReply[] = [];
  if (Array.isArray(rawReplies)) {
    for (const candidate of rawReplies) {
      if (replies.length >= replyLimit) break;
      const reply = normalizeReply(candidate);
      if (!reply || unavailableIds.has(reply.id) || localIds.has(reply.id)) continue;
      localIds.add(reply.id);
      replies.push(reply);
    }
  }

  const rawUpdatedAt =
    normalizeTimestamp(
      firstValue(value, ["updatedAt", "updated_at", "editedAt"])
        ?? firstValue(nestedComment, ["updatedAt", "updated_at", "editedAt"])
    ) ?? createdAt;
  const rawResolvedAt = normalizeTimestamp(firstValue(value, ["resolvedAt", "resolved_at"]));
  const status = firstValue(value, ["status"]);
  const resolved = value.resolved === true || status === "resolved" || Boolean(rawResolvedAt);
  const resolvedAt = resolved ? rawResolvedAt ?? rawUpdatedAt : undefined;
  const resolvedBy = resolved
    ? normalizeActor(firstValue(value, ["resolvedBy", "resolver"])) ?? undefined
    : undefined;
  const assignee = normalizeActor(firstValue(value, ["assignee", "assignedTo"])) ?? undefined;
  const latestActivity = Math.max(
    Date.parse(createdAt),
    Date.parse(rawUpdatedAt),
    ...replies.map((reply) => Date.parse(reply.updatedAt)),
    ...(resolvedAt ? [Date.parse(resolvedAt)] : [])
  );
  const updatedAt = new Date(latestActivity).toISOString();
  const mentions = normalizeMentions(
    firstValue(nestedComment, ["mentions"]) ?? firstValue(value, ["mentions"])
  );
  const references = normalizeReferences(
    firstValue(value, ["references", "referenceAttachments", "attachments"])
      ?? firstValue(nestedComment, ["references", "referenceAttachments", "attachments"])
  );

  return StudioCommentThreadSchema.parse({
    id,
    anchor,
    author,
    body,
    mentions,
    createdAt,
    updatedAt,
    replies,
    resolved,
    ...(resolvedAt ? { resolvedAt } : {}),
    ...(resolvedBy ? { resolvedBy } : {}),
    ...(assignee ? { assignee } : {}),
    ...(references ? { references } : {}),
  });
}

function extractThreadCandidates(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return [];
  if (Array.isArray(value.threads)) return value.threads;
  if (Array.isArray(value.comments)) return value.comments;
  if (Array.isArray(value.items)) return value.items;
  return [];
}

export function createEmptyStudioCommentsDocument(): StudioCommentsDocument { return { version: STUDIO_COMMENTS_VERSION, threads: [] }; }

/**
 * Converts v1 and conservative unversioned legacy shapes to the canonical document.
 *
 * Invalid records, duplicate message IDs, and records beyond the safety limits are dropped in
 * stable input order. Explicit future versions are not interpreted as v1.
 */
export function normalizeStudioCommentsDocument(value: unknown): StudioCommentsDocument {
  let decoded = value;
  if (typeof value === "string") {
    try {
      decoded = JSON.parse(value) as unknown;
    } catch {
      return createEmptyStudioCommentsDocument();
    }
  }
  if (isRecord(decoded) && Object.hasOwn(decoded, "version")) {
    const declaredVersion = decoded.version;
    // v0 was an experimental local container. Any other explicit version is unknown and must not
    // be guessed into the v1 shape, even when it happens to contain a `threads` array.
    if (declaredVersion !== 0 && declaredVersion !== STUDIO_COMMENTS_VERSION) {
      return createEmptyStudioCommentsDocument();
    }
  }

  const candidates = extractThreadCandidates(decoded);
  const messageIds = new Set<string>();
  const threads: StudioCommentThread[] = [];
  let messageCount = 0;
  for (const candidate of candidates) {
    if (
      threads.length >= STUDIO_COMMENTS_MAX_THREADS
      || messageCount >= STUDIO_COMMENTS_MAX_TOTAL_MESSAGES
    ) {
      break;
    }
    const replyLimit = Math.min(
      STUDIO_COMMENTS_MAX_REPLIES_PER_THREAD,
      STUDIO_COMMENTS_MAX_TOTAL_MESSAGES - messageCount - 1
    );
    const thread = normalizeThread(candidate, messageIds, replyLimit);
    if (!thread) continue;
    threads.push(thread);
    messageIds.add(thread.id);
    for (const reply of thread.replies) messageIds.add(reply.id);
    messageCount += 1 + thread.replies.length;
  }
  return StudioCommentsDocumentSchema.parse({ version: STUDIO_COMMENTS_VERSION, threads });
}

export function serializeStudioCommentsDocument(value: unknown): string {
  return JSON.stringify(normalizeStudioCommentsDocument(value));
}

function canonicalNow(now: Date): string {
  if (!Number.isFinite(now.getTime())) throw new StudioCommentError("invalidTime");
  return now.toISOString();
}

function assertCanonicalDocument(document: StudioCommentsDocument): void {
  if (!StudioCommentsDocumentSchema.safeParse(document).success) {
    throw new StudioCommentError("invalidDocument");
  }
}

function messageIdExists(document: StudioCommentsDocument, id: string): boolean {
  return document.threads.some(
    (thread) => thread.id === id || thread.replies.some((reply) => reply.id === id)
  );
}

function canonicalActor(value: StudioCommentActor, label: StudioCommentActorLabelCode): StudioCommentActor {
  const parsed = StudioCommentActorSchema.safeParse(value);
  if (!parsed.success) throw new StudioCommentError("invalidActor", { label });
  return parsed.data;
}

function canonicalMentions(value: unknown): StudioCommentActor[] {
  if (!value) return [];
  if (!Array.isArray(value)) throw new StudioCommentError("invalidMentions");
  return normalizeMentions(value);
}

/** 쓰기 경로용 레퍼런스 검증 — 읽기 경로와 달리 불량이면 조용히 떨구지 않고 명시적으로 실패한다. */
function canonicalReferences(
  value: readonly StudioCommentReference[] | undefined
): StudioCommentReference[] | undefined {
  if (!value || value.length === 0) return undefined;
  if (!Array.isArray(value)) throw new StudioCommentError("invalidReferenceList");
  if (value.length > STUDIO_COMMENTS_MAX_REFERENCES_PER_THREAD) {
    throw new StudioCommentError("tooManyReferences", { max: String(STUDIO_COMMENTS_MAX_REFERENCES_PER_THREAD) });
  }
  const parsed = z.array(StudioCommentReferenceSchema).safeParse(value);
  if (!parsed.success) throw new StudioCommentError("invalidReference");
  const ids = new Set<string>();
  for (const reference of parsed.data) {
    if (ids.has(reference.id)) throw new StudioCommentError("duplicateReferenceId");
    ids.add(reference.id);
  }
  return parsed.data.map((reference) => ({ ...reference }));
}

function referencesEqual(
  left: readonly StudioCommentReference[] | undefined,
  right: readonly StudioCommentReference[] | undefined
): boolean {
  const a = left ?? [];
  const b = right ?? [];
  return (
    a.length === b.length &&
    a.every(
      (reference, index) =>
        reference.id === b[index]?.id &&
        reference.label === b[index]?.label &&
        reference.sourceKind === b[index]?.sourceKind &&
        reference.sourceId === b[index]?.sourceId &&
        reference.imageUrl === b[index]?.imageUrl
    )
  );
}

function canonicalBody(value: unknown): string {
  const body = normalizeText(value, STUDIO_COMMENTS_MAX_BODY_LENGTH);
  if (!body) throw new StudioCommentError("emptyBody");
  return body;
}

function canonicalInputId(value: unknown): string {
  const id = normalizeId(value);
  if (!id) throw new StudioCommentError("invalidId");
  return id;
}

function canonicalInputAnchor(value: StudioCommentAnchor): StudioCommentAnchor {
  const parsed = StudioCommentAnchorSchema.safeParse(value);
  if (!parsed.success) throw new StudioCommentError("invalidAnchor");
  return parsed.data;
}

function actorsEqual(left: StudioCommentActor | undefined, right: StudioCommentActor | undefined): boolean {
  return left?.id === right?.id && left?.displayName === right?.displayName;
}

function mentionsEqual(
  left: readonly StudioCommentActor[],
  right: readonly StudioCommentActor[]
): boolean {
  return left.length === right.length && left.every((actor, index) => actorsEqual(actor, right[index]));
}

export function studioCommentAnchorsEqual(
  left: StudioCommentAnchor,
  right: StudioCommentAnchor
): boolean {
  try {
    return canonicalStudioCommentAnchorKey(left) === canonicalStudioCommentAnchorKey(right);
  } catch {
    return false;
  }
}

export function addStudioCommentThread(
  document: StudioCommentsDocument,
  input: StudioCommentThreadInput,
  now = new Date()
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  if (document.threads.length >= STUDIO_COMMENTS_MAX_THREADS) {
    throw new StudioCommentError("tooManyThreads", { max: String(STUDIO_COMMENTS_MAX_THREADS) });
  }
  const messageCount = document.threads.reduce(
    (count, thread) => count + 1 + thread.replies.length,
    0
  );
  if (messageCount >= STUDIO_COMMENTS_MAX_TOTAL_MESSAGES) {
    throw new StudioCommentError("tooManyMessages", { max: String(STUDIO_COMMENTS_MAX_TOTAL_MESSAGES) });
  }
  const id = canonicalInputId(input.id);
  if (messageIdExists(document, id)) throw new StudioCommentError("duplicateId");
  const timestamp = canonicalNow(now);
  const references = canonicalReferences(input.references);
  const drawing = input.drawing ? StudioCommentDrawingSchema.parse(input.drawing) : undefined;
  const thread = StudioCommentThreadSchema.parse({
    id,
    anchor: canonicalInputAnchor(input.anchor),
    author: canonicalActor(input.author, "author"),
    body: canonicalBody(input.body),
    mentions: canonicalMentions(input.mentions),
    createdAt: timestamp,
    updatedAt: timestamp,
    replies: [],
    resolved: false,
    ...(references ? { references } : {}),
    ...(drawing ? { drawing } : {}),
  });
  return { ...document, threads: [...document.threads, thread] };
}

export function addStudioCommentReply(
  document: StudioCommentsDocument,
  threadId: string,
  input: StudioCommentReplyInput,
  now = new Date()
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  const index = document.threads.findIndex((thread) => thread.id === threadId);
  if (index < 0) return document;
  const thread = document.threads[index];
  if (thread.replies.length >= STUDIO_COMMENTS_MAX_REPLIES_PER_THREAD) {
    throw new StudioCommentError("tooManyReplies", { max: String(STUDIO_COMMENTS_MAX_REPLIES_PER_THREAD) });
  }
  const messageCount = document.threads.reduce(
    (count, candidate) => count + 1 + candidate.replies.length,
    0
  );
  if (messageCount >= STUDIO_COMMENTS_MAX_TOTAL_MESSAGES) {
    throw new StudioCommentError("tooManyMessages", { max: String(STUDIO_COMMENTS_MAX_TOTAL_MESSAGES) });
  }
  const id = canonicalInputId(input.id);
  if (messageIdExists(document, id)) throw new StudioCommentError("duplicateId");
  const timestamp = canonicalNow(now);
  const reply = StudioCommentReplySchema.parse({
    id,
    author: canonicalActor(input.author, "author"),
    body: canonicalBody(input.body),
    mentions: canonicalMentions(input.mentions),
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  const nextThread = StudioCommentThreadSchema.parse({
    ...thread,
    replies: [...thread.replies, reply],
    updatedAt: timestamp,
  });
  const threads = document.threads.slice();
  threads[index] = nextThread;
  return { ...document, threads };
}

function normalizeMessagePatch(patch: StudioCommentMessagePatch): StudioCommentMessagePatch {
  if (!isRecord(patch)) throw new StudioCommentError("invalidPatch");
  for (const key of Object.keys(patch)) {
    if (!MESSAGE_PATCH_KEYS.has(key)) throw new StudioCommentError("forbiddenField", { field: key });
  }
  return {
    ...(Object.hasOwn(patch, "body") ? { body: canonicalBody(patch.body) } : {}),
    ...(Object.hasOwn(patch, "mentions")
      ? { mentions: canonicalMentions(patch.mentions) }
      : {}),
  };
}

export function editStudioCommentThread(
  document: StudioCommentsDocument,
  threadId: string,
  patch: StudioCommentMessagePatch,
  now = new Date()
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  const index = document.threads.findIndex((thread) => thread.id === threadId);
  if (index < 0) return document;
  const normalizedPatch = normalizeMessagePatch(patch);
  const current = document.threads[index];
  const body = normalizedPatch.body ?? current.body;
  const mentions = normalizedPatch.mentions ?? current.mentions;
  if (body === current.body && mentionsEqual(mentions, current.mentions)) return document;
  const threads = document.threads.slice();
  threads[index] = StudioCommentThreadSchema.parse({
    ...current,
    body,
    mentions,
    updatedAt: canonicalNow(now),
  });
  return { ...document, threads };
}

export function editStudioCommentReply(
  document: StudioCommentsDocument,
  threadId: string,
  replyId: string,
  patch: StudioCommentMessagePatch,
  now = new Date()
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  const threadIndex = document.threads.findIndex((thread) => thread.id === threadId);
  if (threadIndex < 0) return document;
  const thread = document.threads[threadIndex];
  const replyIndex = thread.replies.findIndex((reply) => reply.id === replyId);
  if (replyIndex < 0) return document;
  const normalizedPatch = normalizeMessagePatch(patch);
  const current = thread.replies[replyIndex];
  const body = normalizedPatch.body ?? current.body;
  const mentions = normalizedPatch.mentions ?? current.mentions;
  if (body === current.body && mentionsEqual(mentions, current.mentions)) return document;
  const timestamp = canonicalNow(now);
  const replies = thread.replies.slice();
  replies[replyIndex] = StudioCommentReplySchema.parse({
    ...current,
    body,
    mentions,
    updatedAt: timestamp,
  });
  const threads = document.threads.slice();
  threads[threadIndex] = StudioCommentThreadSchema.parse({ ...thread, replies, updatedAt: timestamp });
  return { ...document, threads };
}

export function removeStudioCommentThread(
  document: StudioCommentsDocument,
  threadId: string
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  const threads = document.threads.filter((thread) => thread.id !== threadId);
  return threads.length === document.threads.length ? document : { ...document, threads };
}

export function removeStudioCommentReply(
  document: StudioCommentsDocument,
  threadId: string,
  replyId: string,
  now = new Date()
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  const threadIndex = document.threads.findIndex((thread) => thread.id === threadId);
  if (threadIndex < 0) return document;
  const thread = document.threads[threadIndex];
  const replies = thread.replies.filter((reply) => reply.id !== replyId);
  if (replies.length === thread.replies.length) return document;
  const threads = document.threads.slice();
  threads[threadIndex] = StudioCommentThreadSchema.parse({
    ...thread,
    replies,
    updatedAt: canonicalNow(now),
  });
  return { ...document, threads };
}

export function resolveStudioCommentThread(
  document: StudioCommentsDocument,
  threadId: string,
  resolvedBy: StudioCommentActor | null = null,
  now = new Date()
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  const threadIndex = document.threads.findIndex((thread) => thread.id === threadId);
  if (threadIndex < 0 || document.threads[threadIndex].resolved) return document;
  const timestamp = canonicalNow(now);
  const resolver = resolvedBy ? canonicalActor(resolvedBy, "resolver") : undefined;
  const threads = document.threads.slice();
  threads[threadIndex] = StudioCommentThreadSchema.parse({
    ...threads[threadIndex],
    resolved: true,
    resolvedAt: timestamp,
    ...(resolver ? { resolvedBy: resolver } : {}),
    updatedAt: timestamp,
  });
  return { ...document, threads };
}

export function reopenStudioCommentThread(
  document: StudioCommentsDocument,
  threadId: string,
  now = new Date()
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  const threadIndex = document.threads.findIndex((thread) => thread.id === threadId);
  if (threadIndex < 0 || !document.threads[threadIndex].resolved) return document;
  const { resolvedAt: _resolvedAt, resolvedBy: _resolvedBy, ...thread } = document.threads[threadIndex];
  const threads = document.threads.slice();
  threads[threadIndex] = StudioCommentThreadSchema.parse({
    ...thread,
    resolved: false,
    updatedAt: canonicalNow(now),
  });
  return { ...document, threads };
}

export function assignStudioCommentThread(
  document: StudioCommentsDocument,
  threadId: string,
  assignee: StudioCommentActor | null,
  now = new Date()
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  const threadIndex = document.threads.findIndex((thread) => thread.id === threadId);
  if (threadIndex < 0) return document;
  const current = document.threads[threadIndex];
  const nextAssignee = assignee ? canonicalActor(assignee, "assignee") : undefined;
  if (actorsEqual(current.assignee, nextAssignee)) return document;
  const { assignee: _assignee, ...thread } = current;
  const threads = document.threads.slice();
  threads[threadIndex] = StudioCommentThreadSchema.parse({
    ...thread,
    ...(nextAssignee ? { assignee: nextAssignee } : {}),
    updatedAt: canonicalNow(now),
  });
  return { ...document, threads };
}

/**
 * 스레드의 레퍼런스 첨부를 통째로 교체한다 (피드백 패킷의 세 번째 요소).
 * 빈 목록이면 필드를 제거해 레거시 형태와 같아지고, 내용이 같으면 같은 문서를 반환한다.
 */
export function setStudioCommentThreadReferences(
  document: StudioCommentsDocument,
  threadId: string,
  references: readonly StudioCommentReference[] | null,
  now = new Date()
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  const threadIndex = document.threads.findIndex((thread) => thread.id === threadId);
  if (threadIndex < 0) return document;
  const current = document.threads[threadIndex];
  const nextReferences = canonicalReferences(references ?? undefined);
  if (referencesEqual(current.references, nextReferences)) return document;
  const { references: _references, ...thread } = current;
  const threads = document.threads.slice();
  threads[threadIndex] = StudioCommentThreadSchema.parse({
    ...thread,
    ...(nextReferences ? { references: nextReferences } : {}),
    updatedAt: canonicalNow(now),
  });
  return { ...document, threads };
}

/**
 * 스레드의 그리기 주석을 통째로 교체한다 (말 대신 그림으로 가리키는 획).
 * 내용이 같으면 같은 문서를 반환한다.
 */
export function setStudioCommentThreadDrawing(
  document: StudioCommentsDocument,
  threadId: string,
  drawing: StudioCommentDrawing,
  now = new Date()
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  const threadIndex = document.threads.findIndex((thread) => thread.id === threadId);
  if (threadIndex < 0) return document;
  const current = document.threads[threadIndex];
  const nextDrawing = StudioCommentDrawingSchema.parse(drawing);
  if (JSON.stringify(current.drawing ?? null) === JSON.stringify(nextDrawing)) return document;
  const threads = document.threads.slice();
  threads[threadIndex] = StudioCommentThreadSchema.parse({
    ...current,
    drawing: nextDrawing,
    updatedAt: canonicalNow(now),
  });
  return { ...document, threads };
}

export function reanchorStudioCommentThread(
  document: StudioCommentsDocument,
  threadId: string,
  anchor: StudioCommentAnchor,
  now = new Date()
): StudioCommentsDocument {
  assertCanonicalDocument(document);
  const threadIndex = document.threads.findIndex((thread) => thread.id === threadId);
  if (threadIndex < 0) return document;
  const nextAnchor = canonicalInputAnchor(anchor);
  const current = document.threads[threadIndex];
  if (studioCommentAnchorsEqual(current.anchor, nextAnchor)) return document;
  const threads = document.threads.slice();
  threads[threadIndex] = StudioCommentThreadSchema.parse({
    ...current,
    anchor: nextAnchor,
    updatedAt: canonicalNow(now),
  });
  return { ...document, threads };
}

export function listStudioCommentThreadsForAnchor(
  document: StudioCommentsDocument,
  anchor: StudioCommentAnchor,
  options: { includeResolved?: boolean } = {}
): StudioCommentThread[] {
  const canonicalAnchor = canonicalInputAnchor(anchor);
  const includeResolved = options.includeResolved ?? true;
  return document.threads.filter(
    (thread) =>
      (includeResolved || !thread.resolved)
      && studioCommentAnchorsEqual(thread.anchor, canonicalAnchor)
  );
}

export interface StudioTeamCommentMutablePartition {
  mutableDocument: StudioCommentsDocument;
  readOnlyThreads: StudioCommentThread[];
  mutableMessageCount: number;
  readOnlyMessageCount: number;
}

/** Applies an accepted server re-anchor receipt without replacing replies or resolution state. */
export function applyStudioTeamCommentReanchorReceipt(
  document: StudioCommentsDocument,
  input: {
    threadId: string;
    anchor: StudioCommentAnchor;
    updatedAt: string;
  }
): StudioCommentsDocument {
  const updatedAt = new Date(input.updatedAt);
  if (!Number.isFinite(updatedAt.getTime()) || updatedAt.toISOString() !== input.updatedAt) {
    return document;
  }
  return reanchorStudioCommentThread(document, input.threadId, input.anchor, updatedAt);
}

function countStudioCommentMessages(threads: readonly StudioCommentThread[]): number {
  return threads.reduce((count, thread) => count + 1 + thread.replies.length, 0);
}

/** Keeps pre-server archive rows visible without charging them against the live team quota. */
export function partitionStudioTeamCommentMutableDocument(
  document: StudioCommentsDocument,
  readOnlyThreadIds: ReadonlySet<string>
): StudioTeamCommentMutablePartition {
  const mutableThreads = document.threads.filter((thread) => !readOnlyThreadIds.has(thread.id));
  const readOnlyThreads = document.threads.filter((thread) => readOnlyThreadIds.has(thread.id));
  return {
    mutableDocument: { version: document.version, threads: mutableThreads },
    readOnlyThreads,
    mutableMessageCount: countStudioCommentMessages(mutableThreads),
    readOnlyMessageCount: countStudioCommentMessages(readOnlyThreads),
  };
}

/**
 * Live server rows are ordered before archive rows so the bounded local projection can trim old
 * archive entries without ever hiding the mutation the server just accepted.
 */
export function mergeStudioTeamCommentMutableDocument(
  nextMutableDocument: StudioCommentsDocument,
  readOnlyThreads: readonly StudioCommentThread[]
): StudioCommentsDocument {
  return normalizeStudioCommentsDocument({
    version: nextMutableDocument.version,
    threads: [...nextMutableDocument.threads, ...readOnlyThreads],
  });
}
