// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioFilterGalleryPreview } from "./StudioFilterGalleryPreview";
import { StudioFilterGalleryWorkerRequiredError } from "./studio-filter-gallery-engine";

import type { StudioFilterGalleryPreviewProps } from "./StudioFilterGalleryPreview";
import type { StudioImageFilterWorkerClientResult } from "../../workspace/image-filter-worker-client";
import type { StudioImageFilterWorkerRunRequest } from "../../workspace/image-filter-worker-protocol";

import { FALLBACK_CHAIN, resolveTranslationForDisplay } from "@/shared/lib/i18n";

const client = vi.hoisted(() => ({
  create: vi.fn(),
  run: vi.fn<(request: StudioImageFilterWorkerRunRequest) => Promise<StudioImageFilterWorkerClientResult>>(),
  dispose: vi.fn(),
}));
vi.mock("../../workspace/image-filter-worker-client", () => ({ createStudioImageFilterResidentWorkerSession: client.create }));

const SOURCE = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255]);
const SOURCE_URL = "data:image/png;base64,source";
const MASK_URL = "data:image/png;base64,mask";
const SURFACE_ID = "filter-mask:v1:11111111-1111-4111-8111-111111111111";
const images: ControlledImage[] = [];
let painted = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>();
/** 칠한 ImageData 의 버퍼(복사 없이 칠하는지 본다). */
let paintedBuffers = new WeakMap<HTMLCanvasElement, ArrayBufferLike>();
const writes: HTMLCanvasElement[] = [];
/** 원본 스냅샷의 getImageData 가 던질 오류(출처 제한·할당 실패 흉내). */
let snapshotError: Error | null = null;

class ControlledImage {
  onload: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  src = "";
  width = 0;
  height = 0;
  naturalWidth = 0;
  naturalHeight = 0;
  pixels: Uint8ClampedArray = new Uint8ClampedArray();

  constructor() { images.push(this); }

  complete(data: Uint8ClampedArray, width: number, height: number): void {
    this.pixels = data;
    this.width = this.naturalWidth = width;
    this.height = this.naturalHeight = height;
    this.onload?.(new Event("load"));
  }
}

function contextFor(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  let pixels: Uint8ClampedArray = new Uint8ClampedArray();
  let sx = 1, sy = 1;
  const context = {
    canvas,
    save: vi.fn(), restore: vi.fn(() => { sx = 1; sy = 1; }), translate: vi.fn(),
    scale: vi.fn((x: number, y: number) => { sx *= x; sy *= y; }),
    drawImage: vi.fn((image: CanvasImageSource) => {
      if (!(image instanceof ControlledImage)) throw new Error("시험용 이미지가 필요합니다.");
      pixels = new Uint8ClampedArray(canvas.width * canvas.height * 4);
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          const px = Math.floor((x / canvas.width) * image.width), py = Math.floor((y / canvas.height) * image.height);
          const from = ((sy < 0 ? image.height - 1 - py : py) * image.width + (sx < 0 ? image.width - 1 - px : px)) * 4;
          pixels.set(image.pixels.subarray(from, from + 4), (y * canvas.width + x) * 4);
        }
      }
    }),
    getImageData: vi.fn(() => {
      if (snapshotError) throw snapshotError;
      return new ImageData(pixels.slice(), canvas.width, canvas.height);
    }),
    putImageData: vi.fn((image: ImageData) => {
      painted.set(canvas, image.data.slice());
      paintedBuffers.set(canvas, image.data.buffer);
      writes.push(canvas);
    }),
  };
  // jsdom의 픽셀 API 경계만 대체한다. 제품 마스크 커널과 scheduler는 실제 구현을 쓴다.
  return context as unknown as CanvasRenderingContext2D;
}

function props(overrides: Partial<StudioFilterGalleryPreviewProps> = {}): StudioFilterGalleryPreviewProps {
  return {
    src: SOURCE_URL, plan: { kind: "ready", width: 2, height: 2, stackSkipped: false },
    flipped: false, flippedY: false, fields: { invert: true }, ...overrides,
  };
}

function complete(url: string, pixels: Uint8ClampedArray, width: number, height: number): void {
  const image = [...images].reverse().find((candidate) => candidate.src === url);
  if (!image) throw new Error(`불러오는 이미지가 없습니다: ${url}`);
  act(() => image.complete(pixels, width, height));
}

function maskPixels(gray: number): Uint8ClampedArray { return new Uint8ClampedArray([gray, gray, gray, 255]); }

function resultPixels(width = 2, height = 2): StudioImageFilterWorkerClientResult {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < data.length; offset += 4) data.set([200, 180, 160, 255], offset);
  return { execution: "worker", imageData: { width, height, data } };
}

function visibleResult(): Uint8ClampedArray {
  const canvas = screen.getByRole("img", { name: "효과를 적용한 결과" });
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("결과 canvas가 필요합니다.");
  const pixels = painted.get(canvas);
  if (!pixels) throw new Error("결과 픽셀이 없습니다.");
  return pixels;
}

async function calculate(): Promise<void> {
  await act(async () => { await vi.advanceTimersByTimeAsync(121); });
}

function pendingResult() {
  let resolve: (result: StudioImageFilterWorkerClientResult) => void = () => { throw new Error("미초기화 요청"); };
  const promise = new Promise<StudioImageFilterWorkerClientResult>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(async () => {
  vi.useFakeTimers();
  images.length = writes.length = 0;
  painted = new WeakMap();
  paintedBuffers = new WeakMap();
  snapshotError = null;
  client.create.mockReset(); client.run.mockReset(); client.dispose.mockReset();
  client.create.mockReturnValue({ run: client.run, dispose: client.dispose });
  client.run.mockImplementation(async ({ imageData }) => resultPixels(imageData.width, imageData.height));
  vi.stubGlobal("Image", ControlledImage);
  vi.stubGlobal("ImageData", class {
    readonly colorSpace = "srgb";
    constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
  });
  vi.stubGlobal("Worker", class {});
  const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  const canvas2dPrototype: { getContext(contextId: "2d"): CanvasRenderingContext2D | null } = HTMLCanvasElement.prototype;
  vi.spyOn(canvas2dPrototype, "getContext").mockImplementation(function (this: HTMLCanvasElement, contextId: string) {
    if (contextId !== "2d") return null;
    let context = contexts.get(this);
    if (!context) { context = contextFor(this); contexts.set(this, context); }
    return context;
  });
  await import("../../workspace/image-filter-worker-client");
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("내부 미리보기의 실제 마스크 합성", () => {
  it.each([0, 128, 255])("1px 마스크 %i를 문서 크기로 샘플해 원본과 Worker 결과를 합성한다", async (gray) => {
    render(<StudioFilterGalleryPreview {...props({ filterMask: { type: "image", filterMaskSrc: MASK_URL } })} />);
    complete(SOURCE_URL, SOURCE, 2, 2);
    await calculate();
    expect(client.run).not.toHaveBeenCalled();
    expect(screen.queryByRole("img", { name: "효과를 적용한 결과" })).toBeNull();
    complete(MASK_URL, maskPixels(gray), 1, 1);
    await calculate();
    const expected = gray === 0 ? SOURCE : gray === 255 ? resultPixels().imageData.data : new Uint8ClampedArray([
      105, 100, 95, 255, 120, 115, 110, 255, 135, 130, 125, 255, 150, 145, 140, 255,
    ]);
    expect(visibleResult()).toEqual(expected);
    expect(client.run.mock.calls[0]?.[0].imageData.data).toEqual(SOURCE);
  });

  it("원본의 양방향 flip과 서로 다른 해상도의 마스크를 같은 콘텐츠 좌표로 뒤집는다", async () => {
    render(<StudioFilterGalleryPreview {...props({ flipped: true, flippedY: true, filterMask: { type: "image", filterMaskSrc: MASK_URL } })} />);
    complete(SOURCE_URL, SOURCE, 2, 2);
    complete(MASK_URL, new Uint8ClampedArray([...maskPixels(255), ...maskPixels(0)]), 1, 2);
    await calculate();
    expect(visibleResult()).toEqual(new Uint8ClampedArray([
      100, 110, 120, 255, 70, 80, 90, 255, 200, 180, 160, 255, 200, 180, 160, 255,
    ]));
  });

  it("알파를 바꾼 Worker 결과도 기존 premultiplied 마스크 합성으로 표시한다", async () => {
    const original = new Uint8ClampedArray(16), filtered = new Uint8ClampedArray(16), expected = new Uint8ClampedArray(16);
    for (let offset = 0; offset < 16; offset += 4) {
      original.set([128, 128, 128, 255], offset);
      filtered.set([0, 0, 0, 127], offset);
      expected.set([85, 85, 85, 191], offset);
    }
    client.run.mockResolvedValueOnce({ execution: "worker", imageData: { width: 2, height: 2, data: filtered } });
    render(<StudioFilterGalleryPreview {...props({ filterMask: { type: "image", filterMaskSrc: MASK_URL } })} />);
    complete(SOURCE_URL, original, 2, 2); complete(MASK_URL, maskPixels(128), 1, 1);
    await calculate();
    expect(visibleResult()).toEqual(expected);
    expect(client.run.mock.calls[0]?.[0].imageData.data).toEqual(original);
  });

  it("좌우 flip은 마스크의 좌우도 뒤집는다", async () => {
    render(<StudioFilterGalleryPreview {...props({ flipped: true, filterMask: { type: "image", filterMaskSrc: MASK_URL } })} />);
    complete(SOURCE_URL, SOURCE, 2, 2);
    complete(MASK_URL, new Uint8ClampedArray([...maskPixels(255), ...maskPixels(0)]), 2, 1);
    await calculate();
    expect(visibleResult()).toEqual(new Uint8ClampedArray([
      40, 50, 60, 255, 200, 180, 160, 255, 100, 110, 120, 255, 200, 180, 160, 255,
    ]));
  });

  it("surface src가 준비될 때까지 무마스크 결과를 막고 비활성 마스크는 기존 전체 결과를 보인다", async () => {
    const image = props({ filterMask: { type: "image", filterMaskSurfaceId: SURFACE_ID } });
    const view = render(<StudioFilterGalleryPreview {...image} />);
    complete(SOURCE_URL, SOURCE, 2, 2);
    await calculate();
    expect(client.create).not.toHaveBeenCalled();
    expect(screen.queryByRole("img", { name: "효과를 적용한 결과" })).toBeNull();
    expect(screen.getByText("필터 마스크를 불러오는 중…")).toBeTruthy();
    view.rerender(<StudioFilterGalleryPreview {...image} filterMask={{ type: "image", filterMaskSurfaceId: SURFACE_ID, filterMaskSrc: MASK_URL }} />);
    complete(MASK_URL, maskPixels(0), 1, 1);
    await calculate();
    expect(visibleResult()).toEqual(SOURCE);
    view.rerender(<StudioFilterGalleryPreview {...image} filterMask={{ type: "image", filterMaskSurfaceId: SURFACE_ID, filterMaskEnabled: false }} />);
    await calculate();
    expect(visibleResult()).toEqual(resultPixels().imageData.data);
  });

  it("활성 필터가 없으면 캔버스처럼 아직 준비되지 않은 마스크도 요청하지 않는다", async () => {
    render(<StudioFilterGalleryPreview {...props({ fields: {}, filterMask: { type: "image", filterMaskSurfaceId: SURFACE_ID } })} />);
    complete(SOURCE_URL, SOURCE, 2, 2); await calculate();
    expect(client.run).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("필터 마스크를 불러오는 중…")).toBeNull();
  });

  it("마스크 decode 실패는 숨기지 않고 이전 무마스크 결과도 표시하지 않는다", async () => {
    render(<StudioFilterGalleryPreview {...props({ filterMask: { type: "image", filterMaskSrc: MASK_URL } })} />);
    complete(SOURCE_URL, SOURCE, 2, 2);
    const mask = images.find((image) => image.src === MASK_URL);
    if (!mask) throw new Error("마스크 요청이 필요합니다.");
    act(() => mask.onerror?.(new Event("error")));
    await calculate();
    expect(client.run).not.toHaveBeenCalled();
    expect(screen.queryByRole("img", { name: "효과를 적용한 결과" })).toBeNull();
    expect(screen.getByText(/필터 마스크를 읽지 못했어요/u)).toBeTruthy();
    expect(resolveTranslationForDisplay("en", "studio.filterGallery.preview.maskError", FALLBACK_CHAIN, "missing")).toBe("Could not read the filter mask. Check the canvas preview.");
  });

  it("마스크 교체 중 끝난 이전 Worker 결과를 버리고 새 마스크로만 확정한다", async () => {
    const pending = pendingResult();
    client.run.mockReturnValueOnce(pending.promise);
    const image = props({ filterMask: { type: "image", filterMaskSrc: MASK_URL } });
    const view = render(<StudioFilterGalleryPreview {...image} />);
    complete(SOURCE_URL, SOURCE, 2, 2); complete(MASK_URL, maskPixels(255), 1, 1);
    await calculate();
    expect(client.run).toHaveBeenCalledTimes(1);
    const previousWrites = writes.length;
    const nextMask = `${MASK_URL}-next`;
    view.rerender(<StudioFilterGalleryPreview {...image} filterMask={{ type: "image", filterMaskSrc: nextMask }} />);
    await act(async () => pending.resolve(resultPixels()));
    expect(writes).toHaveLength(previousWrites);
    expect(screen.queryByRole("img", { name: "효과를 적용한 결과" })).toBeNull();
    complete(nextMask, maskPixels(0), 1, 1);
    await calculate();
    expect(visibleResult()).toEqual(SOURCE);
  });

  it("교체 전 마스크의 늦은 decode가 새 마스크 준비 상태를 덮어쓰지 않는다", async () => {
    const image = props({ filterMask: { type: "image", filterMaskSrc: MASK_URL } });
    const view = render(<StudioFilterGalleryPreview {...image} />);
    complete(SOURCE_URL, SOURCE, 2, 2);
    const previousMask = images.find((candidate) => candidate.src === MASK_URL);
    if (!previousMask) throw new Error("이전 마스크 요청이 필요합니다.");
    const queuedOnLoad = previousMask.onload;
    const nextMask = `${MASK_URL}-next`;
    view.rerender(<StudioFilterGalleryPreview {...image} filterMask={{ type: "image", filterMaskSrc: nextMask }} />);
    act(() => { previousMask.complete(maskPixels(255), 1, 1); queuedOnLoad?.(new Event("load")); });
    await calculate();
    expect(client.run).not.toHaveBeenCalled();
    complete(nextMask, maskPixels(0), 1, 1);
    await calculate();
    expect(visibleResult()).toEqual(SOURCE);
  });

  it("원본 교체와 unmount 뒤의 오래된 완료도 결과를 쓰지 않는다", async () => {
    const pending = pendingResult();
    client.run.mockReturnValueOnce(pending.promise);
    const image = props();
    const view = render(<StudioFilterGalleryPreview {...image} />);
    complete(SOURCE_URL, SOURCE, 2, 2); await calculate();
    const previousWrites = writes.length;
    view.rerender(<StudioFilterGalleryPreview {...image} src={`${SOURCE_URL}-next`} />);
    await act(async () => pending.resolve(resultPixels()));
    expect(writes).toHaveLength(previousWrites);
    const queuedImage = images.at(-1);
    const queuedOnLoad = queuedImage?.onload;
    view.unmount();
    act(() => queuedOnLoad?.(new Event("load")));
    await calculate();
    expect(writes).toHaveLength(previousWrites);
    expect(client.dispose).toHaveBeenCalled();
  });

  it("Worker가 없을 때 같은 direct 오류 안내를 보이고 경량 direct 선택도 유지한다", async () => {
    vi.stubGlobal("Worker", undefined);
    client.run.mockRejectedValueOnce(new StudioFilterGalleryWorkerRequiredError());
    render(<StudioFilterGalleryPreview {...props()} />);
    complete(SOURCE_URL, SOURCE, 2, 2); await calculate();
    expect(client.create).toHaveBeenCalledWith({ executionMode: "direct" });
    expect(screen.getByText(/이 브라우저에서는 이 작업량을 대화상자 안에서 계산할 수 없어요/u)).toBeTruthy();
  });
});

describe("메모리와 보기", () => {
  it("결과는 복사하지 않고 칠하고, 원본 캔버스는 원본 보기를 켠 동안에만 채운다", async () => {
    const result = resultPixels();
    client.run.mockResolvedValueOnce(result);
    const view = render(<StudioFilterGalleryPreview {...props()} />);
    complete(SOURCE_URL, SOURCE, 2, 2);
    await calculate();
    const resultCanvas = screen.getByRole("img", { name: "효과를 적용한 결과" });
    if (!(resultCanvas instanceof HTMLCanvasElement)) throw new Error("결과 canvas가 필요합니다.");
    expect(paintedBuffers.get(resultCanvas)).toBe(result.imageData.data.buffer);
    const sourceCanvas = view.container.querySelector<HTMLCanvasElement>('[data-gallery-preview-canvas="source"]');
    if (!sourceCanvas) throw new Error("원본 canvas가 필요합니다.");
    expect([sourceCanvas.width, sourceCanvas.height]).toEqual([0, 0]);
    const showOriginal = screen.getByRole("button", { name: /원본 보기/u });
    fireEvent.click(showOriginal);
    expect(showOriginal.getAttribute("aria-pressed")).toBe("true");
    expect([sourceCanvas.width, sourceCanvas.height]).toEqual([2, 2]);
    expect(painted.get(sourceCanvas)).toEqual(SOURCE);
    expect(screen.getByRole("img", { name: "원본" })).toBe(sourceCanvas);
    expect(screen.queryByRole("img", { name: "효과를 적용한 결과" })).toBeNull();
    fireEvent.click(showOriginal);
    expect([sourceCanvas.width, sourceCanvas.height]).toEqual([0, 0]);
  });

  it("실제 크기는 키보드로 스크롤할 영역을 드러내고 화소를 그대로 늘리며, 끄면 거둔다", async () => {
    render(<StudioFilterGalleryPreview {...props()} />);
    complete(SOURCE_URL, SOURCE, 2, 2);
    await calculate();
    const actual = screen.getByRole("button", { name: /실제 크기/u });
    fireEvent.click(actual);
    expect(actual.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("region", { name: "실제 크기 미리보기(스크롤해 살펴보기)" }).tabIndex).toBe(0);
    expect(screen.getByRole("img", { name: "효과를 적용한 결과" }).getAttribute("class")).toContain("[image-rendering:pixelated]");
    fireEvent.click(actual);
    expect(screen.queryByRole("region", { name: /실제 크기 미리보기/u })).toBeNull();
    // 창 이름은 보이는 제목 하나에서 온다.
    expect(screen.getByRole("region", { name: "결과 미리보기" })).toBeTruthy();
  });
});

describe("상태 문구와 낭독기", () => {
  it("계산 중·결과는 상태 영역에 알리지 않고, 실패만 알리며 지난 결과를 최신 아님으로 흐리게 둔다", async () => {
    const view = render(<StudioFilterGalleryPreview {...props()} />);
    complete(SOURCE_URL, SOURCE, 2, 2);
    const statusRegion = screen.getByRole("status");
    const caption = () => view.container.querySelector("[data-gallery-preview-caption]")?.textContent ?? "";
    expect(caption()).toBe("계산 중… · 2×2px");
    expect(view.container.querySelector("[data-gallery-preview-surface]")?.getAttribute("aria-busy")).toBe("true");
    expect(statusRegion.textContent).toBe("");
    await calculate();
    expect(caption()).toBe("결과 · 2×2px");
    expect(statusRegion.textContent).toBe("");
    client.run.mockRejectedValueOnce(new Error("worker crashed"));
    view.rerender(<StudioFilterGalleryPreview {...props({ fields: { invert: true, brightness: 0.2 } })} />);
    await calculate();
    expect(statusRegion.textContent).toMatch(/미리보기를 계산하지 못했어요/u);
    expect(screen.getByRole("img", { name: "마지막으로 계산한 결과(최신 아님)" }).getAttribute("class")).toContain("opacity-40");
    // 다시 바꾸면 계산을 기다리는 동안 지난 실패 문구를 지운다.
    view.rerender(<StudioFilterGalleryPreview {...props({ fields: { invert: true, brightness: 0.3 } })} />);
    expect(statusRegion.textContent).toBe("");
    expect(caption()).toBe("계산 중… · 2×2px");
    await calculate();
    expect(screen.getByRole("img", { name: "효과를 적용한 결과" })).toBeTruthy();
  });

  it("캔버스로 보라는 안내에는 캔버스 미리보기가 꺼져 있을 때만 켜는 단추를 붙인다", () => {
    const onEnable = vi.fn();
    const unsized = props({ plan: { kind: "unsized" }, onEnableCanvasPreview: onEnable });
    const view = render(<StudioFilterGalleryPreview {...unsized} canvasPreviewEnabled={false} />);
    fireEvent.click(screen.getByRole("button", { name: "캔버스 미리보기 켜기" }));
    expect(onEnable).toHaveBeenCalledTimes(1);
    view.rerender(<StudioFilterGalleryPreview {...unsized} canvasPreviewEnabled />);
    expect(screen.queryByRole("button", { name: "캔버스 미리보기 켜기" })).toBeNull();
    // 캔버스도 계산하지 않는 크기에는 붙이지 않는다.
    view.rerender(<StudioFilterGalleryPreview {...unsized} plan={{ kind: "too-large", width: 5000, height: 4000 }} canvasPreviewEnabled={false} />);
    expect(screen.queryByRole("button", { name: "캔버스 미리보기 켜기" })).toBeNull();
  });

  it("원본 단계는 출처 제한(SecurityError)만 출처 문구로 알리고, 다른 실패(메모리 부족)는 따로 알린다", () => {
    snapshotError = Object.assign(new Error("tainted"), { name: "SecurityError" });
    const view = render(<StudioFilterGalleryPreview {...props()} />);
    complete(SOURCE_URL, SOURCE, 2, 2);
    expect(screen.getByRole("status").textContent).toMatch(/이미지 출처 제한/u);
    snapshotError = new RangeError("Array buffer allocation failed");
    const next = `${SOURCE_URL}-next`;
    view.rerender(<StudioFilterGalleryPreview {...props({ src: next })} />);
    complete(next, SOURCE, 2, 2);
    expect(screen.getByRole("status").textContent).toMatch(/원본을 준비하지 못했어요\(메모리 부족 등\)/u);
    expect(client.create).not.toHaveBeenCalled();
  });

  it("결과를 칠하다 던지면(큰 ImageData 할당 실패) 실패로 알리고 처리되지 않은 거부를 남기지 않는다", async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    try {
      render(<StudioFilterGalleryPreview {...props()} />);
      complete(SOURCE_URL, SOURCE, 2, 2);
      vi.stubGlobal("ImageData", class {
        constructor() { throw new RangeError("Array buffer allocation failed"); }
      });
      await calculate();
      // 처리되지 않은 거부는 실제 타이머 한 바퀴 뒤에야 보고된다.
      vi.useRealTimers();
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
      expect(screen.getByRole("status").textContent).toMatch(/미리보기를 계산하지 못했어요/u);
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });
});
