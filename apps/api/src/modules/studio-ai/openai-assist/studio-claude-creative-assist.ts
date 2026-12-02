import {
  STUDIO_AI_PREMIUM_API_VERSION,
  STUDIO_AI_PREMIUM_MAX_OUTPUT_TOKENS,
  STUDIO_AI_PREMIUM_MESSAGES_URL,
  studioAiPremiumModelSupportsEffort,
} from "../studio-ai-messages-translate";
import {
  resolveStudioAiAnthropicApiKey,
  resolveStudioAiClaudeChatModel,
  resolveStudioAiPremiumConfig,
  type StudioAiPremiumLimits,
} from "../studio-ai-premium-config";
import { studioAiPremiumBudgetExhausted } from "../studio-ai-premium-failure";
import { resolveStudioAiTimeoutMs } from "../studio-ai-provider";

import type { EnvLike } from "./studio-openai-guardrails";

export const DEFAULT_CLAUDE_CREATIVE_ASSIST_MODEL = "claude-sonnet-5-5" as const;
const MAX_CLAUDE_RESPONSE_BYTES = 1_048_576;
const MAX_THINKING_HEADROOM_TOKENS = 2_000;

export interface ClaudeCreativeAssistRequest<T> {
  readonly actorIdentifier: string;
  readonly systemInstruction: string;
  readonly userPrompt: string;
  readonly schemaSpec: { readonly name: string; readonly schema: Record<string, unknown> };
  readonly maxOutputTokens: number;
  readonly parse: (rawContent: string) => T;
}

export interface ClaudeCreativeAssistUsage {
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
}

export type ClaudeCreativeAssistOutcome<T> =
  | {
      readonly ok: true;
      readonly provider: "anthropic";
      readonly model: string;
      readonly structured: T;
      readonly usage: ClaudeCreativeAssistUsage;
    }
  | {
      readonly ok: false;
      readonly aborted?: boolean;
      readonly reason: string;
      readonly httpStatus: number | null;
    };

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu);
  return fenced ? fenced[1].trim() : trimmed;
}

function toSafeInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : 0;
}

function extractTextFromAnthropicPayload(payload: unknown): {
  readonly text: string;
  readonly model: string | null;
  readonly stopReason: string | null;
  readonly usage: ClaudeCreativeAssistUsage;
} | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  const contentBlocks = Array.isArray(record.content) ? record.content : [];
  const text = contentBlocks
    .flatMap((block) => {
      if (!block || typeof block !== "object" || Array.isArray(block)) return [];
      const b = block as Record<string, unknown>;
      return b.type === "text" && typeof b.text === "string" ? [b.text] : [];
    })
    .join("\n")
    .trim();

  const usageObj =
    record.usage && typeof record.usage === "object" && !Array.isArray(record.usage)
      ? (record.usage as Record<string, unknown>)
      : {};
  const promptTokens =
    toSafeInt(usageObj.input_tokens)
    + toSafeInt(usageObj.cache_read_input_tokens)
    + toSafeInt(usageObj.cache_creation_input_tokens);
  const completionTokens = toSafeInt(usageObj.output_tokens);
  const totalTokens = promptTokens + completionTokens;
  const model =
    typeof record.model === "string" && record.model.trim()
      ? record.model.trim().slice(0, 120)
      : null;
  const stopReason = typeof record.stop_reason === "string" ? record.stop_reason : null;
  return {
    text,
    model,
    stopReason,
    usage: { promptTokens, completionTokens, totalTokens },
  };
}

/**
 * 창작 도우미 경로용 Claude(기본 claude-sonnet-5-5) 일일 안전 예산 가드.
 * 외부 DB 원장 없이도 단일 프로세스 내 사용자·전체 일일 상한을 지킨다.
 */
export class ClaudeCreativeAssistBudgetGuard {
  private utcDay = "";
  private readonly userRequests = new Map<string, number>();
  private globalRequests = 0;
  private globalTokens = 0;

  private syncDay(nowMs: number): void {
    const today = new Date(nowMs).toISOString().slice(0, 10);
    if (this.utcDay !== today) {
      this.utcDay = today;
      this.userRequests.clear();
      this.globalRequests = 0;
      this.globalTokens = 0;
    }
  }

  allows(actorIdentifier: string, limits: StudioAiPremiumLimits, nowMs = Date.now()): boolean {
    this.syncDay(nowMs);
    if (limits.userDailyRequests <= 0 || limits.globalDailyRequests <= 0 || limits.globalDailyTokens <= 0) {
      return false;
    }
    const userUsed = this.userRequests.get(actorIdentifier) ?? 0;
    return (
      userUsed < limits.userDailyRequests
      && this.globalRequests < limits.globalDailyRequests
      && this.globalTokens < limits.globalDailyTokens
    );
  }

  record(actorIdentifier: string, tokens: number, nowMs = Date.now()): void {
    this.syncDay(nowMs);
    this.userRequests.set(actorIdentifier, (this.userRequests.get(actorIdentifier) ?? 0) + 1);
    this.globalRequests += 1;
    this.globalTokens += Math.max(0, Math.trunc(tokens));
  }
}

export function resolveClaudeCreativeAssistModel(env: EnvLike): string {
  return resolveStudioAiClaudeChatModel(env);
}

/**
 * Claude (claude-sonnet-5-5 또는 환경변수 지정 모델) 1순위 구조화 추론.
 * 키 미설정·예산 소진·일시 오류·JSON 검증 실패 시 절대 500을 던지지 않고
 * 안전한 실패 사유를 돌려주어 무료 풀/결정론적 코치 폴백으로 이어지게 한다.
 */
export async function tryClaudeCreativeAssist<T>(
  request: ClaudeCreativeAssistRequest<T>,
  options: {
    readonly env?: EnvLike;
    readonly fetchImpl?: typeof fetch;
    readonly signal?: AbortSignal;
    readonly nowMs?: number;
    readonly budgetGuard?: ClaudeCreativeAssistBudgetGuard;
  } = {},
): Promise<ClaudeCreativeAssistOutcome<T>> {
  const env = options.env ?? process.env;
  const apiKey = resolveStudioAiAnthropicApiKey(env);
  const premium = resolveStudioAiPremiumConfig(env);
  if (!apiKey || !premium.configured || !premium.automatic) {
    return { ok: false, reason: "claude_unconfigured_or_disabled", httpStatus: null };
  }

  const nowMs = options.nowMs ?? Date.now();
  if (options.budgetGuard && !options.budgetGuard.allows(request.actorIdentifier, premium.limits, nowMs)) {
    return { ok: false, reason: "claude_daily_budget_exhausted", httpStatus: null };
  }

  if (options.signal?.aborted) {
    return { ok: false, aborted: true, reason: "client_aborted", httpStatus: 499 };
  }

  const model = resolveClaudeCreativeAssistModel(env);
  const maxTokens = Math.min(
    STUDIO_AI_PREMIUM_MAX_OUTPUT_TOKENS,
    Math.max(256, request.maxOutputTokens) + (studioAiPremiumModelSupportsEffort(model) ? MAX_THINKING_HEADROOM_TOKENS : 0),
  );
  const timeoutMs = resolveStudioAiTimeoutMs("anthropic", env);
  const fetchFn = options.fetchImpl ?? fetch;

  const headers: Record<string, string> = {
    "x-api-key": apiKey,
    "anthropic-version": STUDIO_AI_PREMIUM_API_VERSION,
    "Content-Type": "application/json",
    ...(premium.workspaceId ? { "anthropic-workspace-id": premium.workspaceId } : {}),
  };

  const controller = new AbortController();
  const onAbort = () => {
    if (!controller.signal.aborted) controller.abort();
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    if (!controller.signal.aborted) controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchFn(STUDIO_AI_PREMIUM_MESSAGES_URL, {
      method: "POST",
      redirect: "error",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system: `${request.systemInstruction}\n\n반드시 요청된 JSON 스키마에 맞는 유효한 단일 JSON 객체만 출력하세요.`,
        messages: [{ role: "user", content: request.userPrompt }],
        output_config: {
          ...(studioAiPremiumModelSupportsEffort(model) ? { effort: "low" as const } : {}),
          format: { type: "json_schema" as const, schema: request.schemaSpec.schema },
        },
      }),
    });

    if (!response.ok) {
      let errorPayload: unknown = null;
      try {
        const text = (await response.text()).slice(0, 4096);
        errorPayload = JSON.parse(text) as unknown;
      } catch {
        errorPayload = null;
      }
      const budgetExhausted = studioAiPremiumBudgetExhausted(response.status, errorPayload);
      return {
        ok: false,
        reason: budgetExhausted ? "claude_budget_exhausted" : `claude_http_${response.status}`,
        httpStatus: response.status,
      };
    }

    const rawBody = await response.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_CLAUDE_RESPONSE_BYTES) {
      return { ok: false, reason: "claude_response_too_large", httpStatus: response.status };
    }
    const parsedJson = JSON.parse(rawBody) as unknown;
    const extracted = extractTextFromAnthropicPayload(parsedJson);
    if (!extracted || !extracted.text) {
      return { ok: false, reason: "claude_empty_response", httpStatus: response.status };
    }
    if (extracted.stopReason && extracted.stopReason !== "end_turn") {
      return { ok: false, reason: `claude_incomplete_${extracted.stopReason}`, httpStatus: response.status };
    }

    options.budgetGuard?.record(
      request.actorIdentifier,
      extracted.usage.totalTokens > 0 ? extracted.usage.totalTokens : maxTokens,
      nowMs,
    );

    const cleaned = stripJsonCodeFences(extracted.text);
    const structured = request.parse(cleaned);
    return {
      ok: true,
      provider: "anthropic",
      model: extracted.model ?? model,
      structured,
      usage: extracted.usage,
    };
  } catch (error) {
    if (options.signal?.aborted) {
      return { ok: false, aborted: true, reason: "client_aborted", httpStatus: 499 };
    }
    const isAbort = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      reason: isAbort ? "claude_timeout" : "claude_upstream_failed",
      httpStatus: null,
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
