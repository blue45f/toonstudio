/**
 * 문지르기·닷지/번·혼색 획을 긋는 동안 문서의 제자리에 보여 준다.
 *
 * 그림 하나를 Worker에 펼쳐 두고(`retouch-live-surface`), 바뀐 네모만 문서 레이어에 끼운다(`studio-image-patch-painter`).
 * 펜을 떼면 보이던 그림이 그대로 저장할 그림이 된다. 저장은 뗀 차례대로 하나씩 하고, 그동안에도 다음 획은 앞 획 위에 보인다.
 *
 * 보여 줄 수 없는 그림(필터가 걸렸거나 움직이는 그림, 아주 큰 그림)이나 브라우저에서는 획을 뗀 뒤 처음부터 그린다.
 */
import { openStudioImagePatchPainter, studioImagePatchMargin, type StudioImagePatchPainter } from "../canvas/studio-image-patch-painter";
import { getStudioWetMixModelPreference, subscribeStudioWetMixModelPreference } from "../brush/studio-wet-mix-model";
import { studioAdjustmentStackToFilterFields } from "../filter/adjustment-stack";
import { hasActiveImageFilters } from "../render/studio-konva-filter-fields";
import { refreshStudioRasterPresentationCaches } from "../render/studio-raster-presentation-cache";
import {
  loadStudioRetouchSourceImage,
  studioRetouchSourceDimensions,
  type StudioRetouchSourceImage,
} from "../workspace/retouch-browser";
import {
  openRetouchLiveSurface,
  type RetouchLivePlatform,
  type RetouchLiveResult,
  type RetouchLiveStroke,
  type RetouchLiveSurface,
} from "../workspace/retouch-live-surface";
import { acquireRetouchLiveWorker } from "../workspace/retouch-live-worker-client";
import { holdRetouchTool, type HeldRetouchTool, type RetouchStrokeSettings } from "../workspace/retouch-stroke-tools";

import type { ImageEl } from "../studio-element-model";
import type { StudioRasterRetouchNormalizedPoint } from "../workspace/retouch-raster-gesture";
import type Konva from "konva";

/** 이만큼 획이 없으면 펼쳐 둔 그림을 놓아준다. 다음 획은 다시 펼친 뒤에 보인다. */
const IDLE_MS = 60_000;
/** Worker가 답하지 않으면 이만큼 기다렸다가, 저장하면서 처음부터 그린다. 뒤에 줄 선 획이 막히지 않게 한다. */
const ANSWER_LIMIT_MS = 15_000;
/** 화면에서 그림의 노드를 찾지 못했을 때 쓰는 여유. */
const MARGIN_WITHOUT_NODE = 8;

/** 펜을 댄 때부터 뗄 때까지의 획. points 는 그은 차례대로 뒤에 쌓인다. */
export interface StudioRetouchDrag {
  readonly points: readonly StudioRasterRetouchNormalizedPoint[];
}

/** 뗀 획. 저장이 끝나거나 저장하지 않게 되면 `done` 이나 `dropped` 를 한 번 부른다. */
export interface StudioRetouchDrawing {
  readonly tool: HeldRetouchTool;
  /** src 위에 이 획을 그린, 보이던 그대로의 그림. src 가 획을 그린 그림이 아니면 failed. */
  readonly on: (src: string) => Promise<RetouchLiveResult>;
  /** 문서의 그림을 바꾸기 직전에 부른다. */
  readonly beforeCommit: () => void;
  readonly committed: (src: string) => void;
  readonly done: () => void;
  /** 획을 저장하지 않는다. 화면을 문서의 그림으로 되돌린다. */
  readonly dropped: () => void;
}

export interface StudioRetouchLive {
  /** 첫 획이 바로 보이도록 그림을 미리 펼쳐 둔다. 혼색 붓이면(mixing) 고른 섞는 방식도 준비한다. */
  readonly prepare: (target: ImageEl, mixing?: boolean) => void;
  readonly begin: (drag: StudioRetouchDrag, target: ImageEl, settings: RetouchStrokeSettings) => void;
  /** 획이 화면에 보이고 있으면 true. */
  readonly update: (drag: StudioRetouchDrag) => boolean;
  readonly finish: (drag: StudioRetouchDrag) => StudioRetouchDrawing | null;
  /** 떼지 않은 획을 없던 것으로 한다. */
  readonly cancel: () => void;
  readonly close: () => void;
}

interface ShownImage {
  readonly elementId: string;
  readonly surface: RetouchLiveSurface;
  readonly flipX: boolean;
  readonly flipY: boolean;
  /** 보이는 그림이 이어 그려진 문서의 그림. 획이 저장될 때마다 새 그림으로 바뀐다. */
  src: string;
  size: { readonly width: number; readonly height: number };
  painter: { readonly node: Konva.Image; readonly at: StudioImagePatchPainter } | null;
  /** 긋고 있거나 저장을 기다리는 획의 수. */
  strokes: number;
  retired: boolean;
}

interface ActiveStroke {
  readonly drag: StudioRetouchDrag;
  readonly image: ShownImage;
  readonly stroke: RetouchLiveStroke;
  readonly tool: HeldRetouchTool;
  visible: boolean;
}

const BROWSER_PLATFORM: RetouchLivePlatform = {
  createWorker: acquireRetouchLiveWorker,
  createCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  },
  createBitmap: (source) => createImageBitmap(source),
};

function isImageNode(node: Konva.Node | null | undefined): node is Konva.Image {
  return node?.getClassName() === "Image";
}

function canShow(target: ImageEl): boolean {
  return !target.isAnimatedGif
    && !hasActiveImageFilters({ ...target, ...studioAdjustmentStackToFilterFields(target.smartFilters) });
}

function answerInTime(result: Promise<RetouchLiveResult>): Promise<RetouchLiveResult> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ status: "failed" }), ANSWER_LIMIT_MS);
    void result.then((answer) => { clearTimeout(timer); resolve(answer); });
  });
}

export function createStudioRetouchLive({ nodeOf, onShown, loadImage = loadStudioRetouchSourceImage, platform = BROWSER_PLATFORM }: {
  /** 지금 화면에 있는 요소의 노드. */
  readonly nodeOf: (elementId: string) => Konva.Node | null | undefined;
  /** 긋고 있는 획이 화면에 처음 보였다. */
  readonly onShown: () => void;
  readonly loadImage?: (src: string) => Promise<StudioRetouchSourceImage>;
  readonly platform?: RetouchLivePlatform;
}): StudioRetouchLive {
  let shown: ShownImage | null = null;
  let active: ActiveStroke | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let stopWarming: (() => void) | null = null;

  const warmMixing = (mixing: boolean): void => {
    stopWarming?.();
    stopWarming = null;
    if (!mixing) return;
    const warm = () => shown?.surface.warm(getStudioWetMixModelPreference());
    stopWarming = subscribeStudioWetMixModelPreference(warm);
    warm();
  };
  const nodeFor = (elementId: string): Konva.Image | null => {
    const node = nodeOf(elementId);
    return isImageNode(node) ? node : null;
  };
  const releasePainter = (image: ShownImage): void => {
    image.painter?.at.release();
    image.painter = null;
  };
  /** 화면의 노드가 새로 만들어졌으면 새 노드에 옮겨 그린다. */
  const painterFor = (image: ShownImage): StudioImagePatchPainter | null => {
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
  const retire = (image: ShownImage, endNow = false): void => {
    if (shown === image) shown = null;
    image.retired = true;
    if (endNow || image.strokes === 0) image.surface.dispose();
    if (image.strokes === 0) releasePainter(image);
  };
  /** 보이던 획을 버리고 문서의 그림을 다시 그린다. */
  const abandon = (image: ShownImage): void => {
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

  const open = (target: ImageEl): ShownImage => {
    if (shown) retire(shown, true); // Worker는 한 번에 그림 하나를 펼친다.
    const flipX = target.flipped ?? false;
    const flipY = target.flippedY ?? false;
    const image: ShownImage = {
      elementId: target.id, src: target.src, flipX, flipY, size: { width: 0, height: 0 }, painter: null, strokes: 0, retired: false,
      surface: openRetouchLiveSurface({
        flipX, flipY, platform,
        async load() {
          const source = await loadImage(target.src);
          image.size = studioRetouchSourceDimensions(source);
          return { image: source, ...image.size };
        },
        onPatch(patch) {
          painterFor(image)?.paint(patch);
          if (active?.image !== image || active.visible || !patch.pixels) return;
          active.visible = true;
          onShown();
        },
        onFailure: () => abandon(image),
      }),
    };
    shown = image;
    return image;
  };
  const matching = (target: ImageEl): ShownImage | null => (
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
    prepare(target, mixing = false) {
      if (active || !canShow(target)) return;
      if (!matching(target)) open(target);
      warmMixing(mixing);
      touch();
    },
    begin(drag, target, settings) {
      cancel();
      if (!canShow(target) || !nodeFor(target.id)) return;
      const image = matching(target) ?? open(target);
      const tool = holdRetouchTool(settings);
      const stroke = image.surface.beginStroke({
        weigh: tool.weigh,
        tool: (naturalWidth) => tool.live(target.width, naturalWidth),
        margin(naturalWidth) {
          const node = nodeFor(target.id);
          return node ? studioImagePatchMargin(node, naturalWidth) : MARGIN_WITHOUT_NODE;
        },
      });
      image.strokes += 1;
      active = { drag, image, stroke, tool, visible: false };
      stroke.update(drag.points);
      touch();
    },
    update(drag) {
      if (active?.drag !== drag) return false;
      active.stroke.update(drag.points);
      return active.visible;
    },
    finish(drag) {
      if (active?.drag !== drag) return null;
      const { image, stroke, tool } = active;
      active = null;
      touch();
      const result = answerInTime(stroke.finish(drag.points));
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
      warmMixing(false);
      cancel();
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = null;
      if (shown) retire(shown);
    },
  };
}
