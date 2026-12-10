// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreativeMaskEditor } from "./CreativeMaskEditor";
import * as maskRaster from "./creative-mask-raster";
import type { CreativeReference } from "./creative-provider-schema";

const mocks = vi.hoisted(() => ({
  decode: vi.fn<(source: CreativeReference, signal?: AbortSignal) => Promise<HTMLImageElement>>(),
  encode: vi.fn<(canvas: HTMLCanvasElement, signal?: AbortSignal) => Promise<Blob>>(),
  dataUrl: vi.fn<(blob: Blob, signal?: AbortSignal) => Promise<string>>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./creative-input", () => ({ CREATIVE_INPUT_LIMITS: { imageBytes: 8 * 1024 * 1024 }, decodeCreativeImage: mocks.decode, creativeCanvasPng: mocks.encode, creativeBlobDataUrl: mocks.dataUrl }));
const source: CreativeReference = { id: "source", name: "source.png", kind: "image", role: "source", dataUrl: "data:image/png;base64,c291cmNl", width: 1, height: 1 };
const encodedMask = "data:image/png;base64,bWFzaw==";
const dimensions: { width: number; height: number }[] = [];
const encodedPixels: { width: number; height: number; data: Uint8ClampedArray }[] = [];

function image(width = 1200, height = 800): HTMLImageElement {
  const result = document.createElement("img"); result.src = "blob:source-fixture";
  Object.defineProperties(result, { naturalWidth: { value: width }, naturalHeight: { value: height } }); return result;
}
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve };
}
function contextFixture() {
  type Point = { x: number; y: number };
  type Paint = { mode: string; radius: number; points: Point[]; rectangle?: { x: number; y: number; width: number; height: number } };
  let path: Point[] = []; let radius = 0; const paints: Paint[] = [];
  const rows: { pixels: ImageData; x: number; y: number }[] = [];
  const states: { mode: string; alpha: number }[] = [];
  const distance = (point: Point, start: Point, end: Point) => {
    const dx = end.x - start.x; const dy = end.y - start.y;
    const length = dx * dx + dy * dy;
    const progress = length ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length)) : 0;
    return Math.hypot(point.x - start.x - progress * dx, point.y - start.y - progress * dy);
  };
  const context = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "butt", lineJoin: "miter", globalAlpha: 1,
    globalCompositeOperation: "source-over",
    clearRect: vi.fn(() => { paints.length = 0; rows.length = 0; }),
    drawImage: vi.fn<(image: CanvasImageSource, ...bounds: number[]) => void>(),
    save: vi.fn(() => { states.push({ mode: context.globalCompositeOperation, alpha: context.globalAlpha }); }),
    restore: vi.fn(() => { const state = states.pop(); if (state) { context.globalCompositeOperation = state.mode; context.globalAlpha = state.alpha; } }),
    beginPath: vi.fn(() => { path = []; radius = 0; }),
    arc: vi.fn((x: number, y: number, r: number, _start: number, _end: number) => { path = [{ x, y }]; radius = r; }),
    fill: vi.fn(() => { paints.push({ mode: context.globalCompositeOperation, radius, points: [...path] }); }),
    fillRect: vi.fn((x: number, y: number, width: number, height: number) => {
      paints.push({ mode: context.globalCompositeOperation, radius: 0, points: [], rectangle: { x, y, width, height } });
    }),
    moveTo: vi.fn((x: number, y: number) => { path = [{ x, y }]; }),
    lineTo: vi.fn((x: number, y: number) => { path.push({ x, y }); }),
    stroke: vi.fn(() => { paints.push({ mode: context.globalCompositeOperation, radius: context.lineWidth / 2, points: [...path] }); }),
    putImageData: vi.fn((pixels: ImageData, x: number, y: number) => { rows.push({ pixels: { ...pixels, data: pixels.data.slice() }, x, y }); }),
    getImageData: vi.fn((x: number, y: number, width: number, height: number): ImageData => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let row = 0; paints.length && row < height; row += 1) {
        for (let column = 0; column < width; column += 1) {
          const offset = (row * width + column) * 4; const point = { x: x + column + 0.5, y: y + row + 0.5 };
          for (const paint of paints) {
            const rect = paint.rectangle;
            const covered = rect
              ? point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height
              : paint.points.some((start, index) => distance(point, start, paint.points[index + 1] ?? start) <= paint.radius);
            if (covered) { data[offset] = 255; data[offset + 1] = 255; data[offset + 2] = 255; data[offset + 3] = paint.mode === "destination-out" ? 0 : 255; }
          }
        }
      }
      for (const saved of rows) {
        const start = Math.max(x, saved.x); const end = Math.min(x + width, saved.x + saved.pixels.width);
        for (let row = Math.max(y, saved.y); row < Math.min(y + height, saved.y + saved.pixels.height); row += 1) {
          const sourceOffset = ((row - saved.y) * saved.pixels.width + start - saved.x) * 4;
          const targetOffset = ((row - y) * width + start - x) * 4;
          if (end > start) data.set(saved.pixels.data.subarray(sourceOffset, sourceOffset + (end - start) * 4), targetOffset);
        }
      }
      return { width, height, data, colorSpace: "srgb" };
    }),
  };
  return { context, paints };
}
const contexts = new Map<HTMLCanvasElement, ReturnType<typeof contextFixture>>();
function canvas(): HTMLCanvasElement {
  const element = screen.getByRole("img", { name: "마스크 그리기 캔버스" });
  if (!(element instanceof HTMLCanvasElement)) throw new Error("캔버스를 찾지 못했어요.");
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ x: 10, y: 20, left: 10, top: 20, width: 300, height: 200, right: 310, bottom: 220, toJSON: () => ({}) });
  return element;
}
function stroke(target: HTMLCanvasElement, pointerId = 7) {
  fireEvent.pointerDown(target, { button: 0, pointerId, clientX: 85, clientY: 70 });
  fireEvent.pointerMove(target, { pointerId, clientX: 160, clientY: 120 });
  fireEvent.pointerUp(target, { pointerId, clientX: 160, clientY: 120 });
}
function capturePointer(target: HTMLCanvasElement) {
  let captured: number | null = null;
  target.setPointerCapture = vi.fn((pointerId: number) => { captured = pointerId; });
  target.hasPointerCapture = vi.fn((pointerId: number) => captured === pointerId);
  const release = vi.fn((pointerId: number) => { if (captured === pointerId) captured = null; });
  target.releasePointerCapture = release;
  return release;
}
function layer(target: HTMLCanvasElement) {
  const sourceCanvas = contexts.get(target)?.context.drawImage.mock.calls.findLast(([item]) => item instanceof HTMLCanvasElement)?.[0];
  return sourceCanvas instanceof HTMLCanvasElement ? contexts.get(sourceCanvas) : undefined;
}
function pixel(snapshot: (typeof encodedPixels)[number] | undefined, x: number, y: number): number[] {
  if (!snapshot) throw new Error("인코딩할 마스크가 없어요.");
  const offset = (y * snapshot.width + x) * 4; return Array.from(snapshot.data.subarray(offset, offset + 4));
}
beforeEach(() => {
  contexts.clear(); dimensions.length = 0; encodedPixels.length = 0; mocks.decode.mockReset().mockResolvedValue(image());
  mocks.encode.mockReset().mockImplementation(async (target) => {
    dimensions.push({ width: target.width, height: target.height });
    const pixels = contexts.get(target)?.context.getImageData(0, 0, target.width, target.height);
    if (pixels) encodedPixels.push(pixels);
    return new Blob(["fixture"], { type: "image/png" });
  });
  mocks.dataUrl.mockReset().mockResolvedValue(encodedMask);
  vi.stubGlobal("PointerEvent", class extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 0; }
  });
  const canvas2dPrototype: { getContext(contextId: "2d"): CanvasRenderingContext2D | null } = HTMLCanvasElement.prototype;
  vi.spyOn(canvas2dPrototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    let value = contexts.get(this);
    if (!value) { value = contextFixture(); contexts.set(this, value); }
    // jsdom의 제한된 캔버스 대역이며 실제 픽셀 검증은 브라우저 검사가 맡는다.
    return value.context as unknown as CanvasRenderingContext2D;
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("원본 좌표로 그리는 로컬 마스크", () => {
  it("사각형 선택도 같은 원본 좌표의 흑백 PNG로 내보내고 키보드로 두 모서리를 지정한다", async () => {
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} allowRectangle />);
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.click(screen.getByRole("button", { name: "사각형" })); stroke(target);
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ role: "mask" })));
    expect(layer(target)?.context.fillRect).toHaveBeenCalledWith(300, 200, 300, 200);
    expect(layer(target)?.context.arc).not.toHaveBeenCalled();
    expect(pixel(encodedPixels[0], 300, 200)).toEqual([255, 255, 255, 255]);
    expect(pixel(encodedPixels[0], 599, 399)).toEqual([255, 255, 255, 255]);
    expect(pixel(encodedPixels[0], 600, 400)).toEqual([0, 0, 0, 255]);
    fireEvent.keyDown(target, { key: " " }); expect(change).toHaveBeenLastCalledWith(null);
    fireEvent.keyDown(target, { key: "ArrowRight" }); fireEvent.keyDown(target, { key: "ArrowDown" }); fireEvent.keyDown(target, { key: " " });
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 2");
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ role: "mask" })));
    expect(layer(target)?.context.fillRect).toHaveBeenCalledWith(600, 400, 12, 12);
    expect(pixel(encodedPixels[1], 611, 411)).toEqual([255, 255, 255, 255]);
    expect(pixel(encodedPixels[1], 612, 412)).toEqual([0, 0, 0, 255]);
  });
  it("면적 없는 사각형 클릭은 전체 검정 마스크를 제출하지 않는다", async () => {
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} allowRectangle />);
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.click(screen.getByRole("button", { name: "사각형" }));
    fireEvent.pointerDown(target, { button: 0, pointerId: 1, clientX: 85, clientY: 70 });
    fireEvent.pointerUp(target, { pointerId: 1, clientX: 85, clientY: 70 });
    expect(change).toHaveBeenLastCalledWith(null); expect(mocks.encode).not.toHaveBeenCalled();
  });
  it("사각 지우개·실행 취소·다시 실행과 잠금 중 취소된 키보드 모서리를 구분한다", async () => {
    mocks.decode.mockResolvedValue(image(120, 80));
    const change = vi.fn(); const view = render(<CreativeMaskEditor source={source} onMaskChange={change} allowRectangle />);
    await screen.findByText("120 × 80픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.click(screen.getByRole("button", { name: "사각형" })); stroke(target);
    fireEvent.click(screen.getByRole("button", { name: "마스크 지우개" }));
    fireEvent.pointerDown(target, { button: 0, pointerId: 3, clientX: 135, clientY: 100 });
    fireEvent.pointerUp(target, { pointerId: 3, clientX: 110, clientY: 80 });
    expect(pixel(encodedPixels.at(-1), 45, 30)).toEqual([0, 0, 0, 255]);
    expect(pixel(encodedPixels.at(-1), 35, 30)).toEqual([255, 255, 255, 255]);
    fireEvent.keyDown(target, { key: "z", ctrlKey: true });
    expect(pixel(encodedPixels.at(-1), 45, 30)).toEqual([255, 255, 255, 255]);
    fireEvent.keyDown(target, { key: "y", ctrlKey: true });
    expect(pixel(encodedPixels.at(-1), 45, 30)).toEqual([0, 0, 0, 255]);
    fireEvent.keyDown(target, { key: " " }); fireEvent.keyDown(target, { key: "ArrowUp" });
    view.rerender(<CreativeMaskEditor source={source} onMaskChange={change} allowRectangle disabled />);
    view.rerender(<CreativeMaskEditor source={source} onMaskChange={change} allowRectangle />);
    fireEvent.keyDown(target, { key: "ArrowRight" }); fireEvent.keyDown(target, { key: " " });
    expect(screen.getByText("120 × 80픽셀 · 선택 횟수 2")).toBeTruthy();
    expect(change).toHaveBeenLastCalledWith(null);
  });
  it("CSS 크기를 실제 픽셀로 변환하고 검정 보호 영역·흰 선택 영역을 같은 크기의 PNG로 반환한다", async () => {
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 0"); const target = canvas(); stroke(target);
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ role: "mask", kind: "image", width: 1200, height: 800, dataUrl: encodedMask })));
    expect(dimensions).toEqual([{ width: 1200, height: 800 }]);
    expect(pixel(encodedPixels[0], 0, 0)).toEqual([0, 0, 0, 255]);
    expect(pixel(encodedPixels[0], 300, 200)).toEqual([255, 255, 255, 255]);
    expect(layer(target)?.context.arc).toHaveBeenCalledWith(300, 200, 24, 0, Math.PI * 2);
    expect(layer(target)?.context.lineTo).toHaveBeenCalledWith(600, 400);
    expect(source.width).toBe(1); expect(source.dataUrl).toBe("data:image/png;base64,c291cmNl");
  });
  it("브러시 크기·키보드 칠하기·실행 취소와 선택 지우기를 접근 가능한 제어로 제공한다", async () => {
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.change(screen.getByLabelText(/브러시 크기/), { target: { value: "80" } });
    fireEvent.keyDown(target, { key: "ArrowRight" }); fireEvent.keyDown(target, { key: " " });
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 1");
    expect(layer(target)?.context.arc).toHaveBeenCalledWith(620, 400, 40, 0, Math.PI * 2);
    fireEvent.keyDown(target, { key: "Enter" }); await screen.findByText("1200 × 800픽셀 · 선택 횟수 2");
    fireEvent.click(screen.getByRole("button", { name: "마스크 실행 취소" })); await screen.findByText("1200 × 800픽셀 · 선택 횟수 1");
    fireEvent.click(screen.getByRole("button", { name: "마스크 선택 지우기" })); await screen.findByText("1200 × 800픽셀 · 선택 횟수 0");
    expect(change).toHaveBeenLastCalledWith(null);
    const undo = screen.getByRole("button", { name: "마스크 실행 취소" }); expect(undo instanceof HTMLButtonElement && undo.disabled).toBe(true);
  });
  it("지우개는 원본을 보존하면서 선택 픽셀만 줄이고 실행 취소·다시 실행은 같은 마스크를 복원한다", async () => {
    const original = image(64, 64); mocks.decode.mockResolvedValue(original);
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("64 × 64픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.change(screen.getByLabelText(/브러시 크기/), { target: { value: "40" } });
    fireEvent.keyDown(target, { key: " " });
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ role: "mask" })));
    const painted = encodedPixels.at(-1);
    fireEvent.click(screen.getByRole("button", { name: "마스크 지우개" }));
    fireEvent.change(screen.getByLabelText(/브러시 크기/), { target: { value: "12" } });
    fireEvent.keyDown(target, { key: "Enter" });
    await screen.findByText("64 × 64픽셀 · 선택 횟수 2"); const erased = encodedPixels.at(-1);
    expect(pixel(painted, 32, 32)).toEqual([255, 255, 255, 255]);
    expect(pixel(erased, 32, 32)).toEqual([0, 0, 0, 255]);
    expect(pixel(erased, 46, 32)).toEqual([255, 255, 255, 255]);
    expect(contexts.get(target)?.paints.some((entry) => entry.mode === "destination-out")).toBe(false);
    expect(original.getAttribute("src")).toBe("blob:source-fixture"); expect(source.dataUrl).toBe("data:image/png;base64,c291cmNl");
    fireEvent.keyDown(target, { key: "z", ctrlKey: true });
    await screen.findByText("64 × 64픽셀 · 선택 횟수 1"); expect(encodedPixels.at(-1)?.data).toEqual(painted?.data);
    fireEvent.click(screen.getByRole("button", { name: "마스크 칠하기" }));
    fireEvent.keyDown(target, { key: "z", metaKey: true, shiftKey: true });
    await screen.findByText("64 × 64픽셀 · 선택 횟수 2"); expect(encodedPixels.at(-1)?.data).toEqual(erased?.data);
  });
  it("선택을 전부 지우면 빈 PNG를 보내지 않고 undo·redo로 선택 없음 상태까지 복원한다", async () => {
    mocks.decode.mockResolvedValue(image(32, 32)); const change = vi.fn();
    render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("32 × 32픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.change(screen.getByLabelText(/브러시 크기/), { target: { value: "8" } });
    fireEvent.keyDown(target, { key: " " }); await waitFor(() => expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ role: "mask" })));
    fireEvent.click(screen.getByRole("button", { name: "마스크 지우개" }));
    fireEvent.change(screen.getByLabelText(/브러시 크기/), { target: { value: "32" } }); fireEvent.keyDown(target, { key: " " });
    expect(change).toHaveBeenLastCalledWith(null); expect(mocks.encode).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "마스크 실행 취소" }));
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ role: "mask" })));
    fireEvent.keyDown(target, { key: "y", ctrlKey: true });
    expect(change).toHaveBeenLastCalledWith(null); expect(mocks.encode).toHaveBeenCalledTimes(2);
  });
  it("포인터 취소는 redo를 보존하고 새 획 확정·전체 지우기·원본 교체만 이전 redo를 버린다", async () => {
    mocks.decode.mockResolvedValue(image(32, 32)); const change = vi.fn();
    const view = render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("32 × 32픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.keyDown(target, { key: " " }); fireEvent.keyDown(target, { key: "Enter" });
    fireEvent.keyDown(target, { key: "z", ctrlKey: true });
    const redo = screen.getByRole("button", { name: "마스크 다시 실행" });
    expect(redo instanceof HTMLButtonElement && redo.disabled).toBe(false);
    fireEvent.pointerDown(target, { button: 0, pointerId: 9, clientX: 50, clientY: 50 });
    fireEvent.pointerCancel(target, { pointerId: 9 });
    expect(redo instanceof HTMLButtonElement && redo.disabled).toBe(false);
    fireEvent.click(redo); await screen.findByText("32 × 32픽셀 · 선택 횟수 2");
    fireEvent.keyDown(target, { key: "z", ctrlKey: true }); fireEvent.keyDown(target, { key: " " });
    expect(redo instanceof HTMLButtonElement && redo.disabled).toBe(true);
    fireEvent.keyDown(target, { key: "z", ctrlKey: true }); fireEvent.click(screen.getByRole("button", { name: "마스크 선택 지우기" }));
    expect(redo instanceof HTMLButtonElement && redo.disabled).toBe(true); expect(change).toHaveBeenLastCalledWith(null);
    fireEvent.keyDown(target, { key: " " }); fireEvent.keyDown(target, { key: "z", ctrlKey: true });
    expect(redo instanceof HTMLButtonElement && redo.disabled).toBe(false);
    view.rerender(<CreativeMaskEditor source={{ ...source, id: "replacement" }} onMaskChange={change} />);
    await screen.findByText("32 × 32픽셀 · 선택 횟수 0");
    expect(redo instanceof HTMLButtonElement && redo.disabled).toBe(true); expect(change).toHaveBeenLastCalledWith(null);
  });
  it("완전 지우기 뒤 먼저 시작한 PNG가 늦게 끝나도 선택이 돌아오지 않는다", async () => {
    mocks.decode.mockResolvedValue(image(32, 32)); const delayed = deferred<Blob>(); mocks.encode.mockReturnValue(delayed.promise);
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("32 × 32픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.change(screen.getByLabelText(/브러시 크기/), { target: { value: "8" } }); fireEvent.keyDown(target, { key: " " });
    const signal = mocks.encode.mock.calls[0]?.[1];
    fireEvent.click(screen.getByRole("button", { name: "마스크 지우개" }));
    fireEvent.change(screen.getByLabelText(/브러시 크기/), { target: { value: "32" } }); fireEvent.keyDown(target, { key: " " });
    await act(async () => { delayed.resolve(new Blob(["fixture"], { type: "image/png" })); await delayed.promise; });
    expect(signal?.aborted).toBe(true); expect(change.mock.calls.every(([mask]) => mask === null)).toBe(true);
    expect(mocks.encode).toHaveBeenCalledOnce();
  });
  it("포인터 취소는 진행 중인 획을 되돌리고 보호 영역 전체를 수정 마스크로 제출하지 않는다", async () => {
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.pointerDown(target, { button: 0, pointerId: 1, clientX: 50, clientY: 50 });
    fireEvent.pointerCancel(target, { pointerId: 1 });
    expect(change).toHaveBeenLastCalledWith(null); expect(mocks.encode).not.toHaveBeenCalled();
    expect(screen.getByText("1200 × 800픽셀 · 선택 횟수 0")).toBeTruthy();
  });
  it("이미지 교체 뒤 이전 원본의 늦은 로드는 새 캔버스 크기나 선택을 덮어쓰지 않는다", async () => {
    const old = deferred<HTMLImageElement>(); const next = { ...source, id: "next", dataUrl: "data:image/png;base64,bmV4dA==" };
    mocks.decode.mockImplementation((item) => item.id === source.id ? old.promise : Promise.resolve(image(400, 200)));
    const change = vi.fn(); const view = render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    const oldSignal = mocks.decode.mock.calls[0]?.[1];
    view.rerender(<CreativeMaskEditor source={next} onMaskChange={change} />);
    await screen.findByText("400 × 200픽셀 · 선택 횟수 0");
    const oldImage = image(1200, 800); await act(async () => { old.resolve(oldImage); await old.promise; });
    expect(oldSignal?.aborted).toBe(true); expect(canvas().width).toBe(400); expect(oldImage.getAttribute("src")).toBeNull();
    expect(change.mock.calls.every(([mask]) => mask === null)).toBe(true);
  });
  it("선택을 지운 뒤 늦게 끝난 인코딩은 비어 있는 선택을 복원하지 않는다", async () => {
    const delayed = deferred<Blob>(); mocks.encode.mockReturnValue(delayed.promise);
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 0"); stroke(canvas());
    const signal = mocks.encode.mock.calls[0]?.[1]; fireEvent.click(screen.getByRole("button", { name: "마스크 선택 지우기" }));
    await act(async () => { delayed.resolve(new Blob(["fixture"], { type: "image/png" })); await delayed.promise; });
    expect(signal?.aborted).toBe(true); expect(change.mock.calls.every(([mask]) => mask === null)).toBe(true);
    expect(screen.getByText("1200 × 800픽셀 · 선택 횟수 0")).toBeTruthy();
  });
  it("비활성 상태에서는 그리지 않고 해제 시 진행 중인 출력과 디코딩 자원을 정리한다", async () => {
    const ownedImage = image(); const delayed = deferred<Blob>(); mocks.decode.mockResolvedValue(ownedImage); mocks.encode.mockReturnValue(delayed.promise);
    const change = vi.fn(); const view = render(<CreativeMaskEditor source={source} onMaskChange={change} disabled />);
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 0"); const target = canvas(); stroke(target); fireEvent.keyDown(target, { key: " " });
    expect(mocks.encode).not.toHaveBeenCalled();
    view.rerender(<CreativeMaskEditor source={source} onMaskChange={change} />); stroke(target);
    const signal = mocks.encode.mock.calls[0]?.[1]; const count = change.mock.calls.length; view.unmount();
    await act(async () => { delayed.resolve(new Blob(["fixture"], { type: "image/png" })); await delayed.promise; });
    expect(signal?.aborted).toBe(true); expect(ownedImage.getAttribute("src")).toBeNull(); expect(change).toHaveBeenCalledTimes(count);
  });

  it("획 도중 잠금과 해제를 거치면 포인터를 즉시 취소하고 확정된 선택과 redo만 보존한다", async () => {
    mocks.decode.mockResolvedValue(image(32, 32)); const change = vi.fn();
    const view = render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("32 × 32픽셀 · 선택 횟수 0"); const target = canvas(); const release = capturePointer(target);
    fireEvent.keyDown(target, { key: " " }); fireEvent.keyDown(target, { key: "ArrowRight" }); fireEvent.keyDown(target, { key: "Enter" });
    fireEvent.keyDown(target, { key: "z", ctrlKey: true });
    await screen.findByText("32 × 32픽셀 · 선택 횟수 1");
    const committed = encodedPixels.at(-1)?.data.slice();
    fireEvent.pointerDown(target, { button: 0, pointerId: 9, clientX: 50, clientY: 70 });
    fireEvent.pointerMove(target, { pointerId: 9, clientX: 130, clientY: 120 });
    view.rerender(<CreativeMaskEditor source={source} onMaskChange={change} disabled />);
    expect(release).toHaveBeenCalledWith(9);
    view.rerender(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("32 × 32픽셀 · 선택 횟수 1");
    expect(encodedPixels.at(-1)?.data).toEqual(committed);
    const encodesAfterCancel = mocks.encode.mock.calls.length;
    fireEvent.pointerMove(target, { pointerId: 9, clientX: 160, clientY: 120 });
    fireEvent.pointerUp(target, { pointerId: 9, clientX: 160, clientY: 120 });
    expect(mocks.encode).toHaveBeenCalledTimes(encodesAfterCancel);
    expect(screen.getByText("32 × 32픽셀 · 선택 횟수 1")).toBeTruthy();
    const redo = screen.getByRole("button", { name: "마스크 다시 실행" });
    expect(redo).toHaveProperty("disabled", false);
    fireEvent.click(redo); await screen.findByText("32 × 32픽셀 · 선택 횟수 2");
  });

  it("원본 전환 때 진행 중인 포인터를 즉시 해제해 늦은 pointerUp이 새 원본을 칠하지 않는다", async () => {
    mocks.decode.mockResolvedValue(image(32, 32)); const change = vi.fn();
    const view = render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("32 × 32픽셀 · 선택 횟수 0"); const target = canvas(); const release = capturePointer(target);
    fireEvent.pointerDown(target, { button: 0, pointerId: 9, clientX: 50, clientY: 70 });
    view.rerender(<CreativeMaskEditor source={{ ...source, id: "new-source" }} onMaskChange={change} />);
    expect(release).toHaveBeenCalledWith(9);
    await screen.findByText("32 × 32픽셀 · 선택 횟수 0");
    fireEvent.pointerUp(target, { pointerId: 9, clientX: 160, clientY: 120 });
    expect(mocks.encode).not.toHaveBeenCalled();
    expect(change.mock.calls.every(([mask]) => mask === null)).toBe(true);
    expect(screen.getByText("32 × 32픽셀 · 선택 횟수 0")).toBeTruthy();
  });

  it.each(["paint", "erase"] as const)("%s 획은 마지막 pointerMove 뒤 pointerUp 위치까지 실제 마스크에 반영한다", async mode => {
    mocks.decode.mockResolvedValue(image(64, 64)); const change = vi.fn();
    render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("64 × 64픽셀 · 선택 횟수 0"); const target = canvas();
    if (mode === "erase") {
      fireEvent.change(screen.getByLabelText(/브러시 크기/), { target: { value: "256" } });
      fireEvent.keyDown(target, { key: " " });
      fireEvent.click(screen.getByRole("button", { name: "마스크 지우개" }));
    }
    fireEvent.change(screen.getByLabelText(/브러시 크기/), { target: { value: "8" } });
    fireEvent.pointerDown(target, { button: 0, pointerId: 9, clientX: 85, clientY: 120 });
    fireEvent.pointerMove(target, { pointerId: 9, clientX: 160, clientY: 120 });
    fireEvent.pointerUp(target, { pointerId: 9, clientX: 235, clientY: 120 });
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ role: "mask" })));
    const value = mode === "paint" ? 255 : 0; const outside = mode === "paint" ? 0 : 255;
    expect(pixel(encodedPixels.at(-1), 40, 32)).toEqual([value, value, value, 255]);
    expect(pixel(encodedPixels.at(-1), 48, 32)).toEqual([value, value, value, 255]);
    expect(pixel(encodedPixels.at(-1), 60, 32)).toEqual([outside, outside, outside, 255]);
    expect(layer(target)?.context.lineTo).toHaveBeenCalledWith(48, 32);
  });

  it("유효하지 않은 마지막 좌표는 미완성 획을 확정하거나 redo를 지우지 않는다", async () => {
    mocks.decode.mockResolvedValue(image(32, 32)); const change = vi.fn();
    render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("32 × 32픽셀 · 선택 횟수 0"); const target = canvas(); const release = capturePointer(target);
    fireEvent.keyDown(target, { key: " " }); fireEvent.keyDown(target, { key: "z", ctrlKey: true });
    const count = mocks.encode.mock.calls.length;
    fireEvent.pointerDown(target, { button: 0, pointerId: 9, clientX: 50, clientY: 70 });
    const terminal = new PointerEvent("pointerup", { bubbles: true, pointerId: 9, clientX: 160, clientY: 120 });
    Object.defineProperty(terminal, "clientX", { value: Number.NaN }); fireEvent(target, terminal);
    expect(release).toHaveBeenCalledWith(9);
    expect(mocks.encode).toHaveBeenCalledTimes(count);
    expect(screen.getByText("32 × 32픽셀 · 선택 횟수 0")).toBeTruthy();
    expect(screen.getByRole("button", { name: "마스크 다시 실행" })).toHaveProperty("disabled", false);
    expect(change).toHaveBeenLastCalledWith(null);
  });

  it("마지막 좌표가 획의 점 한도를 넘으면 불완전한 선택을 확정하지 않는다", async () => {
    // 점 한도만 검증한다. 4,096개 이벤트마다 긴 경로를 다시 그리는 비용은 이 사례에서 제외한다.
    vi.spyOn(maskRaster, "drawCreativeMaskLayer").mockImplementation(() => undefined);
    mocks.decode.mockResolvedValue(image(8192, 32)); const change = vi.fn();
    render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("8192 × 32픽셀 · 선택 횟수 0"); const target = canvas(); const release = capturePointer(target);
    fireEvent.pointerDown(target, { button: 0, pointerId: 9, clientX: 10, clientY: 120 });
    for (let index = 1; index < 4096; index += 1) {
      fireEvent.pointerMove(target, { pointerId: 9, clientX: 10 + index * 300 / 8192, clientY: 120 });
    }
    fireEvent.pointerUp(target, { pointerId: 9, clientX: 160, clientY: 120 });
    expect(release).toHaveBeenCalledWith(9);
    expect(screen.getByRole("alert").textContent).toContain("그리기 한도에 도달했어요");
    expect(screen.getByText("8192 × 32픽셀 · 선택 횟수 0")).toBeTruthy();
    expect(mocks.encode).not.toHaveBeenCalled(); expect(change).toHaveBeenLastCalledWith(null);
  });
});
