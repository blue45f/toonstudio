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
  id: z.string().min(1), intent: z.enum(["generate", "continue", "question", "revise"]),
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
const storyFields = z.object({
  format: z.literal("toonstudio.story"), version: z.union([z.literal(2), z.literal(3)]),
  id: z.string().min(1), title: z.string(), agentCategory: z.enum(["webtoon", "novel", "movie"]),
  font: z.enum(TG_SUPPORTED_FONTS), canvasText: z.string(), splitSourceText: z.string(),
  concepts: z.array(conceptSchema).max(32), cuts: z.array(cutSchema).max(10000),
  prompt: z.string(), generatedText: z.string(), updatedAt: z.string().datetime(),
  bodyRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  generatedBasisRevision: z.number().int().nonnegative().nullable(),
  generatedMode: z.enum(["replace", "append"]).default("replace"),
  cover: storyCoverSchema.nullable(),
  conversation: z.array(storyConversationSchema).max(STORY_CONVERSATION_MAX_TURNS),
  revisions: z.array(revisionSchema).max(STORY_REVISION_MAX_COUNT),
  cloudBinding: cloudBindingSchema.nullable(), remixSource: remixSourceSchema.nullable(),
  provenance: z.enum(CREATOR_COMMUNITY_PROVENANCES),
});

// 제목·표지·계정 연결·리믹스 출처는 작품 단위로 유지한다. 본문 관련 값만 캔버스마다 바뀐다.
const canvasFields = storyFields.pick({
  agentCategory: true, font: true, canvasText: true, splitSourceText: true, concepts: true, cuts: true,
  prompt: true, generatedText: true, bodyRevision: true, generatedBasisRevision: true, generatedMode: true,
  conversation: true, revisions: true, provenance: true,
});
export type StoryCanvasContent = z.infer<typeof canvasFields>;

function validateCanvas(value: StoryCanvasContent, context: z.RefinementCtx) {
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
  if ((value.generatedMode === "append" && value.generatedBasisRevision === null)
    || value.generatedBasisRevision !== null && value.generatedBasisRevision > value.bodyRevision
    || value.conversation.some((turn) => turn.basisRevision > value.bodyRevision)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "본문 버전과 대화의 기준 버전이 맞지 않습니다." });
  }
}

export const STORY_CANVAS_LIMIT = 32;
export const STORY_CANVAS_NAME_LIMIT = 60;
const canvasId = z.string().min(1).max(64);
const canvasList = z.object({
  activeId: canvasId,
  entries: z.array(z.object({
    id: canvasId,
    name: z.string().trim().min(1).max(STORY_CANVAS_NAME_LIMIT),
    trashed: z.boolean(),
    content: canvasFields.strict().superRefine(validateCanvas).optional(),
  }).strict()).min(1).max(STORY_CANVAS_LIMIT),
}).strict();
export type StoryCanvasList = z.infer<typeof canvasList>;

// 두 번째 캔버스를 만들거나 이름을 지정하면 v3로 저장한다. v2 독자가 비활성 원고를 버린 채 저장할 수 없게 한다.
const storyDocumentSchema = storyFields.extend({ canvases: canvasList.optional() }).superRefine((value, context) => {
  validateCanvas(value, context);
  const list = value.canvases;
  if ((value.version === 3) !== Boolean(list)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "캔버스 목록과 문서 형식이 맞지 않습니다." });
  }
  if (!list) return;
  const { entries, activeId } = list;
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length
    || new Set(entries.map((entry) => entry.name)).size !== entries.length
    || !entries.some((entry) => entry.id === activeId)
    || entries.some((entry) => entry.id === activeId ? entry.trashed || entry.content !== undefined : !entry.content)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "캔버스 이름, 식별자 또는 본문 위치가 올바르지 않습니다." });
  }
});

export type StoryWorkspaceDocument = z.infer<typeof storyDocumentSchema>;
export function storyCanvasContent(document: StoryWorkspaceDocument): StoryCanvasContent {
  return canvasFields.parse(document);
}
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
    bodyRevision: 0, generatedBasisRevision: null, generatedMode: "replace", cover: null, conversation: [], revisions: [], cloudBinding: null, remixSource: null,
    provenance: "human",
  };
}

export function parseStoryWorkspaceDocument(raw: string, options: { trustedLocalBinding?: boolean } = {}): StoryWorkspaceDocument {
  if (new TextEncoder().encode(raw).byteLength > STORY_BACKUP_MAX_BYTES) throw new Error("스토리 백업 파일이 너무 큽니다.");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error("스토리 백업의 JSON 형식이 올바르지 않습니다. 기존 원본을 보존했습니다."); }
  if (parsed && typeof parsed === "object" && "version" in parsed && parsed.version === 1) {
    parsed = { bodyRevision: 0, generatedBasisRevision: null, conversation: [], revisions: [], ...parsed, version: 2,
      cover: null, cloudBinding: null, remixSource: null, provenance: "human" };
  }
  const result = storyDocumentSchema.safeParse(parsed);
  if (!result.success) throw new Error("지원하지 않거나 손상된 스토리 백업입니다. 기존 원본을 보존했습니다.");
  const document = { ...result.data, cloudBinding: options.trustedLocalBinding ? result.data.cloudBinding : null };
  // 이전 형식의 기본값, 생략된 검토 방식 등을 보충한 최종 문서도 다시 저장할 수 있어야 한다.
  assertStoryWorkspaceBudget(document);
  return document;
}

/** 휴대용 백업은 서버 작품을 갱신할 연결 정보를 전달하지 않는다. */
export function serializeStoryWorkspaceBackup(document: StoryWorkspaceDocument): string {
  assertStoryWorkspaceBudget(document);
  return JSON.stringify({ ...document, cloudBinding: null });
}

function assertBudgetBytes(bytes: number): void {
  if (bytes > STORY_BACKUP_MAX_BYTES) {
    throw new Error("스토리 백업의 8MB 한도를 넘습니다. 백업을 내려받고 오래된 대화나 버전을 정리해 주세요. 현재 작업은 보존했습니다.");
  }
}

export function assertStoryWorkspaceBudget(document: StoryWorkspaceDocument): void {
  assertBudgetBytes(new TextEncoder().encode(JSON.stringify(document)).byteLength);
}

/** 불변 편집 객체만 캐시한다. 저장과 외부 백업 검증은 항상 실제 직렬화 결과를 사용한다. */
export function createStoryEditBudgetGuard() {
  const bounds = new WeakMap<object, number>();
  const exact = new WeakMap<object, number>();
  const encoder = new TextEncoder();
  const bytes = (value: object) => encoder.encode(JSON.stringify(value)).byteLength;
  function upper(value: unknown): number {
    // JSON 문자열은 UTF-16 한 단위당 최대 6바이트(이스케이프), 따옴표 2바이트.
    if (typeof value === "string") return 2 + value.length * 6;
    if (!value || typeof value !== "object") return 32;
    const cached = exact.get(value) ?? bounds.get(value);
    if (cached !== undefined) return cached;
    let total = 2;
    if (Array.isArray(value)) {
      for (const item of value) total += upper(item) + 1;
    } else {
      for (const [key, item] of Object.entries(value)) total += upper(key) + upper(item) + 2;
    }
    bounds.set(value, total);
    return total;
  }
  return (next: StoryWorkspaceDocument) => {
    if (upper(next) <= STORY_BACKUP_MAX_BYTES) return;
    // 한도 부근에서도 바뀌지 않은 표지·휴지통·컷 전체를 입력할 때마다 직렬화하지 않는다.
    const fields: Record<string, unknown> = { ...next };
    let extra = 0;
    for (const [key, value] of Object.entries(fields)) {
      if (!value || typeof value !== "object") continue;
      const size = exact.get(value) ?? bytes(value);
      exact.set(value, size);
      fields[key] = null;
      extra += size - 4; // null을 원본 필드의 바이트 수로 대체
    }
    assertBudgetBytes(bytes(fields) + extra);
  };
}

export function serializeStoryCuts(cuts: readonly TgSplitCutItem[]): string {
  return cuts.map((cut) => `[${cut.markerCode}] ${cut.description}`).join("\n-----\n");
}
