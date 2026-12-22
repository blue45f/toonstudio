/**
 * 남아 있는 잉크의 양(0~1)을 실제 합성 규칙대로 계산하는 시험용 2D 캔버스.
 *
 * jsdom의 캔버스는 그림을 그리지 못한다. 지우기·자르기처럼 겹친 결과가 중요한 부품은 이 캔버스를 깔고 진짜 Konva로
 * 그려 확인한다. 축에 나란한 네모를 칠하고 다른 캔버스를 옮겨 그리는 일만 할 줄 안다.
 */
import { vi } from "vitest";

import { studioKonvaRuntime } from "../render/studio-konva-runtime";

interface Ink {
  readonly width: number;
  readonly height: number;
  readonly alpha: Float32Array;
}

type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

interface State {
  matrix: Matrix;
  globalAlpha: number;
  globalCompositeOperation: string;
}

const inks = new WeakMap<HTMLCanvasElement, Ink>();

/** 캔버스에 남은 잉크. 실제 캔버스처럼 크기가 바뀌면 비워진다. */
export function readStudioInk(canvas: HTMLCanvasElement): Ink {
  const known = inks.get(canvas);
  if (known && known.width === canvas.width && known.height === canvas.height) return known;
  const fresh = { width: canvas.width, height: canvas.height, alpha: new Float32Array(canvas.width * canvas.height) };
  inks.set(canvas, fresh);
  return fresh;
}

/** 지금 떠 있는 Konva 무대의 첫 레이어를 다시 그리고, 자리마다 남은 잉크를 0.01 단위로 읽는다. */
export function drawStudioInk(): (x: number, y: number) => number {
  const layer = studioKonvaRuntime.stages.at(-1)?.getLayers()[0];
  if (!layer) throw new Error("그려진 Konva 레이어가 없어요.");
  layer.draw();
  const { alpha, width } = readStudioInk(layer.getNativeCanvasElement());
  return (x, y) => Math.round((alpha[y * width + x] ?? 0) * 100) / 100;
}

function mix(operation: string, before: number, source: number): number {
  if (operation === "destination-out") return before * (1 - source);
  if (operation === "source-in") return before * source;
  return source + before * (1 - source);
}

function createInkContext(canvas: HTMLCanvasElement): object {
  let state: State = { matrix: [1, 0, 0, 1, 0, 0], globalAlpha: 1, globalCompositeOperation: "source-over" };
  const stack: State[] = [];

  const visit = (x: number, y: number, width: number, height: number, paint: (index: number, column: number, row: number) => void) => {
    const [a, , , d, e, f] = state.matrix;
    const ink = readStudioInk(canvas);
    const right = Math.min(ink.width, Math.round(a * (x + width) + e));
    const bottom = Math.min(ink.height, Math.round(d * (y + height) + f));
    for (let row = Math.max(0, Math.round(d * y + f)); row < bottom; row += 1) {
      for (let column = Math.max(0, Math.round(a * x + e)); column < right; column += 1) paint(row * ink.width + column, column, row);
    }
  };
  const put = (index: number, source: number) => {
    const { alpha } = readStudioInk(canvas);
    alpha[index] = mix(state.globalCompositeOperation, alpha[index] ?? 0, source);
  };
  const transform = (a: number, _b: number, _c: number, d: number, e: number, f: number) => {
    const [scaleX, , , scaleY, left, top] = state.matrix;
    state.matrix = [scaleX * a, 0, 0, scaleY * d, scaleX * e + left, scaleY * f + top];
  };

  const methods = {
    canvas,
    save: () => { stack.push({ ...state }); },
    restore: () => { state = stack.pop() ?? state; },
    transform,
    setTransform: (...matrix: Matrix) => { state.matrix = matrix; },
    getTransform: () => {
      const [a, b, c, d, e, f] = state.matrix;
      return { a, b, c, d, e, f };
    },
    scale: (x: number, y: number) => transform(x, 0, 0, y, 0, 0),
    translate: (x: number, y: number) => transform(1, 0, 0, 1, x, y),
    clearRect: (x: number, y: number, width: number, height: number) => {
      const { alpha } = readStudioInk(canvas);
      visit(x, y, width, height, (index) => { alpha[index] = 0; });
    },
    fillRect: (x: number, y: number, width: number, height: number) => {
      visit(x, y, width, height, (index) => put(index, state.globalAlpha));
    },
    drawImage: (image: HTMLCanvasElement, ...at: number[]) => {
      const from = readStudioInk(image);
      const [sx, sy, sw, sh, dx, dy, dw, dh] = (
        at.length === 8 ? at : [0, 0, from.width, from.height, at[0], at[1], at[2] ?? from.width, at[3] ?? from.height]
      ) as [number, number, number, number, number, number, number, number];
      const [a, , , d, e, f] = state.matrix;
      const painted = new Map<number, number>();
      visit(dx, dy, dw, dh, (index, column, row) => {
        const u = Math.floor(sx + ((column + 0.5 - e) / a - dx) * (sw / dw));
        const v = Math.floor(sy + ((row + 0.5 - f) / d - dy) * (sh / dh));
        painted.set(index, (from.alpha[v * from.width + u] ?? 0) * state.globalAlpha);
      });
      // 겹친 곳만 남기는 합성은 그림이 닿지 않은 자리도 지우므로 캔버스 전체를 훑는다.
      if (state.globalCompositeOperation === "source-in") {
        for (let index = 0; index < readStudioInk(canvas).alpha.length; index += 1) put(index, painted.get(index) ?? 0);
      } else for (const [index, source] of painted) put(index, source);
    },
    // Konva는 읽은 값을 흐리는 브라우저인지 알아보려고 회색(40)을 칠한 뒤 되읽는다. 그대로 돌려주면 아닌 것으로 본다.
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => (index % 4 === 3 ? 255 : 40)),
    }),
  };
  return new Proxy(methods, {
    get: (target, name) => Reflect.get(name in state ? state : target, name) ?? (() => undefined),
    set: (_target, name, value) => {
      if (name in state) state = { ...state, [name]: value };
      return true;
    },
  });
}

/** 이 시험이 끝날 때까지(`vi.restoreAllMocks`) 모든 캔버스를 잉크 계산 캔버스로 바꾼다. */
export function installStudioInkCanvas(): void {
  const contexts = new WeakMap<HTMLCanvasElement, object>();
  const getContext = function (this: HTMLCanvasElement) {
    const context = contexts.get(this) ?? createInkContext(this);
    contexts.set(this, context);
    return context;
  } as HTMLCanvasElement["getContext"];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(getContext);
}
