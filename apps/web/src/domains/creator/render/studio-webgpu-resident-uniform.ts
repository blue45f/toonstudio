/** 하나의 GPU 버퍼에 마지막으로 큐잉한 바이트를 보존한다. 큐 순서 안에서만 사용한다. */
export class StudioWebGpuResidentUniform {
  private resident: Float32Array | null = null;

  upload(queue: GPUQueue, buffer: GPUBuffer, next: Float32Array): void {
    const resident = this.resident;
    if (resident?.length === next.length) {
      let same = true;
      for (let i = 0; i < resident.length; i += 1) {
        if (!Object.is(resident[i], next[i])) {
          same = false;
          break;
        }
      }
      if (same) return;
    }
    queue.writeBuffer(buffer, 0, next);
    if (resident?.length === next.length) resident.set(next);
    else this.resident = next.slice();
  }
}
