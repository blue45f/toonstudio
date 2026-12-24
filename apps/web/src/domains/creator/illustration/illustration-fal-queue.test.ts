// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GenerativeAiOffError, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { illustrationFalQueueUrl, runIllustrationFalQueue, type IllustrationFalFetch, type IllustrationFalQueueInput } from "./illustration-fal-queue";
import { connectTrainedModelAccount, falJson, trainedMemoryStorage, TRAINED_TEST_FAL_KEY } from "./illustration-trained-models.test-fixtures";

let input: IllustrationFalQueueInput;
const KEY = TRAINED_TEST_FAL_KEY;
const STATUS = "https://queue.fal.run/fal-ai/flux-lora/requests/request-one/status";
const RESULT = "https://queue.fal.run/fal-ai/flux-lora/requests/request-one";

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  input = { actorId: "actor-a", accountScope: connectTrainedModelAccount(), operationId: "operation-illustration-one",
    modelId: "fal-ai/flux-lora/image-to-image", body: JSON.stringify({ prompt: "test", image_url: "data:image/png;base64,test" }) };
});
afterEach(() => { vi.unstubAllGlobals(); setGenerativeAiOn(true); });

function deferredResponse() {
  let resolve: (response: Response) => void = () => undefined;
  const promise = new Promise<Response>((accept) => { resolve = accept; });
  return { promise, resolve };
}

describe("fal 생성 접수와 같은 요청 재개", () => {
  it("하위 endpoint도 owner/app 조회 URL을 사용하고 접수 영수증을 남긴다", async () => {
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson({ images: [] }));
    const storage = trainedMemoryStorage();
    await expect(runIllustrationFalQueue(input, { fetchImpl, storage, apiKey: KEY })).resolves.toEqual({ images: [] });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual(["https://queue.fal.run/fal-ai/flux-lora/image-to-image", STATUS, RESULT]);
    expect(fetchImpl.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "GET", "GET"]);
    expect([...storage.values.values()].join("")).toContain("request-one");
    expect([...storage.values.values()].join("")).toContain(input.accountScope);
    expect([...storage.values.values()].join("")).not.toContain(KEY);
    expect(illustrationFalQueueUrl("fal-ai/flux-lora/image-to-image", "request-one", "status")).toBe(STATUS);
  });

  it("대기 시간 초과 뒤 같은 요청 확인은 POST 없이 기존 결과만 조회한다", async () => {
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one", status_url: STATUS, response_url: RESULT }))
      .mockResolvedValueOnce(falJson({ status: "IN_PROGRESS" }))
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson({ images: [] }));
    const deps = { fetchImpl, storage: trainedMemoryStorage(), apiKey: KEY, maxPolls: 1 };
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "pending" });
    await expect(runIllustrationFalQueue(input, deps)).resolves.toEqual({ images: [] });
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(fetchImpl.mock.calls.slice(2).map(([, init]) => init?.method)).toEqual(["GET", "GET"]);
  });

  it("같은 operationId의 입력 변경은 추가 요청 전에 거절한다", async () => {
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockResolvedValueOnce(falJson({ status: "IN_PROGRESS" }));
    const deps = { fetchImpl, storage: trainedMemoryStorage(), apiKey: KEY, maxPolls: 1 };
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "pending" });
    await expect(runIllustrationFalQueue({ ...input, body: "changed" }, deps)).rejects.toMatchObject({ code: "receipt-mismatch" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("접수 응답을 잃은 요청을 자동 재제출하지 않는다", async () => {
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockRejectedValue(new Error("offline"));
    const deps = { fetchImpl, storage: trainedMemoryStorage(), apiKey: KEY };
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "submission-unknown" });
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "submission-unknown" });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("같은 작업의 동시 실행도 접수 기록으로 POST 한 번만 허용한다", async () => {
    let finishSubmission: ((response: Response) => void) | undefined;
    const submission = new Promise<Response>((resolve) => { finishSubmission = resolve; });
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockReturnValueOnce(submission)
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson({ images: [] }));
    const deps = { fetchImpl, storage: trainedMemoryStorage(), apiKey: KEY };
    const first = runIllustrationFalQueue(input, deps);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "submission-unknown" });
    if (!finishSubmission) throw new Error("테스트 접수 콜백 없음");
    finishSubmission(falJson({ request_id: "request-one" }));
    await expect(first).resolves.toEqual({ images: [] });
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("영수증을 저장할 수 없으면 유료 POST를 보내지 않는다", async () => {
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    const storage = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    await expect(runIllustrationFalQueue(input, { fetchImpl, storage, apiKey: KEY })).rejects.toMatchObject({ code: "storage-unavailable" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    "https://attacker.example/requests/request-one/status",
    "https://queue.fal.run/fal-ai/flux-lora/image-to-image/requests/request-one/status",
    "https://user:password@queue.fal.run/fal-ai/flux-lora/requests/request-one/status",
  ])("반환된 조회 주소를 검증하여 다른 곳으로 인증 키를 보내지 않는다: %s", async (status_url) => {
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockResolvedValue(falJson({ request_id: "request-one", status_url }));
    await expect(runIllustrationFalQueue(input, { fetchImpl, storage: trainedMemoryStorage(), apiKey: KEY }))
      .rejects.toMatchObject({ code: "unsafe-queue-url" });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("실패 응답의 원문에 키가 있어도 사용자 오류와 기록에는 포함하지 않는다", async () => {
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockResolvedValue(falJson({ detail: KEY }, 401));
    const storage = trainedMemoryStorage();
    try { await runIllustrationFalQueue(input, { fetchImpl, storage, apiKey: KEY }); }
    catch (error) { expect(String(error)).not.toContain(KEY); }
    expect([...storage.values.values()].join("")).not.toContain(KEY);
    await expect(runIllustrationFalQueue(input, { fetchImpl, storage, apiKey: KEY })).rejects.toMatchObject({ code: "previous-request-failed" });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("실행 전에 취소되면 요청을 보내지 않는다", async () => {
    const controller = new AbortController(); controller.abort();
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    await expect(runIllustrationFalQueue({ ...input, signal: controller.signal }, { fetchImpl, storage: trainedMemoryStorage(), apiKey: KEY }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("접수 뒤 대기 취소는 취소 API를 보내지 않으며 나중에 GET으로 재개한다", async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockResolvedValueOnce(falJson({ status: "IN_PROGRESS" }))
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson({ images: [] }));
    const deps = { fetchImpl, storage: trainedMemoryStorage(), apiKey: KEY,
      sleep: async () => { controller.abort(); } };
    await expect(runIllustrationFalQueue({ ...input, signal: controller.signal }, deps)).rejects.toMatchObject({ name: "AbortError" });
    await expect(runIllustrationFalQueue(input, deps)).resolves.toEqual({ images: [] });
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(fetchImpl.mock.calls.some(([url]) => url.endsWith("/cancel"))).toBe(false);
  });

  it("완료 상태의 실패 정보를 성공 결과로 바꾸거나 새로 제출하지 않는다", async () => {
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockResolvedValueOnce(falJson({ status: "COMPLETED", error: "failed" }));
    const deps = { fetchImpl, storage: trainedMemoryStorage(), apiKey: KEY };
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "generation-failed" });
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "previous-request-failed" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it.each(["actor", "key", "captured-key"] as const)("실행 전 %s 범위가 달라지면 기록·POST·GET을 만들지 않는다", async (change) => {
    if (change === "actor") connectTrainedModelAccount("actor-b");
    if (change === "key") connectTrainedModelAccount("actor-a", "test-only-other-key");
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    const storage = trainedMemoryStorage();
    await expect(runIllustrationFalQueue(input, { fetchImpl, storage, apiKey: change === "captured-key" ? "test-only-other-key" : KEY }))
      .rejects.toMatchObject({ code: "account-scope-changed" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(storage.values.size).toBe(0);
  });

  it("같은 작업을 다른 키로 확인해도 기존 영수증을 보존하고 추가 POST·GET을 보내지 않는다", async () => {
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockResolvedValueOnce(falJson({ status: "IN_PROGRESS" }))
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson({ images: [] }));
    const storage = trainedMemoryStorage();
    const deps = { fetchImpl, storage, apiKey: KEY, maxPolls: 1 };
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "pending" });
    const saved = [...storage.values.entries()];
    const nextScope = connectTrainedModelAccount("actor-a", "test-only-other-key");
    await expect(runIllustrationFalQueue({ ...input, accountScope: nextScope }, { ...deps, apiKey: "test-only-other-key" }))
      .rejects.toMatchObject({ code: "receipt-scope-mismatch" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect([...storage.values.entries()]).toEqual(saved);
    connectTrainedModelAccount();
    await expect(runIllustrationFalQueue(input, deps)).resolves.toEqual({ images: [] });
    expect(fetchImpl.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "GET", "GET", "GET"]);
  });

  it("범위를 기록하지 않은 구형 영수증을 현재 키의 요청으로 추정하거나 재제출하지 않는다", async () => {
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockResolvedValueOnce(falJson({ status: "IN_PROGRESS" }));
    const storage = trainedMemoryStorage();
    const deps = { fetchImpl, storage, apiKey: KEY, maxPolls: 1 };
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "pending" });
    const entry = [...storage.values.entries()][0];
    if (!entry) throw new Error("테스트 영수증 없음");
    const legacy = JSON.parse(entry[1]) as Record<string, unknown>;
    legacy["version"] = 1;
    delete legacy["accountScope"];
    storage.setItem(entry[0], JSON.stringify(legacy));
    const saved = [...storage.values.entries()];
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "receipt-scope-mismatch" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect([...storage.values.entries()]).toEqual(saved);
  });

  it.each(["actor", "key"] as const)("상태 조회 중 %s가 바뀌었다 돌아와도 늦은 결과를 막고 원래 범위에서 GET만 재개한다", async (change) => {
    const pending = deferredResponse();
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson({ images: [] }));
    const storage = trainedMemoryStorage();
    const deps = { fetchImpl, storage, apiKey: KEY };
    const work = expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "account-scope-changed" });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    const saved = [...storage.values.entries()];
    connectTrainedModelAccount(change === "actor" ? "actor-b" : "actor-a", "test-only-other-key");
    connectTrainedModelAccount();
    expect(fetchImpl.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
    pending.resolve(falJson({ status: "COMPLETED" }));
    await work;
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect([...storage.values.entries()]).toEqual(saved);
    await expect(runIllustrationFalQueue(input, deps)).resolves.toEqual({ images: [] });
    expect(fetchImpl.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "GET", "GET", "GET"]);
  });

  it("접수 응답 전에 키가 바뀌면 불확실한 영수증을 남겨 원래 키에서도 중복 제출을 막는다", async () => {
    const pending = deferredResponse();
    const fetchImpl = vi.fn<IllustrationFalFetch>().mockReturnValueOnce(pending.promise);
    const storage = trainedMemoryStorage();
    const deps = { fetchImpl, storage, apiKey: KEY };
    const work = expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "account-scope-changed" });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledOnce());
    connectTrainedModelAccount("actor-a", "test-only-other-key");
    pending.resolve(falJson({ request_id: "request-one" }));
    await work;
    expect([...storage.values.values()].join("")).toContain("submission-unknown");
    expect([...storage.values.values()].join("")).toContain(input.accountScope);
    connectTrainedModelAccount();
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "submission-unknown" });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("결과 GET 중 연결이 바뀌면 응답을 성공 결과로 반환하지 않는다", async () => {
    const pending = deferredResponse();
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockReturnValueOnce(pending.promise);
    const storage = trainedMemoryStorage();
    const work = expect(runIllustrationFalQueue(input, { fetchImpl, storage, apiKey: KEY }))
      .rejects.toMatchObject({ code: "account-scope-changed" });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(3));
    const saved = [...storage.values.entries()];
    connectTrainedModelAccount("actor-a", "test-only-other-key");
    pending.resolve(falJson({ images: [] }));
    await work;
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect([...storage.values.entries()]).toEqual(saved);
  });

  it("저장이 조용히 무시되면 영수증을 확인하지 못한 채 유료 POST를 보내지 않는다", async () => {
    const storage = trainedMemoryStorage();
    vi.spyOn(storage, "setItem").mockImplementation(() => undefined);
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    await expect(runIllustrationFalQueue(input, { storage, fetchImpl, apiKey: KEY })).rejects.toMatchObject({ code: "storage-unavailable" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(storage.values.size).toBe(0);
  });

  it("빈 문자열로 손상된 기존 영수증을 없는 요청처럼 재제출하지 않는다", async () => {
    const storage = trainedMemoryStorage();
    const key = "toonstudio:illustration:fal-receipt:" + encodeURIComponent(input.actorId) + ":" + input.operationId;
    storage.setItem(key, "");
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    await expect(runIllustrationFalQueue(input, { storage, fetchImpl, apiKey: KEY })).rejects.toMatchObject({ code: "invalid-receipt" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(storage.getItem(key)).toBe("");
  });
});

describe("생성형 AI를 꺼 두었을 때의 삽화 생성", () => {
  it("새 요청은 접수 기록도 남기지 않고 보내지 않으며, 다시 켜면 같은 요청으로 이어 간다", async () => {
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" })).mockResolvedValueOnce(falJson({ status: "COMPLETED" })).mockResolvedValueOnce(falJson({ images: [] }));
    const storage = trainedMemoryStorage(); setGenerativeAiOn(false);
    await expect(runIllustrationFalQueue(input, { fetchImpl, storage, apiKey: KEY })).rejects.toThrow(GenerativeAiOffError);
    expect(fetchImpl).not.toHaveBeenCalled(); expect([...storage.values.keys()].filter((key) => key.includes("fal-receipt"))).toEqual([]);
    setGenerativeAiOn(true); await expect(runIllustrationFalQueue(input, { fetchImpl, storage, apiKey: KEY })).resolves.toEqual({ images: [] });
  });

  it("이미 접수한 요청의 결과는 꺼도 받아 온다", async () => {
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" })).mockResolvedValueOnce(falJson({ status: "IN_PROGRESS" }))
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" })).mockResolvedValueOnce(falJson({ images: [] }));
    const deps = { fetchImpl, storage: trainedMemoryStorage(), apiKey: KEY, maxPolls: 1 };
    await expect(runIllustrationFalQueue(input, deps)).rejects.toMatchObject({ code: "pending" }); setGenerativeAiOn(false);
    await expect(runIllustrationFalQueue(input, deps)).resolves.toEqual({ images: [] });
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });
});
