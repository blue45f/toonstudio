// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useStudioScreenPicture } from "./useStudioScreenPicture";

import type { ImageEl } from "../studio-element-model";

function pngUrl(width: number, height: number, tail = ""): string {
  const number = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
  const bytes = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...number(width), ...number(height)];
  return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}${tail}`;
}
const element = (change: Partial<ImageEl> = {}): ImageEl =>
  ({ id: "그림", type: "image", src: pngUrl(8000, 6000), x: 0, y: 0, width: 800, height: 600, rotation: 0, ...change });
const image = {} as HTMLImageElement;

let finish: (() => void)[] = [];
/** 만들던 그림을 모두 끝내고, 화면을 한 번 그릴 때까지 기다린다. 그리는 동안 끝난 그림은 그린 뒤에 알린다. */
const settle = () => act(async () => {
  for (const end of finish.splice(0)) end();
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  await new Promise((resolve) => { requestAnimationFrame(() => { setTimeout(resolve); }); });
});

beforeEach(() => {
  finish = [];
  vi.stubGlobal("createImageBitmap", vi.fn((_blob: Blob, _x: number, _y: number, _width: number, _height: number, options: ImageBitmapOptions) =>
    new Promise((resolve) => { finish.push(() => { resolve({ width: options.resizeWidth, height: options.resizeHeight, close: vi.fn() }); }); })));
});
// 다 푼 뒤에 끝낸다. 푸는 중인 그림이 남으면 다음 시험의 차례가 밀린다.
afterEach(async () => { await settle(); vi.unstubAllGlobals(); });

/** 노드를 두고, 원본을 읽은 뒤의 모습을 본다. 원본은 늘 노드가 놓인 다음에 읽힌다. */
async function mount(el = element()) {
  const hook = renderHook(({ loaded, el }) => useStudioScreenPicture(loaded, el), {
    initialProps: { loaded: undefined as HTMLImageElement | undefined, el },
  });
  await act(async () => { await Promise.resolve(); });
  return hook;
}

describe("그림 노드의 화면용 그림", () => {
  it("큰 그림은 바탕이 생긴 뒤에 보인다", async () => {
    const { result, rerender, unmount } = await mount();
    rerender({ loaded: image, el: element() });
    expect(result.current.isReady).toBe(false);
    expect(createImageBitmap).toHaveBeenCalledWith(expect.any(Blob), 0, 0, 8000, 6000, { resizeWidth: 800, resizeHeight: 600, resizeQuality: "medium" });
    await settle();
    expect(result.current.isReady).toBe(true);
    expect(result.current.draw).toBeTypeOf("function");
    unmount();
  });

  it("이미 보인 노드는 그림이 바뀌어도 계속 보인다", async () => {
    const { result, rerender, unmount } = await mount();
    await settle();
    rerender({ loaded: image, el: element() });
    const { draw } = result.current;
    rerender({ loaded: image, el: element({ src: pngUrl(8000, 6000, "AAAA") }) });
    expect(result.current.isReady).toBe(true);
    expect(result.current.draw).not.toBe(draw);
    unmount();
  });

  it("아직 보이지 않은 노드의 그림이 바뀌면 새 바탕을 기다린다", async () => {
    const { result, rerender, unmount } = await mount();
    await settle();
    expect(result.current.isReady).toBe(true);
    rerender({ loaded: undefined, el: element({ src: pngUrl(8000, 6000, "AAAA") }) });
    expect(result.current.isReady).toBe(false);
    unmount();
  });

  it("작은 그림, 뒤집거나 필터를 건 그림은 원본을 그대로 쓴다", () => {
    for (const change of [{ src: pngUrl(100, 100) }, { src: "data:image/jpeg;base64,/9j/" }, { flipped: true }, { flippedY: true }, { isAnimatedGif: true }, { cornerRadius: 4 }, { blur: 3 }]) {
      const { result, unmount } = renderHook(() => useStudioScreenPicture(image, element(change)));
      expect(result.current, JSON.stringify(change).slice(0, 40)).toEqual({ isReady: true, draw: undefined });
      unmount();
    }
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it("StrictMode에서 두 번 이어져도 바탕을 하나만 쥔다", async () => {
    const { result, unmount } = renderHook(() => useStudioScreenPicture(undefined, element()), { wrapper: StrictMode });
    await act(async () => { await Promise.resolve(); });
    await settle();
    expect(result.current.isReady).toBe(true);
    unmount();
    const bitmaps = await Promise.all(vi.mocked(createImageBitmap).mock.results.map(({ value }) => value as Promise<ImageBitmap>));
    for (const bitmap of bitmaps) expect(bitmap.close).toHaveBeenCalledOnce();
  });
});
