// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { saveStudioLoraJobs } from "../ai/studio-lora-training";
import { type IllustrationFalFetch } from "./illustration-fal-queue";
import { DEFAULT_ILLUSTRATION_OPTIONS } from "./illustration-tool-catalog";
import { runIllustrationTrainedGeneration } from "./illustration-trained-generation";
import { connectTrainedModelAccount, falJson, pngResponse, registerTrainedModel, trainedMemoryStorage, TRAINED_PNG_DATA_URL, TRAINED_TEST_FAL_KEY } from "./illustration-trained-models.test-fixtures";

const managed = vi.hoisted(() => vi.fn());
vi.mock("../workspace/server-ai-client", () => ({ generateStudioServerFreeImage: managed, STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH: 2000 }));
vi.mock("../ai/studio-ai-free-image-reference", () => ({ prepareStudioFreeImageReference: vi.fn() }));

const OUTPUT = { images: [{ url: "https://v3.fal.media/files/result.png", width: 1, height: 1, content_type: "image/png" }] };
const options = { ...DEFAULT_ILLUSTRATION_OPTIONS, prompt: "달 아래 서 있는 인물", seed: 0 };
const bitmapClose = vi.fn();
const bitmap = vi.fn(async () => ({ width: 1, height: 1, close: bitmapClose }));

function successfulFetch() {
  return vi.fn<IllustrationFalFetch>()
    .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
    .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
    .mockResolvedValueOnce(falJson(OUTPUT))
    .mockResolvedValueOnce(pngResponse());
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((accept) => { resolve = accept; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.clearAllMocks();
  bitmap.mockResolvedValue({ width: 1, height: 1, close: bitmapClose });
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("createImageBitmap", bitmap);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("작화 도구에 선택한 실제 LoRA 적용", () => {
  it("텍스트 생성 HTTP 본문에 선택한 가중치·강도·트리거·seed 0을 전달한다", async () => {
    const storage = trainedMemoryStorage();
    const model = { ...registerTrainedModel(storage), scale: 0.65 };
    const fetchImpl = successfulFetch();
    const result = await runIllustrationTrainedGeneration({ model, tool: "text-image", options, operationId: "operation-illustration-one" },
      { storage, fetchImpl, loadApiKey: () => TRAINED_TEST_FAL_KEY });
    expect(result).toMatchObject({ dataUrl: TRAINED_PNG_DATA_URL, width: 1, height: 1 });
    expect(result.model).toContain("LoRA 0.65");
    const first = fetchImpl.mock.calls[0];
    if (!first || typeof first[1]?.body !== "string") throw new Error("생성 요청 없음");
    expect(first[0]).toBe("https://queue.fal.run/fal-ai/flux-lora");
    expect(JSON.parse(first[1].body)).toMatchObject({ loras: [{ path: model.loraFileUrl, scale: 0.65 }], seed: 0, output_format: "png", num_images: 1 });
    expect(JSON.parse(first[1].body).prompt).toMatch(/^MY_CHARACTER\n/u);
    expect(JSON.parse(first[1].body).prompt).toContain(options.prompt);
    expect(JSON.parse(first[1].body)).not.toHaveProperty("image_url");
    expect(managed).not.toHaveBeenCalled();
    expect(bitmapClose).toHaveBeenCalledOnce();
  });

  it.each([
    { fidelity: 0, strength: 1 },
    { fidelity: 0.75, strength: 0.25 },
    { fidelity: 1, strength: 0.01 },
  ])("충실도 $fidelity의 실제 image-to-image 본문은 strength $strength와 seed 0을 보낸다", async ({ fidelity, strength }) => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    const fetchImpl = successfulFetch();
    await runIllustrationTrainedGeneration({ model, tool: "image-edit", options: { ...options, fidelity },
      sourceDataUrl: TRAINED_PNG_DATA_URL, operationId: "operation-illustration-one" },
    { storage, fetchImpl, loadApiKey: () => TRAINED_TEST_FAL_KEY });
    const first = fetchImpl.mock.calls[0];
    if (!first || typeof first[1]?.body !== "string") throw new Error("생성 요청 없음");
    expect(first[0]).toBe("https://queue.fal.run/fal-ai/flux-lora/image-to-image");
    expect(JSON.parse(first[1].body)).toMatchObject({ image_url: TRAINED_PNG_DATA_URL, strength,
      loras: [{ path: model.loraFileUrl, scale: 1 }], seed: 0 });
    expect(fetchImpl.mock.calls[1]?.[0]).toBe("https://queue.fal.run/fal-ai/flux-lora/requests/request-one/status");
    expect(bitmapClose).toHaveBeenCalledTimes(2);
  });

  it("여러 참고를 몰래 버리거나 다른 모델로 전환하지 않고 요청 0회로 안내한다", async () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    await expect(runIllustrationTrainedGeneration({ model, tool: "assistant", options, sourceDataUrl: TRAINED_PNG_DATA_URL,
      additionalDataUrls: [TRAINED_PNG_DATA_URL] }, { storage, fetchImpl, loadApiKey: () => TRAINED_TEST_FAL_KEY }))
      .rejects.toMatchObject({ code: "unsupported-references" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(managed).not.toHaveBeenCalled();
    expect(bitmap).not.toHaveBeenCalled();
  });

  it("fal 키가 없으면 유료 생성 요청을 보내지 않는다", async () => {
    const storage = trainedMemoryStorage();
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    await expect(runIllustrationTrainedGeneration({ model: registerTrainedModel(storage), tool: "text-image", options },
      { storage, fetchImpl, loadApiKey: () => "" })).rejects.toMatchObject({ code: "not-configured" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("다른 계정의 소유자로 바꾸거나 미등록 모델을 전달해도 요청하지 않는다", async () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    await expect(runIllustrationTrainedGeneration({ model: { ...model, actorId: "actor-b" }, tool: "text-image", options },
      { storage, fetchImpl, loadApiKey: () => TRAINED_TEST_FAL_KEY })).rejects.toThrow("이 계정");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("소스 디코드 실패는 POST 전에 중단한다", async () => {
    const storage = trainedMemoryStorage();
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    bitmap.mockRejectedValueOnce(new Error("invalid pixels"));
    await expect(runIllustrationTrainedGeneration({ model: registerTrainedModel(storage), tool: "image-edit", options, sourceDataUrl: TRAINED_PNG_DATA_URL },
      { storage, fetchImpl, loadApiKey: () => TRAINED_TEST_FAL_KEY })).rejects.toThrow("invalid pixels");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("CDN 요청에는 인증 키·쿠키를 보내지 않는다", async () => {
    const storage = trainedMemoryStorage();
    const fetchImpl = successfulFetch();
    await runIllustrationTrainedGeneration({ model: registerTrainedModel(storage), tool: "text-image", options },
      { storage, fetchImpl, loadApiKey: () => TRAINED_TEST_FAL_KEY });
    expect(fetchImpl.mock.calls[3]).toEqual([OUTPUT.images[0]?.url, expect.objectContaining({ credentials: "omit", redirect: "error", headers: { Accept: "image/png" } })]);
  });

  it("제공자 메타데이터보다 실제 PNG 크기를 검증한다", async () => {
    const storage = trainedMemoryStorage();
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson({ images: [{ ...OUTPUT.images[0], width: 999 }] }))
      .mockResolvedValueOnce(pngResponse());
    await expect(runIllustrationTrainedGeneration({ model: registerTrainedModel(storage), tool: "text-image", options },
      { storage, fetchImpl, loadApiKey: () => TRAINED_TEST_FAL_KEY })).rejects.toThrow("실제 이미지 크기");
    expect(managed).not.toHaveBeenCalled();
  });

  it("실제 픽셀 디코드가 실패한 출력은 성공으로 반환하지 않는다", async () => {
    const storage = trainedMemoryStorage();
    bitmap.mockRejectedValueOnce(new Error("bad PNG payload"));
    await expect(runIllustrationTrainedGeneration({ model: registerTrainedModel(storage), tool: "text-image", options },
      { storage, fetchImpl: successfulFetch(), loadApiKey: () => TRAINED_TEST_FAL_KEY })).rejects.toThrow("bad PNG payload");
  });

  it("한도를 넘는 이미지 응답은 본문을 읽고 디코드하기 전에 거절한다", async () => {
    const storage = trainedMemoryStorage();
    const oversized = new Response("unused", { headers: { "content-type": "image/png", "content-length": String(16 * 1024 * 1024 + 1) } });
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson(OUTPUT))
      .mockResolvedValueOnce(oversized);
    await expect(runIllustrationTrainedGeneration({ model: registerTrainedModel(storage), tool: "text-image", options },
      { storage, fetchImpl, loadApiKey: () => TRAINED_TEST_FAL_KEY })).rejects.toMatchObject({ code: "response-too-large" });
    expect(oversized.bodyUsed).toBe(false);
    expect(bitmap).not.toHaveBeenCalled();
  });

  it("출력 다운로드 동안 삭제된 모델의 결과는 반환하지 않는다", async () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson(OUTPUT))
      .mockImplementationOnce(async () => {
        saveStudioLoraJobs(storage, [], model.accountScope);
        return pngResponse();
      });
    await expect(runIllustrationTrainedGeneration({ model, tool: "text-image", options },
      { storage, fetchImpl, loadApiKey: () => TRAINED_TEST_FAL_KEY })).rejects.toThrow("다시 선택");
  });

  it("주입된 요청 키가 모델을 확인한 연결과 다르면 생성·기본 모델 호출을 하지 않는다", async () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    await expect(runIllustrationTrainedGeneration({ model, tool: "text-image", options },
      { storage, fetchImpl, loadApiKey: () => "test-only-other-key" })).rejects.toMatchObject({ code: "account-scope-changed" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(managed).not.toHaveBeenCalled();
  });

  it("원본 디코딩 중 키가 바뀌었다 돌아와도 유료 POST 전에 중단하고 비트맵을 닫는다", async () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    const decoded = { width: 1, height: 1, close: bitmapClose };
    const pending = deferred<typeof decoded>();
    bitmap.mockReturnValueOnce(pending.promise);
    const fetchImpl = vi.fn<IllustrationFalFetch>();
    const work = expect(runIllustrationTrainedGeneration({ model, tool: "image-edit", options, sourceDataUrl: TRAINED_PNG_DATA_URL },
      { storage, fetchImpl, loadApiKey: () => TRAINED_TEST_FAL_KEY })).rejects.toMatchObject({ code: "account-scope-changed" });
    await vi.waitFor(() => expect(bitmap).toHaveBeenCalledOnce());
    connectTrainedModelAccount("actor-a", "test-only-other-key");
    connectTrainedModelAccount();
    pending.resolve(decoded);
    await work;
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(managed).not.toHaveBeenCalled();
    expect(bitmapClose).toHaveBeenCalledOnce();
  });

  it.each(["actor", "key"] as const)("CDN 다운로드 중 %s가 바뀌었다 돌아와도 결과를 버리고 접수 기록을 보존한다", async (change) => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    const pending = deferred<Response>();
    const fetchImpl = vi.fn<IllustrationFalFetch>()
      .mockResolvedValueOnce(falJson({ request_id: "request-one" }))
      .mockResolvedValueOnce(falJson({ status: "COMPLETED" }))
      .mockResolvedValueOnce(falJson(OUTPUT))
      .mockReturnValueOnce(pending.promise);
    const work = expect(runIllustrationTrainedGeneration({ model, tool: "text-image", options },
      { storage, fetchImpl, loadApiKey: () => TRAINED_TEST_FAL_KEY })).rejects.toMatchObject({ code: "account-scope-changed" });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(4));
    const saved = [...storage.values.entries()];
    connectTrainedModelAccount(change === "actor" ? "actor-b" : "actor-a", "test-only-other-key");
    connectTrainedModelAccount();
    expect(fetchImpl.mock.calls[3]?.[1]?.signal?.aborted).toBe(true);
    pending.resolve(pngResponse());
    await work;
    expect([...storage.values.entries()]).toEqual(saved);
    expect(bitmap).not.toHaveBeenCalled();
    expect(managed).not.toHaveBeenCalled();
  });

  it("출력 픽셀 디코딩 중 키가 바뀌면 성공 결과 없이 비트맵을 닫는다", async () => {
    const storage = trainedMemoryStorage();
    const model = registerTrainedModel(storage);
    const decoded = { width: 1, height: 1, close: bitmapClose };
    const pending = deferred<typeof decoded>();
    bitmap.mockReturnValueOnce(pending.promise);
    const work = expect(runIllustrationTrainedGeneration({ model, tool: "text-image", options },
      { storage, fetchImpl: successfulFetch(), loadApiKey: () => TRAINED_TEST_FAL_KEY })).rejects.toMatchObject({ code: "account-scope-changed" });
    await vi.waitFor(() => expect(bitmap).toHaveBeenCalledOnce());
    connectTrainedModelAccount("actor-a", "test-only-other-key");
    pending.resolve(decoded);
    await work;
    expect(bitmapClose).toHaveBeenCalledOnce();
    expect(managed).not.toHaveBeenCalled();
  });
});
