/**
 * 그림 요소에서 바뀐 네모만 문서 레이어에 다시 그린다.
 *
 * 문서 레이어를 통째로 다시 그리면 펜 획마다 윤곽을 새로 만들어, 획이 스무 개만 있어도 한 프레임을 넘긴다. 그림 하나의
 * 픽셀만 바뀌는 동안에는 다른 요소가 그대로이므로, 그림 아래와 위를 한 번 떠 두고 그 사이에 바뀐 조각만 끼운다. 겹치는
 * 순서와 불투명도, 회전, 컷, 위에 얹힌 합성 모드는 문서와 같다.
 *
 * 그리는 동안 요소의 노드는 `image` 대신 받은 그림을 그린다. 문서가 다른 까닭으로 다시 그려져도 지금 그림이 보인다.
 */
import { SceneCanvas } from "konva/lib/Canvas";

import type { RetouchDirtyRect } from "../workspace/retouch-stroke-session";
import type Konva from "konva";
import type { Context } from "konva/lib/Context";

export interface StudioImagePatch {
  /** 그림 전체의 지금 픽셀. 뒤집기 전의 방향이다. */
  readonly image: CanvasImageSource;
  /** 바뀐 네모(둘레 여유를 포함한다). 원래 픽셀로 잰다. */
  readonly rect: RetouchDirtyRect;
  /** 네모 안의 픽셀. 없으면 그림 전체에서 읽는다. */
  readonly pixels?: Uint8ClampedArray<ArrayBuffer>;
  /** 네모의 둘레에 붙어 온 여유(`studioImagePatchMargin`). */
  readonly margin: number;
}

export interface StudioImagePatchSource {
  readonly width: number;
  readonly height: number;
  readonly flipX: boolean;
  readonly flipY: boolean;
  /** 그림을 품은 채 캐시된 조상을 새로 만든다. 만들지 못하면 false. */
  readonly refreshCaches?: (node: Konva.Image) => boolean;
}

export interface StudioImagePatchPainter {
  readonly paint: (patch: StudioImagePatch) => void;
  /**
   * 보이던 그림을 문서에 넣기 직전에 부른다. 문서가 새 그림을 고를 때까지는 보이던 그대로 두고, 고른 뒤에는 문서의 그림을
   * 그린다. 저장이 화면에 닿기까지의 틈에 앞 그림이 번쩍이지 않고, 그 뒤의 되돌리기도 그대로 따른다.
   */
  readonly settle: () => void;
  /** 노드를 문서에 돌려준다. 다음에 레이어를 그릴 때 문서가 고른 그림이 보인다. */
  readonly release: () => void;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** 화면 픽셀에 맞춘 네모. */
interface DeviceRect extends Point {
  readonly width: number;
  readonly height: number;
}

/** 떠 둔 장이거나, 매번 새로 그릴 노드. */
type Step = SceneCanvas | Konva.Node;

const DRAW_EVENT = "draw.studioImagePatch";
/** 조각으로 그릴 수 없는 그림은 레이어를 통째로 그린 시간의 이만큼을 쉰다. 펜 입력이 밀리지 않게 한다. */
const WHOLE_REST = 2;

/**
 * 바뀐 네모의 둘레에 더 붙여 받아야 하는 픽셀. 바뀐 픽셀은 이웃 한 칸까지 물들고, 그 이웃을 그리려면 또 한 칸을 읽는다.
 * 화면 픽셀에 맞춰 자르느라 넓어진 만큼도 더한다.
 */
export function studioImagePatchMargin(node: Konva.Image, sourceWidth: number): number {
  const shown = node.width() * Math.abs(node.getAbsoluteScale().x) * (node.getLayer()?.getCanvas().getPixelRatio() ?? 1);
  const sourcePerPixel = shown > 0 ? sourceWidth / shown : 1;
  return 2 + Math.ceil(1.5 * Math.min(64, sourcePerPixel));
}

/**
 * 볼록한 네 모서리를 덮는 자르기 칸들. 경계가 언제나 화면 픽셀에 맞아 이음매가 생기지 않는다. 기울지 않았으면 한 칸이고,
 * 기울었으면 줄마다 한 칸이다. 칸은 모서리에서 화면의 한 픽셀 남짓 이상 벗어나지 않는다.
 */
function clipCells(corners: readonly Point[], width: number, height: number): readonly DeviceRect[] {
  const cell = (xs: readonly number[], ys: readonly number[]): DeviceRect | null => {
    const x = Math.max(0, Math.floor(Math.min(...xs) + 1e-6));
    const y = Math.max(0, Math.floor(Math.min(...ys) + 1e-6));
    const w = Math.min(width, Math.ceil(Math.max(...xs) - 1e-6)) - x;
    const h = Math.min(height, Math.ceil(Math.max(...ys) - 1e-6)) - y;
    return w > 0 && h > 0 ? { x, y, width: w, height: h } : null;
  };
  const edges = corners.map((from, index) => [from, corners[(index + 1) % corners.length]!] as const);
  const bounds = cell(corners.map((corner) => corner.x), corners.map((corner) => corner.y));
  if (!bounds) return [];
  if (edges.every(([a, b]) => Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6)) return [bounds];
  const cells: DeviceRect[] = [];
  for (let row = bounds.y; row < bounds.y + bounds.height; row += 1) {
    const xs = corners.filter((corner) => corner.y >= row && corner.y <= row + 1).map((corner) => corner.x);
    for (const [a, b] of edges) for (const y of [row, row + 1]) {
      if ((a.y - y) * (b.y - y) < 0) xs.push(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y));
    }
    const span = xs.length > 0 ? cell(xs, [row, row + 1]) : null;
    if (span) cells.push(span);
  }
  return cells;
}

function childrenOf(node: Konva.Node): readonly Konva.Node[] | null {
  return "getChildren" in node ? (node as Konva.Container).getChildren() : null;
}

/** 안을 비트맵 한 장으로 모은 뒤 얹는 노드. */
function gathers(node: Konva.Node): boolean {
  return node.isCached() || node.getAttr("isolated") === true;
}

function blendsPlainly(node: Konva.Node): boolean {
  const composite = node.globalCompositeOperation();
  if (composite && composite !== "source-over") return false;
  return gathers(node) || (childrenOf(node)?.every(blendsPlainly) ?? true);
}

/** 안의 요소들이 레이어에 바로 놓인 것과 같은 묶음. */
function isTransparentGroup(node: Konva.Node): boolean {
  return childrenOf(node) !== null
    && !gathers(node)
    && !node.getAttr("clipFunc")
    && node.getAttr("clipWidth") === undefined
    && (node.globalCompositeOperation() || "source-over") === "source-over";
}

/** 그림의 일부만 그려도 전체를 그린 것과 같은지. 그림자·둥근 모서리·필터는 그림 전체를 봐야 한다. */
function drawsInParts(node: Konva.Image, layer: Konva.Layer): boolean {
  const corners: number | number[] = node.cornerRadius();
  if (node.isCached() || node.hasShadow() || node.hasStroke()) return false;
  if (Array.isArray(corners) ? corners.some((radius) => radius > 0) : corners > 0) return false;
  for (let parent = node.getParent(); parent && parent !== layer; parent = parent.getParent()) {
    if (gathers(parent)) return false;
  }
  return true;
}

function flatten(layer: Konva.Layer, nodes: readonly Konva.Node[]): SceneCanvas {
  const plane = new SceneCanvas({
    width: layer.width(), height: layer.height(), pixelRatio: layer.getCanvas().getPixelRatio(),
  });
  for (const node of nodes) node.drawScene(plane);
  return plane;
}

/** 레이어를 그리는 순서. 그림이 든 가지는 그대로 두고, 그 아래와 위는 떠 둘 수 있는 만큼 한 장으로 모은다. */
function planSteps(layer: Konva.Layer, node: Konva.Image): readonly Step[] {
  const path: Konva.Node[] = [node];
  for (let parent = node.getParent(); parent && parent !== layer; parent = parent.getParent()) path.unshift(parent);
  const below: Konva.Node[] = [];
  const above: Konva.Node[] = [];
  let container: Konva.Node = layer;
  let branch: Konva.Node = node;
  for (const next of path) {
    const siblings = childrenOf(container) ?? [];
    const at = siblings.indexOf(next);
    below.push(...siblings.slice(0, at));
    above.unshift(...siblings.slice(at + 1));
    branch = next;
    if (!isTransparentGroup(next)) break;
    container = next;
  }
  // 아래쪽은 레이어의 빈 바닥에서 시작하므로 합성 모드까지 그대로 한 장에 모인다. 위쪽은 아래와 섞이는 요소를 사이에 남긴다.
  const steps: Step[] = [flatten(layer, below), branch];
  let run: Konva.Node[] = [];
  const closeRun = () => {
    if (run.length > 0) steps.push(flatten(layer, run));
    run = [];
  };
  for (const next of above.filter((candidate) => candidate.isVisible())) {
    if (blendsPlainly(next)) { run.push(next); continue; }
    closeRun();
    steps.push(next);
  }
  closeRun();
  return steps;
}

export function openStudioImagePatchPainter(node: Konva.Image, source: StudioImagePatchSource): StudioImagePatchPainter {
  const attrs: { sceneFunc?: (context: Context, shape: Konva.Shape) => void; image?: unknown } = node.attrs;
  const ownSceneFunc = attrs.sceneFunc;
  const layer = node.getLayer();
  let image: CanvasImageSource | null = null;
  let part: { readonly canvas: SceneCanvas; readonly rect: RetouchDirtyRect } | null = null;
  let partCanvas: SceneCanvas | null = null;
  let steps: readonly Step[] | null = null;
  let restUntil = 0;
  let restTimer: ReturnType<typeof setTimeout> | null = null;
  /** 저장한 뒤 문서가 새 그림을 고르기를 기다리는 동안, 문서가 들고 있던 앞 그림. */
  let settling: { readonly shown: unknown } | null = null;

  const drawShown = (context: Context) => {
    if (settling && attrs.image !== settling.shown) { settling = null; image = null; }
    // 문서의 그림은 문서가 그리던 대로 그린다. 큰 그림은 화면용으로 줄인 것을 쓴다.
    if (!image) { (ownSceneFunc ?? node._sceneFunc).call(node, context, node); return; }
    context.save();
    context.translate(source.flipX ? node.width() : 0, source.flipY ? node.height() : 0);
    context.scale(source.flipX ? -1 : 1, source.flipY ? -1 : 1);
    if (part) {
      const { rect } = part;
      const scaleX = node.width() / source.width;
      const scaleY = node.height() / source.height;
      context.drawImage(
        part.canvas._canvas, 0, 0, rect.width, rect.height,
        rect.x * scaleX, rect.y * scaleY, rect.width * scaleX, rect.height * scaleY,
      );
    } else {
      const shown = attrs.image;
      attrs.image = image;
      try { node._sceneFunc(context); } finally { attrs.image = shown; }
    }
    context.restore();
  };
  attrs.sceneFunc = drawShown;
  // 문서가 레이어를 다시 그렸으면 다른 요소나 보기가 바뀌었을 수 있다. 떠 둔 장을 버리고 다음 조각에서 새로 뜬다.
  const forgetSteps = () => { steps = null; };
  layer?.on(DRAW_EVENT, forgetSteps);

  /** 바뀐 픽셀이 물드는 화면의 자리. */
  const cellsOf = (current: Konva.Layer, { rect, margin }: StudioImagePatch): readonly DeviceRect[] => {
    const inset = margin - 1;
    const left = rect.x > 0 ? rect.x + inset : 0;
    const top = rect.y > 0 ? rect.y + inset : 0;
    const right = rect.x + rect.width < source.width ? rect.x + rect.width - inset : source.width;
    const bottom = rect.y + rect.height < source.height ? rect.y + rect.height - inset : source.height;
    const canvas = current.getCanvas();
    const ratio = canvas.getPixelRatio();
    const transform = node.getAbsoluteTransform();
    const place = (x: number, y: number): Point => {
      const across = (source.flipX ? source.width - x : x) / source.width;
      const down = (source.flipY ? source.height - y : y) / source.height;
      const point = transform.point({ x: across * node.width(), y: down * node.height() });
      return { x: point.x * ratio, y: point.y * ratio };
    };
    return clipCells(
      [place(left, top), place(right, top), place(right, bottom), place(left, bottom)], canvas.width, canvas.height,
    );
  };

  const holdPart = (patch: StudioImagePatch): typeof part => {
    if (!patch.pixels) return null;
    const { width, height } = patch.rect;
    // 크기가 꼭 맞아야 한다. 남는 자리가 있으면 가장자리를 그릴 때 지난 조각의 픽셀이 섞여 든다.
    partCanvas ??= new SceneCanvas({ width, height, pixelRatio: 1 });
    if (partCanvas.width !== width || partCanvas.height !== height) partCanvas.setSize(width, height);
    const context = partCanvas.getContext()._context;
    const data = context.createImageData(width, height);
    data.data.set(patch.pixels);
    context.putImageData(data, 0, 0);
    return { canvas: partCanvas, rect: patch.rect };
  };

  const paintPart = (current: Konva.Layer, patch: StudioImagePatch): void => {
    const cells = cellsOf(current, patch);
    if (cells.length === 0) return;
    steps ??= planSteps(current, node);
    part = holdPart(patch);
    const canvas = current.getCanvas();
    const ratio = canvas.getPixelRatio();
    const context = canvas.getContext()._context;
    const x = Math.min(...cells.map((each) => each.x));
    const y = cells[0]!.y;
    const width = Math.max(...cells.map((each) => each.x + each.width)) - x;
    const height = cells.at(-1)!.y + cells.at(-1)!.height - y;
    context.save();
    try {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.beginPath();
      for (const each of cells) context.rect(each.x, each.y, each.width, each.height);
      context.clip();
      context.clearRect(x, y, width, height);
      for (const step of steps) {
        if (step instanceof SceneCanvas) {
          context.setTransform(1, 0, 0, 1, 0, 0);
          context.drawImage(step._canvas, x, y, width, height, x, y, width, height);
        } else {
          context.setTransform(ratio, 0, 0, ratio, 0, 0);
          step.drawScene(canvas);
        }
      }
    } finally {
      context.restore();
      part = null;
    }
  };

  const paintWhole = (current: Konva.Layer): void => {
    const now = performance.now();
    if (restTimer !== null) return;
    if (now < restUntil) {
      restTimer = setTimeout(() => { restTimer = null; paintWhole(current); }, restUntil - now);
      return;
    }
    source.refreshCaches?.(node);
    current.drawScene();
    const took = performance.now() - now;
    restUntil = now + took * (1 + WHOLE_REST);
  };

  return {
    paint(patch) {
      image = patch.image;
      settling = null;
      const current = node.getLayer();
      if (!current) return;
      if (drawsInParts(node, current)) paintPart(current, patch);
      else paintWhole(current);
    },
    settle() { settling = { shown: attrs.image }; },
    release() {
      if (restTimer !== null) clearTimeout(restTimer);
      restTimer = null;
      image = null;
      steps = null;
      partCanvas = null;
      layer?.off(DRAW_EVENT, forgetSteps);
      // 그 뒤에 같은 노드에 연 표시가 있으면 그대로 둔다. 이 표시는 이제 문서의 그림을 그린다.
      if (attrs.sceneFunc !== drawShown) return;
      if (ownSceneFunc) attrs.sceneFunc = ownSceneFunc;
      else delete attrs.sceneFunc;
    },
  };
}
