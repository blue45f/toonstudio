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

const STUDIO_LIVE_OIL_DIRTY_TILE_SIZE = 256;

/** 현재 획의 바닥만 보유한다. 문서·pending 순서는 캡처 때 고정하며 재생 때 갱신한다. */
export class StudioLiveOilUnderlayPainter {
  private provider: ((surface: StudioLiveInkSurface) => StudioLiveOilUnderlay | null) | null = null;

  hasProvider(): boolean {
    return this.provider !== null;
  }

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
    dirtyPoints?: readonly { readonly x: number; readonly y: number }[],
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
    const rect = studioOilDeviceBounds(dirtyPoints ?? input.points, padding, transform, width, height);
    if (!rect) return true;
    const { x, y, width: w, height: h } = rect;
    const scratch = this.scratch ?? document.createElement("canvas");
    if (scratch.width !== width) scratch.width = width;
    if (scratch.height !== height) scratch.height = height;
    this.scratch = scratch;
    const context = scratch.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("유화 혼색 표면을 만들 수 없어요.");
    if (!this.snapshotTiles) throw new Error("유화 바닥 스냅샷 타일이 없어요.");

    const tileSize = STUDIO_LIVE_OIL_DIRTY_TILE_SIZE;
    const minTileX = Math.floor(x / tileSize);
    const maxTileX = Math.floor((x + w - 1) / tileSize);
    const minTileY = Math.floor(y / tileSize);
    const maxTileY = Math.floor((y + h - 1) / tileSize);
    const tilePaintInput = dirtyPoints && dirtyPoints.length > 0
      ? { ...input, points: dirtyPoints }
      : input;
    const canClip = typeof context.beginPath === "function"
      && typeof context.rect === "function" && typeof context.clip === "function";

    // 타일 내부 혼색 순서와 입력은 그대로 두고, 출력 readback만 줄인다.
    // putImageData는 clip을 무시하므로 안료 운반에 쓰는 내부 사각형을 줄이면 안 된다.
    context.setTransform(transform);
    // 활성 오버레이는 alpha:true로 만든다. 속성 조회가 없는 WebKit도 기본 alpha는 true다.
    const wet = active && canClip && target.getContextAttributes?.().alpha !== false
      ? studioOilReadbackPlan(context, tilePaintInput) : null;
    const output = wet && studioLiveOilOutputBounds(tilePaintInput, wet.rect, transform);
    for (let tileY = minTileY; tileY <= maxTileY; tileY += 1) {
      const ty = Math.max(y, tileY * tileSize);
      const th = Math.min(y + h, (tileY + 1) * tileSize) - ty;
      if (th <= 0) continue;
      for (let tileX = minTileX; tileX <= maxTileX; tileX += 1) {
        const tx = Math.max(x, tileX * tileSize);
        const tw = Math.min(x + w, (tileX + 1) * tileSize) - tx;
        if (tw <= 0) continue;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(tx, ty, tw, th);
        context.drawImage(this.snapshot, tx, ty, tw, th, tx, ty, tw, th);
        context.save();
        if (canClip) {
          context.beginPath();
          context.rect(tx, ty, tw, th);
          context.clip();
        }
        context.setTransform(transform);
        const receipt = paintStudioOilRibbonCarrier(Object.assign(context, { _context: context }), tilePaintInput);
        context.restore();
        let tileRect = { x: tx, y: ty, width: tw, height: th };
        if (output && receipt.usedLiveDestination) {
          tileRect = intersectStudioLiveOilOutput(tileRect, output);
          if (tileRect.width < tw || tileRect.height < th) {
            // 새 획 밖에 남아 있을 수 있는 이전 미리보기도 기존과 같이 지운다.
            target.save();
            target.setTransform(1, 0, 0, 1, 0, 0);
            target.clearRect(tx, ty, tw, th);
            target.restore();
          }
          if (tileRect.width <= 0 || tileRect.height <= 0) continue;
        }
        const after = context.getImageData(tileRect.x, tileRect.y, tileRect.width, tileRect.height);
        this.snapshotTiles.contribute(after, tileRect);
        if (active) {
          target.putImageData(after, tileRect.x, tileRect.y);
        } else {
          context.putImageData(after, tx, ty);
          target.save();
          target.setTransform(1, 0, 0, 1, 0, 0);
          target.globalCompositeOperation = "source-over";
          target.globalAlpha = 1;
          target.drawImage(scratch, tx, ty, tw, th, tx, ty, tw, th);
          target.restore();
        }
      }
    }
    return true;
  }
}
