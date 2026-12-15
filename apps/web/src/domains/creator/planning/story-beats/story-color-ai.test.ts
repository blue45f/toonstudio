import { afterEach, describe, expect, it, vi } from "vitest";
import { assertStoryColorAiStatus, storyColorAiArtifact, validateStoryColorAiResponse } from "./story-color-ai";
import { colorTestInput, colorTestPrepared, colorTestResponse, colorTestSnapshot, COLOR_TEST_STATUS } from "./story-color-test-fixtures";
import { storyColorHash } from "./story-color-source";

afterEach(() => vi.unstubAllGlobals());
describe("실제 AI 채색의 요청·원본 응답 계약", () => {
  it("세 실제 참조를 받을 수 없는 연결은 AI 생성 전에 거절한다", () => {
    expect(() => assertStoryColorAiStatus(COLOR_TEST_STATUS)).not.toThrow();
    for (const status of [{ ...COLOR_TEST_STATUS, configured: false }, { ...COLOR_TEST_STATUS, references: { ...COLOR_TEST_STATUS.references, configured: false } }, { ...COLOR_TEST_STATUS, references: { ...COLOR_TEST_STATUS.references, maxReferences: 2 } }]) expect(() => assertStoryColorAiStatus(status)).toThrow(/referenceCapacity/u);
  });
  it("requestId와 이미 확정된 jobId가 모두 같은 응답만 사용한다", async () => {
    const snapshot = colorTestSnapshot(await colorTestInput("ai")), prepared = colorTestPrepared(snapshot), response = await colorTestResponse(snapshot);
    expect(validateStoryColorAiResponse(response, prepared, response.jobId)).toEqual(response);
    expect(() => validateStoryColorAiResponse({ ...response, requestId: crypto.randomUUID() }, prepared, null)).toThrow(/다른 AI/u);
    expect(() => validateStoryColorAiResponse({ ...response, jobId: "ls_" + "b".repeat(64) }, prepared, response.jobId)).toThrow(/다른 AI/u);
  });
  it("실제 PNG bytes를 해독해 provider 원본·SHA와 권한 영수증을 보존한다", async () => {
    const snapshot = colorTestSnapshot(await colorTestInput("ai")), prepared = colorTestPrepared(snapshot), response = await colorTestResponse(snapshot); const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 160, height: 80, close })));
    const artifact = await storyColorAiArtifact(response, prepared, new AbortController().signal);
    const original = new Uint8Array(await snapshot.source.blob.arrayBuffer()); expect(new Uint8Array(await artifact.blob.arrayBuffer())).toEqual(original); expect(artifact.sha256).toBe(storyColorHash(original));
    expect(artifact.receipt).toMatchObject({ requestId: snapshot.id, jobId: response.jobId, provider: "fixture-provider", model: "fixture-image-model", commercialRights: response.commercialRights });
    expect(JSON.stringify(artifact.receipt)).not.toContain("base64"); expect(close).toHaveBeenCalledTimes(1);
  });
  it("미완료·다른 단계·부풀린 치수는 완성 채색으로 인정하지 않는다", async () => {
    const snapshot = colorTestSnapshot(await colorTestInput("ai")), prepared = colorTestPrepared(snapshot), response = await colorTestResponse(snapshot), asset = response.assets[0]; if (!asset) throw new Error("실제 PNG fixture 누락");
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 160, height: 80, close() {} })));
    await expect(storyColorAiArtifact(await colorTestResponse(snapshot, "processing"), prepared, new AbortController().signal)).rejects.toThrow(/완전한/u);
    await expect(storyColorAiArtifact({ ...response, assets: [{ ...asset, stage: "lineart" }] }, prepared, new AbortController().signal)).rejects.toThrow(/완전한/u);
    await expect(storyColorAiArtifact({ ...response, assets: [{ ...asset, width: 320 }] }, prepared, new AbortController().signal)).rejects.toThrow(/실제 크기/u);
  });
  it("이미 취소한 요청은 base64 해독 후에도 원본 적용을 진행하지 않는다", async () => {
    const snapshot = colorTestSnapshot(await colorTestInput("ai")), prepared = colorTestPrepared(snapshot), controller = new AbortController(); controller.abort(); const decode = vi.fn(); vi.stubGlobal("createImageBitmap", decode);
    await expect(storyColorAiArtifact(await colorTestResponse(snapshot), prepared, controller.signal)).rejects.toMatchObject({ name: "AbortError" }); expect(decode).not.toHaveBeenCalled();
  });
});
