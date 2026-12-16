import { type Page } from "playwright";

import { type ScreenPoint, type GroupResizeHandleState, type SingleDrawLiveTransformState } from "./verify-studio-groups-fixture.mts";

export async function konvaElementHitAt(
  page: Page,
  point: ScreenPoint,
): Promise<{ elementId: string | null; ancestry: string[] }> {
  return page.evaluate(({ x, y }) => {
    interface BrowserKonvaNode {
      attrs?: Record<string, unknown>;
      getClassName?: () => string;
      getParent?: () => BrowserKonvaNode | null;
      name?: () => string;
    }
    interface BrowserKonvaStage {
      container: () => HTMLElement;
      getIntersection: (point: ScreenPoint) => BrowserKonvaNode | null;
    }
    const runtime = (window as typeof window & {
      Konva?: { stages?: BrowserKonvaStage[] };
    }).Konva;
    const stage = runtime?.stages?.find((candidate) => {
      const content = candidate.container().querySelector<HTMLElement>(".konvajs-content");
      const bounds = content?.getBoundingClientRect();
      return content?.isConnected === true
        && bounds !== undefined
        && bounds.width > 0
        && bounds.height > 0
        && x >= bounds.left
        && x <= bounds.right
        && y >= bounds.top
        && y <= bounds.bottom;
    });
    if (!stage) return { elementId: null, ancestry: ["missing-stage"] };
    const content = stage.container().querySelector<HTMLElement>(".konvajs-content");
    if (!content) return { elementId: null, ancestry: ["missing-content"] };
    const bounds = content.getBoundingClientRect();
    let node = stage.getIntersection({ x: x - bounds.left, y: y - bounds.top });
    let elementId: string | null = null;
    const ancestry: string[] = [];
    while (node) {
      const className = node.getClassName?.() ?? "Node";
      const name = node.name?.() ?? "";
      ancestry.push(name ? `${className}:${name}` : className);
      const candidateId = node.attrs?.studioElementId;
      if (typeof candidateId === "string" && candidateId.length > 0) {
        elementId = candidateId;
        break;
      }
      node = node.getParent?.() ?? null;
    }
    return { elementId, ancestry };
  }, point);
}

export async function konvaDocumentPointsToScreen(
  page: Page,
  points: readonly ScreenPoint[],
): Promise<ScreenPoint[]> {
  return page.evaluate((documentPoints) => {
    interface BrowserKonvaTransform {
      point: (point: ScreenPoint) => ScreenPoint;
    }
    interface BrowserKonvaStage {
      container: () => HTMLElement;
      getAbsoluteTransform: () => BrowserKonvaTransform;
    }
    const runtime = (window as typeof window & {
      Konva?: { stages?: BrowserKonvaStage[] };
    }).Konva;
    const stage = runtime?.stages?.find((candidate) => {
      const content = candidate.container().querySelector<HTMLElement>(".konvajs-content");
      const bounds = content?.getBoundingClientRect();
      return content?.isConnected === true
        && bounds !== undefined
        && bounds.width > 0
        && bounds.height > 0;
    });
    if (!stage) return [];
    const content = stage.container().querySelector<HTMLElement>(".konvajs-content");
    if (!content) return [];
    const bounds = content.getBoundingClientRect();
    const transform = stage.getAbsoluteTransform();
    return documentPoints.map((point) => {
      const local = transform.point(point);
      return { x: bounds.left + local.x, y: bounds.top + local.y };
    });
  }, points);
}

async function groupResizeHandleState(
  page: Page,
  preferredCorner = "bottom-right",
): Promise<GroupResizeHandleState> {
  return page.evaluate((corner) => {
    interface BrowserKonvaNode {
      name: () => string;
      isVisible: () => boolean;
      findOne?: (selector: string) => BrowserKonvaNode | undefined;
      getChildren?: () => BrowserKonvaNode[];
      getAbsolutePosition: (relativeTo?: BrowserKonvaNode) => ScreenPoint;
      nodes?: () => BrowserKonvaNode[];
    }
    interface BrowserKonvaStage extends BrowserKonvaNode {
      container: () => HTMLElement;
      findOne: (selector: string) => BrowserKonvaNode | undefined;
    }
    const runtime = (window as typeof window & {
      Konva?: { stages?: BrowserKonvaStage[] };
    }).Konva;
    const stage = runtime?.stages?.find((candidate) => {
      const content = candidate.container().querySelector<HTMLElement>(".konvajs-content");
      const bounds = content?.getBoundingClientRect();
      return content?.isConnected === true
        && bounds !== undefined
        && bounds.width > 0
        && bounds.height > 0;
    });
    if (!stage) {
      return {
        transformerPresent: false,
        transformerVisible: false,
        attachedNodeCount: 0,
        cornerName: null,
        point: null,
      };
    }
    const transformer = stage.findOne(".studio-group-uniform-resize-transformer");
    if (!transformer) {
      return {
        transformerPresent: false,
        transformerVisible: false,
        attachedNodeCount: 0,
        cornerName: null,
        point: null,
      };
    }
    const attachedNodeCount = transformer.nodes?.().length ?? 0;
    const childMatch = transformer.getChildren?.().find((candidate) =>
      candidate.name().split(/\s+/u).includes(corner)
    );
    const anchor = transformer.findOne?.(`.${corner}`) ?? childMatch;
    const transformerVisible =
      transformer.isVisible()
      && attachedNodeCount > 0
      && anchor?.isVisible() === true;
    const content = stage.container().querySelector<HTMLElement>(".konvajs-content");
    if (!transformerVisible || !anchor || !content) {
      return {
        transformerPresent: true,
        transformerVisible: false,
        attachedNodeCount,
        cornerName: anchor?.name() ?? null,
        point: null,
      };
    }
    // Konva Transformer computes its anchor rect from the attached node's absolute transform and
    // its own getAbsoluteTransform override returns that already-projected transform. Applying the
    // Stage transform again would double zoom/pan/rotation and miss the real hit-canvas anchor.
    const contentPoint = anchor.getAbsolutePosition();
    const bounds = content.getBoundingClientRect();
    return {
      transformerPresent: true,
      transformerVisible: true,
      attachedNodeCount,
      cornerName: anchor.name(),
      point: {
        // Konva absolute position is local to the Stage content element; only cross the DOM offset.
        x: bounds.left + contentPoint.x,
        y: bounds.top + contentPoint.y,
      },
    };
  }, preferredCorner);
}

export async function waitForGroupResizeHandle(
  page: Page,
  visibleState: boolean,
  timeoutMs = 6_000,
  preferredCorner = "bottom-right",
): Promise<GroupResizeHandleState> {
  const startedAt = Date.now();
  let latest: GroupResizeHandleState | null = null;
  while (Date.now() - startedAt < timeoutMs) {
    latest = await groupResizeHandleState(page, preferredCorner);
    const settled =
      visibleState
        ? latest.transformerPresent
          && latest.transformerVisible
          && latest.attachedNodeCount === 1
          && latest.point !== null
        : latest.transformerPresent
          && !latest.transformerVisible
          && latest.attachedNodeCount === 0
          && latest.point === null;
    if (settled) {
      if (!visibleState) return latest;
      // Transformer geometry and its hit canvas are drawn by separate Konva passes. After a
      // React/z-order update the visible anchor can lead the hit graph by one batchDraw; only hand
      // a coordinate to the trusted mouse gesture once the real browser hit target is ready.
      const hit = await konvaElementHitAt(page, latest.point!);
      const pointerAddressable = hit.ancestry.some((entry) => entry.includes("_anchor"))
        && hit.ancestry.some((entry) =>
          entry.includes("studio-group-uniform-resize-transformer")
        );
      if (pointerAddressable) return latest;
    }
    await page.waitForTimeout(80);
  }
  throw new Error(
    `group resize handle did not become ${visibleState ? "visible" : "hidden"}; `
      + `corner=${preferredCorner}; latest=${JSON.stringify(latest)}`,
  );
}

export async function singleDrawLiveTransformState(
  page: Page,
  drawId: string,
  expectedStroke: string | null = null,
): Promise<SingleDrawLiveTransformState> {
  return page.evaluate(({ elementId, expectedStroke }) => {
    interface BrowserKonvaRect extends BrowserKonvaNode {
      x: () => number;
      y: () => number;
      width: () => number;
      height: () => number;
      scaleX: () => number;
      scaleY: () => number;
      rotation: () => number;
      getLayer: () => BrowserKonvaNode | null;
    }
    interface BrowserKonvaNode {
      attrs?: Record<string, unknown>;
      getAttr: (name: string) => unknown;
      getChildren?: () => BrowserKonvaNode[];
      getClientRect?: (options?: Record<string, unknown>) => {
        x: number;
        y: number;
        width: number;
        height: number;
      };
      getCanvas?: () => {
        _canvas?: HTMLCanvasElement;
        getPixelRatio?: () => number;
      };
      getLayer: () => BrowserKonvaNode | null;
      getNativeCanvasElement?: () => HTMLCanvasElement;
      getParent: () => BrowserKonvaNode | null;
      hide: () => void;
      isVisible: () => boolean;
      name: () => string;
      offsetX: () => number;
      offsetY: () => number;
      rotation: () => number;
      scaleX: () => number;
      scaleY: () => number;
      show: () => void;
      visible: (value?: boolean) => boolean | BrowserKonvaNode;
      x: () => number;
      y: () => number;
    }
    interface BrowserKonvaStage extends BrowserKonvaNode {
      container: () => HTMLElement;
      find: (predicate: (node: BrowserKonvaNode) => boolean) => BrowserKonvaNode[];
      findOne: (selector: string) => BrowserKonvaNode | undefined;
    }
    const runtime = (window as typeof window & {
      Konva?: { stages?: BrowserKonvaStage[] };
    }).Konva;
    const stage = runtime?.stages?.find((candidate) => {
      const content = candidate.container().querySelector<HTMLElement>(".konvajs-content");
      const bounds = content?.getBoundingClientRect();
      return content?.isConnected === true
        && bounds !== undefined
        && bounds.width > 0
        && bounds.height > 0;
    });
    if (!stage) {
      return {
        presentation: "none" as const,
        proxyBounds: null,
        proxyRotation: null,
        draftChildCount: 0,
        backingPixelCount: 0,
        draftBounds: null,
        wrapper: null,
        proxyLayerName: null,
        transformerLayerName: null,
        parkedChromeCount: 0,
      };
    }

    let wrapper: BrowserKonvaNode | null = null;
    let wrapperDepth = Number.POSITIVE_INFINITY;
    for (const candidate of stage.find(
      (node) => node.getAttr("studioElementId") === elementId,
    )) {
      let candidateDepth = 0;
      let current = candidate.getParent();
      while (current) {
        candidateDepth += 1;
        current = current.getParent();
      }
      if (candidateDepth < wrapperDepth) {
        wrapper = candidate;
        wrapperDepth = candidateDepth;
      }
    }
    const proxy = stage.findOne(".studio-group-uniform-resize-proxy") as
      | BrowserKonvaRect
      | undefined;
    const transformer = stage.findOne(".studio-group-uniform-resize-transformer");
    const draftRoot = stage.findOne(".studio-live-transform-draft-root");
    const draftChildCount = draftRoot?.getChildren?.().length ?? 0;
    // Causal ink is painted by a custom Konva Shape sceneFunc. Such a Shape can have a perfectly
    // visible raster while reporting a zero client rect because it has no declarative width or
    // height attrs. Read the Layer's ALREADY-PAINTED native SceneCanvas. `node.toCanvas()` would
    // execute the scene graph again into a fresh offscreen target and could pass even when the
    // browser-facing backing canvas never received the synchronous live frame.
    const layer = proxy?.getLayer() ?? transformer?.getLayer() ?? draftRoot?.getLayer() ?? null;
    let draftBounds: SingleDrawLiveTransformState["draftBounds"] = null;
    let backingPixelCount = 0;
    const sceneCanvas = layer?.getNativeCanvasElement?.()
      ?? layer?.getCanvas?.()?._canvas
      ?? null;
    if (expectedStroke && sceneCanvas) {
      const colorProbe = document.createElement("canvas");
      colorProbe.width = 1;
      colorProbe.height = 1;
      const colorContext = colorProbe.getContext("2d", { willReadFrequently: true });
      if (colorContext) {
        colorContext.clearRect(0, 0, 1, 1);
        colorContext.fillStyle = expectedStroke;
        colorContext.fillRect(0, 0, 1, 1);
        const expected = colorContext.getImageData(0, 0, 1, 1).data;
        const context = sceneCanvas.getContext("2d", { willReadFrequently: true });
        const pixels = context?.getImageData(0, 0, sceneCanvas.width, sceneCanvas.height).data;
        if (pixels) {
          let minX = sceneCanvas.width;
          let minY = sceneCanvas.height;
          let maxX = -1;
          let maxY = -1;
          for (let y = 0; y < sceneCanvas.height; y += 1) {
            for (let x = 0; x < sceneCanvas.width; x += 1) {
              const offset = (y * sceneCanvas.width + x) * 4;
              const alpha = pixels[offset + 3]!;
              if (alpha <= 8) continue;
              const distance = Math.abs(pixels[offset]! - expected[0]!)
                + Math.abs(pixels[offset + 1]! - expected[1]!)
                + Math.abs(pixels[offset + 2]! - expected[2]!);
              // The fixture uses a sentinel green distinct from Transformer chrome/shadows and
              // has hundreds of solid interior pixels, so antialias fringes are not needed.
              if (distance > 24) continue;
              minX = Math.min(minX, x);
              minY = Math.min(minY, y);
              maxX = Math.max(maxX, x);
              maxY = Math.max(maxY, y);
              backingPixelCount += 1;
            }
          }
          if (backingPixelCount > 24 && maxX >= minX && maxY >= minY) {
            const pixelRatio = layer?.getCanvas?.()?.getPixelRatio?.() ?? 1;
            draftBounds = {
              x: minX / pixelRatio,
              y: minY / pixelRatio,
              width: (maxX - minX + 1) / pixelRatio,
              height: (maxY - minY + 1) / pixelRatio,
            };
          }
        }
      }
    }
    const parked = stage.getAttr("studioLiveTransformParkedChrome");
    const parkedChromeCount = parked instanceof Set ? parked.size : 0;
    const wrapperState = wrapper
      ? {
          visible: wrapper.visible() !== false,
          active: wrapper.getAttr("studioLiveTransformPreviewActive") === true,
          x: wrapper.x(),
          y: wrapper.y(),
          scaleX: wrapper.scaleX(),
          scaleY: wrapper.scaleY(),
          rotation: wrapper.rotation(),
          offsetX: wrapper.offsetX(),
          offsetY: wrapper.offsetY(),
          layerName: wrapper.getLayer()?.name() ?? "",
        }
      : null;
    const wrapperNeutral = !wrapperState
      || (
        Math.abs(wrapperState.x) <= 1e-6
        && Math.abs(wrapperState.y) <= 1e-6
        && Math.abs(wrapperState.scaleX - 1) <= 1e-6
        && Math.abs(wrapperState.scaleY - 1) <= 1e-6
        && Math.abs(wrapperState.rotation) <= 1e-6
        && Math.abs(wrapperState.offsetX) <= 1e-6
        && Math.abs(wrapperState.offsetY) <= 1e-6
      );
    const presentation =
      draftChildCount > 0 && draftBounds && wrapperState && !wrapperState.visible
        ? "exact-draft" as const
        : wrapperState?.active === true && wrapperState.visible && !wrapperNeutral
          ? "retained-affine" as const
          : "none" as const;
    return {
      presentation,
      proxyBounds: proxy
        ? {
            x: proxy.x(),
            y: proxy.y(),
            width: proxy.width() * proxy.scaleX(),
            height: proxy.height() * proxy.scaleY(),
          }
        : null,
      proxyRotation: proxy?.rotation() ?? null,
      draftChildCount,
      backingPixelCount,
      draftBounds,
      wrapper: wrapperState,
      proxyLayerName: proxy?.getLayer()?.name() ?? null,
      transformerLayerName: transformer?.getLayer()?.name() ?? null,
      parkedChromeCount,
    };
  }, { elementId: drawId, expectedStroke });
}

export async function waitForSingleDrawLiveTransformState(
  page: Page,
  drawId: string,
  description: string,
  predicate: (state: SingleDrawLiveTransformState) => boolean,
  timeoutMs = 4_000,
  expectedStroke: string | null = null,
): Promise<SingleDrawLiveTransformState> {
  const startedAt = Date.now();
  let latest: SingleDrawLiveTransformState | null = null;
  while (Date.now() - startedAt < timeoutMs) {
    latest = await singleDrawLiveTransformState(page, drawId, expectedStroke);
    if (predicate(latest)) return latest;
    await page.waitForTimeout(50);
  }
  const scene = await page.evaluate((elementId) => {
    interface DiagnosticNode {
      getAttr: (name: string) => unknown;
      getChildren?: () => DiagnosticNode[];
      getClassName: () => string;
      getLayer: () => DiagnosticNode | null;
      getParent: () => DiagnosticNode | null;
      isCached: () => boolean;
      name: () => string;
      opacity: () => number;
      visible: () => boolean;
      zIndex: () => number;
    }
    interface DiagnosticStage extends DiagnosticNode {
      container: () => HTMLElement;
      find: (predicate: (node: DiagnosticNode) => boolean) => DiagnosticNode[];
      findOne: (selector: string) => DiagnosticNode | undefined;
    }
    const runtime = (window as typeof window & {
      Konva?: { stages?: DiagnosticStage[] };
    }).Konva;
    const stage = runtime?.stages?.find((candidate) =>
      candidate.container().querySelector(".konvajs-content")?.isConnected === true
    );
    if (!stage) return { missing: "stage" };
    const wrapper = stage.find(
      (node) => node.getAttr("studioElementId") === elementId,
    )[0];
    if (!wrapper) return { missing: "wrapper" };
    const layer = wrapper.getLayer();
    const dragLayer = stage.findOne(".studio-single-object-drag-layer");
    const proxy = stage.findOne(".studio-group-uniform-resize-proxy");
    const transformer = stage.findOne(".studio-group-uniform-resize-transformer");
    return {
      wrapper: {
        className: wrapper.getClassName(),
        name: wrapper.name(),
        elementId: wrapper.getAttr("studioElementId") ?? null,
        exempt: wrapper.getAttr("studioLiveTransformZOrderExempt") === true,
        composite: wrapper.getAttr("globalCompositeOperation") ?? null,
        visible: wrapper.visible(),
        opacity: wrapper.opacity(),
        cached: wrapper.isCached(),
        zIndex: wrapper.zIndex(),
      },
      parentIsLayer: wrapper.getParent() === layer,
      layerName: layer?.name() ?? null,
      dragLayerName: dragLayer?.name() ?? null,
      proxyLayerName: proxy?.getLayer()?.name() ?? null,
      transformerLayerName: transformer?.getLayer()?.name() ?? null,
      layerChildren: layer?.getChildren?.().map((node) => ({
        className: node.getClassName(),
        name: node.name(),
        elementId: node.getAttr("studioElementId") ?? null,
        exempt: node.getAttr("studioLiveTransformZOrderExempt") === true,
        composite: node.getAttr("globalCompositeOperation") ?? null,
        visible: node.visible(),
        opacity: node.opacity(),
        cached: node.isCached(),
        zIndex: node.zIndex(),
      })) ?? [],
    };
  }, drawId);
  throw new Error(
    `${description}; latest=${JSON.stringify(latest)}; scene=${JSON.stringify(scene)}`,
  );
}

export function didSingleDrawLivePresentationMove(
  previous: SingleDrawLiveTransformState,
  next: SingleDrawLiveTransformState,
): boolean {
  if (previous.presentation !== next.presentation) return true;
  if (next.presentation === "exact-draft") {
    const left = previous.draftBounds;
    const right = next.draftBounds;
    return Boolean(
      left
      && right
      && (
        Math.abs(left.x - right.x) > 0.5
        || Math.abs(left.y - right.y) > 0.5
        || Math.abs(left.width - right.width) > 0.5
        || Math.abs(left.height - right.height) > 0.5
      ),
    );
  }
  if (next.presentation === "retained-affine") {
    const left = previous.wrapper;
    const right = next.wrapper;
    return Boolean(
      left
      && right
      && (
        Math.abs(left.x - right.x) > 0.5
        || Math.abs(left.y - right.y) > 0.5
        || Math.abs(left.scaleX - right.scaleX) > 0.005
        || Math.abs(left.scaleY - right.scaleY) > 0.005
        || Math.abs(left.rotation - right.rotation) > 0.1
      ),
    );
  }
  return false;
}

export function singleDrawLivePixelsTrackProxy(
  source: SingleDrawLiveTransformState,
  next: SingleDrawLiveTransformState,
): boolean {
  if (!source.proxyBounds || !source.draftBounds || !next.proxyBounds || !next.draftBounds) {
    return false;
  }
  const proxyWidthRatio = next.proxyBounds.width / source.proxyBounds.width;
  const pixelWidthRatio = next.draftBounds.width / source.draftBounds.width;
  const proxyHeightRatio = next.proxyBounds.height / source.proxyBounds.height;
  const pixelHeightRatio = next.draftBounds.height / source.draftBounds.height;
  const proxyDeltaX = (next.proxyBounds.x - source.proxyBounds.x) / source.proxyBounds.width;
  const pixelDeltaX = (next.draftBounds.x - source.draftBounds.x) / source.draftBounds.width;
  const proxyDeltaY = (next.proxyBounds.y - source.proxyBounds.y) / source.proxyBounds.height;
  const pixelDeltaY = (next.draftBounds.y - source.draftBounds.y) / source.draftBounds.height;
  // The exact renderer scales centerline X by the proxy ratio and stroke width by the geometric
  // mean, so their raster AABBs are close but not identical under this non-uniform gesture. All
  // four bbox axes still have to track; matching width alone can hide a stalled/misplaced raster.
  return Number.isFinite(proxyWidthRatio)
    && Number.isFinite(pixelWidthRatio)
    && Number.isFinite(proxyHeightRatio)
    && Number.isFinite(pixelHeightRatio)
    && Number.isFinite(proxyDeltaX)
    && Number.isFinite(pixelDeltaX)
    && Number.isFinite(proxyDeltaY)
    && Number.isFinite(pixelDeltaY)
    && Math.abs(proxyWidthRatio - pixelWidthRatio) <= 0.12
    && Math.abs(proxyHeightRatio - pixelHeightRatio) <= 0.18
    && Math.abs(proxyDeltaX - pixelDeltaX) <= 0.18
    && Math.abs(proxyDeltaY - pixelDeltaY) <= 0.18;
}
