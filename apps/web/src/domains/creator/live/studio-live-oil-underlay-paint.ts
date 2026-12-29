import { studioOilDeviceBounds, studioOilReadbackPlan } from "../brush/studio-oil-readback-plan";
import { paintStudioOilRibbonCarrier } from "../brush/studio-oil-ribbon-carrier";
import type { StudioOilRibbonPaintInput } from "../brush/studio-oil-ribbon-carrier-types";
import type { StudioLiveInkSurface } from "./studio-live-ink-overlay";
import { intersectStudioLiveOilOutput, studioLiveOilOutputBounds } from "./studio-live-oil-output-bounds";
import { releaseStudioLiveOverlayCanvas } from "./studio-live-overlay-canvas-cleanup";
import { StudioLiveOilSnapshotTiles, toNativeImageData } from "./studio-live-oil-snapshot-tiles";

export { studioOilSourceOverContribution } from "./studio-live-oil-snapshot-tiles";

export interface StudioLiveOilUnderlay {
  readonly canvas: HTMLCanvasElement;
  readonly left: number;
  readonly top: number;
  readonly pixelRatio: number;
}

/** 현재 획의 바닥만 보유한다. 문서·pending 순서는 캡처 때 고정하며 재생 때 갱신한다. */
export class StudioLiveOilUnderlayPainter {
  private provider: ((surface: StudioLiveInkSurface) => StudioLiveOilUnderlay | null) | null = null;

  setProvider(provider: ((surface: StudioLiveInkSurface) => StudioLiveOilUnderlay | null) | null): void {
    this.provider = provider;
    this.reset();
  }
  private snapshot: HTMLCanvasElement | null = null;
  private strokeId: string | null = null;
  private snapshotTiles: StudioLiveOilSnapshotTiles | null = null;
  private scratch: HTMLCanvasElement | null = null;
  private wetBuffer: Uint8ClampedArray<ArrayBuffer> | null = null;

  reset(): void {
    releaseStudioLiveOverlayCanvas(this.snapshot);
    releaseStudioLiveOverlayCanvas(this.scratch);
    this.snapshot = null;
    this.snapshotTiles = null;
    this.scratch = null;
    this.wetBuffer = null;
    this.strokeId = null;
  }

  paint(
    target: CanvasRenderingContext2D,
    input: StudioOilRibbonPaintInput & { readonly paddingRadiusPx: number },
    strokeId: string,
    surface: StudioLiveInkSurface,
    settled: HTMLCanvasElement | null,
    active: boolean,
  ): boolean {
    if (!this.provider) return false;
    const width = target.canvas.width;
    const height = target.canvas.height;
    const dpr = width / surface.width;
    if (!active || this.strokeId !== strokeId || !this.snapshot
      || this.snapshot.width !== width || this.snapshot.height !== height) {
      const source = this.provider(surface);
      if (!source || !Number.isFinite(source.pixelRatio) || source.pixelRatio <= 0) {
        throw new Error("유화 정본 바닥 표면이 없어요.");
      }
      this.snapshotTiles = null;
      const snapshot = this.snapshot ?? document.createElement("canvas");
      if (snapshot.width !== width) snapshot.width = width;
      if (snapshot.height !== height) snapshot.height = height;
      const context = snapshot.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("유화 바닥 캡처 표면을 만들 수 없어요.");
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, width, height);
      context.drawImage(source.canvas,
        (surface.left - source.left) * source.pixelRatio,
        (surface.top - source.top) * source.pixelRatio,
        surface.width * source.pixelRatio, surface.height * source.pixelRatio,
        0, 0, width, height);
      if (settled) context.drawImage(settled, 0, 0);
      // canvas 자체는 획 시작에 고정하고, CPU 픽셀은 필요한 타일만 한 번씩 읽는다.
      this.snapshotTiles = new StudioLiveOilSnapshotTiles(width, height,
        rect => context.getImageData(rect.x, rect.y, rect.width, rect.height));
      this.snapshot = snapshot;
      this.strokeId = strokeId;
    }
    const transform = target.getTransform();
    const scale = Math.max(Math.abs(transform.a), Math.abs(transform.d));
    const padding = Math.ceil(Math.max(input.radiusPx, input.paddingRadiusPx)
      * Math.max(1, surface.documentScale * dpr) * 4 + 8) / scale;
    const rect = studioOilDeviceBounds(input.points, padding, transform, width, height);
    if (!rect) return true;
    const { x, y, width: w, height: h } = rect;
    const scratch = this.scratch ?? document.createElement("canvas");
    if (scratch.width !== width) scratch.width = width;
    if (scratch.height !== height) scratch.height = height;
    this.scratch = scratch;
    const context = scratch.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("유화 혼색 표면을 만들 수 없어요.");
    const tiles = this.snapshotTiles;
    if (!tiles) throw new Error("유화 바닥 스냅샷 타일이 없어요.");

    // Wet pickup carries pigment between stations and native ImageData writes ignore clip.
    // Reconstruct the ordered stroke once against the immutable underlay. Cropping is safe
    // only for the finished contribution; never exchange a wet prefix for a dirty suffix.
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(x, y, w, h);
    const hasOverlayLanes = input.carrier.bristleLanes.length > 0
      || (input.carrier.impastoReliefLanes?.length ?? 0) > 0;
    const needsSnapshotOnScratch = hasOverlayLanes
      || !active
      || !input.carrier.body
      || input.points.length === 0
      || input.skipDestinationReadback === true;
    if (needsSnapshotOnScratch) {
      context.drawImage(this.snapshot, x, y, w, h, x, y, w, h);
    }
    const canClip = typeof context.beginPath === "function"
      && typeof context.rect === "function" && typeof context.clip === "function";
    let outputRect = rect;
    let directWetOutput: { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number; x: number; y: number } | null = null;
    let useRealContext = false;
    const readbackFacade = {
      canvas: context.canvas,
      getTransform: () => context.getTransform(),
      // 스냅샷 타일 캐시에서 읽어 scratch Canvas2D의 동기 getImageData 왕복을 없앤다.
      getImageData: (rx: number, ry: number, rw: number, rh: number) => {
        const byteLength = rw * rh * 4;
        if (!this.wetBuffer || this.wetBuffer.length < byteLength) {
          this.wetBuffer = new Uint8ClampedArray(byteLength);
        }
        const slice = this.wetBuffer.subarray(0, byteLength);
        return tiles.readRegion({ x: rx, y: ry, width: rw, height: rh }, slice);
      },
      putImageData: (image: { data: Uint8ClampedArray; width: number; height: number }, dx: number, dy: number) => {
        // 젖은 혼색 쓰기 직후부터는 원본 Canvas2D를 노출해 Path2D 캐시를 유지한다.
        useRealContext = true;
        if (!hasOverlayLanes && active && dx >= x && dy >= y
          && dx + image.width <= x + w && dy + image.height <= y + h
          && image.data.buffer instanceof ArrayBuffer) {
          directWetOutput = {
            data: image.data as Uint8ClampedArray<ArrayBuffer>,
            width: image.width, height: image.height, x: dx, y: dy,
          };
          return;
        }
        context.putImageData(toNativeImageData(image), dx, dy);
      },
    };
    const hadOwnContext = Object.prototype.hasOwnProperty.call(context, "_context");
    const previousContextDescriptor = hadOwnContext ? Object.getOwnPropertyDescriptor(context, "_context") : undefined;
    Object.defineProperty(context, "_context", {
      configurable: true,
      enumerable: false,
      get: () => (useRealContext ? context : readbackFacade),
    });
    context.save();
    try {
      if (canClip) {
        context.beginPath();
        context.rect(x, y, w, h);
        context.clip();
      }
      context.setTransform(transform);
      // Crop only the finished contribution and preserve all bristle and relief extents.
      const wet = active && canClip && target.getContextAttributes?.().alpha !== false
        ? studioOilReadbackPlan(context, input) : null;
      const output = wet && studioLiveOilOutputBounds(input, wet.rect, transform);
      const receipt = paintStudioOilRibbonCarrier(context, input);
      if (output && receipt.usedLiveDestination) outputRect = intersectStudioLiveOilOutput(rect, output);
    } finally {
      context.restore();
      if (hadOwnContext && previousContextDescriptor) {
        Object.defineProperty(context, "_context", previousContextDescriptor);
      } else {
        delete (context as { _context?: unknown })._context;
      }
    }
    if (directWetOutput !== null) {
      const wetOut = directWetOutput as { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number; x: number; y: number };
      const wetRect = { x: wetOut.x, y: wetOut.y, width: wetOut.width, height: wetOut.height };
      const image = { data: wetOut.data, width: wetOut.width, height: wetOut.height };
      tiles.contribute(image, wetRect);
      target.putImageData(toNativeImageData(image), wetRect.x, wetRect.y);
      return true;
    }
    if (!needsSnapshotOnScratch) {
      // source-over 본체만 그린 폴백 경로는 스냅샷을 뒤쪽에 합성해 동일 결과를 보존한다.
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalCompositeOperation = "destination-over";
      context.globalAlpha = 1;
      context.drawImage(this.snapshot, x, y, w, h, x, y, w, h);
      context.restore();
    }
    if (outputRect.width <= 0 || outputRect.height <= 0) return true;
    const after = context.getImageData(outputRect.x, outputRect.y, outputRect.width, outputRect.height);
    tiles.contribute(after, outputRect);
    if (active) {
      target.putImageData(toNativeImageData(after), outputRect.x, outputRect.y);
    } else {
      context.putImageData(toNativeImageData(after), outputRect.x, outputRect.y);
      target.save();
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.globalCompositeOperation = "source-over";
      target.globalAlpha = 1;
      target.drawImage(scratch, x, y, w, h, x, y, w, h);
      target.restore();
    }
    return true;
  }
}
