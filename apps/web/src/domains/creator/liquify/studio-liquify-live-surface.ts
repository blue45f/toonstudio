/**
 * 긋고 있는 리퀴파이 획을 그림 한 장 위에 계산해 보여 준다.
 *
 * 리퀴파이는 획 전체를 획을 긋기 전의 그림에 한 번에 건다. 그래서 점이 늘 때마다 획이 닿는 네모를 새로 계산해, 앞에 보인 것과
 * 바꾼다. 계산하는 동안 온 점은 모아서 다음에 그리고, 뗀 획은 모든 점으로 한 번 더 그린다.
 */
import { unionRetouchDirtyRect, type RetouchDirtyRect } from "../workspace/retouch-stroke-session";

import type { RetouchLivePatch, RetouchLiveResult, RetouchLiveStroke } from "../workspace/retouch-live-surface";
import type { StudioRasterRetouchNormalizedPoint as StrokePoint } from "../workspace/retouch-raster-gesture";

export interface LiquifyPicture {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

export interface LiquifyLiveStrokeInput {
  /** 지금까지의 점으로 변형한 네모와 그 자리(그림의 원래 픽셀). 달라진 것이 없으면 null. */
  readonly warp: (
    picture: LiquifyPicture, points: readonly StrokePoint[], signal: AbortSignal,
  ) => Promise<{ readonly image: CanvasImageSource; readonly rect: RetouchDirtyRect } | null>;
  /** 바뀐 네모의 둘레에 더 붙일 픽셀. */
  readonly margin: (width: number) => number;
}

export interface LiquifyLiveSurface {
  readonly beginStroke: (input: LiquifyLiveStrokeInput) => RetouchLiveStroke;
  readonly dispose: () => void;
}

interface StrokeState {
  readonly input: LiquifyLiveStrokeInput;
  readonly controller: AbortController;
  readonly result: Promise<RetouchLiveResult>;
  readonly settle: (result: RetouchLiveResult) => void;
  points: readonly StrokePoint[];
  /** 마지막으로 계산한 점의 수와 끝점. 기록이 꽉 차면 수는 그대로인 채 끝점만 바뀐다. */
  warped: { readonly count: number; readonly last: StrokePoint } | null;
  ending: boolean;
  canvas: HTMLCanvasElement | null;
  /** 지금 변형되어 보이는 네모. */
  changed: RetouchDirtyRect | null;
}

export function openLiquifyLiveSurface({ load, onPatch, onFailure, createCanvas }: {
  readonly load: () => Promise<LiquifyPicture>;
  readonly onPatch: (patch: RetouchLivePatch) => void;
  /** 더는 보여 줄 수 없게 되면 한 번 부른다. */
  readonly onFailure: () => void;
  readonly createCanvas: (width: number, height: number) => HTMLCanvasElement;
}): LiquifyLiveSurface {
  /** 그은 차례. 맨 앞의 획만 계산한다. */
  const strokes: StrokeState[] = [];
  /** 마지막으로 끝난 획까지의 그림. */
  let picture: LiquifyPicture | null = null;
  let warping = false;
  let closed = false;

  const close = (): void => {
    if (closed) return;
    closed = true;
    for (const stroke of strokes.splice(0)) {
      stroke.controller.abort();
      stroke.settle({ status: "failed" });
    }
    picture = null;
  };
  const fail = (): void => {
    if (closed) return;
    close();
    onFailure();
  };
  const show = (current: LiquifyPicture, image: CanvasImageSource, rect: RetouchDirtyRect, margin: number, undone?: true): void => {
    const x = Math.max(0, rect.x - margin);
    const y = Math.max(0, rect.y - margin);
    const width = Math.min(current.width, rect.x + rect.width + margin) - x;
    const height = Math.min(current.height, rect.y + rect.height + margin) - y;
    onPatch({ image, rect: { x, y, width, height }, margin, ...(undone ? { undone } : {}) });
  };

  const draw = (stroke: StrokeState, current: LiquifyPicture, part: { readonly image: CanvasImageSource; readonly rect: RetouchDirtyRect }): void => {
    if (!stroke.canvas) {
      stroke.canvas = createCanvas(current.width, current.height);
      stroke.canvas.getContext("2d")?.drawImage(current.image, 0, 0, current.width, current.height);
    }
    const context = stroke.canvas.getContext("2d");
    if (!context) throw new Error("캔버스를 만들 수 없어요.");
    const { changed } = stroke;
    if (changed) {
      const { x, y, width, height } = changed;
      context.clearRect(x, y, width, height);
      context.drawImage(current.image, x, y, width, height, x, y, width, height);
    }
    const { x, y, width, height } = part.rect;
    context.clearRect(x, y, width, height);
    context.drawImage(part.image, x, y, width, height);
    stroke.changed = part.rect;
    show(current, stroke.canvas, changed ? unionRetouchDirtyRect(changed, part.rect) : part.rect, stroke.input.margin(current.width));
  };

  const pump = async (): Promise<void> => {
    const stroke = strokes[0];
    const last = stroke?.points.at(-1);
    if (!stroke || !picture || warping) return;
    if (!last || (stroke.warped?.count === stroke.points.length && stroke.warped.last === last)) {
      if (!stroke.ending) return;
      strokes.shift();
      if (stroke.canvas) picture = { ...picture, image: stroke.canvas };
      stroke.settle(stroke.canvas ? { status: "drawn", canvas: stroke.canvas } : { status: "unchanged" });
      void pump();
      return;
    }
    warping = true;
    stroke.warped = { count: stroke.points.length, last };
    try {
      const part = await stroke.input.warp(picture, [...stroke.points], stroke.controller.signal);
      if (part && picture && strokes[0] === stroke) draw(stroke, picture, part);
    } catch {
      if (!stroke.controller.signal.aborted) fail();
    } finally {
      warping = false;
    }
    void pump();
  };

  void load().then((loaded) => {
    if (closed) return;
    if (!(loaded.width > 0 && loaded.height > 0)) throw new Error("보여 줄 수 없는 크기예요.");
    picture = loaded;
    return pump();
  }).catch(fail);

  return {
    beginStroke(input) {
      let settle: StrokeState["settle"] = () => undefined;
      const result = new Promise<RetouchLiveResult>((resolve) => { settle = resolve; });
      const stroke: StrokeState = {
        input, controller: new AbortController(), result, settle, points: [], warped: null, ending: false, canvas: null, changed: null,
      };
      if (closed) settle({ status: "failed" });
      else strokes.push(stroke);
      return {
        update(points) {
          stroke.points = points;
          void pump();
        },
        finish(points) {
          stroke.points = points;
          stroke.ending = true;
          void pump();
          return result;
        },
        cancel() {
          const at = strokes.indexOf(stroke);
          if (at < 0) return;
          strokes.splice(at, 1);
          stroke.controller.abort();
          if (stroke.changed && picture) show(picture, picture.image, stroke.changed, input.margin(picture.width), true);
          settle({ status: "unchanged" });
          void pump();
        },
      };
    },
    dispose: close,
  };
}
