// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Link } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreativePanorama } from "./CreativePanorama";
import type { CreativeReference } from "./creative-provider-schema";

const mocks = vi.hoisted(() => ({
  decode: vi.fn<(source: CreativeReference) => Promise<HTMLImageElement>>(),
  read: vi.fn<(file: File) => Promise<CreativeReference>>(),
  encode: vi.fn<(canvas: HTMLCanvasElement, signal: AbortSignal) => Promise<Blob>>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./creative-input", async (original) => ({
  ...await original<typeof import("./creative-input")>(),
  decodeCreativeImage: mocks.decode,
  readCreativeReference: mocks.read,
  creativeCanvasPng: mocks.encode,
}));

const image: CreativeReference = { kind: "image", id: "source", name: "scene.png", role: "source", dataUrl: "data:image/png;base64,AAAA", width: 8, height: 4 };
const blob = new Blob(["result"], { type: "image/png" });
const outputs: { width: number; height: number; first: number }[] = [];
const firstPixel = new WeakMap<HTMLCanvasElement, number>();
const getContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");

beforeEach(() => {
  outputs.length = 0;
  mocks.read.mockReset().mockImplementation(async (file) => ({ ...image, id: file.name, name: file.name, width: 4, height: 4 }));
  mocks.decode.mockReset().mockImplementation(async (source) => {
    const element = document.createElement("img");
    element.alt = source.name;
    Object.defineProperties(element, { naturalWidth: { value: source.width }, naturalHeight: { value: source.height } });
    return element;
  });
  mocks.encode.mockReset().mockImplementation(async (canvas) => {
    outputs.push({ width: canvas.width, height: canvas.height, first: firstPixel.get(canvas) ?? 0 });
    return blob;
  });
  // jsdom에서 브라우저 픽셀 저장소만 대체한다. 면 배치·투영·분할 출력은 제품 코드를 실행한다.
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { configurable: true, value: function context(this: HTMLCanvasElement) {
    let red = 0;
    return {
      drawImage: (element: HTMLImageElement) => { red = Number.parseInt(element.alt, 10) || 180; },
      createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let index = 0; index < data.length; index += 4) data.set([red, 0, 0, 255], index);
        return { data };
      },
      putImageData: (result: ImageData, _x: number, y: number) => { if (y === 0) firstPixel.set(this, result.data[0] ?? 0); },
    };
  } });
});
afterEach(() => {
  cleanup();
  if (getContext) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", getContext);
  vi.restoreAllMocks();
});

function mount() {
  const deliver = vi.fn();
  const view = render(<MemoryRouter initialEntries={["/studio/generate?view=tools"]}>
    <CreativePanorama onLocalResult={deliver} initialReference={image} />
    <Link to="/studio/generate?view=media">영상 탭</Link>
  </MemoryRouter>);
  return { ...view, deliver };
}
function size(width = 1, height = 1) {
  fireEvent.change(screen.getByLabelText("장면 가로 · px"), { target: { value: String(width) } });
  fireEvent.change(screen.getByLabelText("장면 세로 · px"), { target: { value: String(height) } });
}
function exportView() {
  fireEvent.click(screen.getByRole("button", { name: "현재 장면을 PNG로 만들기" }));
}
async function openImage() {
  fireEvent.click(screen.getByRole("button", { name: "연결한 2:1 사진 열기" }));
  await screen.findByRole("img", { name: "파노라마 시점 미리보기" });
  size();
}

describe("기기 내 파노라마 제작과 결과 전달", () => {
  it("여섯 면 파일의 위치 교환과 키보드 회전을 결과 PNG에 반영한다", async () => {
    const { deliver } = mount();
    const files = [10, 50, 80, 100, 130, 160].map((red) => new File(["pixel"], red + ".png", { type: "image/png" }));
    fireEvent.change(screen.getByLabelText(/사진 선택/), { target: { files } });
    const canvas = await screen.findByRole("img", { name: "파노라마 시점 미리보기" });
    size();
    fireEvent.change(screen.getByRole("combobox", { name: "앞" }), { target: { value: "1" } });
    exportView();
    await waitFor(() => expect(deliver).toHaveBeenCalledOnce());
    expect(outputs[0]).toMatchObject({ width: 1, height: 1, first: 50 });
    for (let i = 0; i < 6; i++) fireEvent.keyDown(canvas, { key: "ArrowRight", shiftKey: true });
    exportView();
    await waitFor(() => expect(deliver).toHaveBeenCalledTimes(2));
    expect(outputs[1]?.first).toBe(10);
    expect(deliver).toHaveBeenLastCalledWith({ kind: "image", name: "panorama-view-1x1.png", blob });
  });

  it("잘못된 선택과 과대 크기를 거부하고 이전 원본은 정상적인 2:1 출력에 재사용한다", async () => {
    const { deliver } = mount();
    await openImage();
    fireEvent.change(screen.getByLabelText(/사진 선택/), { target: { files: [new File(["a"], "a"), new File(["b"], "b")] } });
    expect((await screen.findByRole("alert")).textContent).toContain("여섯 장");
    expect(mocks.read).not.toHaveBeenCalled();
    size(8192, 8192);
    expect(screen.getByRole("button", { name: "현재 장면을 PNG로 만들기" })).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText(/전방위 가로/), { target: { value: "7" } });
    const button = screen.getByRole("button", { name: "전체 파노라마를 2:1 PNG로 만들기" });
    expect(button).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText(/전방위 가로/), { target: { value: "16" } });
    fireEvent.click(button);
    await waitFor(() => expect(deliver).toHaveBeenCalledWith({ kind: "image", name: "panorama-16x8.png", blob }));
    expect(outputs[0]).toEqual({ width: 16, height: 8, first: 180 });
  });

  it.each(["사용자 취소", "탭 이동", "화면 해제"])("%s 후 늦은 PNG 인코딩을 폐기한다", async (reason) => {
    const { deliver, unmount } = mount();
    await openImage();
    let resolve: (value: Blob) => void = () => undefined;
    const pending = new Promise<Blob>((done) => { resolve = done; });
    mocks.encode.mockReturnValueOnce(pending);
    exportView();
    await waitFor(() => expect(mocks.encode).toHaveBeenCalledOnce());
    const call = mocks.encode.mock.calls[0];
    if (reason === "사용자 취소") fireEvent.click(screen.getByRole("button", { name: "작업 취소" }));
    if (reason === "탭 이동") fireEvent.click(screen.getByRole("link", { name: "영상 탭" }));
    if (reason === "화면 해제") unmount();
    expect(call?.[1].aborted).toBe(true);
    await act(async () => { resolve(blob); await pending; });
    expect(deliver).not.toHaveBeenCalled();
    expect(call?.[0].width).toBe(0);
  });
});
