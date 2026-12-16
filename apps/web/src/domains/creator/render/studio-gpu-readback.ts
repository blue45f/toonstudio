import type { Rect } from "./studio-raster-protocol";

export function rgbaReadPitch(width: number): number {
  return Math.ceil(width / 64) * 256;
}

/** 내보내기·정확한 픽셀 요청 전용. 워커마다 최대 4 MiB의 단일 스테이징 슬롯을 재사용한다. */
export class GpuReadback {
  private buffer?: GPUBuffer;
  private busy = false;

  constructor(private readonly device: GPUDevice) {}

  async readRgba(texture: GPUTexture, rect: Rect, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    signal.throwIfAborted();
    if (this.busy) throw new Error("readback-slot-busy");
    const { x, y, w, h } = rect;
    if (![x, y, w, h].every(Number.isSafeInteger) || x < 0 || y < 0 || w < 1 || h < 1
      || x + w > texture.width || y + h > texture.height || texture.format !== "rgba8unorm"
      || texture.sampleCount !== 1 || !(texture.usage & GPUTextureUsage.COPY_SRC)) {
      throw new RangeError("invalid-readback-region");
    }
    const pitch = rgbaReadPitch(w);
    const size = pitch * h;
    if (size > Math.min(4 * 1024 * 1024, this.device.limits.maxBufferSize)) {
      throw new RangeError("readback-strip-too-large");
    }
    if (!this.buffer || this.buffer.size < size) {
      this.buffer?.destroy();
      this.buffer = undefined;
      this.buffer = this.device.createBuffer({
        label: "studio-readback", size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
    }
    const buffer = this.buffer;
    this.busy = true;
    try {
      const encoder = this.device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture, origin: { x, y } }, { buffer, bytesPerRow: pitch },
        { width: w, height: h });
      this.device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ, 0, size);
      signal.throwIfAborted();
      const mapped = new Uint8Array(buffer.getMappedRange(0, size));
      const rowBytes = w * 4;
      if (rowBytes === pitch) return mapped.slice();
      const bytes = new Uint8Array(rowBytes * h);
      for (let row = 0; row < h; row += 1) {
        bytes.set(mapped.subarray(row * pitch, row * pitch + rowBytes), row * rowBytes);
      }
      return bytes;
    } finally {
      if (buffer.mapState === "mapped") buffer.unmap();
      this.busy = false;
    }
  }

  dispose() {
    this.buffer?.destroy();
    this.buffer = undefined;
  }
}
