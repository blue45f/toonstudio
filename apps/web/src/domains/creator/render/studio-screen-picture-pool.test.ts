import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

type Pool = typeof import("./studio-screen-picture-pool");
type Entry = import("./studio-screen-picture-pool").StudioScreenPictureEntry;

interface Decode {
  readonly area: readonly number[];
  readonly size: readonly [width: number, height: number];
  readonly finish: () => Promise<FakeBitmap>;
  readonly fail: () => Promise<void>;
}
interface FakeBitmap { readonly width: number; readonly height: number; readonly close: () => void; isClosed: boolean }

const decodes: Decode[] = [];
let pool: Pool;

/** 푸는 일을 하나씩 손으로 끝내는 `createImageBitmap`. */
function fakeCreateImageBitmap(_blob: Blob, x: number, y: number, width: number, height: number, options: ImageBitmapOptions): Promise<FakeBitmap> {
  return new Promise((resolve, reject) => {
    const size = [options.resizeWidth ?? width, options.resizeHeight ?? height] as const;
    const settled = async (end: () => void) => { end(); for (let turn = 0; turn < 6; turn += 1) await Promise.resolve(); };
    decodes.push({
      area: [x, y, width, height], size,
      finish: async () => {
        const bitmap: FakeBitmap = { width: size[0], height: size[1], isClosed: false, close: () => { bitmap.isClosed = true; } };
        await settled(() => { resolve(bitmap); });
        return bitmap;
      },
      fail: () => settled(() => { reject(new Error("풀지 못함")); }),
    });
  });
}

const flushMicrotasks = async () => { for (let turn = 0; turn < 6; turn += 1) await Promise.resolve(); };

function entry(width: number, height: number, wanted: number): Entry & { readonly notify: Mock<() => void> } {
  return {
    src: "data:image/png;base64,AAAA", width, height, wanted, notify: vi.fn<() => void>(),
    base: null, detail: null, need: null, request: null, made: null, making: null, isFailed: false, blob: null,
  };
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  decodes.length = 0;
  vi.stubGlobal("createImageBitmap", vi.fn(fakeCreateImageBitmap));
  pool = await import("./studio-screen-picture-pool");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** 8000×6000 원본을 배율 1에서 800×600 화소로 놓은 그림. 혼자서도 화면용 그림을 켠다. */
const large = () => entry(8000, 6000, 480_000);

async function ready(...items: Entry[]) {
  const removes = items.map((item) => pool.addStudioScreenPicture(item));
  await flushMicrotasks();
  while (decodes.some((_, index) => index >= done)) await decodes[done++]!.finish();
  return removes;
}
let done = 0;
beforeEach(() => { done = 0; });

describe("PNG 머리", () => {
  const png = (bytes: readonly number[]) => `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
  const head = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52];

  it("원본 크기를 읽는다", () => {
    expect(pool.readStudioPngSize(png([...head, 0, 0, 0x12, 0x34, 0, 1, 0, 2, 8, 6, 0, 0, 0]))).toEqual({ width: 0x1234, height: 0x10002 });
  });

  it("PNG가 아니거나 깨졌으면 null이다", () => {
    const size = [0, 0, 1, 0, 0, 0, 1, 0];
    expect(pool.readStudioPngSize("data:image/jpeg;base64,/9j/4AAQ")).toBeNull();
    expect(pool.readStudioPngSize("blob:https://example.test/1")).toBeNull();
    expect(pool.readStudioPngSize("data:image/png;base64,!!")).toBeNull();
    expect(pool.readStudioPngSize(png(head))).toBeNull();
    expect(pool.readStudioPngSize(png([0x89, 0x50, 0x4e, 0x48, ...head.slice(4), ...size]))).toBeNull();
    expect(pool.readStudioPngSize(png([...head.slice(0, 12), 0x49, 0x44, 0x41, 0x54, ...size]))).toBeNull();
    expect(pool.readStudioPngSize(png([...head, 0, 0, 0, 0, 0, 0, 1, 0]))).toBeNull();
    expect(pool.readStudioPngSize(png([...head, 0, 0, 1, 0, 0, 0, 0, 0]))).toBeNull();
  });

  it("작은 그림과 createImageBitmap이 없는 환경은 맡지 않는다", () => {
    expect(pool.isStudioScreenPictureCandidate({ width: 512, height: 512 })).toBe(true);
    expect(pool.isStudioScreenPictureCandidate({ width: 512, height: 511 })).toBe(false);
    expect(pool.isStudioScreenPictureCandidate(null)).toBe(false);
    vi.stubGlobal("createImageBitmap", undefined);
    expect(pool.isStudioScreenPictureCandidate({ width: 9000, height: 9000 })).toBe(false);
  });
});

describe("바탕", () => {
  it("그림이 적으면 아무것도 만들지 않고 바로 보인다", async () => {
    const small = entry(5000, 6000, 480_000);
    pool.addStudioScreenPicture(small);
    await flushMicrotasks();
    expect(decodes).toEqual([]);
    expect(pool.isStudioScreenPictureReady(small)).toBe(true);
  });

  it("합이 한도를 넘으면 모두의 바탕을 만들 때까지 기다린다", async () => {
    const [first, second] = [entry(5000, 4000, 480_000), entry(4000, 4000, 480_000)];
    pool.addStudioScreenPicture(first);
    expect(pool.isStudioScreenPictureReady(first)).toBe(true);
    pool.addStudioScreenPicture(second);
    expect(pool.isStudioScreenPictureReady(first)).toBe(false);
    await flushMicrotasks();
    expect(decodes.map(({ area, size }) => [area, size])).toEqual([
      [[0, 0, 5000, 4000], [775, 620]],
      [[0, 0, 4000, 4000], [693, 693]],
    ]);
    const bitmap = await decodes[0]!.finish();
    expect(first.base).toMatchObject({ bitmap, area: { x: 0, y: 0, width: 5000, height: 4000 } });
    expect(pool.isStudioScreenPictureReady(first)).toBe(true);
    expect(pool.isStudioScreenPictureReady(second)).toBe(false);
    expect(first.notify).toHaveBeenCalled();
  });

  it("바탕은 원본보다 크게 만들지 않고, 한 장은 400만 화소까지 만든다", async () => {
    await ready(entry(6000, 6000, 1e9), entry(600, 500, 1e9));
    expect(decodes.map(({ size }) => size)).toEqual([[2048, 2048], [600, 500]]);
  });

  it("페이지의 바탕을 모두 합쳐 한도의 절반을 넘지 않게 고르게 줄인다", async () => {
    const items = Array.from({ length: 32 }, () => entry(4096, 4096, 4_194_304));
    await ready(...items);
    // 32장이 400만 화소씩을 바라지만 자리는 6,700만 화소다. 넓이를 절반으로 줄인다.
    expect(new Set(decodes.map(({ size }) => size.join("x")))).toEqual(new Set(["1448x1448"]));
    expect(items.reduce((sum, { base }) => sum + (base?.bitmap.width ?? 0) * (base?.bitmap.height ?? 0), 0)).toBeLessThanOrEqual(67_108_864 * 1.001);
  });

  it("세 장씩 만들고, 만들지 못한 그림은 원본으로 보인다", async () => {
    const items = Array.from({ length: 5 }, large);
    items.forEach((item) => pool.addStudioScreenPicture(item));
    await flushMicrotasks();
    expect(decodes).toHaveLength(3);
    await decodes[1]!.fail();
    expect(decodes).toHaveLength(4);
    expect(items[1]).toMatchObject({ base: null, isFailed: true });
    expect(pool.isStudioScreenPictureReady(items[1]!)).toBe(true);
    await decodes[0]!.finish();
    await decodes[2]!.finish();
    expect(decodes).toHaveLength(5);
    await decodes[3]!.finish();
    await decodes[4]!.finish();
    // 실패한 그림을 되풀이하지 않는다.
    expect(decodes).toHaveLength(5);
  });

  it.each([
    { name: "메모리가 작은 기기에서는 한 장씩, 절반만 쥔다", deviceMemory: 4, parallel: 1, side: 1448 },
    { name: "메모리가 넉넉한 기기에서는 세 장씩 만든다", deviceMemory: 8, parallel: 3, side: 2048 },
  ])("$name", async ({ deviceMemory, parallel, side }) => {
    vi.stubGlobal("navigator", { deviceMemory });
    const items = Array.from({ length: 16 }, () => entry(4096, 4096, 4_194_304));
    items.forEach((item) => pool.addStudioScreenPicture(item));
    await flushMicrotasks();
    expect(decodes.map(({ size }) => size)).toEqual(Array.from({ length: parallel }, () => [side, side]));
  });

  it("아주 납작한 그림도 한 줄은 남긴다", async () => {
    await ready(large(), entry(32_000, 20, 100));
    expect(decodes[1]!.size).toEqual([400, 1]);
  });

  it("푸는 동안 놓은 그림은 쓰지 않고 닫는다", async () => {
    const item = large();
    const remove = pool.addStudioScreenPicture(item);
    await flushMicrotasks();
    remove();
    item.notify.mockClear();
    const bitmap = await decodes[0]!.finish();
    expect(bitmap.isClosed).toBe(true);
    expect(item.base).toBeNull();
    expect(item.notify).not.toHaveBeenCalled();
  });

  it("푸는 동안 놓았다가 다시 맡으면 먼저 끝난 것을 쓰고 나중 것은 닫는다", async () => {
    const item = large();
    const remove = pool.addStudioScreenPicture(item);
    await flushMicrotasks();
    remove();
    pool.addStudioScreenPicture(item);
    await flushMicrotasks();
    const first = await decodes[0]!.finish();
    expect(item.base?.bitmap).toBe(first);
    const second = await decodes[1]!.finish();
    expect(item.base?.bitmap).toBe(first);
    expect([first.isClosed, second.isClosed]).toEqual([false, true]);
  });

  it("그림이 줄어 한도 아래로 내려가면 쥔 것을 놓고 원본으로 돌아간다", async () => {
    const [first, second] = [entry(5000, 4000, 480_000), entry(4000, 4000, 480_000)];
    const [, removeSecond] = await ready(first, second);
    const bitmap = first.base?.bitmap as unknown as FakeBitmap;
    first.notify.mockClear();
    removeSecond!();
    expect(bitmap.isClosed).toBe(true);
    expect(first.base).toBeNull();
    expect(pool.isStudioScreenPictureReady(first)).toBe(true);
    expect(first.notify).toHaveBeenCalledOnce();
  });
});

describe("자세한 그림", () => {
  const whole = { x: 0, y: 0, width: 8000, height: 6000 };

  it("화면이 멎으면 보이는 곳의 둘레까지 만든다", async () => {
    const item = large();
    await ready(item);
    pool.noteStudioPictureNeed(item, { area: { x: 1000, y: 1000, width: 2000, height: 1000 }, share: 0.4 });
    vi.advanceTimersByTime(149);
    expect(decodes).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(decodes[1]).toMatchObject({ area: [500, 750, 3000, 1500], size: [1200, 600] });
    item.notify.mockClear();
    const bitmap = await decodes[1]!.finish();
    expect(item.detail).toMatchObject({ bitmap, area: { x: 500, y: 750, width: 3000, height: 1500 }, share: 0.4 });
    expect(item.notify).toHaveBeenCalledOnce();
  });

  it("그림의 가장자리를 넘지 않는다", async () => {
    const item = large();
    await ready(item);
    pool.noteStudioPictureNeed(item, { area: { x: 0, y: 5000, width: 8000, height: 1000 }, share: 0.3 });
    vi.advanceTimersByTime(150);
    expect(decodes[1]!.area).toEqual([0, 4750, 8000, 1250]);
  });

  it("움직이는 동안에는 미루되 0.6초마다 한 번은 만든다", async () => {
    const item = large();
    await ready(item);
    for (let step = 0; step < 5; step += 1) {
      pool.noteStudioPictureNeed(item, { area: { x: step, y: 0, width: 100, height: 100 }, share: 1 });
      vi.advanceTimersByTime(100);
    }
    expect(decodes).toHaveLength(1);
    pool.noteStudioPictureNeed(item, { area: { x: 9, y: 0, width: 100, height: 100 }, share: 1 });
    vi.advanceTimersByTime(99);
    expect(decodes).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(decodes).toHaveLength(2);
  });

  it("덮고 있고 충분히 자세하면 다시 만들지 않는다", async () => {
    const item = large();
    await ready(item);
    const need = { area: { x: 1000, y: 1000, width: 2000, height: 1000 }, share: 0.4 };
    pool.noteStudioPictureNeed(item, need);
    vi.advanceTimersByTime(150);
    // 만드는 중에도 같은 것을 또 청하지 않는다.
    pool.noteStudioPictureNeed(item, need);
    vi.advanceTimersByTime(1000);
    expect(decodes).toHaveLength(2);
    await decodes[1]!.finish();
    pool.noteStudioPictureNeed(item, { area: { x: 500, y: 750, width: 3000, height: 1500 }, share: 0.57 });
    pool.noteStudioPictureNeed(item, { area: { x: 600, y: 800, width: 100, height: 100 }, share: 0.2 });
    vi.advanceTimersByTime(1000);
    expect(decodes).toHaveLength(2);
    pool.noteStudioPictureNeed(item, { area: { x: 499, y: 750, width: 100, height: 100 }, share: 0.4 });
    vi.advanceTimersByTime(150);
    expect(decodes).toHaveLength(3);
    pool.noteStudioPictureNeed(item, { area: { x: 499, y: 750, width: 100, height: 100 }, share: 0.6 });
    vi.advanceTimersByTime(150);
    expect(decodes).toHaveLength(4);
  });

  it("푸는 사이에 다른 곳을 청하면 먼저 것은 버리고 앞의 그림을 계속 쓴다", async () => {
    const item = large();
    await ready(item);
    pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 1000, height: 1000 }, share: 0.5 });
    vi.advanceTimersByTime(150);
    const first = await decodes[1]!.finish();
    pool.noteStudioPictureNeed(item, { area: { x: 3000, y: 0, width: 1000, height: 1000 }, share: 0.5 });
    vi.advanceTimersByTime(150);
    pool.noteStudioPictureNeed(item, { area: { x: 6000, y: 0, width: 1000, height: 1000 }, share: 0.5 });
    vi.advanceTimersByTime(150);
    const outdated = await decodes[2]!.finish();
    expect(outdated.isClosed).toBe(true);
    expect(item.detail?.bitmap).toBe(first);
    expect(first.isClosed).toBe(false);
    const last = await decodes[3]!.finish();
    expect(item.detail?.bitmap).toBe(last);
    expect(first.isClosed).toBe(true);
  });

  it("만들지 못해도 바탕을 계속 쓰고 되풀이하지 않는다", async () => {
    const item = large();
    await ready(item);
    const need = { area: { x: 0, y: 0, width: 1000, height: 1000 }, share: 0.5 };
    pool.noteStudioPictureNeed(item, need);
    vi.advanceTimersByTime(150);
    await decodes[1]!.fail();
    pool.noteStudioPictureNeed(item, need);
    vi.advanceTimersByTime(1000);
    expect(decodes).toHaveLength(2);
    expect(item).toMatchObject({ detail: null, isFailed: false });
    expect(item.base).not.toBeNull();
  });

  it("다른 그림을 만들 때 이미 충분한 그림은 다시 만들지 않는다", async () => {
    const [first, second] = [large(), large()];
    await ready(first, second);
    pool.noteStudioPictureNeed(first, { area: { x: 0, y: 0, width: 1000, height: 1000 }, share: 0.5 });
    vi.advanceTimersByTime(150);
    const kept = await decodes[2]!.finish();
    pool.noteStudioPictureNeed(second, { area: { x: 3000, y: 0, width: 1000, height: 1000 }, share: 0.5 });
    vi.advanceTimersByTime(150);
    await flushMicrotasks();
    expect(decodes).toHaveLength(4);
    expect(first.detail?.bitmap).toBe(kept);
  });

  it("만드는 사이에 바탕으로 충분해지면 만든 것을 쓰지 않는다", async () => {
    const item = large();
    await ready(item);
    pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 1000, height: 1000 }, share: 0.5 });
    vi.advanceTimersByTime(150);
    pool.noteStudioPictureNeed(item, null);
    vi.advanceTimersByTime(150);
    expect((await decodes[1]!.finish()).isClosed).toBe(true);
    expect(item.detail).toBeNull();
  });

  it("그림을 놓으면 바탕과 자세한 그림을 모두 닫는다", async () => {
    const item = large();
    const [remove] = await ready(item);
    pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 1000, height: 1000 }, share: 0.5 });
    vi.advanceTimersByTime(150);
    const detail = await decodes[1]!.finish();
    const base = item.base?.bitmap as unknown as FakeBitmap;
    remove!();
    expect([base.isClosed, detail.isClosed]).toEqual([true, true]);
    expect(item).toMatchObject({ base: null, detail: null });
  });

  it("바탕으로 충분해지면 놓는다", async () => {
    const item = large();
    await ready(item);
    pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 1000, height: 1000 }, share: 0.5 });
    vi.advanceTimersByTime(150);
    const bitmap = await decodes[1]!.finish();
    pool.noteStudioPictureNeed(item, null);
    expect(bitmap.isClosed).toBe(false);
    vi.advanceTimersByTime(150);
    expect(bitmap.isClosed).toBe(true);
    expect(item).toMatchObject({ detail: null, request: null });
    pool.noteStudioPictureNeed(item, null);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("자리가 모자라면 모두 고르게 덜 자세히 만든다", async () => {
    const items = Array.from({ length: 6 }, large);
    await ready(...items);
    // 저마다 4,800만 화소를 바라지만 남은 자리는 1억 3,100만 화소쯤이다.
    for (const item of items) pool.noteStudioPictureNeed(item, { area: whole, share: 1 });
    vi.advanceTimersByTime(150);
    await flushMicrotasks();
    const base = items.reduce((sum, item) => sum + (item.base?.bitmap.width ?? 0) * (item.base?.bitmap.height ?? 0), 0);
    const scale = Math.sqrt((134_217_728 - base) / (6 * 48_000_000));
    expect(decodes[6]!.size).toEqual([Math.round(8000 * scale), Math.round(6000 * scale)]);
    // 덜 자세해도 같은 것을 다시 청하지 않는다.
    while (decodes.length > done) await decodes[done++]!.finish();
    for (const item of items) pool.noteStudioPictureNeed(item, { area: whole, share: 1 });
    vi.advanceTimersByTime(1000);
    expect(decodes).toHaveLength(12);
  });
});

describe("만드는 차례", () => {
  it("자세한 그림은 위에 놓인 것부터 만든다", async () => {
    const items = Array.from({ length: 5 }, large);
    await ready(...items);
    const begun = decodes.length;
    items.forEach((item, index) => pool.noteStudioPictureNeed(item, { area: { x: 1000 * index, y: 0, width: 100, height: 6000 }, share: 1 }));
    vi.advanceTimersByTime(150);
    await flushMicrotasks();
    for (let at = begun; at < begun + 5; at += 1) await decodes[at]!.finish();
    expect(decodes.slice(begun).map(({ area }) => Math.round((area[0] ?? 0) / 1000))).toEqual([4, 3, 2, 1, 0]);
  });
});

describe("다시 그리기", () => {
  it.each([
    { name: "오래 걸리면 그 세 배", cost: 400, rest: 1200 },
    { name: "금방 그리면 0.5초", cost: 10, rest: 500 },
  ])("이어서 만들어지면 다시 그린 뒤 쉬었다가 모아서 알린다: $name", async ({ cost, rest }) => {
    vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, cost));
    const items = Array.from({ length: 6 }, large);
    items.forEach((item) => pool.addStudioScreenPicture(item));
    await flushMicrotasks();
    items.forEach((item) => item.notify.mockClear());
    const told = () => items.map(({ notify }) => notify.mock.calls.length);
    await decodes[0]!.finish();
    expect(told()).toEqual([1, 0, 0, 0, 0, 0]);
    // 그리는 동안과 쉬는 동안에 끝난 것은 모아 둔다.
    await decodes[1]!.finish();
    vi.advanceTimersByTime(cost + rest - 5);
    await decodes[2]!.finish();
    expect(told()).toEqual([1, 0, 0, 0, 0, 0]);
    vi.advanceTimersByTime(10);
    await decodes[3]!.finish();
    expect(told()).toEqual([1, 1, 1, 1, 0, 0]);
    // 다 만들었으면 쉬지 않고, 그리던 화면이 끝나는 대로 알린다.
    await decodes[4]!.finish();
    await decodes[5]!.finish();
    expect(told()).toEqual([1, 1, 1, 1, 0, 0]);
    vi.advanceTimersByTime(cost + 1);
    expect(told()).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it("출력이 기다리는 동안에는 바탕 없이도 보인다", async () => {
    const item = large();
    pool.addStudioScreenPicture(item);
    expect(pool.isStudioScreenPictureReady(item)).toBe(false);
    item.notify.mockClear();
    const release = pool.holdStudioScreenPictures();
    const releaseOther = pool.holdStudioScreenPictures();
    expect(item.notify).toHaveBeenCalled();
    release();
    release();
    expect(pool.isStudioScreenPictureReady(item)).toBe(true);
    releaseOther();
    expect(pool.isStudioScreenPictureReady(item)).toBe(false);
  });
});
