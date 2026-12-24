/**
 * Raster bake for layer merge plans — composites image sources into one PNG data URL.
 * Pure relative to document model; canvas is injected for tests without DOM.
 *
 * 레이어마다 자기 합성 모드로 얹고 클리핑한 대로 잘라, 합치기 전 화면에 보이던 그림을 남긴다. 맨 아래 레이어의 모드와 클리핑은 합친 레이어가 이어받는다.
 */
import { extendedBlendModeLabel, isStudioExtendedBlendModeId, type StudioExtendedBlendModeId } from "../studio-extended-blend";
import {
  cutStudioSheet, invertStudioPaper, layStudioBlendedSheet, mixStudioClipRun, studioScreenBlendMode, type StudioPagePaper,
} from "./studio-blend-sheet";

import { isStudioBlendModeId } from "@toonstudio/contracts/studio-blend-mode";
import { fitsStudioRasterCapture, studioRasterCaptureBudget } from "../render/studio-raster-capture-budget";
import { studioLinked3dPassDestructiveEditReason } from "../workspace/linked-3d-raster-edit-policy";

import { layerNames, layerNotices } from "./studio-layer-notices";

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
      reason: layerNotices.bakeAsGroup(),
    };
  }
  return { mode: "raster" };
}

/** 레이어를 화면에 놓인 자리와 불투명도로 그린다. */
function drawSource(
  paint: CanvasRenderingContext2D, source: StudioMergeBakeImageSource, image: CanvasImageSource, origin: StudioLayerBounds, mode = NORMAL, opacity = 1,
): void {
  const turn = turnOf(source);
  paint.save();
  paint.globalAlpha = Math.min(1, Math.max(0, source.opacity ?? 1)) * opacity;
  paint.globalCompositeOperation = mode as GlobalCompositeOperation;
  paint.translate(source.x - origin.x, source.y - origin.y);
  paint.rotate(turn);
  paint.drawImage(image, 0, 0, source.width, source.height);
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
  /** True when visible, unmerged artwork remains under the selection. */
  hasExternalBackdrop?: boolean;
}): Promise<StudioMergeBakeResult> {
  const { plan, sources, upperBlend, paper, createCanvas = defaultCreateCanvas } = input;
  const reserved = sources.find((source) => studioLinked3dPassDestructiveEditReason(source) !== null);
  if (reserved) return { ok: false, reason: studioLinked3dPassDestructiveEditReason(reserved)! };
  const mode = planStudioMergeBakeMode(sources);
  if (mode.mode === "group") return { ok: true, mode: "group", reason: mode.reason };
  const ordered = [...plan.sources]
    .sort((a, b) => a.zIndex - b.zIndex)
    .map((entry) => sources.find((source) => source.id === entry.id))
    .filter((source): source is StudioMergeBakeImageSource => Boolean(source));
  if (ordered.length < 2) return { ok: false, reason: layerNotices.bakeNeedsImages() };

  const bounds = studioMergeBoundsFromSources(ordered, plan.bounds);
  const width = Math.max(1, Math.ceil(bounds.width));
  const height = Math.max(1, Math.ceil(bounds.height));
  const [lowest] = ordered;
  const modeOf = (source: StudioMergeBakeImageSource, isRun = false) =>
    (upperBlend && source !== lowest ? upperBlend.mode : studioScreenBlendMode(source.blendMode, isRun));
  const runs = foldClipRuns(ordered);
  const modes = runs.map(({ base, clipped }) => modeOf(base, clipped.length > 0));
  const { laid, kept } = planStudioMergeModes(modes);
  // Once baked, a completed clip-run loses its sheet identity. Its destination-out coverage
  // would be rendered as an ordinary image under the import guard; never silently change it.
  if (kept === "destination-out") {
    return { ok: false, reason: "지우기 합성 묶음을 일반 이미지로 합치면 지워진 모양이 달라져요. 원래 레이어를 유지해 주세요." };
  }
  const lowestMode = modes[0];
  // Multiple independent blends over an unmerged backdrop cannot be encoded into one retained
  // bottom blend. A single clipping run keeps its mode; an invert-only run keeps its XOR mask.
  // Refuse before loading/encoding, rather than bake a visibly different image destructively.
  const hasExternalBackdrop = input.hasExternalBackdrop ?? !plan.sources.some(({ zIndex }) => zIndex === 0);
  const unsafeBackdrop = { ok: false, reason: "아래의 다른 그림에 영향을 받는 혼합 모드들을 한 레이어로 합치면 색이 달라져요. 아래 레이어도 함께 선택하거나 원래 레이어를 유지해 주세요." } as const;
  if (hasExternalBackdrop && runs.length > 1
    && lowestMode && lowestMode !== NORMAL && isStudioBlendModeId(lowestMode)
    && !(lowestMode === INVERT && modes.every((mode) => mode === INVERT))) {
    return unsafeBackdrop;
  }
  if (lowest?.clipBase && !ordered.some(({ id }) => id === lowest.clipBase)
    && ordered.some(({ clipBase }) => clipBase !== lowest.clipBase)) {
    return { ok: false, reason: "클리핑 기준이 다른 레이어를 합치면 일부 그림이 잘려요. 기준 레이어도 함께 선택해 주세요." };
  }
  const simple = runs.every(({ base, clipped }, index) =>
    !base.clipBase && clipped.length === 0 && (laid[index] === undefined || laid[index] === NORMAL));
  const budget = studioRasterCaptureBudget();
  // A mixed bake may simultaneously retain three canvas sheets and readback/extended-blend
  // buffers. Bound the union before Image allocation; keep the existing single-sheet path.
  const maxPixels = simple ? budget.maxPixels : Math.floor(budget.maxPixels / 4);
  if (!fitsStudioRasterCapture(width, height, { ...budget, maxPixels })) {
    return { ok: false, reason: "이 레이어들을 안전하게 합치기에는 그림이 너무 커요. 더 작은 영역의 레이어끼리 합쳐 주세요." };
  }
  const images = new Map<string, CanvasImageSource>();
  try {
    // Decode in order, as before. Unbounded concurrent decode of large images can exhaust memory.
    for (const { id, src = "" } of ordered) images.set(id, await input.loadImage(src));
  } catch {
    return { ok: false, reason: layerNotices.bakeImageFailed() };
  }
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
  const draw = (paint: CanvasRenderingContext2D, source: StudioMergeBakeImageSource, mode = NORMAL, opacity = 1) => {
    const image = images.get(source.id)!;
    if (!source.flipped && !source.flippedY) {
      drawSource(paint, source, image, bounds, mode, opacity);
      return paint;
    }
    // Konva mirrors the natural raster first, then rotates it. Combining reflection with
    // rotation changes edge sampling on some Canvas engines (notably native Skia).
    const naturalWidth = "naturalWidth" in image ? Number(image.naturalWidth) : 0;
    const naturalHeight = "naturalHeight" in image ? Number(image.naturalHeight) : 0;
    const flipWidth = naturalWidth || ("width" in image ? Number(image.width) : 0);
    const flipHeight = naturalHeight || ("height" in image ? Number(image.height) : 0);
    if (!fitsStudioRasterCapture(flipWidth, flipHeight, { ...budget, maxPixels })) throw new Error("Flipped image exceeds budget");
    const flipped = createCanvas(flipWidth, flipHeight);
    try {
      const ctx = flipped.getContext("2d");
      if (!ctx) throw new Error("2D canvas is not available");
      ctx.translate(source.flipped ? flipWidth : 0, source.flippedY ? flipHeight : 0);
      ctx.scale(source.flipped ? -1 : 1, source.flippedY ? -1 : 1);
      ctx.drawImage(image, 0, 0);
      drawSource(paint, source, flipped, bounds, mode, opacity);
    } finally {
      flipped.width = 0;
      flipped.height = 0;
    }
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
    for (const [index, { base, clipped }] of runs.entries()) {
      const name = laid[index] ?? NORMAL;
      // 다른 그룹의 클리핑한 레이어가 기준이면 묶음을 잇지 못하고, 화면처럼 그 레이어의 모양으로 잘라 따로 얹는다.
      const cutter = ordered.find(({ id }) => id === base.clipBase);
      // A non-normal upper blend sees the unmerged backdrop through any transparent part of
      // the accumulated lower sheet. Read bounded stripes only for that otherwise unsafe case.
      if (hasExternalBackdrop && index > 0 && name !== NORMAL && isStudioBlendModeId(name)) {
        const upper = draw(clearRun(), base);
        const rows = Math.max(1, Math.floor(262_144 / width));
        for (let y = 0; y < height; y += rows) {
          const h = Math.min(rows, height - y);
          const belowAlpha = merged.getImageData(0, y, width, h).data;
          const aboveAlpha = upper.getImageData(0, y, width, h).data;
          for (let at = 3; at < belowAlpha.length; at += 4) {
            if (aboveAlpha[at]! > 0 && belowAlpha[at]! < 255) return unsafeBackdrop;
          }
        }
      }
      if (name !== INVERT && !isStudioExtendedBlendModeId(name) && !cutter && clipped.length === 0) {
        draw(merged, base, name, index === 0 ? 1 : upperBlend?.opacity);
        continue;
      }
      const run = draw(clearRun(), base);
      if (cutter) cutStudioSheet(run, draw(clearLayer(), cutter));
      if (clipped.length > 0) {
        mixStudioClipRun(run, () => clipped.forEach((source) =>
          layStudioBlendedSheet(run, draw(clearLayer(), source), { mode: modeOf(source), opacity: upperBlend?.opacity })));
      }
      layStudioBlendedSheet(merged, run, { mode: name, opacity: index === 0 ? 1 : upperBlend?.opacity, invertedPaper });
    }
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
        name: upperBlend ? layerNames.extendedBlend(upperBlend.mode, extendedBlendModeLabel(upperBlend.mode)) : plan.resultName,
        opacity: 1,
        ...(kept ? { blendMode: kept } : {}),
        ...(lowest?.clipBelow ? { clipBelow: true } : {}),
      },
    };
  } catch {
    return { ok: false, reason: layerNotices.bakeEncodeFailed() };
  }
}

function defaultCreateCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}
