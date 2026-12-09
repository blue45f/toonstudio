// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportGeneratedClips } from "./generated-video-export";
import { defaultGeneratedVideoEdit, type EditableGeneratedClip } from "./generated-video-edit";
import { type GeneratedVideoCompositionFrame, createGeneratedVideoCompositionRenderer } from "./generated-video-composition";
import type { GeneratedVideoOutputSettings } from "./generated-video-output";

// 실제 코덱 픽셀 품질은 브라우저 하네스의 소관이다. 이 테스트는 실제 시간표·mux·용량 가드에
// 제어 가능한 VideoEncoder/VideoFrame/해독기를 주입해 선택 크기와 취소·할당 경계를 관찰한다.
const mocks = vi.hoisted(() => ({
  support: vi.fn<(config: VideoEncoderConfig) => Promise<VideoEncoderSupport>>(),
  probe: vi.fn(),
  render: vi.fn<(time: number, signal?: AbortSignal) => Promise<GeneratedVideoCompositionFrame>>(),
  dispose: vi.fn(),
}));
vi.mock("./generated-video-media", async (original) => ({ ...await original<typeof import("./generated-video-media")>(), probeGeneratedVideo: mocks.probe }));
vi.mock("./generated-video-composition", async (original) => ({ ...await original<typeof import("./generated-video-composition")>(),
  createGeneratedVideoCompositionRenderer: vi.fn(() => ({ render: mocks.render, dispose: mocks.dispose })),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));

const configured: VideoEncoderConfig[] = [];
const createdFrames: { readonly width: number; readonly height: number; readonly timestamp: number }[] = [];
let chunkBytes = 4;
let closeCount = 0;
let copiedChunks = 0;
class TestVideoFrame {
  readonly timestamp: number;
  constructor(canvas: HTMLCanvasElement, init: VideoFrameInit) {
    if (typeof init.timestamp !== "number") throw new Error("명시적 프레임 시각이 필요해요.");
    this.timestamp = init.timestamp;
    createdFrames.push({ width: canvas.width, height: canvas.height, timestamp: init.timestamp });
  }
  close(): void { /* 이 fixture는 실제 GPU 프레임을 할당하지 않는다. */ }
}
class TestVideoEncoder {
  encodeQueueSize = 0;
  constructor(private readonly handlers: VideoEncoderInit) {}
  static isConfigSupported(config: VideoEncoderConfig): Promise<VideoEncoderSupport> { return mocks.support(config); }
  configure(config: VideoEncoderConfig): void { configured.push(config); }
  encode(frame: TestVideoFrame, options?: VideoEncoderEncodeOptions): void {
    this.handlers.output({
      type: options?.keyFrame ? "key" : "delta", timestamp: frame.timestamp, duration: null, byteLength: chunkBytes,
      copyTo(destination: AllowSharedBufferSource) {
        copiedChunks += 1;
        const bytes = ArrayBuffer.isView(destination) ? new Uint8Array(destination.buffer, destination.byteOffset, destination.byteLength) : new Uint8Array(destination);
        bytes.fill(1);
      },
    }, {});
  }
  async flush(): Promise<void> { await Promise.resolve(); }
  close(): void { closeCount += 1; }
}
const PRESETS: readonly [GeneratedVideoOutputSettings, number, number][] = [
  [{ mode: "preset", aspectRatio: "16:9", resolution: "720p" }, 1280, 720],
  [{ mode: "preset", aspectRatio: "9:16", resolution: "720p" }, 720, 1280],
  [{ mode: "preset", aspectRatio: "1:1", resolution: "720p" }, 720, 720],
  [{ mode: "preset", aspectRatio: "16:9", resolution: "1080p" }, 1920, 1080],
  [{ mode: "preset", aspectRatio: "9:16", resolution: "1080p" }, 1080, 1920],
  [{ mode: "preset", aspectRatio: "1:1", resolution: "1080p" }, 1080, 1080],
];
function clip(id = "source"): EditableGeneratedClip {
  return { id, name: `${id}.webm`, blob: new Blob([Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, 2, 3)], { type: "video/webm" }), caption: "",
    source: { durationSec: 1, width: 320, height: 180, mimeType: "video/webm" }, edit: defaultGeneratedVideoEdit(1) };
}
async function digest(blob: Blob): Promise<string> { return createHash("sha256").update(new Uint8Array(await blob.arrayBuffer())).digest("hex"); }
beforeEach(() => {
  configured.length = 0; createdFrames.length = 0; chunkBytes = 4; closeCount = 0; copiedChunks = 0;
  mocks.support.mockReset().mockImplementation(async (config) => ({ supported: true, config }));
  mocks.probe.mockReset().mockResolvedValue(clip().source);
  mocks.render.mockReset().mockImplementation(async (timeSec) => ({ timeSec, layers: [], clipCaption: "", timedCaption: "" }));
  mocks.dispose.mockReset(); vi.mocked(createGeneratedVideoCompositionRenderer).mockClear();
  vi.stubGlobal("VideoEncoder", TestVideoEncoder); vi.stubGlobal("VideoFrame", TestVideoFrame);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("선택한 영상 출력 크기의 실제 오케스트레이션 경계", () => {
  it.each(PRESETS)("%j의 정확한 %d×%d 지원과 프레임을 확인하고 원본 SHA를 보존한다", async (outputSettings, width, height) => {
    const original = clip(); const before = await digest(original.blob);
    const blob = await exportGeneratedClips([original], new AbortController().signal, () => undefined, { outputSettings });
    expect(mocks.support).toHaveBeenCalled();
    expect(mocks.support.mock.calls.every(([config]) => config.width === width && config.height === height && config.framerate === 24)).toBe(true);
    expect(configured[0]).toMatchObject({ width, height, framerate: 24 });
    expect(createdFrames).toHaveLength(24); expect(createdFrames.every((frame) => frame.width === width && frame.height === height)).toBe(true);
    expect(vi.mocked(createGeneratedVideoCompositionRenderer).mock.calls[0]?.[1].outputSettings).toEqual(outputSettings);
    expect(new Uint8Array(await blob.arrayBuffer()).slice(0, 4)).toEqual(Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3));
    expect(await digest(original.blob)).toBe(before); expect(closeCount).toBe(1); expect(mocks.dispose).toHaveBeenCalledOnce();
  });

  it("설정을 생략한 기존 호출은 832×480을 그대로 출력한다", async () => {
    await exportGeneratedClips([clip()], new AbortController().signal, () => undefined);
    expect(configured[0]).toMatchObject({ width: 832, height: 480, bitrate: 6_000_000 });
  });

  it("미지원 1080p는 원본 해독·할당 전에 실패하고 720p로 자동 변경하지 않는다", async () => {
    mocks.support.mockImplementation(async (config) => ({ supported: false, config }));
    await expect(exportGeneratedClips([clip()], new AbortController().signal, () => undefined, { outputSettings: { mode: "preset", aspectRatio: "9:16", resolution: "1080p" } })).rejects.toThrow("지원하지 않아요");
    expect(mocks.support.mock.calls.every(([config]) => config.width === 1080 && config.height === 1920)).toBe(true);
    expect(mocks.probe).not.toHaveBeenCalled(); expect(createdFrames).toEqual([]); expect(configured).toEqual([]);
  });

  it("지원 검사 대기 중 취소하면 늦은 지원 응답으로 출력하지 않는다", async () => {
    const pending = Promise.withResolvers<VideoEncoderSupport>(); mocks.support.mockReturnValue(pending.promise);
    const controller = new AbortController(); const task = exportGeneratedClips([clip()], controller.signal, () => undefined);
    const rejected = expect(task).rejects.toMatchObject({ name: "AbortError" }); controller.abort();
    pending.resolve({ supported: true, config: { codec: "vp8", width: 832, height: 480 } }); await rejected;
    expect(mocks.probe).not.toHaveBeenCalled(); expect(createdFrames).toEqual([]);
  });

  it("프레임 대기 중 취소한 1080p 작업은 늦은 프레임과 완성 Blob을 반환하지 않는다", async () => {
    const pending = Promise.withResolvers<GeneratedVideoCompositionFrame>(); mocks.render.mockReturnValueOnce(pending.promise);
    const controller = new AbortController(); const task = exportGeneratedClips([clip()], controller.signal, () => undefined, { outputSettings: { mode: "preset", aspectRatio: "16:9", resolution: "1080p" } });
    const rejected = expect(task).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(mocks.render).toHaveBeenCalledOnce()); controller.abort();
    pending.resolve({ timeSec: 0, layers: [], clipCaption: "", timedCaption: "" }); await rejected;
    expect(createdFrames).toEqual([]); expect(copiedChunks).toBe(0); expect(closeCount).toBe(1); expect(mocks.dispose).toHaveBeenCalledOnce();
  });

  it("파일 한도를 넘는 encoder chunk는 복사하지 않고 오류·정리를 전파한다", async () => {
    chunkBytes = 256 * 1024 * 1024;
    const original = clip(); const before = await digest(original.blob);
    await expect(exportGeneratedClips([original], new AbortController().signal, () => undefined)).rejects.toThrow("256MiB");
    expect(copiedChunks).toBe(0); expect(closeCount).toBe(1); expect(mocks.dispose).toHaveBeenCalledOnce(); expect(await digest(original.blob)).toBe(before);
  });

  it("파일 한도 이내의 chunk도 원본·mux 복사 메모리가 1GiB를 넘으면 복사 전에 중단한다", async () => {
    const sources = Array.from({ length: 8 }, (_, index) => clip(`source-${index}`));
    // 큰 파일을 실제 할당하지 않고 입력 크기 경계를 주입한다. 해독기는 위 fixture로 명시했다.
    for (const source of sources) Object.defineProperty(source.blob, "size", { value: 64 * 1024 * 1024 });
    chunkBytes = 160 * 1024 * 1024;
    await expect(exportGeneratedClips(sources, new AbortController().signal, () => undefined, { outputSettings: { mode: "preset", aspectRatio: "16:9", resolution: "1080p" } })).rejects.toThrow("1GiB");
    expect(copiedChunks).toBe(0); expect(closeCount).toBe(1); expect(mocks.dispose).toHaveBeenCalledOnce();
  });
});
