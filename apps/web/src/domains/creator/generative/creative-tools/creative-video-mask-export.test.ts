// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebCodecsVideoExportDeps } from "../../export/studio-webcodecs-video-export";
import { createCreativeVideoMask } from "./creative-video-mask-export";
import type { CreativeReference } from "./creative-provider-schema";

const mocks = vi.hoisted(() => ({
  decode: vi.fn<(source: CreativeReference, signal?: AbortSignal) => Promise<HTMLImageElement>>(),
  read: vi.fn<(file: File, role: CreativeReference["role"], signal?: AbortSignal) => Promise<CreativeReference>>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_scope: string, ko: string) => ko }));
vi.mock("./creative-input", async (original) => ({ ...await original<typeof import("./creative-input")>(), decodeCreativeImage: mocks.decode, readCreativeReference: mocks.read }));
const source: CreativeReference = Object.freeze({ id: "source", name: "original.mp4", kind: "video", role: "source", dataUrl: "data:video/mp4;base64,AAAAAGZ0eXBpc29t", width: 4, height: 2, durationSec: 0.125 });
const area: CreativeReference = { id: "area", name: "area.png", kind: "image", role: "mask", dataUrl: "data:image/png;base64,iVBORw==", width: 4, height: 2 };
const output: CreativeReference = { ...source, id: "mask", role: "reference", name: "original-mask.webm", dataUrl: "data:video/webm;base64,GkXfo3dlYm0=" };
const range = { startSec: 0.03, endSec: 0.07 };
const configs: VideoEncoderConfig[] = [];
const frames: TestFrame[] = [];
let inputPixels: Uint8ClampedArray;
let flushWork: () => Promise<void>;
let duplicate = false; let chunkBytes = 8;
const encoders: TestEncoder[] = [];
function contextFixture() {
  const context = {
    selected: false, fillStyle: "", fillRect: vi.fn(() => { context.selected = false; }),
    drawImage: vi.fn((_image: CanvasImageSource, _x: number, _y: number) => { context.selected = true; }),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(inputPixels), width: 4, height: 2 })), putImageData: vi.fn(),
  };
  return context;
}
const contexts = new Map<HTMLCanvasElement, ReturnType<typeof contextFixture>>();
class TestFrame {
  readonly timestamp: number; readonly duration: number; readonly selected: boolean; readonly close = vi.fn();
  constructor(canvas: HTMLCanvasElement, init: VideoFrameInit) {
    if (init.timestamp === undefined) throw new Error("프레임 시간이 필요해요.");
    this.timestamp = init.timestamp; this.duration = init.duration ?? 0; this.selected = contexts.get(canvas)?.selected ?? false; frames.push(this);
  }
}
class TestEncoder {
  static async isConfigSupported() { return { supported: true }; }
  state: "unconfigured" | "configured" | "closed" = "unconfigured";
  readonly encodeQueueSize = 0;
  constructor(readonly handlers: Parameters<WebCodecsVideoExportDeps["createEncoder"]>[0]) { encoders.push(this); }
  configure(config: VideoEncoderConfig) { configs.push(config); this.state = "configured"; }
  encode(frame: TestFrame, options?: { keyFrame?: boolean }) {
    const chunk = { type: options?.keyFrame ? "key" as const : "delta" as const, timestamp: frame.timestamp, duration: null, byteLength: chunkBytes,
      copyTo: (destination: AllowSharedBufferSource) => {
        const bytes = ArrayBuffer.isView(destination) ? new Uint8Array(destination.buffer, destination.byteOffset, destination.byteLength) : new Uint8Array(destination);
        bytes.fill(frame.selected ? 255 : 0);
      } };
    this.handlers.output(chunk); if (duplicate) this.handlers.output(chunk);
  }
  flush() { return flushWork(); }
  close() { this.state = "closed"; }
}
function decodedImage(width = 4, height = 2): HTMLImageElement {
  const image = document.createElement("img"); image.src = "blob:mask";
  Object.defineProperties(image, { naturalWidth: { value: width }, naturalHeight: { value: height } }); return image;
}
function bytesOf(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onerror = () => reject(new Error("파일 읽기 실패")); reader.onload = () => {
      if (!(reader.result instanceof ArrayBuffer)) { reject(new Error("바이트가 필요해요.")); return; }
      resolve(new Uint8Array(reader.result));
    }; reader.readAsArrayBuffer(file);
  });
}
function webmElements(bytes: Uint8Array): Array<{ id: number; data: Uint8Array }> {
  const elements: Array<{ id: number; data: Uint8Array }> = [];
  for (let offset = 0; offset < bytes.length;) {
    const read = (keepMarker: boolean) => {
      const first = bytes[offset]; if (!first) throw new Error("잘못된 EBML 헤더예요.");
      let width = 1; let marker = 128;
      while ((first & marker) === 0 && marker > 1) { width += 1; marker >>= 1; }
      let value = keepMarker ? first : first & (marker - 1); offset += 1;
      for (let index = 1; index < width; index += 1) { const next = bytes[offset++]; if (next === undefined) throw new Error("잘린 EBML 헤더예요."); value = value * 256 + next; }
      return value;
    };
    const id = read(true); const size = read(false);
    if (offset + size > bytes.length) throw new Error("잘린 EBML 데이터예요.");
    elements.push({ id, data: bytes.subarray(offset, offset + size) }); offset += size;
  }
  return elements;
}
const webmUint = (bytes: Uint8Array) => bytes.reduce((value, byte) => value * 256 + byte, 0);
beforeEach(() => {
  configs.length = 0; frames.length = 0; encoders.length = 0; contexts.clear(); duplicate = false; chunkBytes = 8; flushWork = async () => undefined;
  inputPixels = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 127, 127, 127, 255, 128, 128, 128, 255, 0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255]);
  mocks.decode.mockReset().mockResolvedValue(decodedImage()); mocks.read.mockReset().mockResolvedValue(output);
  vi.stubGlobal("VideoEncoder", TestEncoder); vi.stubGlobal("VideoFrame", TestFrame);
  const canvas2dPrototype: { getContext(contextId: "2d"): CanvasRenderingContext2D | null } = HTMLCanvasElement.prototype;
  vi.spyOn(canvas2dPrototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    const context = contextFixture(); contexts.set(this, context);
    // 캔버스·코덱만 대역으로 두고 기존 WebM muxer·취소·타임스탬프 경로는 실제로 실행한다.
    return context as unknown as CanvasRenderingContext2D;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("기존 영상 인코더로 만드는 로컬 흑백 마스크", () => {
  it("흰 영역을 위치 사이에서 원본 픽셀 단위로 옮기고 구간 밖 프레임은 전부 검게 둔다", async () => {
    inputPixels.fill(0);
    for (let index = 3; index < inputPixels.length; index += 4) inputPixels[index] = 255;
    inputPixels.fill(255, 0, 4);
    const positions = [{ timeUs: 30_000, x: 0, y: 0 }, { timeUs: 53_334, x: 2, y: 1 }];
    await createCreativeVideoMask(source, area, { ...range, positions }, new AbortController().signal);
    const outputContext = [...contexts.values()].find((value) => value.fillRect.mock.calls.length);
    expect(outputContext?.drawImage.mock.calls.map(([, x, y]) => [x, y])).toEqual([[0, 0], [1, 1], [2, 1]]);
    expect(frames.map(({ timestamp, selected }) => [timestamp, selected])).toEqual([
      [0, false], [30_000, true], [41_667, true], [53_334, true], [70_000, false], [83_333, false],
    ]);
  });
  it("실제 흰 영역의 한 픽셀이라도 원본 밖으로 잘리면 접수용 파일을 만들지 않는다", async () => {
    await expect(createCreativeVideoMask(source, area, {
      ...range, positions: [{ timeUs: 30_000, x: 1, y: 0 }],
    }, new AbortController().signal)).rejects.toThrow("화면 밖");
    expect(encoders).toHaveLength(0); expect(mocks.read).not.toHaveBeenCalled();
  });
  it("선택 구간에만 마스크를 그려 원본 크기의 무음 WebM을 만들고 실제 메타데이터 검사 후 반환한다", async () => {
    const progress = vi.fn(); const result = await createCreativeVideoMask(source, area, range, new AbortController().signal, progress);
    expect(result).toEqual({ ...output, role: "mask" });
    expect(configs[0]).toMatchObject({ width: 4, height: 2, framerate: 24 });
    expect(frames.map((frame) => [frame.timestamp, frame.duration, frame.selected])).toEqual([[0, 30000, false], [30000, 11667, true], [41667, 28333, true], [70000, 13333, false], [83333, 41667, false]]);
    expect(frames.every((frame) => frame.close.mock.calls.length === 1)).toBe(true);
    expect(encoders.every((encoder) => encoder.state === "closed")).toBe(true);
    const file = mocks.read.mock.calls[0]?.[0]; if (!file) throw new Error("실제 출력 파일이 필요해요.");
    expect(file.type).toBe("video/webm"); expect(file.name).toBe("original-mask.webm");
    expect([...await bytesOf(file)].slice(0, 4)).toEqual([26, 69, 223, 163]);
    const maskContext = [...contexts.values()].find((context) => context.putImageData.mock.calls.length > 0);
    const imageData = maskContext?.putImageData.mock.calls[0]?.[0];
    expect(imageData).toMatchObject({ data: new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255]) });
    expect(progress).toHaveBeenLastCalledWith(1); expect([...contexts.keys()].every((canvas) => canvas.width === 0 && canvas.height === 0)).toBe(true);
    expect(source).toMatchObject({ name: "original.mp4", durationSec: 0.125, dataUrl: "data:video/mp4;base64,AAAAAGZ0eXBpc29t" });
  });
  it("실제 WebM 바이트의 1µs 시간 경계와 키프레임이 선택 구간을 반올림해 넓히지 않는다", async () => {
    const precise = { startSec: 0.030049, endSec: 0.070051 };
    await createCreativeVideoMask(source, area, precise, new AbortController().signal);
    const file = mocks.read.mock.calls[0]?.[0]; if (!file) throw new Error("출력 파일이 필요해요.");
    const segment = webmElements(await bytesOf(file)).find((entry) => entry.id === 0x18538067);
    if (!segment) throw new Error("WebM 세그먼트가 필요해요.");
    const entries = webmElements(segment.data); const info = entries.find((entry) => entry.id === 0x1549a966);
    if (!info) throw new Error("WebM 시간 정보가 필요해요.");
    const timing = webmElements(info.data); const scale = timing.find((entry) => entry.id === 0x2ad7b1);
    const duration = timing.find((entry) => entry.id === 0x4489);
    if (!scale || !duration) throw new Error("WebM 시간 단위와 길이가 필요해요.");
    expect(webmUint(scale.data)).toBe(1000);
    expect(new DataView(duration.data.buffer, duration.data.byteOffset, duration.data.byteLength).getFloat64(0, false)).toBe(125000);
    const encoded = entries.filter((entry) => entry.id === 0x1f43b675).flatMap((entry) => {
      const cluster = webmElements(entry.data); const timestamp = cluster.find((child) => child.id === 0xe7);
      if (!timestamp) throw new Error("클러스터 시작 시간이 필요해요.");
      return cluster.filter((child) => child.id === 0xa3).map((block) => ({
        timestampUs: webmUint(timestamp.data) + new DataView(block.data.buffer, block.data.byteOffset, block.data.byteLength).getInt16(1, false),
        keyFrame: ((block.data[3] ?? 0) & 128) !== 0, selected: block.data[4] === 255,
      }));
    });
    expect(encoded.map((frame) => frame.timestampUs)).toEqual([0, 30049, 41667, 70051, 83333]);
    expect(encoded.every((frame) => frame.keyFrame)).toBe(true);
    encoded.forEach((frame, index) => {
      if (!frame.selected) return;
      expect(frame.timestampUs / 1_000_000).toBeGreaterThanOrEqual(precise.startSec);
      expect((encoded[index + 1]?.timestampUs ?? 125000) / 1_000_000).toBeLessThanOrEqual(precise.endSec);
    });
  });
  it("코덱 미지원은 외부 마스크 대안을 알리고 유사한 성공 파일을 반환하지 않는다", async () => {
    vi.stubGlobal("VideoEncoder", undefined);
    await expect(createCreativeVideoMask(source, area, range, new AbortController().signal)).rejects.toThrow("외부 MP4·WebM");
    expect(mocks.decode).not.toHaveBeenCalled(); expect(mocks.read).not.toHaveBeenCalled();
  });
  it.each([[0, 255, 0, 255], [255, 255, 255, 0]])("컬러 또는 투명 픽셀 %j을 원본 마스크로 오인하지 않는다", async (...pixel) => {
    inputPixels.set(pixel, 0);
    await expect(createCreativeVideoMask(source, area, range, new AbortController().signal)).rejects.toThrow("불투명 흑백");
    expect(encoders).toHaveLength(0); expect(mocks.read).not.toHaveBeenCalled();
  });
  it("실제 이미지 크기가 다르거나 흰 영역이 없으면 파일을 만들지 않는다", async () => {
    mocks.decode.mockResolvedValueOnce(decodedImage(8, 4));
    await expect(createCreativeVideoMask(source, area, range, new AbortController().signal)).rejects.toThrow("실제 크기");
    inputPixels.fill(0); for (let index = 3; index < inputPixels.length; index += 4) inputPixels[index] = 255;
    await expect(createCreativeVideoMask(source, area, range, new AbortController().signal)).rejects.toThrow("한 곳 이상");
    expect(mocks.read).not.toHaveBeenCalled();
  });
  it.each([{ width: 8 }, { durationSec: 0.3 }, { kind: "image" as const }])("실제 출력 메타데이터 %j가 원본과 다르면 입력 연결을 거절한다", async (change) => {
    mocks.read.mockResolvedValue({ ...output, ...change });
    await expect(createCreativeVideoMask(source, area, range, new AbortController().signal)).rejects.toThrow("실제 크기나 길이");
  });
  it("프레임 중복이나 출력 용량 초과를 중단하고 인코더와 캔버스를 정리한다", async () => {
    duplicate = true;
    await expect(createCreativeVideoMask(source, area, range, new AbortController().signal)).rejects.toThrow("시간이나 출력 용량");
    duplicate = false; chunkBytes = 8 * 1024 * 1024 + 1;
    await expect(createCreativeVideoMask(source, area, range, new AbortController().signal)).rejects.toThrow("시간이나 출력 용량");
    expect(mocks.read).not.toHaveBeenCalled(); expect(encoders.every((encoder) => encoder.state === "closed")).toBe(true);
  });
  it("flush가 끝나지 않아도 사용자가 취소하면 즉시 거절하고 늦은 결과를 연결하지 않는다", async () => {
    let release: () => void = () => undefined; let flushing: () => void = () => undefined;
    const entered = new Promise<void>((resolve) => { flushing = resolve; });
    const pending = new Promise<void>((resolve) => { release = resolve; }); flushWork = () => { flushing(); return pending; };
    const controller = new AbortController(); const done = createCreativeVideoMask(source, area, range, controller.signal);
    await entered; controller.abort(); await expect(done).rejects.toMatchObject({ name: "AbortError" });
    expect(encoders.every((encoder) => encoder.state === "closed")).toBe(true); expect(mocks.read).not.toHaveBeenCalled(); release();
  });
});
