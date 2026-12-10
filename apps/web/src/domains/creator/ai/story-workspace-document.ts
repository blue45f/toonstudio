import { z } from "zod";

import { splitTgStoryIntoCuts, TG_CONCEPT_FIELD_SPECS, TG_SUPPORTED_FONTS, type TgSplitCutItem } from "./story-cut-splitter-suite";
import { storyCoverSchema } from "./story-workspace-cover";

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { CREATOR_COMMUNITY_PROVENANCES } from "@/shared/lib/creator-community-publication-contract";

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
export const storyConversationSchema = z.object({
  id: z.string().min(1), intent: z.enum(["generate", "question", "revise", "continue"]),
  prompt: z.string().max(6000), response: z.string().max(200_000),
  basisRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), createdAt: z.string().datetime(),
});
const revisionSchema = z.object({
  id: z.string().min(1), body: z.string(), createdAt: z.string().datetime(),
  reason: z.enum(["manual", "ai", "restore"]),
});
const cloudBindingSchema = z.object({
  actorId: z.string().min(1).max(128), workId: z.string().min(1).max(128), revision: z.number().int().positive(),
});
const remixSourceSchema = z.object({
  workId: z.string().min(1).max(128), title: z.string().max(120),
  authorId: z.string().max(128), authorName: z.string().max(200),
});
const storyDocumentSchema = z.object({
  format: z.literal("toonstudio.story"), version: z.literal(2),
  id: z.string().min(1), title: z.string(), agentCategory: z.enum(["webtoon", "novel", "movie"]),
  font: z.enum(TG_SUPPORTED_FONTS), canvasText: z.string(), splitSourceText: z.string(),
  concepts: z.array(conceptSchema).max(32), cuts: z.array(cutSchema).max(10000),
  prompt: z.string(), generatedText: z.string(), updatedAt: z.string().datetime(),
  bodyRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  generatedBasisRevision: z.number().int().nonnegative().nullable(),
  // 기존 v2 검토안은 본문 교체용이다. 대화를 지운 뒤에도 이어 쓰기 적용 방법은 보존한다.
  generatedMode: z.enum(["replace", "append"]).optional(),
  cover: storyCoverSchema.nullable(),
  conversation: z.array(storyConversationSchema).max(STORY_CONVERSATION_MAX_TURNS),
  revisions: z.array(revisionSchema).max(STORY_REVISION_MAX_COUNT),
  cloudBinding: cloudBindingSchema.nullable(), remixSource: remixSourceSchema.nullable(),
  provenance: z.enum(CREATOR_COMMUNITY_PROVENANCES),
}).superRefine((value, context) => {
  if (new Set(value.concepts.map((item) => item.instanceId)).size !== value.concepts.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "설정 ID가 중복되었습니다." });
  }
  if (value.concepts.some((entry) => !TG_CONCEPT_FIELD_SPECS.some((field) => field.id === entry.fieldId))
    || TG_CONCEPT_FIELD_SPECS.some((field) => value.concepts.filter((entry) => entry.fieldId === field.id).length > field.maxConceptAddCnt)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "지원하지 않는 이야기 설정이 있거나 개수 제한을 넘었습니다." });
  }
  if (value.cuts.some((cut, index) => cut.cutIndex !== index + 1 || cut.markerCode !== `C#${index + 1}`)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "컷 순서가 올바르지 않습니다." });
  }
  if (new Set(value.conversation.map((turn) => turn.id)).size !== value.conversation.length
    || new Set(value.revisions.map((revision) => revision.id)).size !== value.revisions.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "대화나 본문 버전 ID가 중복되었습니다." });
  }
  if (value.generatedMode === "append" && value.generatedBasisRevision === null
    || value.generatedBasisRevision !== null && value.generatedBasisRevision > value.bodyRevision
    || value.conversation.some((turn) => turn.basisRevision > value.bodyRevision)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "본문 버전과 대화의 기준 버전이 맞지 않습니다." });
  }
});

export type StoryWorkspaceDocument = z.infer<typeof storyDocumentSchema>;
export type StoryConversationTurn = z.infer<typeof storyConversationSchema>;
export type StoryConversationIntent = StoryConversationTurn["intent"];
export type StoryRevision = z.infer<typeof revisionSchema>;
export type StoryCloudBinding = z.infer<typeof cloudBindingSchema>;
export const STORY_BACKUP_MAX_BYTES = 8 * 1024 * 1024;

export function storyWorkspaceStorageKey(workspaceId?: string): string | null {
  const scope = workspaceId?.trim();
  return scope ? `toonstudio:story-workspace:${encodeURIComponent(scope)}` : null;
}

/** 라우트와 최초 서버 저장이 같은 로컬 대화·버전 문서를 연다. */
export function storyServerWorkspaceId(actorId: string, workId: string): string {
  return JSON.stringify(["stories", actorId, workId, null]);
}

export function createStoryWorkspaceDocument(text = ""): StoryWorkspaceDocument {
  return {
    format: "toonstudio.story", version: 2, id: createSecureRandomUuid(), title: "",
    agentCategory: "webtoon", font: "Pretendard", canvasText: text, splitSourceText: text,
    concepts: [], cuts: [...splitTgStoryIntoCuts(text).cuts], prompt: "", generatedText: "", updatedAt: new Date().toISOString(),
    bodyRevision: 0, generatedBasisRevision: null, cover: null, conversation: [], revisions: [], cloudBinding: null, remixSource: null,
    provenance: "human",
  };
}

export function parseStoryWorkspaceDocument(raw: string, options: { trustedLocalBinding?: boolean } = {}): StoryWorkspaceDocument {
  if (new TextEncoder().encode(raw).byteLength > STORY_BACKUP_MAX_BYTES) throw new Error("스토리 백업 파일이 너무 큽니다.");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error("스토리 백업의 JSON 형식이 올바르지 않습니다. 기존 원본을 보존했습니다."); }
  if (parsed && typeof parsed === "object" && "version" in parsed && parsed.version === 1) {
    parsed = { ...parsed, version: 2, bodyRevision: 0, generatedBasisRevision: null,
      cover: null, conversation: [], revisions: [], cloudBinding: null, remixSource: null, provenance: "human" };
  }
  const result = storyDocumentSchema.safeParse(parsed);
  if (!result.success) throw new Error("지원하지 않거나 손상된 스토리 백업입니다. 기존 원본을 보존했습니다.");
  return { ...result.data, cloudBinding: options.trustedLocalBinding ? result.data.cloudBinding : null };
}

/** 휴대용 백업은 서버 작품을 갱신할 연결 정보를 전달하지 않는다. */
export function serializeStoryWorkspaceBackup(document: StoryWorkspaceDocument): string {
  assertStoryWorkspaceBudget(document);
  return JSON.stringify({ ...document, cloudBinding: null });
}

export function assertStoryWorkspaceBudget(document: StoryWorkspaceDocument): void {
  if (new TextEncoder().encode(JSON.stringify(document)).byteLength > STORY_BACKUP_MAX_BYTES) {
    throw new Error("스토리 백업의 8MB 한도를 넘습니다. 백업을 내려받고 오래된 대화나 버전을 정리해 주세요. 현재 작업은 보존했습니다.");
  }
}

export function serializeStoryCuts(cuts: readonly TgSplitCutItem[]): string {
  return cuts.map((cut) => `[${cut.markerCode}] ${cut.description}`).join("\n-----\n");
}
