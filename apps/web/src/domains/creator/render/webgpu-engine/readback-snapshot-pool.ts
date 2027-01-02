import type {
  StudioGpuFrameReadbackRequest,
  StudioGpuFrameReadbackResult,
  StudioGpuFrameReceipt,
} from "../studio-webgpu-frame-contract";
import { safeDestroyGpuTexture } from "../studio-webgpu-presentation-cache";
import {
  copyStudioGpuReadbackRows,
  planStudioGpuReadbackLayout,
  type StudioGpuReadbackArea,
  type StudioGpuReadbackFailureReason,
  type StudioGpuReadbackLayout,
} from "../studio-webgpu-readback";
import {
  readbackBufferUsage,
  readbackTextureUsage,
  STUDIO_GPU_MAX_CONCURRENT_READBACKS,
  STUDIO_GPU_MAX_READBACK_SNAPSHOT_BYTES,
  STUDIO_GPU_MAX_READBACK_SNAPSHOT_PIXELS,
  STUDIO_GPU_MAX_READBACK_SNAPSHOTS,
  STUDIO_GPU_READBACK_SNAPSHOT_POOL_SIZE,
  type NormalizedStudioGpuViewport,
  type StudioGpuAuthorityFrame,
  type StudioGpuFrameSnapshot,
} from "./engine-contracts";
import {
  readbackSnapshotByteLength,
  readbackTextureFormat,
  sameStudioGpuFrameReceipt,
  snapshotStudioGpuReadbackArea,
} from "./frame-receipt";

export interface StudioGpuReadbackHost {
  readonly isDisposed: () => boolean;
  readonly isSuspended: () => boolean;
  readonly getDevice: () => GPUDevice | null;
  readonly getFormat: () => GPUTextureFormat | null;
  readonly getCanvasSize: () => { readonly width: number; readonly height: number };
  readonly getCanvas2dCanvas: () => HTMLCanvasElement;
  readonly getCanvas2dContext: () => CanvasRenderingContext2D | null;
  readonly getFrameGeneration: () => number;
  readonly getLastRequestId: () => string;
  readonly getBackend: () => "webgpu" | "canvas2d";
  readonly isBackendAvailable: () => boolean;
  readonly isPresentationAvailable: () => boolean;
  readonly getViewport: () => NormalizedStudioGpuViewport;
}

export class StudioGpuReadbackSnapshotPool {
  private readonly host: StudioGpuReadbackHost;
  private authorityFrame: StudioGpuAuthorityFrame | null = null;
  private readonly readbackSnapshotPool: StudioGpuFrameSnapshot[] = [];
  private readonly readbackSnapshots = new Set<StudioGpuFrameSnapshot>();
  private activeWebGpuReadbacks = 0;

  constructor(host: StudioGpuReadbackHost) {
    this.host = host;
  }

  public hasAuthorityFrame(): boolean {
    return this.authorityFrame !== null;
  }

  public isAuthorityFrameCurrent(frame: StudioGpuAuthorityFrame): boolean {
    const size = this.host.getCanvasSize();
    return this.authorityFrame === frame
      && frame.generation === this.host.getFrameGeneration()
      && frame.receipt.backend === this.host.getBackend()
      && this.host.isBackendAvailable()
      && this.host.isPresentationAvailable()
      && frame.receipt.physicalWidth === size.width
      && frame.receipt.physicalHeight === size.height;
  }

  public retireFrameSnapshot(snapshot: StudioGpuFrameSnapshot | null): void {
    if (!snapshot || snapshot.retired) return;
    snapshot.retired = true;
    if (snapshot.readers === 0) this.poolFrameSnapshot(snapshot);
  }

  private releaseFrameSnapshotReader(snapshot: StudioGpuFrameSnapshot): void {
    snapshot.readers = Math.max(0, snapshot.readers - 1);
    if (snapshot.retired && snapshot.readers === 0) this.poolFrameSnapshot(snapshot);
  }

  private destroyFrameSnapshot(snapshot: StudioGpuFrameSnapshot): void {
    const pooledIndex = this.readbackSnapshotPool.indexOf(snapshot);
    if (pooledIndex >= 0) this.readbackSnapshotPool.splice(pooledIndex, 1);
    if (!this.readbackSnapshots.delete(snapshot)) return;
    safeDestroyGpuTexture(snapshot.texture);
  }

  private allocatedReadbackSnapshotBytes(): number {
    let total = 0;
    for (const snapshot of this.readbackSnapshots) total += snapshot.byteLength;
    return total;
  }

  private allocatedReadbackSnapshotPixels(): number {
    let total = 0;
    for (const snapshot of this.readbackSnapshots) total += snapshot.pixelCount;
    return total;
  }

  private isSnapshotCompatible(
    snapshot: StudioGpuFrameSnapshot,
    device: GPUDevice | null,
    format: GPUTextureFormat | null,
    width: number,
    height: number
  ): boolean {
    const expectedByteLength = readbackSnapshotByteLength(width, height);
    return expectedByteLength !== null
      && readbackTextureFormat(format) !== null
      && snapshot.device === device
      && snapshot.format === format
      && snapshot.width === width
      && snapshot.height === height
      && snapshot.pixelCount === width * height
      && snapshot.byteLength === expectedByteLength
      && snapshot.readers === 0;
  }

  public evictIncompatibleReadbackSnapshots(
    device: GPUDevice | null,
    format: GPUTextureFormat | null,
    width: number,
    height: number
  ): void {
    for (const snapshot of [...this.readbackSnapshotPool]) {
      if (!this.isSnapshotCompatible(snapshot, device, format, width, height)) {
        this.destroyFrameSnapshot(snapshot);
      }
    }
  }

  private poolFrameSnapshot(snapshot: StudioGpuFrameSnapshot): void {
    if (this.readbackSnapshotPool.includes(snapshot)) return;
    const size = this.host.getCanvasSize();
    if (
      this.host.isDisposed()
      || this.host.isSuspended()
      || !this.isSnapshotCompatible(
        snapshot,
        this.host.getDevice(),
        this.host.getFormat(),
        size.width,
        size.height
      )
    ) {
      this.destroyFrameSnapshot(snapshot);
      return;
    }
    if (this.readbackSnapshotPool.length >= STUDIO_GPU_READBACK_SNAPSHOT_POOL_SIZE) {
      const evicted = this.readbackSnapshotPool.shift();
      if (evicted) this.destroyFrameSnapshot(evicted);
    }
    this.readbackSnapshotPool.push(snapshot);
  }

  public acquireFrameSnapshot(
    device: GPUDevice,
    format: GPUTextureFormat,
    width: number,
    height: number
  ): StudioGpuFrameSnapshot | null {
    const byteLength = readbackSnapshotByteLength(width, height);
    if (byteLength === null || readbackTextureFormat(format) === null) return null;
    const pixelCount = width * height;
    this.evictIncompatibleReadbackSnapshots(device, format, width, height);
    const reusableIndex = this.readbackSnapshotPool.findIndex((snapshot) => (
      this.isSnapshotCompatible(snapshot, device, format, width, height)
    ));
    if (reusableIndex >= 0) {
      const snapshot = this.readbackSnapshotPool.splice(reusableIndex, 1)[0]!;
      snapshot.retired = false;
      return snapshot;
    }
    if (
      this.readbackSnapshots.size >= STUDIO_GPU_MAX_READBACK_SNAPSHOTS
      || this.allocatedReadbackSnapshotPixels() + pixelCount
        > STUDIO_GPU_MAX_READBACK_SNAPSHOT_PIXELS
      || this.allocatedReadbackSnapshotBytes() + byteLength
        > STUDIO_GPU_MAX_READBACK_SNAPSHOT_BYTES
    ) {
      return null;
    }
    const snapshot: StudioGpuFrameSnapshot = {
      texture: device.createTexture({
        label: "Studio authoritative frame readback snapshot",
        size: { width, height, depthOrArrayLayers: 1 },
        format,
        usage: readbackTextureUsage(),
      }),
      device,
      format,
      width,
      height,
      pixelCount,
      byteLength,
      alphaMode: "premultiplied",
      readers: 0,
      retired: false,
    };
    this.readbackSnapshots.add(snapshot);
    return snapshot;
  }

  public destroyReadbackSnapshotPool(): void {
    for (const snapshot of this.readbackSnapshotPool.splice(0)) {
      this.destroyFrameSnapshot(snapshot);
    }
  }

  public destroyReadbackSnapshotsForDevice(device: GPUDevice): void {
    // An unpublished presentation snapshot lives only in renderWebGpu's async flight, so it is
    // neither the authority frame nor reusable pool state while submitted work is pending. Device
    // loss can leave that promise unresolved indefinitely; release every texture owned by the
    // lost device now so the recovered device receives the full copy-on-write snapshot budget.
    for (const snapshot of [...this.readbackSnapshots]) {
      if (snapshot.device === device) this.destroyFrameSnapshot(snapshot);
    }
  }

  public invalidateAuthorityFrame(): void {
    const previous = this.authorityFrame;
    this.authorityFrame = null;
    this.retireFrameSnapshot(previous?.snapshot ?? null);
  }

  public publishAuthorityFrame(
    receipt: StudioGpuFrameReceipt,
    snapshot: StudioGpuFrameSnapshot | null
  ): StudioGpuAuthorityFrame | null {
    const size = this.host.getCanvasSize();
    if (
      this.host.isDisposed()
      || receipt.requestId !== this.host.getLastRequestId()
      || receipt.backend !== this.host.getBackend()
      || receipt.physicalWidth !== size.width
      || receipt.physicalHeight !== size.height
    ) {
      this.retireFrameSnapshot(snapshot);
      return null;
    }
    this.invalidateAuthorityFrame();
    const frame: StudioGpuAuthorityFrame = {
      receipt,
      generation: this.host.getFrameGeneration(),
      snapshot,
    };
    this.authorityFrame = frame;
    return frame;
  }

  /**
   * Reads only a receipt-authorized immutable frame. Any render, resize, backend switch, device
   * loss, or disposal that happens before completion turns the result into a stale rejection.
   */
  public async captureFrame(
    request: StudioGpuFrameReadbackRequest
  ): Promise<StudioGpuFrameReadbackResult> {
    if (this.host.isDisposed()) return { status: "rejected", reason: "disposed" };
    if (!request || typeof request !== "object") {
      return { status: "rejected", reason: "invalid-area" };
    }
    const area = snapshotStudioGpuReadbackArea(request.area);
    if (!area) return { status: "rejected", reason: "invalid-area" };
    if (!request.receipt || typeof request.receipt !== "object") {
      return { status: "rejected", reason: "invalid-area" };
    }
    const frame = this.authorityFrame;
    if (
      !frame
      || frame.receipt !== request.receipt
      || !sameStudioGpuFrameReceipt(frame.receipt, request.receipt)
    ) {
      return { status: "rejected", reason: "stale-frame" };
    }
    const planned = planStudioGpuReadbackLayout(
      area,
      this.host.getViewport(),
      frame.receipt.physicalWidth,
      frame.receipt.physicalHeight
    );
    if (planned.status === "rejected") return planned;
    if (!this.isAuthorityFrameCurrent(frame)) {
      return { status: "rejected", reason: "stale-frame" };
    }
    return frame.receipt.backend === "webgpu"
      ? this.captureWebGpuFrame(frame, area, planned.layout)
      : this.captureCanvas2dFrame(frame, area, planned.layout);
  }

  private capturedReadback(
    frame: StudioGpuAuthorityFrame,
    area: StudioGpuReadbackArea,
    layout: StudioGpuReadbackLayout,
    pixels: Uint8ClampedArray
  ): StudioGpuFrameReadbackResult {
    if (!this.isAuthorityFrameCurrent(frame)) {
      return { status: "rejected", reason: "stale-frame" };
    }
    return {
      status: "captured",
      receipt: frame.receipt,
      area,
      pixelRect: {
        x: layout.x,
        y: layout.y,
        width: layout.width,
        height: layout.height,
      },
      width: layout.width,
      height: layout.height,
      pixels,
      format: "rgba8unorm",
      alphaMode: "unpremultiplied",
    };
  }

  private async captureCanvas2dFrame(
    frame: StudioGpuAuthorityFrame,
    area: StudioGpuReadbackArea,
    layout: StudioGpuReadbackLayout
  ): Promise<StudioGpuFrameReadbackResult> {
    const context = this.host.getCanvas2dContext();
    const canvas2dCanvas = this.host.getCanvas2dCanvas();
    if (
      !context
      || frame.snapshot !== null
      || canvas2dCanvas.width !== frame.receipt.physicalWidth
      || canvas2dCanvas.height !== frame.receipt.physicalHeight
    ) {
      return { status: "rejected", reason: "frame-unavailable" };
    }
    try {
      // getImageData snapshots synchronously. JavaScript cannot interleave a render between this
      // call and the generation check below, so no partially-mutated Canvas2D frame can escape.
      const image = context.getImageData(layout.x, layout.y, layout.width, layout.height);
      const expectedBytes = layout.width * layout.height * 4;
      if (image.data.byteLength !== expectedBytes) {
        return { status: "rejected", reason: "readback-failed" };
      }
      return this.capturedReadback(frame, area, layout, image.data);
    } catch (error) {
      const name = typeof error === "object" && error !== null && "name" in error
        ? String(error.name)
        : "";
      return {
        status: "rejected",
        reason: name === "SecurityError" ? "tainted" : "readback-failed",
      };
    }
  }

  private readbackRaceReason(
    frame: StudioGpuAuthorityFrame,
    snapshot: StudioGpuFrameSnapshot
  ): StudioGpuReadbackFailureReason {
    if (this.host.isDisposed()) return "disposed";
    if (this.host.getDevice() !== snapshot.device) return "device-lost";
    return this.isAuthorityFrameCurrent(frame) ? "readback-failed" : "stale-frame";
  }

  private async captureWebGpuFrame(
    frame: StudioGpuAuthorityFrame,
    area: StudioGpuReadbackArea,
    layout: StudioGpuReadbackLayout
  ): Promise<StudioGpuFrameReadbackResult> {
    const snapshot = frame.snapshot;
    if (!snapshot) {
      if (readbackSnapshotByteLength(
        frame.receipt.physicalWidth,
        frame.receipt.physicalHeight
      ) === null) {
        return { status: "rejected", reason: "oversize" };
      }
      if (readbackTextureFormat(this.host.getFormat()) === null) {
        return { status: "rejected", reason: "unsupported-format" };
      }
      return { status: "rejected", reason: "frame-unavailable" };
    }
    const device = snapshot.device;
    if (snapshot.retired || this.host.getDevice() !== device) {
      return { status: "rejected", reason: "frame-unavailable" };
    }
    const format = readbackTextureFormat(snapshot.format);
    if (!format) return { status: "rejected", reason: "unsupported-format" };
    if (
      snapshot.width !== frame.receipt.physicalWidth
      || snapshot.height !== frame.receipt.physicalHeight
    ) {
      return { status: "rejected", reason: "frame-unavailable" };
    }
    if (this.activeWebGpuReadbacks >= STUDIO_GPU_MAX_CONCURRENT_READBACKS) {
      return { status: "rejected", reason: "busy" };
    }
    const maximumBufferSize = Number(
      device.limits.maxBufferSize ?? 256 * 1024 * 1024
    );
    if (
      !Number.isSafeInteger(layout.byteLength)
      || !Number.isFinite(maximumBufferSize)
      || maximumBufferSize <= 0
      || layout.byteLength > maximumBufferSize
    ) {
      return { status: "rejected", reason: "oversize" };
    }

    snapshot.readers += 1;
    this.activeWebGpuReadbacks += 1;
    let buffer: GPUBuffer | null = null;
    let mapped = false;
    try {
      if (!this.isAuthorityFrameCurrent(frame)) {
        return { status: "rejected", reason: "stale-frame" };
      }
      buffer = device.createBuffer({
        label: `Studio frame readback ${frame.receipt.requestId}`,
        size: layout.byteLength,
        usage: readbackBufferUsage(),
      });
      const encoder = device.createCommandEncoder({ label: "Studio frame readback" });
      encoder.copyTextureToBuffer(
        {
          texture: snapshot.texture,
          origin: { x: layout.x, y: layout.y, z: 0 },
        },
        {
          buffer,
          offset: 0,
          bytesPerRow: layout.bytesPerRow,
          rowsPerImage: layout.height,
        },
        { width: layout.width, height: layout.height, depthOrArrayLayers: 1 }
      );
      device.queue.submit([encoder.finish()]);
      // `GPUBuffer.mapAsync(READ)` synchronizes with prior queue submissions referencing this
      // buffer, avoiding an extra `onSubmittedWorkDone()` GPU-CPU round-trip stall.
      await buffer.mapAsync(0x01, 0, layout.byteLength);
      mapped = true;
      if (!this.isAuthorityFrameCurrent(frame)) {
        return { status: "rejected", reason: this.readbackRaceReason(frame, snapshot) };
      }
      const pixels = copyStudioGpuReadbackRows(
        buffer.getMappedRange(0, layout.byteLength),
        layout,
        format,
        snapshot.alphaMode === "premultiplied"
      );
      if (!pixels) return { status: "rejected", reason: "readback-failed" };
      return this.capturedReadback(frame, area, layout, pixels);
    } catch {
      return {
        status: "rejected",
        reason: this.readbackRaceReason(frame, snapshot),
      };
    } finally {
      if (mapped && buffer) {
        try {
          buffer.unmap();
        } catch {
          // A lost device may already have invalidated the mapping.
        }
      }
      try {
        buffer?.destroy();
      } catch {
        // A failed/lost staging buffer has no remaining ownership.
      }
      this.releaseFrameSnapshotReader(snapshot);
      this.activeWebGpuReadbacks = Math.max(0, this.activeWebGpuReadbacks - 1);
    }
  }
}
