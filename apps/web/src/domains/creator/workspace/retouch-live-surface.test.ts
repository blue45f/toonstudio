/** 진짜 캔버스(`konva/napi-backend`)와 진짜 엔진으로 시험한다. Worker 만 시험이 직접 답을 건네는 것으로 바꾼다. */
import Konva from "konva/napi-backend";
import { afterEach, describe, expect, it, vi } from "vitest";

import { wetMixStroke, type WetMixSettings } from "../brush/studio-wet-mix";
import { createRetouchLiveEngine } from "./retouch-live-engine";
import { openRetouchLiveSurface, type RetouchLivePatch, type RetouchLiveWorker } from "./retouch-live-surface";

import type { RetouchLiveTool, RetouchLiveWorkerRequest, RetouchLiveWorkerResponse } from "./retouch-live-protocol";
import type { SelPoint } from "../studio-selection-tools";

const W = 140, H = 100;
type Pixels = Uint8ClampedArray<ArrayBuffer>;

function canvas(width = W, height = H): HTMLCanvasElement {
  const made = Konva.Util.createCanvasElement();
  made.width = width;
  made.height = height;
  return made;
}
const read = (source: HTMLCanvasElement): Pixels => source.getContext("2d")!.getImageData(0, 0, W, H).data as Pixels;

function ground(): HTMLCanvasElement {
  const made = canvas(), context = made.getContext("2d")!;
  context.fillStyle = "#0047ab";
  context.fillRect(0, 0, W / 2, H);
  context.fillStyle = "#ffd300";
  context.fillRect(W / 2, 0, W / 2, H);
  return made;
}

const settings: WetMixSettings = { radiusPx: 9, hardness: 0.5, strength: 0.7, wetness: 0.5, pickup: 0.4, paintColor: { r: 230, g: 40, b: 60 } };
const wetMix = (): RetouchLiveTool => ({ kind: "wet-mix", settings });
const line = (y: number, count = 16): SelPoint[] => Array.from({ length: count }, (_, index) => ({ x: 0.1 + index * 0.05, y }));
const pixelsOf = (points: readonly SelPoint[], flipX = false) => points.map(({ x, y }) => ({ x: (flipX ? 1 - x : x) * W, y: y * H }));

/** 보낸 말을 쌓아 두고, 시험이 부를 때 하나씩 처리한다. */
function stubWorker() {
  const engine = createRetouchLiveEngine();
  const inbox: RetouchLiveWorkerRequest[] = [];
  const worker: RetouchLiveWorker = { onmessage: null, onerror: null, postMessage: (message) => { inbox.push(message); }, release: vi.fn() };
  const answer = (response: RetouchLiveWorkerResponse) => worker.onmessage?.({ data: response } as MessageEvent<RetouchLiveWorkerResponse>);
  return {
    worker,
    inbox,
    answer,
    step() {
      const message = inbox.shift();
      if (!message) return false;
      const frame = engine(message.type === "open" ? { ...message, pixels: read(message.pixels as unknown as HTMLCanvasElement) } : message);
      if (frame) answer(frame);
      return true;
    },
    drain() { while (this.step()); },
  };
}

async function open(options: { flipX?: boolean; image?: HTMLCanvasElement; load?: () => Promise<{ image: HTMLCanvasElement; width: number; height: number }> } = {}) {
  const stub = stubWorker();
  const shown = canvas();
  const screen = shown.getContext("2d")!;
  const image = options.image ?? ground();
  screen.drawImage(image, 0, 0);
  const patches: RetouchLivePatch[] = [];
  const onFailure = vi.fn();
  const surface = openRetouchLiveSurface({
    load: options.load ?? (async () => ({ image, width: W, height: H })),
    flipX: options.flipX ?? false, flipY: false, onFailure,
    onPatch(patch) {
      patches.push(patch);
      const { x, y, width, height } = patch.rect;
      screen.clearRect(x, y, width, height);
      screen.drawImage(patch.image, x, y, width, height, x, y, width, height);
    },
    platform: { createWorker: () => stub.worker, createCanvas: canvas, createBitmap: async (source) => source as unknown as ImageBitmap },
  });
  const settle = async () => { for (let turn = 0; turn < 8; turn += 1) await Promise.resolve(); };
  if (!options.load) await settle();
  return { ...stub, stub, surface, patches, onFailure, settle, screen: () => read(shown), begin: () => surface.beginStroke({ tool: wetMix, margin: () => 3 }) };
}

afterEach(() => { vi.restoreAllMocks(); });

describe("긋는 동안 보이는 픽셀 획", () => {
  it("화면에 붙은 그림과 획이 끝난 그림이, 한 번에 그은 그림과 같다", async () => {
    const h = await open();
    const stroke = h.begin(), points: SelPoint[] = [];
    for (const point of line(0.4)) { points.push(point); stroke.update(points); h.drain(); }
    const finished = stroke.finish(points);
    h.drain();
    const result = await finished;
    const once = wetMixStroke(read(ground()), W, H, pixelsOf(line(0.4)), settings);
    expect(result.status).toBe("drawn");
    if (result.status !== "drawn") return;
    expect(read(result.canvas)).toEqual(once);
    expect(h.screen()).toEqual(once);
    expect(h.patches.length).toBeGreaterThan(5);
  });

  it("그림이 열리기 전에 그은 점도 잃지 않는다", async () => {
    let ready!: () => void;
    const loaded = new Promise<void>((resolve) => { ready = resolve; });
    const h = await open({ load: async () => { await loaded; return { image: ground(), width: W, height: H }; } });
    const stroke = h.begin(), points = line(0.4);
    stroke.update(points);
    const finished = stroke.finish(points);
    expect(h.inbox).toEqual([]);
    ready();
    await h.settle();
    h.drain();
    const result = await finished;
    expect(result.status === "drawn" && read(result.canvas)).toEqual(wetMixStroke(read(ground()), W, H, pixelsOf(points), settings));
  });

  it("펜 필압은 획을 시작할 때 굳힌 규칙대로 점마다 크기와 세기가 된다. 필압이 없는 점은 고른 그대로다", async () => {
    const h = await open();
    const stroke = h.surface.beginStroke({ tool: wetMix, margin: () => 3, weigh: (pressure) => (pressure === undefined ? {} : { size: 0.5 + pressure / 2, strength: pressure }) });
    const points = line(0.4).map((point, index) => (index < 4 ? point : { ...point, pressure: index / 16 }));
    stroke.update(points);
    const finished = stroke.finish(points);
    h.drain();
    await finished;
    const weighted = pixelsOf(points).map((point, index) => (index < 4 ? point : { ...point, size: 0.5 + index / 32, strength: index / 16 }));
    expect(h.screen()).toEqual(wetMixStroke(read(ground()), W, H, weighted, settings));
  });

  it("Worker 가 바쁘면 점을 모아 한 번에 보낸다: 보낸 점이 쌓이지 않는다", async () => {
    vi.spyOn(performance, "now").mockReturnValue(0); // 답이 바로 오는 가벼운 붓
    const h = await open();
    h.step(); // open
    const stroke = h.begin(), points: SelPoint[] = [];
    for (const point of line(0.4)) { points.push(point); stroke.update(points); }
    expect(h.inbox.map((message) => message.type)).toEqual(["begin", "points"]);
    h.step(); h.step();
    expect(h.inbox).toHaveLength(1);
    expect(h.inbox[0]).toMatchObject({ type: "points" });
    expect(h.inbox[0]!.type === "points" && h.inbox[0]!.samples.length / 4).toBe(points.length - 1);
  });

  it("계산이 느린 붓에서는 점을 조금씩 나눠 보낸다: 뒤처져도 화면이 이어서 바뀌고, 결과는 한 번에 그은 것과 같다", async () => {
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const h = await open();
    h.drain();
    const stroke = h.begin(), points = line(0.4, 17), sent: number[] = [];
    stroke.update(points);
    const finished = stroke.finish(points);
    for (let message = h.inbox[0]; message; message = h.inbox[0]) {
      if (message.type === "points") {
        sent.push(message.samples.length / 4);
        clock += sent.at(-1)! * 30; // 점 하나에 30ms 가 걸리는 붓
      }
      h.step();
    }
    const result = await finished;
    expect(sent.reduce((sum, count) => sum + count, 0)).toBe(points.length);
    expect(sent.length).toBeGreaterThan(5);
    expect(Math.max(...sent.slice(1))).toBeLessThanOrEqual(2);
    expect(h.patches.length).toBeGreaterThanOrEqual(sent.length);
    expect(result.status === "drawn" && read(result.canvas)).toEqual(wetMixStroke(read(ground()), W, H, pixelsOf(points), settings));
  });

  it("아무것도 칠하지 않아 금방 온 답으로는 붓의 빠르기를 재지 않는다", async () => {
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const h = await open();
    h.drain();
    const smudge = (): RetouchLiveTool => ({ kind: "smudge", radiusPx: 20, strength: 0.5, options: {} });
    const stroke = h.surface.beginStroke({ tool: smudge, margin: () => 3 }), points = line(0.4, 17);
    stroke.update(points.slice(0, 1)); // 문지르기의 첫 점은 방향이 없어 아무것도 칠하지 않는다.
    stroke.update(points); // 답을 기다리는 사이 열여섯 점이 밀렸다.
    h.step();
    clock += 1;
    h.step();
    expect(h.patches).toHaveLength(0);
    const next = h.inbox[0];
    expect(next?.type === "points" && next.samples.length / 4).toBe(8); // 아직 빠르기를 모른다.
  });

  it("앞 획이 저장되기 전에 이어 그은 획은 앞 획의 그림 위에 그려지고, 앞 획의 그림은 그대로 남는다", async () => {
    const h = await open();
    const first = h.begin(), a = line(0.4);
    first.update(a);
    const firstDone = first.finish(a);
    const second = h.begin(), b = line(0.5);
    second.update(b);
    const secondDone = second.finish(b);
    h.drain();
    const [one, two] = await Promise.all([firstDone, secondDone]);
    const after = wetMixStroke(read(ground()), W, H, pixelsOf(a), settings);
    expect(one.status === "drawn" && read(one.canvas)).toEqual(after);
    expect(two.status === "drawn" && read(two.canvas)).toEqual(wetMixStroke(after.slice() as Pixels, W, H, pixelsOf(b), settings));
  });

  it("긋다가 취소하면 화면과 다음 획에 자국이 남지 않는다", async () => {
    const h = await open();
    const first = h.begin(), a = line(0.4);
    first.update(a);
    first.cancel();
    h.drain();
    const again = h.begin();
    again.update(a.slice(0, 9));
    h.drain();
    expect(h.screen()).not.toEqual(read(ground()));
    again.cancel();
    h.drain();
    expect(h.screen()).toEqual(read(ground()));
    const next = h.begin(), b = line(0.6);
    const done = next.finish(b);
    h.drain();
    const result = await done;
    expect(result.status === "drawn" && read(result.canvas)).toEqual(wetMixStroke(read(ground()), W, H, pixelsOf(b), settings));
  });

  it("뒤집어 보여 주는 그림은 보이는 자리의 원래 픽셀을 바꾼다", async () => {
    const h = await open({ flipX: true });
    const stroke = h.begin(), points = line(0.4, 6);
    const done = stroke.finish(points);
    h.drain();
    const result = await done;
    expect(result.status === "drawn" && read(result.canvas)).toEqual(wetMixStroke(read(ground()), W, H, pixelsOf(points, true), settings));
  });

  it("아무 것도 바뀌지 않은 획은 바뀌지 않았다고 알린다", async () => {
    const h = await open();
    const stroke = h.surface.beginStroke({ tool: () => ({ kind: "smudge", radiusPx: 9, strength: 0.5, options: {} }), margin: () => 3 });
    const done = stroke.finish([{ x: 0.5, y: 0.5 }]);
    h.drain();
    expect(await done).toEqual({ status: "unchanged" });
  });

  it("Worker 가 실패하거나 그림을 열지 못하면 획마다 실패로 답하고 한 번 알린다", async () => {
    const broken = await open();
    const stroke = broken.begin();
    stroke.update(line(0.4));
    const done = stroke.finish(line(0.4));
    broken.answer({ type: "failure", message: "메모리 부족" });
    expect(await done).toEqual({ status: "failed" });
    expect(await broken.begin().finish(line(0.5))).toEqual({ status: "failed" });
    expect(broken.onFailure).toHaveBeenCalledOnce();

    const unread = await open({ load: async () => { throw new Error("그림 없음"); } });
    const lost = unread.begin().finish(line(0.4));
    await unread.settle();
    expect(await lost).toEqual({ status: "failed" });
  });

  it("너무 큰 그림은 열지 않는다", async () => {
    const h = await open({ load: async () => ({ image: ground(), width: 6000, height: 6000 }) });
    const lost = h.begin().finish(line(0.4));
    await h.settle();
    expect(await lost).toEqual({ status: "failed" });
    expect(h.inbox).toEqual([]);
  });

  it("닫으면 Worker 를 돌려주고, 늦게 온 답은 무시한다", async () => {
    const h = await open();
    const stroke = h.begin();
    stroke.update(line(0.4));
    h.surface.dispose();
    h.drain();
    expect(h.patches).toEqual([]);
    expect(h.worker.release).toHaveBeenCalledOnce();
    expect(await stroke.finish(line(0.4))).toEqual({ status: "failed" });
  });

  it("uses direct ImageData when available and falls back to createImageData if absent or rejected", async () => {
    const rect = { x: 2, y: 3, width: 4, height: 2 };
    const pixels = new Uint8ClampedArray(rect.width * rect.height * 4).fill(128);
    const makeCanvas = (putImpl: (data: ImageData, x: number, y: number) => void) => {
      const createImageData = vi.fn((w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
        width: w,
        height: h,
      }));
      const putImageData = vi.fn(putImpl);
      const ctx = { drawImage: vi.fn(), createImageData, putImageData };
      return {
        canvas: { width: W, height: H, getContext: () => ctx } as unknown as HTMLCanvasElement,
        createImageData,
        putImageData,
      };
    };
    const emitPatch = async (mock: ReturnType<typeof makeCanvas>) => {
      const inbox: RetouchLiveWorkerRequest[] = [];
      const worker: RetouchLiveWorker = {
        onmessage: null,
        onerror: null,
        postMessage: (m) => { inbox.push(m); },
        release: vi.fn(),
      };
      const surface = openRetouchLiveSurface({
        load: async () => ({ image: ground(), width: W, height: H }),
        flipX: false, flipY: false, onPatch: () => undefined, onFailure: vi.fn(),
        platform: {
          createWorker: () => worker,
          createCanvas: () => mock.canvas,
          createBitmap: async (source) => source as unknown as ImageBitmap,
        },
      });
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
      const stroke = surface.beginStroke({ tool: wetMix, margin: () => 2 });
      stroke.update([{ x: 0.2, y: 0.2 }]);
      const begin = inbox.find((m) => m.type === "begin")!;
      worker.onmessage?.({ data: { type: "patch", stroke: begin.stroke, rect, data: pixels, done: true } } as unknown as MessageEvent<RetouchLiveWorkerResponse>);
      surface.dispose();
    };

    class FakeImageData {
      constructor(public readonly data: Uint8ClampedArray, public readonly width: number, public readonly height: number) {}
    }
    vi.stubGlobal("ImageData", FakeImageData);
    try {
      const direct = makeCanvas(() => undefined);
      await emitPatch(direct);
      expect(direct.createImageData).not.toHaveBeenCalled();
      expect(direct.putImageData).toHaveBeenCalledOnce();
      expect(direct.putImageData.mock.calls[0]![0]).toBeInstanceOf(FakeImageData);
      expect(direct.putImageData.mock.calls[0]![0].data).toBe(pixels);

      let thrown = false;
      const rejected = makeCanvas(() => {
        if (!thrown) { thrown = true; throw new TypeError("unsupported"); }
      });
      await emitPatch(rejected);
      expect(rejected.createImageData).toHaveBeenCalledOnce();
      expect(rejected.putImageData).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal("ImageData", undefined);
    try {
      const fallback = makeCanvas(() => undefined);
      await emitPatch(fallback);
      expect(fallback.createImageData).toHaveBeenCalledOnce();
      expect(fallback.putImageData).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
