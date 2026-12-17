/** 팀 댓글 클라이언트 계약 스키마. 호출 로직은 team-comment-client.ts에 남긴다. */
import { z } from "zod";

import {
  STUDIO_COMMENTS_MAX_MENTIONS,
  StudioCommentActorSchema,
  StudioCommentAnchorSchema,
  StudioCommentTargetSchema,
  StudioCommentVisibilitySchema,
} from "../review/comments";

export const MAX_WORK_ID_LENGTH = 160;
export const MAX_OPAQUE_ID_LENGTH = 160;
export const MAX_COMMENT_BODY_LENGTH = 4_000;
export const MAX_CURSOR_LENGTH = 512;
export const MAX_LIST_LIMIT = 50;
export const MAX_MESSAGE_LIMIT = 51;
export const MAX_COMPLETE_SNAPSHOT_THREADS = 200;
export const MAX_COMPLETE_SNAPSHOT_MESSAGES = 1_000;
export const COMPLETE_SNAPSHOT_PAGE_SIZE = 9;
export const MAX_COMPLETE_SNAPSHOT_PAGES = Math.ceil(
  MAX_COMPLETE_SNAPSHOT_THREADS / COMPLETE_SNAPSHOT_PAGE_SIZE
);

export const StudioTeamCommentWorkIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_WORK_ID_LENGTH);

export const StudioTeamCommentOpaqueIdSchema = z
  .string()
  .min(1)
  .max(MAX_OPAQUE_ID_LENGTH)
  .refine((value) => value.trim().length > 0)
  .refine(
    (value) =>
      ![...value].some((character) => {
        const codePoint = character.codePointAt(0) ?? 0;
        return codePoint <= 31 || (codePoint >= 127 && codePoint <= 159);
      })
  );

export const StudioTeamCommentMutationIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_OPAQUE_ID_LENGTH)
  .refine(
    (value) =>
      ![...value].some((character) => {
        const codePoint = character.codePointAt(0) ?? 0;
        return codePoint <= 31 || (codePoint >= 127 && codePoint <= 159);
      })
  );

export const StudioTeamCommentBodySchema = z
  .string()
  .max(MAX_COMMENT_BODY_LENGTH)
  .transform((value) => value.trim())
  .pipe(z.string().min(1).max(MAX_COMMENT_BODY_LENGTH));
export const StudioTeamCommentSequenceSchema = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,18})$/u)
  .refine((value) => BigInt(value) <= BigInt("9223372036854775807"));
export const StudioTeamCommentExpectedActivitySequenceSchema =
  StudioTeamCommentSequenceSchema.refine((value) => BigInt(value) > BigInt(0));
export const StudioTeamCommentCursorSchema = z
  .string()
  .min(1)
  .max(MAX_CURSOR_LENGTH)
  .regex(/^[A-Za-z0-9_-]+$/u);
export const StudioTeamCommentDateTimeSchema = z.iso.datetime({ offset: true });

export const StudioTeamCommentUserSchema = z
  .object({
    userId: StudioTeamCommentOpaqueIdSchema.nullable(),
    name: z.string().trim().min(1).max(160),
  })
  .strict();

export const StudioTeamCommentMessageSchema = z
  .object({
    id: StudioTeamCommentOpaqueIdSchema,
    author: StudioTeamCommentUserSchema,
    body: z.string().min(1).max(MAX_COMMENT_BODY_LENGTH),
    // The API always sends mentions; the default only tolerates a cached older API during a
    // rolling deploy, where a missing field means the message predates the mentions contract.
    mentions: z.array(StudioTeamCommentUserSchema).max(STUDIO_COMMENTS_MAX_MENTIONS).default([]),
    createdAt: StudioTeamCommentDateTimeSchema,
  })
  .strict();

export const StudioTeamCommentThreadSchema = z
  .object({
    id: StudioTeamCommentOpaqueIdSchema,
    workId: StudioTeamCommentWorkIdSchema,
    anchor: StudioCommentAnchorSchema,
    status: z.enum(["open", "resolved"]),
    visibility: StudioCommentVisibilitySchema.default("internal"),
    target: StudioCommentTargetSchema.nullable().optional(),
    createdBy: StudioTeamCommentUserSchema,
    resolvedBy: StudioTeamCommentUserSchema.nullable(),
    resolvedAt: StudioTeamCommentDateTimeSchema.nullable(),
    createdAt: StudioTeamCommentDateTimeSchema,
    updatedAt: StudioTeamCommentDateTimeSchema,
    latestActivitySequence: StudioTeamCommentSequenceSchema,
    unread: z.boolean(),
    messageCount: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    messages: z.array(StudioTeamCommentMessageSchema).max(MAX_MESSAGE_LIMIT),
    messagesTruncated: z.boolean(),
  })
  .strict()
  .superRefine((thread, context) => {
    if (thread.status === "open" && (thread.resolvedAt !== null || thread.resolvedBy !== null)) {
      context.addIssue({
        code: "custom",
        message: "open thread cannot include resolution metadata",
        path: ["status"],
      });
    }
    if (thread.status === "resolved" && (thread.resolvedAt === null || thread.resolvedBy === null)) {
      context.addIssue({
        code: "custom",
        message: "resolved thread requires resolution metadata",
        path: ["status"],
      });
    }
    if (Date.parse(thread.updatedAt) < Date.parse(thread.createdAt)) {
      context.addIssue({
        code: "custom",
        message: "updatedAt cannot precede createdAt",
        path: ["updatedAt"],
      });
    }
    if (thread.messageCount < thread.messages.length) {
      context.addIssue({
        code: "custom",
        message: "messageCount cannot be smaller than returned messages",
        path: ["messageCount"],
      });
    }
    if (thread.messagesTruncated !== (thread.messageCount > thread.messages.length)) {
      context.addIssue({
        code: "custom",
        message: "messagesTruncated must match the returned message window",
        path: ["messagesTruncated"],
      });
    }

    const messageIds = new Set<string>();
    let previousCreatedAt = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < thread.messages.length; index += 1) {
      const message = thread.messages[index];
      if (messageIds.has(message.id)) {
        context.addIssue({
          code: "custom",
          message: "duplicate message id",
          path: ["messages", index, "id"],
        });
      }
      messageIds.add(message.id);
      const createdAt = Date.parse(message.createdAt);
      if (createdAt < previousCreatedAt) {
        context.addIssue({
          code: "custom",
          message: "messages must be ordered oldest first",
          path: ["messages", index, "createdAt"],
        });
      }
      previousCreatedAt = createdAt;
    }
  });

export const StudioTeamCommentCapabilitiesSchema = z
  .object({
    view: z.literal(true),
    comment: z.boolean(),
    resolve: z.boolean(),
    reanchor: z.boolean().optional(),
    internal: z.boolean().optional(),
  })
  .strict();

export const ListStudioTeamCommentsResponseSchema = z
  .object({
    workId: StudioTeamCommentWorkIdSchema,
    capabilities: StudioTeamCommentCapabilitiesSchema,
    items: z.array(StudioTeamCommentThreadSchema).max(MAX_LIST_LIMIT),
    nextCursor: StudioTeamCommentCursorSchema.nullable(),
  })
  .strict()
  .superRefine((response, context) => {
    const threadIds = new Set<string>();
    for (let index = 0; index < response.items.length; index += 1) {
      const thread = response.items[index];
      if (thread.workId !== response.workId) {
        context.addIssue({
          code: "custom",
          message: "thread belongs to another work",
          path: ["items", index, "workId"],
        });
      }
      if (threadIds.has(thread.id)) {
        context.addIssue({
          code: "custom",
          message: "duplicate thread id",
          path: ["items", index, "id"],
        });
      }
      threadIds.add(thread.id);
    }
  });

export const AddStudioTeamCommentReplyResponseSchema = z
  .object({
    threadId: StudioTeamCommentOpaqueIdSchema,
    message: StudioTeamCommentMessageSchema,
    latestActivitySequence: StudioTeamCommentSequenceSchema,
  })
  .strict();

export const TransitionStudioTeamCommentResponseSchema = z
  .object({
    threadId: StudioTeamCommentOpaqueIdSchema,
    status: z.enum(["open", "resolved"]),
    resolvedBy: StudioTeamCommentUserSchema.nullable(),
    resolvedAt: StudioTeamCommentDateTimeSchema.nullable(),
    updatedAt: StudioTeamCommentDateTimeSchema,
    latestActivitySequence: StudioTeamCommentSequenceSchema,
  })
  .strict()
  .superRefine((transition, context) => {
    if (
      transition.status === "open" &&
      (transition.resolvedBy !== null || transition.resolvedAt !== null)
    ) {
      context.addIssue({
        code: "custom",
        message: "open transition cannot include resolution metadata",
        path: ["status"],
      });
    }
    if (
      transition.status === "resolved" &&
      (transition.resolvedBy === null || transition.resolvedAt === null)
    ) {
      context.addIssue({
        code: "custom",
        message: "resolved transition requires resolution metadata",
        path: ["status"],
      });
    }
  });

export const ReanchorStudioTeamCommentResponseSchema = z
  .object({
    threadId: StudioTeamCommentOpaqueIdSchema,
    anchor: StudioCommentAnchorSchema,
    updatedAt: StudioTeamCommentDateTimeSchema,
    latestActivitySequence: StudioTeamCommentExpectedActivitySequenceSchema,
  })
  .strict();

export const ReadStudioTeamCommentResponseSchema = z
  .object({
    threadId: StudioTeamCommentOpaqueIdSchema,
    lastReadActivitySequence: StudioTeamCommentSequenceSchema,
    readAt: StudioTeamCommentDateTimeSchema,
  })
  .strict();

export const ReadAllStudioTeamCommentsResponseSchema = z
  .object({
    workId: StudioTeamCommentWorkIdSchema,
    readCount: z.number().int().min(0).max(MAX_COMPLETE_SNAPSHOT_THREADS),
    readAt: StudioTeamCommentDateTimeSchema,
  })
  .strict();

export const ListStudioTeamCommentsOptionsSchema = z
  .object({
    status: z.enum(["all", "open", "resolved"]).default("all"),
    limit: z.number().int().min(1).max(MAX_LIST_LIMIT).default(20),
    messageLimit: z.number().int().min(1).max(MAX_MESSAGE_LIMIT).default(20),
    cursor: StudioTeamCommentCursorSchema.optional(),
  })
  .strict()
  .superRefine((query, context) => {
    if (query.limit * query.messageLimit > 500) {
      context.addIssue({
        code: "custom",
        message: "too many comment messages requested",
        path: ["messageLimit"],
      });
    }
  });

export const GetStudioTeamCommentThreadOptionsSchema = z
  .object({
    messageLimit: z.number().int().min(1).max(MAX_MESSAGE_LIMIT).default(MAX_MESSAGE_LIMIT),
  })
  .strict();

export const CreateStudioTeamCommentThreadInputSchema = z
  .object({
    mutationId: StudioTeamCommentMutationIdSchema.optional(),
    anchor: StudioCommentAnchorSchema,
    body: StudioTeamCommentBodySchema,
    mentions: z.array(StudioCommentActorSchema).max(STUDIO_COMMENTS_MAX_MENTIONS).optional(),
    visibility: StudioCommentVisibilitySchema.optional(),
    target: StudioCommentTargetSchema.nullable().optional(),
  })
  .strict();

export const SetStudioTeamCommentVisibilityInputSchema = z
  .object({
    mutationId: StudioTeamCommentMutationIdSchema.optional(),
    visibility: StudioCommentVisibilitySchema,
    expectedActivitySequence: StudioTeamCommentExpectedActivitySequenceSchema,
  })
  .strict();

export const StudioTeamCommentVisibilityResponseSchema = z
  .object({
    threadId: StudioTeamCommentOpaqueIdSchema,
    visibility: StudioCommentVisibilitySchema,
    updatedAt: StudioTeamCommentDateTimeSchema,
    latestActivitySequence: StudioTeamCommentExpectedActivitySequenceSchema,
  })
  .strict();

export const AddStudioTeamCommentReplyInputSchema = z
  .object({
    mutationId: StudioTeamCommentMutationIdSchema.optional(),
    body: StudioTeamCommentBodySchema,
    mentions: z.array(StudioCommentActorSchema).max(STUDIO_COMMENTS_MAX_MENTIONS).optional(),
  })
  .strict();

export const ReanchorStudioTeamCommentThreadInputSchema = z
  .object({
    mutationId: StudioTeamCommentMutationIdSchema.optional(),
    anchor: StudioCommentAnchorSchema,
    expectedActivitySequence: StudioTeamCommentExpectedActivitySequenceSchema,
  })
  .strict();
