import { Buffer } from "node:buffer";
import { deflateSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import {
  cancelCreativeTool, creativeModel, creativeQueueUrl, creativeRequestFingerprint,
  downloadCreativeTool, pollCreativeTool, submitCreativeTool,
} from "./creative-provider";
import { creativeProviderRequest, creativeReferenceBytes } from "./creative-provider-request";
import { CREATIVE_LIMITS, parseCreativeRequest, type CreativeOperation, type CreativeReference, type CreativeRequest } from "./creative-provider-schema";
import { creativeBoundedBytes } from "./creative-provider-transport";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  translateBilingualPair: (_namespace: string, ko: string) => ko,
}));

const KEY = "synthetic-creative-test-key";
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
const MP4 = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109]);
const WAV = new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 65, 86, 69]);
const ID = "creative_test_123";
const URL = "https://fal.media/files/example/result.png";
function dataUrl(mime: string, bytes: Uint8Array): string {
  return "data:" + mime + ";base64," + btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
}
/** 정상 PNG에 CRC를 갖춘 tEXt 청크를 넣어 경계 용량을 정확히 만든다. */
function paddedPng(size: number): Buffer {
  const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    return value >>> 0;
  });
  const chunk = (type: string, payload: Uint8Array): Buffer => {
    const contents = Buffer.concat([Buffer.from(type, "ascii"), payload]);
    const output = Buffer.alloc(contents.byteLength + 8);
    output.writeUInt32BE(payload.byteLength, 0); contents.copy(output, 4);
    let crc = 0xffffffff;
    for (const byte of contents) crc = (crc >>> 8) ^ (crcTable[(crc ^ byte) & 255] ?? 0);
    output.writeUInt32BE((crc ^ 0xffffffff) >>> 0, output.byteLength - 4);
    return output;
  };
  const signature = Buffer.from(PNG.subarray(0, 8));
  const dimensions = Buffer.alloc(13); dimensions.writeUInt32BE(1, 0); dimensions.writeUInt32BE(1, 4); dimensions[8] = 8; dimensions[9] = 6;
  const header = chunk("IHDR", dimensions);
  const pixels = chunk("IDAT", deflateSync(new Uint8Array([0, 0, 0, 0, 0])));
  const end = chunk("IEND", new Uint8Array());
  const padding = Buffer.alloc(size - signature.byteLength - header.byteLength - pixels.byteLength - end.byteLength - 12, 65);
  padding.write("padding\0", 0, "ascii");
  return Buffer.concat([signature, header, chunk("tEXt", padding), pixels, end]);
}
function reference(kind: CreativeReference["kind"], role: CreativeReference["role"], id = kind + "-" + role): CreativeReference {
  return {
    id, name: id, kind, role,
    dataUrl: kind === "image" ? dataUrl("image/png", PNG) : kind === "video" ? dataUrl("video/mp4", MP4) : dataUrl("audio/wav", WAV),
    ...(kind === "image" ? { width: 1, height: 1 } : { durationSec: 3, ...(kind === "video" ? { width: 320, height: 180 } : {}) }),
  };
}
function request(operation: CreativeOperation = "image-generate", changes: Partial<CreativeRequest> = {}): CreativeRequest {
  return { operation, prompt: "테스트 장면", references: [], costConfirmed: true, ...changes };
}
function fixture(operation: CreativeOperation): CreativeRequest {
  if (operation === "image-generate") return request(operation);
  if (operation === "visual-prompt") return request(operation, { prompt: "", references: [reference("image", "source")] });
  if (operation === "image-edit") return request(operation, { references: [reference("image", "source"), reference("image", "reference")] });
  if (operation === "image-inpaint") return request(operation, { references: [reference("image", "source"), reference("image", "mask")] });
  if (operation.startsWith("image-")) return request(operation, { references: [reference("image", "source")] });
  if (operation === "video-reference") return request(operation, { references: [reference("image", "reference"), reference("video", "reference"), reference("audio", "reference")] });
  if (operation === "video-frames") return request(operation, { references: [reference("image", "first-frame"), reference("image", "last-frame")] });
  if (operation === "video-extend") return request(operation, { references: [reference("video", "source")] });
  if (operation === "video-inpaint") return request(operation, { references: [reference("video", "source"), { ...reference("video", "mask"), dataUrl: dataUrl("video/mp4", new Uint8Array([...MP4, 1])) }] });
  if (operation === "avatar") return request(operation, { references: [reference("image", "source"), reference("audio", "source")] });
  return request(operation, { prompt: "", references: [reference("video", "source"), reference("audio", "source")] });
}
function json(value: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", ...headers } });
}
function deps(mock: typeof fetch, signal = new AbortController().signal) { return { fetch: mock, signal }; }
function imageResult(count = 1): Response {
  return json({ images: Array.from({ length: count }, (_, index) => ({ url: "https://fal.media/files/example/" + index + ".png", content_type: "image/png", file_size: PNG.byteLength })) });
}

describe("창작 공급자 입력 계약", () => {
  it("저장된 동의 없는 요청을 검증하고 같은 유료 요청의 지문을 유지한다", () => {
    const input = fixture("image-edit");
    const fingerprint = creativeRequestFingerprint(input);
    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/u);
    expect(parseCreativeRequest({ ...input, costConfirmed: false }).costConfirmed).toBe(false);
    expect(creativeRequestFingerprint({ ...input, costConfirmed: false })).toBe(fingerprint);
    expect(creativeRequestFingerprint({ ...input, prompt: "다른 장면" })).not.toBe(fingerprint);
    expect(creativeRequestFingerprint({ ...input, references: input.references.map((item) => ({ ...item, name: "이름만 변경" })) })).toBe(fingerprint);
  });
  it("다중 참조는 원본부터 순서대로 보존하고 초과 이미지를 잘라내지 않는다", () => {
    const source = reference("image", "source");
    const refs = Array.from({ length: 9 }, (_, index) => reference("image", "reference", "ref-" + index));
    const body = creativeProviderRequest(request("image-edit", { references: [...refs, source], options: { count: 5 } }));
    expect(body.image_urls).toEqual([source.dataUrl, ...refs.map((item) => item.dataUrl)]);
    expect(body).toMatchObject({ num_images: 5, max_images: 1, image_size: "auto_2K" });
    expect(() => creativeProviderRequest(request("image-edit", { references: [...refs, source], options: { count: 6 } }))).toThrow();
    expect(() => creativeProviderRequest(request("image-edit", { references: [...refs, source, reference("image", "reference", "overflow")] }))).toThrow();
  });
  it("마스크의 실제 크기와 원본 역할을 확인한다", () => {
    const input = fixture("image-inpaint");
    expect(creativeProviderRequest(input)).toMatchObject({ image_url: input.references[0]?.dataUrl, mask_url: input.references[1]?.dataUrl, output_format: "png" });
    expect(() => creativeProviderRequest({ ...input, references: [reference("image", "source"), { ...reference("image", "mask"), width: 2 }] })).toThrow();
    expect(() => creativeProviderRequest({ ...input, options: { count: 5 } })).toThrow();
    expect(() => creativeProviderRequest({ ...input, references: [reference("image", "source"), reference("image", "reference")] })).toThrow();
  });
  it("이미지 확장과 레이어 수를 검증하고 숨은 줌 확대를 요청하지 않는다", () => {
    expect(creativeProviderRequest({ ...fixture("image-expand"), options: { expand: { left: 20, right: 30, top: 0, bottom: 0 } } })).toMatchObject({ expand_left: 20, expand_right: 30, zoom_out_percentage: 0 });
    expect(() => creativeProviderRequest({ ...fixture("image-expand"), options: { expand: { left: 0, right: 0, top: 0, bottom: 0 } } })).toThrow();
    expect(() => creativeProviderRequest({ ...fixture("image-expand"), prompt: "x".repeat(501) })).toThrow();
    expect(creativeProviderRequest({ ...fixture("image-layers"), options: { layers: 10 } })).toMatchObject({ num_layers: 10, output_format: "png" });
    expect(() => creativeProviderRequest({ ...fixture("image-layers"), options: { layers: 11 } })).toThrow();
    expect(creativeModel("image-layers").id).toBe("fal-ai/qwen-image-layered");
  });
  it("배경 제거·업스케일과 영상의 서로 다른 계약을 유지한다", () => {
    expect(creativeProviderRequest({ ...fixture("image-remove-background"), prompt: "" })).toEqual({ image_url: reference("image", "source").dataUrl });
    expect(creativeProviderRequest({ ...fixture("image-upscale"), options: { upscaleFactor: 4, seed: 42 } })).toMatchObject({ upscale_factor: 4, seed: 42 });
    expect(creativeProviderRequest(fixture("video-frames"))).toMatchObject({ duration: "6s", resolution: "720p", first_frame_url: reference("image", "first-frame").dataUrl, last_frame_url: reference("image", "last-frame").dataUrl });
    expect(creativeProviderRequest(fixture("video-extend"))).toMatchObject({ duration: 5, mode: "end" });
    expect(creativeProviderRequest(fixture("avatar"))).toMatchObject({ image_url: reference("image", "source").dataUrl, audio_url: reference("audio", "source").dataUrl });
    expect(creativeProviderRequest(fixture("video-lipsync"))).toMatchObject({ sync_mode: "cut_off" });
  });
  it("업스케일의 예상 픽셀·변 길이 초과와 치수 누락을 POST 전에 거부한다", async () => {
    const source = reference("image", "source");
    const mock = vi.fn<typeof fetch>();
    for (const input of [
      request("image-upscale", { references: [{ ...source, width: 4096, height: 4096 }], options: { upscaleFactor: 4 } }),
      request("image-upscale", { references: [{ ...source, width: 2048, height: 2048 }], options: { upscaleFactor: 3 } }),
      request("image-upscale", { references: [{ ...source, width: 8192, height: 1 }], options: { upscaleFactor: 2 } }),
      request("image-upscale", { references: [{ ...source, width: undefined }] }),
    ]) await expect(submitCreativeTool(input, KEY, deps(mock))).rejects.toThrow();
    expect(mock).not.toHaveBeenCalled();
    expect(creativeProviderRequest(request("image-upscale", { references: [{ ...source, width: 2048, height: 512 }], options: { upscaleFactor: 4 } }))).toMatchObject({ upscale_factor: 4 });
    expect(creativeProviderRequest(request("image-upscale", { references: [{ ...source, width: 2048, height: 2048 }] }))).toMatchObject({ upscale_factor: 2 });
  });
  it("소수 확대 배율의 예상 크기를 올림해 변 길이 한계를 검사한다", () => {
    const source = { ...reference("image", "source"), height: 1 };
    expect(() => creativeProviderRequest(request("image-upscale", { references: [{ ...source, width: 7447 }], options: { upscaleFactor: 1.1 } }))).not.toThrow();
    expect(() => creativeProviderRequest(request("image-upscale", { references: [{ ...source, width: 7448 }], options: { upscaleFactor: 1.1 } }))).toThrow();
  });
  it("확장한 예상 크기를 같은 이미지 한계로 제한하고 경계 크기는 허용한다", async () => {
    const source = reference("image", "source");
    const mock = vi.fn<typeof fetch>();
    const expand = { left: 1, right: 1, top: 0, bottom: 0 };
    for (const item of [
      { ...source, width: 8192, height: 1 },
      { ...source, width: 4096, height: 4096 },
      { ...source, height: undefined },
    ]) await expect(submitCreativeTool(request("image-expand", { references: [item], options: { expand } }), KEY, deps(mock))).rejects.toThrow();
    expect(mock).not.toHaveBeenCalled();
    expect(creativeProviderRequest(request("image-expand", { references: [{ ...source, width: 8190, height: 2048 }], options: { expand } }))).toMatchObject({ expand_left: 1, expand_right: 1, expand_top: 0, expand_bottom: 0, zoom_out_percentage: 0 });
  });
  it("참조 영상 모델이 지원하지 않는 seed와 길이·해상도·역할을 제출 전에 거부한다", () => {
    const input = fixture("video-reference");
    expect(creativeProviderRequest(input)).toMatchObject({ duration: "6", image_urls: [reference("image", "reference").dataUrl], video_urls: [reference("video", "reference").dataUrl], audio_urls: [reference("audio", "reference").dataUrl] });
    expect(creativeProviderRequest(input)).not.toHaveProperty("seed");
    expect(() => creativeProviderRequest({ ...input, options: { seed: 42 } })).toThrow();
    expect(() => creativeProviderRequest({ ...input, options: { resolution: "1080p" } })).toThrow();
    expect(() => creativeProviderRequest({ ...input, options: { durationSec: 6.5 } })).toThrow();
    expect(() => creativeProviderRequest({ ...input, references: [reference("audio", "reference")] })).toThrow();
    expect(() => creativeProviderRequest({ ...input, references: [{ ...reference("video", "reference"), durationSec: 16 }] })).toThrow();
    expect(() => creativeProviderRequest({ ...input, references: [{ ...reference("video", "reference"), durationSec: 1 }] })).toThrow();
    expect(() => creativeProviderRequest({ ...input, references: [reference("image", "mask")] })).toThrow();
  });
  it("잘못된 원본 서명·외부 URL·중복 ID·길이 없는 음성을 거부한다", () => {
    const input = fixture("avatar");
    expect(() => creativeProviderRequest({ ...input, references: [{ ...reference("image", "source"), dataUrl: "https://example.org/image.png" }, reference("audio", "source")] })).toThrow();
    expect(() => creativeProviderRequest({ ...input, references: [reference("image", "source"), { ...reference("audio", "source"), dataUrl: dataUrl("audio/wav", MP4) }] })).toThrow();
    expect(() => creativeProviderRequest({ ...input, references: [reference("image", "source"), { ...reference("audio", "source"), durationSec: undefined }] })).toThrow();
    expect(() => creativeRequestFingerprint({ ...input, references: input.references.map((item) => ({ ...item, id: "duplicate" })) })).toThrow();
    expect(() => creativeProviderRequest({ ...fixture("video-lipsync"), prompt: "ignored prompt" })).toThrow();
  });
  it("초과 원본은 디코딩과 접수 전에 거부한다", () => {
    const input = fixture("video-extend");
    const oversized = "data:video/mp4;base64," + "A".repeat(66_666_668);
    expect(() => creativeProviderRequest({ ...input, references: [{ ...reference("video", "source"), dataUrl: oversized }] })).toThrow();
  });
  it("정확히 8MiB의 정상 PNG 인코딩을 스택 초과나 잘림 없이 검증한다", () => {
    const bytes = paddedPng(CREATIVE_LIMITS.imageInputBytes);
    expect(bytes.byteLength).toBe(CREATIVE_LIMITS.imageInputBytes);
    const source = { ...reference("image", "source"), dataUrl: "data:image/png;base64," + bytes.toString("base64") };
    expect(creativeReferenceBytes(source)).toBe(CREATIVE_LIMITS.imageInputBytes);
    expect(creativeProviderRequest(request("image-remove-background", { prompt: "", references: [source] })).image_url).toBe(source.dataUrl);
  });
  it("8MiB를 1바이트 넘는 정상 PNG는 유료 접수 전에 거부한다", async () => {
    const bytes = paddedPng(CREATIVE_LIMITS.imageInputBytes + 1);
    expect(bytes.byteLength).toBe(CREATIVE_LIMITS.imageInputBytes + 1);
    const source = { ...reference("image", "source"), dataUrl: "data:image/png;base64," + bytes.toString("base64") };
    const mock = vi.fn<typeof fetch>();
    await expect(submitCreativeTool(request("image-remove-background", { prompt: "", references: [source] }), KEY, deps(mock))).rejects.toThrow();
    expect(mock).not.toHaveBeenCalled();
  });
  it("이미지 설명은 원본 하나만 보내고 지시나 미지원 옵션을 추가하지 않는다", () => {
    const input = fixture("visual-prompt");
    expect(creativeModel("visual-prompt").id).toBe("fal-ai/florence-2-large/more-detailed-caption");
    expect(creativeProviderRequest(input)).toEqual({ image_url: reference("image", "source").dataUrl });
    expect(() => creativeProviderRequest({ ...input, prompt: "원래 프롬프트를 복원" })).toThrow();
    expect(() => creativeProviderRequest({ ...input, options: { seed: 1 } })).toThrow();
    expect(() => creativeProviderRequest({ ...input, references: [reference("image", "source"), reference("image", "reference")] })).toThrow();
    expect(() => creativeProviderRequest({ ...input, references: [reference("video", "source")] })).toThrow();
  });
  it("영상 영역 편집은 실제 원본과 영상 마스크를 지정한 프레임 설정으로 보낸다", () => {
    const input = fixture("video-inpaint");
    const body = creativeProviderRequest({ ...input, options: { frameRate: 30, numFrames: 90, videoStrength: 0.25, generateAudio: true, seed: 42 } });
    expect(creativeModel("video-inpaint").id).toBe("fal-ai/ltx-2.3-quality/inpaint");
    expect(body).toEqual({
      prompt: input.prompt, video_url: input.references[0]?.dataUrl, mask_video_url: input.references[1]?.dataUrl,
      num_frames: 90, frames_per_second: 30, video_strength: 0.25, generate_audio: true,
      enable_prompt_expansion: false, enable_safety_checker: true, seed: 42,
    });
    expect(body).not.toHaveProperty("auto_trim");
    expect(creativeProviderRequest(input)).toMatchObject({ num_frames: 72, frames_per_second: 24, video_strength: 1 });
  });
  it("영상 마스크의 치수·길이와 모델 옵션을 유료 제출 전에 검증한다", () => {
    const input = fixture("video-inpaint");
    const source = reference("video", "source");
    const mask = reference("video", "mask");
    for (const invalidMask of [{ ...mask, width: 321 }, { ...mask, durationSec: 3.051 }, { ...mask, durationSec: 20.1 }, { ...mask, height: undefined }]) {
      expect(() => creativeProviderRequest({ ...input, references: [source, invalidMask] })).toThrow();
    }
    expect(() => creativeProviderRequest({ ...input, references: [{ ...source, durationSec: 1.05 }, { ...mask, durationSec: 1 }] })).not.toThrow();
    expect(() => creativeProviderRequest({ ...input, prompt: "" })).toThrow();
    expect(() => creativeProviderRequest({ ...input, references: [source, reference("image", "mask")] })).toThrow();
    for (const options of [{ frameRate: 0 }, { frameRate: 60.5 }, { numFrames: 482 }, { numFrames: 8 }, { videoStrength: 1.1 }, { durationSec: 5 }]) {
      expect(() => creativeProviderRequest({ ...input, options })).toThrow();
    }
  });
  it("원본 길이에서 계산한 프레임 수가 한도를 넘으면 자르지 않고 거부한다", () => {
    const input = { ...fixture("video-inpaint"), references: [reference("video", "source"), reference("video", "mask")].map((item) => ({ ...item, durationSec: 20 })) };
    expect(creativeProviderRequest(input)).toMatchObject({ num_frames: 480, frames_per_second: 24 });
    expect(() => creativeProviderRequest({ ...input, options: { frameRate: 60 } })).toThrow();
    expect(creativeProviderRequest({ ...input, options: { frameRate: 24, numFrames: 481 } })).toMatchObject({ num_frames: 481 });
  });
});

describe("창작 공급자 큐와 취소", () => {
  it("동의 없는 요청과 중단된 요청은 네트워크를 사용하지 않는다", async () => {
    const mock = vi.fn<typeof fetch>();
    await expect(submitCreativeTool({ ...fixture("image-generate"), costConfirmed: false }, KEY, deps(mock))).rejects.toThrow();
    const controller = new AbortController(); controller.abort();
    await expect(submitCreativeTool(fixture("image-generate"), KEY, deps(mock, controller.signal))).rejects.toMatchObject({ name: "AbortError" });
    expect(mock).not.toHaveBeenCalled();
  });
  it("전체 모델로 한 번 접수하고 소유자/앱 경로로 조회한다", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(json({
      request_id: ID,
      status_url: "https://queue.fal.run/fal-ai/bytedance/requests/" + ID + "/status",
      response_url: "https://queue.fal.run/fal-ai/bytedance/requests/" + ID,
      cancel_url: "https://queue.fal.run/fal-ai/bytedance/requests/" + ID + "/cancel",
    }));
    await expect(submitCreativeTool(fixture("image-edit"), KEY, deps(mock))).resolves.toBe(ID);
    expect(mock).toHaveBeenCalledOnce();
    expect(mock.mock.calls[0]?.[0]).toBe("https://queue.fal.run/fal-ai/bytedance/seedream/v4.5/edit");
    expect(mock.mock.calls[0]?.[1]).toMatchObject({ method: "POST", credentials: "omit", redirect: "error", headers: { Authorization: "Key " + KEY, "x-app-fal-disable-fallback": "true" } });
    expect(creativeQueueUrl("video-reference", ID, "result")).toBe("https://queue.fal.run/bytedance/seedance-2.0/requests/" + ID);
    expect(() => creativeQueueUrl("image-edit", "../other", "status")).toThrow();
  });
  it("null 편의 URL은 같은 요청 ID의 안전한 큐 주소로 조회한다", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(json({
      request_id: ID, status_url: null, response_url: null, cancel_url: null,
    })).mockResolvedValueOnce(json({ request_id: ID, status: "IN_QUEUE" }));
    await expect(submitCreativeTool(fixture("image-edit"), KEY, deps(mock))).resolves.toBe(ID);
    await expect(pollCreativeTool("image-edit", ID, KEY, deps(mock))).resolves.toBe("queued");
    expect(mock.mock.calls[1]?.[0]).toBe("https://queue.fal.run/fal-ai/bytedance/requests/" + ID + "/status");
  });
  it("다른 호스트·다른 모델·접수 주소가 섞인 큐 URL을 신뢰하지 않는다", async () => {
    for (const statusUrl of [
      "https://example.org/requests/" + ID + "/status",
      "https://queue.fal.run/fal-ai/other/requests/" + ID + "/status",
      "https://queue.fal.run/fal-ai/bytedance/seedream/v4.5/edit/requests/" + ID + "/status",
    ]) {
      const mock = vi.fn<typeof fetch>().mockResolvedValue(json({ request_id: ID, status_url: statusUrl }));
      await expect(submitCreativeTool(fixture("image-edit"), KEY, deps(mock))).rejects.toThrow();
      expect(mock).toHaveBeenCalledOnce();
    }
  });
  it("형식 오류·네트워크 실패 뒤 유료 POST를 다시 시도하지 않는다", async () => {
    const malformed = vi.fn<typeof fetch>().mockResolvedValue(new Response("<html>failure</html>"));
    await expect(submitCreativeTool(fixture("image-generate"), KEY, deps(malformed))).rejects.toThrow();
    expect(malformed).toHaveBeenCalledOnce();
    const disconnected = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("connection lost"));
    await expect(submitCreativeTool(fixture("image-generate"), KEY, deps(disconnected))).rejects.toThrow();
    expect(disconnected).toHaveBeenCalledOnce();
  });
  it("공급자 오류 본문에 있는 키나 입력을 오류 메시지에 포함하지 않는다", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(json({ error: "private prompt " + KEY }, 401));
    await expect(submitCreativeTool(fixture("image-generate"), KEY, deps(mock))).rejects.toMatchObject({ status: 401 });
    const again = vi.fn<typeof fetch>().mockResolvedValue(json({ error: "private prompt " + KEY }, 401));
    try { await submitCreativeTool(fixture("image-generate"), KEY, deps(again)); }
    catch (error) { expect(String(error)).not.toContain(KEY); expect(String(error)).not.toContain("private prompt"); }
  });
  it("완료·실패·취소를 구별하고 다른 요청의 상태를 거부한다", async () => {
    const cases = [
      [{ status: "IN_QUEUE" }, "queued"], [{ status: "IN_PROGRESS" }, "running"],
      [{ status: "COMPLETED" }, "completed"], [{ status: "COMPLETED", error: "failed" }, "failed"],
      [{ status: "COMPLETED", error_type: "client_cancelled" }, "cancelled"],
    ] as const;
    for (const [status, expected] of cases) {
      const mock = vi.fn<typeof fetch>().mockResolvedValue(json({ request_id: ID, ...status }));
      await expect(pollCreativeTool("image-edit", ID, KEY, deps(mock))).resolves.toBe(expected);
    }
    const mismatch = vi.fn<typeof fetch>().mockResolvedValue(json({ request_id: "another-id", status: "COMPLETED" }));
    await expect(pollCreativeTool("image-edit", ID, KEY, deps(mismatch))).rejects.toThrow();
  });
  it("취소 접수와 실제 취소를 구분하며 이미 완료·없는 요청을 취소로 저장하지 않는다", async () => {
    const accepted = vi.fn<typeof fetch>().mockResolvedValue(json({ status: "CANCELLATION_REQUESTED" }, 202));
    await expect(cancelCreativeTool("image-edit", ID, KEY, deps(accepted))).resolves.toBe("cancel-requested");
    expect(accepted.mock.calls[0]?.[1]?.method).toBe("PUT");
    const cancelled = vi.fn<typeof fetch>().mockResolvedValue(json({ status: "OK" }));
    await expect(cancelCreativeTool("image-edit", ID, KEY, deps(cancelled))).resolves.toBe("cancelled");
    for (const [status, code] of [["ALREADY_COMPLETED", 400], ["NOT_FOUND", 404], ["OK", 400], ["CANCELLATION_REQUESTED", 200]] as const) {
      const mock = vi.fn<typeof fetch>().mockResolvedValue(json({ status }, code));
      await expect(cancelCreativeTool("image-edit", ID, KEY, deps(mock))).rejects.toThrow();
    }
  });
  it("큐 JSON의 선언된 용량을 제한한다", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValue(json({ request_id: ID, status: "COMPLETED" }, 200, { "content-length": String(CREATIVE_LIMITS.jsonBytes + 1) }));
    await expect(pollCreativeTool("image-edit", ID, KEY, deps(mock))).rejects.toThrow();
  });
});

describe("창작 산출물 다운로드", () => {
  it("캡션 텍스트를 UTF-8 원본으로 반환하고 외부 파일을 다운로드하지 않는다", async () => {
    const caption = "파란 하늘과 고양이\n<script>이 내용도 일반 텍스트</script>";
    const mock = vi.fn<typeof fetch>().mockResolvedValue(json({ results: caption }));
    const artifacts = await downloadCreativeTool("visual-prompt", ID, KEY, deps(mock));
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0]).toMatchObject({ kind: "text", name: "caption.txt" });
    expect(artifacts[0]?.blob.type).toBe("text/plain");
    expect(artifacts[0]?.blob.size).toBe(new TextEncoder().encode(caption).byteLength);
    await expect(artifacts[0]?.blob.text()).resolves.toBe(caption);
    expect(mock).toHaveBeenCalledOnce();
    expect(mock.mock.calls[0]?.[0]).toBe("https://queue.fal.run/fal-ai/florence-2-large/requests/" + ID);
  });
  it("빈 캡션·다른 응답 형식·UTF-8 64KiB 초과를 결과로 저장하지 않는다", async () => {
    for (const results of ["", "   ", { text: "caption" }, "A".repeat(65537), "가".repeat(22000)]) {
      const mock = vi.fn<typeof fetch>().mockResolvedValue(json({ results }));
      await expect(downloadCreativeTool("visual-prompt", ID, KEY, deps(mock))).rejects.toThrow();
      expect(mock).toHaveBeenCalledOnce();
    }
  });
  it("산출물 호스트에는 키·쿠키를 보내지 않고 레이어 순서를 보존한다", async () => {
    const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(imageResult(2))
      .mockResolvedValueOnce(new Response(PNG, { headers: { "content-type": "image/png" } }))
      .mockResolvedValueOnce(new Response(PNG, { headers: { "content-type": "image/png" } }));
    const artifacts = await downloadCreativeTool("image-layers", ID, KEY, deps(mock));
    expect(artifacts.map((item) => item.layerIndex)).toEqual([0, 1]);
    expect(artifacts.every((item) => item.blob.size === PNG.byteLength && item.blob.type === "image/png")).toBe(true);
    for (const call of mock.mock.calls.slice(1)) {
      expect(call[1]).toMatchObject({ credentials: "omit", redirect: "error" });
      expect(call[1]?.headers).toBeUndefined();
      expect(JSON.stringify(call[1])).not.toContain(KEY);
    }
  });
  it("단일 image와 video 출력 계약을 구분하고 실제 형식을 검사한다", async () => {
    const image = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ image: { url: URL } }))
      .mockResolvedValueOnce(new Response(PNG));
    await expect(downloadCreativeTool("image-remove-background", ID, KEY, deps(image))).resolves.toMatchObject([{ kind: "image", name: "creative-image-remove-background-1.png" }]);
    const video = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ video: { url: "https://storage.googleapis.com/falserverless/example/result.mp4", content_type: "video/mp4", file_size: MP4.byteLength } }))
      .mockResolvedValueOnce(new Response(MP4, { headers: { "content-type": "application/octet-stream" } }));
    const result = await downloadCreativeTool("video-frames", ID, KEY, deps(video));
    expect(result[0]?.blob.type).toBe("video/mp4");
    expect(result[0]?.kind).toBe("video");
    expect(result[0]?.layerIndex).toBeUndefined();
  });
  it("하나라도 허용하지 않은 URL이면 파일 다운로드를 시작하지 않는다", async () => {
    for (const url of [
      "https://fal.media.example.org/file.png", "http://fal.media/file.png",
      "https://user:password@fal.media/file.png", "https://fal.media:8443/file.png",
      "https://storage.googleapis.com/other-bucket/file.png", "https://127.0.0.1/file.png",
    ]) {
      const mock = vi.fn<typeof fetch>().mockResolvedValue(json({ images: [{ url: URL }, { url }] }));
      await expect(downloadCreativeTool("image-edit", ID, KEY, deps(mock))).rejects.toThrow();
      expect(mock).toHaveBeenCalledOnce();
    }
  });
  it("비어 있거나 초과된 결과 목록을 받으면 파일 다운로드하지 않는다", async () => {
    for (const count of [0, 7]) {
      const mock = vi.fn<typeof fetch>().mockResolvedValue(imageResult(count));
      await expect(downloadCreativeTool("image-edit", ID, KEY, deps(mock))).rejects.toThrow();
      expect(mock).toHaveBeenCalledOnce();
    }
    const manyLayers = vi.fn<typeof fetch>().mockResolvedValue(imageResult(11));
    await expect(downloadCreativeTool("image-layers", ID, KEY, deps(manyLayers))).rejects.toThrow();
    expect(manyLayers).toHaveBeenCalledOnce();
  });
  it("단일·합계 예고 용량 초과를 다운로드 전에 거부한다", async () => {
    const single = vi.fn<typeof fetch>().mockResolvedValue(json({ images: [{ url: URL, file_size: CREATIVE_LIMITS.imageOutputBytes + 1 }] }));
    await expect(downloadCreativeTool("image-edit", ID, KEY, deps(single))).rejects.toThrow();
    expect(single).toHaveBeenCalledOnce();
    const total = vi.fn<typeof fetch>().mockResolvedValue(json({ images: Array.from({ length: 5 }, () => ({ url: URL, file_size: CREATIVE_LIMITS.imageOutputBytes })) }));
    await expect(downloadCreativeTool("image-layers", ID, KEY, deps(total))).rejects.toThrow();
    expect(total).toHaveBeenCalledOnce();
  });
  it("크기 불일치·거짓 MIME·HTML·빈 파일을 결과로 저장하지 않는다", async () => {
    const cases = [
      { metadata: { file_size: PNG.byteLength + 1 }, response: () => new Response(PNG) },
      { metadata: { content_type: "image/jpeg" }, response: () => new Response(PNG) },
      { metadata: {}, response: () => new Response(PNG, { headers: { "content-type": "text/html" } }) },
      { metadata: {}, response: () => new Response("<html>bad response</html>") },
      { metadata: {}, response: () => new Response(new Uint8Array()) },
    ];
    for (const item of cases) {
      const mock = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ images: [{ url: URL, ...item.metadata }] }))
        .mockResolvedValueOnce(item.response());
      await expect(downloadCreativeTool("image-edit", ID, KEY, deps(mock))).rejects.toThrow();
    }
  });
  it("전송 도중 합계 한도를 넘으면 스트림을 취소한다", async () => {
    const cancelled = vi.fn();
    let index = 0;
    const response = new Response(new ReadableStream<Uint8Array>({
      pull(controller) { if (index++ < 3) controller.enqueue(new Uint8Array(8)); else controller.close(); },
      cancel: cancelled,
    }));
    await expect(creativeBoundedBytes(response, 10, new AbortController().signal)).rejects.toThrow();
    expect(cancelled).toHaveBeenCalledOnce();
  });
  it("압축된 Content-Length와 해제된 본문 길이를 동일하다고 가정하지 않는다", async () => {
    const response = new Response(PNG, { headers: { "content-length": "5", "content-encoding": "gzip" } });
    await expect(creativeBoundedBytes(response, 100, new AbortController().signal)).resolves.toEqual(PNG);
  });
});
