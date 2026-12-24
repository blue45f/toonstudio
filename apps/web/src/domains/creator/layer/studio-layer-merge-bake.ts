/**
 * Raster bake for layer merge plans — composites image sources into one PNG data URL.
 * Pure relative to document model; canvas is injected for tests without DOM.
 *
 * 레이어마다 자기 합성 모드로 얹고 클리핑한 대로 잘라, 합치기 전 화면에 보이던 그림을 남긴다. 맨 아래 레이어의 모드와 클리핑은 합친 레이어가 이어받는다.
 */
import { extendedBlendModeLabel, type StudioExtendedBlendModeId } from "../studio-extended-blend";
import {
  cutStudioSheet, invertStudioPaper, layStudioBlendedSheet, mixStudioClipRun, studioScreenBlendMode, type StudioPagePaper,
} from "./studio-blend-sheet";

import type { StudioLayerBounds, StudioLayerMergePlan } from "./studio-layer-merge";

export interface StudioMergeBakeImageSource {
  id: string;
  type: string;
  src?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity?: number;
  rotation?: number;
  flipped?: boolean;
  flippedY?: boolean;
  blendMode?: string;
  /** 아래 그림에 클리핑한 레이어인지. */
  clipBelow?: boolean | undefined;
  /** 이 레이어를 자르는 레이어의 id. */
  clipBase?: string | undefined;
}

export interface StudioMergeBakeComposite {
  id: string;
  type: "image";
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  name: string;
  opacity: number;
  blendMode?: string;
  clipBelow?: boolean;
}

export type StudioMergeBakeResult =
  | { ok: true; mode: "raster"; composite: StudioMergeBakeComposite }
  | { ok: true; mode: "group"; reason: string }
  | { ok: false; reason: string };

/** 위 레이어를 자기 모드 대신 이 모드로 얹는다(확장 블렌드 병합). `opacity`는 레이어의 불투명도에 더 곱한다. */
export interface StudioMergeUpperBlend {
  readonly mode: StudioExtendedBlendModeId;
  readonly opacity: number;
}

const NORMAL = "source-over";
const INVERT = "invert";

/** True when every merge source is a drawable image with a usable src. */
export function studioMergeSourcesAreRasterizable(
  sources: readonly StudioMergeBakeImageSource[]
): boolean {
  if (sources.length < 2) return false;
  return sources.every(
    (source) =>
      source.type === "image"
      && typeof source.src === "string"
      && source.src.length > 0
      && Number.isFinite(source.width)
      && Number.isFinite(source.height)
      && source.width > 0
      && source.height > 0
  );
}

const turnOf = ({ rotation = 0 }: StudioMergeBakeImageSource): number => (rotation * Math.PI) / 180;

/** 레이어가 덮는 네모. 화면처럼 왼쪽 위 모서리를 축으로 돌린다. 돌린 그림은 다시 찍히므로 네모를 페이지의 화소에 맞춰 넓힌다. */
function coveredBox(source: StudioMergeBakeImageSource): StudioLayerBounds {
  const { x, y, width, height } = source;
  const turn = turnOf(source);
  if (turn === 0) return { x, y, width, height };
  const span = (origin: number, across: number, down: number) => {
    // 직각으로 돌린 모서리의 계산 오차 때문에 빈 줄이 생기지 않게 한다.
    const edges = [0, across, down, across + down].map((edge) => Math.round((origin + edge) * 1e6) / 1e6);
    const start = Math.floor(Math.min(...edges));
    return { start, size: Math.ceil(Math.max(...edges)) - start };
  };
  const [horizontal, vertical] = [
    span(x, width * Math.cos(turn), -height * Math.sin(turn)),
    span(y, width * Math.sin(turn), height * Math.cos(turn)),
  ];
  return { x: horizontal.start, y: vertical.start, width: horizontal.size, height: vertical.size };
}

export function studioMergeBoundsFromSources(
  sources: readonly StudioMergeBakeImageSource[],
  planBounds: StudioLayerBounds | null
): StudioLayerBounds {
  if (planBounds) return planBounds;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const box of sources.map(coveredBox)) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, width: 1, height: 1 };
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

/**
 * Decide raster vs group mode without drawing. Used by product path before async bake.
 */
export function planStudioMergeBakeMode(
  sources: readonly StudioMergeBakeImageSource[]
): { mode: "raster" } | { mode: "group"; reason: string } {
  if (!studioMergeSourcesAreRasterizable(sources)) {
    return {
      mode: "group",
      reason: "이미지 외 요소가 포함되어 비파괴 그룹으로 묶어요.",
    };
  }
  return { mode: "raster" };
}

/** 레이어를 화면에 놓인 자리와 불투명도로 그린다. */
function drawSource(
  paint: CanvasRenderingContext2D, source: StudioMergeBakeImageSource, image: CanvasImageSource, origin: StudioLayerBounds,
): void {
  const turn = turnOf(source);
  const [across, down] = [source.width / 2, source.height / 2];
  paint.save();
  paint.globalAlpha = Math.min(1, Math.max(0, source.opacity ?? 1));
  // 뒤집기는 그림의 가운데를, 돌리기는 왼쪽 위 모서리를 축으로 한다.
  paint.translate(
    source.x - origin.x + (across * Math.cos(turn) - down * Math.sin(turn)),
    source.y - origin.y + (across * Math.sin(turn) + down * Math.cos(turn)),
  );
  paint.rotate(turn);
  paint.scale(source.flipped ? -1 : 1, source.flippedY ? -1 : 1);
  paint.drawImage(image, -across, -down, source.width, source.height);
  paint.restore();
}

/** 기준과, 거기에 잇달아 클리핑한 레이어. 클리핑하지 않은 레이어는 홀로 한 묶음이다. */
interface ClipRun {
  readonly base: StudioMergeBakeImageSource;
  readonly clipped: StudioMergeBakeImageSource[];
}

function foldClipRuns(sources: readonly StudioMergeBakeImageSource[]): readonly ClipRun[] {
  const runs: ClipRun[] = [];
  for (const source of sources) {
    const open = runs.at(-1);
    if (open && source.clipBase === open.base.id) open.clipped.push(source);
    else runs.push({ base: source, clipped: [] });
  }
  return runs;
}

/** 묶음을 얹을 모드와, 합친 레이어가 이어받을 모드. */
function planStudioMergeModes(modes: readonly (string | undefined)[]): {
  readonly laid: readonly (string | undefined)[];
  readonly kept: string | undefined;
} {
  const [lowest, ...upper] = modes;
  if (lowest !== INVERT) return { laid: [undefined, ...upper], kept: lowest };
  // 반전만 합치면 그대로 반전이다. 두 번 뒤집힌 자리는 본래 색이라, 겹친 모양은 서로 지운다.
  if (upper.every((mode) => mode === INVERT)) return { laid: [undefined, ...upper.map(() => "xor")], kept: INVERT };
  // 반전은 색을 쓰지 않는다. 다른 그림이 얹힌 채로 이어받으면 그 그림의 색을 잃으므로, 뒤집힌 색을 칠하고 보통이 된다.
  return { laid: modes, kept: undefined };
}

/** Async browser bake. */
export async function bakeStudioMergeComposite(input: {
  plan: StudioLayerMergePlan;
  sources: readonly StudioMergeBakeImageSource[];
  newId: string;
  loadImage: (src: string) => Promise<CanvasImageSource>;
  encodePng: (canvas: HTMLCanvasElement) => Promise<string>;
  createCanvas?: (width: number, height: number) => HTMLCanvasElement;
  upperBlend?: StudioMergeUpperBlend | undefined;
  /** 페이지의 종이. 반전이 빈 자리에서 뒤집는다. 종이가 비치지 않는 합성 폴더 안이면 없다. */
  paper?: StudioPagePaper | null;
}): Promise<StudioMergeBakeResult> {
  const { plan, sources, upperBlend, paper, createCanvas = defaultCreateCanvas } = input;
  const mode = planStudioMergeBakeMode(sources);
  if (mode.mode === "group") return { ok: true, mode: "group", reason: mode.reason };
  const ordered = [...plan.sources]
    .sort((a, b) => a.zIndex - b.zIndex)
    .map((entry) => sources.find((source) => source.id === entry.id))
    .filter((source): source is StudioMergeBakeImageSource => Boolean(source));
  if (ordered.length < 2) return { ok: false, reason: "병합할 이미지 소스가 부족해요." };

  let images: ReadonlyMap<string, CanvasImageSource>;
  try {
    images = new Map(await Promise.all(ordered.map(async ({ id, src = "" }) => [id, await input.loadImage(src)] as const)));
  } catch {
    return { ok: false, reason: "이미지 소스를 불러오지 못했어요." };
  }

  const bounds = studioMergeBoundsFromSources(ordered, plan.bounds);
  const width = Math.max(1, Math.ceil(bounds.width));
  const height = Math.max(1, Math.ceil(bounds.height));
  const [lowest] = ordered;
  const modeOf = (source: StudioMergeBakeImageSource, isRun = false) =>
    (upperBlend && source !== lowest ? upperBlend.mode : studioScreenBlendMode(source.blendMode, isRun));
  const runs = foldClipRuns(ordered);
  const { laid, kept } = planStudioMergeModes(runs.map(({ base, clipped }) => modeOf(base, clipped.length > 0)));
  /** 장을 하나라도 만들지 못하면 합치지 않는다. 모드를 빼고 합치면 보이던 그림과 달라진다. */
  const createSheet = (): CanvasRenderingContext2D => {
    const paint = createCanvas(width, height).getContext("2d");
    if (!paint) throw new Error("2D canvas is not available");
    return paint;
  };
  /** 지우고 다시 쓰는 장. 레이어가 많아도 장은 늘지 않는다. */
  const reusedSheet = () => {
    let sheet: CanvasRenderingContext2D | null = null;
    return () => {
      sheet ??= createSheet();
      sheet.clearRect(0, 0, width, height);
      return sheet;
    };
  };
  const [clearRun, clearLayer] = [reusedSheet(), reusedSheet()];
  const draw = (paint: CanvasRenderingContext2D, source: StudioMergeBakeImageSource) => {
    drawSource(paint, source, images.get(source.id)!, bounds);
    return paint;
  };
  try {
    const merged = createSheet();
    let invertedPaper: HTMLCanvasElement | null = null;
    if (paper && laid.includes(INVERT)) {
      const paperSheet = createSheet();
      paperSheet.translate(-bounds.x, -bounds.y);
      invertedPaper = invertStudioPaper(paperSheet, paper);
    }
    runs.forEach(({ base, clipped }, index) => {
      const name = laid[index] ?? NORMAL;
      // 다른 그룹의 클리핑한 레이어가 기준이면 묶음을 잇지 못하고, 화면처럼 그 레이어의 모양으로 잘라 따로 얹는다.
      const cutter = ordered.find(({ id }) => id === base.clipBase);
      if (name === NORMAL && !cutter && clipped.length === 0) {
        draw(merged, base);
        return;
      }
      const run = draw(clearRun(), base);
      if (cutter) cutStudioSheet(run, draw(clearLayer(), cutter));
      if (clipped.length > 0) {
        mixStudioClipRun(run, () => clipped.forEach((source) =>
          layStudioBlendedSheet(run, draw(clearLayer(), source), { mode: modeOf(source), opacity: upperBlend?.opacity })));
      }
      layStudioBlendedSheet(merged, run, { mode: name, opacity: index === 0 ? 1 : upperBlend?.opacity, invertedPaper });
    });
    return {
      ok: true,
      mode: "raster",
      composite: {
        id: input.newId,
        type: "image",
        src: await input.encodePng(merged.canvas),
        x: bounds.x,
        y: bounds.y,
        width,
        height,
        rotation: 0,
        name: upperBlend ? `확장 블렌드 ${extendedBlendModeLabel(upperBlend.mode)}` : plan.resultName,
        opacity: 1,
        ...(kept ? { blendMode: kept } : {}),
        ...(lowest?.clipBelow ? { clipBelow: true } : {}),
      },
    };
  } catch {
    return { ok: false, reason: "병합 이미지를 인코딩하지 못했어요." };
  }
}

function defaultCreateCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}
