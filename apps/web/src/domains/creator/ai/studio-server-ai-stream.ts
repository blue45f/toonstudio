/**
 * 웹 편집기 ↔ `POST /api/studio-ai/chat/stream` 제로포즈 SSE 스트리밍 클라이언트.
 *
 * - `completeStudioServerText`와 동일한 개인 BYOK 우선순위, `Idempotency-Key` 멱등 보장,
 *   추론 전 거절(`FREE_AI_LOGIN_REQUIRED`, `FREE_AI_POOL_EXHAUSTED` 등) 폴백을 유지한다.
 * - 서버 Rust 사이드카(`rust-sidecar`) 또는 TS 폴백(`ts-fallback`)이 송출하는 `meta` → `delta` →
 *   `usage` → `done` SSE 프레임을 멀티바이트 UTF-8 안전 디코더로 즉시 파싱해 첫 토큰 지연을 제거한다.
 * - 첫 `delta` 토큰이 수신된 뒤 스트림이 끊기면 이중 과금·중복 생성을 막기 위해 다른 경로로 재시도하지 않는다.
 */

import { apiFetch, getApiErrorMessage } from "@/platform/api";
import { isOpenRouterConnection } from "@/shared/ai/ai-data-transfer-policy";
import { completeWithUserTextKey } from "@/shared/ai/unified-ai-settings";
import {
  getUserAiSnapshot,
  userAiAutomaticExternalConnectionsForCapability,
  userAiPersonalFirstConnectionsForCapability,
  userAiTextKeyOrderOf,
} from "@/shared/ai/user-ai-store";
import { userAiRoutingSettings, type UserAiResolvedConnection } from "@/shared/ai/user-ai-types";

import {
  canonicalStudioServerAiOperationId,
  STUDIO_SERVER_AI_TIMEOUT_MS,
  type StudioServerAiCompletion,
  type StudioServerAiProvider,
  type StudioServerAiProviderPreference,
  type StudioServerAiResult,
  type StudioServerAiTask,
} from "../workspace/server-ai-client";
import { aiErrorText } from "./studio-ai-error-i18n";

export type StudioAiStreamMode = "rust-sidecar" | "ts-fallback" | "user-byok";

export interface StudioServerAiStreamCallbacks {
  readonly onMeta?: (meta: {
    readonly provider: StudioServerAiProvider;
    readonly model: string;
    readonly failoverFrom: StudioServerAiProvider | null;
    readonly streamMode: StudioAiStreamMode;
  }) => void;
  readonly onDelta?: (deltaText: string, accumulatedText: string) => void;
  readonly onUsage?: (usage: {
    readonly promptTokens: number;
    readonly completionTokens: number;
    readonly totalTokens: number;
  }) => void;
}

export interface StudioServerAiStreamCompletion extends StudioServerAiCompletion {
  readonly streamMode: StudioAiStreamMode;
}

const VALID_PROVIDERS = new Set<StudioServerAiProvider>([
  "anthropic",
  "gemini",
  "qwen",
  "groq",
  "sambanova",
  "zai",
  "mistral",
  "cloudflare",
  "openrouter",
  "siliconflow",
  "deepseek",
  "user",
]);

const PERSONAL_FALLBACK_CODES = new Set([
  "FREE_AI_POOL_EXHAUSTED",
  "FREE_AI_POOL_UNAVAILABLE",
  "PREMIUM_AI_UNAVAILABLE",
  "USER_AI_CONNECTION_REQUIRED",
]);

function asProvider(value: unknown): StudioServerAiProvider | null {
  return typeof value === "string" && VALID_PROVIDERS.has(value as StudioServerAiProvider)
    ? (value as StudioServerAiProvider)
    : null;
}

function loginRequiredMessage(): string {
  return aiErrorText(
    "studio.aiError.server.loginRequired",
    "로그인하면 자동 무료 AI를 바로 사용할 수 있어요. 현재 입력은 그대로 유지돼요. 로그인하지 않으려면 통합 AI 설정에서 개인 무료 API 키를 연결하세요.",
  );
}

function exhaustedMessage(): string {
  return aiErrorText(
    "studio.aiError.server.poolExhausted",
    "현재 사용할 수 있는 자동 무료 AI와 개인 무료 키의 한도가 모두 소진됐어요. 통합 AI 설정에서 다른 무료 경로를 연결하거나 한도가 갱신된 뒤 다시 시도해 주세요.",
  );
}

async function attemptPersonalStreamFallback(
  input: { readonly system: string; readonly user: string },
  operationId: string,
  signal: AbortSignal | undefined,
  connections: readonly UserAiResolvedConnection[],
  callbacks?: StudioServerAiStreamCallbacks,
): Promise<{
  readonly result: StudioServerAiResult<StudioServerAiStreamCompletion>;
  readonly authenticationRejected: boolean;
  readonly truncated: boolean;
  readonly allowProviderHandoff: boolean;
}> {
  const res = await completeWithUserTextKey(input.system, input.user, signal, { connections });
  if (!res.ok) {
    if (["not-configured", "quota-exhausted", "all-free-exhausted"].includes(res.code)) {
      return {
        result: { ok: false, code: "free_exhausted", error: exhaustedMessage() },
        authenticationRejected: false,
        truncated: false,
        allowProviderHandoff: true,
      };
    }
    return {
      result: { ok: false, code: "http_error", error: res.error },
      authenticationRejected: res.code === "authentication",
      truncated: res.truncated === true,
      allowProviderHandoff: true,
    };
  }

  if (!res.truncated) {
    callbacks?.onMeta?.({
      provider: "user",
      model: res.model,
      failoverFrom: null,
      streamMode: "user-byok",
    });
    callbacks?.onDelta?.(res.content, res.content);
  }

  return {
    result: {
      ok: true,
      data: {
        content: res.content,
        provider: "user",
        model: res.model,
        requestId: `byok:${operationId}`.slice(0, 240),
        streamMode: "user-byok",
      },
    },
    authenticationRejected: false,
    truncated: res.truncated,
    allowProviderHandoff: !isOpenRouterConnection(`https://${res.provider}`),
  };
}

interface RawSseEnvelope {
  readonly event?: unknown;
  readonly provider?: unknown;
  readonly model?: unknown;
  readonly failover_from?: unknown;
  readonly text?: unknown;
  readonly usage?: {
    readonly prompt_tokens?: unknown;
    readonly completion_tokens?: unknown;
    readonly total_tokens?: unknown;
  };
  readonly code?: unknown;
}

export async function streamStudioServerText(
  input: {
    readonly task: StudioServerAiTask;
    readonly provider?: StudioServerAiProviderPreference;
    readonly promptVersion: 1;
    readonly system: string;
    readonly user: string;
    readonly operationId?: string;
  },
  callbacks?: StudioServerAiStreamCallbacks,
  signal?: AbortSignal,
): Promise<StudioServerAiResult<StudioServerAiStreamCompletion>> {
  const operationId = canonicalStudioServerAiOperationId(input.operationId);
  if (!operationId) {
    return {
      ok: false,
      code: "invalid_input",
      error: aiErrorText("studio.aiError.server.invalidOperationId", "AI 요청 식별자가 올바르지 않아요."),
    };
  }

  const { operationId: _op, ...requestInput } = input;
  const configuration = getUserAiSnapshot().configuration;
  const routing = userAiRoutingSettings(configuration);
  const personalRoutes = userAiAutomaticExternalConnectionsForCapability("text");
  const personalFirstRoutes = userAiPersonalFirstConnectionsForCapability("text");
  const explicitServerProvider = Boolean(input.provider && input.provider !== "auto");
  const keyOrder = userAiTextKeyOrderOf(routing, personalFirstRoutes);
  const personalFirst = !explicitServerProvider && (keyOrder === "first" || keyOrder === "fixed");
  const attemptedRouteIds = new Set<string>();
  let personalRejection: StudioServerAiResult<StudioServerAiStreamCompletion> | null = null;
  let truncatedPersonal: StudioServerAiResult<StudioServerAiStreamCompletion> | null = null;

  if (personalFirst) {
    for (const route of personalFirstRoutes) attemptedRouteIds.add(route.routeId);
    const attempt = await attemptPersonalStreamFallback(
      input,
      operationId,
      signal,
      personalFirstRoutes,
      callbacks,
    );
    if (attempt.result.ok) {
      if (!attempt.allowProviderHandoff || !attempt.truncated || routing.mode === "manual" || signal?.aborted) {
        return attempt.result;
      }
      truncatedPersonal = attempt.result;
    } else {
      const handOff =
        attempt.result.code === "free_exhausted" || attempt.authenticationRejected || attempt.truncated;
      if (routing.mode === "manual" || !handOff) return attempt.result;
      if (attempt.authenticationRejected || attempt.truncated) personalRejection = attempt.result;
    }
  }

  const completeWithRemainingPersonal = async () => {
    const remaining = personalRoutes.filter((route) => !attemptedRouteIds.has(route.routeId));
    if (remaining.length === 0) return null;
    for (const route of remaining) attemptedRouteIds.add(route.routeId);
    return (await attemptPersonalStreamFallback(input, operationId, signal, remaining, callbacks)).result;
  };

  const requestBody = {
    ...requestInput,
    ...(!explicitServerProvider ? { providerOrder: routing.serverProviderOrder } : {}),
  };

  const timeoutController = new AbortController();
  const timeoutId = globalThis.setTimeout(
    () => timeoutController.abort(new DOMException("AI stream timeout", "TimeoutError")),
    STUDIO_SERVER_AI_TIMEOUT_MS,
  );
  const combinedSignal = signal
    ? AbortSignal.any([signal, timeoutController.signal])
    : timeoutController.signal;

  let firstTokenEmitted = false;
  try {
    const response = await apiFetch("/studio-ai/chat/stream", {
      method: "POST",
      signal: combinedSignal,
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
        "Idempotency-Key": operationId,
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      if (truncatedPersonal) return truncatedPersonal;
      let errPayload: { readonly code?: unknown; readonly message?: unknown } = {};
      try {
        errPayload = (await response.json()) as { readonly code?: unknown; readonly message?: unknown };
      } catch {
        // 비-JSON 오류 응답은 상태 코드 기반 처리
      }
      const code = typeof errPayload.code === "string" ? errPayload.code : undefined;
      if (code === "FREE_AI_LOGIN_REQUIRED" || response.status === 401) {
        const personalResult = await completeWithRemainingPersonal();
        if (personalResult && (personalResult.ok || personalResult.code !== "free_exhausted")) {
          return personalResult;
        }
        if (personalRejection) return personalRejection;
        return { ok: false, code: "login_required", error: loginRequiredMessage() };
      }
      if (code && PERSONAL_FALLBACK_CODES.has(code)) {
        const personalResult = await completeWithRemainingPersonal();
        if (personalResult && (personalResult.ok || personalResult.code !== "free_exhausted")) {
          return personalResult;
        }
        if (personalRejection) return personalRejection;
        if (code === "PREMIUM_AI_UNAVAILABLE") {
          return {
            ok: false,
            code: "http_error",
            error: aiErrorText(
              "studio.aiError.server.premiumUnavailable",
              "ToonStudio 고성능 AI를 지금 쓸 수 없어요. 잠시 후 다시 시도하거나 통합 AI 설정에서 내 API 키를 연결하세요.",
            ),
          };
        }
        return { ok: false, code: "free_exhausted", error: exhaustedMessage() };
      }
      const serverMsg =
        typeof errPayload.message === "string" && errPayload.message.trim()
          ? errPayload.message.trim()
          : aiErrorText("studio.aiError.server.requestFailed", "자동 무료 AI 요청에 실패했어요.");
      return {
        ok: false,
        code: response.status === 400 ? "invalid_input" : "http_error",
        error: serverMsg,
      };
    }

    if (!response.body) {
      return truncatedPersonal ?? {
        ok: false,
        code: "parse_error",
        error: aiErrorText("studio.aiError.server.responseFormatUnconfirmed", "자동 무료 AI 응답 형식을 확인하지 못했어요."),
      };
    }

    const modeHeader = response.headers.get("x-toonstudio-ai-stream-mode")?.toLowerCase();
    const streamMode: StudioAiStreamMode = modeHeader === "ts-fallback" ? "ts-fallback" : "rust-sidecar";
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });

    let pending = "";
    let accumulated = "";
    let resolvedProvider: StudioServerAiProvider = "anthropic";
    let resolvedModel = "unknown";
    let usageSummary:
      | { promptTokens: number; completionTokens: number; totalTokens: number }
      | undefined;
    let sawDone = false;

    try {
      for (;;) {
        const step = await reader.read();
        if (step.done) {
          pending += decoder.decode();
          break;
        }
        pending += decoder.decode(step.value, { stream: true });
        let nl = pending.indexOf("\n");
        while (nl !== -1) {
          const line = pending.slice(0, nl).replace(/\r$/u, "");
          pending = pending.slice(nl + 1);
          nl = pending.indexOf("\n");

          if (!line.startsWith("data:")) continue;
          const jsonSlice = line.slice(5).trim();
          if (!jsonSlice) continue;

          const frame = JSON.parse(jsonSlice) as RawSseEnvelope;
          if (frame.event === "meta") {
            const p = asProvider(frame.provider);
            if (p) resolvedProvider = p;
            if (typeof frame.model === "string" && frame.model.trim()) {
              resolvedModel = frame.model.trim();
            }
            callbacks?.onMeta?.({
              provider: resolvedProvider,
              model: resolvedModel,
              failoverFrom: asProvider(frame.failover_from),
              streamMode,
            });
          } else if (frame.event === "delta" && typeof frame.text === "string" && frame.text.length > 0) {
            firstTokenEmitted = true;
            accumulated += frame.text;
            callbacks?.onDelta?.(frame.text, accumulated);
          } else if (frame.event === "usage" && frame.usage) {
            const promptTokens = Number(frame.usage.prompt_tokens ?? 0);
            const completionTokens = Number(frame.usage.completion_tokens ?? 0);
            const totalTokens = Number(frame.usage.total_tokens ?? promptTokens + completionTokens);
            usageSummary = { promptTokens, completionTokens, totalTokens };
            callbacks?.onUsage?.(usageSummary);
          } else if (frame.event === "done") {
            sawDone = true;
          } else if (frame.event === "error") {
            return {
              ok: false,
              code: "network_error",
              error: aiErrorText(
                "studio.aiError.server.streamInterruptedNoRetry",
                "AI 스트리밍 응답이 중간에 끊어졌어요. 중복 과금을 막기 위해 자동 재전송하지 않았어요.",
              ),
            };
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (!sawDone || accumulated.trim().length === 0) {
      if (!firstTokenEmitted && truncatedPersonal) return truncatedPersonal;
      return {
        ok: false,
        code: firstTokenEmitted ? "network_error" : "parse_error",
        error: firstTokenEmitted
          ? aiErrorText(
              "studio.aiError.server.streamInterruptedNoRetry",
              "AI 스트리밍 응답이 중간에 끊어졌어요. 중복 과금을 막기 위해 자동 재전송하지 않았어요.",
            )
          : aiErrorText(
              "studio.aiError.server.responseFormatUnconfirmed",
              "자동 무료 AI 응답 형식을 확인하지 못했어요.",
            ),
      };
    }

    return {
      ok: true,
      data: {
        content: accumulated,
        provider: resolvedProvider,
        model: resolvedModel,
        requestId: operationId,
        streamMode,
        ...(usageSummary ? { usage: usageSummary } : {}),
      },
    };
  } catch (error) {
    if (!firstTokenEmitted && truncatedPersonal) return truncatedPersonal;
    if (signal?.aborted) {
      return {
        ok: false,
        code: "network_error",
        error: aiErrorText(
          "studio.aiError.server.requestCancelledNoRetry",
          "AI 요청이 취소됐어요. 같은 요청을 다른 공급자로 자동 재전송하지 않았어요.",
        ),
      };
    }
    return {
      ok: false,
      code: "network_error",
      error: await getApiErrorMessage(
        error,
        aiErrorText("studio.aiError.server.requestFailed", "자동 무료 AI 요청에 실패했어요."),
      ),
    };
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}
