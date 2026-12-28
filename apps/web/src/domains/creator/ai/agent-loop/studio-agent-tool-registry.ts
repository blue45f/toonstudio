import { z } from "zod";

import { isStudioAiCreditLimit } from "@toonstudio/contracts/studio-ai-credit-limit";
import { isStudioAiComicDirectorSessionTitle } from "@toonstudio/contracts/studio-ai-comic-director-limits";
import { findStudioComicArtStyle } from "@toonstudio/contracts/studio-comic-art-styles";
import { StudioComicWorldDocumentSchema } from "@toonstudio/contracts/studio-comic-world";
import { redactCreatorSensitiveText } from "@toonstudio/contracts/studio-pii-redactor";
import { STORY_TOOL_LANGUAGES, normalizeStoryToolInput } from "@toonstudio/contracts/studio-story-tool-input";
import { buildStoryToolPrompt, StoryToolPromptLimitError } from "@toonstudio/contracts/studio-story-tool-prompts";

import { checkStudioGenerationPrompt, type GenerationPromptCheck } from "../generation-safety";
import type { StudioAiAssistToolId } from "../studio-ai-assist-ux";
import {
  planStudioAiExecutionPreflight,
  type StudioAiExecutionPreflight,
} from "../studio-ai-execution-preflight";

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

/** 브라우저 전용 도구 위험 분류. 노드/파일 시스템 모듈을 절대 가져오지 않는다. */
export type StudioAgentToolRiskClass =
  | "read-only"
  | "local-mutation"
  | "remote-billable";

export const RISK_CLASS_BADGE_KO: Readonly<Record<StudioAgentToolRiskClass, string>> =
  Object.freeze({
    "read-only": "읽기",
    "local-mutation": "로컬",
    "remote-billable": "외부",
  });

export const AGENT_TOOL_NAMES = [
  "studio.local.preflight_check",
  "studio.local.reverse_check",
  "studio.local.assemble_storyboard_cuts",
  "studio.account.status",
  "studio.account.list_projects",
  "studio.account.list_sessions",
  "studio.account.get_session",
  "studio.account.get_world",
  "studio.account.save_world",
  "studio.account.save_story",
  "studio.account.generate_text",
] as const;

export type StudioAgentToolName = (typeof AGENT_TOOL_NAMES)[number];

const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u;
const OPERATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/u;
const MAX_REVISION_BASE = 2_147_483_646;
const STORY_LANGUAGE_IDS = STORY_TOOL_LANGUAGES.map((entry) => entry.id) as [
  (typeof STORY_TOOL_LANGUAGES)[number]["id"],
  ...(typeof STORY_TOOL_LANGUAGES)[number]["id"][],
];

const safeIdSchema = z.string().regex(SAFE_ID_PATTERN, "식별자 형식이 올바르지 않아요.");
const operationIdSchema = z
  .string()
  .regex(OPERATION_ID_PATTERN, "operationId는 16~128자 영문/숫자/기호여야 해요.");
const dryRunSchema = z.boolean().optional();
const languageSchema = z.enum(STORY_LANGUAGE_IDS);
const assistToolSchema = z.enum(["background", "character", "composition", "dialogue", "palette"]);

const LocalPreflightInputSchema = z
  .object({
    prompt: z.string().max(4000),
    activeTool: assistToolSchema,
    imageConfigured: z.boolean().default(false),
    freeImageConfigured: z.boolean().default(false),
    freeReferenceImageConfigured: z.boolean().default(false),
    textConfigured: z.boolean().default(false),
    connectionLabel: z.string().max(120).default("연결 상태 미확인"),
    connectionOk: z.boolean().default(false),
    dryRun: dryRunSchema,
  })
  .strict();

const LocalReverseCheckInputSchema = z
  .object({
    scriptText: z.string().max(12_000),
    dryRun: dryRunSchema,
  })
  .strict();

const LocalAssembleStoryboardCutsInputSchema = z
  .object({
    operationId: operationIdSchema,
    scriptText: z
      .string()
      .max(12_000)
      .refine((value) => value.trim().length > 0, "조립할 장면 대본을 입력해 주세요."),
    mode: z.enum(["append", "replace"]).default("append"),
    canvasWidth: z.number().int().min(320).max(4096).optional(),
    sceneCountHint: z.number().int().min(2).max(10).optional(),
    dryRun: dryRunSchema,
  })
  .strict();

const EmptyAccountInputSchema = z
  .object({
    dryRun: dryRunSchema,
  })
  .strict();

const ListSessionsInputSchema = z
  .object({
    limit: z.number().int().min(1).max(100).optional(),
    dryRun: dryRunSchema,
  })
  .strict();

const GetSessionInputSchema = z
  .object({
    sessionId: safeIdSchema,
    dryRun: dryRunSchema,
  })
  .strict();

const SaveWorldInputSchema = z
  .object({
    operationId: operationIdSchema,
    expectedOwnerId: safeIdSchema,
    baseRevision: z.number().int().min(0).max(MAX_REVISION_BASE),
    document: StudioComicWorldDocumentSchema,
    dryRun: dryRunSchema,
  })
  .strict();

const SaveStoryInputSchema = z
  .object({
    operationId: operationIdSchema,
    sessionId: safeIdSchema,
    expectedRevision: z.number().int().min(0).max(MAX_REVISION_BASE),
    title: z
      .string()
      .refine(isStudioAiComicDirectorSessionTitle, "세션 제목은 1~160자여야 해요."),
    storyText: z
      .string()
      .max(12_000)
      .refine((value) => value.trim().length > 0, "원고 본문을 입력해 주세요."),
    language: languageSchema,
    artStyleId: z
      .string()
      .refine((value) => findStudioComicArtStyle(value) !== null, "지원하지 않는 화풍 ID예요."),
    dryRun: dryRunSchema,
  })
  .strict();

const GenerateTextInputSchema = z
  .object({
    operationId: operationIdSchema,
    presetId: z.string().min(1).max(100),
    language: languageSchema,
    values: z
      .record(z.string().min(1).max(64), z.string().max(12_000))
      .refine((entries) => Object.keys(entries).length <= 16, "입력 항목은 최대 16개까지 허용해요."),
    maxCredits: z
      .number()
      .refine(isStudioAiCreditLimit, "크레딧 상한은 0 이상의 정수여야 해요."),
    dryRun: dryRunSchema,
  })
  .strict();

export interface StudioAgentToolDefinition {
  readonly name: StudioAgentToolName;
  readonly labelKo: string;
  readonly descriptionKo: string;
  readonly targetLabelKo: string;
  readonly riskClass: StudioAgentToolRiskClass;
  readonly scope: "local" | "account";
  readonly mutation: boolean;
  readonly requiresDryRun: boolean;
  readonly requiresExpectedRevision: boolean;
  readonly requiresExternalConsent: boolean;
  readonly requiresCreditLimit: boolean;
  readonly mcpContract: boolean;
  readonly inputSchema: z.ZodType<Record<string, unknown>>;
}

function defineTool(def: StudioAgentToolDefinition): StudioAgentToolDefinition {
  return Object.freeze(def);
}

export const AGENT_TOOL_REGISTRY: Readonly<Record<StudioAgentToolName, StudioAgentToolDefinition>> =
  Object.freeze({
    "studio.local.preflight_check": defineTool({
      name: "studio.local.preflight_check",
      labelKo: "실행 전 안전 점검",
      descriptionKo: "현재 도구 연결 상태와 프롬프트 1차 안전 점검을 기기 안에서 확인해요.",
      targetLabelKo: "기기 안 설정·지시문",
      riskClass: "read-only",
      scope: "local",
      mutation: false,
      requiresDryRun: false,
      requiresExpectedRevision: false,
      requiresExternalConsent: false,
      requiresCreditLimit: false,
      mcpContract: false,
      inputSchema: LocalPreflightInputSchema,
    }),
    "studio.local.reverse_check": defineTool({
      name: "studio.local.reverse_check",
      labelKo: "지시문·개인정보 구조 점검",
      descriptionKo: "줄 수·대사 턴·개인정보 마스킹 건수를 기기 안에서만 분석해요.",
      targetLabelKo: "입력 텍스트(전송 없음)",
      riskClass: "read-only",
      scope: "local",
      mutation: false,
      requiresDryRun: false,
      requiresExpectedRevision: false,
      requiresExternalConsent: false,
      requiresCreditLimit: false,
      mcpContract: false,
      inputSchema: LocalReverseCheckInputSchema,
    }),
    "studio.local.assemble_storyboard_cuts": defineTool({
      name: "studio.local.assemble_storyboard_cuts",
      labelKo: "초안 → 캔버스 콘티 컷 조립",
      descriptionKo: "대본·초안을 컷 프레임, 매칭 배경, 포즈 가이드, 말풍선으로 비파괴 조립해요. 미리보기 승인 후 적용하며 원클릭 되돌리기를 지원해요.",
      targetLabelKo: "현재 페이지 캔버스(기기 안 · ₩0)",
      riskClass: "local-mutation",
      scope: "local",
      mutation: true,
      requiresDryRun: true,
      requiresExpectedRevision: false,
      requiresExternalConsent: false,
      requiresCreditLimit: false,
      mcpContract: false,
      inputSchema: LocalAssembleStoryboardCutsInputSchema,
    }),
    "studio.account.status": defineTool({
      name: "studio.account.status",
      labelKo: "계정·크레딧 상한 확인",
      descriptionKo: "연결한 계정과 서버의 요청별 크레딧 상한 집행 여부를 확인해요. 토큰은 반환하지 않아요.",
      targetLabelKo: "내 ToonStudio 계정 상태",
      riskClass: "read-only",
      scope: "account",
      mutation: false,
      requiresDryRun: false,
      requiresExpectedRevision: false,
      requiresExternalConsent: false,
      requiresCreditLimit: false,
      mcpContract: true,
      inputSchema: EmptyAccountInputSchema,
    }),
    "studio.account.list_projects": defineTool({
      name: "studio.account.list_projects",
      labelKo: "계정 작품 목록 조회",
      descriptionKo: "현재 계정의 서버 작품 이어가기 목록을 읽어요.",
      targetLabelKo: "내 계정 작품 목록",
      riskClass: "read-only",
      scope: "account",
      mutation: false,
      requiresDryRun: false,
      requiresExpectedRevision: false,
      requiresExternalConsent: false,
      requiresCreditLimit: false,
      mcpContract: true,
      inputSchema: EmptyAccountInputSchema,
    }),
    "studio.account.list_sessions": defineTool({
      name: "studio.account.list_sessions",
      labelKo: "콘티 세션 목록 조회",
      descriptionKo: "현재 계정의 코믹 디렉터 세션 목록을 읽어요.",
      targetLabelKo: "내 계정 콘티 세션 목록",
      riskClass: "read-only",
      scope: "account",
      mutation: false,
      requiresDryRun: false,
      requiresExpectedRevision: false,
      requiresExternalConsent: false,
      requiresCreditLimit: false,
      mcpContract: true,
      inputSchema: ListSessionsInputSchema,
    }),
    "studio.account.get_session": defineTool({
      name: "studio.account.get_session",
      labelKo: "콘티 세션·revision 조회",
      descriptionKo: "소유한 콘티 세션과 현재 서버 revision을 읽어요.",
      targetLabelKo: "선택한 콘티 세션",
      riskClass: "read-only",
      scope: "account",
      mutation: false,
      requiresDryRun: false,
      requiresExpectedRevision: false,
      requiresExternalConsent: false,
      requiresCreditLimit: false,
      mcpContract: true,
      inputSchema: GetSessionInputSchema,
    }),
    "studio.account.get_world": defineTool({
      name: "studio.account.get_world",
      labelKo: "세계관 자료실 조회",
      descriptionKo: "장소·규칙 정본과 현재 revision을 읽어요. 외부 전송 권리를 자동 승인하지 않아요.",
      targetLabelKo: "내 계정 세계관 자료실",
      riskClass: "read-only",
      scope: "account",
      mutation: false,
      requiresDryRun: false,
      requiresExpectedRevision: false,
      requiresExternalConsent: false,
      requiresCreditLimit: false,
      mcpContract: true,
      inputSchema: EmptyAccountInputSchema,
    }),
    "studio.account.save_world": defineTool({
      name: "studio.account.save_world",
      labelKo: "세계관 문서 저장",
      descriptionKo: "baseRevision이 일치할 때만 세계관 문서를 저장해요. 충돌 시 덮어쓰지 않아요.",
      targetLabelKo: "내 계정 세계관 정본",
      riskClass: "local-mutation",
      scope: "account",
      mutation: true,
      requiresDryRun: true,
      requiresExpectedRevision: true,
      requiresExternalConsent: false,
      requiresCreditLimit: false,
      mcpContract: true,
      inputSchema: SaveWorldInputSchema,
    }),
    "studio.account.save_story": defineTool({
      name: "studio.account.save_story",
      labelKo: "콘티 원고 저장",
      descriptionKo: "expectedRevision이 일치할 때만 원고·언어·화풍을 저장해요. 기존 승인은 무효화돼요.",
      targetLabelKo: "내 계정 콘티 세션",
      riskClass: "local-mutation",
      scope: "account",
      mutation: true,
      requiresDryRun: true,
      requiresExpectedRevision: true,
      requiresExternalConsent: false,
      requiresCreditLimit: false,
      mcpContract: true,
      inputSchema: SaveStoryInputSchema,
    }),
    "studio.account.generate_text": defineTool({
      name: "studio.account.generate_text",
      labelKo: "집필 AI 텍스트 생성",
      descriptionKo: "공용 집필 프리셋으로 서버 AI를 호출해요. 전송 동의와 maxCredits 상한이 필수예요.",
      targetLabelKo: "외부 텍스트 AI 제공자",
      riskClass: "remote-billable",
      scope: "account",
      mutation: true,
      requiresDryRun: true,
      requiresExpectedRevision: false,
      requiresExternalConsent: true,
      requiresCreditLimit: true,
      mcpContract: true,
      inputSchema: GenerateTextInputSchema,
    }),
  });

export function getAgentToolDefinition(name: StudioAgentToolName): StudioAgentToolDefinition {
  return AGENT_TOOL_REGISTRY[name];
}

export function listAgentTools(): readonly StudioAgentToolDefinition[] {
  return AGENT_TOOL_NAMES.map((name) => AGENT_TOOL_REGISTRY[name]);
}

export function createAgentOperationId(): string {
  return `agent-op-${createSecureRandomUuid()}`;
}

export type ValidateAgentToolResult =
  | { readonly ok: true; readonly value: Record<string, unknown> }
  | { readonly ok: false; readonly code: "invalid_arguments"; readonly messageKo: string };

export function validateAgentToolInput(
  name: StudioAgentToolName,
  args: unknown,
): ValidateAgentToolResult {
  const def = AGENT_TOOL_REGISTRY[name];
  const parsed = def.inputSchema.safeParse(args);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message;
    return {
      ok: false,
      code: "invalid_arguments",
      messageKo: first ? `입력 검증 실패: ${first}` : "도구 입력 형식이 올바르지 않아요.",
    };
  }
  return { ok: true, value: parsed.data };
}

export type CompiledStoryPromptResult =
  | {
      readonly ok: true;
      readonly system: string;
      readonly user: string;
      readonly presetId: string;
      readonly language: (typeof STORY_TOOL_LANGUAGES)[number]["id"];
      readonly inputRedacted: boolean;
      readonly redactedCount: number;
      readonly userCharCount: number;
    }
  | {
      readonly ok: false;
      readonly code: "invalid_writing_input" | "invalid_redacted_input" | "prompt_limit";
      readonly messageKo: string;
    };

/** account-tools.mjs와 같은 계약으로 입력 검증·개인정보 마스킹·프롬프트 컴파일을 수행한다. */
export function compileStoryPromptForAgent(input: {
  readonly presetId: string;
  readonly language: string;
  readonly values: Readonly<Record<string, string>>;
}): CompiledStoryPromptResult {
  const normalized = normalizeStoryToolInput(input.presetId, {
    language: input.language,
    values: input.values,
  });
  if (!normalized.ok) {
    return {
      ok: false,
      code: "invalid_writing_input",
      messageKo: normalized.issues[0]?.messageKo ?? "집필 도구 입력을 확인해 주세요.",
    };
  }
  let redactedCount = 0;
  const sanitizedValues: Record<string, string> = {};
  for (const [key, value] of Object.entries(normalized.value.values)) {
    const redacted = redactCreatorSensitiveText(value);
    redactedCount += redacted.redactedCount;
    sanitizedValues[key] = redacted.sanitizedText;
  }
  const checked = normalizeStoryToolInput(normalized.value.presetId, {
    language: normalized.value.language,
    values: sanitizedValues,
  });
  if (!checked.ok) {
    return {
      ok: false,
      code: "invalid_redacted_input",
      messageKo: checked.issues[0]?.messageKo ?? "마스킹 후 입력이 올바르지 않아요.",
    };
  }
  try {
    const prompt = buildStoryToolPrompt(checked.value);
    return {
      ok: true,
      system: prompt.system,
      user: prompt.user,
      presetId: prompt.presetId,
      language: prompt.language,
      inputRedacted: redactedCount > 0,
      redactedCount,
      userCharCount: prompt.user.length,
    };
  } catch (cause) {
    if (cause instanceof StoryToolPromptLimitError) {
      return {
        ok: false,
        code: "prompt_limit",
        messageKo: `프롬프트(${cause.part}) 길이가 한도(${cause.maxLength}자)를 넘었어요.`,
      };
    }
    return {
      ok: false,
      code: "prompt_limit",
      messageKo: "프롬프트를 준비하지 못했어요.",
    };
  }
}

export interface LocalPreflightCheckResult {
  readonly safety: GenerationPromptCheck;
  readonly preflight: StudioAiExecutionPreflight;
}

export function runLocalPreflightCheck(input: {
  readonly prompt: string;
  readonly activeTool: StudioAiAssistToolId;
  readonly imageConfigured: boolean;
  readonly freeImageConfigured?: boolean;
  readonly freeReferenceImageConfigured?: boolean;
  readonly textConfigured: boolean;
  readonly connectionLabel: string;
  readonly connectionOk: boolean;
}): LocalPreflightCheckResult {
  return {
    safety: checkStudioGenerationPrompt(input.prompt),
    preflight: planStudioAiExecutionPreflight(input),
  };
}

export interface LocalReverseCheckResult {
  readonly charCount: number;
  readonly lineCount: number;
  readonly dialogueLineCount: number;
  readonly redactedPiiCount: number;
  readonly safetyVerdict: GenerationPromptCheck["verdict"];
  readonly summaryKo: string;
}

/** 네트워크 호출 없이 대사/지문 구조와 개인정보 포함 여부만 점검한다. */
export function runLocalReverseCheck(scriptText: string): LocalReverseCheckResult {
  const trimmed = scriptText.trim();
  const lines = trimmed ? trimmed.split(/\r?\n/u).filter((line) => line.trim().length > 0) : [];
  const dialogueLineCount = lines.filter((line) =>
    /[:："]|"|“|”|「|」/u.test(line),
  ).length;
  const redacted = redactCreatorSensitiveText(trimmed);
  const safety = checkStudioGenerationPrompt(trimmed);
  const parts = [
    `총 ${trimmed.length}자`,
    `줄 ${lines.length}개`,
    `대사 추정 ${dialogueLineCount}줄`,
  ];
  if (redacted.redactedCount > 0) {
    parts.push(`민감 정보 후보 ${redacted.redactedCount}건(전송 전 자동 가림)`);
  }
  return {
    charCount: trimmed.length,
    lineCount: lines.length,
    dialogueLineCount,
    redactedPiiCount: redacted.redactedCount,
    safetyVerdict: safety.verdict,
    summaryKo: parts.join(" · "),
  };
}
