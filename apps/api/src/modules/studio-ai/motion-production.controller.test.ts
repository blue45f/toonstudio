import "reflect-metadata";
import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import { configureCors } from "../../config/cors";
import { MotionProductionController, MOTION_PROVIDER_CLIENT } from "./motion-production.controller";
import { MotionProviderClient, MotionProviderError, type MotionProviderResult } from "./motion-provider-client";
import { MotionValidationError } from "./motion-provider-contract";

const nativeFetch = globalThis.fetch.bind(globalThis);
const provider = new MotionProviderClient(async () => { throw new Error("시험에서 허용하지 않은 외부 호출"); });
const accepted: MotionProviderResult = { kind: "video", status: "accepted", taskId: "123", traceId: "trace-fixture", outputVerified: false };
const completed: MotionProviderResult = { ...accepted, status: "completed", providerStatus: 1, outputUrl: "https://media.pixverse.ai/result.mp4" };
const sample = Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0]);
const auth = { "x-user-id": "test-actor", "x-motion-api-key": "test-only-motion-key", "content-type": "application/json" };
const body = JSON.stringify({ operation: "text-to-video", payload: {}, costConfirmed: true });

@Module({ controllers: [MotionProductionController], providers: [{ provide: MOTION_PROVIDER_CLIENT, useValue: provider }] })
class MotionTestModule {}

describe("미디어 제작 HTTP 경계", () => {
  let app: INestApplication;
  let origin: string;
  beforeAll(async () => {
    app = await NestFactory.create(MotionTestModule, { logger: false });
    configureCors(app, { NODE_ENV: "production" });
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}/api/studio-ai/motion`;
  });
  beforeEach(() => {
    vi.spyOn(provider, "submit").mockResolvedValue(accepted);
    vi.spyOn(provider, "status").mockResolvedValue(completed);
    vi.spyOn(provider, "catalog").mockResolvedValue({ kind: "catalog", status: "completed", traceId: "trace-fixture", outputVerified: false, data: { catalog: "templates", items: [], page: 2, pageSize: 100 } });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  afterAll(async () => { await app.close(); });

  it("인증되지 않은 요청은 공급자를 호출하지 않는다", async () => {
    const response = await nativeFetch(`${origin}/requests`, { method: "POST", headers: { "content-type": "application/json" }, body });
    expect(response.status).toBe(401);
    expect(provider.submit).not.toHaveBeenCalled();
  });
  it("과금 확인이 없거나 허용되지 않은 envelope 필드는 거부한다", async () => {
    for (const input of [{ operation: "text-to-video", payload: {} }, { operation: "select-mask", payload: {}, costConfirmed: false }, { operation: "text-to-video", payload: {}, costConfirmed: true, apiKey: "disallowed" }]) {
      const response = await nativeFetch(`${origin}/requests`, { method: "POST", headers: auth, body: JSON.stringify(input) });
      expect(response.status).toBe(400);
    }
    expect(provider.submit).not.toHaveBeenCalled();
  });
  it("공급자 401은 ToonStudio 로그아웃을 유발하는 401로 전파하지 않는다", async () => {
    vi.mocked(provider.submit).mockRejectedValue(new MotionProviderError("HTTP_ERROR", "upstream rejected", 401));
    const response = await nativeFetch(`${origin}/requests`, { method: "POST", headers: auth, body });
    expect(response.status).toBe(400);
  });
  it("계약 검증 오류를 접수 미확인 오류와 구분한다", async () => {
    vi.mocked(provider.submit).mockRejectedValue(new MotionValidationError("invalid payload"));
    const response = await nativeFetch(`${origin}/requests`, { method: "POST", headers: auth, body });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "MOTION_INPUT_INVALID", retryable: false });
  });
  it("접수 미확인 오류는 재시도 불가와 복구 필요를 돌려준다", async () => {
    vi.mocked(provider.submit).mockRejectedValue(new MotionProviderError("TRANSPORT_ERROR", "timeout", 502, "trace", true));
    const response = await nativeFetch(`${origin}/requests`, { method: "POST", headers: auth, body });
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: "MOTION_SUBMISSION_UNKNOWN", retryable: false, deliveryUnknown: true });
  });
  it("공급자의 내부 업무 오류도 접수 미확인이면 502로 유지한다", async () => {
    vi.mocked(provider.submit).mockRejectedValue(new MotionProviderError("PROVIDER_REJECTED", "internal failure", 502, "trace", true, 500));
    const response = await nativeFetch(`${origin}/requests`, { method: "POST", headers: auth, body });
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: "MOTION_SUBMISSION_UNKNOWN", deliveryUnknown: true });
  });
  it("공급자 완료와 원본 저장 완료를 혼동하지 않는다", async () => {
    const response = await nativeFetch(`${origin}/tasks/123`, { headers: auth });
    expect(await response.json()).toMatchObject({ id: "123", state: "succeeded", url: completed.outputUrl });
  });
  it("운영 Origin의 BYOK preflight와 결과 해시 헤더를 허용한다", async () => {
    const response = await nativeFetch(`${origin}/requests`, { method: "OPTIONS", headers: {
      Origin: "https://www.toonstudio.cloud", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-motion-api-key,content-type,x-user-id",
    } });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-headers")).toContain("x-motion-api-key");
    expect(response.headers.get("access-control-expose-headers")).toContain("x-content-sha256");
  });
  it("100개 이후 목록을 조회하고 잘못된 페이지는 외부 호출 전에 거부한다", async () => {
    const response = await nativeFetch(`${origin}/catalog/templates?page=2`, { headers: auth });
    expect(response.status).toBe(200);
    expect(provider.catalog).toHaveBeenCalledWith("test-only-motion-key", "templates", { page: 2 });
    for (const page of ["0", "-1", "1.1", "10001", "Infinity"]) {
      expect((await nativeFetch(`${origin}/catalog/templates?page=${page}`, { headers: auth })).status).toBe(400);
    }
    expect(provider.catalog).toHaveBeenCalledTimes(1);
  });
  it("원본 버퍼는 사용자별 1개·프로세스별 2개까지 점유한다", async () => {
    let release: () => void = () => { throw new Error("gate not ready"); };
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(provider.status).mockImplementation(async () => { await gate; return completed; });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response(sample)));
    const first = nativeFetch(`${origin}/artifacts/123`, { method: "POST", headers: auth });
    await vi.waitFor(() => expect(provider.status).toHaveBeenCalledTimes(1));
    const duplicate = await nativeFetch(`${origin}/artifacts/123`, { method: "POST", headers: auth });
    expect(duplicate.status).toBe(429);
    const second = nativeFetch(`${origin}/artifacts/456`, { method: "POST", headers: { ...auth, "x-user-id": "second-actor" } });
    await vi.waitFor(() => expect(provider.status).toHaveBeenCalledTimes(2));
    const excessive = await nativeFetch(`${origin}/artifacts/789`, { method: "POST", headers: { ...auth, "x-user-id": "third-actor" } });
    expect(excessive.status).toBe(429);
    release();
    const responses = await Promise.all([first, second]);
    for (const response of responses) { expect(response.status).toBe(200); expect((await response.arrayBuffer()).byteLength).toBe(sample.byteLength); }
    const next = await nativeFetch(`${origin}/artifacts/123`, { method: "POST", headers: auth });
    expect(next.status).toBe(200);
    expect(next.headers.get("x-content-sha256")).toMatch(/^[0-9a-f]{64}$/u);
  });
  it("사용자가 연결을 끊으면 원본 전송도 취소하고 슬롯을 반납한다", async () => {
    let upstreamSignal: AbortSignal | null = null;
    const transport = vi.fn<typeof fetch>(async (_url, init) => {
      upstreamSignal = init?.signal ?? null;
      return await new Promise<Response>((_resolve, reject) => { init?.signal?.addEventListener("abort", () => reject(new Error("cancelled")), { once: true }); });
    });
    vi.stubGlobal("fetch", transport);
    const cancellation = new AbortController();
    const pending = nativeFetch(`${origin}/artifacts/123`, { method: "POST", headers: auth, signal: cancellation.signal }).catch((error: unknown) => error);
    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(1));
    cancellation.abort();
    await pending;
    await vi.waitFor(() => expect(upstreamSignal?.aborted).toBe(true));
    transport.mockResolvedValue(new Response(sample));
    await vi.waitFor(async () => { const response = await nativeFetch(`${origin}/artifacts/123`, { method: "POST", headers: auth }); expect(response.status).toBe(200); });
  });
});
