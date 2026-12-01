// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioDirectorMaskEditor } from "./StudioDirectorMaskEditor";

const runtime = vi.hoisted(() => ({ segment: vi.fn(), apply: vi.fn() }));
vi.mock("../onnx-slimsam/studio-onnx-slimsam-runtime", () => ({
  segmentStudioSlimSamPoint: runtime.segment,
  applyStudioSlimSamMaskToPixels: runtime.apply,
}));

const SOURCE = "data:image/png;base64,c291cmNl";

/** jsdom에는 2D 캔버스가 없어 마스크 캔버스에 필요한 만큼만 흉내 낸다. */
function fakeContext(width: number, height: number) {
  const image = { data: new Uint8ClampedArray(width * height * 4), width, height };
  return {
    image,
    context: {
      getImageData: vi.fn(() => image),
      putImageData: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      ellipse: vi.fn(),
      fill: vi.fn(),
    },
  };
}

/** jsdom은 그림을 불러오지 않으므로 그림의 원래 크기를 정해 둔다(loaded=false면 아직 불러오는 중). */
function stubImageSize(width: number, height: number, loaded = true) {
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockImplementation(() => (loaded ? width : 0));
  vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockImplementation(() => (loaded ? height : 0));
}

/** 클릭 도구는 주 버튼으로 누르고 같은 포인터로 뗄 때만 실행된다. */
function click(canvas: HTMLCanvasElement, clientX: number, clientY: number, pointerId = 1) {
  fireEvent.pointerDown(canvas, { clientX, clientY, pointerId, button: 0 });
  fireEvent.pointerUp(canvas, { clientX, clientY, pointerId, button: 0 });
}

function setup(width = 4, height = 3, { loaded = true }: { loaded?: boolean } = {}) {
  stubImageSize(width, height, loaded);
  const { image, context } = fakeContext(width, height);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    ((contextId: string) => (contextId === "2d" ? context as unknown as CanvasRenderingContext2D : null)) as typeof HTMLCanvasElement.prototype.getContext,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,bWFzaw==");
  const onChange = vi.fn();
  const { unmount } = render(<StudioDirectorMaskEditor source={SOURCE} onChange={onChange} />);
  const canvas = screen.getByLabelText("수리하거나 전경으로 분리할 영역을 칠하는 마스크") as HTMLCanvasElement;
  canvas.width = width;
  canvas.height = height;
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) });
  return { canvas, image, context, onChange, unmount };
}

describe("마스크 편집기 — 클릭으로 물체 칠하기", () => {
  beforeEach(() => {
    runtime.segment.mockReset();
    runtime.apply.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("클릭한 점의 물체 마스크를 기기 안 모델에서 받아 편집 중인 마스크에 더하고 알린다", async () => {
    const { canvas, image, context, onChange } = setup();
    const mask = Uint8Array.from({ length: 12 }, (_, index) => (index < 6 ? 255 : 0));
    runtime.segment.mockResolvedValueOnce({ width: 4, height: 3, mask, score: 0.9 });
    runtime.apply.mockReturnValueOnce(6);

    fireEvent.click(screen.getByTestId("director-mask-tool-add"));
    expect(screen.getByTestId("director-mask-tool-add").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/그림은 기기 밖으로 나가지 않고/u)).toBeTruthy();
    click(canvas, 1, 2);

    await waitFor(() => expect(runtime.apply).toHaveBeenCalledTimes(1));
    expect(runtime.segment).toHaveBeenCalledWith(SOURCE, { x: 1, y: 2 }, expect.any(AbortSignal));
    expect(runtime.apply).toHaveBeenCalledWith(image.data, mask, "add");
    expect(context.putImageData).toHaveBeenCalledWith(image, 0, 0);
    // 붓 획은 그리지 않는다.
    expect(context.stroke).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith("data:image/png;base64,bWFzaw==");
    expect(screen.getByTestId("director-mask-smart-status").textContent).toBe("클릭한 물체를 마스크에 더했어요.");
  });

  it("빼기 도구는 같은 결과를 마스크에서 지운다", async () => {
    const { canvas } = setup();
    runtime.segment.mockResolvedValueOnce({ width: 4, height: 3, mask: new Uint8Array(12).fill(255), score: 0.8 });
    runtime.apply.mockReturnValueOnce(3);

    fireEvent.click(screen.getByTestId("director-mask-tool-erase"));
    click(canvas, 2, 1);

    await waitFor(() => expect(runtime.apply).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), expect.any(Uint8Array), "erase"));
    expect(screen.getByTestId("director-mask-smart-status").textContent).toBe("클릭한 물체를 마스크에서 뺐어요.");
  });

  it("그림과 마스크 크기가 다르거나 모델이 실패하면 마스크를 바꾸지 않고 붓을 권한다", async () => {
    const { canvas, context } = setup();
    runtime.segment.mockResolvedValueOnce({ width: 8, height: 6, mask: new Uint8Array(48), score: 0.5 });
    fireEvent.click(screen.getByTestId("director-mask-tool-add"));
    click(canvas, 1, 1);
    await waitFor(() => expect(screen.getByTestId("director-mask-smart-status").textContent).toContain("크기가 달라"));
    expect(runtime.apply).not.toHaveBeenCalled();
    expect(context.putImageData).not.toHaveBeenCalled();

    runtime.segment.mockRejectedValueOnce(new Error("session failed"));
    click(canvas, 1, 1);
    await waitFor(() => expect(screen.getByTestId("director-mask-smart-status").textContent).toBe("물체를 찾지 못했어요. 붓으로 칠해 주세요."));
  });

  it("붓 도구에서는 모델을 부르지 않고 지금처럼 칠한다", () => {
    const { canvas, context } = setup();
    fireEvent.pointerDown(canvas, { clientX: 1, clientY: 1, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 1, clientY: 1, pointerId: 1 });
    expect(context.stroke).toHaveBeenCalled();
    expect(runtime.segment).not.toHaveBeenCalled();
  });

  it("찾는 중에 편집기가 닫히면 요청을 취소하고 결과를 쓰지 않는다", async () => {
    const { canvas, context, unmount } = setup();
    let signal: AbortSignal | undefined;
    runtime.segment.mockImplementationOnce((_source: string, _point: unknown, given: AbortSignal) => {
      signal = given;
      return new Promise(() => undefined);
    });
    fireEvent.click(screen.getByTestId("director-mask-tool-add"));
    click(canvas, 1, 1);
    await waitFor(() => expect(signal).toBeDefined());
    await act(async () => {
      unmount();
    });
    expect(signal?.aborted).toBe(true);
    expect(context.putImageData).not.toHaveBeenCalled();
  });

  it("오른쪽 클릭이나 바깥에서 끌어 들여 뗀 포인터에는 반응하지 않는다", async () => {
    const { canvas } = setup();
    fireEvent.click(screen.getByTestId("director-mask-tool-add"));
    fireEvent.pointerDown(canvas, { clientX: 1, clientY: 1, pointerId: 1, button: 2 });
    fireEvent.pointerUp(canvas, { clientX: 1, clientY: 1, pointerId: 1, button: 2 });
    fireEvent.pointerUp(canvas, { clientX: 1, clientY: 1, pointerId: 7, button: 0 });
    await act(async () => undefined);
    expect(runtime.segment).not.toHaveBeenCalled();
  });

  it("눌러서 캔버스 밖으로 나간 누름은 잊어, 나중에 밖에서 끌어 들여 뗀 같은 포인터로 물체를 고르지 않는다", async () => {
    const { canvas } = setup();
    fireEvent.click(screen.getByTestId("director-mask-tool-add"));
    // 마우스는 늘 pointerId 1이다: 캔버스에서 눌러 밖으로 나가 떼면 이 캔버스에는 pointerup이 오지 않는다.
    fireEvent.pointerDown(canvas, { clientX: 1, clientY: 1, pointerId: 1, button: 0 });
    fireEvent.pointerLeave(canvas, { pointerId: 1 });
    // 나중에 밖에서 눌러 끌어 들여 캔버스 위에서 뗀다.
    fireEvent.pointerUp(canvas, { clientX: 2, clientY: 2, pointerId: 1, button: 0 });
    await act(async () => undefined);
    expect(runtime.segment).not.toHaveBeenCalled();
  });

  it("그림을 다 불러오기 전 클릭은 엉뚱한 자리를 칠하지 않고 기다리라고 알린다", async () => {
    const { canvas } = setup(4, 3, { loaded: false });
    fireEvent.click(screen.getByTestId("director-mask-tool-add"));
    click(canvas, 1, 1);
    await act(async () => undefined);
    expect(runtime.segment).not.toHaveBeenCalled();
    expect(screen.getByTestId("director-mask-smart-status").textContent).toContain("그림을 불러오는 중");
  });

  it("찾는 중에는 취소 단추를 보여 주고, 누르면 결과를 쓰지 않고 취소했다고 알린다", async () => {
    const { canvas, context } = setup();
    runtime.segment.mockImplementationOnce((_source: string, _point: unknown, given: AbortSignal) => new Promise((_resolve, reject) => {
      given.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
    }));
    fireEvent.click(screen.getByTestId("director-mask-tool-add"));
    click(canvas, 1, 1);
    await waitFor(() => expect(screen.getByTestId("director-mask-smart-cancel")).toBeTruthy());
    fireEvent.click(screen.getByTestId("director-mask-smart-cancel"));
    await waitFor(() => expect(screen.getByTestId("director-mask-smart-status").textContent).toBe("물체 찾기를 취소했어요."));
    expect(context.putImageData).not.toHaveBeenCalled();
    expect(screen.queryByTestId("director-mask-smart-cancel")).toBeNull();
  });

  it("찾는 사이 다른 오류가 나면(취소가 아니면) 붓을 권한다", async () => {
    const { canvas } = setup();
    runtime.segment.mockRejectedValueOnce(Object.assign(new Error("someone else's abort"), { name: "AbortError" }));
    fireEvent.click(screen.getByTestId("director-mask-tool-add"));
    click(canvas, 1, 1);
    await waitFor(() => expect(screen.getByTestId("director-mask-smart-status").textContent).toBe("물체를 찾지 못했어요. 붓으로 칠해 주세요."));
  });
});

describe("마스크 편집기 — 미리 칠한 마스크와 문구", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("캔버스를 그림 크기에 맞춘 뒤 미리 칠한 마스크를 한 번만 그려 넣고 한 번 알린다", async () => {
    stubImageSize(4, 3);
    const { context } = fakeContext(4, 3);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      ((contextId: string) => (contextId === "2d" ? { ...context, drawImage } as unknown as CanvasRenderingContext2D : null)) as typeof HTMLCanvasElement.prototype.getContext,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,cHJlZmlsbGVk");
    class FakeMaskImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", FakeMaskImage);
    const onChange = vi.fn();
    render(
      <StudioDirectorMaskEditor
        source={SOURCE}
        onChange={onChange}
        imageAlt="고칠 그림"
        maskLabel="고칠 영역 마스크"
        initialMaskDataUrl="data:image/png;base64,c2VsZWN0aW9u"
      />,
    );
    fireEvent.load(screen.getByAltText("고칠 그림"));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange).toHaveBeenCalledWith("data:image/png;base64,cHJlZmlsbGVk");
    expect(drawImage).toHaveBeenCalledWith(expect.any(FakeMaskImage), 0, 0, 4, 3);
    const canvas = screen.getByLabelText("고칠 영역 마스크") as HTMLCanvasElement;
    expect([canvas.width, canvas.height]).toEqual([4, 3]);
    fireEvent.load(screen.getByAltText("고칠 그림"));
    await act(async () => undefined);
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("문구를 주지 않으면 디렉터 문구를 그대로 쓴다", () => {
    setup();
    expect(screen.getByAltText("수리 마스크를 그릴 현재 후보")).toBeTruthy();
    expect(screen.getByLabelText("수리하거나 전경으로 분리할 영역을 칠하는 마스크")).toBeTruthy();
  });
});
