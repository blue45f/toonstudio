/**
 * 손그림 콘티 → 컷 분할 후보 → 장면 카드·구조 지도 변환 모델.
 *
 * 원칙:
 * - 분할은 이 기기 안에서 규칙 기반으로만 한다. 회색조 격자의 잉크를
 *   행·열로 투영해 여백 띠(gutter)를 찾고, 가장 넓은 여백부터
 *   재귀적으로 나눈다(XY-cut). 서버·외부 호출은 없다.
 * - 후보는 확정값이 아니다. 작가가 나누기·합치기·지우기·순서 바꾸기로
 *   조정하고, 확정할 때만 장면 카드와 구조 지도 장면 노드로 바뀐다.
 * - 변환 결과의 목표·갈등·전환 칸은 비워 둔다. 손그림에서 읽지 못한
 *   내용을 지어내지 않는다. 안내(guide·memo)에는 컷 위치 실측만 적는다.
 * - 서버 AI 분석(대사·인물 인식 등)은 아직 연결하지 않았다.
 *   요청 모양과 단계 계획만 골격으로 둔다(buildSketchServerAnalysisPlan).
 */
import {
  addStoryMapNode,
  createStoryStructureMap,
  type StoryStructureMap,
} from "./story-structure-map-model";
import {
  renumberSceneCards,
  type StructureSceneCard,
} from "./studio-structure-scene-cards";

/** 회색조 격자. 0=검정, 255=흰색. data 길이는 width*height. */
export interface SketchGrayGrid {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
}

export interface SketchCutRect {
  /** 왼쪽·위쪽 위치. 이미지 너비·높이 대비 0~1. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SketchCutCandidate {
  readonly id: string;
  /** 읽는 순서. 0부터 연속. */
  readonly order: number;
  readonly rect: SketchCutRect;
  /** 컷 안에서 잉크로 판정한 픽셀 비율 0~1. 수기 분할이면 null. */
  readonly inkRatio: number | null;
  readonly source: "auto" | "manual";
}

export interface SketchDetectOptions {
  /**
   * 잉크 판정 민감도 0~100. 클수록 옅은 선도 잉크로 센다.
   * 기본 50. 임계값은 Otsu 값에 이 값을 반영해 조정한다.
   */
  readonly sensitivity?: number;
  /** 후보 최대 개수. 기본 24. */
  readonly maxCuts?: number;
}

export interface SketchDetectResult {
  readonly cuts: readonly SketchCutCandidate[];
  /** 실제로 쓴 잉크 임계값(0~255). 이 값보다 어두우면 잉크다. */
  readonly inkThreshold: number;
  /** 전체 이미지 잉크 비율 0~1. */
  readonly inkRatio: number;
}

const DEFAULT_MAX_CUTS = 24;
const MAX_DEPTH = 6;
/** 이보다 작은 조각은 얼룩으로 보고 후보에서 뺀다(면적 비율). */
const MIN_AREA_RATIO = 0.004;

interface PixelRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Otsu 임계값. 히스토그램이 한쪽으로 쏠리면 중간값으로 안전 복귀한다. */
export function sketchInkThreshold(
  grid: SketchGrayGrid,
  sensitivity = 50,
): number {
  const histogram = Array.from({ length: 256 }, () => 0);
  const total = Math.min(grid.data.length, grid.width * grid.height);
  for (let index = 0; index < total; index += 1) {
    const value = Math.max(0, Math.min(255, Math.round(grid.data[index] ?? 255)));
    histogram[value] = (histogram[value] ?? 0) + 1;
  }
  let sum = 0;
  for (let value = 0; value < 256; value += 1) sum += value * (histogram[value] ?? 0);
  let backgroundWeight = 0;
  let backgroundSum = 0;
  let bestVariance = -1;
  let threshold = 160;
  for (let value = 0; value < 256; value += 1) {
    backgroundWeight += histogram[value] ?? 0;
    if (backgroundWeight === 0) continue;
    const foregroundWeight = total - backgroundWeight;
    if (foregroundWeight === 0) break;
    backgroundSum += value * (histogram[value] ?? 0);
    const backgroundMean = backgroundSum / backgroundWeight;
    const foregroundMean = (sum - backgroundSum) / foregroundWeight;
    const variance =
      backgroundWeight *
      foregroundWeight *
      (backgroundMean - foregroundMean) ** 2;
    if (variance > bestVariance) {
      bestVariance = variance;
      threshold = value;
    }
  }
  const clampedSensitivity = Math.max(0, Math.min(100, sensitivity));
  // 민감도 50이 Otsu 그대로, 0이면 40 낮게(진한 선만), 100이면 40 높게(옅은 선도).
  const adjusted = threshold + Math.round(((clampedSensitivity - 50) / 50) * 40);
  return Math.max(40, Math.min(235, adjusted));
}

function inkMask(grid: SketchGrayGrid, threshold: number): Uint8Array {
  const total = grid.width * grid.height;
  const mask = new Uint8Array(total);
  for (let index = 0; index < total; index += 1) {
    mask[index] = (grid.data[index] ?? 255) <= threshold ? 1 : 0;
  }
  return mask;
}

function countInk(
  mask: Uint8Array,
  width: number,
  rect: PixelRect,
): number {
  let count = 0;
  for (let y = rect.y0; y < rect.y1; y += 1) {
    const rowStart = y * width;
    for (let x = rect.x0; x < rect.x1; x += 1) {
      count += mask[rowStart + x] ?? 0;
    }
  }
  return count;
}

/** 잉크가 있는 범위로 좁힌다. 잉크가 없으면 null. */
function trimToInk(
  mask: Uint8Array,
  width: number,
  rect: PixelRect,
): PixelRect | null {
  let x0 = rect.x1;
  let y0 = rect.y1;
  let x1 = rect.x0;
  let y1 = rect.y0;
  for (let y = rect.y0; y < rect.y1; y += 1) {
    const rowStart = y * width;
    for (let x = rect.x0; x < rect.x1; x += 1) {
      if (mask[rowStart + x]) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x + 1 > x1) x1 = x + 1;
        if (y + 1 > y1) y1 = y + 1;
      }
    }
  }
  if (x1 <= x0 || y1 <= y0) return null;
  return { x0, y0, x1, y1 };
}

interface Gutter {
  readonly axis: "row" | "column";
  readonly start: number;
  readonly end: number;
}

/**
 * 영역 안에서 가장 넓은 내부 여백 띠를 찾는다.
 * 여백 판정: 그 줄의 잉크 비율이 0.5% 이하. 띠 너비가 최소 기준
 * (영역 크기의 1.2% 또는 3px 중 큰 값) 이상이어야 나눈다.
 */
function widestGutter(
  mask: Uint8Array,
  width: number,
  rect: PixelRect,
): Gutter | null {
  const rectWidth = rect.x1 - rect.x0;
  const rectHeight = rect.y1 - rect.y0;
  const rowInk = Array.from({ length: rectHeight }, () => 0);
  const columnInk = Array.from({ length: rectWidth }, () => 0);
  for (let y = 0; y < rectHeight; y += 1) {
    const rowStart = (rect.y0 + y) * width;
    for (let x = 0; x < rectWidth; x += 1) {
      const ink = mask[rowStart + rect.x0 + x] ?? 0;
      rowInk[y] = (rowInk[y] ?? 0) + ink;
      columnInk[x] = (columnInk[x] ?? 0) + ink;
    }
  }
  const findBand = (
    counts: readonly number[],
    crossSize: number,
    minBand: number,
  ): { start: number; end: number } | null => {
    const limit = Math.max(1, Math.floor(crossSize * 0.005));
    let best: { start: number; end: number } | null = null;
    let runStart: number | null = null;
    for (let index = 0; index <= counts.length; index += 1) {
      const empty = index < counts.length && (counts[index] ?? 0) <= limit;
      if (empty && runStart === null) runStart = index;
      if (!empty && runStart !== null) {
        // 가장자리 여백은 이미 잘라냈으므로 내부 띠만 남는다.
        if (runStart > 0 && index < counts.length && index - runStart >= minBand) {
          if (!best || index - runStart > best.end - best.start) {
            best = { start: runStart, end: index };
          }
        }
        runStart = null;
      }
    }
    return best;
  };
  const rowBand = findBand(rowInk, rectWidth, Math.max(3, rectHeight * 0.012));
  const columnBand = findBand(
    columnInk,
    rectHeight,
    Math.max(3, rectWidth * 0.012),
  );
  if (!rowBand && !columnBand) return null;
  // 상대 너비가 큰 쪽으로 먼저 나눈다. 같으면 가로 띠(행 분할)를 먼저.
  const rowScore = rowBand ? (rowBand.end - rowBand.start) / rectHeight : 0;
  const columnScore = columnBand
    ? (columnBand.end - columnBand.start) / rectWidth
    : 0;
  if (rowBand && rowScore >= columnScore) {
    return {
      axis: "row",
      start: rect.y0 + rowBand.start,
      end: rect.y0 + rowBand.end,
    };
  }
  const band = columnBand as { start: number; end: number };
  return {
    axis: "column",
    start: rect.x0 + band.start,
    end: rect.x0 + band.end,
  };
}

function segment(
  mask: Uint8Array,
  width: number,
  rect: PixelRect,
  depth: number,
  leaves: PixelRect[],
  budget: { remaining: number },
): void {
  const trimmed = trimToInk(mask, width, rect);
  if (!trimmed) return;
  if (depth >= MAX_DEPTH || budget.remaining <= 1) {
    leaves.push(trimmed);
    return;
  }
  const gutter = widestGutter(mask, width, trimmed);
  if (!gutter) {
    leaves.push(trimmed);
    return;
  }
  budget.remaining -= 1;
  if (gutter.axis === "row") {
    segment(mask, width, { ...trimmed, y1: gutter.start }, depth + 1, leaves, budget);
    segment(mask, width, { ...trimmed, y0: gutter.end }, depth + 1, leaves, budget);
  } else {
    segment(mask, width, { ...trimmed, x1: gutter.start }, depth + 1, leaves, budget);
    segment(mask, width, { ...trimmed, x0: gutter.end }, depth + 1, leaves, budget);
  }
}

/** 위에서 아래, 같은 줄에서는 왼쪽에서 오른쪽 순서로 정렬한다. */
function readingOrder(rects: readonly PixelRect[]): PixelRect[] {
  const sorted = [...rects].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  const rows: PixelRect[][] = [];
  for (const rect of sorted) {
    const row = rows.find((entries) => {
      const first = entries[0] as PixelRect;
      const overlap =
        Math.min(first.y1, rect.y1) - Math.max(first.y0, rect.y0);
      const shorter = Math.min(first.y1 - first.y0, rect.y1 - rect.y0);
      return shorter > 0 && overlap / shorter > 0.5;
    });
    if (row) row.push(rect);
    else rows.push([rect]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x0 - b.x0));
}

/**
 * 손그림 이미지 격자에서 컷 후보를 만든다.
 * 잉크가 없거나 격자가 비면 후보 없이 돌려준다 — 지어내지 않는다.
 */
export function detectSketchCuts(
  grid: SketchGrayGrid,
  options: SketchDetectOptions = {},
): SketchDetectResult {
  const threshold = sketchInkThreshold(grid, options.sensitivity ?? 50);
  if (grid.width <= 0 || grid.height <= 0 || grid.data.length === 0) {
    return Object.freeze({
      cuts: Object.freeze([]),
      inkThreshold: threshold,
      inkRatio: 0,
    });
  }
  const mask = inkMask(grid, threshold);
  const totalInk = countInk(mask, grid.width, {
    x0: 0,
    y0: 0,
    x1: grid.width,
    y1: grid.height,
  });
  const inkRatio = totalInk / (grid.width * grid.height);
  if (totalInk === 0) {
    return Object.freeze({
      cuts: Object.freeze([]),
      inkThreshold: threshold,
      inkRatio: 0,
    });
  }
  const maxCuts = Math.max(1, Math.min(64, options.maxCuts ?? DEFAULT_MAX_CUTS));
  const leaves: PixelRect[] = [];
  segment(
    mask,
    grid.width,
    { x0: 0, y0: 0, x1: grid.width, y1: grid.height },
    0,
    leaves,
    { remaining: maxCuts },
  );
  const imageArea = grid.width * grid.height;
  const kept = leaves.filter(
    (rect) =>
      ((rect.x1 - rect.x0) * (rect.y1 - rect.y0)) / imageArea >= MIN_AREA_RATIO,
  );
  const ordered = readingOrder(kept.length > 0 ? kept : leaves);
  const cuts = ordered.map((rect, index) => {
    const area = (rect.x1 - rect.x0) * (rect.y1 - rect.y0);
    return Object.freeze({
      id: `sketch-cut-${index + 1}`,
      order: index,
      rect: Object.freeze({
        x: rect.x0 / grid.width,
        y: rect.y0 / grid.height,
        width: (rect.x1 - rect.x0) / grid.width,
        height: (rect.y1 - rect.y0) / grid.height,
      }),
      inkRatio: area > 0 ? countInk(mask, grid.width, rect) / area : 0,
      source: "auto" as const,
    });
  });
  return Object.freeze({
    cuts: Object.freeze(cuts),
    inkThreshold: threshold,
    inkRatio,
  });
}

/** order를 현재 배열 순서대로 0부터 다시 매긴다. */
export function renumberSketchCuts(
  cuts: readonly SketchCutCandidate[],
): readonly SketchCutCandidate[] {
  let changed = false;
  const next = cuts.map((cut, index) => {
    if (cut.order === index) return cut;
    changed = true;
    return Object.freeze({ ...cut, order: index });
  });
  return changed ? Object.freeze(next) : cuts;
}

function clampRect(rect: SketchCutRect): SketchCutRect {
  const width = Math.max(0.01, Math.min(1, rect.width));
  const height = Math.max(0.01, Math.min(1, rect.height));
  return Object.freeze({
    x: Math.max(0, Math.min(1 - width, rect.x)),
    y: Math.max(0, Math.min(1 - height, rect.y)),
    width,
    height,
  });
}

/** 컷 하나를 가로(위/아래) 또는 세로(왼쪽/오른쪽)로 나눈다. ratio는 나눌 위치 0.1~0.9. */
export function splitSketchCut(
  cuts: readonly SketchCutCandidate[],
  cutId: string,
  axis: "horizontal" | "vertical",
  ratio = 0.5,
): readonly SketchCutCandidate[] {
  const index = cuts.findIndex((cut) => cut.id === cutId);
  if (index < 0) return cuts;
  const cut = cuts[index] as SketchCutCandidate;
  const at = Math.max(0.1, Math.min(0.9, ratio));
  const first: SketchCutRect =
    axis === "horizontal"
      ? { ...cut.rect, height: cut.rect.height * at }
      : { ...cut.rect, width: cut.rect.width * at };
  const second: SketchCutRect =
    axis === "horizontal"
      ? {
          ...cut.rect,
          y: cut.rect.y + cut.rect.height * at,
          height: cut.rect.height * (1 - at),
        }
      : {
          ...cut.rect,
          x: cut.rect.x + cut.rect.width * at,
          width: cut.rect.width * (1 - at),
        };
  const pieces: SketchCutCandidate[] = [
    Object.freeze({
      ...cut,
      rect: clampRect(first),
      inkRatio: null,
      source: "manual" as const,
    }),
    Object.freeze({
      id: `${cut.id}-b`,
      order: cut.order + 1,
      rect: clampRect(second),
      inkRatio: null,
      source: "manual" as const,
    }),
  ];
  // 같은 id가 이미 있으면 접미사를 붙여 겹치지 않게 한다.
  const taken = new Set(cuts.map((entry) => entry.id));
  let suffix = 2;
  while (taken.has(pieces[1]?.id ?? "")) {
    pieces[1] = Object.freeze({ ...(pieces[1] as SketchCutCandidate), id: `${cut.id}-b${suffix}` });
    suffix += 1;
  }
  return renumberSketchCuts([
    ...cuts.slice(0, index),
    ...pieces,
    ...cuts.slice(index + 1),
  ]);
}

/** 고른 컷들을 감싸는 가장 작은 사각형 하나로 합친다. 첫 컷 자리에 둔다. */
export function mergeSketchCuts(
  cuts: readonly SketchCutCandidate[],
  cutIds: readonly string[],
): readonly SketchCutCandidate[] {
  const targets = cuts.filter((cut) => cutIds.includes(cut.id));
  if (targets.length < 2) return cuts;
  const x0 = Math.min(...targets.map((cut) => cut.rect.x));
  const y0 = Math.min(...targets.map((cut) => cut.rect.y));
  const x1 = Math.max(...targets.map((cut) => cut.rect.x + cut.rect.width));
  const y1 = Math.max(...targets.map((cut) => cut.rect.y + cut.rect.height));
  const first = targets[0] as SketchCutCandidate;
  const merged = Object.freeze({
    ...first,
    rect: clampRect({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 }),
    inkRatio: null,
    source: "manual" as const,
  });
  const rest = cuts.filter((cut) => !cutIds.includes(cut.id));
  const insertAt = Math.min(first.order, rest.length);
  return renumberSketchCuts([
    ...rest.slice(0, insertAt),
    merged,
    ...rest.slice(insertAt),
  ]);
}

export function removeSketchCut(
  cuts: readonly SketchCutCandidate[],
  cutId: string,
): readonly SketchCutCandidate[] {
  if (!cuts.some((cut) => cut.id === cutId)) return cuts;
  return renumberSketchCuts(cuts.filter((cut) => cut.id !== cutId));
}

/** 형제 사이에서 한 칸 위(-1)/아래(1)로 옮긴다. */
export function moveSketchCut(
  cuts: readonly SketchCutCandidate[],
  cutId: string,
  direction: -1 | 1,
): readonly SketchCutCandidate[] {
  const index = cuts.findIndex((cut) => cut.id === cutId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= cuts.length) return cuts;
  const next = [...cuts];
  const [moved] = next.splice(index, 1);
  if (!moved) return cuts;
  next.splice(target, 0, moved);
  return renumberSketchCuts(next);
}

/** 컷 한 변을 비율 단위로 움직인다. 최소 크기와 이미지 경계를 지킨다. */
export function resizeSketchCutEdge(
  cuts: readonly SketchCutCandidate[],
  cutId: string,
  edge: "left" | "right" | "top" | "bottom",
  delta: number,
): readonly SketchCutCandidate[] {
  return renumberSketchCuts(
    cuts.map((cut) => {
      if (cut.id !== cutId) return cut;
      const rect = { ...cut.rect };
      if (edge === "left") {
        const nextX = Math.max(0, Math.min(rect.x + rect.width - 0.01, rect.x + delta));
        rect.width += rect.x - nextX;
        rect.x = nextX;
      } else if (edge === "right") {
        rect.width = Math.max(0.01, Math.min(1 - rect.x, rect.width + delta));
      } else if (edge === "top") {
        const nextY = Math.max(0, Math.min(rect.y + rect.height - 0.01, rect.y + delta));
        rect.height += rect.y - nextY;
        rect.y = nextY;
      } else {
        rect.height = Math.max(0.01, Math.min(1 - rect.y, rect.height + delta));
      }
      return Object.freeze({
        ...cut,
        rect: clampRect(rect),
        inkRatio: null,
        source: "manual" as const,
      });
    }),
  );
}

function rectGuide(rect: SketchCutRect): string {
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  return `손그림 콘티에서 나눈 컷 · 위치 가로 ${percent(rect.x)} 세로 ${percent(rect.y)} · 크기 ${percent(rect.width)}×${percent(rect.height)}`;
}

export interface SketchToSceneCardsOptions {
  /** 카드 id 접두사. 같은 이미지를 다시 넣어도 중복 병합이 막도록 호출자가 정한다. */
  readonly idPrefix: string;
  readonly episodeId?: string | null;
  readonly titlePrefix?: string;
}

/**
 * 확정 컷 → 장면 카드. 목표·갈등·전환은 비워 두고,
 * 안내에는 컷 위치 실측만 적는다. 기존 목록 병합은 mergeSceneCards 몫이다.
 */
export function sketchCutsToSceneCards(
  cuts: readonly SketchCutCandidate[],
  options: SketchToSceneCardsOptions,
): readonly StructureSceneCard[] {
  const ordered = renumberSketchCuts(cuts);
  const cards = ordered.map((cut, index) =>
    Object.freeze({
      id: `${options.idPrefix}-scene-${index + 1}`,
      templateId: null,
      beatKey: null,
      order: index,
      sceneNumber: index + 1,
      title: `${options.titlePrefix ?? "손그림 컷"} ${index + 1}`,
      guide: rectGuide(cut.rect),
      goal: "",
      conflict: "",
      turn: "",
      characterIds: Object.freeze([]),
      locationId: null,
      episodeId: options.episodeId ?? null,
      position: ordered.length > 0 ? (index + 0.5) / ordered.length : null,
    }),
  );
  return renumberSceneCards(cards);
}

export interface SketchToStoryMapOptions {
  readonly idPrefix: string;
  readonly workTitle?: string;
  readonly titlePrefix?: string;
}

/**
 * 확정 컷 → 구조 지도 장면 노드. 지도가 없으면 작품·회차 골격부터 만들고,
 * 있으면 첫 회차 아래에 붙인다. 같은 id 노드는 다시 넣지 않는다.
 */
export function appendSketchCutsToStoryMap(
  map: StoryStructureMap | null,
  cuts: readonly SketchCutCandidate[],
  options: SketchToStoryMapOptions,
): StoryStructureMap {
  let next =
    map ??
    createStoryStructureMap(
      options.workTitle ?? "새 작품",
      `${options.idPrefix}-map`,
    );
  const episode =
    next.nodes.find((node) => node.kind === "episode") ?? null;
  const work = next.nodes.find((node) => node.kind === "work") ?? null;
  const parentId = episode?.id ?? work?.id ?? null;
  const ordered = renumberSketchCuts(cuts);
  ordered.forEach((cut, index) => {
    next = addStoryMapNode(next, {
      id: `${options.idPrefix}-scene-${index + 1}`,
      parentId,
      kind: "scene",
      title: `${options.titlePrefix ?? "손그림 컷"} ${index + 1}`,
      memo: rectGuide(cut.rect),
    });
  });
  return next;
}

/**
 * 서버 AI 분석 골격 — 아직 연결하지 않았다.
 * 대사 읽기·인물 인식처럼 기기 규칙으로 못 하는 단계는
 * 견적·승인 게이트를 거치는 서버 작업으로 따로 붙인다.
 * 이 함수는 외부 호출 없이 계획과 요청 모양만 돌려준다.
 */
export interface SketchServerAnalysisPlan {
  readonly status: "not-connected";
  readonly steps: readonly {
    readonly id: "ocr-dialogue" | "character-detect" | "shot-tag";
    readonly label: string;
    readonly needsServer: true;
  }[];
  readonly request: {
    readonly imageRef: string;
    readonly cuts: readonly {
      readonly order: number;
      readonly rect: SketchCutRect;
    }[];
  };
}

export function buildSketchServerAnalysisPlan(input: {
  readonly imageRef: string;
  readonly cuts: readonly SketchCutCandidate[];
}): SketchServerAnalysisPlan {
  return Object.freeze({
    status: "not-connected" as const,
    steps: Object.freeze([
      Object.freeze({ id: "ocr-dialogue" as const, label: "대사 읽기", needsServer: true as const }),
      Object.freeze({ id: "character-detect" as const, label: "등장 인물 찾기", needsServer: true as const }),
      Object.freeze({ id: "shot-tag" as const, label: "샷 종류 붙이기", needsServer: true as const }),
    ]),
    request: Object.freeze({
      imageRef: input.imageRef,
      cuts: Object.freeze(
        renumberSketchCuts(input.cuts).map((cut) =>
          Object.freeze({ order: cut.order, rect: cut.rect }),
        ),
      ),
    }),
  });
}
