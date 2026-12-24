/** 진짜 Konva 레이어와 진짜 엔진으로, 긋고 떼고 저장하고 취소하는 흐름을 화면 픽셀로 확인한다. */
import Konva from "konva/napi-backend";
import { Image as KonvaImage } from "konva/lib/shapes/Image";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BRUSH_SNAPSHOT } from "../brush/studio-brush-library";
import { materializeStudioBrushCatalogSelection } from "../brush/studio-brush-selection";
import { studioBrushCatalogSelectionSnapshot } from "../brush/studio-brush-selection-snapshot";
import { getStudioWetMixModelPreference, setStudioWetMixModelPreference } from "../brush/studio-wet-mix-model";
import { createRetouchLiveEngine } from "../workspace/retouch-live-engine";
import { RETOUCH_TIP_TOOLS, retouchTips, type KeptBrush } from "../workspace/retouch-tip-choice";
import { placeRetouchTip } from "../workspace/retouch-tip-place";
import { createStudioRetouchLive } from "./studio-host-retouch-live";

import type { ImageEl } from "../studio-element-model";
import type { RetouchLiveWorkerRequest, RetouchLiveWorkerResponse } from "../workspace/retouch-live-protocol";
import type { RetouchLiveWorker } from "../workspace/retouch-live-surface";
import type { RetouchStrokeSettings } from "../workspace/retouch-stroke-tools";

// 저장소가 없는 브라우저다. 고른 모양은 이 탭에서만 쓴다.
vi.mock("../workspace/local-database-runtime", () => ({ resetFailedStudioLocalDatabaseOwnership: async () => false, acquireStudioLocalDatabase: async () => { throw new Error("저장소를 열 수 없음"); } }));
vi.mock("../workspace/retouch-tip-place", async (original) => {
  const own = await original<typeof import("../workspace/retouch-tip-place")>();
  return { ...own, placeRetouchTip: vi.fn(own.placeRetouchTip) };
});
beforeAll(async () => { await retouchTips.load(); });

const W = 120, H = 80;
const canvas = (width = W, height = H) => {
  const made = Konva.Util.createCanvasElement();
  made.width = width;
  made.height = height;
  return made;
};
function ground(left = "#0047ab"): HTMLCanvasElement {
  const made = canvas(), context = made.getContext("2d")!;
  context.fillStyle = left;
  context.fillRect(0, 0, 60, H);
  context.fillStyle = "#ffd300";
  context.fillRect(60, 0, 60, H);
  return made;
}
const read = (source: HTMLCanvasElement) => source.getContext("2d")!.getImageData(0, 0, source.width, source.height).data;
const settings: RetouchStrokeSettings = { tool: "wet-mix", radius: 9, hardness: 0.5, strength: 90, wetness: 40, pickup: 45, color: "#e02040" };
const line = (y: number) => Array.from({ length: 14 }, (_, index) => ({ x: 0.1 + index * 0.05, y }));

const stages: InstanceType<typeof Konva.Stage>[] = [];
afterEach(() => {
  for (const stage of stages.splice(0)) stage.destroy();
  vi.useRealTimers();
  for (const tool of RETOUCH_TIP_TOOLS) retouchTips.setShaped(tool, false);
});

function editor(patch: Partial<ImageEl> = {}) {
  const stage = new Konva.Stage({ width: 200, height: 140 });
  stages.push(stage);
  const layer = new Konva.Layer();
  stage.add(layer);
  const sources = new Map<string, HTMLCanvasElement>([["원본", ground()]]);
  const node = new KonvaImage({ image: sources.get("원본"), x: 20, y: 10, width: W, height: H });
  layer.add(node);
  layer.draw();
  let element: ImageEl = { id: "img", type: "image", src: "원본", x: 20, y: 10, width: W, height: H, rotation: 0, ...patch };
  const engine = createRetouchLiveEngine();
  const inbox: RetouchLiveWorkerRequest[] = [];
  const sent: RetouchLiveWorkerRequest[] = [];
  const workers: RetouchLiveWorker[] = [];
  const load = vi.fn(async (src: string) => sources.get(src)!);
  const onShown = vi.fn();
  const live = createStudioRetouchLive({
    nodeOf: (id) => (id === element.id ? node : null),
    onShown,
    loadImage: load,
    platform: {
      createWorker() {
        const worker: RetouchLiveWorker = { onmessage: null, onerror: null, postMessage: (message) => { inbox.push(message); sent.push(message); }, release: vi.fn() };
        workers.push(worker);
        return worker;
      },
      createCanvas: canvas,
      createBitmap: async (source) => source as unknown as ImageBitmap,
    },
  });
  /** Worker 가 받은 말 하나를 처리한다. */
  const step = () => {
    const message = inbox.shift();
    if (!message) return false;
    const frame = engine(message.type === "open" ? { ...message, pixels: read(message.pixels as unknown as HTMLCanvasElement) } : message);
    if (frame) workers.at(-1)!.onmessage?.({ data: frame } as MessageEvent<RetouchLiveWorkerResponse>);
    return true;
  };
  const flush = async () => {
    for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
    while (step());
    for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
  };
  /** 문서가 새 그림을 고르고 레이어를 다시 그린다. */
  const show = (src: string, picture = sources.get(src)!) => {
    sources.set(src, picture);
    element = { ...element, src };
    node.image(picture);
    layer.draw();
  };
  const screen = () => read(layer.getCanvas()._canvas).slice();
  return { live, flush, step, show, screen, node, layer, load, workers, sent, onShown, element: () => element };
}

/** 문서를 그 그림으로 통째로 그렸을 때의 화면. */
function whole(picture: HTMLCanvasElement) {
  const h = editor();
  h.show("비교", picture);
  return h.screen();
}

describe("긋는 동안 문서에 보이는 리터치 획", () => {
  it("계산이 오래 걸려도 답이 이어서 오는 동안에는 기다린다", async () => {
    vi.useFakeTimers();
    const h = editor(), session = { points: line(0.4) };
    h.live.begin(session, h.element(), settings);
    const result = h.live.finish(session)!.on("원본");
    let answers = 0;
    for (let answered = true; answered; answers += 1) { // 답 하나에 4초씩 걸리는 붓
      await vi.advanceTimersByTimeAsync(4_000);
      answered = h.step();
    }
    expect(answers * 4).toBeGreaterThan(20);
    await expect(result).resolves.toMatchObject({ status: "drawn" });
  });

  it("답이 15초 동안 끊기면 기다리지 않고, 저장할 때 다시 그리게 한다", async () => {
    vi.useFakeTimers();
    const h = editor(), session = { points: line(0.4).slice(0, 1) };
    h.live.begin(session, h.element(), settings);
    await h.flush();
    session.points.push(...line(0.4).slice(1));
    const settled = vi.fn();
    void h.live.finish(session)!.on("원본").then(settled);
    await vi.advanceTimersByTimeAsync(14_000);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(settled).toHaveBeenCalledWith({ status: "failed" });
  });

  it("긋는 동안 섞인 색이 보이고, 떼면 보이던 그대로 저장할 그림이 된다", async () => {
    const h = editor(), session = { points: line(0.4).slice(0, 1) };
    const before = h.screen();
    h.live.begin(session, h.element(), settings);
    await h.flush();
    session.points.push(...line(0.4).slice(1));
    h.live.update(session);
    await h.flush();
    expect(h.onShown).toHaveBeenCalledOnce();
    const during = h.screen();
    expect(during).not.toEqual(before);

    const drawing = h.live.finish(session)!;
    await h.flush();
    const result = await drawing.on("원본");
    if (result.status !== "drawn") throw new Error("그려지지 않았다");
    expect(h.screen()).toEqual(whole(result.canvas));
    drawing.beforeCommit();
    drawing.committed("새 그림");
    h.layer.draw(); // 문서가 새 그림을 고르기 전에 다시 그려져도 앞 그림이 번쩍이지 않는다.
    expect(h.screen()).toEqual(whole(result.canvas));
    h.show("새 그림", result.canvas);
    drawing.done();
    h.show("원본"); // 되돌리기
    expect(h.screen()).toEqual(before);
  });

  it("저장을 기다리지 않고 이어 그은 획은 앞 획 위에 보이고, 앞 획의 저장이 화면을 되돌리지 않는다", async () => {
    const h = editor(), a = { points: line(0.35) }, b = { points: line(0.6) };
    h.live.begin(a, h.element(), settings);
    const first = h.live.finish(a)!;
    h.live.begin(b, h.element(), settings);
    await h.flush();
    const one = await first.on("원본");
    if (one.status !== "drawn") throw new Error("그려지지 않았다");
    const together = h.screen();
    first.beforeCommit();
    first.committed("획 하나");
    h.show("획 하나", one.canvas);
    first.done();
    expect(h.screen()).toEqual(together);

    const second = h.live.finish(b)!;
    await h.flush();
    const two = await second.on("획 하나");
    if (two.status !== "drawn") throw new Error("그려지지 않았다");
    expect(h.screen()).toEqual(whole(two.canvas));
    expect(h.load).toHaveBeenCalledOnce(); // 그림을 다시 읽지 않는다.
    expect(h.workers).toHaveLength(1);
  });

  it("긋는 사이 그림이 다른 것으로 바뀌었으면, 보이던 그림을 저장하지 말고 다시 그리라고 답한다", async () => {
    const h = editor(), session = { points: line(0.4) };
    h.live.begin(session, h.element(), settings);
    const drawing = h.live.finish(session)!;
    await h.flush();
    expect(await drawing.on("다른 사람이 고친 그림")).toEqual({ status: "failed" });
    expect(drawing.tool.live(h.element(), W, W)).toMatchObject({ kind: "wet-mix" });
  });

  it("취소하면 화면이 획 이전으로 돌아간다: 긋는 중에도, 뗀 뒤 저장하기 전에도", async () => {
    const h = editor(), before = h.screen();
    const drawingNow = { points: line(0.4) };
    h.live.begin(drawingNow, h.element(), settings);
    await h.flush();
    expect(h.screen()).not.toEqual(before);
    h.live.cancel();
    await h.flush();
    expect(h.screen()).toEqual(before);
    expect(h.live.finish(drawingNow)).toBeNull();

    const released = { points: line(0.5) };
    h.live.begin(released, h.element(), settings);
    const drawing = h.live.finish(released)!;
    await h.flush();
    expect(h.screen()).not.toEqual(before);
    drawing.dropped();
    h.layer.draw();
    expect(h.screen()).toEqual(before);

    const next = { points: line(0.5) };
    h.live.begin(next, h.element(), settings);
    const again = h.live.finish(next)!;
    await h.flush();
    const result = await again.on("원본");
    expect(result.status).toBe("drawn");
  });

  // 표시는 보통 0.1초 안에 나온다. 그 전에 지나간 자리를 색 띠로 그리면 획을 시작할 때마다 번쩍인다.
  it("획이 곧 보일 동안은 지나간 자리를 따로 그리지 않게 하고, 늦어지면 그리게 한다", async () => {
    vi.useFakeTimers();
    const h = editor(), session = { points: line(0.4).slice(0, 1) };
    h.live.begin(session, h.element(), settings);
    vi.advanceTimersByTime(140);
    expect(h.live.update(session)).toBe(true);
    vi.advanceTimersByTime(20);
    expect(h.live.update(session)).toBe(false);
    session.points.push(...line(0.4).slice(1));
    await h.flush();
    h.live.update(session);
    await h.flush();
    expect(h.live.update(session)).toBe(true);
  });

  it("천천히 시작해 아직 바뀐 픽셀이 없어도, 계산이 답하고 있으면 지나간 자리를 따로 그리지 않게 한다", async () => {
    vi.useFakeTimers();
    const h = editor(), session = { points: [{ x: 0.4, y: 0.5 }] };
    h.live.begin(session, h.element(), { tool: "smudge", radius: 30, strength: 60 });
    await vi.advanceTimersByTimeAsync(400);
    session.points.push({ x: 0.402, y: 0.5 });
    expect(h.live.update(session)).toBe(false); // Worker가 아직 아무 답도 하지 않았다.
    await h.flush();
    await vi.advanceTimersByTimeAsync(400);
    session.points.push({ x: 0.404, y: 0.5 });
    expect(h.onShown).not.toHaveBeenCalled();
    expect(h.live.update(session)).toBe(true);
  });

  it("도구를 켜면 미리 펼쳐 두고, 되돌리기 등으로 그림이 바뀌면 새 그림을 다시 펼친다", async () => {
    const h = editor();
    h.live.prepare(h.element());
    h.live.prepare(h.element());
    await h.flush();
    expect(h.load.mock.calls).toEqual([["원본"]]);
    h.show("되돌린 그림", ground("#118811"));
    h.live.prepare(h.element());
    await h.flush();
    expect(h.load.mock.calls).toEqual([["원본"], ["되돌린 그림"]]);
    expect(h.workers[0]!.release).toHaveBeenCalledOnce();
  });

  it("혼색 붓을 들면 고른 섞는 방식을 미리 준비하고, 바꾸면 바꾼 방식을 준비한다. 다른 붓과 끈 뒤에는 하지 않는다", async () => {
    const h = editor(), before = getStudioWetMixModelPreference();
    const warmed = () => h.sent.filter((message) => message.type === "warm").map((message) => message.mixModel);
    try {
      setStudioWetMixModelPreference("latent-pigment");
      h.live.prepare(h.element());
      expect(warmed()).toEqual([]);
      h.live.prepare(h.element(), true);
      h.live.prepare(h.element(), true);
      setStudioWetMixModelPreference("ryb");
      expect(warmed()).toEqual(["latent-pigment", "latent-pigment", "ryb"]);
      h.live.close();
      setStudioWetMixModelPreference("lerp");
      expect(warmed()).toHaveLength(3);
    } finally {
      setStudioWetMixModelPreference(before);
    }
  });

  it.each<readonly [string, Partial<ImageEl>]>([["필터가 걸린 그림", { brightness: 0.3 }], ["움직이는 그림", { isAnimatedGif: true }]])("%s은 보여 주지 않는다: 저장할 때 그린다", async (_name, patch) => {
    const h = editor(patch), session = { points: line(0.4) };
    h.live.prepare(h.element());
    h.live.begin(session, h.element(), settings);
    expect([h.live.update(session), h.live.finish(session)]).toEqual([false, null]);
    expect(h.load).not.toHaveBeenCalled();
  });

  it("한동안 쓰지 않거나 도구를 끄면 그림이 차지한 메모리를 놓아준다", async () => {
    vi.useFakeTimers();
    const h = editor();
    h.live.prepare(h.element());
    await h.flush();
    vi.advanceTimersByTime(59_000);
    expect(h.workers[0]!.release).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    expect(h.workers[0]!.release).toHaveBeenCalledOnce();
    h.live.prepare(h.element());
    h.live.close();
    expect(h.workers[1]!.release).toHaveBeenCalledOnce();
  });

  it("도구를 꺼도 뗀 획은 보이던 그림으로 저장할 수 있고, 저장이 끝날 때까지 화면에 남는다", async () => {
    const h = editor(), session = { points: line(0.4) };
    h.live.begin(session, h.element(), settings);
    const drawing = h.live.finish(session)!;
    await h.flush();
    const shown = h.screen();
    h.live.close();
    h.layer.draw();
    expect(h.screen()).toEqual(shown);
    const result = await drawing.on("원본");
    expect(result.status).toBe("drawn");
    drawing.beforeCommit();
    drawing.committed("새 그림");
    if (result.status === "drawn") h.show("새 그림", result.canvas);
    drawing.done();
    h.layer.draw();
    expect(h.screen()).toEqual(shown);
    expect("sceneFunc" in h.node.attrs).toBe(false);
  });
});

describe("그리기 브러시의 모양으로 긋는 획", () => {
  let comb: KeptBrush;
  beforeAll(async () => {
    const selection = (await materializeStudioBrushCatalogSelection("dry-rake"))!;
    comb = { name: selection.catalogName, brush: studioBrushCatalogSelectionSnapshot(DEFAULT_STUDIO_BRUSH_SNAPSHOT, selection, {
      brushId: selection.runtimeBrushId, strokeWidth: 20, brushOpacity: 1, color: "#16100c",
    }) };
  });
  const smudge: RetouchStrokeSettings = { tool: "smudge", radius: 16, strength: 80 };

  it("고른 모양의 붓끝을 Worker로 보내, 둥근 붓과 다른 그림이 보인다", async () => {
    const draw = async () => {
      const h = editor(), session = { points: line(0.4) };
      h.live.begin(session, h.element(), smudge);
      const result = h.live.finish(session)!.on("원본");
      await h.flush();
      await expect(result).resolves.toMatchObject({ status: "drawn" });
      const begun = h.sent.find((message) => message.type === "begin")!;
      return { screen: h.screen(), tip: begun.type === "begin" && begun.tool.kind === "smudge" ? begun.tool.options.tip : null };
    };
    const round = await draw();
    retouchTips.take("smudge", comb);
    const shaped = await draw();
    expect(round.tip).toBeUndefined();
    expect(shaped.tip).toMatchObject({ follows: true });
    expect(shaped.screen).not.toEqual(round.screen);
  });

  it("붓을 들면 첫 획을 긋기 전에 고른 모양의 붓끝을 한 번 만들어 둔다", async () => {
    const h = editor(), place = vi.mocked(placeRetouchTip);
    h.live.prepare(h.element());
    await h.flush();
    place.mockClear();
    h.live.prepare(h.element());
    await h.flush();
    expect(place).not.toHaveBeenCalled(); // 모두 둥근 붓이다.
    retouchTips.take("smudge", comb);
    place.mockClear();
    h.live.prepare(h.element());
    await h.flush();
    expect(place).toHaveBeenCalledExactlyOnceWith(expect.anything(), retouchTips.get("smudge").kept!.brush, h.element(), W, H);
    expect(h.sent.some((message) => message.type === "begin")).toBe(false);
  });

  it("기억해 둔 모양을 불러오는 동안 그은 획도, 둥근 붓으로 잘못 보이지 않고 다 불러온 뒤 그 모양으로 보인다", async () => {
    let loaded!: () => void;
    const loading = new Promise<void>((resolve) => { loaded = resolve; });
    const load = vi.spyOn(retouchTips, "load").mockReturnValue(loading), storage = vi.spyOn(retouchTips, "storage").mockReturnValue("loading");
    const h = editor(), session = { points: line(0.4) }, before = h.screen();
    h.live.prepare(h.element());
    h.live.begin(session, h.element(), smudge);
    const result = h.live.finish(session)!.on("원본");
    await h.flush();
    expect(h.screen()).toEqual(before);
    retouchTips.take("smudge", comb); // 기억해 둔 모양이 들어왔다.
    storage.mockRestore();
    loaded();
    await h.flush();
    await expect(result).resolves.toMatchObject({ status: "drawn" });
    load.mockRestore();
    const begun = h.sent.filter((message) => message.type === "begin");
    expect(begun).toHaveLength(1);
    expect(begun[0]).toMatchObject({ tool: { options: { tip: { follows: true } } } });
  });
});
