import { CANVAS_W } from "../studio-assets";
import type { FrameSpec, TemplateSpec } from "../assets/studio-page-templates";

export const STUDIO_TEMPLATE_GUTTER_MIN = 8;
export const STUDIO_TEMPLATE_GUTTER_MAX = 48;
export const STUDIO_TEMPLATE_GUTTER_STEP = 2;

/**
 * 컷 간격 의미 프리셋. 숫자만으로는 호흡이 어떻게 달라지는지 알기 어려워
 * 장면 전환의 성격으로 고르게 한다. 값은 슬라이더 범위 안의 짝수다.
 */
export const STUDIO_GUTTER_SEMANTIC_PRESETS = [
  { id: "tight", labelKo: "촘촘하게", hintKo: "빠른 액션·연속 동작", gutter: 8 },
  { id: "dialogue", labelKo: "대화 호흡", hintKo: "일상 대화·설명", gutter: 16 },
  { id: "pause", labelKo: "한 박자 쉼", hintKo: "감정 전환·여운", gutter: 28 },
  { id: "scene-change", labelKo: "장면 전환", hintKo: "시간·장소가 바뀔 때", gutter: 44 },
] as const;

export type StudioGutterSemanticPresetId =
  (typeof STUDIO_GUTTER_SEMANTIC_PRESETS)[number]["id"];

export type StudioTemplateGutterUnavailableReason =
  | "no-template"
  | "no-panels"
  | "unsupported-topology";

export type StudioTemplateGutterTopology =
  | { readonly kind: "stack"; readonly count: number }
  | { readonly kind: "grid"; readonly columns: number; readonly rows: number }
  | { readonly kind: "columns"; readonly count: number }
  | { readonly kind: "inset" };

export type StudioTemplateGutterCapability =
  | {
      readonly supported: true;
      readonly topology: StudioTemplateGutterTopology;
    }
  | {
      readonly supported: false;
      readonly reason: StudioTemplateGutterUnavailableReason;
    };

/**
 * Only templates whose rectangular topology can be regenerated without guessing belong here.
 * Unknown or irregular templates deliberately fail closed: changing one slider must never erase
 * panels or flatten an authored composition into a generic stack/grid.
 */
const SUPPORTED_TOPOLOGIES: Readonly<Record<string, StudioTemplateGutterTopology>> = {
  webtoon2: { kind: "stack", count: 2 },
  webtoon3: { kind: "stack", count: 3 },
  webtoon4: { kind: "stack", count: 4 },
  webtoon5: { kind: "stack", count: 5 },
  webtoon6: { kind: "stack", count: 6 },
  webtoon7: { kind: "stack", count: 7 },
  webtoon8: { kind: "stack", count: 8 },
  webtoon10: { kind: "stack", count: 10 },
  strip4: { kind: "stack", count: 4 },
  single: { kind: "stack", count: 1 },
  grid4: { kind: "grid", columns: 2, rows: 2 },
  grid6: { kind: "grid", columns: 2, rows: 3 },
  grid8: { kind: "grid", columns: 2, rows: 4 },
  grid9: { kind: "grid", columns: 3, rows: 3 },
  grid12: { kind: "grid", columns: 3, rows: 4 },
  storyboard3: { kind: "columns", count: 3 },
  storyboard6: { kind: "grid", columns: 3, rows: 2 },
  "webtoon-character-sheet": { kind: "grid", columns: 2, rows: 2 },
  "cover-square": { kind: "inset" },
  "cover-instagram": { kind: "inset" },
  "cover-poster": { kind: "inset" },
  "cover-story": { kind: "inset" },
};

/** Authored asymmetric geometry whose whitespace cannot be changed without redesigning panels. */
const EXPLICITLY_UNSUPPORTED_TOPOLOGIES = new Set([
  "dynamic-hero-top",
  "dynamic-hero-left",
  "dynamic-hero-right",
  "dynamic-manga-five",
  "dynamic-dialogue",
  "dynamic-action-zoom",
  "dynamic-cinematic-banner",
]);

const GEOMETRY_EPSILON = 0.001;

/** 템플릿은 기본 폭으로 그려져 있다. 페이지 폭이 다르면 높이도 같은 비율로 바꿔 컷 모양을 지킨다. */
export function studioTemplateHeightForWidth(canvasH: number, canvasWidth: number): number {
  return canvasWidth === CANVAS_W ? canvasH : Math.round((canvasH * canvasWidth) / CANVAS_W);
}

/** 기본 폭으로 그린 자리를 페이지 폭에 맞춰 옮긴다. 양 끝을 따로 반올림해 나란한 변이 어긋나지 않게 한다. */
export function fitStudioRectToWidth<T extends FrameSpec>(rect: T, canvasWidth: number): T {
  if (canvasWidth === CANVAS_W) return rect;
  const scale = canvasWidth / CANVAS_W;
  const x = Math.round(rect.x * scale);
  const y = Math.round(rect.y * scale);
  return {
    ...rect, x, y,
    width: Math.round((rect.x + rect.width) * scale) - x,
    height: Math.round((rect.y + rect.height) * scale) - y,
  };
}

function approximatelyEqual(left: number, right: number): boolean {
  return Math.abs(left - right) <= GEOMETRY_EPSILON;
}

function uniqueCoordinates(values: readonly number[]): number[] {
  return values.reduce<number[]>((coordinates, value) => {
    if (!coordinates.some((coordinate) => approximatelyEqual(coordinate, value))) {
      coordinates.push(value);
    }
    return coordinates;
  }, []);
}

function frameIsFiniteAndInBounds(frame: FrameSpec, canvasH: number, canvasWidth = CANVAS_W): boolean {
  const values = [frame.x, frame.y, frame.width, frame.height, canvasH];
  return (
    values.every(Number.isFinite) &&
    canvasH > 0 &&
    frame.x >= 0 &&
    frame.y >= 0 &&
    frame.width > 0 &&
    frame.height > 0 &&
    frame.x + frame.width <= canvasWidth + GEOMETRY_EPSILON &&
    frame.y + frame.height <= canvasH + GEOMETRY_EPSILON
  );
}

function frameCountForTopology(topology: StudioTemplateGutterTopology): number {
  switch (topology.kind) {
    case "stack":
    case "columns":
      return topology.count;
    case "grid":
      return topology.columns * topology.rows;
    case "inset":
      return 1;
  }
}

function framesMatchTopology(
  frames: readonly FrameSpec[],
  topology: StudioTemplateGutterTopology,
  canvasH: number,
): boolean {
  if (frames.length !== frameCountForTopology(topology)) return false;

  const xCoordinates = uniqueCoordinates(frames.map((frame) => frame.x));
  const yCoordinates = uniqueCoordinates(frames.map((frame) => frame.y));
  const widths = uniqueCoordinates(frames.map((frame) => frame.width));
  const heights = uniqueCoordinates(frames.map((frame) => frame.height));

  switch (topology.kind) {
    case "stack":
      return (
        xCoordinates.length === 1 &&
        yCoordinates.length === topology.count &&
        widths.length === 1 &&
        heights.length === 1
      );
    case "columns":
      return (
        xCoordinates.length === topology.count &&
        yCoordinates.length === 1 &&
        widths.length === 1 &&
        heights.length === 1
      );
    case "grid": {
      if (
        xCoordinates.length !== topology.columns ||
        yCoordinates.length !== topology.rows ||
        widths.length !== 1 ||
        heights.length !== 1
      ) {
        return false;
      }
      const occupiedCells = new Set(
        frames.map((frame) => {
          const column = xCoordinates.findIndex((x) => approximatelyEqual(x, frame.x));
          const row = yCoordinates.findIndex((y) => approximatelyEqual(y, frame.y));
          return `${column}:${row}`;
        }),
      );
      return occupiedCells.size === topology.columns * topology.rows;
    }
    case "inset": {
      const frame = frames[0]!;
      return (
        approximatelyEqual(frame.x, CANVAS_W - frame.x - frame.width) &&
        approximatelyEqual(frame.y, canvasH - frame.y - frame.height)
      );
    }
  }
}

export function resolveStudioTemplateGutterCapability(
  template: TemplateSpec | null,
): StudioTemplateGutterCapability {
  if (!template) return { supported: false, reason: "no-template" };
  if (template.frames.length === 0) return { supported: false, reason: "no-panels" };
  if (EXPLICITLY_UNSUPPORTED_TOPOLOGIES.has(template.id)) {
    return { supported: false, reason: "unsupported-topology" };
  }

  const topology = SUPPORTED_TOPOLOGIES[template.id];
  if (
    !topology ||
    !Number.isFinite(template.canvasH) ||
    template.canvasH <= 0 ||
    !template.frames.every((frame) => frameIsFiniteAndInBounds(frame, template.canvasH)) ||
    !framesMatchTopology(template.frames, topology, template.canvasH)
  ) {
    return { supported: false, reason: "unsupported-topology" };
  }

  return { supported: true, topology };
}

function regenerateStack(
  count: number,
  canvasWidth: number,
  canvasH: number,
  gutter: number,
): FrameSpec[] {
  const height = (canvasH - gutter * (count + 1)) / count;
  return Array.from({ length: count }, (_, index) => ({
    x: gutter,
    y: gutter + index * (height + gutter),
    width: canvasWidth - gutter * 2,
    height,
  }));
}

function regenerateGrid(
  columns: number,
  rows: number,
  canvasWidth: number,
  canvasH: number,
  gutter: number,
): FrameSpec[] {
  const width = (canvasWidth - gutter * (columns + 1)) / columns;
  const height = (canvasH - gutter * (rows + 1)) / rows;
  return Array.from({ length: columns * rows }, (_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return {
      x: gutter + column * (width + gutter),
      y: gutter + row * (height + gutter),
      width,
      height,
    };
  });
}

function regenerateColumns(
  count: number,
  canvasWidth: number,
  canvasH: number,
  gutter: number,
): FrameSpec[] {
  const width = (canvasWidth - gutter * (count + 1)) / count;
  return Array.from({ length: count }, (_, index) => ({
    x: gutter + index * (width + gutter),
    y: gutter,
    width,
    height: canvasH - gutter * 2,
  }));
}

export function regenerateStudioTemplateFrames(
  template: TemplateSpec,
  gutter: number,
  canvasWidth = CANVAS_W,
): FrameSpec[] | null {
  if (
    !Number.isFinite(gutter) ||
    gutter < STUDIO_TEMPLATE_GUTTER_MIN ||
    gutter > STUDIO_TEMPLATE_GUTTER_MAX
  ) {
    return null;
  }

  const capability = resolveStudioTemplateGutterCapability(template);
  if (!capability.supported) return null;

  const { topology } = capability;
  const canvasH = studioTemplateHeightForWidth(template.canvasH, canvasWidth);
  let frames: FrameSpec[];
  switch (topology.kind) {
    case "stack":
      frames = regenerateStack(topology.count, canvasWidth, canvasH, gutter);
      break;
    case "grid":
      frames = regenerateGrid(
        topology.columns,
        topology.rows,
        canvasWidth,
        canvasH,
        gutter,
      );
      break;
    case "columns":
      frames = regenerateColumns(topology.count, canvasWidth, canvasH, gutter);
      break;
    case "inset":
      frames = [{
        x: gutter,
        y: gutter,
        width: canvasWidth - gutter * 2,
        height: canvasH - gutter * 2,
      }];
      break;
  }

  return frames.length === template.frames.length &&
    frames.every((frame) => frameIsFiniteAndInBounds(frame, canvasH, canvasWidth))
    ? frames
    : null;
}
