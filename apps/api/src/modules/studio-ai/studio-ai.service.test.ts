import { HttpException, ServiceUnavailableException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type BackendCapabilityGatewayDispatchResult } from "../../platform/adapters/backend-capabilities/backend-capability-gateway-dispatcher";
import { CanonicalJsonValueSchema } from "../../platform/adapters/backend-capabilities/backend-capability-gateway-contract";

import { StudioAiService } from "./studio-ai.service";

import type { StudioAiAdmissionGate } from "./studio-ai-admission";
import type { StudioAiUsageStore } from "./studio-ai-usage";
import type { StudioAiChatDto } from "./studio-ai.dto";

const originalEnv = { ...process.env };

const compositionInput: StudioAiChatDto = {
  dataClass: "private",
  openRouterPolicyVersion: "2027-01-10",
  task: "composition" as const,
  promptVersion: 1 as const,
  system: "구도를 제안하세요.",
  user: "교실 장면",
};

const IDEMPOTENCY_KEY = "studio-ai-operation-0000000000000001";
const RECEIPT_KEY_HASH = new Uint8Array(32).fill(0x11);
const RECEIPT_REQUEST_HASH = new Uint8Array(32).fill(0x22);

type CapabilityDispatchMock = {
  dispatch: ReturnType<typeof vi.fn>;
};

function complete(
  service: StudioAiService,
  userId: string,
  input: StudioAiChatDto = compositionInput,
  signal?: AbortSignal
) {
  return service.complete(userId, input, IDEMPOTENCY_KEY, signal);
}

function configureSharedFreePool(): void {
  process.env.STUDIO_AI_FREE_POOL_ENABLED = "true";
  process.env.STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS = "true";
  process.env.STUDIO_AI_FREE_PROVIDER_ORDER = "gemini,groq,openrouter";
  process.env.STUDIO_AI_FREE_GEMINI_API_KEY = "gemini-free-test-key";
  process.env.STUDIO_AI_FREE_GEMINI_CONFIRMED = "true";
  process.env.STUDIO_AI_FREE_GEMINI_MODEL = "gemini-3.8-flash";
  process.env.STUDIO_AI_FREE_GROQ_API_KEY = "groq-free-test-key";
  process.env.STUDIO_AI_FREE_GROQ_CONFIRMED = "true";
  process.env.STUDIO_AI_FREE_GROQ_MODEL = "openai/gpt-oss-120b";
  process.env.STUDIO_AI_FREE_OPENROUTER_API_KEY = "openrouter-free-test-key";
  process.env.STUDIO_AI_FREE_OPENROUTER_CONFIRMED = "true";
  process.env.STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED = "true";
  process.env.STUDIO_AI_OPENROUTER_POLICY_VERSION = "2027-01-10";
  process.env.STUDIO_AI_OPENROUTER_ALLOWED_PROVIDERS = "testprovider";
  process.env.STUDIO_AI_FREE_OPENROUTER_MODEL = "openrouter/free";
}

async function captureHttpException(promise: Promise<unknown>): Promise<HttpException> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpException) return error;
    throw error;
  }
  throw new Error("Expected the request to reject with HttpException.");
}

function rejectWhenAborted(signal: AbortSignal): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const rejectAbort = () => reject(new DOMException("The operation was aborted", "AbortError"));
    if (signal.aborted) rejectAbort();
    else signal.addEventListener("abort", rejectAbort, { once: true });
  });
}

function createService(input?: {
  reserveResult?: Awaited<ReturnType<StudioAiUsageStore["reserve"]>>;
  reserveError?: Error;
  finalizeError?: Error;
  admissionResult?: Awaited<ReturnType<StudioAiAdmissionGate["acquire"]>>;
  admissionError?: Error;
  renewResult?: Awaited<ReturnType<StudioAiAdmissionGate["renew"]>>;
  renewError?: Error;
  releaseResult?: boolean;
  releaseError?: Error;
  markSentResult?: boolean;
  markSentError?: Error;
  markSucceededResult?: boolean;
  markSucceededError?: Error;
  markAmbiguousResult?: boolean;
  markAmbiguousError?: Error;
  abandonBeforeSendResult?: boolean;
  abandonSafeRejectionResult?: boolean;
  dispatchResult?: BackendCapabilityGatewayDispatchResult;
  dispatchError?: Error;
}) {
  const reserve = input?.reserveError
    ? vi.fn().mockRejectedValue(input.reserveError)
    : vi.fn().mockResolvedValue(input?.reserveResult ?? { allowed: true, usageDay: "2026-07-10" });
  const finalize = input?.finalizeError
    ? vi.fn().mockRejectedValue(input.finalizeError)
    : vi.fn().mockResolvedValue(undefined);
  const store = { reserve, finalize } as unknown as StudioAiUsageStore;
  const acquire = input?.admissionError
    ? vi.fn().mockRejectedValue(input.admissionError)
    : vi.fn().mockResolvedValue(input?.admissionResult ?? {
        status: "acquired",
        lease: {
          token: "test-admission-lease-token-0000000000001",
          fence: "7",
          expiresAt: new Date("2026-07-10T00:01:00.000Z"),
        },
        receipt: {
          userKeyHash: RECEIPT_KEY_HASH,
          requestHash: RECEIPT_REQUEST_HASH,
          fence: "7",
        },
      });
  const renew = input?.renewError
    ? vi.fn().mockRejectedValue(input.renewError)
    : vi.fn().mockResolvedValue(input?.renewResult === undefined
      ? {
          token: "test-admission-lease-token-0000000000001",
          fence: "7",
          expiresAt: new Date("2026-07-10T00:02:00.000Z"),
        }
      : input.renewResult);
  const release = input?.releaseError
    ? vi.fn().mockRejectedValue(input.releaseError)
    : vi.fn().mockResolvedValue(input?.releaseResult ?? true);
  const markSent = input?.markSentError
    ? vi.fn().mockRejectedValue(input.markSentError)
    : vi.fn().mockResolvedValue(input?.markSentResult ?? true);
  const markSucceeded = input?.markSucceededError
    ? vi.fn().mockRejectedValue(input.markSucceededError)
    : vi.fn().mockResolvedValue(input?.markSucceededResult ?? true);
  const markAmbiguous = input?.markAmbiguousError
    ? vi.fn().mockRejectedValue(input.markAmbiguousError)
    : vi.fn().mockResolvedValue(input?.markAmbiguousResult ?? true);
  const abandonBeforeSend = vi.fn().mockResolvedValue(input?.abandonBeforeSendResult ?? true);
  const abandonSafeRejection = vi.fn().mockResolvedValue(
    input?.abandonSafeRejectionResult ?? true
  );
  const dispatch = input?.dispatchResult
    ? vi.fn().mockResolvedValue(input.dispatchResult)
    : input?.dispatchError
      ? vi.fn().mockRejectedValue(input.dispatchError)
      : undefined;
  const admissionGate = {
    acquire,
    renew,
    release,
    markSent,
    markSucceeded,
    markAmbiguous,
    abandonBeforeSend,
    abandonSafeRejection,
  } as unknown as StudioAiAdmissionGate;
  return {
    service: new StudioAiService(
      store,
      admissionGate,
      dispatch ? ({ dispatch } as unknown as CapabilityDispatchMock) : null
    ),
    reserve,
    finalize,
    acquire,
    renew,
    release,
    markSent,
    markSucceeded,
    markAmbiguous,
    abandonBeforeSend,
    abandonSafeRejection,
    dispatch,
  };
}

describe("StudioAiService", () => {
  beforeEach(() => {
    process.env.DEEPSEEK_API_KEY = "test-server-key";
    process.env.DEEPSEEK_USER_ID_SALT = "test-user-id-salt-that-is-long-enough";
    delete process.env.ZAI_API_KEY;
    delete process.env.ZAI_MODEL;
    delete process.env.ZAI_TIMEOUT_MS;
    delete process.env.STUDIO_AI_PROVIDER_ORDER;
    delete process.env.STUDIO_AI_FREE_POOL_ENABLED;
    delete process.env.STUDIO_AI_FREE_PROVIDER_ORDER;
    delete process.env.STUDIO_AI_FREE_GEMINI_API_KEY;
    delete process.env.STUDIO_AI_FREE_GEMINI_MODEL;
    delete process.env.STUDIO_AI_FREE_GEMINI_CONFIRMED;
    delete process.env.STUDIO_AI_FREE_QWEN_WORKSPACE_ID;
    delete process.env.STUDIO_AI_FREE_QWEN_API_KEY;
    delete process.env.STUDIO_AI_FREE_QWEN_MODEL;
    delete process.env.STUDIO_AI_FREE_QWEN_CONFIRMED;
    delete process.env.STUDIO_AI_FREE_QWEN_TIMEOUT_MS;
    delete process.env.STUDIO_AI_FREE_GROQ_API_KEY;
    delete process.env.STUDIO_AI_FREE_GROQ_MODEL;
    delete process.env.STUDIO_AI_FREE_GROQ_CONFIRMED;
    delete process.env.STUDIO_AI_FREE_SAMBANOVA_API_KEY;
    delete process.env.STUDIO_AI_FREE_SAMBANOVA_MODEL;
    delete process.env.STUDIO_AI_FREE_SAMBANOVA_CONFIRMED;
    delete process.env.STUDIO_AI_FREE_ZAI_API_KEY;
    delete process.env.STUDIO_AI_FREE_ZAI_MODEL;
    delete process.env.STUDIO_AI_FREE_ZAI_CONFIRMED;
    delete process.env.STUDIO_AI_FREE_ZAI_TIMEOUT_MS;
    delete process.env.STUDIO_AI_FREE_MISTRAL_API_KEY;
    delete process.env.STUDIO_AI_FREE_MISTRAL_MODEL;
    delete process.env.STUDIO_AI_FREE_MISTRAL_CONFIRMED;
    delete process.env.STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID;
    delete process.env.STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN;
    delete process.env.STUDIO_AI_FREE_CLOUDFLARE_MODEL;
    delete process.env.STUDIO_AI_FREE_CLOUDFLARE_CONFIRMED;
    delete process.env.STUDIO_AI_FREE_CLOUDFLARE_TIMEOUT_MS;
    delete process.env.STUDIO_AI_FREE_OPENROUTER_API_KEY;
    delete process.env.STUDIO_AI_FREE_OPENROUTER_MODEL;
    delete process.env.STUDIO_AI_FREE_OPENROUTER_CONFIRMED;
    delete process.env.STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED;
    delete process.env.STUDIO_AI_OPENROUTER_POLICY_VERSION;
    delete process.env.STUDIO_AI_OPENROUTER_ALLOWED_PROVIDERS;
    delete process.env.STUDIO_AI_OPENROUTER_REGION;
    delete process.env.STUDIO_AI_FREE_SILICONFLOW_API_KEY;
    delete process.env.STUDIO_AI_FREE_SILICONFLOW_MODEL;
    delete process.env.STUDIO_AI_FREE_SILICONFLOW_CONFIRMED;
    delete process.env.STUDIO_AI_FREE_SILICONFLOW_TIMEOUT_MS;
    delete process.env.STUDIO_AI_TIMEOUT_MS;
    delete process.env.DEEPSEEK_MODEL;
    delete process.env.DEEPSEEK_TIMEOUT_MS;
    delete process.env.STUDIO_AI_DAILY_REQUEST_LIMIT;
    delete process.env.STUDIO_AI_DAILY_TOKEN_LIMIT;
    delete process.env.STUDIO_AI_GLOBAL_DAILY_REQUEST_LIMIT;
    delete process.env.STUDIO_AI_GLOBAL_DAILY_TOKEN_LIMIT;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("상태 응답에 키를 노출하지 않는다", () => {
    const status = createService().service.status();
    expect(status).toMatchObject({ configured: true, provider: "deepseek", model: "deepseek-v4-flash" });
    expect(status.quota).toEqual({
      enforced: true,
      timezone: "UTC",
      failureMode: "closed",
      dailyRequestLimit: 200,
      dailyTokenLimit: 1_000_000,
      globalDailyRequestLimit: 500,
      globalDailyTokenLimit: 2_000_000,
    });
    expect(status.selection).toMatchObject({
      fallback: false,
      fallbackPolicy: "billing_quota_exhausted",
      explicitPreferenceFallback: true,
    });
    expect(JSON.stringify(status)).not.toContain("test-server-key");
  });

  it("분산 경계로 즉시 완료된 응답은 직접 프로바이더 호출 없이 성공한다", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, dispatch, reserve, markSent, markSucceeded } = createService({
      dispatchResult: {
        ok: true,
        coordinationMode: "distributed",
        providerId: "cloudflare",
        placementRole: "edge-short",
        selectionReason: "workload-affinity",
        outcome: "completed",
        result: {
          content: "분산 응답",
          provider: "deepseek",
          model: "deepseek-distributed",
          requestId: "studio-distributed-req",
          usage: {
            promptTokens: 12,
            completionTokens: 3,
            totalTokens: 15,
          },
        },
        attempts: [],
      },
    });

    await expect(complete(service, "studio-user-distributed")).resolves.toMatchObject({
      content: "분산 응답",
      provider: "deepseek",
      model: "deepseek-distributed",
      requestId: "studio-distributed-req",
      usage: { totalTokens: 15 },
    });

    expect(dispatch).toHaveBeenCalledOnce();
    const [command] = dispatch.mock.calls[0] as [
      {
        tenantId: string;
        capability: string;
        workload: string;
        payload: {
          operation: string;
          task: string;
        };
        idempotencyKey: string;
      }
    ];
    expect(command).toMatchObject({
      capability: "async-job",
      workload: "webhook",
      idempotencyKey: IDEMPOTENCY_KEY,
      tenantId: expect.stringMatching(/^[0-9a-f]{64}$/),
      payload: expect.objectContaining({
        operation: "studio-ai-chat",
        task: "composition",
      }),
    });
    expect(CanonicalJsonValueSchema.safeParse(command.payload).success).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(markSent).toHaveBeenCalledOnce();
    expect(markSucceeded).toHaveBeenCalledOnce();
    expect(reserve).toHaveBeenCalledOnce();
  });

  it("분산 경계가 안전한 실패를 반환하면 프로바이더 직접 호출로 폴백한다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: "deepseek-v4-flash",
          choices: [{ finish_reason: "stop", message: { content: "직접 호출 완료" } }],
          usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal(
      "fetch",
      fetchMock
    );
    const { service, dispatch } = createService({
      dispatchResult: {
        ok: false,
        coordinationMode: "distributed",
        reason: "coordination-deferred",
        attempts: [],
      },
    });

    await expect(complete(service, "studio-user-distributed-fallback")).resolves.toMatchObject({
      content: "직접 호출 완료",
      provider: "deepseek",
    });

    expect(dispatch).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("분산 경계가 비안전 실패면 재시도 없이 실패한다", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal(
      "fetch",
      fetchMock
    );
    const { service, dispatch } = createService({
      dispatchResult: {
        ok: false,
        coordinationMode: "distributed",
        reason: "delivery-unknown",
        attempts: [],
      },
    });

    const error = await captureHttpException(
      complete(service, "studio-user-distributed-unsafefail")
    );

    expect(error.getStatus()).toBe(503);
    expect(dispatch).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([undefined, "short-key", " studio-ai-operation-0000000000000001"])(
    "유효하지 않은 Idempotency-Key %s는 DB·쿼터·공급자 전에 거절한다",
    async (idempotencyKey) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      const { service, acquire, reserve } = createService();

      const error = await captureHttpException(
        service.complete("studio-user-invalid-idempotency", compositionInput, idempotencyKey)
      );

      expect(error.getStatus()).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(acquire).not.toHaveBeenCalled();
      expect(reserve).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["key_reused_with_different_request", 409],
    ["request_admitted", 425],
    ["request_sent", 425],
    ["request_ambiguous", 409],
    ["request_succeeded", 409],
  ] as const)("멱등성 충돌 %s는 유료 공급자에 재전송하지 않는다", async (reason, status) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, reserve, release } = createService({
      admissionResult: { status: "idempotency_conflict", reason },
    });

    const error = await captureHttpException(
      complete(service, `studio-user-conflict-${reason}`)
    );

    expect(error.getStatus()).toBe(status);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });

  it.each([
    ["false result", { markSentResult: false }],
    ["storage error", { markSentError: new Error("private postgres detail") }],
  ] as const)("전송 직전 receipt 저장 %s이면 provider fetch를 fail-closed한다", async (_label, options) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, markSent, abandonBeforeSend } = createService(options);

    const error = await captureHttpException(
      complete(service, "studio-user-mark-sent-failure")
    );

    expect(error.getStatus()).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(markSent).toHaveBeenCalledOnce();
    expect(abandonBeforeSend).toHaveBeenCalledWith({
      userId: "studio-user-mark-sent-failure",
      userKeyHash: RECEIPT_KEY_HASH,
      requestHash: RECEIPT_REQUEST_HASH,
      fence: "7",
    });
  });

  it("서버 고정 모델과 키로 제한된 창작 요청을 전달한다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: "deepseek-v4-flash",
          choices: [{ finish_reason: "stop", message: { content: '{"scenes":[]}' } }],
          usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const clientController = new AbortController();
    const removeListenerSpy = vi.spyOn(clientController.signal, "removeEventListener");
    const {
      service,
      reserve,
      finalize,
      acquire,
      renew,
      release,
      markSent,
      markSucceeded,
      markAmbiguous,
    } = createService();
    const result = await complete(
      service,
      "studio-user-success",
      {
        task: "scenario",
        promptVersion: 1,
        system: "반드시 JSON 객체로 응답하세요.",
        user: "우산을 잃어버린 주인공",
      },
      clientController.signal
    );

    expect(result).toMatchObject({ content: '{"scenes":[]}', provider: "deepseek", usage: { totalTokens: 20 } });
    expect(result).not.toHaveProperty("failover");
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.deepseek.com/chat/completions");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer test-server-key");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      model: "deepseek-v4-flash",
      stream: false,
      max_tokens: 2_400,
      thinking: { type: "disabled" },
      response_format: { type: "json_object" },
    });
    expect(body.user_id).not.toBe("studio-user-success");
    expect(JSON.stringify(body)).not.toContain("test-server-key");
    expect(removeListenerSpy).toHaveBeenCalledWith("abort", expect.any(Function));
    expect(clientController.signal.aborted).toBe(false);
    expect(acquire).toHaveBeenCalledWith({
      userId: "studio-user-success",
      identity: {
        userKeyHash: expect.any(Uint8Array),
        requestHash: expect.any(Uint8Array),
      },
      requestLimit: 20,
      windowMs: 60_000,
      leaseMs: 60_000,
    });
    expect(renew).toHaveBeenCalledWith({
      userId: "studio-user-success",
      token: "test-admission-lease-token-0000000000001",
      fence: "7",
      leaseMs: 60_000,
    });
    expect(release).toHaveBeenCalledWith({
      userId: "studio-user-success",
      token: "test-admission-lease-token-0000000000001",
      fence: "7",
    });
    expect(markSent).toHaveBeenCalledOnce();
    expect(markSucceeded).toHaveBeenCalledWith({
      userId: "studio-user-success",
      userKeyHash: RECEIPT_KEY_HASH,
      requestHash: RECEIPT_REQUEST_HASH,
      fence: "7",
    });
    expect(markAmbiguous).not.toHaveBeenCalled();
    expect(reserve).toHaveBeenCalledWith({
      userId: "studio-user-success",
      reservedTokens: expect.any(Number),
      limits: {
        dailyRequests: 200,
        dailyTokens: 1_000_000,
        globalDailyRequests: 500,
        globalDailyTokens: 2_000_000,
      },
    });
    expect(finalize).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "studio-user-success",
        usageDay: "2026-07-10",
        task: "scenario",
        provider: "deepseek",
        model: "deepseek-v4-flash",
        attemptCount: 1,
        status: "success",
        usage: { promptTokens: 12, completionTokens: 8, totalTokens: 20 },
      })
    );
  });

  it("공급자 성공 뒤 receipt 마감 장애는 sent 재생 차단을 보존하고 유료 결과를 숨기지 않는다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: "완료" } }],
          usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { service } = createService({
      markSucceededError: new Error("private receipt storage detail"),
    });

    await expect(
      complete(service, "studio-user-receipt-finalization-failure")
    ).resolves.toMatchObject({ content: "완료" });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      "[studio-ai] receipt finalization failed",
      { outcome: "succeeded", attemptCount: 1 }
    );
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("private receipt storage detail");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(
      "studio-user-receipt-finalization-failure"
    );
  });

  it("이미 종료된 클라이언트 요청은 외부 호출 전에 499로 중단하고 자원을 정리한다", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const clientController = new AbortController();
    clientController.abort();
    const removeListenerSpy = vi.spyOn(clientController.signal, "removeEventListener");
    const { service, finalize } = createService();

    const error = await captureHttpException(
      complete(service, "studio-user-already-aborted", compositionInput, clientController.signal)
    );

    expect(error.getStatus()).toBe(499);
    expect(error.getResponse()).toBe("AI 요청 연결이 종료됐어요.");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(removeListenerSpy).toHaveBeenCalledWith("abort", expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({ status: "client_aborted", usage: {} }));
  });

  it("클라이언트가 외부 호출 중 연결을 끊으면 업스트림을 취소하고 499로 구분한다", async () => {
    let upstreamSignal: AbortSignal | undefined;
    const fetchMock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      upstreamSignal = init.signal as AbortSignal;
      return rejectWhenAborted(upstreamSignal);
    });
    vi.stubGlobal("fetch", fetchMock);
    const clientController = new AbortController();
    const removeListenerSpy = vi.spyOn(clientController.signal, "removeEventListener");
    const { service, finalize } = createService();

    const request = complete(
      service,
      "studio-user-disconnect",
      compositionInput,
      clientController.signal
    );
    const errorPromise = captureHttpException(request);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    clientController.abort();
    const error = await errorPromise;

    expect(error.getStatus()).toBe(499);
    expect(error.getResponse()).toBe("AI 요청 연결이 종료됐어요.");
    expect(upstreamSignal?.aborted).toBe(true);
    expect(removeListenerSpy).toHaveBeenCalledWith("abort", expect.any(Function));
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({ status: "client_aborted" }));
  });

  it("전체 업스트림 응답 시간이 초과되면 본문 읽기도 취소하고 504로 구분한다", async () => {
    vi.useFakeTimers();
    process.env.DEEPSEEK_TIMEOUT_MS = "5000";
    let upstreamSignal: AbortSignal | undefined;
    let markBodyStarted: (() => void) | undefined;
    const bodyStarted = new Promise<void>((resolve) => {
      markBodyStarted = resolve;
    });
    const fetchMock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      upstreamSignal = init.signal as AbortSignal;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => {
          markBodyStarted?.();
          return rejectWhenAborted(upstreamSignal as AbortSignal);
        },
      } as Response);
    });
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize } = createService();

    const errorPromise = captureHttpException(
      complete(service, "studio-user-timeout")
    );
    await bodyStarted;
    await vi.advanceTimersByTimeAsync(5_000);
    const error = await errorPromise;

    expect(error.getStatus()).toBe(504);
    expect(error.getResponse()).toMatchObject({
      statusCode: 504,
      message: "AI 응답 시간이 초과됐어요. 잠시 후 다시 시도해 주세요.",
    });
    expect(upstreamSignal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({ status: "timeout" }));
  });

  it("제공자 429를 로컬 취소/타임아웃과 다른 안전한 응답으로 유지한다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("provider-internal-quota-detail", { status: 429 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize, markAmbiguous, abandonSafeRejection } = createService();

    const error = await captureHttpException(
      complete(service, "studio-user-provider-429")
    );

    expect(error.getStatus()).toBe(429);
    expect(error.getResponse()).toBe(
      "AI 제공자의 동시 호출 또는 요청 속도 한도에 도달했어요. 잠시 후 다시 시도해 주세요."
    );
    expect(JSON.stringify(error.getResponse())).not.toContain("provider-internal-quota-detail");
    expect(JSON.stringify(error.getResponse())).not.toContain("test-server-key");
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({ status: "provider_rate_limited" }));
    expect(abandonSafeRejection).toHaveBeenCalledOnce();
    expect(markAmbiguous).not.toHaveBeenCalled();
  });

  it("제공자 5xx 본문을 노출하지 않고 503으로 정규화한다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("provider-secret-debug-payload", { status: 500 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize, markAmbiguous } = createService();

    const error = await captureHttpException(
      complete(service, "studio-user-provider-500")
    );

    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toMatchObject({
      statusCode: 503,
      message: "AI 제공자가 일시적으로 응답하지 않아요. 잠시 후 다시 시도해 주세요.",
    });
    expect(JSON.stringify(error.getResponse())).not.toContain("provider-secret-debug-payload");
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({ status: "provider_error" }));
    expect(markAmbiguous).toHaveBeenCalledOnce();
  });

  it("키가 없으면 외부 요청 전에 비활성 오류를 반환한다", async () => {
    delete process.env.DEEPSEEK_API_KEY;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, reserve } = createService();

    await expect(
      complete(service, "studio-user-no-key")
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
  });

  it("사용량이 누락된 정상 응답은 원장 토큰을 추측하지 않는다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            model: "provider-reported-model",
            choices: [{ finish_reason: "stop", message: { content: "완료" } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );
    const { service, finalize } = createService();

    await expect(complete(service, "studio-user-missing-usage")).resolves.toMatchObject({
      content: "완료",
      model: "provider-reported-model",
    });

    expect(finalize).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "deepseek-v4-flash",
        status: "success",
        usage: { promptTokens: undefined, completionTokens: undefined, totalTokens: undefined },
      })
    );
  });

  it("콘텐츠 필터 응답을 별도 상태로 기록한다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: "content_filter", message: { content: "" } }],
            usage: { prompt_tokens: 7, completion_tokens: 0, total_tokens: 7 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );
    const { service, finalize } = createService();

    const error = await captureHttpException(complete(service, "studio-user-filtered"));

    expect(error.getStatus()).toBe(422);
    expect(finalize).toHaveBeenCalledWith(
      expect.objectContaining({ status: "content_filtered", usage: { promptTokens: 7, completionTokens: 0, totalTokens: 7 } })
    );
  });

  it("네트워크 실패를 안전한 오류와 network_error 상태로 기록한다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("socket included secret details")));
    const { service, finalize, markAmbiguous } = createService();

    const error = await captureHttpException(complete(service, "studio-user-network"));

    expect(error.getStatus()).toBe(502);
    expect(JSON.stringify(error.getResponse())).not.toContain("socket included secret details");
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({ status: "network_error" }));
    expect(markAmbiguous).toHaveBeenCalledWith({
      userId: "studio-user-network",
      userKeyHash: RECEIPT_KEY_HASH,
      requestHash: RECEIPT_REQUEST_HASH,
      fence: "7",
    });
  });

  it("분산 요청 gate DB 실패는 쿼터 예약과 공급자 호출 전에 fail-closed 503을 반환한다", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, reserve, release } = createService({
      admissionError: new Error("postgres admission connection detail"),
    });

    const error = await captureHttpException(
      complete(service, "studio-user-admission-db-failure")
    );

    expect(error.getStatus()).toBe(503);
    expect(JSON.stringify(error.getResponse())).not.toContain("postgres admission connection detail");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });

  it.each([
    ["rate_limited", "AI 요청이 너무 많아요"],
    ["busy", "이미 처리 중인 서버 AI 요청이 있어요"],
  ] as const)("분산 %s 거절 시 유료 공급자를 호출하지 않는다", async (status, message) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, reserve, release } = createService({ admissionResult: { status } });

    const error = await captureHttpException(
      complete(service, `studio-user-admission-${status}`)
    );

    expect(error.getStatus()).toBe(429);
    expect(error.getResponse()).toContain(message);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });

  it.each([
    ["stale fence", { renewResult: null }],
    ["renew storage failure", { renewError: new Error("postgres renew connection detail") }],
  ] as const)("%s renewal failure settles the reservation at zero before any paid call", async (_case, options) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, reserve, renew, finalize, release } = createService(options);

    const error = await captureHttpException(
      complete(service, "studio-user-renew-failure")
    );

    expect(error.getStatus()).toBe(503);
    expect(JSON.stringify(error.getResponse())).not.toContain("postgres renew connection detail");
    expect(reserve).toHaveBeenCalledOnce();
    expect(renew).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({
      userId: "studio-user-renew-failure",
      status: "network_error",
      usage: { totalTokens: 0 },
    }));
    expect(release).toHaveBeenCalledOnce();
  });

  it("DB 예약 실패는 공급자 호출 전에 fail-closed 503을 반환한다", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize, release } = createService({
      reserveError: new Error("postgres connection string detail"),
    });

    const error = await captureHttpException(complete(service, "studio-user-reserve-db-failure"));

    expect(error.getStatus()).toBe(503);
    expect(JSON.stringify(error.getResponse())).not.toContain("postgres connection string detail");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(finalize).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
  });

  it("원자 일일 쿼터 거절 시 공급자를 호출하지 않는다", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize } = createService({ reserveResult: { allowed: false } });

    const error = await captureHttpException(complete(service, "studio-user-quota-denied"));

    expect(error.getStatus()).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(finalize).not.toHaveBeenCalled();
  });

  it("유료 성공 후 원장 마감 실패는 보수 예약을 유지하고 결과를 보존해 중복 과금을 막는다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: "완료" } }],
          usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { service, finalize, release } = createService({
      finalizeError: new Error("ledger write detail"),
    });

    await expect(
      complete(service, "studio-user-finalize-db-failure")
    ).resolves.toMatchObject({ content: "완료" });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      "[studio-ai] usage finalization failed after paid success",
      expect.objectContaining({ provider: "deepseek", attemptCount: 1 })
    );
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("ledger write detail");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("studio-user-finalize-db-failure");
  });

  it("공급자 실패와 원장 마감 실패가 겹치면 결과 없이 fail-closed 503을 유지한다", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("provider network detail"));
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize } = createService({
      finalizeError: new Error("ledger write detail"),
    });

    const error = await captureHttpException(
      complete(service, "studio-user-provider-and-ledger-failure")
    );

    expect(error.getStatus()).toBe(503);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledOnce();
    expect(JSON.stringify(error.getResponse())).not.toContain("provider network detail");
    expect(JSON.stringify(error.getResponse())).not.toContain("ledger write detail");
  });

  it("정상 응답 후 exact lease가 이미 stale이어도 재시도 중복 과금을 막기 위해 결과를 보존한다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: "완료" } }],
          usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize } = createService({ releaseResult: false });

    await expect(
      complete(service, "studio-user-stale-release")
    ).resolves.toMatchObject({ content: "완료" });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({ status: "success" }));
  });

  it("lease 해제 DB 장애는 만료 회복에 맡기고 이미 생성된 성공 결과를 숨기지 않는다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: "stop", message: { content: "완료" } }],
            usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
    );
    const { service } = createService({
      releaseError: new Error("postgres release connection detail"),
    });

    await expect(
      complete(service, "studio-user-release-db-failure")
    ).resolves.toMatchObject({ content: "완료" });
  });

  it("lease 해제 DB 장애가 원래 공급자 오류를 덮어 불필요한 재시도를 유발하지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("provider network detail")));
    const { service } = createService({
      releaseError: new Error("postgres release connection detail"),
    });

    const error = await captureHttpException(
      complete(service, "studio-user-release-preserves-provider-error")
    );

    expect(error.getStatus()).toBe(502);
    expect(JSON.stringify(error.getResponse())).not.toContain("postgres release connection detail");
  });

  it("공유 무료 풀은 아홉 외부 제공자의 무료 한도를 순서대로 전환한다", async () => {
    process.env.STUDIO_AI_FREE_POOL_ENABLED = "true";
    process.env.STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS = "true";
    process.env.STUDIO_AI_FREE_PROVIDER_ORDER = "gemini,qwen,groq,sambanova,zai,mistral,cloudflare,openrouter,siliconflow";
    process.env.STUDIO_AI_FREE_GEMINI_API_KEY = "gemini-free-test-key";
    process.env.STUDIO_AI_FREE_GEMINI_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_QWEN_WORKSPACE_ID = "workspace_123456";
    process.env.STUDIO_AI_FREE_QWEN_API_KEY = "qwen-free-test-key";
    process.env.STUDIO_AI_FREE_QWEN_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_GROQ_API_KEY = "groq-free-test-key";
    process.env.STUDIO_AI_FREE_GROQ_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_SAMBANOVA_API_KEY = "sambanova-free-test-key";
    process.env.STUDIO_AI_FREE_SAMBANOVA_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_ZAI_API_KEY = "zai-free-test-key";
    process.env.STUDIO_AI_FREE_ZAI_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_MISTRAL_API_KEY = "mistral-free-test-key";
    process.env.STUDIO_AI_FREE_MISTRAL_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID = "00000000000000000000000000000000";
    process.env.STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN = "cloudflare-free-test-token";
    process.env.STUDIO_AI_FREE_CLOUDFLARE_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_OPENROUTER_API_KEY = "openrouter-free-test-key";
    process.env.STUDIO_AI_FREE_OPENROUTER_CONFIRMED = "true";
    process.env.STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED = "true";
    process.env.STUDIO_AI_OPENROUTER_POLICY_VERSION = "2027-01-10";
    process.env.STUDIO_AI_OPENROUTER_ALLOWED_PROVIDERS = "testprovider";
    process.env.STUDIO_AI_FREE_SILICONFLOW_API_KEY = "siliconflow-free-test-key";
    process.env.STUDIO_AI_FREE_SILICONFLOW_CONFIRMED = "true";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{"error":{"message":"gemini-private-quota-detail"}}', { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response('{"error":{"code":"AllocationQuota.FreeTierOnly","message":"qwen-private-quota-detail"}}', { status: 403 })
      )
      .mockResolvedValueOnce(
        new Response('{"error":{"message":"groq-private-quota-detail"}}', { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response('{"error":{"message":"sambanova-private-quota-detail"}}', { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response('{"error":{"code":1304,"message":"zai-private-quota-detail"}}', { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response('{"error":{"message":"mistral-private-quota-detail"}}', { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response('{"errors":[{"code":5035,"message":"cloudflare-private-quota-detail"}]}', { status: 403 })
      )
      .mockResolvedValueOnce(
        new Response('{"error":{"message":"openrouter-private-quota-detail"}}', { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "siliconflow-free-request-9",
            model: "THUDM/GLM-Z1-9B-0414",
            choices: [{ finish_reason: "stop", message: { content: "무료 풀 전환 완료" } }],
            usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize, markSent, markSucceeded } = createService();

    const result = await complete(service, "studio-user-nine-free-providers", {
      ...compositionInput,
      task: "assistant",
    });

    expect(result).toMatchObject({
      content: "무료 풀 전환 완료",
      provider: "siliconflow",
      model: "THUDM/GLM-Z1-9B-0414",
      requestId: "siliconflow-free-request-9",
      failover: {
        attemptedProvider: "openrouter",
        attemptedModel: "openrouter/free",
        actualProvider: "siliconflow",
        actualModel: "THUDM/GLM-Z1-9B-0414",
        reason: "free_quota_exhausted",
      },
    });
    expect(JSON.stringify(result)).not.toContain("private-quota-detail");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      "https://workspace_123456.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions",
      "https://api.groq.com/openai/v1/chat/completions",
      "https://api.sambanova.ai/v1/chat/completions",
      "https://api.z.ai/api/paas/v4/chat/completions",
      "https://api.mistral.ai/v1/chat/completions",
      "https://api.cloudflare.com/client/v4/accounts/00000000000000000000000000000000/ai/v1/chat/completions",
      "https://openrouter.ai/api/v1/chat/completions",
      "https://api.siliconflow.cn/v1/chat/completions",
    ]);
    expect(markSent).toHaveBeenCalledTimes(9);
    expect(markSucceeded).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({
      task: "assistant",
      provider: "siliconflow",
      model: "THUDM/GLM-Z1-9B-0414",
      attemptCount: 9,
      status: "success",
    }));
  });

  it("공용 무료 풀은 Gemini와 Groq 한도 거절 뒤 OpenRouter까지 성능 순서대로 전환한다", async () => {
    configureSharedFreePool();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"error":{"message":"gemini free limit"}}', { status: 429 }))
      .mockResolvedValueOnce(new Response('{"error":{"message":"groq free limit"}}', { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "openrouter-free-request-3",
            model: "openrouter/free",
            choices: [{ finish_reason: "stop", message: { content: "세 번째 무료 경로 완료" } }],
            usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize, markSent, markSucceeded } = createService();

    await expect(complete(service, "studio-user-three-free-providers")).resolves.toMatchObject({
      content: "세 번째 무료 경로 완료",
      provider: "openrouter",
      model: "openrouter/free",
      requestId: "openrouter-free-request-3",
      failover: {
        attemptedProvider: "groq",
        attemptedModel: "openai/gpt-oss-120b",
        actualProvider: "openrouter",
        actualModel: "openrouter/free",
        reason: "free_quota_exhausted",
      },
    });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      "https://api.groq.com/openai/v1/chat/completions",
      "https://openrouter.ai/api/v1/chat/completions",
    ]);
    expect(markSent).toHaveBeenCalledTimes(3);
    expect(markSucceeded).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({
      provider: "openrouter",
      model: "openrouter/free",
      attemptCount: 3,
      status: "success",
    }));
    for (const [, init] of fetchMock.mock.calls) {
      const body = JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>;
      expect(body).not.toHaveProperty("thinking");
    }
  });

  it("관리형 OpenRouter 무료 텍스트는 가격 상한과 검색 차단을 담아 한 번 전송한다", async () => {
    configureSharedFreePool();
    process.env.STUDIO_AI_FREE_PROVIDER_ORDER = "openrouter";
    const { service, dispatch } = createService({ dispatchError: new Error("지원하지 않는 분산 경로") });
    const fetchMock = vi.fn().mockResolvedValue(Response.json({
      model: "openrouter/free",
      choices: [{ finish_reason: "stop", message: { content: "원고 점검" } }],
      usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(complete(service, "free-router-user")).resolves.toMatchObject({ provider: "openrouter" });
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get("X-OpenRouter-Cache")).toBe("false");
    expect(fetchMock.mock.calls[0][1].redirect).toBe("error");
    expect(dispatch).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
      provider: { max_price: { prompt: 0, completion: 0, request: 0 }, allow_fallbacks: false, data_collection: "deny", zdr: true, only: ["testprovider"] },
      store: false,
      plugins: [{ id: "web", enabled: false }],
    });
  });

  it("OpenRouter 계정 확인·데이터 분류·현재 동의가 없으면 네트워크를 열지 않는다", async () => {
    configureSharedFreePool();
    const { service, markSent } = createService();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const input of [
      { ...compositionInput, provider: "openrouter" as const, openRouterPolicyVersion: undefined },
      { ...compositionInput, provider: "openrouter" as const, dataClass: "unknown" as const },
      { ...compositionInput, provider: "openrouter" as const, dataClass: "sensitive" as const },
      { ...compositionInput, provider: "openrouter" as const, openRouterPolicyVersion: "expired" },
    ]) {
      const error = await captureHttpException(complete(service, "blocked-router-user", input));
      expect(error.getStatus()).toBe(400);
      expect(error.getResponse()).toMatchObject({ code: "OPENROUTER_TRANSMISSION_BLOCKED" });
    }
    delete process.env.STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED;
    const error = await captureHttpException(complete(service, "unverified-router-user", { ...compositionInput, provider: "openrouter" }));
    expect(error.getResponse()).toMatchObject({ code: "OPENROUTER_TRANSMISSION_BLOCKED" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(markSent).not.toHaveBeenCalled();
  });

  it("OpenRouter 본문의 개인정보 탐지는 sent 기록이나 다른 제공자 재전송 전에 중단한다", async () => {
    configureSharedFreePool();
    const { service, markSent, finalize } = createService();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const privateText = "담당자 author@example.com 에게 연락";
    const error = await captureHttpException(complete(service, "pii-router-user", {
      ...compositionInput, provider: "openrouter", user: privateText,
    }));
    expect(error.getStatus()).toBe(400);
    expect(JSON.stringify(error.getResponse())).not.toContain(privateText);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(markSent).not.toHaveBeenCalled();
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({ status: "content_filtered", usage: { totalTokens: 0 } }));
  });

  it("공용 무료 제공자 세 곳이 모두 한도 거절하면 개인 키 안내용 오류로 끝낸다", async () => {
    configureSharedFreePool();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"error":{"message":"gemini limit"}}', { status: 429 }))
      .mockResolvedValueOnce(new Response('{"error":{"message":"groq limit"}}', { status: 429 }))
      .mockResolvedValueOnce(new Response('{"error":{"message":"openrouter limit"}}', { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize, markSent, abandonSafeRejection } = createService();

    const error = await captureHttpException(
      complete(service, "studio-user-all-shared-free-exhausted"),
    );

    expect(error.getStatus()).toBe(429);
    expect(error.getResponse()).toMatchObject({
      code: "FREE_AI_POOL_EXHAUSTED",
      settingsHref: "/settings/ai",
    });
    expect(JSON.stringify(error.getResponse())).not.toContain("gemini limit");
    expect(JSON.stringify(error.getResponse())).not.toContain("groq limit");
    expect(JSON.stringify(error.getResponse())).not.toContain("openrouter limit");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(markSent).toHaveBeenCalledTimes(3);
    expect(abandonSafeRejection).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({
      provider: "openrouter",
      model: "openrouter/free",
      attemptCount: 3,
      status: "provider_rate_limited",
    }));
  });

  it("세 공유 무료 제공자가 모두 소진되면 개인 키 안내와 구조화된 소진 코드를 반환한다", async () => {
    process.env.STUDIO_AI_FREE_POOL_ENABLED = "true";
    process.env.STUDIO_AI_ALLOW_TRAINING_FREE_PROVIDERS = "true";
    process.env.STUDIO_AI_FREE_PROVIDER_ORDER = "gemini,groq,openrouter";
    process.env.STUDIO_AI_FREE_GEMINI_API_KEY = "gemini-free-test-key";
    process.env.STUDIO_AI_FREE_GEMINI_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_GROQ_API_KEY = "groq-free-test-key";
    process.env.STUDIO_AI_FREE_GROQ_CONFIRMED = "true";
    process.env.STUDIO_AI_FREE_OPENROUTER_API_KEY = "openrouter-free-test-key";
    process.env.STUDIO_AI_FREE_OPENROUTER_CONFIRMED = "true";
    process.env.STUDIO_AI_OPENROUTER_PRIVACY_CONFIRMED = "true";
    process.env.STUDIO_AI_OPENROUTER_POLICY_VERSION = "2027-01-10";
    process.env.STUDIO_AI_OPENROUTER_ALLOWED_PROVIDERS = "testprovider";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{"error":{"message":"gemini-private-exhausted"}}', { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response('{"error":{"message":"groq-private-exhausted"}}', { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response('{"error":{"message":"openrouter-private-exhausted"}}', { status: 429 })
      );
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize, markSent, abandonSafeRejection } = createService();

    const error = await captureHttpException(
      complete(service, "studio-user-all-free-exhausted")
    );

    expect(error.getStatus()).toBe(429);
    expect(error.getResponse()).toMatchObject({
      code: "FREE_AI_POOL_EXHAUSTED",
      settingsHref: "/settings/ai",
    });
    expect(JSON.stringify(error.getResponse())).toContain("개인 무료 API 키");
    expect(JSON.stringify(error.getResponse())).not.toContain("private-exhausted");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(markSent).toHaveBeenCalledTimes(3);
    expect(abandonSafeRejection).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({
      provider: "openrouter",
      model: "openrouter/free",
      attemptCount: 3,
      status: "provider_rate_limited",
    }));
  });

  it("auto 선택은 Z.ai 한도 응답 뒤 DeepSeek로 안전하게 전환하고 실제 제공자를 기록한다", async () => {
    process.env.ZAI_API_KEY = "zai-test-key";
    process.env.ZAI_MODEL = "glm-5.1";
    process.env.STUDIO_AI_PROVIDER_ORDER = "zai,deepseek";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"error":{"code":"1113"}}', { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "deepseek-request-2",
            model: "deepseek-v4-flash",
            choices: [{ finish_reason: "stop", message: { content: "fallback 완료" } }],
            usage: { prompt_tokens: 6, completion_tokens: 3, total_tokens: 9 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize, markSent, markSucceeded } = createService();

    await expect(complete(service, "studio-user-zai-fallback")).resolves.toMatchObject({
      content: "fallback 완료",
      provider: "deepseek",
      requestId: "deepseek-request-2",
      failover: {
        attemptedProvider: "zai",
        attemptedModel: "glm-5.1",
        actualProvider: "deepseek",
        actualModel: "deepseek-v4-flash",
        reason: "billing_quota_exhausted",
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(markSent).toHaveBeenCalledTimes(2);
    expect(markSucceeded).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.z.ai/api/paas/v4/chat/completions");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://api.deepseek.com/chat/completions");
    const firstBody = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(firstBody).toMatchObject({ model: "glm-5.1", thinking: { type: "disabled" } });
    expect(firstBody).not.toHaveProperty("user_id");
    expect(finalize).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "deepseek",
        model: "deepseek-v4-flash",
        attemptCount: 2,
        status: "success",
      })
    );
  });

  it("명시적으로 선택한 Z.ai도 잔액 소진이 명확하면 설정된 DeepSeek로 전환한다", async () => {
    process.env.ZAI_API_KEY = "zai-test-key";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{"error":{"code":"1113","message":"private provider detail"}}', { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            model: "deepseek-live-model",
            choices: [{ finish_reason: "stop", message: { content: "명시 선택 fallback 완료" } }],
            usage: { prompt_tokens: 4, completion_tokens: 4, total_tokens: 8 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize } = createService();

    const result = await complete(
      service,
      "studio-user-zai-explicit",
      { ...compositionInput, provider: "zai" }
    );

    expect(result).toMatchObject({
      content: "명시 선택 fallback 완료",
      provider: "deepseek",
      model: "deepseek-live-model",
      failover: {
        attemptedProvider: "zai",
        attemptedModel: "glm-5.1",
        actualProvider: "deepseek",
        actualModel: "deepseek-live-model",
        reason: "billing_quota_exhausted",
      },
    });
    expect(JSON.stringify(result)).not.toContain("private provider detail");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.z.ai/api/paas/v4/chat/completions");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://api.deepseek.com/chat/completions");
    expect(finalize).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "deepseek",
        model: "deepseek-v4-flash",
        attemptCount: 2,
        status: "success",
      })
    );
  });

  it("명시적으로 선택한 DeepSeek 402 뒤 설정된 Z.ai로 전환한다", async () => {
    process.env.ZAI_API_KEY = "zai-test-key";
    process.env.ZAI_MODEL = "glm-live-model";
    process.env.STUDIO_AI_PROVIDER_ORDER = "zai,deepseek";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{"error":{"message":"insufficient balance private detail"}}', { status: 402 })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            request_id: "zai-request-after-deepseek",
            model: "glm-provider-response-model",
            choices: [{ finish_reason: "stop", message: { content: "Z.ai 전환 완료" } }],
            usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize } = createService();

    const result = await complete(
      service,
      "studio-user-deepseek-explicit-fallback",
      { ...compositionInput, provider: "deepseek" }
    );

    expect(result).toMatchObject({
      content: "Z.ai 전환 완료",
      provider: "zai",
      model: "glm-provider-response-model",
      requestId: "zai-request-after-deepseek",
      failover: {
        attemptedProvider: "deepseek",
        attemptedModel: "deepseek-v4-flash",
        actualProvider: "zai",
        actualModel: "glm-provider-response-model",
        reason: "billing_quota_exhausted",
      },
    });
    expect(JSON.stringify(result)).not.toContain("insufficient balance private detail");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "https://api.deepseek.com/chat/completions",
      "https://api.z.ai/api/paas/v4/chat/completions",
    ]);
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({
      provider: "zai",
      model: "glm-live-model",
      attemptCount: 2,
      status: "success",
    }));
  });

  it.each([
    ["코드 없는 일반 429", '{"error":{"message":"too many requests"}}'],
    ["동시성 rate-limit 1302", '{"error":{"code":"1302"}}'],
    ["호출 빈도 rate-limit 1303", '{"error":{"code":"1303"}}'],
    ["일반 rate-limit 1305", '{"error":{"code":"1305"}}'],
    ["고트래픽 1312", '{"error":{"code":"1312"}}'],
  ])("Z.ai %s는 잔액 소진이 아니므로 다른 제공자에 중복 전송하지 않는다", async (_label, body) => {
    process.env.ZAI_API_KEY = "zai-test-key";
    process.env.STUDIO_AI_PROVIDER_ORDER = "zai,deepseek";
    const fetchMock = vi.fn().mockResolvedValue(new Response(body, { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize } = createService();

    const error = await captureHttpException(
      complete(service, `studio-user-zai-rate-${String(_label)}`)
    );

    expect(error.getStatus()).toBe(429);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.z.ai/api/paas/v4/chat/completions");
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({
      provider: "zai",
      attemptCount: 1,
      status: "provider_rate_limited",
    }));
  });

  it.each([
    [401, "authentication-private-detail", 503],
    [403, "permission-private-detail", 503],
    [500, "provider-secret-500", 503],
    [503, "provider-secret-503", 503],
  ])("첫 제공자 HTTP %s는 결제 거절이 아니므로 fallback하지 않는다", async (status, privateBody, expectedStatus) => {
    process.env.ZAI_API_KEY = "zai-test-key";
    process.env.STUDIO_AI_PROVIDER_ORDER = "zai,deepseek";
    const fetchMock = vi.fn().mockResolvedValue(new Response(privateBody, { status }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize } = createService();

    const error = await captureHttpException(
      complete(service, `studio-user-no-fallback-${status}`)
    );

    expect(error.getStatus()).toBe(expectedStatus);
    expect(JSON.stringify(error.getResponse())).not.toContain(privateBody);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({
      provider: "zai",
      attemptCount: 1,
      status: "provider_error",
    }));
  });

  it("네트워크 실패는 두 제공자가 설정되어도 다른 제공자에 재전송하지 않는다", async () => {
    process.env.ZAI_API_KEY = "zai-test-key";
    process.env.STUDIO_AI_PROVIDER_ORDER = "zai,deepseek";
    const fetchMock = vi.fn().mockRejectedValue(new Error("ambiguous socket failure"));
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize } = createService();

    const error = await captureHttpException(
      complete(service, "studio-user-network-no-fallback")
    );

    expect(error.getStatus()).toBe(502);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({
      provider: "zai",
      attemptCount: 1,
      status: "network_error",
    }));
  });

  it("200 응답 뒤 시스템 리소스 부족 종료는 이미 처리에 들어갔을 수 있어 fallback하지 않는다", async () => {
    process.env.ZAI_API_KEY = "zai-test-key";
    process.env.STUDIO_AI_PROVIDER_ORDER = "zai,deepseek";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ finish_reason: "insufficient_system_resource", message: { content: "" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize } = createService();

    const error = await captureHttpException(
      complete(service, "studio-user-system-resource-no-fallback")
    );

    expect(error.getStatus()).toBe(503);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({
      provider: "zai",
      attemptCount: 1,
      status: "provider_error",
    }));
  });

  it("두 제공자 모두 잔액이 소진되면 두 번째의 안전한 오류로 끝내고 원문은 노출하지 않는다", async () => {
    process.env.ZAI_API_KEY = "zai-test-key";
    process.env.STUDIO_AI_PROVIDER_ORDER = "zai,deepseek";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{"error":{"code":"1310","message":"zai-private"}}', { status: 429 })
      )
      .mockResolvedValueOnce(
        new Response('{"error":{"message":"deepseek-private"}}', { status: 402 })
      );
    vi.stubGlobal("fetch", fetchMock);
    const { service, finalize } = createService();

    const error = await captureHttpException(
      complete(service, "studio-user-all-balance-exhausted")
    );

    expect(error.getStatus()).toBe(429);
    expect(JSON.stringify(error.getResponse())).not.toContain("zai-private");
    expect(JSON.stringify(error.getResponse())).not.toContain("deepseek-private");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(finalize).toHaveBeenCalledWith(expect.objectContaining({
      provider: "deepseek",
      model: "deepseek-v4-flash",
      attemptCount: 2,
      status: "provider_rate_limited",
    }));
  });

  it("명시 선택 제공자가 설정되지 않았으면 다른 키가 있어도 외부 호출 전에 거절한다", async () => {
    delete process.env.ZAI_API_KEY;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, reserve } = createService();

    await expect(
      complete(service, "studio-user-unconfigured-explicit", { ...compositionInput, provider: "zai" })
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
  });
});
