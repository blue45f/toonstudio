// @vitest-environment jsdom
import { renderHook, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetStudioShadingLineArtCacheForTest, useStudioShadingLineArt, type UseStudioShadingLineArtInput } from "./useStudioShadingLineArt";

import type { StudioShadingImageElement } from "./studio-shading-lineart-reference";
import type { El } from "../studio-element-model";
import type { StudioImageDataLike } from "../studio-filters";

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

const compose = vi.fn(async () => ({ dataUrl: "data:image/png;base64,COMPOSITE", layerCount: 1 }));
const decodeSource = vi.fn(async () => COMPOSITE);

function props(overrides: Partial<UseStudioShadingLineArtInput> = {}, elements: El[] = [TARGET, LINE, OTHER]): UseStudioShadingLineArtInput {
  return {
    context: { elements, groups: [] },
    target: TARGET,
    src: TARGET.src,
    work: WORK,
    workSrc: TARGET.src,
    active: true,
    decodeSource,
    compose,
    ...overrides,
  };
}

beforeEach(() => {
  resetStudioShadingLineArtCacheForTest();
  compose.mockClear();
  decodeSource.mockClear();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("fetch는 쓰지 않아요"))));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useStudioShadingLineArt", () => {
  it("참조 레이어를 기본으로 골라 대상 픽셀 공간에 합성하고 부위를 나눈 선 벽을 만든다(fetch 0회)", async () => {
    const { result } = renderHook((input: UseStudioShadingLineArtInput) => useStudioShadingLineArt(input), { initialProps: props() });
    expect(result.current.selectedId).toBe("line");
    expect(result.current.selectedName).toBe("선화");
    expect(result.current.phase).toBe("loading");
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    expect(result.current.partCount).toBe(2);
    expect(result.current.walls).toMatchObject({ width: WIDTH, height: HEIGHT, strength: 0.5 });
    const [layers, targetId, scope] = compose.mock.calls[0] as unknown as [Array<{ id: string; src: string; fillReference?: boolean; hidden?: boolean }>, string, string];
    expect(targetId).toBe("color");
    expect(scope).toBe("reference");
    expect(layers.map((layer) => [layer.id, layer.fillReference, layer.hidden])).toEqual([["color", false, false], ["line", true, false]]);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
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
    decodeSource.mockResolvedValueOnce(raster((x) => (x % 4 ? [10, 10, 10, 255] : null)));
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
});
