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
const storyDocumentSchema = z.object({
  format: z.literal("toonstudio.story"), version: z.literal(1),
  id: z.string().min(1), title: z.string(), agentCategory: z.enum(["webtoon", "novel", "movie"]),
  font: z.enum(TG_SUPPORTED_FONTS), canvasText: z.string(), splitSourceText: z.string(),
  concepts: z.array(conceptSchema).max(32), cuts: z.array(cutSchema).max(10000),
  prompt: z.string(), generatedText: z.string(), updatedAt: z.string().datetime(),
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
});

export type StoryWorkspaceDocument = z.infer<typeof storyDocumentSchema>;
export const STORY_BACKUP_MAX_BYTES = 8 * 1024 * 1024;

export function storyWorkspaceStorageKey(workspaceId?: string): string | null {
  const scope = workspaceId?.trim();
  return scope ? `toonstudio:story-workspace:${encodeURIComponent(scope)}` : null;
}

export function createStoryWorkspaceDocument(text = ""): StoryWorkspaceDocument {
  return {
    format: "toonstudio.story", version: 1, id: createSecureRandomUuid(), title: "",
    agentCategory: "webtoon", font: "Pretendard", canvasText: text, splitSourceText: text,
    concepts: [], cuts: [...splitTgStoryIntoCuts(text).cuts], prompt: "", generatedText: "", updatedAt: new Date().toISOString(),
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
