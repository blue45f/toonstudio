// @vitest-environment jsdom
import { renderHook, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetStudioShadingLineArtCacheForTest, useStudioShadingLineArt, type UseStudioShadingLineArtInput } from "./useStudioShadingLineArt";

import type { StudioShadingLineArtComposer } from "./studio-shading-lineart-compose";
import type { StudioShadingImageElement } from "./studio-shading-lineart-reference";
import type { El } from "../studio-element-model";
import type { StudioImageDataLike } from "../filter/filters";

// 고속 틈 닫기 모듈의 로컬 계산 커널만 예열할 수 있다. 다른 WASM이나 그림·API 요청은 거절한다.
const FAST_KERNEL_PREWARM_URLS = new Set([
  "/wasm/studio-wasm64-fast-kernels-memory64.wasm",
  "/wasm/studio-wasm64-fast-kernels.wasm",
]);

const WIDTH = 40;
const HEIGHT = 20;

function raster(paint: (x: number, y: number) => readonly number[] | null): StudioImageDataLike {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) {
    const color = paint(x, y);
    if (color) data.set(color, (y * WIDTH + x) * 4);
  }
  return { data, width: WIDTH, height: HEIGHT };
}

const WORK = raster(() => [90, 110, 170, 255]);
const COMPOSITE = raster((x) => (x === 19 ? [20, 20, 30, 255] : null));

function image(id: string, patch: Partial<StudioShadingImageElement> = {}): StudioShadingImageElement {
  return { id, type: "image", src: `data:image/png;base64,${id}`, x: 0, y: 0, width: WIDTH, height: HEIGHT, rotation: 0, ...patch };
}

const TARGET = image("color");
const LINE = image("line", { fillReference: true, name: "선화" });
const OTHER = image("other", { layerRole: "lineart", name: "다른 선화" });

const compose = vi.fn<StudioShadingLineArtComposer>(async () => COMPOSITE);
const NATURAL = { width: WIDTH * 4, height: HEIGHT * 4 };

function props(overrides: Partial<UseStudioShadingLineArtInput> = {}, elements: El[] = [TARGET, LINE, OTHER]): UseStudioShadingLineArtInput {
  return {
    context: { elements, groups: [] },
    target: TARGET,
    src: TARGET.src,
    work: WORK,
    workSrc: TARGET.src,
    natural: NATURAL,
    active: true,
    compose,
    ...overrides,
  };
}

beforeEach(() => {
  resetStudioShadingLineArtCacheForTest();
  compose.mockClear();
  compose.mockImplementation(async () => COMPOSITE);
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("fetch는 쓰지 않아요"))));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useStudioShadingLineArt", () => {
  it("참조 레이어를 기본으로 골라 대상 픽셀 공간의 작업 해상도로 바로 합성하고 부위를 나눈 선 벽을 만든다(그림 요청 0회)", async () => {
    const { result } = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props() });
    expect(result.current.selectedId).toBe("line");
    expect(result.current.selectedName).toBe("선화");
    expect(result.current.phase).toBe("loading");
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.partCount).toBe(2);
    expect(result.current.walls).toMatchObject({ width: WIDTH, height: HEIGHT, strength: 0.5 });
    expect(compose.mock.calls[0]?.[0]).toMatchObject({ target: { id: "color" }, layer: { id: "line", src: LINE.src }, targetNatural: NATURAL, width: WIDTH, height: HEIGHT });
    // 계산 커널은 메모리 주소 규약에 맞춰 같은 출처의 두 파일 중 하나를 읽는다. 그 외 요청은 없어야 한다.
    expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      typeof url !== "string" || !FAST_KERNEL_PREWARM_URLS.has(url) || init !== undefined,
    )).toEqual([]);
  });

  it("끄면 선 벽이 없고, 다른 레이어를 고르면 다시 읽으며 같은 키는 캐시에서 꺼낸다", async () => {
    const { result } = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props() });
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    act(() => result.current.select(null));
    expect([result.current.phase, result.current.walls, result.current.disabled]).toEqual(["off", null, true]);
    act(() => result.current.select("other"));
    expect(result.current.phase).toBe("loading");
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(compose).toHaveBeenCalledTimes(2);
    act(() => result.current.select("line"));
    expect(result.current.phase).toBe("ready");
    expect(compose).toHaveBeenCalledTimes(2);
  });

  it("키가 바뀌면 앞 읽기를 취소하고, 고른 레이어가 사라지면 gone으로 선화 없이 계산한다", async () => {
    const { result, rerender } = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props() });
    rerender(props({}, [TARGET, { ...LINE, src: "data:image/png;base64,LINE2" }, OTHER]));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    // 첫 키의 읽기는 디바운스 안에서 취소돼 합성이 한 번만 돈다.
    expect(compose).toHaveBeenCalledTimes(1);
    act(() => result.current.select("other"));
    rerender(props({}, [TARGET, LINE]));
    expect(result.current.gone).toBe(true);
    expect([result.current.selectedId, result.current.phase, result.current.walls]).toEqual([null, "off", null]);
  });

  it("평면이면 읽지 않고, 선화가 아닌 레이어는 거절한다", async () => {
    const flat = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props({ active: false }) });
    expect(flat.result.current.phase).toBe("off");
    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(compose).not.toHaveBeenCalled();
    compose.mockResolvedValueOnce(raster((x) => (x % 4 ? [10, 10, 10, 255] : null)));
    const painted = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props() });
    await waitFor(() => expect(painted.result.current.phase).toBe("failed"));
    expect(painted.result.current.failure).toMatchObject({ code: "notLineArt" });
  });

  it("커밋 직전 확인: 선 벽이 그대로면 같고, 선화를 끄거나 바꾸면 다르다", async () => {
    const { result } = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props() });
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    const captured = result.current.walls;
    expect(result.current.isCurrent(captured)).toBe(true);
    act(() => result.current.setPartStrength(80));
    expect(result.current.isCurrent(captured)).toBe(true);
    expect(result.current.walls?.strength).toBe(0.8);
    act(() => result.current.select(null));
    expect(result.current.isCurrent(captured)).toBe(false);
    expect(result.current.isCurrent(null)).toBe(true);
  });

  it("대상에 획을 그어도(같은 자연 크기·변형) 합성을 다시 하지 않고 마스크 단계만 다시 한다", async () => {
    const { result, rerender } = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props() });
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    const before = result.current.walls;
    // 왼쪽 원만 남긴 새 픽셀(오른쪽 반은 지움) → 마스크가 바뀌어 벽도 새 배열이지만 합성은 한 번뿐이다.
    const stroked = raster((x) => (x < 20 ? [90, 110, 170, 255] : null));
    rerender(props({ src: "data:image/png;base64,STROKED", workSrc: "data:image/png;base64,STROKED", work: stroked }));
    expect(result.current.phase).toBe("ready");
    expect(result.current.walls).not.toBe(before);
    expect(result.current.walls?.data[10 * WIDTH + 25]).toBe(0);
    expect(compose).toHaveBeenCalledTimes(1);
  });

  it("대상 디코드가 실패하면 loading에 머물지 않고 unavailable(막지 않음)로 알린다", async () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props({ work: null, workSrc: null, natural: null, workFailed: true }) });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(result.current.phase).toBe("unavailable");
      expect(result.current.walls).toBeNull();
      expect(compose).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("일시적 읽기 실패는 캐시하지 않아 같은 레이어를 다시 고르면 다시 읽는다(문구는 자동 명암 키)", async () => {
    compose.mockRejectedValueOnce(new RangeError("고급 채우기 크기 한도 문구"));
    const { result } = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props() });
    await waitFor(() => expect(result.current.phase).toBe("failed"));
    expect(result.current.failure).toEqual({ code: "read" });
    act(() => result.current.select(null));
    act(() => result.current.select("line"));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(compose).toHaveBeenCalledTimes(2);
  });

  it("기울인 대상은 후보를 만들지 않고, 쓸 수 없게 된 고른 레이어는 gone으로 선화 없이 계산한다", async () => {
    const skewed = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props({ target: { ...TARGET, skewX: 12 } }, [{ ...TARGET, skewX: 12 }, LINE]) });
    expect([skewed.result.current.targetBlock, skewed.result.current.candidates, skewed.result.current.phase]).toEqual(["skewed", [], "off"]);
    const { result, rerender } = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props() });
    act(() => result.current.select("line"));
    rerender(props({}, [TARGET, { ...LINE, maskSrc: "data:image/png;base64,MASK" }, OTHER]));
    expect([result.current.gone, result.current.selectedId, result.current.walls]).toEqual([true, null, null]);
  });
});
