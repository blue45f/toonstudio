import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

type Pool = typeof import("./studio-screen-picture-pool");
type User = import("./studio-screen-picture-pool").StudioScreenPictureUser;
type TestUser = User & { readonly notify: Mock<() => void> };

interface Decode {
  readonly area: readonly number[];
  readonly size: readonly [width: number, height: number];
  readonly finish: () => Promise<FakeBitmap>;
  readonly fail: () => Promise<void>;
}
interface FakeBitmap { readonly width: number; readonly height: number; readonly close: () => void; isClosed: boolean }

const decodes: Decode[] = [];
/** 푼 그림 모두. */
const bitmaps: FakeBitmap[] = [];
let peakLivePixels = 0;
const livePixels = () => bitmaps.filter(({ isClosed }) => !isClosed).reduce((total, bitmap) => total + bitmap.width * bitmap.height, 0);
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
        bitmaps.push(bitmap);
        peakLivePixels = Math.max(peakLivePixels, livePixels());
        await settled(() => { resolve(bitmap); });
        return bitmap;
      },
      fail: () => settled(() => { reject(new Error("풀지 못함")); }),
    });
  });
}

const flushMicrotasks = async () => { for (let turn = 0; turn < 6; turn += 1) await Promise.resolve(); };

let made = 0;
/** 저마다 다른 그림을 그리는 노드. */
function picture(width: number, height: number, wanted: number): TestUser {
  made += 1;
  return { src: `data:image/png;base64,${btoa(`그림 ${made}`.replace(/\W/g, "-"))}`, width, height, wanted, need: undefined, notify: vi.fn<() => void>() };
}
/** `user`와 같은 그림을 그리는 다른 노드. */
const copyOf = (user: User, wanted = user.wanted): TestUser => ({ ...user, wanted, need: undefined, notify: vi.fn<() => void>() });
const baseOf = (user: User) => pool.studioScreenPictureSheets(user).base;
const detailOf = (user: User) => pool.studioScreenPictureSheets(user).detail;
const pixelsOf = (sheet: { readonly bitmap: ImageBitmap } | null) => (sheet ? sheet.bitmap.width * sheet.bitmap.height : 0);
const closed = (sheet: { readonly bitmap: ImageBitmap } | null) => (sheet?.bitmap as unknown as FakeBitmap).isClosed;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  decodes.length = 0;
  bitmaps.length = 0;
  peakLivePixels = 0;
  vi.stubGlobal("createImageBitmap", vi.fn(fakeCreateImageBitmap));
  pool = await import("./studio-screen-picture-pool");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** 8000×6000 원본을 배율 1에서 800×600 화소로 놓은 그림. 혼자서도 화면용 그림을 켠다. */
const large = () => picture(8000, 6000, 480_000);

async function ready(...items: User[]) {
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

describe("잠시 쥐는 그림", () => {
  it("화소를 만들기 전에 사라진 원본들까지 무제한 붙잡지 않는다", async () => {
    const active = large();
    const first = picture(800, 800, 1000);
    const [, leaveFirst] = await ready(active, first);
    const original = baseOf(first)!;
    leaveFirst!();
    // 이 노드들은 풀기도 전에 떠난다. 화소 예산만으로는 쫓아낼 수 없다.
    for (let index = 0; index < 32; index++) {
      const leave = pool.addStudioScreenPicture(picture(800, 800, 1000));
      leave();
    }
    expect(closed(original)).toBe(true);
    expect(pool.isStudioScreenPictureReady(active)).toBe(true);
  });
});

describe("바탕", () => {
  it("그림이 적으면 아무것도 만들지 않고 바로 보인다", async () => {
    const small = picture(5000, 6000, 480_000);
    pool.addStudioScreenPicture(small);
    await flushMicrotasks();
    expect(decodes).toEqual([]);
    expect(pool.isStudioScreenPictureReady(small)).toBe(true);
  });

  it("합이 한도를 넘으면 모두의 바탕을 만들 때까지 기다린다", async () => {
    const [first, second] = [picture(5000, 4000, 480_000), picture(4000, 4000, 480_000)];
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
    expect(baseOf(first)).toMatchObject({ bitmap, area: { x: 0, y: 0, width: 5000, height: 4000 } });
    expect(pool.isStudioScreenPictureReady(first)).toBe(true);
    expect(pool.isStudioScreenPictureReady(second)).toBe(false);
    expect(first.notify).toHaveBeenCalled();
  });

  it("풀이를 껐다 켠 사이에 끝난 지난 바탕은 새 청을 완료하지 않는다", async () => {
    const retained = picture(5000, 4000, 480_000);
    const firstTrigger = picture(4000, 4000, 480_000);
    pool.addStudioScreenPicture(retained);
    const removeTrigger = pool.addStudioScreenPicture(firstTrigger);
    await flushMicrotasks();
    expect(decodes).toHaveLength(2);
    // 두 디코딩이 모두 진행 중인 상태에서 임시 보존 시간이 끝나면 풀을 끈다.
    removeTrigger();
    vi.advanceTimersByTime(20_000);
    expect(pool.isStudioScreenPictureReady(retained)).toBe(true);
    // 더 큰 화면에서 다시 켠다. 첫 청의 결과는 이 화면의 새 청과 다르다.
    retained.wanted = 2_000_000;
    pool.addStudioScreenPicture(picture(4200, 4000, 480_000));
    await flushMicrotasks();
    expect(decodes).toHaveLength(3);
    expect(decodes[2]!.area).toEqual(decodes[0]!.area);
    expect(decodes[2]!.size).not.toEqual(decodes[0]!.size);
    const obsolete = await decodes[0]!.finish();
    expect(obsolete.isClosed).toBe(true);
    expect(baseOf(retained)).toBeNull();
    expect(pool.isStudioScreenPictureReady(retained)).toBe(false);
    const current = await decodes[2]!.finish();
    expect(current.isClosed).toBe(false);
    expect(baseOf(retained)?.bitmap).toBe(current);
    expect(pool.isStudioScreenPictureReady(retained)).toBe(true);
    expect((await decodes[1]!.finish()).isClosed).toBe(true);
    for (let index = 3; index < decodes.length; index += 1) await decodes[index]!.finish();
  });

  it("바탕은 원본보다 크게 만들지 않고, 한 장은 1,600만 화소까지 만든다", async () => {
    await ready(picture(6000, 6000, 1e9), picture(600, 500, 1e9));
    expect(decodes.map(({ size }) => size)).toEqual([[4096, 4096], [600, 500]]);
  });

  it("원본이 작아 더 두지 못하는 그림은 다른 그림의 몫을 줄이지 않는다", async () => {
    // 네 장은 100만 화소가 전부인데 크게 놓였다. 나머지 네 장은 바라는 만큼 만들고도 자리가 남는다.
    const items = [...Array.from({ length: 4 }, () => picture(1024, 1024, 16_777_216)), ...Array.from({ length: 4 }, () => picture(8192, 8192, 12_582_912))];
    await ready(...items);
    expect(decodes.map(({ size }) => size[0])).toEqual([1024, 1024, 1024, 1024, 3547, 3547, 3547, 3547]);
  });

  it("작게 놓았던 그림을 한참 키우면 바탕을 크게 다시 만든다", async () => {
    const item = picture(8000, 6000, 30_000);
    await ready(item);
    const small = baseOf(item);
    expect(decodes[0]!.size).toEqual([200, 150]);
    // 두 배로 키운 것은 멎은 뒤에 자세한 그림이 채운다.
    pool.resizeStudioScreenPicture(item, 120_000);
    vi.advanceTimersByTime(1000);
    expect(decodes).toHaveLength(1);
    pool.resizeStudioScreenPicture(item, 1_920_000);
    vi.advanceTimersByTime(149);
    expect(decodes).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await flushMicrotasks();
    expect(decodes[1]!.size).toEqual([1600, 1200]);
    expect(closed(small)).toBe(false);
    await decodes[1]!.finish();
    expect(closed(small)).toBe(true);
    expect(pixelsOf(baseOf(item))).toBe(1_920_000);
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    expect(decodes).toHaveLength(2);
  });

  it("그림을 지웠다가 훨씬 크게 다시 놓아도 바탕을 크게 다시 만든다", async () => {
    const item = picture(8000, 6000, 30_000);
    const [remove] = await ready(item);
    remove!();
    await ready(copyOf(item, 1_920_000));
    expect(decodes.map(({ size }) => size)).toEqual([[200, 150], [1600, 1200]]);
  });

  it("페이지의 바탕을 모두 합쳐 한도의 절반을 넘지 않게 고르게 줄인다", async () => {
    const items = Array.from({ length: 32 }, () => picture(4096, 4096, 4_194_304));
    await ready(...items);
    // 32장이 400만 화소씩을 바라지만 자리는 6,700만 화소다. 넓이를 절반으로 줄인다.
    expect(new Set(decodes.map(({ size }) => size.join("x")))).toEqual(new Set(["1448x1448"]));
    expect(items.reduce((sum, item) => sum + pixelsOf(baseOf(item)), 0)).toBeLessThanOrEqual(67_108_864 * 1.001);
  });

  it("세 장씩 만들고, 만들지 못한 그림은 원본으로 보인다", async () => {
    const items = Array.from({ length: 5 }, large);
    items.forEach((item) => pool.addStudioScreenPicture(item));
    await flushMicrotasks();
    expect(decodes).toHaveLength(3);
    await decodes[1]!.fail();
    expect(decodes).toHaveLength(4);
    expect(baseOf(items[1]!)).toBeNull();
    expect(pool.isStudioScreenPictureReady(items[1]!)).toBe(true);
    await decodes[0]!.finish();
    await decodes[2]!.finish();
    expect(decodes).toHaveLength(5);
    await decodes[3]!.finish();
    await decodes[4]!.finish();
    // 실패한 그림을 되풀이하지 않는다.
    expect(decodes).toHaveLength(5);
  });

  it("만들지 못한 그림도 껐다가 다시 켜면 새로 만든다", async () => {
    const [first, second] = [picture(5000, 4000, 480_000), picture(4000, 4000, 480_000)];
    pool.addStudioScreenPicture(first);
    const removeSecond = pool.addStudioScreenPicture(second);
    await flushMicrotasks();
    await decodes[0]!.fail();
    await decodes[1]!.finish();
    removeSecond();
    vi.advanceTimersByTime(20_000);
    pool.addStudioScreenPicture(copyOf(second));
    await flushMicrotasks();
    expect(decodes).toHaveLength(4);
    expect(decodes[2]!.area).toEqual(decodes[0]!.area);
  });

  it.each([
    { name: "메모리가 작은 기기에서는 한 장씩, 절반만 쥔다", navigator: { deviceMemory: 4, maxTouchPoints: 0 }, parallel: 1, side: 1448 },
    { name: "메모리가 넉넉한 기기에서는 세 장씩 만든다", navigator: { deviceMemory: 8, maxTouchPoints: 10 }, parallel: 3, side: 2048 },
    { name: "메모리를 알리지 않는 브라우저에서 손가락으로 쓰는 기기는 작은 기기로 본다", navigator: { maxTouchPoints: 5 }, parallel: 1, side: 1448 },
    { name: "메모리를 알리지 않는 브라우저의 다른 기기는 넉넉하다고 본다", navigator: { maxTouchPoints: 0 }, parallel: 3, side: 2048 },
  ])("$name", async ({ navigator, parallel, side }) => {
    vi.stubGlobal("navigator", navigator);
    const items = Array.from({ length: 16 }, () => picture(4096, 4096, 4_194_304));
    items.forEach((item) => pool.addStudioScreenPicture(item));
    await flushMicrotasks();
    expect(decodes.map(({ size }) => size)).toEqual(Array.from({ length: parallel }, () => [side, side]));
  });

  it("아주 납작한 그림도 한 줄은 남긴다", async () => {
    await ready(large(), picture(32_000, 20, 100));
    expect(decodes[1]!.size).toEqual([400, 1]);
  });

  it("그림이 줄어 한도 아래로 내려가면 쥔 것을 놓고 원본으로 돌아간다", async () => {
    const [first, second] = [picture(5000, 4000, 480_000), picture(4000, 4000, 480_000)];
    const [, removeSecond] = await ready(first, second);
    const sheets = [baseOf(first), baseOf(second)];
    first.notify.mockClear();
    removeSecond!();
    // 놓은 그림은 잠시 더 쥐고, 그동안에는 그림이 줄지 않은 것으로 본다.
    vi.advanceTimersByTime(19_999);
    expect(sheets.map(closed)).toEqual([false, false]);
    expect(first.notify).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(sheets.map(closed)).toEqual([true, true]);
    expect(baseOf(first)).toBeNull();
    expect(pool.isStudioScreenPictureReady(first)).toBe(true);
    expect(first.notify).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("만드는 사이에 한도 아래로 내려가면 남은 것은 풀지 않는다", async () => {
    const items = Array.from({ length: 5 }, () => picture(4000, 4000, 480_000));
    const removes = items.map((item) => pool.addStudioScreenPicture(item));
    await flushMicrotasks();
    expect(decodes).toHaveLength(3);
    removes.slice(0, 4).forEach((remove) => remove());
    vi.advanceTimersByTime(20_000);
    for (const decode of [...decodes]) await decode.finish();
    expect(decodes).toHaveLength(3);
    expect(bitmaps.every(({ isClosed }) => isClosed)).toBe(true);
    expect(pool.isStudioScreenPictureReady(items[4]!)).toBe(true);
  });

  it("하나씩 놓은 그림의 바탕도 합이 한도의 절반을 크게 넘으면 줄여 만든다", async () => {
    const items = Array.from({ length: 32 }, () => picture(4096, 4096, 4_194_304));
    for (const item of items) await ready(item);
    // 처음 열여섯 장은 바라는 만큼(2048) 만들었다가, 그 뒤에 자리를 나눈다.
    expect(decodes[0]!.size).toEqual([2048, 2048]);
    const total = items.reduce((sum, item) => sum + pixelsOf(baseOf(item)), 0);
    expect(total).toBeLessThanOrEqual(67_108_864 * 1.25 ** 2);
    expect(items.every((item) => baseOf(item) !== null && !closed(baseOf(item)))).toBe(true);
    // 줄여 만든 것으로 바꾼 뒤에는 앞의 것을 닫는다.
    expect(bitmaps.filter(({ isClosed }) => !isClosed)).toHaveLength(32);
    const begun = decodes.length;
    await flushMicrotasks();
    expect(decodes).toHaveLength(begun);
  });

  it("줄여 만들지 못하면 먼저 만든 바탕을 계속 쓰고, 다시 풀지 않는다", async () => {
    vi.stubGlobal("navigator", { deviceMemory: 4 });
    const early = Array.from({ length: 2 }, () => picture(4096, 4097, 4_194_304));
    await ready(...early);
    const sheets = early.map(baseOf);
    const more = Array.from({ length: 18 }, () => picture(4096, 4096, 4_194_304));
    more.forEach((item) => pool.addStudioScreenPicture(item));
    await flushMicrotasks();
    for (let turn = 0; turn < 40 && done < decodes.length; turn += 1) {
      const decode = decodes[done++]!;
      // 먼저 만든 두 장을 다시 푸는 것은 줄여 만드는 것이다.
      if (decode.area[3] === 4097) await decode.fail();
      else await decode.finish();
    }
    // 스무 장의 바탕과, 먼저 만든 두 장을 줄이려던 것.
    expect([done, decodes.length]).toEqual([22, 22]);
    expect(early.map(baseOf)).toEqual(sheets);
    expect(sheets.map(closed)).toEqual([false, false]);
    expect(early.every(pool.isStudioScreenPictureReady)).toBe(true);
  });
});

describe("같은 그림을 그리는 노드들", () => {
  it("바탕 하나를 함께 쓰고, 가장 크게 놓인 것에 맞춘다", async () => {
    const small = large();
    const big = copyOf(small, 1_920_000);
    await ready(small, big);
    expect(decodes.map(({ size }) => size)).toEqual([[1600, 1200]]);
    expect(baseOf(big)).toBe(baseOf(small));
    expect([small.notify, big.notify].every((notify) => notify.mock.calls.length > 0)).toBe(true);
  });

  it("그림의 합에는 한 번만 센다", async () => {
    const one = picture(5000, 6000, 480_000);
    await ready(one, copyOf(one), copyOf(one));
    expect(decodes).toEqual([]);
  });

  it("저마다 모자란 곳을 두르는 네모를 가장 자세히 만들어 함께 쓴다", async () => {
    const one = large();
    const two = copyOf(one);
    await ready(one, two);
    pool.noteStudioPictureNeed(one, { area: { x: 1000, y: 1000, width: 1000, height: 1000 }, share: 0.3 });
    pool.noteStudioPictureNeed(two, { area: { x: 3000, y: 2000, width: 1000, height: 1000 }, share: 0.5 });
    vi.advanceTimersByTime(150);
    expect(decodes).toHaveLength(2);
    expect(decodes[1]).toMatchObject({ area: [250, 500, 4500, 3000], size: [2250, 1500] });
    await decodes[1]!.finish();
    expect(detailOf(one)).toBe(detailOf(two));
    // 하나는 바탕으로 충분해져도 다른 하나에 드는 것은 남긴다.
    pool.noteStudioPictureNeed(two, null);
    vi.advanceTimersByTime(1000);
    expect(detailOf(one)).not.toBeNull();
    pool.noteStudioPictureNeed(one, null);
    vi.advanceTimersByTime(150);
    expect(detailOf(one)).toBeNull();
  });

  it("하나를 놓아도 다른 노드가 계속 쓴다", async () => {
    const one = large();
    const two = copyOf(one);
    const [removeOne] = await ready(one, two);
    removeOne!();
    removeOne!();
    vi.advanceTimersByTime(5000);
    expect(closed(baseOf(two))).toBe(false);
    expect(baseOf(one)).toBeNull();
  });
});

describe("놓은 그림을 잠시 쥐기", () => {
  it("곧바로 다시 놓으면 새로 풀지 않고 바로 보인다", async () => {
    const item = large();
    const [remove] = await ready(item);
    const { base } = pool.studioScreenPictureSheets(item);
    remove!();
    vi.advanceTimersByTime(19_000);
    const again = copyOf(item);
    // 노드가 놓이기 전, 처음 렌더할 때부터 준비된 것으로 본다.
    expect(pool.isStudioScreenPictureReady(again)).toBe(true);
    pool.addStudioScreenPicture(again);
    vi.advanceTimersByTime(5000);
    await flushMicrotasks();
    expect(baseOf(again)).toBe(base);
    expect(closed(base)).toBe(false);
    expect(decodes).toHaveLength(1);
  });

  it("확대해서 만든 자세한 그림도 이어서 쓴다", async () => {
    const [item, other] = [large(), large()];
    const [remove] = await ready(item, other);
    const need = { area: { x: 0, y: 0, width: 1000, height: 1000 }, share: 0.5 };
    pool.noteStudioPictureNeed(item, need);
    vi.advanceTimersByTime(150);
    const bitmap = await decodes[2]!.finish();
    remove!();
    const again = copyOf(item);
    pool.addStudioScreenPicture(again);
    // 새 노드가 그리기 전에 다른 그림 때문에 화면을 살펴도 놓지 않는다.
    pool.noteStudioPictureNeed(other, need);
    vi.advanceTimersByTime(150);
    expect(decodes).toHaveLength(4);
    pool.noteStudioPictureNeed(again, need);
    vi.advanceTimersByTime(1000);
    expect(detailOf(again)?.bitmap).toBe(bitmap);
    expect(decodes).toHaveLength(4);
  });

  it("푸는 동안 놓았다가 다시 놓아도 하나만 푼다", async () => {
    const item = large();
    const remove = pool.addStudioScreenPicture(item);
    await flushMicrotasks();
    remove();
    const again = copyOf(item);
    pool.addStudioScreenPicture(again);
    await flushMicrotasks();
    const bitmap = await decodes[0]!.finish();
    expect(decodes).toHaveLength(1);
    expect(baseOf(again)?.bitmap).toBe(bitmap);
  });

  it("푸는 사이에 놓고 돌아오지 않은 그림은 닫는다", async () => {
    const item = large();
    const remove = pool.addStudioScreenPicture(item);
    await flushMicrotasks();
    remove();
    item.notify.mockClear();
    vi.advanceTimersByTime(20_000);
    const bitmap = await decodes[0]!.finish();
    expect(bitmap.isClosed).toBe(true);
    expect(item.notify).not.toHaveBeenCalled();
  });

  it("아직 풀지 않은 그림을 놓으면 풀지 않는다", async () => {
    const items = Array.from({ length: 4 }, large);
    const removes = items.map((item) => pool.addStudioScreenPicture(item));
    await flushMicrotasks();
    removes[3]!();
    for (const decode of decodes.slice(0, 3)) await decode.finish();
    expect(decodes).toHaveLength(3);
  });

  it("그림 하나를 고쳐도 다른 그림을 다시 풀지 않는다", async () => {
    // 둘을 합쳐야 한도를 넘는다.
    const [first, second] = [picture(5000, 4000, 480_000), picture(4000, 4000, 480_000)];
    const [, removeSecond] = await ready(first, second);
    const { base } = pool.studioScreenPictureSheets(first);
    first.notify.mockClear();
    removeSecond!();
    const edited = picture(4000, 4000, 480_000);
    await ready(edited);
    vi.advanceTimersByTime(5000);
    expect(baseOf(first)).toBe(base);
    expect(closed(base)).toBe(false);
    expect(decodes).toHaveLength(3);
    expect(first.notify).not.toHaveBeenCalled();
  });

  it("혼자서는 한도에 못 미치는 그림은 고쳐도 화면용 그림을 켜지 않는다", async () => {
    const [remove] = await ready(picture(5000, 6000, 480_000));
    remove!();
    await ready(picture(5000, 6000, 480_000));
    expect(decodes).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("자리가 모자라면 오래된 것부터 먼저 놓는다", async () => {
    vi.stubGlobal("navigator", { deviceMemory: 4 });
    const old = Array.from({ length: 8 }, () => picture(4096, 4096, 4_194_304));
    const removes = await ready(...old);
    // 만든 차례가 아니라 떠난 차례로 놓는다.
    const sheets = old.map(baseOf).reverse();
    [...removes].reverse().forEach((remove) => remove());
    // 모두 3,355만 화소를 쥐고 있고 자리는 6,710만이다. 새 그림 셋의 바탕은 그 옆에 들어간다.
    const next = Array.from({ length: 3 }, () => picture(4096, 4096, 4_194_304));
    await ready(...next);
    expect(sheets.map(closed)).toEqual(Array.from({ length: 8 }, () => false));
    const more = Array.from({ length: 8 }, () => picture(4096, 4096, 4_194_304));
    await ready(...more);
    expect(sheets.map(closed)).toContain(true);
    expect(sheets.map(closed)).toEqual([...sheets.map(closed)].sort((a, b) => Number(b) - Number(a)));
    const held = [...next, ...more].reduce((sum, item) => sum + pixelsOf(baseOf(item)), 0) + sheets.reduce((sum, sheet) => sum + (closed(sheet) ? 0 : pixelsOf(sheet)), 0);
    expect(held).toBeLessThanOrEqual(67_108_864);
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
    expect(detailOf(item)).toMatchObject({ bitmap, area: { x: 500, y: 750, width: 3000, height: 1500 }, share: 0.4 });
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

  it("한참 뒤에 다시 움직여도 멎기를 기다린다", async () => {
    const item = large();
    await ready(item);
    pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 500, height: 500 }, share: 0.4 });
    vi.advanceTimersByTime(150);
    await decodes[1]!.finish();
    vi.advanceTimersByTime(5000);
    pool.noteStudioPictureNeed(item, { area: { x: 4000, y: 0, width: 500, height: 500 }, share: 0.4 });
    vi.advanceTimersByTime(149);
    expect(decodes).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(decodes).toHaveLength(3);
  });

  it("바탕을 아직 만드는 그림이 있어도 다른 그림을 자세히 만든다", async () => {
    const [first, second] = [large(), large()];
    await ready(first);
    pool.addStudioScreenPicture(second);
    await flushMicrotasks();
    pool.noteStudioPictureNeed(first, { area: { x: 0, y: 0, width: 500, height: 500 }, share: 0.4 });
    vi.advanceTimersByTime(150);
    expect(decodes.map(({ size }) => size)).toEqual([[800, 600], [800, 600], [250, 250]]);
    await decodes[2]!.finish();
    expect(detailOf(first)).not.toBeNull();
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
    pool.noteStudioPictureNeed(item, { area: { x: 500, y: 750, width: 3000, height: 1500 }, share: 0.49 });
    pool.noteStudioPictureNeed(item, { area: { x: 600, y: 800, width: 100, height: 100 }, share: 0.2 });
    vi.advanceTimersByTime(1000);
    expect(decodes).toHaveLength(2);
    pool.noteStudioPictureNeed(item, { area: { x: 499, y: 750, width: 100, height: 100 }, share: 0.4 });
    vi.advanceTimersByTime(150);
    expect(decodes).toHaveLength(3);
    pool.noteStudioPictureNeed(item, { area: { x: 499, y: 750, width: 100, height: 100 }, share: 0.52 });
    vi.advanceTimersByTime(150);
    expect(decodes).toHaveLength(4);
    expect(decodes[3]!.size[0] / decodes[3]!.area[2]!).toBeCloseTo(0.52, 1);
  });

  it("움직이는 동안에는 조금 모자라도 참다가, 멎으면 만든다", async () => {
    const item = large();
    await ready(item);
    const area = { x: 0, y: 0, width: 1000, height: 1000 };
    pool.noteStudioPictureNeed(item, { area, share: 0.5 });
    vi.advanceTimersByTime(150);
    await decodes[1]!.finish();
    /** 0.1초마다 그리며 확대한다. */
    const zoom = (share: number) => { pool.noteStudioPictureNeed(item, { area, share }); vi.advanceTimersByTime(100); };
    for (let step = 0; step < 14; step += 1) zoom(0.65 + step / 1000);
    expect(decodes).toHaveLength(2);
    vi.advanceTimersByTime(300);
    expect(decodes).toHaveLength(3);
    await decodes[2]!.finish();
    // 많이 모자라면 움직이는 동안에도 만든다.
    for (let step = 0; step < 7; step += 1) zoom(0.95);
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
    expect(detailOf(item)?.bitmap).toBe(first);
    expect(first.isClosed).toBe(false);
    const last = await decodes[3]!.finish();
    expect(detailOf(item)?.bitmap).toBe(last);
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
    expect(detailOf(item)).toBeNull();
    expect(baseOf(item)).not.toBeNull();
    expect(pool.isStudioScreenPictureReady(item)).toBe(true);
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
    expect(detailOf(first)?.bitmap).toBe(kept);
  });

  it("만드는 사이에 바탕으로 충분해지면 만든 것을 쓰지 않는다", async () => {
    const item = large();
    await ready(item);
    pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 1000, height: 1000 }, share: 0.5 });
    vi.advanceTimersByTime(150);
    pool.noteStudioPictureNeed(item, null);
    vi.advanceTimersByTime(150);
    expect((await decodes[1]!.finish()).isClosed).toBe(true);
    expect(detailOf(item)).toBeNull();
  });

  it("그림을 놓으면 바탕과 자세한 그림을 모두 닫는다", async () => {
    const item = large();
    const [remove] = await ready(item);
    pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 1000, height: 1000 }, share: 0.5 });
    vi.advanceTimersByTime(150);
    const detail = await decodes[1]!.finish();
    const { base } = pool.studioScreenPictureSheets(item);
    remove!();
    vi.advanceTimersByTime(20_000);
    expect([closed(base), detail.isClosed]).toEqual([true, true]);
    expect(pool.studioScreenPictureSheets(item)).toEqual({ base: null, detail: null });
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
    expect(detailOf(item)).toBeNull();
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
    const base = items.reduce((sum, item) => sum + pixelsOf(baseOf(item)), 0);
    const scale = Math.sqrt((134_217_728 - base) / (6 * 48_000_000));
    expect(decodes[6]!.size).toEqual([Math.round(8000 * scale), Math.round(6000 * scale)]);
    // 덜 자세해도 같은 것을 다시 청하지 않는다.
    while (decodes.length > done) await decodes[done++]!.finish();
    for (const item of items) pool.noteStudioPictureNeed(item, { area: whole, share: 1 });
    vi.advanceTimersByTime(1000);
    expect(decodes).toHaveLength(12);
  });

  it("자리가 나면 덜 자세히 만들었던 것을 다시 만든다", async () => {
    const items = Array.from({ length: 6 }, large);
    const removes = await ready(...items);
    for (const item of items) pool.noteStudioPictureNeed(item, { area: whole, share: 1 });
    vi.advanceTimersByTime(150);
    await flushMicrotasks();
    while (decodes.length > done) await decodes[done++]!.finish();
    const [before, begun] = [detailOf(items[0]!)!.share, decodes.length];
    removes.slice(2).forEach((remove) => remove());
    vi.advanceTimersByTime(150);
    await flushMicrotasks();
    expect(decodes).toHaveLength(begun + 2);
    while (decodes.length > done) await decodes[done++]!.finish();
    expect(detailOf(items[0]!)!.share).toBeGreaterThan(before * 1.25);
  });

  it("자리가 모자라도 둘레를 두어, 조금 옮긴 것으로는 다시 만들지 않는다", async () => {
    const items = Array.from({ length: 12 }, () => picture(8000, 8000, 480_000));
    await ready(...items);
    const begun = decodes.length;
    const look = (y: number) => {
      for (const item of items) pool.noteStudioPictureNeed(item, { area: { x: 1000, y, width: 5000, height: 4000 }, share: 1 });
      vi.advanceTimersByTime(1000);
    };
    look(2000);
    await flushMicrotasks();
    while (decodes.length > done) await decodes[done++]!.finish();
    expect(decodes).toHaveLength(begun + 12);
    // 바라는 만큼은 못 만들고(비율 1 미만), 둘레는 1.2배로 남긴다.
    expect(detailOf(items[0]!)!.share).toBeLessThan(1);
    expect(detailOf(items[0]!)!.area).toEqual({ x: 500, y: 1600, width: 6000, height: 4800 });
    expect(items.reduce((sum, item) => sum + pixelsOf(baseOf(item)) + pixelsOf(detailOf(item)), 0)).toBeLessThanOrEqual(134_217_728 * 1.001);
    look(2400);
    look(1600);
    expect(decodes).toHaveLength(begun + 12);
    look(1599);
    expect(decodes.length).toBeGreaterThan(begun + 12);
  });

  it("나중에 켠 그림까지 확대해 자리를 넘으면, 먼저 만든 것도 줄여 만든다", async () => {
    const early = Array.from({ length: 3 }, large);
    await ready(...early);
    const zoomInto = async (items: readonly User[]) => {
      for (const item of items) pool.noteStudioPictureNeed(item, { area: whole, share: 0.9 });
      vi.advanceTimersByTime(1000);
      await flushMicrotasks();
      while (decodes.length > done) await decodes[done++]!.finish();
    };
    await zoomInto(early);
    const first = detailOf(early[0]!);
    const late = Array.from({ length: 6 }, large);
    await ready(...late);
    await zoomInto([...early, ...late]);
    expect(closed(first)).toBe(true);
    const items = [...early, ...late];
    expect(new Set(items.map((item) => detailOf(item)!.share)).size).toBe(1);
    expect(items.reduce((sum, item) => sum + pixelsOf(baseOf(item)) + pixelsOf(detailOf(item)), 0)).toBeLessThanOrEqual(134_217_728 * 1.02);
    // 자리가 맞으면 더 만들지 않는다.
    const begun = decodes.length;
    await zoomInto(items);
    expect(decodes).toHaveLength(begun);
  });

  it.each([false, true])("새 바탕이 들어와도 작은 기기의 자세한 그림 한도를 되찾는다 (resize=%s)", async (resize) => {
    vi.stubGlobal("navigator", { deviceMemory: 4, maxTouchPoints: 5 });
    const items = [picture(8192, 8192, 480_000), picture(8192, 8192, 480_000)];
    const removes = await ready(...items);
    for (const item of items) pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 8192, height: 8192 }, share: 1 });
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    while (done < decodes.length) await decodes[done++]!.finish();
    const limit = 67_108_864;
    const held = () => bitmaps.filter(({ isClosed }) => !isClosed).reduce((sum, bitmap) => sum + bitmap.width * bitmap.height, 0);
    expect(held()).toBeLessThanOrEqual(limit * 1.02);
    const before = items.map(detailOf);
    const later = picture(4096, 4096, 16_777_216);
    const [removeLater] = await ready(later);
    if (resize) pool.resizeStudioScreenPicture(later, later.wanted);
    pool.noteStudioPictureNeed(later, null);
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    while (done < decodes.length) await decodes[done++]!.finish();
    expect(held()).toBeLessThanOrEqual(limit * 1.02);
    expect([...items, later].every(pool.isStudioScreenPictureReady)).toBe(true);
    expect(before.every(closed)).toBe(true);
    expect(items.every((item) => (detailOf(item)?.share ?? 0) > (baseOf(item)?.share ?? 1))).toBe(true);
    const settledDecodes = decodes.length;
    // 동일한 화면을 다시 그리거나 2%씩 작은 배율 변화가 일어나도 재디코드하지 않는다.
    for (const item of items) pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 8192, height: 8192 }, share: 0.98 });
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    expect(decodes).toHaveLength(settledDecodes);
    const laterBase = baseOf(later);
    removeLater!();
    // 다시 가까운 화면으로 돌아오면 따뜻한 바탕을 재사용하거나, 공간이 부족해 내보낸 경우 안전하게 재생성한다.
    const remount = copyOf(later);
    const [removeRemount] = await ready(remount);
    expect(pool.isStudioScreenPictureReady(remount)).toBe(true);
    if (!closed(laterBase)) expect(baseOf(remount)).toBe(laterBase);
    removeRemount!();
    removes.forEach((remove) => remove());
    vi.advanceTimersByTime(20_000);
    await flushMicrotasks();
    while (done < decodes.length) await decodes[done++]!.finish();
    expect(bitmaps.every(({ isClosed }) => isClosed)).toBe(true);
  });

  it("작은 기기의 새 바탕 배정 전에 기존 자세한 그림의 교체 피크를 줄인다", async () => {
    vi.stubGlobal("navigator", { deviceMemory: 4, maxTouchPoints: 5 });
    const items = Array.from({ length: 4 }, () => picture(4096, 4096, 480_000));
    await ready(...items);
    for (const item of items) pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 4096, height: 4096 }, share: 1 });
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    while (done < decodes.length) await decodes[done++]!.finish();
    const previous = items.map(detailOf);
    peakLivePixels = livePixels();
    const later = picture(4096, 4096, 16_777_216);
    pool.addStudioScreenPicture(later);
    await flushMicrotasks();
    while (done < decodes.length) {
      expect(items.every(item => pool.isStudioScreenPictureReady(item))).toBe(true);
      expect(items.every(item => detailOf(item) !== null && !closed(detailOf(item)))).toBe(true);
      await decodes[done++]!.finish();
    }
    pool.noteStudioPictureNeed(later, null);
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    while (done < decodes.length) await decodes[done++]!.finish();
    expect(peakLivePixels).toBeLessThanOrEqual(83_886_080 * 1.02); // ≤320 MiB plus rounding, prior ~366 MiB
    expect(livePixels()).toBe(67_111_976); // 기존 정착 해상도와 동일
    expect(decodes).toHaveLength(13);
    expect(items.map(item => [detailOf(item)!.bitmap.width, detailOf(item)!.bitmap.height])).toEqual(Array.from({ length: 4 }, () => [3479, 3479]));
    expect(previous.every(closed)).toBe(true);
    expect([...items, later].every(pool.isStudioScreenPictureReady)).toBe(true);
    expect(items.every(item => detailOf(item) !== null && detailOf(item)!.share > baseOf(item)!.share)).toBe(true);
  });

  it("예약 축소가 실패해도 이전 자세한 그림으로 보이고 새 바탕을 계속 만든다", async () => {
    vi.stubGlobal("navigator", { deviceMemory: 4, maxTouchPoints: 5 });
    const items = Array.from({ length: 4 }, () => picture(4096, 4096, 480_000));
    await ready(...items);
    const full = { area: { x: 0, y: 0, width: 4096, height: 4096 }, share: 1 };
    for (const item of items) pool.noteStudioPictureNeed(item, full);
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    while (done < decodes.length) await decodes[done++]!.finish();
    const before = items.map(detailOf);
    const later = picture(4096, 4096, 16_777_216);
    pool.addStudioScreenPicture(later);
    await flushMicrotasks();
    await decodes[done++]!.fail();
    expect(before.every(sheet => !closed(sheet))).toBe(true);
    while (done < decodes.length) await decodes[done++]!.finish();
    expect(pool.isStudioScreenPictureReady(later)).toBe(true);
    expect(items.every(item => pool.isStudioScreenPictureReady(item) && detailOf(item) !== null && !closed(detailOf(item)))).toBe(true);
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    while (done < decodes.length) await decodes[done++]!.finish();
    const settled = decodes.length;
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    expect(decodes).toHaveLength(settled);
  });

  it("작은 기기의 새 디코딩 예약 공간이 부족하면 떠난 그림부터 먼저 닫는다", async () => {
    vi.stubGlobal("navigator", { deviceMemory: 4, maxTouchPoints: 5 });
    const items = Array.from({ length: 4 }, () => picture(4096, 4096, 480_000));
    const removes = await ready(...items);
    const full = { area: { x: 0, y: 0, width: 4096, height: 4096 }, share: 1 };
    for (const item of items) pool.noteStudioPictureNeed(item, full);
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    while (done < decodes.length) await decodes[done++]!.finish();
    const kept = detailOf(items[0]!);
    removes[0]!();
    expect(closed(kept)).toBe(false);
    const newcomer = picture(4096, 4096, 16_777_216);
    pool.addStudioScreenPicture(newcomer);
    await flushMicrotasks();
    expect(closed(kept)).toBe(true);
    expect(items.slice(1).every(item => pool.isStudioScreenPictureReady(item))).toBe(true);
    while (done < decodes.length) await decodes[done++]!.finish();
    expect(pool.isStudioScreenPictureReady(newcomer)).toBe(true);
  });

  it("바탕보다 조금 나을 뿐이면 만들지 않는다", async () => {
    const item = picture(8000, 6000, 480_000 * 25);
    await ready(item);
    // 바탕은 원본의 절반 비율이다.
    pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 1000, height: 1000 }, share: 0.62 });
    vi.advanceTimersByTime(1000);
    expect(decodes).toHaveLength(1);
    pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 1000, height: 1000 }, share: 0.63 });
    vi.advanceTimersByTime(1000);
    expect(decodes).toHaveLength(2);
  });

  it("바탕보다 나을 것이 없으면 만들지 않는다", async () => {
    vi.stubGlobal("navigator", { deviceMemory: 4 });
    // 바탕만으로 자리의 절반을 채우고, 저마다 원본 크기를 바란다.
    const items = Array.from({ length: 12 }, () => picture(4096, 4096, 2_796_202));
    await ready(...items);
    const begun = decodes.length;
    for (const item of items) pool.noteStudioPictureNeed(item, { area: { x: 0, y: 0, width: 4096, height: 4096 }, share: 1 });
    vi.advanceTimersByTime(1000);
    await flushMicrotasks();
    expect(decodes).toHaveLength(begun);
    expect(items.every((item) => detailOf(item) === null && baseOf(item) !== null)).toBe(true);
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

  it("바탕을 기다리는 그림이 있는지 알려 준다", async () => {
    expect(pool.hasPendingStudioScreenPictures()).toBe(false);
    const [first, second] = [large(), large()];
    pool.addStudioScreenPicture(first);
    pool.addStudioScreenPicture(second);
    await flushMicrotasks();
    expect(pool.hasPendingStudioScreenPictures()).toBe(true);
    const release = pool.holdStudioScreenPictures();
    expect(pool.hasPendingStudioScreenPictures()).toBe(false);
    release();
    second.notify.mockClear();
    await decodes[0]!.finish();
    expect(pool.hasPendingStudioScreenPictures()).toBe(true);
    // 만들지 못한 그림은 원본으로 보이므로 기다리지 않는다. 다만 앞의 그림으로 화면을 그리는 동안에는 아직 알리지 않았다.
    await decodes[1]!.fail();
    expect(second.notify).not.toHaveBeenCalled();
    expect(pool.hasPendingStudioScreenPictures()).toBe(true);
    vi.advanceTimersByTime(20);
    expect(second.notify).toHaveBeenCalledOnce();
    expect(pool.hasPendingStudioScreenPictures()).toBe(false);
  });
});
