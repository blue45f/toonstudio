/**
 * 그림의 픽셀을 바꾸는 획을 긋는 동안 문서의 제자리에 보여 준다.
 *
 * 계산은 붓마다 다르고(문지르기·혼색은 `retouch-live-surface`, 리퀴파이는 `studio-liquify-live-surface`), 여기서는 계산한 조각을 그림의
 * 노드에 그린다(`studio-image-patch-painter`). 뗀 획은 저장된 그림이 나타날 때까지 남는다. 저장은 뗀 차례대로 하나씩 하고,
 * 그동안에도 다음 획은 앞 획 위에 보인다.
 */
import { openStudioImagePatchPainter, studioImagePatchMargin, type StudioImagePatchPainter } from "../canvas/studio-image-patch-painter";
import { refreshStudioRasterPresentationCaches } from "../render/studio-raster-presentation-cache";

import type { ImageEl } from "../studio-element-model";
import type { RetouchLivePatch, RetouchLiveResult, RetouchLiveStroke } from "../workspace/retouch-live-surface";
import type { StudioRasterRetouchNormalizedPoint as StrokePoint } from "../workspace/retouch-raster-gesture";
import type Konva from "konva";

/** 이만큼 획이 없으면 펼쳐 둔 그림을 놓아준다. 다음 획은 다시 펼친 뒤에 보인다. */
const IDLE_MS = 60_000;
/** 계산의 답이 이만큼 끊기면, 저장하면서 처음부터 그린다. 뒤에 줄 선 획이 막히지 않게 한다. */
const ANSWER_LIMIT_MS = 15_000;
/** 획을 시작하고 이만큼은 보이기를 기다린다. 그 사이 지나간 자리를 따로 그리면 획마다 번쩍인다. */
const SOON_MS = 150;
/** 화면에서 그림의 노드를 찾지 못했을 때 쓰는 여유. */
const MARGIN_WITHOUT_NODE = 8;

/** 펜을 댄 때부터 뗄 때까지의 획. points 는 그은 차례대로 뒤에 쌓인다. */
export interface StudioImageStrokeDrag {
  readonly points: readonly StrokePoint[];
}

/** 뗀 획. 저장이 끝나거나 저장하지 않게 되면 `done` 이나 `dropped` 를 한 번 부른다. */
export interface StudioImageStrokeDrawing<Tool> {
  readonly tool: Tool;
  /** src 위에 이 획을 그린, 보이던 그대로의 그림. src 가 획을 그린 그림이 아니면 failed. */
  readonly on: (src: string) => Promise<RetouchLiveResult>;
  /** 문서의 그림을 바꾸기 직전에 부른다. */
  readonly beforeCommit: () => void;
  readonly committed: (src: string) => void;
  readonly done: () => void;
  /** 획을 저장하지 않는다. 화면을 문서의 그림으로 되돌린다. */
  readonly dropped: () => void;
}

/** 그림 하나를 펼쳐 두고 획을 계산하는 쪽. */
export interface StudioImageStrokeSurface<Input> {
  readonly beginStroke: (input: Input) => RetouchLiveStroke;
  readonly dispose: () => void;
}

export interface StudioImageStrokePicture {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

export interface StudioImageStrokeDisplay<Settings, Tool, Surface> {
  /** 첫 획이 바로 보이도록 그림을 미리 펼쳐 둔다. */
  readonly prepare: (target: ImageEl) => void;
  /** 지금 펼쳐 둔 그림. */
  readonly surface: () => Surface | null;
  readonly begin: (drag: StudioImageStrokeDrag, target: ImageEl, settings: Settings) => void;
  /** 획이 화면에 보이고 있거나 곧 보이면 true. false 면 지나간 자리라도 따로 표시해야 한다. */
  readonly update: (drag: StudioImageStrokeDrag) => boolean;
  /** points 는 펜을 뗀 자리까지 담은 획. 없으면 지금까지의 점이다. */
  readonly finish: (drag: StudioImageStrokeDrag, points?: readonly StrokePoint[]) => StudioImageStrokeDrawing<Tool> | null;
  /** 떼지 않은 획을 없던 것으로 한다. */
  readonly cancel: () => void;
  readonly close: () => void;
}

interface ShownImage<Surface> {
  readonly elementId: string;
  readonly surface: Surface;
  readonly flipX: boolean;
  readonly flipY: boolean;
  /** 보이는 그림이 이어 그려진 문서의 그림. 획이 저장될 때마다 새 그림으로 바뀐다. */
  src: string;
  size: { readonly width: number; readonly height: number };
  painter: { readonly node: Konva.Image; readonly at: StudioImagePatchPainter } | null;
  /** 긋고 있거나 저장을 기다리는 획의 수. */
  strokes: number;
  /** 계산한 조각이 마지막으로 온 때. */
  heardAt: number;
  retired: boolean;
}

interface ActiveStroke<Surface, Tool> {
  readonly drag: StudioImageStrokeDrag;
  readonly image: ShownImage<Surface>;
  readonly stroke: RetouchLiveStroke;
  readonly tool: Tool;
  readonly startedAt: number;
  visible: boolean;
}

function isImageNode(node: Konva.Node | null | undefined): node is Konva.Image {
  return node?.getClassName() === "Image";
}

/** 답이 끊기면 failed. 큰 그림의 긴 획은 오래 걸리므로, 조각이 이어서 오는 동안에는 기다린다. */
function answerInTime(result: Promise<RetouchLiveResult>, heardAt: () => number): Promise<RetouchLiveResult> {
  return new Promise((resolve) => {
    const askedAt = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = (): void => {
      const left = ANSWER_LIMIT_MS - (performance.now() - Math.max(askedAt, heardAt()));
      if (left <= 0) resolve({ status: "failed" });
      else timer = setTimeout(wait, left);
    };
    wait();
    void result.then((answer) => { clearTimeout(timer); resolve(answer); });
  });
}

export function createStudioImageStrokeDisplay<Settings, Tool, Input, Surface extends StudioImageStrokeSurface<Input>>({
  nodeOf, onShown, canShow, load, openSurface, hold,
}: {
  /** 지금 화면에 있는 요소의 노드. */
  readonly nodeOf: (elementId: string) => Konva.Node | null | undefined;
  /** 긋고 있는 획이 화면에 처음 보였다. */
  readonly onShown: () => void;
  /** 보여 줄 수 없는 그림에서는 획을 뗀 뒤 저장하면서 그린다. */
  readonly canShow: (target: ImageEl) => boolean;
  readonly load: (target: ImageEl, node: Konva.Image | null) => Promise<StudioImageStrokePicture>;
  readonly openSurface: (image: {
    readonly flipX: boolean;
    readonly flipY: boolean;
    readonly load: () => Promise<StudioImageStrokePicture>;
    readonly onPatch: (patch: RetouchLivePatch) => void;
    readonly onFailure: () => void;
  }) => Surface;
  /** 고른 설정을 이 획의 것으로 굳힌다. */
  readonly hold: (settings: Settings, target: ImageEl, margin: (naturalWidth: number) => number) => { readonly input: Input; readonly tool: Tool };
}): StudioImageStrokeDisplay<Settings, Tool, Surface> {
  let shown: ShownImage<Surface> | null = null;
  let active: ActiveStroke<Surface, Tool> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const nodeFor = (elementId: string): Konva.Image | null => {
    const node = nodeOf(elementId);
    return isImageNode(node) ? node : null;
  };
  const releasePainter = (image: ShownImage<Surface>): void => {
    image.painter?.at.release();
    image.painter = null;
  };
  /** 화면의 노드가 새로 만들어졌으면 새 노드에 옮겨 그린다. */
  const painterFor = (image: ShownImage<Surface>): StudioImagePatchPainter | null => {
    const node = nodeFor(image.elementId);
    if (image.painter && image.painter.node !== node) releasePainter(image);
    if (!node) return null;
    image.painter ??= {
      node,
      at: openStudioImagePatchPainter(node, {
        ...image.size, flipX: image.flipX, flipY: image.flipY, refreshCaches: refreshStudioRasterPresentationCaches,
      }),
    };
    return image.painter.at;
  };

  /** 더는 이 그림에 획을 긋지 않는다. 저장을 기다리는 획이 있으면 그 획들이 끝난 뒤에 놓아준다. */
  const retire = (image: ShownImage<Surface>, endNow = false): void => {
    if (shown === image) shown = null;
    image.retired = true;
    if (endNow || image.strokes === 0) image.surface.dispose();
    if (image.strokes === 0) releasePainter(image);
  };
  /** 보이던 획을 버리고 문서의 그림을 다시 그린다. */
  const abandon = (image: ShownImage<Surface>): void => {
    const layer = image.painter?.node.getLayer();
    if (active?.image === image) active.visible = false;
    image.strokes = 0;
    retire(image);
    layer?.batchDraw();
  };
  const touch = (): void => {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (!shown) return;
      if (active || shown.strokes > 0) touch();
      else retire(shown);
    }, IDLE_MS);
  };

  const open = (target: ImageEl): ShownImage<Surface> => {
    if (shown) retire(shown, true); // 한 번에 그림 하나를 펼친다.
    const flipX = target.flipped ?? false;
    const flipY = target.flippedY ?? false;
    const image: ShownImage<Surface> = {
      elementId: target.id, src: target.src, flipX, flipY, size: { width: 0, height: 0 }, painter: null, strokes: 0, heardAt: 0, retired: false,
      surface: openSurface({
        flipX, flipY,
        async load() {
          const picture = await load(target, nodeFor(target.id));
          image.size = { width: picture.width, height: picture.height };
          return picture;
        },
        onPatch(patch) {
          image.heardAt = performance.now();
          painterFor(image)?.paint(patch);
          if (active?.image !== image || active.visible || patch.undone) return;
          active.visible = true;
          onShown();
        },
        onFailure: () => abandon(image),
      }),
    };
    shown = image;
    return image;
  };
  const matching = (target: ImageEl): ShownImage<Surface> | null => (
    shown && shown.elementId === target.id && shown.src === target.src
    && shown.flipX === (target.flipped ?? false) && shown.flipY === (target.flippedY ?? false)
      ? shown
      : null
  );
  const cancel = (): void => {
    if (!active) return;
    const { image, stroke } = active;
    active = null;
    stroke.cancel();
    image.strokes = Math.max(0, image.strokes - 1);
    if (image.strokes === 0) image.painter?.at.settle();
  };

  return {
    prepare(target) {
      if (active || !canShow(target)) return;
      if (!matching(target)) open(target);
      touch();
    },
    surface: () => shown?.surface ?? null,
    begin(drag, target, settings) {
      cancel();
      if (!canShow(target) || !nodeFor(target.id)) return;
      const image = matching(target) ?? open(target);
      const { input, tool } = hold(settings, target, (naturalWidth) => {
        const node = nodeFor(target.id);
        return node ? studioImagePatchMargin(node, naturalWidth) : MARGIN_WITHOUT_NODE;
      });
      const stroke = image.surface.beginStroke(input);
      image.strokes += 1;
      active = { drag, image, stroke, tool, startedAt: performance.now(), visible: false };
      stroke.update(drag.points);
      touch();
    },
    update(drag) {
      if (active?.drag !== drag) return false;
      active.stroke.update(drag.points);
      // 도장 하나만큼 움직이기 전에는 바뀌는 픽셀이 없다. 계산이 답하고 있으면 움직이는 대로 곧 보인다.
      return active.visible || active.stroke.answered?.() === true || performance.now() - active.startedAt < SOON_MS;
    },
    finish(drag, points = drag.points) {
      if (active?.drag !== drag) return null;
      const { image, stroke, tool } = active;
      active = null;
      touch();
      const result = answerInTime(stroke.finish(points), () => image.heardAt);
      let ended = false;
      return {
        tool,
        async on(src) {
          const answer = await result;
          return image.src === src ? answer : { status: "failed" };
        },
        beforeCommit() { if (image.strokes === 1) image.painter?.at.settle(); },
        committed(src) { image.src = src; },
        done() {
          if (ended) return;
          ended = true;
          image.strokes = Math.max(0, image.strokes - 1);
          if (image.retired) retire(image);
        },
        dropped() {
          if (ended) return;
          ended = true;
          if (active?.image === image) cancel();
          abandon(image);
        },
      };
    },
    cancel,
    close() {
      cancel();
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = null;
      if (shown) retire(shown);
    },
  };
}
