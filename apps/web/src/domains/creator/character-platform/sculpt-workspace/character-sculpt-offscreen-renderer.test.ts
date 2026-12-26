import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CHARACTER_SHAPER_OFFSCREEN_CANCELLED,
  CharacterShaperThumbnailCache,
  acquireCharacterShaperOffscreenRenderer,
  allowCharacterShaperOffscreenRetry,
  encodeCharacterShaperCanvas,
  enqueueCharacterShaperOffscreenJob,
  resetCharacterShaperOffscreenRenderer,
} from "./character-sculpt-offscreen-renderer";

vi.mock("three", () => ({
  SRGBColorSpace: "srgb",
  WebGLRenderer: class {
    readonly domElement: HTMLCanvasElement;
    readonly getContext: () => WebGL2RenderingContext;
    constructor({ canvas, context }: { canvas: HTMLCanvasElement; context: WebGL2RenderingContext }) {
      this.domElement = canvas;
      this.getContext = () => context;
    }
    setPixelRatio = vi.fn();
    setClearColor = vi.fn();
    dispose = vi.fn();
    forceContextLoss = vi.fn();
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

afterEach(() => {
  resetCharacterShaperOffscreenRenderer();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("카드 썸네일 공유 오프스크린 큐(A-07 · G11)", () => {
  it("카드 인코딩 중에는 다음 렌더를 미루고 선택을 취소한 카드의 작업을 건너뛴다", async () => {
    const started = deferred<void>();
    const encoded = deferred<Blob>();
    const read = vi.fn();
    vi.stubGlobal("FileReader", class {
      result: string | null = null;
      onloadend?: () => void;
      async readAsDataURL(blob: Blob) {
        read(blob);
        const data = Buffer.from(await blob.arrayBuffer()).toString("base64");
        this.result = `data:${blob.type};base64,${data}`;
        this.onloadend?.();
      }
    });
    const toDataURL = vi.fn(() => "data:image/webp,미리보기");
    const toBlob = vi.fn((finish: BlobCallback) => {
      started.resolve();
      void encoded.promise.then(finish);
    });
    const create = vi.spyOn(URL, "createObjectURL");
    const controller = new AbortController();
    const cancelled = vi.fn();
    const next = vi.fn();
    const canvas = { width: 192, height: 240, toBlob, toDataURL };
    const first = enqueueCharacterShaperOffscreenJob(() => encodeCharacterShaperCanvas(canvas));
    const stale = enqueueCharacterShaperOffscreenJob(cancelled, { signal: controller.signal });
    const second = enqueueCharacterShaperOffscreenJob(next);
    await started.promise;
    controller.abort();
    expect(toBlob).toHaveBeenCalledExactlyOnceWith(expect.any(Function), "image/webp", 0.9);
    expect(toDataURL).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    // WebP 미지원 브라우저가 반환한 192×240 RGBA PNG. 앞 세 픽셀의 알파는 64, 123, 255다.
    const png = "iVBORw0KGgoAAAANSUhEUgAAAMAAAADwCAYAAABWpmuqAAAA0UlEQVR4nO3BMQEAIAAEoYtmL8O/JRyBVqd1awsAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+OkBkRwEuM9JOVAAAAAASUVORK5CYII=";
    const blob = new Blob([Uint8Array.from(Buffer.from(png, "base64"))], { type: "image/png" });
    encoded.resolve(blob);
    await expect(first).resolves.toBe(`data:image/png;base64,${png}`);
    await expect(stale).resolves.toBe(CHARACTER_SHAPER_OFFSCREEN_CANCELLED);
    await second;
    expect(canvas).toMatchObject({ width: 192, height: 240 });
    expect(read).toHaveBeenCalledExactlyOnceWith(blob);
    expect(create).not.toHaveBeenCalled();
    expect(cancelled).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });

  it("객체 URL만 가능한 환경에서 렌더 도중 캐시를 비워도 완료 후 한 번만 해제한다", async () => {
    vi.stubGlobal("FileReader", undefined);
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:hair");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const encoded = deferred<Blob>();
    const url = encodeCharacterShaperCanvas({ toBlob: (finish) => { void encoded.promise.then(finish); } });
    const cache = new CharacterShaperThumbnailCache(1);
    cache.set("hair", url);
    cache.clear();
    expect(create).not.toHaveBeenCalled();
    const blob = new Blob(["hair"], { type: "image/webp" });
    encoded.resolve(blob);
    await expect(url).resolves.toBe("blob:hair");
    expect(create).toHaveBeenCalledExactlyOnceWith(blob);
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:hair");
  });

  it("비동기 변환에 실패하면 기존 WebP와 PNG 순서로 복구한다", async () => {
    vi.stubGlobal("FileReader", class {});
    const toDataURL = vi.fn().mockReturnValueOnce("data:,").mockReturnValueOnce("data:image/png,face");
    const toBlob = vi.fn((finish: BlobCallback) => finish(null));
    await expect(encodeCharacterShaperCanvas({ toBlob, toDataURL })).resolves.toBe("data:image/png,face");
    expect(toBlob).toHaveBeenCalledOnce();
    expect(toDataURL.mock.calls).toEqual([["image/webp", 0.9], ["image/png"]]);
  });

  it("요청을 한 줄로 세워 차례로, 한 번에 하나씩 실행한다", async () => {
    const log: string[] = [];
    let running = 0;
    let overlap = 0;
    const gates = [deferred<void>(), deferred<void>(), deferred<void>()];
    const jobs = gates.map((gate, index) => enqueueCharacterShaperOffscreenJob(async () => {
      running += 1;
      overlap = Math.max(overlap, running);
      log.push(`start:${index}`);
      await gate.promise;
      log.push(`end:${index}`);
      running -= 1;
      return index;
    }, { idle: index === 1 }));
    // 뒤 작업을 먼저 풀어도 앞 작업이 끝나기 전에는 시작하지 않는다.
    gates[2].resolve();
    gates[1].resolve();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(log).toEqual(["start:0"]);
    gates[0].resolve();
    await expect(Promise.all(jobs)).resolves.toEqual([0, 1, 2]);
    expect(log).toEqual(["start:0", "end:0", "start:1", "end:1", "start:2", "end:2"]);
    expect(overlap).toBe(1);
  });

  it("시작 전에 취소된 요청은 그리지 않고 건너뛰며, 오류가 나도 큐는 이어진다", async () => {
    const ran: number[] = [];
    const blocker = deferred<void>();
    const first = enqueueCharacterShaperOffscreenJob(async () => {
      await blocker.promise;
      ran.push(0);
      throw new Error("렌더 실패");
    });
    const controller = new AbortController();
    const cancelled = enqueueCharacterShaperOffscreenJob(() => {
      ran.push(1);
      return 1;
    }, { signal: controller.signal });
    const last = enqueueCharacterShaperOffscreenJob(() => {
      ran.push(2);
      return 2;
    });
    controller.abort();
    blocker.resolve();
    await expect(first).rejects.toThrow("렌더 실패");
    await expect(cancelled).resolves.toBe(CHARACTER_SHAPER_OFFSCREEN_CANCELLED);
    await expect(last).resolves.toBe(2);
    expect(ran).toEqual([0, 2]);
  });

  it("캐시는 LRU 로 밀어내고 밀려난 객체 URL 을 해제한다", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const cache = new CharacterShaperThumbnailCache(2);
    cache.set("a", Promise.resolve("blob:a"));
    cache.set("b", Promise.resolve("blob:b"));
    // a 를 읽어 가장 최근으로 올리면 다음에 밀려나는 것은 b 다.
    expect(cache.get("a")).toBeDefined();
    cache.set("c", Promise.resolve("blob:c"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(cache.get("b")).toBeUndefined();
    expect(cache.size).toBe(2);
    expect(revoke).toHaveBeenCalledWith("blob:b");
    cache.delete("a");
    cache.clear();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(revoke.mock.calls.map(([url]) => url).sort()).toEqual(["blob:a", "blob:b", "blob:c"]);
    expect(cache.size).toBe(0);
  });

  it("브라우저가 WebGL2 생성을 거부하면 다른 카드도 도해로 바꾸고 같은 시도를 반복하지 않는다", () => {
    const getContext = vi.fn(() => null);
    const createElement = vi.fn(() => ({ getContext }));
    const error = vi.spyOn(console, "error");
    vi.stubGlobal("document", { createElement });
    const size = { width: 240, height: 300 };
    expect(acquireCharacterShaperOffscreenRenderer(size)).toBeNull();
    expect(acquireCharacterShaperOffscreenRenderer(size)).toBeNull();
    expect(createElement).toHaveBeenCalledOnce();
    expect(getContext).toHaveBeenCalledExactlyOnceWith("webgl2", expect.objectContaining({ alpha: true, antialias: true }));
    expect(error).not.toHaveBeenCalled();
    allowCharacterShaperOffscreenRetry();
    allowCharacterShaperOffscreenRetry();
    expect(acquireCharacterShaperOffscreenRenderer(size)).toBeNull();
    expect(acquireCharacterShaperOffscreenRenderer(size)).toBeNull();
    expect(getContext).toHaveBeenCalledTimes(2);
    resetCharacterShaperOffscreenRenderer();
    expect(acquireCharacterShaperOffscreenRenderer(size)).toBeNull();
    expect(getContext).toHaveBeenCalledTimes(3);
  });

  it("생성 실패 후 재시도는 정상 컨텍스트를 유지하고 잃어버린 컨텍스트만 교체한다", () => {
    const size = { width: 192, height: 240 };
    const isContextLost = vi.fn(() => false);
    const context = { createVertexArray: vi.fn(), isContextLost };
    const getContext = vi.fn((): typeof context | null => context).mockReturnValueOnce(null);
    vi.stubGlobal("document", { createElement: () => ({ getContext }) });
    expect(acquireCharacterShaperOffscreenRenderer(size)).toBeNull();
    allowCharacterShaperOffscreenRetry();
    const recovered = acquireCharacterShaperOffscreenRenderer(size);
    expect(recovered).toBeTruthy();
    allowCharacterShaperOffscreenRetry();
    expect(acquireCharacterShaperOffscreenRenderer(size)).toBe(recovered);
    expect(recovered?.dispose).not.toHaveBeenCalled();
    isContextLost.mockReturnValueOnce(true);
    const replacement = acquireCharacterShaperOffscreenRenderer(size);
    expect(replacement).toBeTruthy();
    expect(replacement).not.toBe(recovered);
    expect(recovered?.dispose).toHaveBeenCalledOnce();
    expect(recovered?.forceContextLoss).not.toHaveBeenCalled();
    expect(getContext).toHaveBeenCalledTimes(3);
  });

  it("WebGL 이 없는 환경(문서 없음)에서는 렌더러 없이 null 을 돌려준다", () => {
    expect(acquireCharacterShaperOffscreenRenderer({ width: 240, height: 300 })).toBeNull();
  });
});
