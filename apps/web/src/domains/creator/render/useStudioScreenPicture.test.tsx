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
let made = 0;
/** 시험마다 다른 그림. 놓은 그림은 잠시 더 쥐므로, 같은 그림이면 앞 시험의 것을 그대로 쓴다. */
const large = () => { made += 1; return pngUrl(8000, 6000, "AAAA".repeat(made)); };
const element = (change: Partial<ImageEl> = {}): ImageEl =>
  ({ id: "그림", type: "image", src: large(), x: 0, y: 0, width: 800, height: 600, rotation: 0, ...change });
const image = {} as HTMLImageElement;
type Hook = ReturnType<typeof useStudioScreenPicture>;
/** 노드에 매단 화면용 그림. */
const onNode = ({ nodeProps }: Hook) => nodeProps.studioScreenPicture;

let finish: (() => void)[] = [];
/** 만들던 그림을 모두 끝내고, 화면을 한 번 그릴 때까지 기다린다. 그리는 동안 끝난 그림은 그린 뒤에 알린다. */
const settle = () => act(async () => {
  for (const end of finish.splice(0)) end();
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  vi.advanceTimersByTime(100);
});

beforeEach(() => {
  finish = [];
  vi.useFakeTimers();
  vi.stubGlobal("createImageBitmap", vi.fn((_blob: Blob, _x: number, _y: number, _width: number, _height: number, options: ImageBitmapOptions) =>
    new Promise((resolve) => { finish.push(() => { resolve({ width: options.resizeWidth, height: options.resizeHeight, close: vi.fn() }); }); })));
});
// 다 푼 뒤에 끝내고 잠시 더 쥐던 그림도 놓는다. 푸는 중인 그림이 남으면 다음 시험의 차례가 밀린다.
afterEach(async () => {
  await settle();
  act(() => { vi.advanceTimersByTime(25_000); });
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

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
    const el = element();
    const { result, rerender, unmount } = await mount(el);
    rerender({ loaded: image, el });
    expect(result.current.isReady).toBe(false);
    expect(createImageBitmap).toHaveBeenCalledWith(expect.any(Blob), 0, 0, 8000, 6000, { resizeWidth: 1600, resizeHeight: 1200, resizeQuality: "medium" });
    await settle();
    expect(result.current.isReady).toBe(true);
    expect(onNode(result.current)).toMatchObject({ image, draw: expect.any(Function) as unknown });
    unmount();
  });

  it("이미 보인 노드는 그림이 바뀌어도 계속 보이고, 노드에 건 그리기 함수는 그대로다", async () => {
    const el = element();
    const { result, rerender, unmount } = await mount(el);
    await settle();
    rerender({ loaded: image, el });
    const { nodeProps } = result.current;
    rerender({ loaded: image, el });
    expect(result.current.nodeProps).toBe(nodeProps);
    rerender({ loaded: image, el: element() });
    expect(result.current.isReady).toBe(true);
    expect(onNode(result.current)?.draw).not.toBe(nodeProps.studioScreenPicture?.draw);
    expect(result.current.nodeProps.sceneFunc).toBe(nodeProps.sceneFunc);
    rerender({ loaded: undefined, el: element() });
    expect(onNode(result.current)).toBeUndefined();
    expect(result.current.nodeProps.sceneFunc).toBe(nodeProps.sceneFunc);
    unmount();
  });

  it("아직 보이지 않은 노드의 그림이 바뀌면 새 바탕을 기다린다", async () => {
    const { result, rerender, unmount } = await mount();
    await settle();
    expect(result.current.isReady).toBe(true);
    rerender({ loaded: undefined, el: element() });
    expect(result.current.isReady).toBe(false);
    unmount();
  });

  it("같은 그림의 노드를 새로 만들면 처음부터 보인다", async () => {
    const el = element();
    const first = await mount(el);
    await settle();
    first.unmount();
    const seen: boolean[] = [];
    const again = renderHook(() => {
      const screen = useStudioScreenPicture(image, el);
      seen.push(screen.isReady);
      return screen;
    });
    await settle();
    expect(seen.every(Boolean)).toBe(true);
    expect(createImageBitmap).toHaveBeenCalledOnce();
    again.unmount();
  });

  it("작은 그림, 뒤집거나 필터를 건 그림은 원본을 그대로 쓴다", () => {
    for (const change of [{ src: pngUrl(100, 100) }, { src: "data:image/jpeg;base64,/9j/" }, { flipped: true }, { flippedY: true }, { isAnimatedGif: true }, { cornerRadius: 4 }, { blur: 3 }]) {
      const { result, unmount } = renderHook(() => useStudioScreenPicture(image, element(change)));
      expect([result.current.isReady, onNode(result.current)], JSON.stringify(change).slice(0, 40)).toEqual([true, undefined]);
      unmount();
    }
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it("StrictMode에서 두 번 이어져도 바탕을 하나만 쥔다", async () => {
    const el = element();
    const { result, unmount } = renderHook(() => useStudioScreenPicture(undefined, el), { wrapper: StrictMode });
    await act(async () => { await Promise.resolve(); });
    await settle();
    expect(result.current.isReady).toBe(true);
    unmount();
    vi.advanceTimersByTime(20_000);
    const bitmaps = await Promise.all(vi.mocked(createImageBitmap).mock.results.map(({ value }) => value as Promise<ImageBitmap>));
    for (const bitmap of bitmaps) expect(bitmap.close).toHaveBeenCalledOnce();
  });
});
