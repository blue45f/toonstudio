import type { Layer } from "konva/lib/Layer";
import type { StudioLiveInkSurface } from "../live/studio-live-ink-overlay";
import type { StudioLiveOilUnderlay } from "../live/studio-live-oil-underlay-paint";
import { SceneCanvas } from "konva/lib/Canvas";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import { useLayoutEffect } from "react";
import type { StudioCanvasViewportProps } from "./StudioCanvasViewportTypes";
import type { StudioLiveTransformDraftStore } from "../live/live-transform-draft-store";

type UnderlayNodeLike = {
  hasName(name: string): boolean;
  drawScene(canvas: SceneCanvas): void;
  isVisible?: () => boolean;
  getClassName?: () => string;
  getChildren?: () => readonly UnderlayNodeLike[];
  nodes?: () => readonly unknown[];
};

export interface StudioLiveOilUnderlaySnapshotCache {
  snapshot: SceneCanvas | null;
  layer: Layer | null;
  left: number;
  top: number;
  surfaceLeft: number;
  surfaceTop: number;
  surfaceWidth: number;
  surfaceHeight: number;
  documentScale: number;
  documentWidth: number;
  flipX: boolean;
  pixelRatio: number;
  revisionKey: unknown;
  transformRevision: number | null;
  guideRevision: unknown;
  guideNodes: readonly UnderlayNodeLike[] | null;
  childrenCount: number;
  shadowIndex: number;
}

export function createStudioLiveOilUnderlaySnapshotCache(): StudioLiveOilUnderlaySnapshotCache {
  return {
    snapshot: null,
    layer: null,
    left: 0,
    top: 0,
    surfaceLeft: 0,
    surfaceTop: 0,
    surfaceWidth: 0,
    surfaceHeight: 0,
    documentScale: 1,
    documentWidth: 0,
    flipX: false,
    pixelRatio: 0,
    revisionKey: null,
    transformRevision: null,
    guideRevision: null,
    guideNodes: null,
    childrenCount: -1,
    shadowIndex: -1,
  };
}

export function releaseStudioLiveOilUnderlaySnapshotCache(
  cache: StudioLiveOilUnderlaySnapshotCache,
): void {
  const canvas = cache.snapshot?._canvas as HTMLCanvasElement | undefined;
  if (canvas) {
    canvas.width = 1;
    canvas.height = 1;
  }
  cache.snapshot = null;
  cache.layer = null;
  cache.revisionKey = null;
  cache.transformRevision = null;
  cache.guideRevision = null;
  cache.guideNodes = null;
  cache.childrenCount = -1;
  cache.shadowIndex = -1;
}

function sameGuideNodes(
  previous: readonly UnderlayNodeLike[] | null,
  children: readonly UnderlayNodeLike[],
  shadowIndex: number,
): boolean {
  if (!previous || previous.length !== shadowIndex) return false;
  for (let i = 0; i < shadowIndex; i += 1) {
    if (previous[i] !== children[i]) return false;
  }
  return true;
}

function nodeCanRenderVisiblePixels(node: UnderlayNodeLike): boolean {
  if (typeof node.isVisible === "function" && !node.isVisible()) return false;
  const className = typeof node.getClassName === "function" ? node.getClassName() : "";
  if (className === "Transformer" && typeof node.nodes === "function" && node.nodes().length === 0) {
    return false;
  }
  if (className === "Group" && typeof node.getChildren === "function") {
    const children = node.getChildren();
    for (let i = 0; i < children.length; i += 1) {
      if (nodeCanRenderVisiblePixels(children[i]!)) return true;
    }
    return false;
  }
  return true;
}

function hasVisibleTrailingChild(
  children: readonly UnderlayNodeLike[],
  startIndex: number,
): boolean {
  for (let i = startIndex; i < children.length; i += 1) {
    if (nodeCanRenderVisiblePixels(children[i]!)) return true;
  }
  return false;
}

const UNDERLAY_SNAPSHOT_CACHES = new WeakMap<object, StudioLiveOilUnderlaySnapshotCache>();
const UNDERLAY_REVISIONS = new WeakMap<object, {
  elements: StudioCanvasViewportProps["elements"];
  transformRevision: number | null;
  guideRevision: unknown;
}>();

/** 문서와 라이브 표면의 바닥·인계 바인딩을 같은 layout 단계에서 갱신한다. */
export function useStudioLiveOilUnderlay(input: {
  readonly renderer: StudioCanvasViewportProps["liveRetainedMediaOverlayRenderer"];
  readonly layerRef: StudioCanvasViewportProps["mainLayerRef"];
  readonly ownsDocument: boolean;
  readonly left: number;
  readonly top: number;
  readonly transformStore: StudioLiveTransformDraftStore;
  readonly transformScope: string;
  readonly transformRevision: number | null;
  readonly gpuEnabled: boolean;
  readonly elements: StudioCanvasViewportProps["elements"];
  readonly guideRevision?: unknown;
}): void {
  const { renderer, layerRef, ownsDocument, left, top, transformStore, transformScope,
    transformRevision, gpuEnabled, elements, guideRevision = null } = input;

  useLayoutEffect(() => {
    let cache = UNDERLAY_SNAPSHOT_CACHES.get(renderer.oilUnderlay);
    if (!cache) {
      cache = createStudioLiveOilUnderlaySnapshotCache();
      UNDERLAY_SNAPSHOT_CACHES.set(renderer.oilUnderlay, cache);
    }
    renderer.oilUnderlay.setProvider((surface) => {
      const rev = UNDERLAY_REVISIONS.get(renderer.oilUnderlay);
      return captureStudioLiveOilUnderlay(
        layerRef.current as Layer | null,
        ownsDocument,
        left,
        top,
        surface,
        cache,
        rev?.elements ?? null,
        rev?.transformRevision ?? null,
        rev?.guideRevision ?? null,
      );
    });
    return () => {
      renderer.oilUnderlay.setProvider(null);
      releaseStudioLiveOilUnderlaySnapshotCache(cache);
      UNDERLAY_SNAPSHOT_CACHES.delete(renderer.oilUnderlay);
      UNDERLAY_REVISIONS.delete(renderer.oilUnderlay);
    };
  }, [renderer, layerRef, ownsDocument, left, top]);
  // 변형 terminal draft와 리비전 캐시는 모두 layout 단계에서만 갱신한다.
  useLayoutEffect(() => {
    UNDERLAY_REVISIONS.set(renderer.oilUnderlay, { elements, transformRevision, guideRevision });
    const snapshot = transformStore.getSnapshot();
    if (gpuEnabled && snapshot?.scope === transformScope && snapshot.phase === "handoff") return;
    transformStore.acknowledgeAuthoritative(transformScope, elements);
  }, [renderer, elements, gpuEnabled, transformScope, transformStore, transformRevision, guideRevision]);
}

/** 새 획은 기존 요소 뒤에 추가되므로 정본 document 그룹 끝까지가 혼색 바닥이다. */
export function captureStudioLiveOilUnderlay(
  layer: Layer | null,
  ownsDocument: boolean,
  left: number,
  top: number,
  surface: StudioLiveInkSurface,
  cache?: StudioLiveOilUnderlaySnapshotCache,
  revisionKey: unknown = null,
  transformRevision: number | null = null,
  guideRevision: unknown = null,
): StudioLiveOilUnderlay | null {
  if (!layer) return null;
  const native = layer.getCanvas();
  if (!ownsDocument) {
    const children = layer.getChildren() as unknown as readonly UnderlayNodeLike[];
    let shadowIndex = -1;
    for (let i = 0; i < children.length; i += 1) {
      if (children[i]!.hasName(STUDIO_KONVA_DOCUMENT_SHADOW_NAME)) {
        shadowIndex = i;
        break;
      }
    }
    if (shadowIndex < 0) return null;
    const pixelRatio = native.getPixelRatio();
    // 뒤따르는 가시 장식이 없으면 이미 합성된 레이어 캔버스를 무복사·무재생으로 사용한다.
    if (!hasVisibleTrailingChild(children, shadowIndex + 1)) {
      return { canvas: native._canvas, pixelRatio, left, top };
    }
    if (
      cache?.snapshot
      && cache.layer === layer
      && cache.left === left
      && cache.top === top
      && cache.surfaceLeft === surface.left
      && cache.surfaceTop === surface.top
      && cache.surfaceWidth === surface.width
      && cache.surfaceHeight === surface.height
      && cache.documentScale === surface.documentScale
      && cache.documentWidth === surface.documentWidth
      && cache.flipX === surface.flipX
      && cache.pixelRatio === pixelRatio
      && cache.childrenCount === children.length
      && cache.shadowIndex === shadowIndex
      && Object.is(cache.revisionKey, revisionKey)
      && Object.is(cache.transformRevision, transformRevision)
      && Object.is(cache.guideRevision, guideRevision)
      && sameGuideNodes(cache.guideNodes, children, shadowIndex)
      && revisionKey !== null
    ) {
      return { canvas: cache.snapshot._canvas, pixelRatio, left: surface.left, top: surface.top };
    }
    const targetWidth = Math.max(1, Math.round(surface.width * pixelRatio));
    const targetHeight = Math.max(1, Math.round(surface.height * pixelRatio));
    let snapshot = cache?.snapshot ?? null;
    if (!snapshot) {
      snapshot = new SceneCanvas({ width: surface.width, height: surface.height, pixelRatio });
    } else if (
      snapshot.width !== targetWidth
      || snapshot.height !== targetHeight
      || (typeof snapshot.getPixelRatio === "function" && snapshot.getPixelRatio() !== pixelRatio)
    ) {
      if (typeof snapshot.setPixelRatio === "function") snapshot.setPixelRatio(pixelRatio);
      if (typeof snapshot.setSize === "function") snapshot.setSize(surface.width, surface.height);
      else {
        snapshot._canvas.width = targetWidth;
        snapshot._canvas.height = targetHeight;
      }
    }
    const ctx = snapshot.getContext() as {
      translate: (x: number, y: number) => void;
      save?: () => void;
      restore?: () => void;
      setTransform?: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
      clearRect?: (x: number, y: number, w: number, h: number) => void;
    };
    const save = typeof ctx.save === "function" ? ctx.save : null;
    const restore = typeof ctx.restore === "function" ? ctx.restore : null;
    if (save && restore) save.call(ctx);
    try {
      if (typeof ctx.setTransform === "function") ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      if (typeof ctx.clearRect === "function") ctx.clearRect(0, 0, surface.width, surface.height);
      ctx.translate(left - surface.left, top - surface.top);
      // 정본 획 이전의 guide는 포함하고 이후 선택 핸들·위쪽 가이드는 굽지 않는다.
      for (let i = 0; i <= shadowIndex; i += 1) {
        children[i]!.drawScene(snapshot);
      }
    } finally {
      if (save && restore) restore.call(ctx);
    }
    if (cache) {
      cache.snapshot = snapshot;
      cache.layer = layer;
      cache.left = left;
      cache.top = top;
      cache.surfaceLeft = surface.left;
      cache.surfaceTop = surface.top;
      cache.surfaceWidth = surface.width;
      cache.surfaceHeight = surface.height;
      cache.documentScale = surface.documentScale;
      cache.documentWidth = surface.documentWidth;
      cache.flipX = surface.flipX;
      cache.pixelRatio = pixelRatio;
      cache.revisionKey = revisionKey;
      cache.transformRevision = transformRevision;
      cache.guideRevision = guideRevision;
      cache.guideNodes = children.slice(0, shadowIndex);
      cache.childrenCount = children.length;
      cache.shadowIndex = shadowIndex;
    }
    return { canvas: snapshot._canvas, pixelRatio, left: surface.left, top: surface.top };
  }
  const visible = ownsDocument
    ? layer.getStage()?.content.querySelector<HTMLCanvasElement>("canvas[data-studio-skia-document-surface='true']")
    : native._canvas;
  if (!visible || (ownsDocument && visible.style.visibility !== "visible")) return null;
  // GPU 문서도 마지막으로 실제 표시한 바닥만 읽는다. 숨겨진 Konva 그림으로 대체하지 않는다.
  const box = visible.getBoundingClientRect();
  const mainBox = native._canvas.getBoundingClientRect();
  return { canvas: visible, pixelRatio: ownsDocument ? visible.width / box.width : native.getPixelRatio(),
    left: left + box.left - mainBox.left, top: top + box.top - mainBox.top };
}
