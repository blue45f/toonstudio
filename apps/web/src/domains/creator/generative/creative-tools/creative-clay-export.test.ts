// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebCodecsVideoExportDeps } from "../../export/studio-webcodecs-video-export";
import { CLAY_SIZE, exportClayRotation, planClayRotation } from "./creative-clay-export";

const mocks = vi.hoisted(() => ({
  probe: vi.fn<() => Promise<{ width: number; height: number; durationSec: number }>>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_: string, ko: string) => ko }));
vi.mock("../generated-video-media", () => ({ probeGeneratedVideo: mocks.probe, generatedVideoDelay: () => Promise.resolve() }));

let closedFrames = 0;
let closedEncoders = 0;
let dropLast = false;
let neverFlush = false;
class Frame {
  constructor(readonly canvas: HTMLCanvasElement, readonly init: VideoFrameInit) {}
  close() { closedFrames += 1; }
}
class Encoder {
  static async isConfigSupported() { return { supported: true }; }
  readonly encodeQueueSize = 0;
  state = "unconfigured";
  constructor(readonly handlers: Parameters<WebCodecsVideoExportDeps["createEncoder"]>[0]) {}
  configure() { this.state = "configured"; }
  encode(frame: Frame, options: { keyFrame: boolean }) {
    const timestamp = frame.init.timestamp;
    if (timestamp === undefined) throw new Error("프레임 시각 누락");
    if (dropLast && timestamp >= 2_950_000) return;
    this.handlers.output({
      type: options.keyFrame ? "key" : "delta", timestamp, duration: null, byteLength: 8,
      copyTo: (target) => {
        if (target instanceof Uint8Array) target.fill(42);
      },
    });
  }
  async flush() {
    if (neverFlush) await new Promise<void>(() => undefined);
  }
  close() {
    if (this.state !== "closed") closedEncoders += 1;
    this.state = "closed";
  }
}
beforeEach(() => {
  vi.stubGlobal("VideoEncoder", Encoder);
  vi.stubGlobal("VideoFrame", Frame);
  closedFrames = 0;
  closedEncoders = 0;
  dropLast = false;
  neverFlush = false;
  mocks.probe.mockReset().mockResolvedValue({ width: CLAY_SIZE, height: CLAY_SIZE, durationSec: 3 });
});
afterEach(() => { vi.unstubAllGlobals(); });
const surface = () => document.createElement("canvas");

describe("회전 영상 내보내기", () => {
  it.each([3, 5, 8])("%i초 타임라인의 마지막 프레임과 다음 시작점이 한 프레임 간격이다", (seconds) => {
    const { angles, timeline } = planClayRotation(seconds);
    expect(timeline.durationUs).toBe(seconds * 1_000_000);
    expect(angles.length).toBe(seconds * 24);
    expect(angles[0]).toBe(0);
    expect(angles.at(-1)).toBeCloseTo(360 - 360 / angles.length);
  });

  it("시간 제한 밖의 계획은 인코더를 만들지 않는다", () => {
    for (const value of [-1, 0, 100, NaN]) expect(() => planClayRotation(value)).toThrow();
  });

  it("실제 WebM muxer에 72개 프레임을 전달하고 크기와 길이를 대조한 결과만 내보낸다", async () => {
    const frames: number[] = [];
    const result = await exportClayRotation((angle) => { frames.push(angle); return surface(); }, 3, new AbortController().signal, vi.fn());
    expect(result.kind).toBe("video");
    expect(result.blob.type).toBe("video/webm");
    expect(result.blob.size).toBeGreaterThan(8 * 72);
    expect(mocks.probe).toHaveBeenCalledOnce();
    expect(frames).toHaveLength(72);
    expect(frames.at(-1)).toBe(355);
    expect(closedFrames).toBe(72);
    expect(closedEncoders).toBe(1);
  });

  it("프레임이 누락된 WebM은 내보내지 않는다", async () => {
    dropLast = true;
    await expect(exportClayRotation(surface, 3, new AbortController().signal, vi.fn())).rejects.toThrow();
    expect(mocks.probe).not.toHaveBeenCalled();
    expect(closedFrames).toBe(72);
    expect(closedEncoders).toBe(1);
  });

  it("실제 재생 길이가 다르면 제작 결과에 전달하지 않는다", async () => {
    mocks.probe.mockResolvedValue({ width: CLAY_SIZE, height: CLAY_SIZE, durationSec: 3.5 });
    await expect(exportClayRotation(surface, 3, new AbortController().signal, vi.fn())).rejects.toThrow(/크기나 길이/u);
  });

  it("실행 중 취소하면 새 프레임을 만들지 않고 인코더를 닫는다", async () => {
    const controller = new AbortController();
    const draw = vi.fn(surface);
    await expect(exportClayRotation(draw, 3, controller.signal, () => controller.abort())).rejects.toThrow();
    expect(draw).toHaveBeenCalledOnce();
    expect(closedFrames).toBe(1);
    expect(closedEncoders).toBe(1);
    expect(mocks.probe).not.toHaveBeenCalled();
  });

  it("인코더 flush가 응답하지 않아도 취소할 수 있다", async () => {
    neverFlush = true;
    const controller = new AbortController();
    const job = exportClayRotation(surface, 3, controller.signal, (progress) => {
      if (progress === 0.95) queueMicrotask(() => controller.abort());
    });
    await expect(job).rejects.toMatchObject({ name: "AbortError" });
    expect(closedEncoders).toBe(1);
    expect(mocks.probe).not.toHaveBeenCalled();
  });
});
