export type StudioRectGridAxis = "both" | "horizontal" | "vertical";

export const STUDIO_RECT_GRID_AXIS_EVENT = "toonstudio:rect-grid-axis";

export function normalizeStudioRectGridAxis(value: unknown): StudioRectGridAxis {
  return value === "horizontal" || value === "vertical" ? value : "both";
}

export interface StudioRectGridPath {
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
}

/** 5칸마다 굵은 선. `major`가 아니면 그 사이 가는 선만 그린다. */
export function drawStudioRectGridCadence(
  context: StudioRectGridPath,
  input: {
    readonly canvasWidth: number;
    readonly canvasHeight: number;
    readonly gridSize: number;
    readonly major: boolean;
    readonly axis?: StudioRectGridAxis;
  },
): void {
  const axis = input.axis ?? "both";
  const gridSize = input.gridSize;
  const numCols = Math.ceil(input.canvasWidth / gridSize);
  const numRows = Math.ceil(input.canvasHeight / gridSize);
  context.beginPath();
  if (axis !== "horizontal") {
    for (let index = 0; index <= numCols; index += 1) {
      if ((index % 5 === 0) !== input.major) continue;
      const x = index * gridSize;
      context.moveTo(x, 0);
      context.lineTo(x, input.canvasHeight);
    }
  }
  if (axis !== "vertical") {
    for (let index = 0; index <= numRows; index += 1) {
      if ((index % 5 === 0) !== input.major) continue;
      const y = index * gridSize;
      context.moveTo(0, y);
      context.lineTo(input.canvasWidth, y);
    }
  }
}

let axis: StudioRectGridAxis = "both";
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function readStudioRectGridAxis(): StudioRectGridAxis {
  return axis;
}

/** 가로·세로는 기본이라 페이지 키를 남기지 않는다. */
export function studioRectGridAxisForDocument(next: StudioRectGridAxis): "horizontal" | "vertical" | undefined {
  const normalized = normalizeStudioRectGridAxis(next);
  return normalized === "both" ? undefined : normalized;
}

export function setStudioRectGridAxis(next: StudioRectGridAxis): void {
  const normalized = normalizeStudioRectGridAxis(next);
  if (axis === normalized) return;
  axis = normalized;
  notify();
}

/** 화면 격자를 바꾸고, 편집 호스트가 현재 페이지에 적도록 알린다. */
export function requestStudioRectGridAxis(next: StudioRectGridAxis): StudioRectGridAxis {
  const normalized = normalizeStudioRectGridAxis(next);
  setStudioRectGridAxis(normalized);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(STUDIO_RECT_GRID_AXIS_EVENT, { detail: normalized }));
  }
  return normalized;
}

export function subscribeStudioRectGridAxis(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetStudioRectGridAxisForTests(): void {
  axis = "both";
  notify();
}
