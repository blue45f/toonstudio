import {
  BadGatewayException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";

import type { ApprovedDialoguePair } from "@toonstudio/contracts/studio-approved-dialogue-review";

import { StudioOpenAiAssistIdempotency, type CreativeAssistSendBoundary } from "./openai-assist/studio-openai-assist-idempotency";
import { prepareApprovedDialogueReview } from "./openai-assist/approved-dialogue-review";
import { buildDeterministicAssistResult } from "./openai-assist/studio-assist-deterministic-fallback";
import {
  ClaudeCreativeAssistBudgetGuard,
  resolveClaudeCreativeAssistModel,
  tryClaudeCreativeAssist,
} from "./openai-assist/studio-claude-creative-assist";
import { resolveStudioAiPremiumConfig } from "./studio-ai-premium-config";
import { checkScrollEndingEvidence, withoutUnverifiedEndingScore } from "./openai-assist/studio-scroll-ending-evidence";
import {
  DEFAULT_OPENAI_MODEL,
  isOpenAiFreeShareModel,
  isOpenAiReasoningModel,
  redactCreatorSensitiveText,
  resolveStudioOpenAiCreativeConfig,
  StudioOpenAiRateLimiter,
  type EnvLike,
} from "./openai-assist/studio-openai-guardrails";
import {
  buildModeSystemInstruction,
  MODE_JSON_SCHEMAS,
  STUDIO_OPENAI_MODE_DESCRIPTORS,
} from "./openai-assist/studio-openai-prompt-catalog";
import {
  StudioFreeAiZeroBillRouter,
  type ZeroBillFreeQuotaStatusReport,
} from "./studio-free-ai-zero-bill-router";
import {
  StudioLoraGpuQuotaGuard,
  type LoraAdmissionResult,
  type LoraGpuAdmissionRequest,
  type LoraGpuQuotaStatusReport,
} from "./studio-lora-gpu-quota-guard";
import {
  validateAssistModeStructuredOutput,
  type OpenAiAssistStructuredResult,
  type StudioOpenAiAssistMode,
  type StudioOpenAiCreativeAssistRequest,
} from "./studio-openai-creative-assist.dto";

export {
  redactCreatorSensitiveText,
  resolveStudioOpenAiCreativeConfig,
  StudioOpenAiRateLimiter,
  type RateLimitReservation,
  type RedactedCreatorText,
  type StudioOpenAiCreativeConfig,
} from "./openai-assist/studio-openai-guardrails";

const OPENAI_CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions";
const MAX_OUTPUT_TOKENS = 1_400;
const NON_REASONING_LONG_OUTPUT_TOKENS = 3_200;
const REASONING_MODEL_MIN_OUTPUT_TOKENS = 4_000;
const REASONING_MODEL_COMPLEX_OUTPUT_TOKENS = 6_000;
const COMPLEX_REASONING_ASSIST_MODES: ReadonlySet<StudioOpenAiAssistMode> = new Set([
  "mcp-workflow-macro",
]);
const MULTI_RECORD_NON_REASONING_MODES: ReadonlySet<StudioOpenAiAssistMode> = new Set([
  "script-to-cuts",
  "continuity-plot-audit",
  "localization-glossary-check",
]);
const LONG_INPUT_OUTPUT_HEADROOM_CHARS = 800;
const MAX_ERROR_BODY_BYTES = 8_192;
const PRE_INFERENCE_RATE_LIMIT_CODES = new Set([
  "rate_limit_exceeded", "insufficient_quota", "billing_hard_limit_reached",
  "credit_balance_exhausted", "project_spend_limit_exceeded", "organization_spend_limit_exceeded",
]);

interface OpenAiRequestOptions {
  readonly env?: EnvLike;
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}

interface StructuredCompletion<T> {
  readonly systemInstruction: string;
  readonly schemaSpec: { readonly name: string; readonly schema: Record<string, unknown> };
  readonly userPrompt: string;
  readonly piiRedactedCount: number;
  readonly maxOutputTokens: number;
  readonly assistMode?: StudioOpenAiAssistMode;
  readonly rawInputLength?: number;
  readonly parse: (content: string) => T;
}

@Injectable()
export class StudioOpenAiCreativeAssistService {
  private readonly rateLimiter = new StudioOpenAiRateLimiter();
  private readonly claudeBudgetGuard = new ClaudeCreativeAssistBudgetGuard();
  private readonly zeroBillRouter: StudioFreeAiZeroBillRouter;
  private readonly loraGpuQuotaGuard: StudioLoraGpuQuotaGuard;

  constructor(
    zeroBillRouter?: StudioFreeAiZeroBillRouter,
    private readonly idempotency: StudioOpenAiAssistIdempotency = new StudioOpenAiAssistIdempotency(),
    loraGpuQuotaGuard?: StudioLoraGpuQuotaGuard,
  ) {
    this.zeroBillRouter = zeroBillRouter ?? new StudioFreeAiZeroBillRouter();
    this.loraGpuQuotaGuard = loraGpuQuotaGuard ?? new StudioLoraGpuQuotaGuard();
  }

  listModes() {
    return {
      totalModes: STUDIO_OPENAI_MODE_DESCRIPTORS.length,
      providerBilledUsd: null,
      costUsdGuaranteed: "$0.00" as const,
      paidBillingBlocked: true as const,
      modes: STUDIO_OPENAI_MODE_DESCRIPTORS,
    };
  }

  freeQuotaStatus(
    env: EnvLike = process.env,
    nowMs = Date.now(),
  ): ZeroBillFreeQuotaStatusReport {
    return this.zeroBillRouter.getFreeQuotaStatus(env, nowMs);
  }

  loraQuotaStatus(nowMs = Date.now()): LoraGpuQuotaStatusReport {
    return this.loraGpuQuotaGuard.getQuotaStatusSummary(nowMs);
  }

  evaluateLoraEligibility(
    request: LoraGpuAdmissionRequest,
    nowMs = Date.now(),
  ): LoraAdmissionResult {
    return this.loraGpuQuotaGuard.admitGpuJob(request, nowMs);
  }

  status(env: EnvLike = process.env) {
    const config = resolveStudioOpenAiCreativeConfig(env);
    const premium = resolveStudioAiPremiumConfig(env);
    const claudePrimaryActive = premium.configured && premium.automatic;
    const freeQuota = this.zeroBillRouter.getFreeQuotaStatus(env);
    const effectiveConfigured = claudePrimaryActive || config.configured;
    const effectiveProvider = claudePrimaryActive ? "anthropic" : "openai";
    const effectiveModel = claudePrimaryActive
      ? resolveClaudeCreativeAssistModel(env)
      : config.configured || config.modelConfigurationError === "retired"
        ? config.model
        : DEFAULT_OPENAI_MODEL;

    return {
      configured: effectiveConfigured,
      provider: effectiveProvider,
      model: effectiveModel,
      modelConfigurationError: claudePrimaryActive ? null : config.modelConfigurationError,
      keyLocation: "server-env-only" as const,
      storeData: false as const,
      piiMasking: true as const,
      // 계정의 잔액·자동 충전 설정을 조회하지 않으므로 과금 차단 여부는 미확인이다.
      autoBillingDisabled: null,
      modes: STUDIO_OPENAI_MODE_DESCRIPTORS,
      freeQuotaSummary: {
        guaranteedZeroCostLabel: freeQuota.guaranteedZeroCostLabel,
        providerBilledUsd: freeQuota.providerBilledUsd,
        paidBillingBlocked: freeQuota.paidBillingBlocked,
        safetyCutoffRatio: freeQuota.safetyCutoffRatio,
        activeCloudCount: freeQuota.summary.activeCloudCount,
        localFallbackReady: freeQuota.summary.localFallbackReady,
      },
      limits: {
        burstPerMinute: config.limits.burstPerMinute,
        hourlyRequests: config.limits.hourlyRequests,
        dailyRequests: config.limits.dailyRequests,
        maxInputChars: 6_000,
      },
      setupNoticeKo: claudePrimaryActive
        ? `서버에 Claude 기본 연결(${effectiveModel})이 설정되어 있어 우선 호출하며, 실패 시 무료 AI 풀과 로컬 코치로 자동 전환해요.`
        : config.modelConfigurationError === "retired"
          ? `설정된 OpenAI 모델(${config.model})은 서비스가 종료되어 호출을 차단했어요. 지원 모델을 확인해 서버 설정을 변경해야 해요.`
          : config.configured
            ? "서버 로컬 환경변수(OPENAI_API_KEY)가 설정되어 있어요. 응답 저장 비활성화(store: false)로 요청하며, 계정 잔액과 자동 충전 설정은 별도로 확인해야 해요."
            : "현재 서버 로컬 환경변수에 ANTHROPIC_API_KEY 또는 OPENAI_API_KEY가 설정되어 있지 않아요. 키 없이도 기획·편집·내보내기와 로컬 창작 코치는 그대로 작동해요.",
    };
  }

  async assistWithZeroBillCascade(
    actorIdentifier: string | null,
    input: StudioOpenAiCreativeAssistRequest,
    options: {
      readonly env?: EnvLike;
      readonly signal?: AbortSignal;
      readonly fetchImpl?: typeof fetch;
      readonly nowMs?: number;
      readonly localOnly?: boolean;
      readonly preConsumedQuota?: { readonly remainingDaily: number; readonly release: () => void };
      readonly skipClaudePrimary?: boolean;
    } = {},
  ) {
    const env = options.env ?? process.env;
    const config = resolveStudioOpenAiCreativeConfig(env);

    if (options.signal?.aborted) {
      throw new HttpException(
        { code: "CLIENT_ABORTED", message: "요청이 취소되었어요." },
        499,
      );
    }

    const effectiveLocalOnly = options.localOnly === true || !actorIdentifier;
    const quota =
      options.preConsumedQuota
      ?? (actorIdentifier
        ? this.rateLimiter.consume(actorIdentifier, config.limits, options.nowMs)
        : { remainingDaily: config.limits.dailyRequests, release: () => undefined });

    const { userPrompt, piiRedactedCount, maskedInput } = this.prepareMaskedUserPrompt(input);
    const schemaSpec = MODE_JSON_SCHEMAS[input.mode];
    const systemInstruction = buildModeSystemInstruction(input.mode);

    if (!effectiveLocalOnly && actorIdentifier && options.skipClaudePrimary !== true) {
      const claudeResult = await tryClaudeCreativeAssist(
        {
          actorIdentifier,
          systemInstruction,
          userPrompt,
          schemaSpec,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          parse: (raw) => this.parseModeOutput(input.mode, raw, maskedInput.inputText),
        },
        {
          env,
          fetchImpl: options.fetchImpl,
          signal: options.signal,
          nowMs: options.nowMs,
          budgetGuard: this.claudeBudgetGuard,
        },
      );
      if (!claudeResult.ok && claudeResult.aborted) {
        quota.release();
        throw new HttpException(
          { code: "CLIENT_ABORTED", message: "요청이 취소되었어요." },
          499,
        );
      }
      if (claudeResult.ok) {
        return {
          provider: claudeResult.provider,
          providerTier: "cloud-free" as const,
          providerBilledUsd: null,
          model: claudeResult.model,
          result: claudeResult.structured,
          costGuaranteedZeroUsd: 0 as const,
          paidBillingBlocked: true as const,
          privacy: {
            storeData: false as const,
            piiRedactedCount,
          },
          quota: {
            remainingDaily: quota.remainingDaily,
            dailyLimit: config.limits.dailyRequests,
          },
          usage: claudeResult.usage,
          attempts: [],
        };
      }
    }

    const cascade = await this.zeroBillRouter.executeCascade(
      {
        systemInstruction,
        userPrompt,
        jsonSchema: schemaSpec,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        localOnly: effectiveLocalOnly,
        allowLocalDeterministicFallback: true,
        localDeterministicOutput: () => JSON.stringify(buildDeterministicAssistResult(input.mode, maskedInput).data),
      },
      {
        env,
        fetchImpl: options.fetchImpl,
        signal: options.signal,
        nowMs: options.nowMs,
        validateContent: (raw) => {
          try {
            return validateAssistModeStructuredOutput(input.mode, JSON.parse(raw)) !== null;
          } catch {
            return false;
          }
        },
      },
    );

    if (!cascade.ok) {
      quota.release();
      if (cascade.errorCode === "CLIENT_ABORTED") {
        throw new HttpException(
          { code: "CLIENT_ABORTED", message: "요청이 취소되었어요." },
          499,
        );
      }
      throw new HttpException(
        {
          code: cascade.errorCode ?? "FREE_AI_CASCADE_BLOCKED",
          message:
            cascade.errorMessageKo ??
            "무료 AI 할당량 보호 한도에 도달해 유료 전환 없이 중단했어요.",
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    let structured: OpenAiAssistStructuredResult;
    try {
      structured = this.parseModeOutput(input.mode, cascade.content, maskedInput.inputText);
    } catch (error) {
      quota.release();
      throw error;
    }

    return {
      provider: cascade.providerId,
      providerTier: cascade.providerTier,
      providerBilledUsd: null,
      model: cascade.model,
      result: structured,
      costGuaranteedZeroUsd: 0 as const,
      paidBillingBlocked: true as const,
      privacy: {
        storeData: false as const,
        piiRedactedCount,
      },
      quota: {
        remainingDaily: quota.remainingDaily,
        dailyLimit: config.limits.dailyRequests,
      },
      usage: cascade.usage,
      attempts: cascade.attempts,
    };
  }

  async assist(
    actorIdentifier: string,
    input: StudioOpenAiCreativeAssistRequest,
    options: OpenAiRequestOptions & { readonly idempotencyKey?: unknown } = {},
  ) {
    if (input.allowZeroBillCascade === true) {
      return this.assistWithZeroBillCascade(actorIdentifier, input, options);
    }

    const env = options.env ?? process.env;
    const config = resolveStudioOpenAiCreativeConfig(env);
    const prepared = this.prepareMaskedUserPrompt(input);
    const complete = async (boundary?: CreativeAssistSendBoundary) => {
      const quota = this.rateLimiter.consume(actorIdentifier, config.limits);
      const claudeOutcome = await tryClaudeCreativeAssist(
        {
          actorIdentifier,
          systemInstruction: buildModeSystemInstruction(input.mode),
          userPrompt: prepared.userPrompt,
          schemaSpec: MODE_JSON_SCHEMAS[input.mode],
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          parse: (raw) => this.parseModeOutput(input.mode, raw, prepared.maskedInput.inputText),
        },
        {
          env,
          fetchImpl: options.fetchImpl,
          signal: options.signal,
          budgetGuard: this.claudeBudgetGuard,
        },
      );
      if (!claudeOutcome.ok && claudeOutcome.aborted) {
        quota.release();
        throw new HttpException(
          { code: "CLIENT_ABORTED", message: "요청이 취소되었어요." },
          499,
        );
      }
      if (claudeOutcome.ok) {
        boundary?.dispatched();
        return {
          provider: claudeOutcome.provider,
          model: claudeOutcome.model,
          result: claudeOutcome.structured,
          privacy: {
            storeData: false as const,
            piiRedactedCount: prepared.piiRedactedCount,
          },
          quota: {
            remainingDaily: quota.remainingDaily,
            dailyLimit: config.limits.dailyRequests,
          },
          usage: claudeOutcome.usage,
        };
      }

      if (config.configured) {
        return this.requestStructuredCompletion(actorIdentifier, {
          ...prepared,
          systemInstruction: buildModeSystemInstruction(input.mode),
          schemaSpec: MODE_JSON_SCHEMAS[input.mode],
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          assistMode: input.mode,
          rawInputLength: input.inputText.length,
          parse: (raw) => this.parseModeOutput(input.mode, raw, prepared.maskedInput.inputText),
        }, options, boundary, quota);
      }

      if (
        claudeOutcome.reason !== "claude_unconfigured_or_disabled"
        || this.zeroBillRouter.getFreeQuotaStatus(env).summary.activeCloudCount > 0
      ) {
        // Claude가 일시 오류·예산 소진으로 거절되거나 무료 클라우드 풀이 활성화된 경우 500 대신 무료 풀 + 로컬 코치로 안전 폴백한다.
        return this.assistWithZeroBillCascade(actorIdentifier, input, {
          ...options,
          preConsumedQuota: quota,
          skipClaudePrimary: true,
        });
      }

      quota.release();
      throw new ServiceUnavailableException({
        code: "OPENAI_API_KEY_NOT_CONFIGURED",
        message:
          "서버에 AI API 키가 아직 설정되지 않았어요. 서버 측 .env.local에 ANTHROPIC_API_KEY 또는 OPENAI_API_KEY를 추가한 뒤 다시 실행해 주세요.",
      });
    };
    return options.idempotencyKey === undefined ? complete()
      : this.idempotency.run(actorIdentifier, input, options.idempotencyKey, complete);
  }

  reviewApprovedDialogue(actorIdentifier: string, input: ApprovedDialoguePair, options: OpenAiRequestOptions = {}) {
    return this.requestStructuredCompletion(actorIdentifier, prepareApprovedDialogueReview(input), options);
  }

  private async requestStructuredCompletion<T>(
    actorIdentifier: string,
    completion: StructuredCompletion<T>,
    options: OpenAiRequestOptions,
    boundary?: CreativeAssistSendBoundary,
    preConsumedQuota?: { readonly remainingDaily: number; readonly release: () => void },
  ) {
    const env = options.env ?? process.env;
    const config = resolveStudioOpenAiCreativeConfig(env);
    if (!config.configured) {
      preConsumedQuota?.release();
      throw new ServiceUnavailableException({
        code: "OPENAI_API_KEY_NOT_CONFIGURED",
        message:
          "서버에 OpenAI API 키(OPENAI_API_KEY)가 아직 설정되지 않았어요. 서버 측 .env.local에 키를 추가한 뒤 다시 실행해 주세요.",
      });
    }

    if (config.modelConfigurationError === "retired") {
      preConsumedQuota?.release();
      throw new ServiceUnavailableException({
        code: "OPENAI_MODEL_RETIRED",
        message:
          "설정된 OpenAI 모델은 서비스가 종료되어 호출하지 않았어요. 지원 모델을 확인해 서버 설정을 변경해 주세요.",
      });
    }

    if (options.signal?.aborted) {
      preConsumedQuota?.release();
      throw new HttpException(
        { code: "CLIENT_ABORTED", message: "요청이 취소되었어요." },
        499,
      );
    }

    const quota = preConsumedQuota ?? this.rateLimiter.consume(actorIdentifier, config.limits);
    const { systemInstruction, userPrompt, piiRedactedCount, schemaSpec } = completion;

    const headers: Record<string, string> = {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    };
    if (config.organizationId) headers["OpenAI-Organization"] = config.organizationId;
    if (config.projectId) headers["OpenAI-Project"] = config.projectId;

    const controller = new AbortController();
    let timedOut = false;
    const onClientAbort = () => {
      if (!controller.signal.aborted) controller.abort();
    };
    options.signal?.addEventListener("abort", onClientAbort, { once: true });
    if (options.signal?.aborted) onClientAbort();
    const timer = setTimeout(() => {
      timedOut = true;
      if (!controller.signal.aborted) controller.abort();
    }, config.timeoutMs);

    const fetchFn = options.fetchImpl ?? fetch;
    try {
      let response: Response;
      let responseText: string;
      const reasoningModel = isOpenAiReasoningModel(config.model);
      const rawInputLength = completion.rawInputLength ?? completion.userPrompt.length;
      const isLongInput = rawInputLength >= LONG_INPUT_OUTPUT_HEADROOM_CHARS;
      const isComplexReasoningMode =
        reasoningModel &&
        completion.assistMode !== undefined &&
        (COMPLEX_REASONING_ASSIST_MODES.has(completion.assistMode) ||
          (isLongInput && MULTI_RECORD_NON_REASONING_MODES.has(completion.assistMode)));
      const needsLongNonReasoningOutput = !reasoningModel && isLongInput;
      const baseMaxTokens = Math.max(1, completion.maxOutputTokens);
      const maxCompletionTokens = reasoningModel
        ? Math.max(
            baseMaxTokens,
            isComplexReasoningMode
              ? REASONING_MODEL_COMPLEX_OUTPUT_TOKENS
              : REASONING_MODEL_MIN_OUTPUT_TOKENS,
          )
        : needsLongNonReasoningOutput
          ? Math.max(baseMaxTokens, NON_REASONING_LONG_OUTPUT_TOKENS)
          : baseMaxTokens;
      if (boundary) {
        try {
          await boundary.authorize();
          if (controller.signal.aborted) {
            throw new HttpException(timedOut
              ? { code: "OPENAI_TIMEOUT", message: "요청 전 대기 시간이 지났어요." }
              : { code: "CLIENT_ABORTED", message: "요청이 취소되었어요." }, timedOut ? 504 : 499);
          }
        } catch (cause) {
          quota.release();
          throw cause;
        }
      }
      try {
        const requestInit: RequestInit = {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: config.model,
            store: false,
            ...(reasoningModel ? { reasoning_effort: "low" } : { temperature: 0.65 }),
            max_completion_tokens: maxCompletionTokens,
            messages: [
              { role: "system", content: systemInstruction },
              { role: "user", content: userPrompt },
            ],
            response_format: {
              type: "json_schema",
              json_schema: {
                name: schemaSpec.name,
                strict: true,
                schema: schemaSpec.schema,
              },
            },
          }),
          signal: controller.signal,
        };
        boundary?.dispatched();
        response = await fetchFn(OPENAI_CHAT_COMPLETIONS_URL, requestInit);
        // fetch가 헤더를 받은 뒤에도 본문 완료까지 같은 timeout/취소 신호를 유지한다.
        responseText = await response.text();
      } catch {
        quota.release();
        if (timedOut) {
          throw new GatewayTimeoutException({
            code: "OPENAI_TIMEOUT",
            message: "OpenAI 응답이 지연되어 요청을 중단했어요. 입력 길이를 조금 줄여 다시 시도해 주세요.",
          });
        }
        if (options.signal?.aborted) {
          throw new HttpException(
            { code: "CLIENT_ABORTED", message: "요청이 취소되었어요." },
            499,
          );
        }
        throw new BadGatewayException({
          code: "OPENAI_NETWORK_ERROR",
          message: "OpenAI 서버와 연결하지 못했어요. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.",
        });
      }

      if (!response.ok) {
        if (response.status >= 500 || response.status === 401 || response.status === 403) {
          quota.release();
        }
        const errorCode = this.readSafeOpenAiErrorCode(responseText);
        if (response.status === 401 || response.status === 403 ||
            (response.status === 429 && errorCode && PRE_INFERENCE_RATE_LIMIT_CODES.has(errorCode))) {
          boundary?.rejectedBeforeInference();
        }
        if (isOpenAiFreeShareModel(config.model) && (response.status === 402 || response.status === 429)) {
          this.zeroBillRouter.blockProviderUntilUtcMidnight(
            "openai-free-share",
            response.status === 402
              ? "http_402_payment_required"
              : errorCode === "insufficient_quota"
                ? "insufficient_quota"
                : errorCode === "billing_hard_limit_reached"
                  ? "billing_hard_limit"
                  : "http_429_rate_limit",
          );
        }
        throw this.mapUpstreamHttpError(response.status, errorCode);
      }

      let payload: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(responseText);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
        payload = parsed as Record<string, unknown>;
      } catch {
        quota.release();
        throw new BadGatewayException({
          code: "OPENAI_INVALID_JSON",
          message: "OpenAI 응답 형식을 읽지 못했어요. 잠시 후 다시 시도해 주세요.",
        });
      }

      const usageRecord =
        payload.usage && typeof payload.usage === "object"
          ? (payload.usage as Record<string, unknown>)
          : {};
      const totalTokens =
        typeof usageRecord.total_tokens === "number" ? usageRecord.total_tokens : 0;
      if (isOpenAiFreeShareModel(config.model)) {
        this.zeroBillRouter.recordProviderUsage("openai-free-share", totalTokens, env);
      }

      const choices = Array.isArray(payload.choices) ? payload.choices : [];
      const firstChoice = (choices[0] ?? {}) as {
        finish_reason?: unknown;
        message?: { content?: unknown; refusal?: unknown };
      };

      if (typeof firstChoice.message?.refusal === "string" && firstChoice.message.refusal.trim()) {
        throw new UnprocessableEntityException({
          code: "OPENAI_SAFETY_REFUSAL",
          message: "안전 정책에 따라 이 내용은 변환할 수 없어요. 표현을 조금 바꾸어 다시 시도해 주세요.",
        });
      }
      if (firstChoice.finish_reason === "length") {
        quota.release();
        throw new BadGatewayException({
          code: "OPENAI_OUTPUT_TRUNCATED",
          message: "답변이 길어 중간에 잘렸어요. 한 장면이나 짧은 문단 단위로 나누어 요청해 주세요.",
        });
      }

      const rawContent = firstChoice.message?.content;
      if (typeof rawContent !== "string" || !rawContent.trim()) {
        quota.release();
        throw new BadGatewayException({
          code: "OPENAI_EMPTY_RESPONSE",
          message: "OpenAI에서 빈 답변이 돌아왔어요. 잠시 후 다시 시도해 주세요.",
        });
      }

      let structured: T;
      try {
        structured = completion.parse(rawContent);
      } catch (error) {
        quota.release();
        throw error;
      }

      return {
        provider: "openai" as const,
        model:
          typeof payload.model === "string" && payload.model.trim()
            ? payload.model.trim().slice(0, 120)
            : config.model,
        result: structured,
        privacy: {
          storeData: false as const,
          piiRedactedCount,
        },
        quota: {
          remainingDaily: quota.remainingDaily,
          dailyLimit: config.limits.dailyRequests,
        },
        usage: {
          promptTokens:
            typeof usageRecord.prompt_tokens === "number" ? usageRecord.prompt_tokens : 0,
          completionTokens:
            typeof usageRecord.completion_tokens === "number" ? usageRecord.completion_tokens : 0,
          totalTokens,
        },
      };
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onClientAbort);
    }
  }

  private prepareMaskedUserPrompt(input: StudioOpenAiCreativeAssistRequest): {
    readonly userPrompt: string;
    readonly maskedInput: Pick<StudioOpenAiCreativeAssistRequest, "inputText" | "projectTitle" | "genreOrTone">;
    readonly piiRedactedCount: number;
  } {
    const redactedInput = redactCreatorSensitiveText(input.inputText);
    const redactedTitle = input.projectTitle
      ? redactCreatorSensitiveText(input.projectTitle)
      : { sanitizedText: "", redactedCount: 0 };
    const redactedTone = input.genreOrTone
      ? redactCreatorSensitiveText(input.genreOrTone)
      : { sanitizedText: "", redactedCount: 0 };
    const piiRedactedCount =
      redactedInput.redactedCount + redactedTitle.redactedCount + redactedTone.redactedCount;

    const contextLines = [
      redactedTitle.sanitizedText ? `작품 제목: ${redactedTitle.sanitizedText}` : null,
      redactedTone.sanitizedText ? `장르·분위기: ${redactedTone.sanitizedText}` : null,
      input.targetPlatform ? `목표 형식: ${input.targetPlatform}` : null,
    ].filter((line): line is string => Boolean(line));

    const userPrompt =
      contextLines.length > 0
        ? `${contextLines.join("\n")}\n\n[창작자 입력]\n${redactedInput.sanitizedText}`
        : `[창작자 입력]\n${redactedInput.sanitizedText}`;

    return {
      userPrompt,
      piiRedactedCount,
      maskedInput: {
        inputText: redactedInput.sanitizedText,
        // 짧은 개인정보가 긴 마스킹 표지로 바뀌어도 로컬 결과 필드의 입력 한도를 지킨다.
        projectTitle: redactedTitle.sanitizedText.slice(0, 120),
        genreOrTone: redactedTone.sanitizedText.slice(0, 80),
      },
    };
  }

  private parseModeOutput(
    mode: StudioOpenAiAssistMode,
    rawContent: string,
    maskedInputText: string,
  ): OpenAiAssistStructuredResult {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawContent);
    } catch {
      throw new BadGatewayException({
        code: "OPENAI_MALFORMED_STRUCTURED_JSON",
        message: "AI 제안 데이터를 읽는 중 형식 오류가 발생했어요. 다시 한 번 실행해 주세요.",
      });
    }

    const validated = validateAssistModeStructuredOutput(mode, parsedJson);
    if (!validated) {
      throw new BadGatewayException({
        code: "OPENAI_SCHEMA_MISMATCH",
        message: "AI 보조 결과 형식이 맞지 않아 적용하지 않았어요. 다시 시도해 주세요.",
      });
    }
    if (validated.mode === "scroll-pacing-auditor") {
      const data = validated.data;
      const totalGapPx = data.beatPacing.reduce((sum, item) => sum + item.recommendedGapPx, 0);
      const averageGapPx = Math.round(totalGapPx / data.beatPacing.length);
      const evidence = checkScrollEndingEvidence(maskedInputText, data.cliffhangerTip);
      const cliffhangerScore = evidence === "matched" ? data.cliffhangerScore : null;
      const pendingTip = "엔딩 근거를 원문과 대조할 수 없어 점수를 보류했어요. 평가할 회차 하나의 마지막 컷이나 끝 문장을 알려 주세요.";
      return {
        mode: validated.mode,
        data: {
          ...data,
          averageGapPx,
          cliffhangerScore,
          ...(cliffhangerScore === null ? {
            rhythmVerdict: withoutUnverifiedEndingScore(data.rhythmVerdict, "구간별 권장 여백을 확인하세요.", maskedInputText),
            cliffhangerTip: evidence === "unmatched" ? pendingTip : withoutUnverifiedEndingScore(data.cliffhangerTip, pendingTip, maskedInputText),
          } : {}),
        },
      };
    }
    return validated;
  }

  private readSafeOpenAiErrorCode(text: string): string | null {
    try {
      if (!text || text.length > MAX_ERROR_BODY_BYTES) return null;
      const parsed = JSON.parse(text) as { error?: { code?: unknown; type?: unknown } };
      const raw = parsed?.error?.code ?? parsed?.error?.type;
      return typeof raw === "string" && /^[A-Za-z0-9_.-]{1,64}$/u.test(raw) ? raw : null;
    } catch {
      return null;
    }
  }

  private mapUpstreamHttpError(status: number, errorCode: string | null): HttpException {
    if (status === 401 || status === 403) {
      return new ServiceUnavailableException({
        code: "OPENAI_AUTH_FAILED",
        message:
          "서버에 설정된 OpenAI API 키가 유효하지 않거나 모델 접근 권한이 없어요. 서버 환경변수(OPENAI_API_KEY)를 확인해 주세요.",
      });
    }
    if (status === 429) {
      if (
        errorCode === "insufficient_quota" ||
        errorCode === "billing_hard_limit_reached" ||
        errorCode === "credit_balance_exhausted"
      ) {
        return new HttpException(
          {
            code: "OPENAI_QUOTA_EXHAUSTED",
            message:
              "연결된 OpenAI 조직의 사용 가능 크레딧 또는 한도가 소진되었어요. 유료 충전을 진행하지 않았어요. 계정의 잔액과 결제 설정을 확인해 주세요.",
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (
        errorCode === "project_spend_limit_exceeded" ||
        errorCode === "organization_spend_limit_exceeded"
      ) {
        return new HttpException(
          {
            code: "OPENAI_SPEND_LIMIT_REACHED",
            message:
              "연결된 OpenAI 프로젝트 또는 조직의 지출 한도에 도달해 요청을 중단했어요. 계정의 지출 한도 설정을 확인해 주세요. 이 기능은 한도나 결제 설정을 변경하지 않아요.",
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      return new HttpException(
        {
          code: "OPENAI_UPSTREAM_RATE_LIMITED",
          message: "OpenAI 호출 속도 제한에 걸렸어요. 잠시 기다린 뒤 다시 시도해 주세요.",
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (status === 400 || status === 413) {
      return new BadGatewayException({
        code: "OPENAI_REQUEST_REJECTED",
        message: "입력 내용이 너무 길거나 지원하지 않는 형식이라 처리하지 못했어요. 내용을 줄여 다시 시도해 주세요.",
      });
    }
    return new ServiceUnavailableException({
      code: "OPENAI_UPSTREAM_UNAVAILABLE",
      message: "OpenAI 서버가 일시적으로 응답하지 않아요. 잠시 후 다시 시도해 주세요.",
    });
  }
}

// 루트 tsconfig(표준 데코레이터)와 API tsconfig(experimentalDecorators) 양쪽에서
// 파라미터 데코레이터 문법(TS1206) 없이 동일한 NestJS 선택적 DI 메타데이터를 등록한다.
Inject(StudioFreeAiZeroBillRouter)(StudioOpenAiCreativeAssistService, undefined, 0);
Optional()(StudioOpenAiCreativeAssistService, undefined, 0);
Inject(StudioOpenAiAssistIdempotency)(StudioOpenAiCreativeAssistService, undefined, 1);
Optional()(StudioOpenAiCreativeAssistService, undefined, 1);
Inject(StudioLoraGpuQuotaGuard)(StudioOpenAiCreativeAssistService, undefined, 2);
Optional()(StudioOpenAiCreativeAssistService, undefined, 2);
