import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { downloadMotionArtifact, readMotionTask, submitMotionRequest } from "./motion-production-client";
import { buildMotionPayload, initialMotionFields, motionJobSchema, motionScope, motionInputFingerprint } from "./motion-production-contract";

const mocks = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn(), rawPost: vi.fn() }));
vi.mock("@/platform/api", () => ({ apiPath: (path: string) => "/api" + path, api: { post: mocks.post, get: mocks.get, raw: { post: mocks.rawPost } } }));
beforeEach(() => { for (const fn of Object.values(mocks)) fn.mockReset(); });
const signal = () => new AbortController().signal;
const payload = () => buildMotionPayload("text-to-video", { ...initialMotionFields("text-to-video"), prompt: "눈 내리는 밤" });
function videoResponse(options: { badHash?: boolean; length?: number } = {}) {
  const bytes = new Uint8Array(32); bytes.set(new TextEncoder().encode("ftyp"), 4);
  const digest = createHash("sha256").update(bytes).digest("hex");
  return new Response(bytes, { headers: { "Content-Type": "video/mp4", "Content-Length": String(options.length ?? bytes.length), "X-Content-Sha256": options.badHash ? "f".repeat(64) : digest } });
}

describe("사용자 키를 사용하는 제한된 미디어 API", () => {
  it("키는 헤더에만 전달하고 유료 요청 재시도를 명시적으로 끈다", async () => {
    mocks.post.mockResolvedValueOnce({ id: "123", kind: "video", traceId: "trace", credits: 10 });
    await submitMotionRequest("text-to-video", payload(), "fixture-not-a-key", signal());
    expect(mocks.post).toHaveBeenCalledWith("/studio-ai/motion/requests", expect.objectContaining({ operation: "text-to-video", costConfirmed: true }), expect.objectContaining({ retry: 0, headers: { "X-Motion-Api-Key": "fixture-not-a-key" } }));
    expect(JSON.stringify(mocks.post.mock.calls[0]?.[1])).not.toContain("fixture-not-a-key");
  });
  it("다른 작업 또는 미디어 종류의 조회 응답을 거절한다", async () => {
    mocks.get.mockResolvedValueOnce({ id: "456", kind: "video", state: "succeeded" });
    await expect(readMotionTask("123", "video", "fixture", signal())).rejects.toThrow("다른");
    mocks.get.mockResolvedValueOnce({ id: "123", kind: "image", state: "succeeded" });
    await expect(readMotionTask("123", "video", "fixture", signal())).rejects.toThrow("다른");
  });
  it("인증키를 CDN으로 보내지 않고 고정된 앱 원본 경로만 사용한다", async () => {
    mocks.rawPost.mockResolvedValueOnce(videoResponse());
    const blob = await downloadMotionArtifact("123", "video", "fixture", signal());
    expect(blob.type).toBe("video/mp4"); expect(blob.size).toBe(32);
    expect(mocks.rawPost).toHaveBeenCalledWith("/api/studio-ai/motion/artifacts/123?kind=video", expect.objectContaining({ json: {}, retry: 0 }));
  });
  it("원본 해시 불일치나 불완전 전송을 완료 파일로 반환하지 않는다", async () => {
    mocks.rawPost.mockResolvedValueOnce(videoResponse({ badHash: true }));
    await expect(downloadMotionArtifact("123", "video", "fixture", signal())).rejects.toThrow("해시");
    mocks.rawPost.mockResolvedValueOnce(videoResponse({ length: 64 }));
    await expect(downloadMotionArtifact("123", "video", "fixture", signal())).rejects.toThrow("끝까지");
  });
  it("unsafe integer·경로 조각·새 줄 키를 네트워크 전에 거절한다", async () => {
    await expect(readMotionTask("9007199254740992", "video", "fixture", signal())).rejects.toThrow();
    await expect(readMotionTask("../balance", "video", "fixture", signal())).rejects.toThrow();
    await expect(submitMotionRequest("text-to-video", payload(), "x\r\ny", signal())).rejects.toThrow();
    expect(mocks.get).not.toHaveBeenCalled(); expect(mocks.post).not.toHaveBeenCalled();
  });
  it("입력 확인 응답은 영상 생성 접수로 해석하지 않는다", async () => {
    mocks.post.mockResolvedValueOnce({ kind: "data", data: { masks: [] } });
    await expect(submitMotionRequest("select-mask", { video_media_id: 123, keyframe_id: 0 }, "fixture", signal())).resolves.toEqual({ kind: "data", data: { masks: [] } });
    expect(mocks.post.mock.calls[0]?.[1]).toMatchObject({ costConfirmed: false });
  });
});

describe("제작 입력과 저장 기록", () => {
  it("숫자 입력은 정밀도 손실 없이 양식에서 검증한다", () => {
    expect(() => buildMotionPayload("image-to-video", { ...initialMotionFields("image-to-video"), prompt: "걷기", img_id: "9007199254740992" })).toThrow();
    expect(() => buildMotionPayload("image-to-video", { ...initialMotionFields("image-to-video"), prompt: "걷기", img_id: "1e3" })).toThrow();
  });
  it("영상 원본 ID는 두 방식 중 하나만 허용한다", () => {
    expect(() => buildMotionPayload("upscale", {})).toThrow();
    expect(() => buildMotionPayload("upscale", { video_media_id: "12", source_video_id: "34" })).toThrow();
    expect(buildMotionPayload("upscale", { video_media_id: "12" })).toEqual({ video_media_id: 12 });
  });
  it("저장 범위에는 키 해시만 들어가고 계정·작품·키 중 하나라도 바뀌면 분리된다", () => {
    const key = "fixture-not-a-real-key"; const scope = motionScope("owner", "project", key);
    expect(scope).not.toContain(key);
    expect(scope).not.toBe(motionScope("owner2", "project", key));
    expect(scope).not.toBe(motionScope("owner", "project2", key));
    expect(scope).not.toBe(motionScope("owner", "project", key + "2"));
    expect(() => motionScope("local", "project", key)).toThrow();
  });
  it("완료 원본이 없거나 API 키 필드가 끼어든 저장 기록을 거절한다", () => {
    const base = { id: crypto.randomUUID(), scope: "scope", operation: "text-to-video", kind: "video", payload: payload(), fingerprint: motionInputFingerprint("text-to-video", payload()), state: "completed", providerId: "123", createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
    expect(motionJobSchema.safeParse(base).success).toBe(false);
    const injected = { ...payload(), apiKey: "secret" };
    expect(motionJobSchema.safeParse({ ...base, state: "queued", payload: injected, fingerprint: motionInputFingerprint("text-to-video", injected) }).success).toBe(false);
  });
});
