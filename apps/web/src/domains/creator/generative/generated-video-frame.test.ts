// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportGeneratedVideoFrame } from "./generated-video-frame";
import { defaultGeneratedVideoEdit, type EditableGeneratedClip } from "./generated-video-edit";
import { emptyGeneratedVideoProject, type GeneratedVideoProject } from "./generated-video-project";
import type { GeneratedVideoAudioTrack } from "./generated-video-audio";

const media = vi.hoisted(() => ({ open: vi.fn(), seek: vi.fn() }));
vi.mock("./generated-video-media", async (importOriginal) => ({ ...await importOriginal<typeof import("./generated-video-media")>(), openGeneratedVideo: media.open, seekGeneratedVideoFrame: media.seek }));

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const ai = { schemaVersion: 1 as const, origin: "ai-generated" as const, provider: "test", model: "test-model" };
const png = new Blob(["composed frame PNG"], { type: "image/png" });
function clip(id = "one"): EditableGeneratedClip {
  return { id, name: `${id}.webm`, caption: id, blob: new Blob([id], { type: "video/webm" }),
    source: { durationSec: 8, width: 320, height: 180, mimeType: "video/webm" }, edit: defaultGeneratedVideoEdit(4) };
}
function project(clips: readonly EditableGeneratedClip[] = [clip()]): GeneratedVideoProject { return { ...emptyGeneratedVideoProject(), clips }; }
function audio(volume: number): GeneratedVideoAudioTrack {
  return { id: "voice", name: "대사.wav", blob: new Blob(["voice"], { type: "audio/wav" }), channels: [new Float32Array(8000)], sampleRate: 8000, durationSec: 1,
    timelineStartSec: 0, sourceStartSec: 0, sourceEndSec: 1, volume, provenance: { ...ai, sourceSha256: sha("voice") } };
}
function contextStub() {
  const draws: { source: CanvasImageSource; alpha: number; mode: string }[] = [];
  const context = {
    globalAlpha: 1, globalCompositeOperation: "source-over", fillStyle: "", font: "", textBaseline: "top",
    clearRect: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), restore: vi.fn(), scale: vi.fn(), isContextLost: () => false,
    measureText: (value: string) => ({ width: value.length * 10 }),
    drawImage: (source: CanvasImageSource) => { draws.push({ source, alpha: context.globalAlpha, mode: context.globalCompositeOperation }); },
  };
  return { context, draws };
}
const originalContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
let canvases: { canvas: HTMLCanvasElement; stub: ReturnType<typeof contextStub> }[] = [];
let opened: { video: HTMLVideoElement; dispose: ReturnType<typeof vi.fn> }[] = [];
let encoded: { canvas: HTMLCanvasElement; width: number; height: number }[] = [];
let encode = vi.fn<(callback: BlobCallback) => void>();
beforeEach(() => {
  canvases = []; opened = []; encoded = []; media.open.mockReset(); media.seek.mockReset().mockResolvedValue(undefined);
  encode = vi.fn((callback: BlobCallback) => callback(png));
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: function (this: HTMLCanvasElement) {
    let record = canvases.find((item) => item.canvas === this);
    if (!record) { record = { canvas: this, stub: contextStub() }; canvases.push(record); }
    return record.stub.context;
  } });
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, callback, type) {
    expect(type).toBe("image/png"); encoded.push({ canvas: this, width: this.width, height: this.height }); encode(callback);
  });
  media.open.mockImplementation(async () => {
    const video = document.createElement("video");
    Object.defineProperties(video, { videoWidth: { value: 320 }, videoHeight: { value: 180 }, duration: { value: 8 } });
    const dispose = vi.fn(); opened.push({ video, dispose }); return { video, dispose };
  });
});
afterEach(() => { vi.restoreAllMocks(); if (originalContext) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", originalContext); });

describe("현재 합성 프레임 PNG 저장", () => {
  it("역재생·배속·교차 전환·자막·AI 표시를 공유 렌더러로 그린 뒤 실제 활성 원본 해시를 PNG에 연결한다", async () => {
    const first = { ...clip("one"), provenance: { ...ai, sourceSha256: sha("one") }, edit: { ...defaultGeneratedVideoEdit(6), startSec: 2, speed: 2 } };
    const second = { ...clip("two"), edit: { ...defaultGeneratedVideoEdit(4), reverse: true, transitionIn: "crossfade" as const, transitionSec: 1 } };
    const value = { ...project([first, second, clip("unused")]), outputSettings: { mode: "preset" as const, aspectRatio: "1:1" as const, resolution: "1080p" as const }, captions: [{ id: "cue", startSec: 1.25, endSec: 1.75, text: "전체 시간 자막" }] };
    const result = await exportGeneratedVideoFrame(value, 1.5);
    expect(result.blob).toBe(png);
    expect(media.open.mock.calls.map((call) => call[0])).toEqual([first.blob, second.blob]);
    expect(media.seek.mock.calls[0]?.[1]).toBe(5); expect(media.seek.mock.calls[1]?.[1]).toBeCloseTo(3.4999);
    expect(canvases[1]?.stub.draws.map((draw) => [draw.alpha, draw.mode])).toEqual([[0.5, "lighter"], [0.5, "lighter"]]);
    expect(canvases[0]?.stub.draws).toEqual([{ source: canvases[1]?.canvas, alpha: 1, mode: "copy" }]);
    expect(encoded).toEqual([{ canvas: canvases[0]?.canvas, width: 1080, height: 1080 }]);
    expect(canvases[1]?.stub.context.fillText.mock.calls.map((call) => call[0])).toEqual(expect.arrayContaining(["two", "전체 시간 자막", "AI GENERATED"]));
    expect(result.disclosure.output).toEqual({ mimeType: "image/png", sha256: sha("composed frame PNG"), bytes: png.size, width: 1080, height: 1080 });
    expect(result.disclosure.composition).toEqual({ timeSec: 1.5, clipCaption: "two", timedCaption: "전체 시간 자막", audioIncluded: false });
    expect(result.disclosure.sources.map((entry) => [entry.id, entry.provenance.sourceSha256, entry.transitionWeight])).toEqual([["one", sha("one"), 0.5], ["two", sha("two"), 0.5]]);
    expect(result.disclosure.sources[1]?.provenance.origin).toBe("unknown");
    expect(result.disclosure.visibleLabel).toBe("AI GENERATED"); expect(result.disclosure.aiGeneratedImageSourceIncluded).toBe(true);
    expect(result.disclosure.verification).toEqual({ authenticatedSignature: false, c2paSignatureStatus: "not-verified", synthIdStatus: "not-verified", derivedWatermarkPreservation: "not-guaranteed" });
    expect(value.clips[0]?.blob).toBe(first.blob); expect(value.clips[0]?.edit).toEqual(first.edit);
    expect(canvases.every((entry) => entry.canvas.width === 0 && entry.canvas.height === 0)).toBe(true);
    expect(opened.every((source) => source.dispose.mock.calls.length === 1)).toBe(true);
  });
  it.each([{ includeAudio: false, volume: 1, marked: false }, { includeAudio: true, volume: 0, marked: false }, { includeAudio: true, volume: 1, marked: true }])("음성 선택 $includeAudio·음량 $volume의 AI 표시를 유지하되 PNG에 음성을 포함했다고 기록하지 않는다", async ({ includeAudio, volume, marked }) => {
    const result = await exportGeneratedVideoFrame({ ...project(), includeAudio, audioTracks: [audio(volume)] }, 0.5);
    expect(result.disclosure.visibleLabel).toBe(marked ? "AI GENERATED" : null);
    expect(result.disclosure.aiGeneratedImageSourceIncluded).toBe(false);
    expect(result.disclosure.aiAudioInPreviewContext).toBe(marked);
    expect(result.disclosure.previewAudioContext).toHaveLength(marked ? 1 : 0);
    if (marked) expect(result.disclosure.previewAudioContext[0]).toMatchObject({ embeddedInImage: false, provenance: { sourceSha256: sha("voice") } });
    expect(result.disclosure.composition.audioIncluded).toBe(false);
  });
  it("인코딩 도중 취소하면 늦은 PNG 콜백을 버리고 캔버스·원본을 해제한다", async () => {
    const controller = new AbortController(); const waiting = Promise.withResolvers<BlobCallback>();
    encode.mockImplementationOnce((callback) => waiting.resolve(callback));
    const result = exportGeneratedVideoFrame(project(), 1, controller.signal);
    const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
    const late = await waiting.promise; controller.abort(); late(png); await rejected;
    expect(canvases.every((entry) => entry.canvas.width === 0)).toBe(true); expect(opened[0]?.dispose).toHaveBeenCalledOnce();
  });
  it("seek 중 취소된 프레임은 인코딩하지 않는다", async () => {
    const seeking = Promise.withResolvers<void>(); const begun = Promise.withResolvers<void>();
    media.seek.mockImplementationOnce(() => { begun.resolve(); return seeking.promise; });
    const controller = new AbortController(); const result = exportGeneratedVideoFrame(project(), 1, controller.signal);
    const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
    await begun.promise; controller.abort(); seeking.resolve(); await rejected;
    expect(encode).not.toHaveBeenCalled(); expect(opened[0]?.dispose).toHaveBeenCalledOnce();
  });
  it("PNG 생성 실패와 원본 해시 불일치도 출력 성공으로 처리하지 않는다", async () => {
    encode.mockImplementationOnce((callback) => callback(null));
    await expect(exportGeneratedVideoFrame(project(), 1)).rejects.toThrow("PNG");
    const mismatched = { ...clip(), provenance: { ...ai, sourceSha256: "0".repeat(64) } };
    await expect(exportGeneratedVideoFrame(project([mismatched]), 1)).rejects.toThrow("원본 해시");
    expect(canvases.every((entry) => entry.canvas.width === 0)).toBe(true);
    expect(opened.every((source) => source.dispose.mock.calls.length === 1)).toBe(true);
  });
  it("유효하지 않은 시각과 취소된 요청은 원본을 열지 않는다", async () => {
    for (const at of [Number.NaN, -1, 5]) await expect(exportGeneratedVideoFrame(project(), at)).rejects.toThrow("시각");
    const controller = new AbortController(); controller.abort();
    await expect(exportGeneratedVideoFrame(project(), 1, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(media.open).not.toHaveBeenCalled(); expect(encode).not.toHaveBeenCalled();
  });
});
