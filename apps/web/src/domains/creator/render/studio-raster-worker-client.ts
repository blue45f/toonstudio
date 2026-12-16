import { ZeroCopyWorkerPool, type ZeroCopyPoolWorkerLike } from "@/shared/runtime/zero-copy-worker-pool";

import type { WorkerBinarySource } from "@/shared/runtime/zero-copy-transport-buffers";
import type { RasterReply, RasterRequest } from "./studio-raster-protocol";

function createRasterWorker(): ZeroCopyPoolWorkerLike {
  const worker = new Worker(new URL("./studio-raster.worker.ts", import.meta.url), {
    type: "module", name: "studio-raster",
  });
  const port: ZeroCopyPoolWorkerLike = {
    onmessage: null, onerror: null,
    postMessage: (message, transfers) => worker.postMessage(message, transfers ?? []),
    terminate: () => worker.terminate(),
  };
  worker.onmessage = (event) => port.onmessage?.(event);
  worker.onerror = (event) => port.onerror?.(event);
  worker.onmessageerror = () => port.onerror?.({ message: "invalid-raster-reply" });
  return port;
}

/** 단일 세션은 동일한 워커·GPU 큐를 쓴다. 작업 실패 시 정본을 메인에서 재실행하지 않는다. */
export class StudioRasterWorkerClient {
  private readonly pool = new ZeroCopyWorkerPool({
    maxWorkers: 1, sabRingCapacityBytes: 4 * 1024 * 1024, workerFactory: createRasterWorker,
  });

  run(payload: RasterRequest, binaryBytes?: WorkerBinarySource): Promise<RasterReply> {
    return this.pool.submit<RasterRequest, RasterReply>({
      payload, binaryBytes,
      fallbackExecute() { throw new Error("raster-worker-unavailable"); },
    });
  }

  dispose() {
    this.pool.dispose();
  }
}
