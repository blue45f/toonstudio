import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeMotionImage, downloadMotionArtifact, parseMotionCatalog, readMotionCatalog, readMotionTask, submitMotionRequest, validateMotionArtifact } from "./motion-production-client";
import { buildMotionPayload, initialMotionFields, motionJobSchema, motionScope, motionInputFingerprint, motionResourceIdSchema, prepareMotionUpload, validatedMotionPayload } from "./motion-production-contract";

const mocks = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn(), rawPost: vi.fn() }));
vi.mock("@/platform/api", () => ({ apiPath: (path: string) => "/api" + path, api: { post: mocks.post, get: mocks.get, raw: { post: mocks.rawPost } } }));
beforeEach(() => { for (const fn of Object.values(mocks)) fn.mockReset(); });
afterEach(() => vi.unstubAllGlobals());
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
    await submitMotionRequest("text-to-video", payload(), "fixture-not-a-key", signal(), true);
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
  it("uint64 범위 초과·경로 조각·새 줄 키를 네트워크 전에 거절한다", async () => {
    await expect(readMotionTask("18446744073709551616", "video", "fixture", signal())).rejects.toThrow();
    await expect(readMotionTask("../balance", "video", "fixture", signal())).rejects.toThrow();
    await expect(submitMotionRequest("text-to-video", payload(), "x\r\ny", signal(), true)).rejects.toThrow();
    expect(mocks.get).not.toHaveBeenCalled(); expect(mocks.post).not.toHaveBeenCalled();
  });
  it("입력 확인 응답은 영상 생성 접수로 해석하지 않는다", async () => {
    mocks.post.mockResolvedValueOnce({ kind: "data", data: { masks: [] }, traceId: "controller-trace" });
    await expect(submitMotionRequest("select-mask", { video_media_id: 123, keyframe_id: 0 }, "fixture", signal(), true)).resolves.toEqual({ kind: "data", data: { masks: [] }, traceId: "controller-trace" });
    expect(mocks.post.mock.calls[0]?.[1]).toMatchObject({ costConfirmed: true });
  });
  it("영역 찾기를 포함한 유료 작업은 명시적 비용 확인 없이는 보내지 않는다", async () => {
    await expect(submitMotionRequest("select-mask", { video_media_id: 123, keyframe_id: 0 }, "fixture", signal())).rejects.toThrow("비용");
    await expect(submitMotionRequest("vibe-mv", { audio_media_id: 123 }, "fixture", signal())).rejects.toThrow("비용");
    await expect(submitMotionRequest("real-estate-agent", {}, "fixture", signal())).rejects.toThrow("비용");
    await expect(submitMotionRequest("text-to-video", payload(), "fixture", signal())).rejects.toThrow("비용");
    expect(mocks.post).not.toHaveBeenCalled();
    mocks.post.mockResolvedValueOnce({ kind: "data", data: {}, traceId: "verify-trace" });
    await submitMotionRequest("verify-audio", { audio_media_id: 123 }, "fixture", signal());
    expect(mocks.post.mock.calls[0]?.[1]).toMatchObject({ costConfirmed: false });
  });
  it("안전 정수보다 큰 접수 ID도 문자열 그대로 조회하고 저장한다", async () => {
    const id = "18446744073709551615";
    mocks.get.mockResolvedValueOnce({ id, kind: "video", state: "running" });
    await expect(readMotionTask(id, "video", "fixture", signal())).resolves.toMatchObject({ id });
    expect(mocks.get.mock.calls[0]?.[0]).toBe("/studio-ai/motion/tasks/" + id);
  });
  it("알 수 없는 공급자 상태를 완료나 실패로 바꾸지 않는다", async () => {
    mocks.get.mockResolvedValueOnce({ id: "123", kind: "video", state: "unknown", providerStatus: 3 });
    await expect(readMotionTask("123", "video", "fixture", signal())).rejects.toThrow();
  });
  it("목록은 응답 종류와 페이지를 확인하고 다음 페이지를 별도로 요청한다", async () => {
    const data = { catalog: "templates", items: [{ template_id: "123", display_name: "잉크 효과", display_prompt: "",
      thumbnail_video_url: "https://media.pixverse.ai/preview.mp4", qualities: ["720p"], effect_length: [5] }], page: 2, nextPage: 3, total: 240 };
    mocks.get.mockResolvedValueOnce({ kind: "templates", data, traceId: "catalog-trace" });
    const result = await readMotionCatalog("templates", "fixture", signal(), 2);
    expect(result).toMatchObject({ kind: "templates", page: 2, nextPage: 3, items: [{ id: "123", name: "잉크 효과", preview: "https://media.pixverse.ai/preview.mp4" }] });
    expect(mocks.get.mock.calls[0]?.[1]).toMatchObject({ params: { page: 2 }, retry: 0 });
    expect(() => parseMotionCatalog("speakers", { kind: "templates", data })).toThrow();
    mocks.get.mockResolvedValueOnce({ kind: "templates", data });
    await expect(readMotionCatalog("templates", "fixture", signal(), 1)).rejects.toThrow("페이지");
  });
  it("목록 썸네일에는 검증된 HTTPS 호스트만 사용한다", () => {
    const authenticatedThumbnailFixture = new URL("https://media.pixverse.ai/image.png");
    authenticatedThumbnailFixture.username = "fixture-user";
    authenticatedThumbnailFixture.password = "fixture-not-a-password";
    const result = parseMotionCatalog("restyles", { kind: "restyles", data: { catalog: "restyles", page: 1, items: [
      { restyle_id: "123", name: "화풍", thumbnail: "https://other.example/image.png" },
      { restyle_id: "456", name: "다른 화풍", thumbnail: authenticatedThumbnailFixture.href },
    ] } });
    expect(result.items).toHaveLength(2); expect(result.items.every((item) => item.thumbnail === undefined)).toBe(true);
  });
});

describe("이미지 원본의 실제 해독", () => {
  const png = (width = 640, height = 480) => {
    const bytes = new Uint8Array(32); bytes.set([137, 80, 78, 71, 13, 10, 26, 10]); bytes.set(new TextEncoder().encode("IHDR"), 12);
    const view = new DataView(bytes.buffer); view.setUint32(16, width); view.setUint32(20, height);
    return new Blob([bytes], { type: "image/png" });
  };
  it("PNG 서명만 맞는 손상 파일은 디코더가 거절하면 저장할 수 없다", async () => {
    const decode = vi.fn().mockRejectedValue(new Error("corrupt pixels")); vi.stubGlobal("createImageBitmap", decode);
    await expect(validateMotionArtifact(png(), "image")).rejects.toThrow("해독"); expect(decode).toHaveBeenCalledOnce();
  });
  it("해독한 크기를 확인하고 비트맵을 즉시 닫는다", async () => {
    const close = vi.fn(); vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 640, height: 480, close }));
    await expect(validateMotionArtifact(png(), "image")).resolves.toBe("image/png"); expect(close).toHaveBeenCalledOnce();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 8192, height: 8192, close }));
    await expect(validateMotionArtifact(png(), "image")).rejects.toThrow("해상도"); expect(close).toHaveBeenCalledTimes(2);
  });
  it("압축된 헤더가 과도한 픽셀 수를 선언하면 디코더를 시작하지 않는다", async () => {
    const decode = vi.fn(); vi.stubGlobal("createImageBitmap", decode);
    await expect(validateMotionArtifact(png(8192, 8192), "image")).rejects.toThrow("해상도");
    expect(decode).not.toHaveBeenCalled();
  });
  it("취소 후 늦게 해독된 비트맵도 닫으며 성공으로 돌려주지 않는다", async () => {
    let finish: (bitmap: { width: number; height: number; close: () => void }) => void = () => undefined;
    const decoded = new Promise<{ width: number; height: number; close: () => void }>((resolve) => { finish = resolve; });
    vi.stubGlobal("createImageBitmap", vi.fn(() => decoded));
    const controller = new AbortController(); const pending = decodeMotionImage(png(), controller.signal);
    controller.abort(); await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    const close = vi.fn(); finish({ width: 2, height: 2, close }); await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  });
});

describe("제작 입력과 저장 기록", () => {
  it("배열에 원본을 추가할 때 각 계약의 숫자·문자열 형식과 기존 항목을 보존한다", () => {
    const largest = "18446744073709551615";
    expect(prepareMotionUpload("image-template", "img_ids", '["12"]')(largest)).toBe('["12","18446744073709551615"]');
    expect(prepareMotionUpload("video-template", "img_ids", "[12]")("34")).toBe("[12,34]");
    expect(() => prepareMotionUpload("video-template", "img_ids", "[12]")(largest)).toThrow();
    expect(() => prepareMotionUpload("video-template", "img_ids", "[9007199254740993]")).toThrow();
    expect(() => prepareMotionUpload("reference-to-video", "image_references", "[잘못된 JSON")).toThrow();
    const references = prepareMotionUpload("reference-to-video", "image_references", '[{"img_id":1,"ref_name":"첫장","type":"subject"}]')("2");
    expect(JSON.parse(references)).toEqual([{ img_id: 1, ref_name: "첫장", type: "subject" }, { img_id: 2 }]);
    expect(() => prepareMotionUpload("vibe-mv", "audio_media_id", "")(largest)).toThrow();
    expect(() => prepareMotionUpload("vibe-mv", "image_references", '[{"img_id":1}]')).toThrow();
  });
  it("타임코드 객체만 원장에 저장하며 음악 길이·문자 수·요청 크기 제한을 지킨다", () => {
    const fields = { ...initialMotionFields("vibe-mv"), audio_media_id: "12" };
    const video = buildMotionPayload("vibe-mv", fields);
    expect(video).toEqual({ audio_media_id: 12, quality: "720p", aspect_ratio: "16:9", caption_switch: false, lip_sync_switch: false });
    for (const lyric_timestamp of [
      [], JSON.stringify({ words: [{ word: "밤", start: 0, end: 1 }] }),
      { words: [{ word: "밤", start: 0, end: 360.1 }] }, { words: [{ word: "밤", start: 2, end: 2 }] },
      { words: [{ word: "밤".repeat(5000), start: 0, end: 1 }] }, { words: [{ word: "밤", start: 0, end: 1, apiKey: "금지" }] },
    ]) expect(() => validatedMotionPayload("vibe-mv", { ...video, lyric_timestamp })).toThrow();
    const words = Array.from({ length: 800 }, (_, i) => ({ word: "밤", start: i / 10, end: (i + 1) / 10 }));
    const payload = validatedMotionPayload("vibe-mv", { ...video, lyric_timestamp: { words } });
    expect(JSON.stringify(payload).length).toBeGreaterThan(24_000);
    expect(motionJobSchema.safeParse({ id: crypto.randomUUID(), scope: motionScope("owner", "project", "fixture"), operation: "vibe-mv", kind: "video",
      payload, fingerprint: motionInputFingerprint("vibe-mv", payload), state: "queued", providerId: "78", createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" }).success).toBe(true);
    const tooLarge = Array.from({ length: 1400 }, (_, i) => ({ word: "밤밤", start: i / 10, end: (i + 1) / 10 }));
    expect(() => validatedMotionPayload("vibe-mv", { ...video, lyric_timestamp: { words: tooLarge }, lyric_text: "밤".repeat(5000) })).toThrow();
    expect(() => validatedMotionPayload("real-estate-agent", { agent_id: 1 })).toThrow();
  });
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
    expect(() => motionScope(" local ", "project", key)).toThrow();
    expect(() => motionScope("owner", "project\nother", key)).toThrow();
  });
  it("완료 원본이 없거나 API 키 필드가 끼어든 저장 기록을 거절한다", () => {
    const base = { id: crypto.randomUUID(), scope: motionScope("owner", "project", "fixture"), operation: "text-to-video", kind: "video", payload: payload(), fingerprint: motionInputFingerprint("text-to-video", payload()), state: "completed", providerId: "123", createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
    expect(motionJobSchema.safeParse(base).success).toBe(false);
    const injected = { ...payload(), apiKey: "secret" };
    expect(motionJobSchema.safeParse({ ...base, state: "queued", payload: injected, fingerprint: motionInputFingerprint("text-to-video", injected) }).success).toBe(false);
    const nested = { ...payload(), prompt: { apiKey: "fixture-secret" } };
    expect(motionJobSchema.safeParse({ ...base, state: "queued", payload: nested, fingerprint: motionInputFingerprint("text-to-video", nested) }).success).toBe(false);
    expect(motionJobSchema.safeParse({ ...base, state: "queued" }).success).toBe(true);
  });
  it("템플릿의 빈 설명을 생략하지 않고 실제 계약대로 보낸다", () => {
    expect(buildMotionPayload("video-template", { ...initialMotionFields("video-template"), img_id: "12", template_id: "34", prompt: "" })).toMatchObject({ prompt: "", template_id: 34 });
  });
  it("실제 지원 범위를 벗어난 해상도·비율·참조·음성 조합을 POST 전에 거절한다", () => {
    expect(() => buildMotionPayload("motion-control", { ...initialMotionFields("motion-control"), img_id: "12", video_media_id: "34", quality: "1080p" })).toThrow();
    expect(() => buildMotionPayload("expand", { ...initialMotionFields("expand"), video_media_id: "34", aspect_ratio: "2:3" })).toThrow();
    expect(() => buildMotionPayload("reference-to-video", { ...initialMotionFields("reference-to-video"), prompt: "걷기", image_references: JSON.stringify(Array.from({ length: 11 }, (_, index) => ({ img_id: index + 1 }))) })).toThrow();
    expect(() => buildMotionPayload("lip-sync", { video_media_id: "1", audio_media_id: "2", lip_sync_tts_speaker_id: "speaker", lip_sync_tts_content: "말" })).toThrow();
    expect(() => buildMotionPayload("text-to-video", { ...initialMotionFields("text-to-video"), prompt: "걷기", duration: "0" })).toThrow();
    expect(() => validatedMotionPayload("text-to-video", { ...payload(), prompt: { value: "걷기" } })).toThrow();
    expect(motionResourceIdSchema.safeParse("../catalog").success).toBe(false);
  });
});

