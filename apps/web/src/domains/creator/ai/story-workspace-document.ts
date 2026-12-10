import { z } from "zod";

import { splitTgStoryIntoCuts, TG_CONCEPT_FIELD_SPECS, TG_SUPPORTED_FONTS, type TgSplitCutItem } from "./story-cut-splitter-suite";

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

const conceptSchema = z.object({
  instanceId: z.string().min(1), fieldId: z.string().min(1), inputText: z.string(),
  selectedOption: z.string().optional(), genderHint: z.enum(["male", "female", "neutral"]).optional(),
});
const cutSchema = z.object({
  cutIndex: z.number().int().positive(), markerCode: z.string(), description: z.string(),
  originalDescription: z.string(), isModified: z.boolean(),
});
export const STORY_CONVERSATION_MAX_TURNS = 40;
export const STORY_REVISION_MAX_COUNT = 10;

const turnSchema = z.object({
  id: z.string().min(1),
  intent: z.enum(["generate", "continue"]),
  prompt: z.string().min(1).max(6000),
  response: z.string().min(1).max(200_000),
  basisRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  createdAt: z.string().datetime(),
});
const revisionSchema = z.object({
  id: z.string().min(1), body: z.string(), createdAt: z.string().datetime(),
  reason: z.enum(["ai", "manual", "restore"]),
});
export type StoryConversationIntent = z.infer<typeof turnSchema>["intent"];
export type StoryConversationTurn = z.infer<typeof turnSchema>;
export type StoryRevision = z.infer<typeof revisionSchema>;

const storyDocumentSchema = z.object({
  format: z.literal("toonstudio.story"), version: z.literal(1),
  id: z.string().min(1), title: z.string(), agentCategory: z.enum(["webtoon", "novel", "movie"]),
  font: z.enum(TG_SUPPORTED_FONTS), canvasText: z.string(), splitSourceText: z.string(),
  concepts: z.array(conceptSchema).max(32), cuts: z.array(cutSchema).max(10000),
  prompt: z.string(), generatedText: z.string(), updatedAt: z.string().datetime(),
  bodyRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).default(0),
  generatedBasisRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable().default(null),
  generatedMode: z.enum(["replace", "append"]).default("replace"),
  conversation: z.array(turnSchema).max(STORY_CONVERSATION_MAX_TURNS).default([]),
  revisions: z.array(revisionSchema).max(STORY_REVISION_MAX_COUNT).default([]),
}).superRefine((value, context) => {
  if (new Set(value.concepts.map((item) => item.instanceId)).size !== value.concepts.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "설정 ID가 중복되었습니다." });
  }
  if (value.concepts.some((entry) => !TG_CONCEPT_FIELD_SPECS.some((field) => field.id === entry.fieldId))
    || TG_CONCEPT_FIELD_SPECS.some((field) => value.concepts.filter((entry) => entry.fieldId === field.id).length > field.maxConceptAddCnt)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "지원하지 않는 이야기 설정이 있거나 개수 제한을 넘었습니다." });
  }
  if (new Set(value.conversation.map(({ id }) => id)).size !== value.conversation.length
    || new Set(value.revisions.map(({ id }) => id)).size !== value.revisions.length
    || value.conversation.some(({ basisRevision }) => basisRevision > value.bodyRevision)
    || (value.generatedMode === "append" && value.generatedBasisRevision === null)
    || (value.generatedBasisRevision !== null && value.generatedBasisRevision > value.bodyRevision)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "본문 버전과 작성 기록을 확인해 주세요." });
  }
  if (value.cuts.some((cut, index) => cut.cutIndex !== index + 1 || cut.markerCode !== `C#${index + 1}`)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "컷 순서가 올바르지 않습니다." });
  }
});

export type StoryWorkspaceDocument = z.infer<typeof storyDocumentSchema>;
export const STORY_BACKUP_MAX_BYTES = 8 * 1024 * 1024;

export function assertStoryWorkspaceBudget(document: StoryWorkspaceDocument): void {
  if (new TextEncoder().encode(JSON.stringify(document)).byteLength > STORY_BACKUP_MAX_BYTES) {
    throw new Error("스토리 파일이 8MB를 넘습니다. 기존 버전이나 작성 기록을 줄여 주세요.");
  }
}

export function storyWorkspaceStorageKey(workspaceId?: string): string | null {
  const scope = workspaceId?.trim();
  return scope ? `toonstudio:story-workspace:${encodeURIComponent(scope)}` : null;
}

export function createStoryWorkspaceDocument(text = ""): StoryWorkspaceDocument {
  return {
    format: "toonstudio.story", version: 1, id: createSecureRandomUuid(), title: "",
    agentCategory: "webtoon", font: "Pretendard", canvasText: text, splitSourceText: text,
    concepts: [], cuts: [...splitTgStoryIntoCuts(text).cuts], prompt: "", generatedText: "", updatedAt: new Date().toISOString(),
    bodyRevision: 0, generatedBasisRevision: null, generatedMode: "replace", conversation: [], revisions: [],
  };
}

export function parseStoryWorkspaceDocument(raw: string): StoryWorkspaceDocument {
  if (new TextEncoder().encode(raw).byteLength > STORY_BACKUP_MAX_BYTES) throw new Error("스토리 백업 파일이 너무 큽니다.");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error("스토리 백업의 JSON 형식이 올바르지 않습니다. 기존 원본을 보존했습니다."); }
  const result = storyDocumentSchema.safeParse(parsed);
  if (!result.success) throw new Error("지원하지 않거나 손상된 스토리 백업입니다. 기존 원본을 보존했습니다.");
  return result.data;
}

export function serializeStoryCuts(cuts: readonly TgSplitCutItem[]): string {
  return cuts.map((cut) => `[${cut.markerCode}] ${cut.description}`).join("\n-----\n");
}
