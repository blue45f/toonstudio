import { GpuReadback } from "./studio-gpu-readback";
import { rasterPipeline, type RasterKernel } from "./studio-raster-pipelines";
import { RasterSnapshots } from "./studio-raster-snapshots";

import type { RasterReply, RasterRequest, RevisionRef } from "./studio-raster-protocol";

const views = new WeakMap<GPUTexture, GPUTextureView>();
function view(texture: GPUTexture) {
  let cached = views.get(texture);
  if (!cached) {
    cached = texture.createView();
    views.set(texture, cached);
  }
  return cached;
}

/** 직렬 작업만 받는다. 모든 비동기 컴파일을 끝낸 후 인코딩하고 submit까지 양보하지 않는다. */
export class StudioRasterCompute {
  private readonly snapshots = new RasterSnapshots();
  private readonly reader: GpuReadback;
  private readonly lifetime = new AbortController();
  private params?: GPUBuffer;
  private parents?: GPUBuffer;

  constructor(private readonly device: GPUDevice) {
    this.reader = new GpuReadback(device);
    void device.lost.then(() => this.dispose());
  }

  private allocate(width: number, height: number) {
    const max = this.device.limits.maxTextureDimension2D;
    if (![width, height].every((n) => Number.isSafeInteger(n) && n >= 1 && n <= max)) {
      throw new RangeError("invalid-tile-size");
    }
    return this.device.createTexture({
      size: { width, height }, format: "rgba8unorm",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING
        | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
    });
  }

  private dispatch(encoder: GPUCommandEncoder, pipeline: GPUComputePipeline, output: GPUTexture,
    resources: readonly (GPUBindingResource | null)[]) {
    const group = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: resources.flatMap((resource, binding) => resource ? [{ binding, resource }] : []),
    });
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(Math.ceil(output.width / 8), Math.ceil(output.height / 8));
    pass.end();
  }

  private async compute(request: Extract<RasterRequest, { type: "wand" | "restore-brush" }>,
    output: GPUTexture) {
    const { width, height } = output;
    const source = this.snapshots.resolve(request.source);
    const stages: RasterKernel[] = [];
    const data = new ArrayBuffer(16);
    const floats = new Float32Array(data);
    const words = new Uint32Array(data);
    if (request.type === "wand") {
      const { seedX, seedY, tolerance, contiguous } = request;
      if (!Number.isInteger(seedX) || !Number.isInteger(seedY) || seedX < 0 || seedY < 0
        || seedX >= width || seedY >= height || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 255) {
        throw new RangeError("invalid-wand-request");
      }
      const size = width * height * 4;
      const limits = this.device.limits;
      if (size > Math.min(limits.maxStorageBufferBindingSize, limits.maxBufferSize)) {
        throw new RangeError("wand-storage-limit");
      }
      if (!this.parents || this.parents.size < size) {
        this.parents?.destroy();
        this.parents = this.device.createBuffer({ size, usage: GPUBufferUsage.STORAGE });
      }
      words.set([seedX, seedY, 0, Number(contiguous)]);
      floats[2] = tolerance;
      stages.push("initPixels");
      if (contiguous) stages.push("connectPixels");
      stages.push("emitSelection");
    } else {
      if (!Number.isFinite(request.opacity)) throw new RangeError("invalid-opacity");
      floats[0] = request.opacity;
      words[1] = Number(request.alphaLocked);
      stages.push("composite");
    }
    const pipelines = await Promise.all(stages.map((id) => rasterPipeline(this.device, id)));
    this.lifetime.signal.throwIfAborted();
    this.params ??= this.device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(this.params, 0, data);
    const params = { buffer: this.params };
    const encoder = this.device.createCommandEncoder();
    for (const [index, pipeline] of pipelines.entries()) {
      if (request.type === "restore-brush") {
        const base = this.snapshots.resolve(request.current);
        const weight = this.snapshots.resolve(request.weight);
        if ([base, weight].some((tile) => tile.width !== width || tile.height !== height)) {
          throw new RangeError("tile-size-mismatch");
        }
        this.dispatch(encoder, pipeline, output, [view(base), view(source), view(weight), view(output), params]);
      } else if (this.parents) {
        // auto layout은 각 진입점에서 실제 참조하는 binding만 포함한다.
        const parents = { buffer: this.parents };
        const stage = stages[index];
        this.dispatch(encoder, pipeline, output, stage === "emitSelection"
          ? [null, parents, view(output), params]
          : [view(source), parents, null, stage === "initPixels" ? params : null]);
      }
    }
    this.device.queue.submit([encoder.finish()]);
  }

  async execute(request: RasterRequest, bytes?: Uint8Array): Promise<RasterReply> {
    this.lifetime.signal.throwIfAborted();
    switch (request.type) {
      case "release":
        this.snapshots.release(request.source);
        return { type: "released" };
      case "retain":
        return { type: "retained", snapshot: this.snapshots.retainReadbackSnapshot(request.source) };
      case "read-rgba":
        return { type: "rgba", bytes: await this.reader.readRgba(
          this.snapshots.resolve(request.source), request.rect, this.lifetime.signal) };
    }
    const { width, height } = request.type === "upload" ? request : this.snapshots.resolve(request.source);
    const output = this.allocate(width, height);
    try {
      let revision: RevisionRef;
      if (request.type === "upload") {
        if (bytes?.byteLength !== width * height * 4) throw new RangeError("invalid-rgba-size");
        this.device.queue.writeTexture({ texture: output }, bytes, { bytesPerRow: width * 4 }, { width, height });
        revision = request.revision;
      } else {
        if (request.type === "restore-brush" && [request.source, request.weight].some((ref) =>
          ref.engineEpoch !== request.current.engineEpoch || ref.documentId !== request.current.documentId)) {
          throw new Error("stale-raster-snapshot");
        }
        await this.compute(request, output);
        revision = request.type === "wand" ? request.source : { ...request.current, revision: request.revision };
      }
      this.lifetime.signal.throwIfAborted();
      return { type: "retained", snapshot: this.snapshots.publish(revision, output) };
    } catch (error) {
      output.destroy();
      throw error;
    }
  }

  dispose() {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort();
    this.reader.dispose();
    this.params?.destroy();
    this.parents?.destroy();
    this.snapshots.dispose();
  }
}
