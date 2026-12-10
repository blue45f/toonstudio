// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreativeMaskEditor } from "./CreativeMaskEditor";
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

function image(width = 1200, height = 800): HTMLImageElement {
  const result = document.createElement("img"); result.src = "blob:source-fixture";
  Object.defineProperties(result, { naturalWidth: { value: width }, naturalHeight: { value: height } }); return result;
}
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve };
}
function contextFixture() {
  const fills: { color: string; bounds: number[] }[] = [];
  const context = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "butt", lineJoin: "miter", globalAlpha: 1,
    clearRect: vi.fn(), drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(),
    arc: vi.fn(), fill: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
    fillRect: vi.fn((...bounds: number[]) => { fills.push({ color: context.fillStyle, bounds }); }),
  };
  return { context, fills };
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
  fireEvent.pointerUp(target, { pointerId });
}
beforeEach(() => {
  contexts.clear(); dimensions.length = 0; mocks.decode.mockReset().mockResolvedValue(image());
  mocks.encode.mockReset().mockImplementation(async (target) => { dimensions.push({ width: target.width, height: target.height }); return new Blob(["fixture"], { type: "image/png" }); });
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
  it("CSS 크기를 실제 픽셀로 변환하고 검정 보호 영역·흰 선택 영역을 같은 크기의 PNG로 반환한다", async () => {
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 0"); const target = canvas(); stroke(target);
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ role: "mask", kind: "image", width: 1200, height: 800, dataUrl: encodedMask })));
    expect(dimensions).toEqual([{ width: 1200, height: 800 }]);
    const outputCanvas = mocks.encode.mock.calls[0]?.[0]; const output = outputCanvas ? contexts.get(outputCanvas) : undefined;
    expect(output?.fills).toEqual([{ color: "#000000", bounds: [0, 0, 1200, 800] }]);
    expect(output?.context.fillStyle).toBe("#ffffff"); expect(output?.context.strokeStyle).toBe("#ffffff");
    expect(output?.context.arc).toHaveBeenCalledWith(300, 200, 24, 0, Math.PI * 2);
    expect(output?.context.lineTo).toHaveBeenCalledWith(600, 400);
    expect(source.width).toBe(1); expect(source.dataUrl).toBe("data:image/png;base64,c291cmNl");
  });
  it("브러시 크기·키보드 칠하기·실행 취소와 선택 지우기를 접근 가능한 제어로 제공한다", async () => {
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} />);
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.change(screen.getByLabelText(/브러시 크기/), { target: { value: "80" } });
    fireEvent.keyDown(target, { key: "ArrowRight" }); fireEvent.keyDown(target, { key: " " });
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 1");
    const firstCanvas = mocks.encode.mock.calls[0]?.[0]; const first = firstCanvas ? contexts.get(firstCanvas) : undefined;
    expect(first?.context.arc).toHaveBeenCalledWith(620, 400, 40, 0, Math.PI * 2);
    fireEvent.keyDown(target, { key: "Enter" }); await screen.findByText("1200 × 800픽셀 · 선택 횟수 2");
    fireEvent.click(screen.getByRole("button", { name: "마스크 실행 취소" })); await screen.findByText("1200 × 800픽셀 · 선택 횟수 1");
    fireEvent.click(screen.getByRole("button", { name: "마스크 선택 지우기" })); await screen.findByText("1200 × 800픽셀 · 선택 횟수 0");
    expect(change).toHaveBeenLastCalledWith(null);
    const undo = screen.getByRole("button", { name: "마스크 실행 취소" }); expect(undo instanceof HTMLButtonElement && undo.disabled).toBe(true);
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
  it("사각형 선택도 같은 원본 좌표의 흑백 PNG로 내보내고 키보드로 두 모서리를 지정한다", async () => {
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} allowRectangle />);
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.click(screen.getByRole("button", { name: "사각형" })); stroke(target);
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ role: "mask" })));
    const outputCanvas = mocks.encode.mock.calls[0]?.[0]; const output = outputCanvas ? contexts.get(outputCanvas) : undefined;
    expect(output?.fills).toEqual([{ color: "#000000", bounds: [0, 0, 1200, 800] }, { color: "#ffffff", bounds: [300, 200, 300, 200] }]);
    expect(output?.context.arc).not.toHaveBeenCalled();
    fireEvent.keyDown(target, { key: " " });
    expect(change).toHaveBeenLastCalledWith(null);
    fireEvent.keyDown(target, { key: "ArrowRight" }); fireEvent.keyDown(target, { key: "ArrowDown" }); fireEvent.keyDown(target, { key: " " });
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 2");
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ role: "mask" })));
    const secondCanvas = mocks.encode.mock.calls[1]?.[0]; const second = secondCanvas ? contexts.get(secondCanvas) : undefined;
    expect(second?.fills.at(-1)).toEqual({ color: "#ffffff", bounds: [600, 400, 12, 12] });
  });
  it("면적 없는 사각형 클릭은 전체 검정 마스크를 제출하지 않는다", async () => {
    const change = vi.fn(); render(<CreativeMaskEditor source={source} onMaskChange={change} allowRectangle />);
    await screen.findByText("1200 × 800픽셀 · 선택 횟수 0"); const target = canvas();
    fireEvent.click(screen.getByRole("button", { name: "사각형" }));
    fireEvent.pointerDown(target, { button: 0, pointerId: 1, clientX: 85, clientY: 70 }); fireEvent.pointerUp(target, { pointerId: 1 });
    expect(change).toHaveBeenLastCalledWith(null); expect(mocks.encode).not.toHaveBeenCalled();
  });
});
