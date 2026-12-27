/**
 * 개인 이미지 키가 없을 때의 무료 이미지 생성 클라이언트 — ToonStudio 서버의 무료 이미지 AI(로그인 필요,
 * 하루 장수 제한)를 부르고, 한국어 등 비라틴 설명은 먼저 무료 텍스트 AI로 영어 프롬프트로 바꾼다.
 * 스튜디오 진입 그래프에 넣지 않으려고 호출부가 사용 시점에 import()로 불러온다. 이 모듈의 함수도 throw하지 않고
 * StudioAiResult를 돌려준다.
 */
import {
  completeStudioServerText,
  generateStudioServerFreeImage,
  STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH,
  type StudioServerFreeImageReference,
} from "../workspace/server-ai-client";

import { aiErrorText } from "./studio-ai-error-i18n";
import { prepareStudioFreeImageReference } from "./studio-ai-free-image-reference";

import type { StudioAiResolvedImageReference, StudioAiResult } from "./studio-ai-client";

/** 라틴 문자·공통 기호 밖의 글자(한글·한자·가나·키릴 등)가 있으면 이미지 모델용 영어 프롬프트로 바꾼다. */
const NON_LATIN_SCRIPT = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
const FREE_IMAGE_PROMPT_SYSTEM = [
  "You turn a webtoon creator's scene request into one English prompt for a text-to-image model.",
  "Keep every concrete detail: subjects, setting, time of day, weather, lighting, mood, colors, camera angle and art style.",
  "Do not add people, captions, text, logos or watermarks that were not asked for, and do not comment or refuse.",
  "Output only the English prompt, at most 120 words, without quotes.",
].join(" ");
const FREE_IMAGE_BATCH_PROMPT_SYSTEM = [
  "You translate each numbered webtoon scene prompt into one English prompt for a text-to-image model.",
  "Keep every concrete detail: characters, continuity anchors, location, time of day, wardrobe, props, weather, lighting, colors, camera angle and art style.",
  "Return ONLY a strict JSON array of English strings with the exact same length and order as the input array, with no markdown fences or extra commentary.",
].join(" ");

export interface FreeImagePromptTranslationOptions {
  readonly translationCache?: Map<string, string>;
  readonly skipTranslation?: boolean;
}

let freeImagePromptSequence = 0;

function nextFreeImagePromptOperationId(): string {
  freeImagePromptSequence += 1;
  const entropy = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${freeImagePromptSequence.toString(36)}`;
  return `free-image-prompt-${entropy}-${freeImagePromptSequence.toString(36)}`.slice(0, 128);
}

function cleanTranslatedEnglishPrompt(raw: string): string | null {
  const cleaned = raw.replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/gu, "").trim();
  return cleaned && !NON_LATIN_SCRIPT.test(cleaned) ? cleaned : null;
}

/**
 * 무료 이미지 모델(FLUX)은 영어 프롬프트를 가장 잘 따른다. 한국어 등 다른 문자로 쓴 설명은 자동 무료 텍스트 AI로
 * 영어 한 문단으로 바꾸고, 바꾸지 못하면(로그인 전·한도 소진·형식 오류) 원문을 그대로 보낸다.
 */
export async function freeImageEnglishPrompt(
  prompt: string,
  signal?: AbortSignal,
  options?: FreeImagePromptTranslationOptions,
): Promise<string> {
  if (!NON_LATIN_SCRIPT.test(prompt)) return prompt;
  const cacheKey = prompt.trim();
  const cached = options?.translationCache?.get(cacheKey);
  if (cached) return cached;
  if (options?.skipTranslation) return prompt;
  const translated = await completeStudioServerText({
    task: "translation",
    promptVersion: 1,
    system: FREE_IMAGE_PROMPT_SYSTEM,
    user: prompt,
    operationId: nextFreeImagePromptOperationId(),
  }, signal);
  if (!translated.ok) return prompt;
  const english = cleanTranslatedEnglishPrompt(translated.data.content);
  if (!english) return prompt;
  options?.translationCache?.set(cacheKey, english);
  return english;
}

function parseBatchPromptJsonArray(content: string, expectedLength: number): readonly string[] | null {
  const stripped = content
    .trim()
    .replace(/^```(?:json)?\s*/iu, "")
    .replace(/\s*```$/u, "")
    .trim();
  try {
    const parsed: unknown = JSON.parse(stripped);
    if (!Array.isArray(parsed) || parsed.length !== expectedLength) return null;
    if (parsed.some((entry) => typeof entry !== "string")) return null;
    return parsed as string[];
  } catch {
    return null;
  }
}

/**
 * Translates unique non-Latin scenario prompts in at most one `/studio-ai/chat` request
 * so multi-scene batches (up to 24 cuts) do not burn 2 rate-limit slots per scene.
 */
export async function translateFreeImageBatchPrompts(
  prompts: readonly string[],
  signal?: AbortSignal,
): Promise<ReadonlyMap<string, string>> {
  const uniqueNonLatin: string[] = [];
  const seen = new Set<string>();
  for (const raw of prompts) {
    const trimmed = raw.trim();
    if (!trimmed || !NON_LATIN_SCRIPT.test(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    uniqueNonLatin.push(trimmed);
  }
  const result = new Map<string, string>();
  if (uniqueNonLatin.length === 0) return result;
  if (uniqueNonLatin.length === 1) {
    const single = uniqueNonLatin[0]!;
    const translated = await freeImageEnglishPrompt(single, signal);
    if (translated !== single) result.set(single, translated);
    return result;
  }
  const translated = await completeStudioServerText({
    task: "translation",
    promptVersion: 1,
    system: FREE_IMAGE_BATCH_PROMPT_SYSTEM,
    user: JSON.stringify(uniqueNonLatin),
    operationId: nextFreeImagePromptOperationId(),
  }, signal);
  if (!translated.ok) return result;
  const parsed = parseBatchPromptJsonArray(translated.data.content, uniqueNonLatin.length);
  if (!parsed) return result;
  for (let index = 0; index < uniqueNonLatin.length; index += 1) {
    const cleaned = cleanTranslatedEnglishPrompt(parsed[index] ?? "");
    if (cleaned) result.set(uniqueNonLatin[index]!, cleaned);
  }
  return result;
}

/**
 * (1-b) 개인 이미지 키가 없을 때의 배경 생성 — ToonStudio 서버의 무료 이미지 AI(로그인 필요,
 * 하루 장수 제한)로 1024×1024 이미지를 만든다. 크기 선택은 무시되고 정사각형으로 돌려준다(호출부가 칸에 맞춰 배치한다).
 */
export async function generateFreeServerBackgroundImage(
  prompt: string,
  opts: {
    signal?: AbortSignal;
    preservePrompt?: boolean;
    translationCache?: Map<string, string>;
    skipTranslation?: boolean;
  } = {}
): Promise<StudioAiResult<{ dataUrl: string; width: number; height: number; model: string }>> {
  const trimmed = prompt.trim();
  if (!trimmed) return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.backgroundPromptRequired", "배경 프롬프트를 입력하세요.") };
  const englishPrompt = await freeImageEnglishPrompt(trimmed, opts.signal, {
    translationCache: opts.translationCache,
    skipTranslation: opts.skipTranslation,
  });
  if (opts.signal?.aborted) {
    return { ok: false, code: "network_error", error: aiErrorText("studio.aiError.client.requestCancelled", "요청이 취소됐어요.") };
  }
  if (opts.preservePrompt && englishPrompt.length > STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH) return promptLimitError();
  const result = await generateStudioServerFreeImage({ prompt: englishPrompt }, opts.signal);
  if (!result.ok) return result;
  return {
    ok: true,
    data: {
      dataUrl: result.data.dataUrl,
      width: result.data.width,
      height: result.data.height,
      model: result.data.model,
    },
  };
}

/** 역할별로 참조에서 가져올 것과 가져오지 않을 것(유료 경로의 역할 분리와 같은 축). */
const FREE_IMAGE_REFERENCE_ROLE_TEXT: Record<StudioAiResolvedImageReference["role"], string> = {
  character: "character reference: keep this character's identity (face, hairstyle, outfit, colors); do not copy its pose, framing or background",
  method: "composition reference: follow only its camera angle, framing and staging; do not copy its characters or art style",
  style: "style reference: follow only its art style, line work and coloring; do not copy its characters or composition",
  prop: "prop reference: preserve this recurring key prop geometry, material and local colors; do not copy character pose or full room background",
  location: "location reference: maintain spatial architecture, lighting mood and environment landmarks; adapt framing cleanly to the cut direction",
};

function promptLimitError(): { ok: false; code: "invalid_input"; error: string } {
  return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.freeImagePromptTooLong", "이미지 설명이 무료 모델의 2,000자 한도를 넘었어요. 설명이나 참조를 줄인 뒤 다시 시도해 주세요. 원문은 그대로 보존했어요.") };
}

function freeImageReferenceLegend(references: readonly StudioAiResolvedImageReference[], preserveLabels = false): string {
  const lines = references.map((reference, index) => {
    const normalizedLabel = reference.label?.replace(/\s+/gu, " ").trim();
    const label = preserveLabels ? normalizedLabel : normalizedLabel?.slice(0, 60);
    return `image ${index}: ${FREE_IMAGE_REFERENCE_ROLE_TEXT[reference.role]}${label ? ` (label: "${label.replace(/"/gu, "'")}")` : ""}.`;
  });
  return ["Reference images:", ...lines].join("\n");
}

/**
 * (1-d) 개인 이미지 키가 없을 때의 캐릭터 일관성 생성 — 기준 캐릭터 이미지를 캐릭터 참조로 보내 같은 캐릭터를
 * 새 상황으로 그린다(1024×1024). 기준 이미지를 읽지 못하면 참조 없는 그림으로 바꿔 그리지 않고 알린다
 * (엉뚱한 캐릭터가 나오지 않게).
 */
export async function generateFreeServerCharacterImage(
  referenceSrc: string,
  situationPrompt: string,
  opts: {
    signal?: AbortSignal;
    maxEdge: number;
    translationCache?: Map<string, string>;
    skipTranslation?: boolean;
  },
): Promise<StudioAiResult<{ dataUrl: string; width: number; height: number; model: string }>> {
  const trimmed = situationPrompt.trim();
  if (!trimmed) return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.characterSituationRequired", "새로 그리고 싶은 상황을 입력하세요.") };
  if (!referenceSrc) return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.characterReferenceRequired", "기준 캐릭터 이미지를 선택하세요.") };
  const reference = await prepareStudioFreeImageReference(referenceSrc, opts.maxEdge);
  if (opts.signal?.aborted) {
    return { ok: false, code: "network_error", error: aiErrorText("studio.aiError.client.requestCancelled", "요청이 취소됐어요.") };
  }
  if (!reference) return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.referenceImageReadFailed", "기준 이미지를 읽지 못했어요.") };
  const englishPrompt = await freeImageEnglishPrompt(trimmed, opts.signal, {
    translationCache: opts.translationCache,
    skipTranslation: opts.skipTranslation,
  });
  if (opts.signal?.aborted) {
    return { ok: false, code: "network_error", error: aiErrorText("studio.aiError.client.requestCancelled", "요청이 취소됐어요.") };
  }
  const legend = `Reference images:\nimage 0: ${FREE_IMAGE_REFERENCE_ROLE_TEXT.character}.`;
  const result = await generateStudioServerFreeImage(
    { prompt: `${legend}\n\nDraw this same character in a new scene: ${englishPrompt}`, references: [reference] },
    opts.signal,
  );
  if (!result.ok) return result;
  return {
    ok: true,
    data: { dataUrl: result.data.dataUrl, width: result.data.width, height: result.data.height, model: result.data.model },
  };
}

/**
 * (1-c) 개인 이미지 키가 없을 때의 캐릭터 참조 생성 — 참조(캐릭터 시트·앞 장면 등)를 상한 크기로 줄여 서버 무료
 * 이미지 AI(FLUX.2 klein)로 보낸다. 참조를 하나도 준비하지 못하면 참조 없는 무료 생성으로 그린다.
 * 프롬프트는 참조 범례(image N의 역할)를 앞에 두어, 길이 상한에서 잘려도 장면 꼬리만 잘리게 한다.
 */
export async function generateFreeServerReferenceImage(
  prompt: string,
  references: readonly StudioAiResolvedImageReference[],
  opts: {
    signal?: AbortSignal;
    maxReferences: number;
    maxEdge: number;
    requireAllReferences?: boolean;
    translationCache?: Map<string, string>;
    skipTranslation?: boolean;
  },
): Promise<StudioAiResult<{ dataUrl: string; width: number; height: number; model: string; referenceCount: number }>> {
  const trimmed = prompt.trim();
  if (!trimmed) return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.backgroundPromptRequired", "배경 프롬프트를 입력하세요.") };
  if (opts.requireAllReferences && references.length > opts.maxReferences) return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.freeImageTooManyReferences", "선택한 참조가 이미지 모델의 한도를 넘었어요. 참조를 줄인 뒤 다시 시도해 주세요.") };
  const usable: StudioAiResolvedImageReference[] = [];
  const payloads: StudioServerFreeImageReference[] = [];
  for (const reference of references.slice(0, Math.max(0, opts.maxReferences))) {
    const payload = await prepareStudioFreeImageReference(reference.dataUrl, opts.maxEdge);
    if (opts.signal?.aborted) break;
    if (!payload) {
      if (opts.requireAllReferences) return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.referenceImageReadFailed", "기준 이미지를 읽지 못했어요.") };
      continue;
    }
    usable.push(reference);
    payloads.push(payload);
  }
  if (opts.signal?.aborted) {
    return { ok: false, code: "network_error", error: aiErrorText("studio.aiError.client.requestCancelled", "요청이 취소됐어요.") };
  }
  if (payloads.length === 0) {
    const plain = await generateFreeServerBackgroundImage(trimmed, {
      signal: opts.signal,
      preservePrompt: opts.requireAllReferences,
      translationCache: opts.translationCache,
      skipTranslation: opts.skipTranslation,
    });
    return plain.ok ? { ok: true, data: { ...plain.data, referenceCount: 0 } } : plain;
  }
  const englishPrompt = await freeImageEnglishPrompt(trimmed, opts.signal, {
    translationCache: opts.translationCache,
    skipTranslation: opts.skipTranslation,
  });
  if (opts.signal?.aborted) {
    return { ok: false, code: "network_error", error: aiErrorText("studio.aiError.client.requestCancelled", "요청이 취소됐어요.") };
  }
  const compiledPrompt = `${freeImageReferenceLegend(usable, opts.requireAllReferences)}\n\nScene: ${englishPrompt}`;
  if (opts.requireAllReferences && compiledPrompt.length > STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH) return promptLimitError();
  const result = await generateStudioServerFreeImage(
    { prompt: compiledPrompt, references: payloads },
    opts.signal,
  );
  if (!result.ok) return result;
  return {
    ok: true,
    data: {
      dataUrl: result.data.dataUrl,
      width: result.data.width,
      height: result.data.height,
      model: result.data.model,
      referenceCount: payloads.length,
    },
  };
}
