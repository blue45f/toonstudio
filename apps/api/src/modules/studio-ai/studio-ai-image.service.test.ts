import { deflateSync } from "node:zlib";

import { HttpException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studioAiCanonicalImageRequestHash } from "./studio-ai-idempotency";
import {
  InMemoryStudioAiImageBudgetStore,
  resolveStudioAiImageLimits,
  studioAiImageBudgetDecision,
  type StudioAiImageBudgetStore,
} from "./studio-ai-image-budget";
import { STUDIO_AI_IMAGE_STEPS, StudioAiImageService } from "./studio-ai-image.service";
import {
  extractVerifiedPngTextMetadata,
  injectAiBasicActPngMetadata,
} from "./studio-ai-png-metadata";

import type { StudioAiAdmissionGate } from "./studio-ai-admission";

const originalEnv = { ...process.env };
const ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
const IDEMPOTENCY_KEY = "studio-ai-image-0000000000000001";
const INPUT = { promptVersion: 1 as const, prompt: "비 오는 밤 골목, 네온 간판" };
const FLUX_ENDPOINT = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`;
const KLEIN_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const KLEIN_ENDPOINT = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/ai/run/${KLEIN_MODEL}`;

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
}

/** 구조만 맞는 회색조 PNG(검사기는 CRC를 보지 않는다). */
function pngBase64(width: number, height: number): string {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(Buffer.alloc((width + 1) * height))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]).toString("base64");
}

const GENERATED_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).toString("base64");
const REFERENCE = { contentType: "image/png" as const, base64: pngBase64(64, 48) };

function configureCloudflarePool(): void {
  process.env.STUDIO_AI_FREE_POOL_ENABLED = "true";
  process.env.STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID = ACCOUNT_ID;
  process.env.STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN = "cloudflare-image-token";
  process.env.STUDIO_AI_FREE_CLOUDFLARE_CONFIRMED = "true";
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function admissionGate(overrides: Partial<Record<keyof StudioAiAdmissionGate, unknown>> = {}) {
  const gate = {
    acquire: vi.fn().mockResolvedValue({
      status: "acquired",
      lease: { token: "image-lease-token-000000000000000001", fence: "3", expiresAt: new Date("2026-10-30T00:01:00Z") },
      receipt: { userKeyHash: new Uint8Array(32).fill(1), requestHash: new Uint8Array(32).fill(2), fence: "3" },
    }),
    renew: vi.fn(async (input: { token: string; fence: string }) => ({
      token: input.token,
      fence: input.fence,
      expiresAt: new Date("2026-10-30T00:02:00Z"),
    })),
    release: vi.fn().mockResolvedValue(true),
    markSent: vi.fn().mockResolvedValue(true),
    markSucceeded: vi.fn().mockResolvedValue(true),
    markAmbiguous: vi.fn().mockResolvedValue(true),
    abandonBeforeSend: vi.fn().mockResolvedValue(true),
    abandonSafeRejection: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
  return gate;
}

function createService(input: { gate?: ReturnType<typeof admissionGate>; budget?: StudioAiImageBudgetStore } = {}) {
  const gate = input.gate ?? admissionGate();
  const budget = input.budget ?? new InMemoryStudioAiImageBudgetStore();
  return { service: new StudioAiImageService(gate as unknown as StudioAiAdmissionGate, budget), gate, budget };
}

async function captureHttpException(promise: Promise<unknown>): Promise<HttpException> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpException) return error;
    throw error;
  }
  throw new Error("Expected HttpException");
}

function successRecord(userId: string, model = "m") {
  return { userId, provider: "cloudflare" as const, model, attemptCount: 1, status: "success" as const, startedAt: new Date(), finishedAt: new Date() };
}

describe("StudioAiImageService — 키 없는 무료 이미지 생성", () => {
  beforeEach(() => {
    process.env = { ...originalEnv };
    configureCloudflarePool();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.unstubAllGlobals();
  });

  it("무료 풀 FLUX로 1024×1024 이미지를 만들고 영수증·원장·남은 장수를 남긴다", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ success: true, result: { image: "aW1hZ2U=" } }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, gate, budget } = createService();

    const result = await service.generate("user-1", { ...INPUT, seed: 42 }, IDEMPOTENCY_KEY);

    expect(result).toMatchObject({
      image: { base64: "aW1hZ2U=", contentType: "image/jpeg", width: 1024, height: 1024 },
      provider: "cloudflare",
      model: "@cf/black-forest-labs/flux-1-schnell",
      quota: { userDailyLimit: 10, userRemaining: 9 },
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(FLUX_ENDPOINT);
    expect(JSON.parse(String(init.body))).toEqual({ prompt: INPUT.prompt, steps: STUDIO_AI_IMAGE_STEPS, seed: 42 });
    expect(gate.markSent).toHaveBeenCalledTimes(1);
    expect(gate.markSucceeded).toHaveBeenCalledTimes(1);
    expect(gate.release).toHaveBeenCalledTimes(1);
    expect((budget as InMemoryStudioAiImageBudgetStore).records).toMatchObject([
      { userId: "user-1", provider: "cloudflare", status: "success", attemptCount: 1 },
    ]);
  });

  it("무료 풀에 이미지 제공자가 없으면 admission 전에 준비 안 됨으로 거절한다", async () => {
    delete process.env.STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, gate } = createService();

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toMatchObject({ code: "FREE_AI_IMAGE_UNAVAILABLE", settingsHref: "/settings/ai" });
    expect(gate.acquire).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("작업 식별자가 없으면 400으로 거절한다", async () => {
    const { service, gate } = createService();
    const error = await captureHttpException(service.generate("user-1", INPUT, undefined));
    expect(error.getStatus()).toBe(400);
    expect(gate.acquire).not.toHaveBeenCalled();
  });

  it("오늘 사용자 장수를 다 쓰면 제공자를 부르지 않고 429로 알린다", async () => {
    process.env.STUDIO_AI_IMAGE_USER_DAILY_LIMIT = "2";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const budget = new InMemoryStudioAiImageBudgetStore();
    for (let index = 0; index < 2; index += 1) await budget.record(successRecord("user-1"));
    const { service, gate } = createService({ budget });

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(429);
    expect(error.getResponse()).toMatchObject({ code: "FREE_AI_IMAGE_DAILY_LIMIT", dailyLimit: 2 });
    expect(gate.abandonBeforeSend).toHaveBeenCalledTimes(1);
    expect(gate.markSent).not.toHaveBeenCalled();
    expect(gate.release).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("추론 전에 거절된 호출은 장수에 세지 않는다", async () => {
    process.env.STUDIO_AI_IMAGE_USER_DAILY_LIMIT = "1";
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: true, result: { image: "aW1n" } })));
    const budget = new InMemoryStudioAiImageBudgetStore();
    await budget.record({ ...successRecord("user-1"), status: "provider_rate_limited" });
    const { service } = createService({ budget });

    await expect(service.generate("user-1", INPUT, IDEMPOTENCY_KEY)).resolves.toMatchObject({ quota: { userRemaining: 0 } });
  });

  it("서비스 전체 장수를 다 쓰면 다른 사용자도 429로 막는다", async () => {
    process.env.STUDIO_AI_IMAGE_GLOBAL_DAILY_LIMIT = "1";
    const budget = new InMemoryStudioAiImageBudgetStore();
    await budget.record(successRecord("user-2"));
    const { service } = createService({ budget });

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(429);
    expect(error.getResponse()).toMatchObject({ code: "FREE_AI_IMAGE_POOL_EXHAUSTED" });
  });

  it("원장이 이미지 작업을 기록할 수 없는 스키마면 열지 않는다(fail-closed)", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, gate } = createService({ budget: new InMemoryStudioAiImageBudgetStore(false) });

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toMatchObject({ code: "FREE_AI_IMAGE_UNAVAILABLE" });
    expect(gate.abandonBeforeSend).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("장수를 확인하지 못하면 제공자를 부르지 않는다", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const budget: StudioAiImageBudgetStore = {
      todayUsage: vi.fn().mockRejectedValue(new Error("db down")),
      record: vi.fn(),
      reserve: vi.fn().mockRejectedValue(new Error("db down")),
      finalizeReservation: vi.fn(),
      releaseReservation: vi.fn(),
    };
    const { service } = createService({ budget });

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["acquire", "usage", "renew", "markSent"] as const)("%s 저장소 실패는 확정된 전송 전 오류 코드를 반환한다", async (phase) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const gate = admissionGate();
    const budget = new InMemoryStudioAiImageBudgetStore();
    if (phase === "usage") vi.spyOn(budget, "reserve").mockRejectedValueOnce(new Error("usage unavailable"));
    else gate[phase].mockRejectedValueOnce(new Error("admission unavailable"));
    const { service } = createService({ gate, budget });
    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));
    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toMatchObject({ code: phase === "usage" ? "FREE_AI_USAGE_LEDGER_UNAVAILABLE" : "FREE_AI_ADMISSION_UNAVAILABLE" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["usage", "renew", "markSent"] as const)("%s 비동기 대기 중 취소는 전송 전 취소로 구분한다", async (phase) => {
    const controller = new AbortController();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const gate = admissionGate();
    const budget = new InMemoryStudioAiImageBudgetStore();
    if (phase === "usage") vi.spyOn(budget, "reserve").mockImplementationOnce(async (reserveInput) => {
      const reserved = await InMemoryStudioAiImageBudgetStore.prototype.reserve.call(budget, reserveInput);
      controller.abort();
      return reserved;
    });
    else if (phase === "renew") gate.renew.mockImplementationOnce(async (input) => {
      controller.abort();
      return { ...input, expiresAt: new Date(Date.now() + 60_000) };
    });
    else gate.markSent.mockImplementationOnce(async () => { controller.abort(); return true; });
    const { service } = createService({ gate, budget });
    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY, controller.signal));
    expect(error.getStatus()).toBe(499);
    expect(error.getResponse()).toMatchObject({ code: "REQUEST_CANCELLED_BEFORE_SEND" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gate.markAmbiguous).not.toHaveBeenCalled();
    expect(budget.records).toHaveLength(0);
  });

  it("markSent가 쓰인 뒤 ACK만 유실되어도 실제 전송 전 영수증을 안전하게 해제한다", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const gate = admissionGate();
    gate.markSent.mockRejectedValueOnce(new Error("acknowledgement lost"));
    gate.abandonBeforeSend.mockResolvedValueOnce(false);
    const { service } = createService({ gate });
    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));
    expect(error.getStatus()).toBe(503);
    expect(gate.abandonSafeRejection).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("무료 할당 소진(429)은 안전한 거절로 풀고 장수에 세지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: false, errors: [{ code: 4006 }] }, 429)));
    const { service, gate, budget } = createService();

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(429);
    expect(error.getResponse()).toMatchObject({ code: "FREE_AI_IMAGE_POOL_EXHAUSTED" });
    expect(gate.abandonSafeRejection).toHaveBeenCalledTimes(1);
    expect(gate.markAmbiguous).not.toHaveBeenCalled();
    expect((budget as InMemoryStudioAiImageBudgetStore).records[0]?.status).toBe("provider_rate_limited");
    await expect(budget.todayUsage("user-1")).resolves.toMatchObject({ userImages: 0 });
  });

  it("제공자 5xx는 재전송하지 않고 처리 여부 모름으로 남겨 장수에 센다", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ success: false }, 503));
    vi.stubGlobal("fetch", fetchMock);
    const { service, gate, budget } = createService();

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(gate.markAmbiguous).toHaveBeenCalledTimes(1);
    expect((budget as InMemoryStudioAiImageBudgetStore).records[0]?.status).toBe("provider_error");
    await expect(budget.todayUsage("user-1")).resolves.toMatchObject({ userImages: 1 });
  });

  it("연결 실패도 재전송하지 않고 network_error로 남긴다", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    vi.stubGlobal("fetch", fetchMock);
    const { service, gate, budget } = createService();

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(gate.markAmbiguous).toHaveBeenCalledTimes(1);
    expect((budget as InMemoryStudioAiImageBudgetStore).records[0]?.status).toBe("network_error");
  });

  it("제공자가 설명을 거절(400)하면 422로 알리고, 같은 키의 재시도를 막지 않으며 장수에 세지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: false, errors: [{ code: 3030 }] }, 400)));
    const { service, gate, budget } = createService();

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(422);
    expect(error.getResponse()).toMatchObject({ code: "FREE_AI_IMAGE_REJECTED" });
    expect(gate.abandonSafeRejection).toHaveBeenCalledTimes(1);
    expect((budget as InMemoryStudioAiImageBudgetStore).records[0]?.status).toBe("content_filtered");
    await expect(budget.todayUsage("user-1")).resolves.toMatchObject({ userImages: 0 });
  });

  it("운영 이미지 키의 인증 거절은 사용자 장수에 남기지 않고 준비 안 됨으로 알린다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: false, errors: [{ code: 10000 }] }, 401)));
    const { service, gate, budget } = createService();

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toMatchObject({ code: "FREE_AI_IMAGE_UNAVAILABLE" });
    expect(gate.abandonSafeRejection).toHaveBeenCalledTimes(1);
    expect((budget as InMemoryStudioAiImageBudgetStore).records).toHaveLength(0);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("cloudflare-image-token");
  });

  it("HTTP 200인데 이미지가 없으면 깨진 성공으로 보고 재전송하지 않는다", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ success: true, result: {} }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, gate } = createService();

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(gate.markAmbiguous).toHaveBeenCalledTimes(1);
  });

  it("클라이언트가 끊으면 499로 끝내고 처리 여부 모름으로 남긴다", async () => {
    const controller = new AbortController();
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      controller.abort();
    })));
    const { service, gate, budget } = createService();

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY, controller.signal));

    expect(error.getStatus()).toBe(499);
    expect(gate.markAmbiguous).toHaveBeenCalledTimes(1);
    expect((budget as InMemoryStudioAiImageBudgetStore).records[0]?.status).toBe("client_aborted");
  });

  it("제공자에 닿기 전에 끊긴 요청은 영수증을 풀고 하루 장수에 남기지 않는다", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const inner = new InMemoryStudioAiImageBudgetStore();
    const budget: StudioAiImageBudgetStore = {
      todayUsage: (userId: string) => inner.todayUsage(userId),
      record: (record) => inner.record(record),
      reserve: vi.fn(async (input) => {
        const res = await inner.reserve(input);
        controller.abort();
        return res;
      }),
      finalizeReservation: vi.fn((id, record) => inner.finalizeReservation(id, record)),
      releaseReservation: vi.fn((id) => inner.releaseReservation(id)),
    };
    const { service, gate } = createService({ budget });

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY, controller.signal));

    expect(error.getStatus()).toBe(499);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gate.markSent).not.toHaveBeenCalled();
    expect(gate.abandonBeforeSend).toHaveBeenCalledTimes(1);
    expect(gate.markAmbiguous).not.toHaveBeenCalled();
    expect(budget.finalizeReservation).not.toHaveBeenCalled();
    expect(budget.releaseReservation).toHaveBeenCalledTimes(1);
    expect(inner.records).toHaveLength(0);
  });

  it("보낼 권한(markSent)을 얻은 직후 끊기면 제공자에 보내지 않고 사전 거절로 영수증을 푼다", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const gate = admissionGate({
      markSent: vi.fn(async () => {
        controller.abort();
        return true;
      }),
    });
    const { service, budget } = createService({ gate });

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY, controller.signal));

    expect(error.getStatus()).toBe(499);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gate.abandonSafeRejection).toHaveBeenCalledTimes(1);
    expect(gate.markAmbiguous).not.toHaveBeenCalled();
    expect((budget as InMemoryStudioAiImageBudgetStore).records).toHaveLength(0);
  });

  it("보내기 직전 lease를 갱신하지 못하면(더 새 fence) 제공자에 보내지 않고 닫는다", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const gate = admissionGate({ renew: vi.fn().mockResolvedValue(null) });
    const { service, budget } = createService({ gate });

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(503);
    expect(gate.renew).toHaveBeenCalledWith({
      userId: "user-1",
      token: "image-lease-token-000000000000000001",
      fence: "3",
      leaseMs: 75_000,
    });
    expect(gate.markSent).not.toHaveBeenCalled();
    expect(gate.abandonBeforeSend).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect((budget as InMemoryStudioAiImageBudgetStore).records).toHaveLength(0);
  });

  it("캐릭터 참조를 함께 보내면 FLUX.2 klein 멀티파트로 그리고 서비스 예산에서 두 단위로 센다", async () => {
    let form: FormData | undefined;
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      form = init.body as FormData;
      return jsonResponse({ success: true, result: { image: GENERATED_PNG } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { service, gate, budget } = createService();

    const result = await service.generate(
      "user-1",
      { ...INPUT, prompt: "image 0 is the heroine. Draw her in the rain.", seed: 9, references: [REFERENCE] },
      IDEMPOTENCY_KEY,
    );

    expect(result).toMatchObject({
      image: { base64: GENERATED_PNG, contentType: "image/png", width: 1024, height: 1024 },
      provider: "cloudflare",
      model: KLEIN_MODEL,
      quota: { userDailyLimit: 10, userRemaining: 9 },
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(KLEIN_ENDPOINT);
    expect(form?.get("prompt")).toBe("image 0 is the heroine. Draw her in the rain.");
    expect(form?.get("width")).toBe("1024");
    expect(form?.get("seed")).toBe("9");
    const reference = form?.get("input_image_0") as File;
    expect(Buffer.from(await reference.arrayBuffer()).toString("base64")).toBe(REFERENCE.base64);
    expect(gate.markSucceeded).toHaveBeenCalledTimes(1);
    expect((budget as InMemoryStudioAiImageBudgetStore).records).toMatchObject([{ model: KLEIN_MODEL, status: "success" }]);
    await expect(budget.todayUsage("user-1")).resolves.toMatchObject({ userImages: 1, globalUnits: 2 });
  });

  it.each([
    ["가로·세로 512px를 넘는 참조", { contentType: "image/png" as const, base64: pngBase64(600, 300) }],
    ["선언한 형식과 바이트가 다른 참조", { contentType: "image/jpeg" as const, base64: REFERENCE.base64 }],
    ["이미지가 아닌 참조", { contentType: "image/png" as const, base64: Buffer.from("not an image").toString("base64") }],
  ])("%s는 admission 전에 422로 거절한다", async (_label, reference) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, gate } = createService();

    const error = await captureHttpException(
      service.generate("user-1", { ...INPUT, references: [reference] }, IDEMPOTENCY_KEY),
    );

    expect(error.getStatus()).toBe(422);
    expect(error.getResponse()).toMatchObject({ code: "FREE_AI_IMAGE_REFERENCE_INVALID" });
    expect(gate.acquire).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("서비스 예산이 한 단위만 남으면 참조 생성(두 단위)은 막고 일반 생성은 허용한다", async () => {
    process.env.STUDIO_AI_IMAGE_GLOBAL_DAILY_LIMIT = "2";
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: true, result: { image: "aW1hZ2U=" } })));
    const budget = new InMemoryStudioAiImageBudgetStore();
    await budget.record(successRecord("user-2", "@cf/black-forest-labs/flux-1-schnell"));
    const { service } = createService({ budget });

    const error = await captureHttpException(
      service.generate("user-1", { ...INPUT, references: [REFERENCE] }, IDEMPOTENCY_KEY),
    );
    expect(error.getStatus()).toBe(429);
    expect(error.getResponse()).toMatchObject({ code: "FREE_AI_IMAGE_POOL_EXHAUSTED" });

    await expect(service.generate("user-1", INPUT, "studio-ai-image-0000000000000002")).resolves.toMatchObject({
      model: "@cf/black-forest-labs/flux-1-schnell",
    });
  });

  it("서로 다른 사용자의 동시 요청이 겹쳐도 전역 일일 한도(globalDailyImages)를 넘지 않는다", async () => {
    process.env.STUDIO_AI_IMAGE_GLOBAL_DAILY_LIMIT = "1";
    let releaseFirstFetch!: () => void;
    const firstFetchEntered = new Promise<void>((resolve) => {
      vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((respond) => {
        resolve();
        releaseFirstFetch = () => respond(jsonResponse({ success: true, result: { image: GENERATED_PNG } }));
      })));
    });
    const budget = new InMemoryStudioAiImageBudgetStore();
    const { service } = createService({ budget });

    const firstRequest = service.generate("user-1", INPUT, IDEMPOTENCY_KEY);
    await firstFetchEntered;

    const secondError = await captureHttpException(
      service.generate("user-2", INPUT, "studio-ai-image-0000000000000002"),
    );
    expect(secondError.getStatus()).toBe(429);
    expect(secondError.getResponse()).toMatchObject({ code: "FREE_AI_IMAGE_POOL_EXHAUSTED" });
    expect(fetch).toHaveBeenCalledTimes(1);

    releaseFirstFetch();
    await expect(firstRequest).resolves.toMatchObject({ model: "@cf/black-forest-labs/flux-1-schnell" });
    await expect(budget.todayUsage("user-1")).resolves.toMatchObject({ userImages: 1, globalUnits: 1 });
  });

  it("참조 모델이 allowlist 밖이면 참조 요청만 503으로 거절한다", async () => {
    process.env.STUDIO_AI_FREE_CLOUDFLARE_REFERENCE_IMAGE_MODEL = "@cf/black-forest-labs/flux-2-dev";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, gate } = createService();

    const error = await captureHttpException(
      service.generate("user-1", { ...INPUT, references: [REFERENCE] }, IDEMPOTENCY_KEY),
    );

    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toMatchObject({ code: "FREE_AI_IMAGE_UNAVAILABLE" });
    expect(gate.acquire).not.toHaveBeenCalled();
    expect(service.status().references).toMatchObject({ configured: false });
  });

  it.each([
    ["rate_limited", 429],
    ["busy", 429],
  ] as const)("admission이 %s이면 제공자를 부르지 않는다", async (status, httpStatus) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const gate = admissionGate({ acquire: vi.fn().mockResolvedValue({ status }) });
    const { service } = createService({ gate });

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(httpStatus);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("같은 작업 식별자를 다른 장면에 재사용하면 409로 막는다", async () => {
    const gate = admissionGate({
      acquire: vi.fn().mockResolvedValue({ status: "idempotency_conflict", reason: "key_reused_with_different_request" }),
    });
    const { service } = createService({ gate });

    const error = await captureHttpException(service.generate("user-1", INPUT, IDEMPOTENCY_KEY));

    expect(error.getStatus()).toBe(409);
  });

  it("상태 응답은 무료 이미지 준비 여부·일일 장수·약관 배지를 싣고 비밀값은 싣지 않는다", () => {
    const { service } = createService();
    const status = service.status();
    expect(status).toMatchObject({
      configured: true,
      provider: "cloudflare",
      width: 1024,
      height: 1024,
      userDailyLimit: 10,
      references: { configured: true, model: KLEIN_MODEL, maxReferences: 4, maxEdge: 512 },
    });
    expect(JSON.stringify(status)).not.toContain("cloudflare-image-token");
    delete process.env.STUDIO_AI_FREE_POOL_ENABLED;
    expect(service.status()).toMatchObject({ configured: false, provider: "none", references: { configured: false } });
  });
});

describe("이미지 일일 한도·요청 지문", () => {
  it("환경값이 없거나 잘못되면 기본값을 쓰고 상한을 넘지 않는다", () => {
    expect(resolveStudioAiImageLimits({})).toEqual({ userDailyImages: 10, globalDailyImages: 150 });
    expect(resolveStudioAiImageLimits({ STUDIO_AI_IMAGE_USER_DAILY_LIMIT: "0", STUDIO_AI_IMAGE_GLOBAL_DAILY_LIMIT: "abc" }))
      .toEqual({ userDailyImages: 10, globalDailyImages: 150 });
    expect(resolveStudioAiImageLimits({ STUDIO_AI_IMAGE_USER_DAILY_LIMIT: "100000", STUDIO_AI_IMAGE_GLOBAL_DAILY_LIMIT: "9999999" }))
      .toEqual({ userDailyImages: 200, globalDailyImages: 5_000 });
  });

  it("원장 준비가 먼저고, 사용자 한도가 서비스 한도보다 먼저다", () => {
    const limits = { userDailyImages: 2, globalDailyImages: 3 };
    expect(studioAiImageBudgetDecision({ ledgerReady: false, userImages: 0, globalUnits: 0 }, limits)).toBe("ledger_not_ready");
    expect(studioAiImageBudgetDecision({ ledgerReady: true, userImages: 2, globalUnits: 3 }, limits)).toBe("user_limit");
    expect(studioAiImageBudgetDecision({ ledgerReady: true, userImages: 1, globalUnits: 3 }, limits)).toBe("global_limit");
    expect(studioAiImageBudgetDecision({ ledgerReady: true, userImages: 1, globalUnits: 2 }, limits)).toBe("allowed");
    // 참조 이미지(두 단위)는 남은 예산이 두 단위 이상일 때만 연다.
    expect(studioAiImageBudgetDecision({ ledgerReady: true, userImages: 1, globalUnits: 2 }, limits, 2)).toBe("global_limit");
    expect(studioAiImageBudgetDecision({ ledgerReady: true, userImages: 1, globalUnits: 1 }, limits, 2)).toBe("allowed");
  });

  it("요청 지문은 작업 식별자·장면·seed·참조가 다르면 달라지고 같으면 같다", () => {
    const base = studioAiCanonicalImageRequestHash(INPUT, IDEMPOTENCY_KEY);
    expect(studioAiCanonicalImageRequestHash(INPUT, IDEMPOTENCY_KEY)).toEqual(base);
    expect(studioAiCanonicalImageRequestHash({ ...INPUT, prompt: "다른 장면" }, IDEMPOTENCY_KEY)).not.toEqual(base);
    expect(studioAiCanonicalImageRequestHash({ ...INPUT, seed: 1 }, IDEMPOTENCY_KEY)).not.toEqual(base);
    expect(studioAiCanonicalImageRequestHash(INPUT, "studio-ai-image-0000000000000002")).not.toEqual(base);
    const withReference = studioAiCanonicalImageRequestHash({ ...INPUT, references: [REFERENCE] }, IDEMPOTENCY_KEY);
    expect(withReference).not.toEqual(base);
    expect(studioAiCanonicalImageRequestHash({ ...INPUT, references: [REFERENCE] }, IDEMPOTENCY_KEY)).toEqual(withReference);
    expect(studioAiCanonicalImageRequestHash(
      { ...INPUT, references: [{ ...REFERENCE, base64: pngBase64(65, 48) }] },
      IDEMPOTENCY_KEY,
    )).not.toEqual(withReference);
  });
});

describe("AI 기본법 제31조 PNG tEXt 메타데이터 주입", () => {
  it("유효한 PNG 응답에 IEEE CRC-32가 검증된 AI-Generated/Generator/Compliance tEXt 청크를 IEND 직전에 주입한다", async () => {
    const validPng = pngBase64(16, 16);
    const tagged = injectAiBasicActPngMetadata(validPng, "ToonStudio/Cloudflare-FLUX");
    expect(tagged.embedded).toBe(true);
    const extracted = extractVerifiedPngTextMetadata(Buffer.from(tagged.base64, "base64"));
    expect(extracted).toEqual({
      "AI-Generated": "true",
      Generator: "ToonStudio/Cloudflare-FLUX",
      Compliance: "KR-AI-Basic-Act-Art31",
    });

    // StudioAiImageService.generate() 통합 경로 검증
    process.env = { ...originalEnv };
    configureCloudflarePool();
    const fetchMock = vi.fn(async () => jsonResponse({ success: true, result: { image: validPng } }));
    vi.stubGlobal("fetch", fetchMock);
    const { service } = createService();

    const result = await service.generate("user-png", { ...INPUT }, IDEMPOTENCY_KEY);
    expect(result.aiDisclosure).toEqual({
      aiGenerated: true,
      generator: "ToonStudio/Cloudflare-FLUX",
      compliance: "KR-AI-Basic-Act-Art31",
      embeddedPngText: true,
    });
    const outText = extractVerifiedPngTextMetadata(Buffer.from(result.image.base64, "base64"));
    expect(outText).toEqual({
      "AI-Generated": "true",
      Generator: "ToonStudio/Cloudflare-FLUX",
      Compliance: "KR-AI-Basic-Act-Art31",
    });
    vi.unstubAllGlobals();
    process.env = { ...originalEnv };
  });
});
