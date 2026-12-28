/**
 * 모호한 자연어 입력에 한해 Chrome 온디바이스 Gemini Nano를 선택적으로 보조 호출한다.
 *
 * - 결정론 신뢰도가 충분하거나 파괴적 명령일 때는 절대 호출하지 않는다.
 * - `chrome-builtin-gemini-nano.ts`의 `probeChromeGeminiNanoCapabilities`로
 *   `prompt === "available"`이 확인될 때만 실행하며, 실패·미지원·중단 시
 *   오류와 네트워크 요청 없이(0건) 결정론 후보로 조용히 폴백한다.
 * - 출력은 비파괴 허용 목록(`NATURAL_COMMAND_INTENT_SPECS`) ID만 채택한다.
 */

import { probeChromeGeminiNanoCapabilities } from "@/shared/ai/chrome-builtin-gemini-nano";
import { generativeAiOffSignal, isGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

import { NATURAL_COMMAND_INTENT_SPECS } from "./natural-command-intent-catalog";
import {
  buildNaturalIntentCandidateById,
  isDestructiveNaturalCommand,
  type NaturalCommandParseResult,
  type NaturalIntentActionCandidate,
} from "./natural-command-intent-parser";

interface OnDeviceLanguageModelSession {
  readonly prompt: (
    input: string,
    opts?: { readonly signal?: AbortSignal; readonly responseConstraint?: unknown },
  ) => Promise<string>;
  readonly destroy?: () => void;
  readonly close?: () => void;
}

interface OnDeviceLanguageModelApi {
  readonly create?: (opts?: { readonly signal?: AbortSignal }) => Promise<OnDeviceLanguageModelSession>;
}

interface OnDeviceIntentAssistResult {
  readonly usedOnDeviceModel: boolean;
  readonly candidates: readonly NaturalIntentActionCandidate[];
}

const SAFE_INTENT_ID_LIST: readonly string[] = Object.freeze(
  NATURAL_COMMAND_INTENT_SPECS.map((spec) => spec.id),
);
const SAFE_INTENT_ID_SET: ReadonlySet<string> = new Set(SAFE_INTENT_ID_LIST);

const INTENT_PICK_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["intentIds"],
  properties: {
    intentIds: {
      type: "array",
      items: { type: "string", enum: SAFE_INTENT_ID_LIST },
      maxItems: 3,
    },
  },
});

const CATALOG_PROMPT_LINES = NATURAL_COMMAND_INTENT_SPECS
  .map((spec) => `- ${spec.id}: ${spec.titleKo} (${spec.titleEn})`)
  .join("\n");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function resolveLanguageModelApi(host: unknown): OnDeviceLanguageModelApi | null {
  try {
    if (!isRecord(host)) return null;
    if (isRecord(host.LanguageModel) && typeof host.LanguageModel.create === "function") {
      return host.LanguageModel as OnDeviceLanguageModelApi;
    }
    if (isRecord(host.ai) && isRecord(host.ai.languageModel) && typeof host.ai.languageModel.create === "function") {
      return host.ai.languageModel as OnDeviceLanguageModelApi;
    }
  } catch {
    return null;
  }
  return null;
}

function extractAllowlistedIntentIds(raw: string): readonly string[] {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  try {
    const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
    if (!isRecord(parsed) || !Array.isArray(parsed.intentIds)) return [];
    const unique: string[] = [];
    for (const item of parsed.intentIds) {
      if (typeof item === "string" && SAFE_INTENT_ID_SET.has(item) && !unique.includes(item)) {
        unique.push(item);
        if (unique.length >= 3) break;
      }
    }
    return unique;
  } catch {
    return [];
  }
}

/**
 * 결정론 파서가 모호할 때만 온디바이스 Gemini Nano로 상위 1~3개 안전 후보를 보강한다.
 */
export async function assistAmbiguousNaturalIntentOnDevice(
  query: string,
  parsed: NaturalCommandParseResult,
  options?: { readonly signal?: AbortSignal; readonly host?: unknown },
): Promise<OnDeviceIntentAssistResult> {
  const fallback: OnDeviceIntentAssistResult = {
    usedOnDeviceModel: false,
    candidates: parsed.candidates,
  };

  if (
    parsed.isDestructive
    || !parsed.ambiguous
    || isDestructiveNaturalCommand(query)
    || !isGenerativeAiOn()
    || options?.signal?.aborted
  ) {
    return fallback;
  }

  const host = options?.host ?? globalThis;
  let session: OnDeviceLanguageModelSession | null = null;
  try {
    const capabilities = await probeChromeGeminiNanoCapabilities(host);
    // 이미 기기에 준비된 온디바이스 모델만 조용히 사용한다(자동 다운로드·네트워크 호출 금지).
    if (capabilities.prompt !== "available" || options?.signal?.aborted) {
      return fallback;
    }

    const api = resolveLanguageModelApi(host);
    if (!api?.create) return fallback;

    const signal = generativeAiOffSignal(options?.signal);
    session = await api.create({ signal });
    if (signal.aborted) return fallback;

    const promptText = [
      "Select up to 3 matching non-destructive intent IDs for the creator request.",
      "Reply with JSON only: {\"intentIds\":[\"id1\"]}.",
      "Allowed IDs:",
      CATALOG_PROMPT_LINES,
      `Request: ${query.trim().slice(0, 160)}`,
    ].join("\n");

    let rawResponse = "";
    try {
      rawResponse = await session.prompt(promptText, { signal, responseConstraint: INTENT_PICK_SCHEMA });
    } catch {
      if (signal.aborted) return fallback;
      rawResponse = await session.prompt(promptText, { signal });
    }

    const pickedIds = extractAllowlistedIntentIds(rawResponse);
    if (pickedIds.length === 0) return fallback;

    const merged: NaturalIntentActionCandidate[] = [];
    const seenIds = new Set<string>();
    for (const id of pickedIds) {
      const existing = parsed.candidates.find((candidate) => candidate.id === id);
      const candidate = existing
        ? { ...existing, source: "on-device-gemini-nano" as const, score: Math.max(existing.score, 78) }
        : buildNaturalIntentCandidateById(id, query, "on-device-gemini-nano");
      if (candidate && !seenIds.has(candidate.id)) {
        seenIds.add(candidate.id);
        merged.push(candidate);
      }
    }
    for (const candidate of parsed.candidates) {
      if (merged.length >= 3) break;
      if (!seenIds.has(candidate.id)) {
        seenIds.add(candidate.id);
        merged.push(candidate);
      }
    }

    return {
      usedOnDeviceModel: merged.length > 0,
      candidates: merged.slice(0, 3),
    };
  } catch {
    return fallback;
  } finally {
    try {
      if (typeof session?.destroy === "function") session.destroy();
      else if (typeof session?.close === "function") session.close();
    } catch {
      /* 온디바이스 세션 정리 오류 무시 */
    }
  }
}
