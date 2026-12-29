/**
 * 긋는 동안 픽셀 획을 계산해 보여 주는 그림 한 장.
 *
 * 그림의 픽셀은 Worker가 들고 있고, 여기서는 획마다 캔버스를 하나 만들어 바뀐 네모만 붙인다. 끝난 획의 캔버스는 다시
 * 건드리지 않는다. 그래서 보이던 그대로 저장할 수 있고, 저장하는 동안에도 다음 획을 그 위에 이어 그을 수 있다.
 *
 * 점은 앞에 보낸 것의 답이 온 뒤에 모아서 보낸다. 가벼운 붓은 밀린 점을 한꺼번에 따라잡는다. 큰 그림의 큰 붓처럼 계산이 펜보다 느리면
 * 답이 금방 올 만큼만 나눠 보낸다. 한꺼번에 보내면 답이 갈수록 늦어져 화면이 몇 초씩 멈춘다.
 */
import { flipNormalizedPoint } from "../studio-magic-wand";
import { unionRetouchDirtyRect } from "./retouch-stroke-session";

import type { StudioWetMixModel } from "../brush/studio-wet-mix-model";
import type { RetouchDabWeights } from "./retouch-dab-path";
import type { StudioRasterRetouchNormalizedPoint as StrokePoint } from "./retouch-raster-gesture";
import type { RetouchLiveTool, RetouchLiveWorkerRequest, RetouchLiveWorkerResponse } from "./retouch-live-protocol";
import type { RetouchDirtyRect } from "./retouch-stroke-session";

/** 이보다 큰 그림은 긋는 동안 보여 주지 않는다. 저장한 그림을 곧바로 다시 보여 주는 캐시의 한도와 같다. */
export const RETOUCH_LIVE_MAX_PIXELS = 24 * 1024 * 1024;

/** 한 번에 보내는 점은 이만큼(ms) 걸릴 만큼이다. */
const ANSWER_GOAL_MS = 60;
/** 붓이 얼마나 느린지 아직 모를 때 보내는 점의 수. */
const FIRST_POINTS = 8;

export interface RetouchLivePatch {
  readonly image: CanvasImageSource;
  readonly rect: RetouchDirtyRect;
  readonly margin: number;
  /** 네모 안의 픽셀. 없으면 image 에서 읽는다. */
  readonly pixels?: Uint8ClampedArray<ArrayBuffer>;
  /** 획을 취소해 앞의 그림으로 돌아가는 조각. */
  readonly undone?: true;
}

export interface RetouchLiveWorker {
  onmessage: ((event: MessageEvent<RetouchLiveWorkerResponse>) => void) | null;
  onerror: ((event: { readonly message?: string }) => void) | null;
  postMessage(message: RetouchLiveWorkerRequest, transfer: Transferable[]): void;
  /** 다 썼다. 곧 다시 쓸 Worker라면 살려 두어도 된다. */
  release(): void;
}

export interface RetouchLivePlatform {
  readonly createWorker: () => RetouchLiveWorker | null;
  readonly createCanvas: (width: number, height: number) => HTMLCanvasElement;
  readonly createBitmap: (source: CanvasImageSource) => Promise<ImageBitmap>;
}

export type RetouchLiveResult =
  | { readonly status: "drawn"; readonly canvas: HTMLCanvasElement }
  | { readonly status: "unchanged" }
  /** 계산하지 못했다. 획은 저장할 때 처음부터 다시 그려야 한다. */
  | { readonly status: "failed" };

export interface RetouchLiveStroke {
  /** 획의 처음부터 지금까지의 점(그림 안 0~1, 화면에 보이는 방향). 새로 온 점만 계산한다. */
  readonly update: (points: readonly StrokePoint[]) => void;
  readonly finish: (points: readonly StrokePoint[]) => Promise<RetouchLiveResult>;
  readonly cancel: () => void;
  /** 이 획의 계산이 한 번이라도 답했으면 true. 바뀐 픽셀이 없는 답도 센다. */
  readonly answered?: () => boolean;
}

export interface RetouchLiveStrokeInput {
  /** 그림의 원래 크기에 맞춘 도구 설정. */
  readonly tool: (width: number, height: number) => RetouchLiveTool;
  /** 바뀐 네모의 둘레에 더 붙여 받을 픽셀. */
  readonly margin: (width: number) => number;
  /** 펜 필압이 도장의 크기와 세기에 하는 일. 없으면 필압을 읽지 않는다. */
  readonly weigh?: (pressure: number | undefined) => RetouchDabWeights;
}

export interface RetouchLiveSurface {
  readonly beginStroke: (input: RetouchLiveStrokeInput) => RetouchLiveStroke;
  /** 이 섞는 방식을 곧 쓴다. 첫 획이 기다리지 않게 미리 준비한다. */
  readonly warm: (mixModel: StudioWetMixModel) => void;
  readonly dispose: () => void;
}

interface OpenImage {
  readonly width: number;
  readonly height: number;
  /** 마지막으로 끝난 획까지의 그림. */
  newest: CanvasImageSource;
}

interface StrokeState {
  readonly id: number;
  readonly input: RetouchLiveStrokeInput;
  readonly result: Promise<RetouchLiveResult>;
  readonly settle: (result: RetouchLiveResult) => void;
  points: readonly StrokePoint[];
  sent: number;
  lastSent: StrokePoint | null;
  /** 마지막으로 보낸 때와 점의 수, 그 답으로 잰 점 하나의 시간(ms). */
  sentAt: number;
  sentCount: number;
  pace: number | null;
  answered: boolean;
  margin: number;
  phase: "waiting" | "drawing" | "closed";
  answersDue: number;
  ending: boolean;
  canvas: HTMLCanvasElement | null;
  touched: RetouchDirtyRect | null;
}

let nextStrokeId = 1;

export function openRetouchLiveSurface({ load, flipX, flipY, onPatch, onFailure, platform }: {
  readonly load: () => Promise<{ readonly image: CanvasImageSource; readonly width: number; readonly height: number }>;
  readonly flipX: boolean;
  readonly flipY: boolean;
  readonly onPatch: (patch: RetouchLivePatch) => void;
  /** 더는 보여 줄 수 없게 되면 한 번 부른다. */
  readonly onFailure: () => void;
  readonly platform: RetouchLivePlatform;
}): RetouchLiveSurface {
  /** 그은 차례. 맨 앞의 획만 Worker와 말한다. */
  const strokes: StrokeState[] = [];
  let worker: RetouchLiveWorker | null = null;
  let image: OpenImage | null = null;
  let closed = false;

  const close = (): void => {
    if (closed) return;
    closed = true;
    for (const stroke of strokes.splice(0)) stroke.settle({ status: "failed" });
    if (worker) { worker.onmessage = null; worker.onerror = null; worker.release(); }
    worker = null;
    image = null;
  };
  const fail = (): void => {
    if (closed) return;
    close();
    onFailure();
  };
  const leave = (stroke: StrokeState, result: RetouchLiveResult): void => {
    strokes.splice(strokes.indexOf(stroke), 1);
    stroke.settle(result);
    pump();
  };

  const takeNewPoints = (stroke: StrokeState, { width, height }: OpenImage): Float64Array<ArrayBuffer> => {
    const most = stroke.pace === null ? FIRST_POINTS : Math.max(1, Math.floor(ANSWER_GOAL_MS / stroke.pace));
    const fresh = stroke.points.slice(stroke.sent, stroke.sent + most);
    stroke.sent += fresh.length;
    const last = stroke.points.at(-1);
    // 획의 기록이 꽉 차면 길이는 그대로인 채 마지막 점만 갈아 끼워진다.
    if (fresh.length === 0 && last && last !== stroke.lastSent) fresh.push(last);
    stroke.lastSent = fresh.at(-1) ?? stroke.lastSent;
    const samples = new Float64Array(fresh.length * 4);
    for (let index = 0; index < fresh.length; index += 1) {
      const point = fresh[index]!;
      const own = flipNormalizedPoint(point, flipX, flipY);
      const { size = 1, strength = 1 } = stroke.input.weigh?.(point.pressure) ?? {};
      const base = index * 4;
      samples[base] = own.x * width;
      samples[base + 1] = own.y * height;
      samples[base + 2] = size;
      samples[base + 3] = strength;
    }
    return samples;
  };

  const pump = (): void => {
    const stroke = strokes[0];
    if (!stroke || !image || !worker || stroke.answersDue > 0 || stroke.phase === "closed") return;
    if (stroke.phase === "waiting") {
      stroke.phase = "drawing";
      stroke.margin = stroke.input.margin(image.width);
      const tool = stroke.input.tool(image.width, image.height);
      worker.postMessage({ type: "begin", stroke: stroke.id, tool, margin: stroke.margin }, []);
    }
    const samples = takeNewPoints(stroke, image);
    if (samples.length > 0) {
      stroke.answersDue += 1;
      stroke.sentAt = performance.now();
      stroke.sentCount = samples.length / 4;
      worker.postMessage({ type: "points", stroke: stroke.id, samples }, [samples.buffer]);
    }
    if (stroke.ending && stroke.sent === stroke.points.length) {
      stroke.phase = "closed";
      stroke.answersDue += 1;
      worker.postMessage({ type: "end", stroke: stroke.id }, []);
    }
  };

  const draw = (stroke: StrokeState, current: OpenImage, rect: RetouchDirtyRect, pixels: Uint8ClampedArray<ArrayBuffer>): void => {
    if (!stroke.canvas) {
      stroke.canvas = platform.createCanvas(current.width, current.height);
      stroke.canvas.getContext("2d")?.drawImage(current.newest, 0, 0, current.width, current.height);
    }
    const context = stroke.canvas.getContext("2d");
    if (!context) throw new Error("캔버스를 만들 수 없어요.");
    const expectedBytes = rect.width * rect.height * 4;
    let putDirect = false;
    if (
      typeof ImageData === "function"
      && pixels.buffer instanceof ArrayBuffer
      && pixels.byteLength === expectedBytes
    ) {
      try {
        context.putImageData(new ImageData(pixels, rect.width, rect.height), rect.x, rect.y);
        putDirect = true;
      } catch {
        putDirect = false;
      }
    }
    if (!putDirect) {
      const part = context.createImageData(rect.width, rect.height);
      part.data.set(pixels);
      context.putImageData(part, rect.x, rect.y);
    }
    stroke.touched = stroke.touched ? unionRetouchDirtyRect(stroke.touched, rect) : rect;
    onPatch({ image: stroke.canvas, rect, margin: stroke.margin, pixels });
  };

  const receive = (response: RetouchLiveWorkerResponse): void => {
    if (response.type === "failure") { fail(); return; }
    const stroke = strokes[0];
    if (!stroke || !image || stroke.id !== response.stroke) return; // 취소했거나 앞 그림의 획이다.
    stroke.answersDue -= 1;
    stroke.answered = true;
    // 아무것도 칠하지 않은 답은 금방 온다. 그것으로 재면 밀린 점을 한꺼번에 보내게 된다.
    if (!response.done && response.rect) stroke.pace = (performance.now() - stroke.sentAt) / stroke.sentCount;
    if (response.rect && response.data) draw(stroke, image, response.rect, response.data);
    if (!response.done) { pump(); return; }
    if (stroke.canvas) image.newest = stroke.canvas;
    leave(stroke, stroke.canvas ? { status: "drawn", canvas: stroke.canvas } : { status: "unchanged" });
  };

  void (async () => {
    worker = platform.createWorker();
    if (!worker) throw new Error("Worker를 쓸 수 없어요.");
    worker.onerror = fail;
    worker.onmessage = (event) => {
      try { receive(event.data); } catch { fail(); }
    };
    const source = await load();
    if (closed) return;
    const { width, height } = source;
    if (!(width > 0 && height > 0) || width * height > RETOUCH_LIVE_MAX_PIXELS) throw new Error("보여 줄 수 없는 크기예요.");
    const pixels = await platform.createBitmap(source.image);
    if (closed || !worker) return;
    worker.postMessage({ type: "open", width, height, pixels }, [pixels]);
    image = { width, height, newest: source.image };
    pump();
  })().catch(fail);

  return {
    beginStroke(input) {
      let settle: StrokeState["settle"] = () => undefined;
      const result = new Promise<RetouchLiveResult>((resolve) => { settle = resolve; });
      const stroke: StrokeState = {
        id: nextStrokeId, input, result, settle, points: [], sent: 0, lastSent: null, sentAt: 0, sentCount: 0, pace: null,
        answered: false, margin: 0, phase: "waiting", answersDue: 0, ending: false, canvas: null, touched: null,
      };
      nextStrokeId += 1;
      if (closed) settle({ status: "failed" });
      else strokes.push(stroke);
      return {
        update(points) {
          stroke.points = points;
          pump();
        },
        finish(points) {
          stroke.points = points;
          stroke.ending = true;
          pump();
          return result;
        },
        cancel() {
          if (!strokes.includes(stroke)) return;
          if (stroke.phase !== "waiting") worker?.postMessage({ type: "cancel", stroke: stroke.id }, []);
          if (stroke.touched && image) onPatch({ image: image.newest, rect: stroke.touched, margin: stroke.margin, undone: true });
          leave(stroke, { status: "unchanged" });
        },
        answered: () => stroke.answered,
      };
    },
    warm: (mixModel) => { worker?.postMessage({ type: "warm", mixModel }, []); },
    dispose: close,
  };
}
