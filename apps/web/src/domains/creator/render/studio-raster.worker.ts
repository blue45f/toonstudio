/// <reference lib="webworker" />
import { readWorkerBinary } from "@/shared/runtime/zero-copy-transport-buffers";
import { acquireStudioGpuDevice } from "./studio-gpu-fabric";
import { StudioRasterCompute } from "./studio-raster-compute";

import type { ZeroCopyPoolInboundMessage, ZeroCopyPoolOutboundMessage } from "@/shared/runtime/zero-copy-worker-pool";
import type { RasterReply, RasterRequest } from "./studio-raster-protocol";

const scope: DedicatedWorkerGlobalScope = self as unknown as DedicatedWorkerGlobalScope;
let runtime: StudioRasterCompute | undefined;

async function run(message: ZeroCopyPoolOutboundMessage<RasterRequest>) {
  const { taskId, binaryBytes, sabHeader, payload } = message;
  try {
    if (!runtime) {
      const lease = await acquireStudioGpuDevice();
      if (!lease || lease.lost) throw new Error("raster-device-unavailable");
      runtime = new StudioRasterCompute(lease.device);
      void lease.device.lost.then(() => {
        lease.release();
        runtime = undefined;
      });
    }
    const bytes = binaryBytes ? readWorkerBinary({ binaryBytes, sabHeader }) : undefined;
    const result = await runtime.execute(payload, bytes);
    const reply: ZeroCopyPoolInboundMessage<RasterReply> = { kind: "task-result", taskId, result };
    scope.postMessage(reply, result.type === "rgba" ? [result.bytes.buffer] : []);
  } catch (error) {
    scope.postMessage({ kind: "task-error", taskId, error: error instanceof Error ? error.message : String(error) });
  }
}

// 전용 풀은 한 번에 한 작업만 보낸다. 다른 포트에서 병렬로 명령을 받을 수 없다.
scope.onmessage = (event: MessageEvent<ZeroCopyPoolOutboundMessage<RasterRequest>>) => {
  if (event.data.kind === "run-task") void run(event.data);
};
