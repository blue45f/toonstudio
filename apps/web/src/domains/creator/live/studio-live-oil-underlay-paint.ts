import { studioOilDeviceBounds, studioOilReadbackPlan } from "../brush/studio-oil-readback-plan";
import { paintStudioOilRibbonCarrier } from "../brush/studio-oil-ribbon-carrier";
import type { StudioOilRibbonPaintInput } from "../brush/studio-oil-ribbon-carrier-types";
import type { StudioLiveInkSurface } from "./studio-live-ink-overlay";
import { intersectStudioLiveOilOutput, studioLiveOilOutputBounds } from "./studio-live-oil-output-bounds";
import { releaseStudioLiveOverlayCanvas } from "./studio-live-overlay-canvas-cleanup";
import { StudioLiveOilSnapshotTiles } from "./studio-live-oil-snapshot-tiles";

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

  reset(): void {
    releaseStudioLiveOverlayCanvas(this.snapshot);
    releaseStudioLiveOverlayCanvas(this.scratch);
    this.snapshot = null;
    this.snapshotTiles = null;
    this.scratch = null;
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
      releaseStudioLiveOverlayCanvas(this.snapshot);
      this.snapshotTiles = null;
      const snapshot = document.createElement("canvas");
      snapshot.width = width;
      snapshot.height = height;
      const context = snapshot.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("유화 바닥 캡처 표면을 만들 수 없어요.");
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
    if (!this.snapshotTiles) throw new Error("유화 바닥 스냅샷 타일이 없어요.");

    // Wet pickup carries pigment between stations and native ImageData writes ignore clip.
    // Reconstruct the ordered stroke once against the immutable underlay. Cropping is safe
    // only for the finished contribution; never exchange a wet prefix for a dirty suffix.
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(x, y, w, h);
    context.drawImage(this.snapshot, x, y, w, h, x, y, w, h);
    const canClip = typeof context.beginPath === "function"
      && typeof context.rect === "function" && typeof context.clip === "function";
    let outputRect = rect;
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
      const receipt = paintStudioOilRibbonCarrier(Object.assign(context, { _context: context }), input);
      if (output && receipt.usedLiveDestination) outputRect = intersectStudioLiveOilOutput(rect, output);
    } finally {
      context.restore();
    }
    if (outputRect.width <= 0 || outputRect.height <= 0) return true;
    const after = context.getImageData(outputRect.x, outputRect.y, outputRect.width, outputRect.height);
    this.snapshotTiles.contribute(after, outputRect);
    if (active) {
      target.putImageData(after, outputRect.x, outputRect.y);
    } else {
      context.putImageData(after, x, y);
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
