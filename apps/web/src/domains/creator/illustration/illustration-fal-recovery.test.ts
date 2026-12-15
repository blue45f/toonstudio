// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runIllustrationFalQueue, type IllustrationFalFetch } from "./illustration-fal-queue";
import { cancelIllustrationFalReceipt, listIllustrationFalReceipts, queryIllustrationFalReceipt } from "./illustration-fal-recovery";
import {
  deferredRecovery, recoveryFixture, replaceFixtureReceipt, RECOVERY_OUTPUT, RECOVERY_OUTPUT_URL,
  RECOVERY_REQUEST_ID, RECOVERY_RESULT_URL, RECOVERY_STATUS_URL,
} from "./illustration-fal-recovery.test-fixtures";
import { connectTrainedModelAccount, falJson, pngResponse, TRAINED_PNG_BASE64, TRAINED_PNG_DATA_URL, TRAINED_TEST_FAL_KEY } from "./illustration-trained-models.test-fixtures";

const managed = vi.hoisted(() => vi.fn());
vi.mock("../workspace/server-ai-client", () => ({ generateStudioServerFreeImage: managed, STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH: 2000 }));
vi.mock("../ai/studio-ai-free-image-reference", () => ({ prepareStudioFreeImageReference: vi.fn() }));

const closeBitmap = vi.fn();
const bitmap = vi.fn(async () => ({ width: 1, height: 1, close: closeBitmap }));
const CANCEL_URL = RECOVERY_RESULT_URL + "/cancel";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("createImageBitmap", bitmap);
  bitmap.mockResolvedValue({ width: 1, height: 1, close: closeBitmap });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function completedFetch() {
  return vi.fn<IllustrationFalFetch>()
    .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
    .mockResolvedValueOnce(falJson(RECOVERY_OUTPUT))
    .mockResolvedValueOnce(pngResponse());
}

describe("새 제출 없는 fal 추론 복구", () => {
  it("실제 큐가 저장한 v2 기록을 새 입력 없이 열고 GET만으로 원본 PNG를 복구한다", async () => {
    const f = recoveryFixture();
    f.storage.values.clear();
    const submit = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: RECOVERY_REQUEST_ID }))
      .mockResolvedValueOnce(falJson({ status: "IN_PROGRESS" }));
    await expect(runIllustrationFalQueue({ ...f.scope, operationId: f.receipt.operationId,
      modelId: f.receipt.modelId, body: JSON.stringify({ prompt: "saved request", seed: 0 }) },
    { storage: f.storage, fetchImpl: submit, apiKey: TRAINED_TEST_FAL_KEY, maxPolls: 1 })).rejects.toMatchObject({ code: "pending" });
    expect(submit.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "GET"]);
    // 재로드 복구 호출에는 원래 prompt·image·model selection·원고 객체가 없다.
    const operationId = listIllustrationFalReceipts(f.scope, f.deps)[0]?.operationId;
    expect(operationId).toBe(f.receipt.operationId);
    const fetchImpl = completedFetch();
    const recovered = await queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl });
    expect(recovered).toMatchObject({ state: "completed", result: {
      dataUrl: TRAINED_PNG_DATA_URL, width: 1, height: 1, model: "fal-ai/flux-lora/image-to-image",
    }, receipt: { accountScope: f.scope.accountScope, recoveryState: "completed", access: "current" } });
    expect(fetchImpl.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      [RECOVERY_STATUS_URL, "GET"], [RECOVERY_RESULT_URL, "GET"], [RECOVERY_OUTPUT_URL, "GET"],
    ]);
    for (const [, init] of fetchImpl.mock.calls.slice(0, 2)) {
      expect(new Headers(init?.headers).get("authorization")).toBe(`Key ${TRAINED_TEST_FAL_KEY}`);
      expect(init).toMatchObject({ credentials: "omit", redirect: "error", cache: "no-store" });
    }
    const cdn = fetchImpl.mock.calls[2]?.[1];
    expect(new Headers(cdn?.headers).has("authorization")).toBe(false);
    expect(cdn).toMatchObject({ credentials: "omit", redirect: "error" });
    expect(bitmap).toHaveBeenCalledOnce();
    expect(closeBitmap).toHaveBeenCalledOnce();
    expect(managed).not.toHaveBeenCalled();
    expect(f.storage.getItem(f.key)).not.toContain(TRAINED_TEST_FAL_KEY);
  });

  it.each([
    { status: "IN_QUEUE", state: "queued" }, { status: "IN_PROGRESS", state: "running" },
  ])("$status는 한 번만 조회하고 진행 상태를 기록한다", async ({ status, state }) => {
    const f = recoveryFixture();
    replaceFixtureReceipt(f, { preservedMetadata: { original: "keep me" } });
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockResolvedValue(falJson({ status }));
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).resolves.toMatchObject({ state });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe("GET");
    expect(JSON.parse(f.storage.getItem(f.key) ?? "null")).toMatchObject({ recoveryState: state, preservedMetadata: { original: "keep me" } });
    expect(bitmap).not.toHaveBeenCalled();
  });

  it("제공자가 완료 오류를 알리면 실패로 기록하고 이미지나 기본 모델을 만들지 않는다", async () => {
    const f = recoveryFixture();
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockResolvedValue(falJson({ status: "COMPLETED", error: "generation failed" }));
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).resolves.toMatchObject({ state: "failed" });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(bitmap).not.toHaveBeenCalled();
    expect(managed).not.toHaveBeenCalled();
  });

  it.each(["status", "result"] as const)("%s 조회의 404는 찾을 수 없는 요청으로 남기며 재생성하지 않는다", async (stage) => {
    const f = recoveryFixture();
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    if (stage === "result") fetchImpl.mockResolvedValueOnce(falJson({ status: "COMPLETED" }));
    fetchImpl.mockResolvedValueOnce(falJson({ detail: "not found" }, 404));
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).resolves.toMatchObject({ state: "not-found" });
    expect(fetchImpl.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
    expect(JSON.parse(f.storage.getItem(f.key) ?? "null")).toMatchObject({ requestId: RECOVERY_REQUEST_ID, recoveryState: "not-found" });
  });

  it("만료된 CDN 404는 다운로드 실패이며 새 생성·빈 결과로 대체하지 않는다", async () => {
    const f = recoveryFixture();
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson(RECOVERY_OUTPUT))
      .mockResolvedValueOnce(falJson({ error: "expired" }, 404));
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code: "download-failed" });
    expect(fetchImpl.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
    expect(f.storage.getItem(f.key)).toBe(f.raw);
    expect(managed).not.toHaveBeenCalled();
  });

  it.each([
    { patch: { version: 1, accountScope: undefined }, code: "receipt-scope-mismatch" },
    { patch: { accountScope: "fal:" + "b".repeat(64) }, code: "receipt-scope-mismatch" },
    { patch: { state: "submission-unknown", requestId: undefined, statusUrl: undefined, responseUrl: undefined }, code: "submission-unknown" },
    { patch: { statusUrl: "https://other.invalid/steal-key" }, code: "unsafe-queue-url" },
  ])("조회·취소는 불완전하거나 다른 소유 범위인 기록에서 네트워크를 보내지 않는다: $code", async ({ patch, code }) => {
    const f = recoveryFixture();
    const raw = replaceFixtureReceipt(f, patch);
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code });
    await expect(cancelIllustrationFalReceipt(f.scope, f.receipt, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(f.storage.getItem(f.key)).toBe(raw);
  });

  it("없는 기록·손상 원문에는 조회·취소·새 제출을 보내지 않는다", async () => {
    const f = recoveryFixture();
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    f.storage.values.clear();
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code: "receipt-missing" });
    f.storage.values.set(f.key, "broken original");
    await expect(cancelIllustrationFalReceipt(f.scope, f.receipt, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code: "invalid-receipt" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(f.storage.values.get(f.key)).toBe("broken original");
  });

  it.each(["actor", "key", "captured-key"] as const)("시작 전 %s 변경은 GET·PUT 모두 차단한다", async (change) => {
    const f = recoveryFixture();
    if (change === "actor") connectTrainedModelAccount("actor-b");
    if (change === "key") connectTrainedModelAccount("actor-a", "other-test-fal-key");
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    const deps = { ...f.deps, fetchImpl, ...(change === "captured-key" ? { loadApiKey: () => "other-test-fal-key" } : {}) };
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, deps)).rejects.toMatchObject({ code: "account-scope-changed" });
    await expect(cancelIllustrationFalReceipt(f.scope, f.receipt, deps)).rejects.toMatchObject({ code: "account-scope-changed" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(f.storage.getItem(f.key)).toBe(f.raw);
  });

  it.each(["actor", "key"] as const)("상태 GET 중 %s 왕복은 늦은 결과와 기록 변경을 막는다", async (change) => {
    const f = recoveryFixture();
    const pending = deferredRecovery<Response>();
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockReturnValueOnce(pending.promise);
    const work = expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code: "account-scope-changed" });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    connectTrainedModelAccount(change === "actor" ? "actor-b" : "actor-a", "other-test-fal-key");
    connectTrainedModelAccount();
    expect(fetchImpl.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    pending.resolve(falJson({ status: "COMPLETED" }));
    await work;
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(f.storage.getItem(f.key)).toBe(f.raw);
  });

  it("CDN 다운로드 중 연결이 바뀌면 원본 PNG를 복구 결과로 발표하지 않는다", async () => {
    const f = recoveryFixture();
    const pending = deferredRecovery<Response>();
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson(RECOVERY_OUTPUT)).mockReturnValueOnce(pending.promise);
    const work = expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code: "account-scope-changed" });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(3));
    connectTrainedModelAccount("actor-a", "other-test-fal-key");
    pending.resolve(pngResponse());
    await work;
    expect(bitmap).not.toHaveBeenCalled();
    expect(f.storage.getItem(f.key)).toBe(f.raw);
  });

  it("실제 디코드 확인 중 중단하면 비트맵을 닫고 영수증을 보존한다", async () => {
    const f = recoveryFixture();
    const controller = new AbortController();
    const pending = deferredRecovery<Awaited<ReturnType<typeof bitmap>>>();
    bitmap.mockReturnValueOnce(pending.promise);
    const work = expect(queryIllustrationFalReceipt({ ...f.scope, signal: controller.signal }, f.receipt.operationId,
      { ...f.deps, fetchImpl: completedFetch() })).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(bitmap).toHaveBeenCalledOnce());
    controller.abort();
    pending.resolve({ width: 1, height: 1, close: closeBitmap });
    await work;
    expect(closeBitmap).toHaveBeenCalledOnce();
    expect(f.storage.getItem(f.key)).toBe(f.raw);
  });

  it("응답 중 영수증이 바뀌면 늦은 조회가 새 원문을 덮지 않는다", async () => {
    const f = recoveryFixture();
    const pending = deferredRecovery<Response>();
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockReturnValueOnce(pending.promise);
    const work = expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code: "receipt-conflict" });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    const newer = replaceFixtureReceipt(f, { recoveryState: "cancelled", checkedAtIso: "2026-12-09T01:00:00.000Z" });
    pending.resolve(falJson({ status: "IN_PROGRESS" }));
    await work;
    expect(f.storage.getItem(f.key)).toBe(newer);
  });

  it.each(["quota", "ignored"] as const)("상태 저장 %s 실패를 성공으로 보고하지 않으며 원문을 유지한다", async (failure) => {
    const f = recoveryFixture();
    vi.spyOn(f.storage, "setItem").mockImplementation(() => {
      if (failure === "quota") throw new DOMException("full", "QuotaExceededError");
    });
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockResolvedValueOnce(falJson({ status: "IN_PROGRESS" }));
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code: "storage-unavailable" });
    expect(f.storage.getItem(f.key)).toBe(f.raw);
  });

  it("과대한 상태 JSON은 파싱 전에 한도로 막고 원문을 보존한다", async () => {
    const f = recoveryFixture();
    const response = new Response("unused", { headers: { "content-length": "65537" } });
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockResolvedValueOnce(response);
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code: "response-too-large" });
    expect(response.bodyUsed).toBe(false);
    expect(f.storage.getItem(f.key)).toBe(f.raw);
  });

  it.each(["unsafe-url", "invalid-png", "wrong-size"] as const)("복구 결과의 %s도 기존 실제 PNG 검증에서 거절한다", async (failure) => {
    const f = recoveryFixture();
    const output = failure === "unsafe-url" ? { images: [{ ...RECOVERY_OUTPUT.images[0], url: "http://localhost/private.png" }] } : RECOVERY_OUTPUT;
    const invalidPng = Uint8Array.from(atob(TRAINED_PNG_BASE64), (character) => character.charCodeAt(0));
    invalidPng[invalidPng.length - 1] = (invalidPng[invalidPng.length - 1] ?? 0) ^ 1;
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" })).mockResolvedValueOnce(falJson(output))
      .mockResolvedValueOnce(failure === "invalid-png" ? new Response(invalidPng, { headers: { "content-type": "image/png" } }) : pngResponse());
    if (failure === "wrong-size") bitmap.mockResolvedValueOnce({ width: 2, height: 1, close: closeBitmap });
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).rejects.toThrow();
    expect(fetchImpl.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
    expect(f.storage.getItem(f.key)).toBe(f.raw);
    expect(managed).not.toHaveBeenCalled();
    if (failure === "unsafe-url") expect(fetchImpl).toHaveBeenCalledTimes(2);
    if (failure === "invalid-png") expect(bitmap).not.toHaveBeenCalled();
    if (failure === "wrong-size") expect(closeBitmap).toHaveBeenCalledOnce();
  });
});

describe("사용자가 명시적으로 요청하는 fal 원격 취소", () => {
  it.each([
    { http: 200, payload: "OK", state: "cancelled", saved: "cancelled" },
    { http: 202, payload: "CANCELLATION_REQUESTED", state: "requested", saved: "cancel-requested" },
    { http: 400, payload: "ALREADY_COMPLETED", state: "completed", saved: "completed" },
    { http: 404, payload: "NOT_FOUND", state: "not-found", saved: "not-found" },
  ])("HTTP $http / $payload는 $state로 정확히 구분한다", async ({ http, payload, state, saved }) => {
    const f = recoveryFixture();
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockResolvedValueOnce(falJson({ status: payload }, http));
    await expect(cancelIllustrationFalReceipt(f.scope, f.receipt, { ...f.deps, fetchImpl })).resolves.toMatchObject({ state, receipt: { recoveryState: saved } });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe(CANCEL_URL);
    expect(init).toMatchObject({ method: "PUT", credentials: "omit", redirect: "error", cache: "no-store" });
    expect(new Headers(init?.headers).get("authorization")).toBe(`Key ${TRAINED_TEST_FAL_KEY}`);
    expect(JSON.parse(f.storage.getItem(f.key) ?? "null")).toMatchObject({ requestId: RECOVERY_REQUEST_ID, recoveryState: saved });
    expect(f.storage.getItem(f.key)).not.toContain(TRAINED_TEST_FAL_KEY);
  });

  it("202 이후 여전히 실행 중이면 취소 완료로 바꾸지 않고 완료 결과도 복구할 수 있다", async () => {
    const f = recoveryFixture();
    await cancelIllustrationFalReceipt(f.scope, f.receipt,
      { ...f.deps, fetchImpl: vi.fn<IllustrationFalFetch>().mockResolvedValueOnce(falJson({ status: "CANCELLATION_REQUESTED" }, 202)) });
    const running = await queryIllustrationFalReceipt(f.scope, f.receipt.operationId,
      { ...f.deps, fetchImpl: vi.fn<IllustrationFalFetch>().mockResolvedValueOnce(falJson({ status: "IN_PROGRESS" })) });
    expect(running).toMatchObject({ state: "running", receipt: { recoveryState: "cancel-requested" } });
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl: completedFetch() }))
      .resolves.toMatchObject({ state: "completed", receipt: { recoveryState: "completed" }, result: { dataUrl: TRAINED_PNG_DATA_URL } });
  });

  it("확인된 취소는 재로드 후에도 다시 PUT·GET하거나 새 요청으로 제출하지 않는다", async () => {
    const f = recoveryFixture();
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockResolvedValueOnce(falJson({ status: "OK" }));
    await cancelIllustrationFalReceipt(f.scope, f.receipt, { ...f.deps, fetchImpl });
    await expect(cancelIllustrationFalReceipt(f.scope, f.receipt, { ...f.deps, fetchImpl })).resolves.toMatchObject({ state: "cancelled" });
    await expect(queryIllustrationFalReceipt(f.scope, f.receipt.operationId, { ...f.deps, fetchImpl })).resolves.toMatchObject({ state: "cancelled" });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("기존 큐의 늦은 실패 응답이 새로 확인한 원격 취소 영수증을 덮어쓰지 않는다", async () => {
    const f = recoveryFixture();
    f.storage.values.clear();
    const pending = deferredRecovery<Response>();
    const originalFetch = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: RECOVERY_REQUEST_ID })).mockReturnValueOnce(pending.promise);
    const work = expect(runIllustrationFalQueue({ ...f.scope, operationId: f.receipt.operationId, modelId: f.receipt.modelId, body: "original body" },
      { storage: f.storage, fetchImpl: originalFetch, apiKey: TRAINED_TEST_FAL_KEY })).rejects.toMatchObject({ code: "receipt-conflict" });
    await vi.waitFor(() => expect(originalFetch).toHaveBeenCalledTimes(2));
    const cancelFetch = vi.fn<IllustrationFalFetch>().mockResolvedValueOnce(falJson({ status: "OK" }));
    await cancelIllustrationFalReceipt(f.scope, f.receipt, { ...f.deps, fetchImpl: cancelFetch });
    const cancelled = f.storage.getItem(f.key);
    pending.resolve(falJson({ status: "COMPLETED", error: "late failure" }));
    await work;
    expect(f.storage.getItem(f.key)).toBe(cancelled);
    expect(JSON.parse(cancelled ?? "null")).toMatchObject({ recoveryState: "cancelled" });
    expect(originalFetch.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "GET"]);
    const resumed = vi.fn<IllustrationFalFetch>();
    await expect(runIllustrationFalQueue({ ...f.scope, operationId: f.receipt.operationId, modelId: f.receipt.modelId, body: "original body" },
      { storage: f.storage, fetchImpl: resumed, apiKey: TRAINED_TEST_FAL_KEY })).rejects.toMatchObject({ code: "previous-request-cancelled" });
    expect(resumed).not.toHaveBeenCalled();
  });

  it.each(["actor", "key"] as const)("취소 응답 중 %s 왕복이면 다른 연결에 취소 완료를 발표하지 않는다", async (change) => {
    const f = recoveryFixture();
    const pending = deferredRecovery<Response>();
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockReturnValueOnce(pending.promise);
    const work = expect(cancelIllustrationFalReceipt(f.scope, f.receipt, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code: "account-scope-changed" });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    connectTrainedModelAccount(change === "actor" ? "actor-b" : "actor-a", "other-test-fal-key");
    connectTrainedModelAccount();
    pending.resolve(falJson({ status: "OK" }));
    await work;
    expect(fetchImpl.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(f.storage.getItem(f.key)).toBe(f.raw);
  });

  it("잘못된 취소 응답을 취소 완료로 기록하지 않는다", async () => {
    const f = recoveryFixture();
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockResolvedValueOnce(falJson({ status: "OK" }, 202));
    await expect(cancelIllustrationFalReceipt(f.scope, f.receipt, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code: "provider_error" });
    expect(f.storage.getItem(f.key)).toBe(f.raw);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe("PUT");
  });

  it.each(["quota", "ignored"] as const)("실제 PUT 뒤 저장 %s 실패도 명시적으로 알리고 기존 원문을 보존한다", async (failure) => {
    const f = recoveryFixture();
    vi.spyOn(f.storage, "setItem").mockImplementation(() => {
      if (failure === "quota") throw new DOMException("full", "QuotaExceededError");
    });
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockResolvedValueOnce(falJson({ status: "OK" }));
    await expect(cancelIllustrationFalReceipt(f.scope, f.receipt, { ...f.deps, fetchImpl })).rejects.toMatchObject({ code: "storage-unavailable" });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe("PUT");
    expect(f.storage.getItem(f.key)).toBe(f.raw);
  });
});
