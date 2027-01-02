import {
  isValidStudioGpuStroke,
  STUDIO_GPU_MAX_DABS,
} from "../studio-webgpu-dab-planner";
import {
  planStudioGpuDabsInRectWithMedia,
  planStudioGpuStrokeExtensionInRectWithMedia,
} from "../studio-webgpu-media-dab-plan";
import type { StudioGpuStroke } from "../studio-webgpu-stroke";
import {
  packStudioGpuTileDabs,
  planStudioGpuTilePresentation,
  planStudioGpuVisibleTileFrame,
  resolveStudioGpuTileTasks,
  STUDIO_GPU_PRESENTATION_VERTEX_FLOATS,
} from "../studio-webgpu-tile-compositor";
import {
  createStudioGpuTileTextureFactory,
  StudioGpuTileRuntime,
  type StudioGpuTileFrameToken,
} from "../studio-webgpu-tile-runtime";
import {
  clamp,
  DEFAULT_MAX_TEXTURE_DIMENSION,
  STUDIO_GPU_MAX_TILE_RESOLUTION_SCALE,
  STUDIO_GPU_MIN_TILE_RESOLUTION_SCALE,
  STUDIO_GPU_TILE_TEXTURE_FORMAT,
  type NormalizedStudioGpuViewport,
  type StudioGpuFrameSnapshot,
  type StudioGpuPendingRenderRequest,
} from "./engine-contracts";
import type {
  StudioGpuBufferAndBindingCache,
  StudioGpuPipelineResources,
} from "./pipeline-resources";
import type { StudioGpuReadbackSnapshotPool } from "./readback-snapshot-pool";

export interface StudioGpuTileRenderHost {
  readonly isDisposed: () => boolean;
  readonly getBackend: () => "webgpu" | "canvas2d";
  readonly getResources: () => StudioGpuPipelineResources | null;
  readonly getViewport: () => NormalizedStudioGpuViewport;
  readonly getCanvas: () => HTMLCanvasElement;
  readonly getFrameGeneration: () => number;
  readonly getLastRequestId: () => string;
  readonly shouldRetainReadbackSnapshot: () => boolean;
  readonly onMarkUnavailable: () => void;
  readonly onCommitTileFrame: (
    strokes: readonly StudioGpuStroke[],
    requestId: string,
    submittedDabCount: number,
    snapshot: StudioGpuFrameSnapshot | null
  ) => void;
  readonly onDrainPending: () => void;
}

export class StudioGpuTileRenderRunner {
  private readonly host: StudioGpuTileRenderHost;
  private readonly cache: StudioGpuBufferAndBindingCache;
  private readonly snapshots: StudioGpuReadbackSnapshotPool;
  private tileRuntime: StudioGpuTileRuntime<GPUTexture> | null = null;
  private tileRuntimeDevice: GPUDevice | null = null;
  private tileRuntimeResolutionScale = 0;
  private activeTileFrame: {
    readonly runtime: StudioGpuTileRuntime<GPUTexture>;
    readonly token: StudioGpuTileFrameToken;
    readonly device: GPUDevice;
  } | null = null;
  private webGpuRenderInFlight = false;
  private webGpuRenderFlightId = 0;
  /**
   * Track completion capacity per device: a hung lost-device queue must never block a recovered
   * adapter, and weak keys must not retain retired devices.
   */
  private readonly webGpuPresentationsInFlight = new WeakMap<GPUDevice, number>();

  constructor(
    host: StudioGpuTileRenderHost,
    cache: StudioGpuBufferAndBindingCache,
    snapshots: StudioGpuReadbackSnapshotPool
  ) {
    this.host = host;
    this.cache = cache;
    this.snapshots = snapshots;
  }

  public isRenderInFlight(): boolean {
    return this.webGpuRenderInFlight;
  }

  public currentPresentationsInFlight(): number {
    const device = this.host.getResources()?.device;
    return device ? this.webGpuPresentationsInFlight.get(device) ?? 0 : 0;
  }

  private incrementPresentation(device: GPUDevice): void {
    this.webGpuPresentationsInFlight.set(
      device,
      (this.webGpuPresentationsInFlight.get(device) ?? 0) + 1
    );
  }

  private decrementPresentation(device: GPUDevice): void {
    const next = Math.max(0, (this.webGpuPresentationsInFlight.get(device) ?? 0) - 1);
    this.webGpuPresentationsInFlight.set(device, next);
    if (this.host.getResources()?.device === device) this.host.onDrainPending();
  }

  public supersedeRenderFlight(): void {
    this.webGpuRenderFlightId += 1;
    this.webGpuRenderInFlight = false;
  }

  public startRender(request: StudioGpuPendingRenderRequest): void {
    const flightId = ++this.webGpuRenderFlightId;
    this.webGpuRenderInFlight = true;
    const finish = () => {
      // A lost device may complete or reject its submitted-work promise after a recovered device
      // has already started rendering. Only the current flight owns the shared pending slot/lock.
      if (flightId !== this.webGpuRenderFlightId) return;
      this.webGpuRenderInFlight = false;
      this.host.onDrainPending();
    };
    void this.renderWebGpu(
      request.strokes,
      request.requestId,
      request.frameGeneration
    ).then(finish, finish);
  }

  private requiredTileResolutionScale(): number {
    const viewport = this.host.getViewport();
    const horizontal = viewport.cssWidth * viewport.dpr
      / viewport.logicalWidth * viewport.scaleX;
    const vertical = viewport.cssHeight * viewport.dpr
      / viewport.logicalHeight * viewport.scaleY;
    return Math.max(horizontal, vertical);
  }

  private tileResolutionScale(): number {
    const viewport = this.host.getViewport();
    const canvas = this.host.getCanvas();
    const horizontal = canvas.width / viewport.logicalWidth * viewport.scaleX;
    const vertical = canvas.height / viewport.logicalHeight * viewport.scaleY;
    // The presentation sampler is bilinear without mip levels, so any raster density above the
    // presented density undersamples on zoom-out and shimmers. Following the exact presentation
    // scale keeps sampling ~1:1 (and shrinks tile textures); visible-tile count is scale-free, so
    // the existing tile budget still bounds the work. See STUDIO_GPU_MIN_TILE_RESOLUTION_SCALE.
    return clamp(
      Math.max(horizontal, vertical),
      STUDIO_GPU_MIN_TILE_RESOLUTION_SCALE,
      STUDIO_GPU_MAX_TILE_RESOLUTION_SCALE
    );
  }

  private ensureTileRuntime(device: GPUDevice): StudioGpuTileRuntime<GPUTexture> {
    const resolutionScale = this.tileResolutionScale();
    if (
      this.tileRuntime
      && this.tileRuntimeDevice === device
      && Object.is(this.tileRuntimeResolutionScale, resolutionScale)
    ) {
      return this.tileRuntime;
    }
    this.destroyTileRuntime();
    this.tileRuntime = new StudioGpuTileRuntime({
      resourceFactory: createStudioGpuTileTextureFactory(device, {
        format: STUDIO_GPU_TILE_TEXTURE_FORMAT,
      }),
      resolutionScale,
      maxTextureDimension2D: Math.max(
        1,
        Number(device.limits.maxTextureDimension2D ?? DEFAULT_MAX_TEXTURE_DIMENSION)
      ),
    });
    this.tileRuntimeDevice = device;
    this.tileRuntimeResolutionScale = resolutionScale;
    return this.tileRuntime;
  }

  public cancelActiveTileFrame(): void {
    const active = this.activeTileFrame;
    this.activeTileFrame = null;
    if (active) active.runtime.abortFrame(active.token);
  }

  public destroyTileRuntime(): void {
    this.cancelActiveTileFrame();
    this.tileRuntime?.dispose();
    this.tileRuntime = null;
    this.tileRuntimeDevice = null;
    this.tileRuntimeResolutionScale = 0;
    this.cache.clearBindGroups();
  }

  private submittedWork(device: GPUDevice): Promise<void> {
    return typeof device.queue.onSubmittedWorkDone === "function"
      ? device.queue.onSubmittedWorkDone()
      : Promise.resolve();
  }

  private isCurrentWebGpuFrame(
    device: GPUDevice,
    runtime: StudioGpuTileRuntime<GPUTexture>,
    token: StudioGpuTileFrameToken,
    requestId: string,
    frameGeneration: number,
    requireActiveToken = true
  ): boolean {
    return this.isUsableWebGpuFrame(device, runtime, token, requireActiveToken)
      && frameGeneration === this.host.getFrameGeneration()
      && requestId === this.host.getLastRequestId();
  }

  private isUsableWebGpuFrame(
    device: GPUDevice,
    runtime: StudioGpuTileRuntime<GPUTexture>,
    token: StudioGpuTileFrameToken,
    requireActiveToken = true
  ): boolean {
    return !this.host.isDisposed()
      && this.host.getResources()?.device === device
      && this.tileRuntime === runtime
      && (!requireActiveToken || this.activeTileFrame?.token === token)
      && this.host.getBackend() === "webgpu";
  }

  private async renderWebGpu(
    strokes: readonly StudioGpuStroke[],
    requestId: string,
    frameGeneration: number
  ): Promise<void> {
    const resources = this.host.getResources();
    if (!resources) return;
    const {
      device,
      context,
      normalPipeline,
      erasePipeline,
      presentationPipeline,
      presentationSampler,
      presentationBindGroupLayout,
      format,
    } = resources;
    const viewport = this.host.getViewport();
    const canvas = this.host.getCanvas();
    let runtime: StudioGpuTileRuntime<GPUTexture> | null = null;
    let token: StudioGpuTileFrameToken | null = null;
    let presentationSnapshot: StudioGpuFrameSnapshot | null = null;
    try {
      // A capped tile enlarged beyond its native physical density is visibly softer than Konva.
      // Do not bless that degraded surface: the invalidation already makes the authoritative
      // preview visible, and a later resize below the cap can request a fresh GPU handoff.
      if (this.requiredTileResolutionScale() > STUDIO_GPU_MAX_TILE_RESOLUTION_SCALE) return;
      // Tile bounds intentionally omit non-painting entries. Validate the source operations first
      // so a malformed/empty stroke cannot disappear from every tile and receive a complete blank
      // frame receipt that would hide the authoritative Konva preview.
      if (!strokes.every(isValidStudioGpuStroke)) {
        throw new Error("Studio WebGPU frame contains an invalid stroke");
      }
      const tileFrame = planStudioGpuVisibleTileFrame(strokes, viewport);
      runtime = this.ensureTileRuntime(device);
      const preparation = runtime.prepareFrame(tileFrame);
      if (preparation.status !== "prepared") {
        throw new Error(`Studio WebGPU tile frame rejected: ${preparation.reason}`);
      }
      token = preparation.token;
      this.activeTileFrame = { runtime, token, device };

      const resolved = resolveStudioGpuTileTasks(
        preparation.tasks,
        strokes,
        planStudioGpuDabsInRectWithMedia,
        STUDIO_GPU_MAX_DABS,
        planStudioGpuStrokeExtensionInRectWithMedia
      );
      if (!resolved) throw new Error("Studio WebGPU tile operation resolution failed");
      const packed = packStudioGpuTileDabs(
        resolved,
        this.cache.getInstanceStagingScratch() ?? undefined
      );
      this.cache.retainInstanceStagingScratch(packed);
      const instanceBuffer = this.cache.ensureInstanceBuffer(device, resolved.dabCount);
      if (instanceBuffer && packed.byteLength > 0) {
        device.queue.writeBuffer(
          instanceBuffer,
          0,
          packed.buffer,
          packed.byteOffset,
          packed.byteLength
        );
      }

      if (preparation.tasks.length > 0) {
        const encoder = device.createCommandEncoder({ label: "Studio retained tile render frame" });
        for (const resolvedTask of resolved.tasks) {
          const pass = encoder.beginRenderPass({
            label: `Studio retained tile ${resolvedTask.task.tile.id}`,
            colorAttachments: [{
              view: resolvedTask.task.resource.createView(),
              clearValue: { r: 0, g: 0, b: 0, a: 0 },
              loadOp: resolvedTask.task.mode === "append" ? "load" : "clear",
              storeOp: "store",
            }],
          });
          if (instanceBuffer) {
            pass.setVertexBuffer(0, instanceBuffer);
            for (const batch of resolvedTask.plan.batches) {
              pass.setPipeline(batch.composite === "erase" ? erasePipeline : normalPipeline);
              pass.draw(
                6,
                batch.instanceCount,
                0,
                resolvedTask.firstInstance + batch.firstInstance
              );
            }
          }
          pass.end();
        }
        device.queue.submit([encoder.finish()]);
      }

      // WebGPU guarantees queue submission order. Committing the CPU-side tile revision after the
      // render submission is accepted lets the following presentation submission sample those
      // textures without an intermediate `onSubmittedWorkDone()` round-trip. The single fence after
      // presentation still gates the frame receipt; device loss destroys this runtime generation.
      if (!this.isUsableWebGpuFrame(device, runtime, token)) {
        runtime.abortFrame(token);
        return;
      }
      const compositeFrame = runtime.completeFrame(token);
      if (!compositeFrame) throw new Error("Studio WebGPU tile frame completion failed");
      if (!this.isCurrentWebGpuFrame(device, runtime, token, requestId, frameGeneration)) {
        // A newer pointer request arrived while this submitted prefix was running. The texture is
        // fully written and therefore a safe retained base, but its pixels must never be presented
        // or authorized. Commit/release it, then the one-slot pending queue renders only the latest
        // suffix over that exact state.
        runtime.releaseFrame(token);
        if (this.activeTileFrame?.token === token) this.activeTileFrame = null;
        return;
      }
      const presentation = planStudioGpuTilePresentation(compositeFrame, viewport, canvas);
      const presentationBuffer = this.cache.ensurePresentationBuffer(
        device,
        presentation.vertices.length / STUDIO_GPU_PRESENTATION_VERTEX_FLOATS
      );
      if (presentationBuffer && presentation.vertices.byteLength > 0) {
        device.queue.writeBuffer(
          presentationBuffer,
          0,
          presentation.vertices.buffer,
          presentation.vertices.byteOffset,
          presentation.vertices.byteLength
        );
      }

      const encoder = device.createCommandEncoder({ label: "Studio retained tile presentation" });
      const presentationTexture = context.getCurrentTexture();
      presentationSnapshot = this.host.shouldRetainReadbackSnapshot()
        ? this.snapshots.acquireFrameSnapshot(device, format, canvas.width, canvas.height)
        : null;
      const pass = encoder.beginRenderPass({
        label: "Studio retained tile presentation",
        colorAttachments: [{
          view: presentationTexture.createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: "clear",
          storeOp: "store",
        }],
      });
      if (presentationBuffer && presentation.draws.length > 0) {
        const bundleDraws = presentation.draws.map((draw) => {
          const bindGroup = this.cache.presentationBindGroupFor(
            device,
            presentationSampler,
            presentationBindGroupLayout,
            draw.resource,
            draw.tileId
          );
          if (!bindGroup) throw new Error("Studio WebGPU tile presentation binding unavailable");
          return {
            bindGroup,
            texture: draw.resource,
            firstVertex: draw.firstVertex,
            vertexCount: draw.vertexCount,
          };
        });
        this.cache.encodePresentationPass({
          pass,
          device,
          pipeline: presentationPipeline,
          format,
          vertexBuffer: presentationBuffer,
          draws: bundleDraws,
          bundleLabel: "Studio retained tile presentation bundle",
        });
      }
      pass.end();
      if (presentationSnapshot) {
        encoder.copyTextureToTexture(
          { texture: presentationTexture },
          { texture: presentationSnapshot.texture },
          {
            width: presentationSnapshot.width,
            height: presentationSnapshot.height,
            depthOrArrayLayers: 1,
          }
        );
      }
      device.queue.submit([encoder.finish()]);
      const completion = this.submittedWork(device);
      const released = runtime.releaseFrame(token);
      if (this.activeTileFrame?.token === token) this.activeTileFrame = null;
      if (!released) throw new Error("Studio WebGPU tile frame release failed");

      // The queue owns immutable copies of both staging buffers at this point and submissions are
      // strictly ordered. Release the CPU tile pin immediately, then let one newer pointer frame
      // overlap this fence. Authority is still published only after `completion` resolves.
      const submittedSnapshot = presentationSnapshot;
      presentationSnapshot = null;
      this.incrementPresentation(device);
      void this.settleSubmittedWebGpuFrame({
        completion,
        device,
        runtime,
        token,
        strokes,
        requestId,
        frameGeneration,
        submittedDabCount: resolved.dabCount,
        snapshot: submittedSnapshot,
      });
    } catch {
      if (runtime && token) runtime.abortFrame(token);
      if (this.activeTileFrame?.token === token) this.activeTileFrame = null;
      // Validation/context errors do not always resolve `device.lost`. Revoke this selected
      // provider's presentation; never continue the same operation through Canvas2D.
      if (
        !this.host.isDisposed()
        && frameGeneration === this.host.getFrameGeneration()
        && requestId === this.host.getLastRequestId()
        && this.host.getResources()?.device === device
        && this.host.getBackend() === "webgpu"
      ) {
        this.host.onMarkUnavailable();
      }
    } finally {
      if (presentationSnapshot) this.snapshots.retireFrameSnapshot(presentationSnapshot);
    }
  }

  private async settleSubmittedWebGpuFrame(input: {
    readonly completion: Promise<void>;
    readonly device: GPUDevice;
    readonly runtime: StudioGpuTileRuntime<GPUTexture>;
    readonly token: StudioGpuTileFrameToken;
    readonly strokes: readonly StudioGpuStroke[];
    readonly requestId: string;
    readonly frameGeneration: number;
    readonly submittedDabCount: number;
    readonly snapshot: StudioGpuFrameSnapshot | null;
  }): Promise<void> {
    let snapshotHandled = false;
    try {
      await input.completion;
      if (!this.isCurrentWebGpuFrame(
        input.device,
        input.runtime,
        input.token,
        input.requestId,
        input.frameGeneration,
        false
      )) {
        return;
      }
      this.host.onCommitTileFrame(
        input.strokes,
        input.requestId,
        input.submittedDabCount,
        input.snapshot
      );
      snapshotHandled = input.snapshot !== null;
    } catch {
      // A rejected completion fence has the same fail-closed policy as a synchronous
      // validation/context failure, but only while this exact request and device still own output.
      if (
        !this.host.isDisposed()
        && input.frameGeneration === this.host.getFrameGeneration()
        && input.requestId === this.host.getLastRequestId()
        && this.host.getResources()?.device === input.device
        && this.host.getBackend() === "webgpu"
      ) {
        this.host.onMarkUnavailable();
      }
    } finally {
      if (input.snapshot && !snapshotHandled) this.snapshots.retireFrameSnapshot(input.snapshot);
      this.decrementPresentation(input.device);
    }
  }
}
