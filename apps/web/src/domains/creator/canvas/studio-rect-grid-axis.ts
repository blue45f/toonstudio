const STORAGE_KEY = "toonstudio:rect-grid-axis:v1";

export type StudioRectGridAxis = "both" | "horizontal" | "vertical";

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

let axis: StudioRectGridAxis | null = null;
const listeners = new Set<() => void>();

function readStoredAxis(): StudioRectGridAxis {
  try {
    return normalizeStudioRectGridAxis(globalThis.localStorage?.getItem(STORAGE_KEY));
  } catch {
    return "both";
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function readStudioRectGridAxis(): StudioRectGridAxis {
  axis ??= readStoredAxis();
  return axis;
}

export function setStudioRectGridAxis(next: StudioRectGridAxis): void {
  const normalized = normalizeStudioRectGridAxis(next);
  if (readStudioRectGridAxis() === normalized) return;
  axis = normalized;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, normalized);
  } catch {
    // 저장소가 막혀 있어도 이번 화면의 격자는 바꾼다.
  }
  notify();
}

export function subscribeStudioRectGridAxis(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetStudioRectGridAxisForTests(): void {
  axis = "both";
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    // 테스트 환경에 저장소가 없어도 메모리 값은 초기화한다.
  }
  notify();
}
