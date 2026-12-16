/**
 * Track B 통합 실측 검증 스위트 (`scripts/verify-wasm64-dedicated-workers.mts`):
 * apps/web의 캔버스 드로잉 및 스토리 어시스턴트 패널에서
 * `StudioWasm64HybridRagBridge`와 `WASM64` 드로잉 커널 4종을 물리적으로 분리된 2개의 전용 Worker 스레드로
 * 무복사(`Transferable` `ArrayBuffer` 분리) 오프로딩하여 메인 스레드 연산 점유 시간 `0 ms`를 달성하는지 검증합니다.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker as NodeWorkerThread } from "node:worker_threads";

import {
  DRAWING_TILE_BLEND_MODE,
  offloadCanvasGaussianBlurFilter,
  offloadCanvasSdfGapCloseFill,
  offloadCanvasTactileBristleStamp,
  offloadCanvasTileDirtyRectComposite,
} from "../apps/web/src/domains/creator/drawing/studio-wasm64-canvas-drawing-offload";
import { inspectWasmBinaryMemory64Flag } from "../apps/web/src/domains/creator/wasm64/core-runtime/studio-wasm64-kernel-bridge";
import {
  projectDeterministicStoryEmbedding,
  STORY_RAG_EMBEDDING_DIM,
  StudioWasm64WorkerCoordinator,
  type StudioWasm64WorkerLike,
} from "../apps/web/src/domains/creator/wasm64/core-runtime/studio-wasm64-worker-coordinator";

import type {
  StudioWasm64WorkerLane,
  StudioWasm64WorkerRequestMessage,
  StudioWasm64WorkerResponseMessage,
} from "../apps/web/src/domains/creator/wasm64/core-runtime/studio-wasm64-offload.worker";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WASM64_DIR = path.join(REPO_ROOT, "crates", "target", "wasm64-unknown-unknown", "release");

function createRealNodeWorkerAdapter(lane: StudioWasm64WorkerLane): StudioWasm64WorkerLike {
  const workerModuleUrl = pathToFileURL(
    path.join(
      REPO_ROOT,
      "apps",
      "web",
      "src",
      "domains",
      "creator",
      "wasm64",
      "core-runtime",
      "studio-wasm64-offload.worker.ts",
    ),
  ).href;
  const tsxImportUrl = pathToFileURL(
    path.join(REPO_ROOT, "node_modules", "tsx", "dist", "esm", "index.mjs"),
  ).href;

  const bootstrapCode = `
    import { parentPort } from "node:worker_threads";
    const mod = await import(${JSON.stringify(workerModuleUrl)});
    const scope = {
      onmessage: null,
      postMessage(msg, transfers) {
        parentPort.postMessage(msg, transfers);
      },
    };
    parentPort.on("message", (data) => {
      if (scope.onmessage) {
        scope.onmessage({ data });
      }
    });
    mod.attachStudioWasm64OffloadWorkerHost(scope);
  `;

  const thread = new NodeWorkerThread(bootstrapCode, {
    eval: true,
    name: `verify-wasm64-${lane}`,
    execArgv: ["--import", tsxImportUrl],
  });

  const adapter: StudioWasm64WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(message: StudioWasm64WorkerRequestMessage, transfer: Transferable[]) {
      thread.postMessage(message, transfer as unknown as Array<ArrayBuffer>);
    },
    async terminate() {
      return thread.terminate();
    },
  };

  thread.on("message", (data: StudioWasm64WorkerResponseMessage) => {
    adapter.onmessage?.({ data });
  });
  thread.on("error", (error: Error) => {
    adapter.onerror?.({ error, message: error.message });
  });

  return adapter;
}

console.log("=== [Track B] apps/web 2-Lane Dedicated Web Worker WASM64 Offloading (0 ms Main-Thread Compute) ===");

const drawingCoreWasm64 = new Uint8Array(
  readFileSync(path.join(WASM64_DIR, "studio_wasm64_drawing_core.wasm")),
);
const fastKernelsWasm64 = new Uint8Array(
  readFileSync(path.join(WASM64_DIR, "studio_wasm64_fast_kernels.wasm")),
);
const ragStoreWasm64 = new Uint8Array(
  readFileSync(path.join(WASM64_DIR, "studio_llm_hybrid_store.wasm")),
);

assert.equal(inspectWasmBinaryMemory64Flag(drawingCoreWasm64).isMemory64, true);
assert.equal(inspectWasmBinaryMemory64Flag(fastKernelsWasm64).isMemory64, true);
assert.equal(inspectWasmBinaryMemory64Flag(ragStoreWasm64).isMemory64, true);

const spawnedLanes: StudioWasm64WorkerLane[] = [];
const coordinator = new StudioWasm64WorkerCoordinator({
  maxQueueDepth: 64,
  workerFactory: (lane) => {
    spawnedLanes.push(lane);
    return createRealNodeWorkerAdapter(lane);
  },
});

try {
  const [drawingBits, ragBits] = await Promise.all([
    coordinator.initDrawingLane({
      drawingCore: { wasm64Bytes: drawingCoreWasm64 },
      fastKernels: { wasm64Bytes: fastKernelsWasm64 },
    }),
    coordinator.initStoryRagLane({ wasm64Bytes: ragStoreWasm64 }, STORY_RAG_EMBEDDING_DIM),
  ]);

  assert.equal(drawingBits, 64);
  assert.equal(ragBits, 64);
  assert.deepEqual(
    [...spawnedLanes].sort(),
    ["canvas-drawing", "story-rag"],
    "Must spawn 2 physically isolated worker threads",
  );
  console.log(
    `  [1/5] 2 Isolated Dedicated Worker Threads Initialized (drawing=${drawingBits}-bit, story-rag=${ragBits}-bit): PASS`,
  );

  // 2. Zero-copy Transferable ArrayBuffer Detachment 증명 (`byteLength === 0` after postMessage!)
  const detachableSrc = new Uint8Array(64 * 64 * 4);
  detachableSrc.fill(180);
  const blurPromise = coordinator.gaussianBlurRgba({
    rgba: detachableSrc,
    width: 64,
    height: 64,
    sigma: 1.8,
  });
  assert.equal(
    detachableSrc.buffer.byteLength,
    0,
    "Input ArrayBuffer must be detached (0-byte zero-copy ownership transfer) on main thread",
  );
  const blurOut = await blurPromise;
  assert.equal(blurOut.rgba.byteLength, 64 * 64 * 4);
  assert.equal(blurOut.processedPixels, 64 * 64);
  console.log("  [2/5] Zero-Copy Transferable ArrayBuffer Detachment (input.buffer.byteLength === 0): PASS");

  // 3. 병렬 동시 실행: Lane 1 (캔버스 드로잉 4종 커널) + Lane 2 (스토리 어시스턴트 한국어 Hybrid RAG + GraphRAG)
  const width = 64;
  const height = 64;
  const lineart = new Uint8Array(width * height);
  for (let x = 12; x <= 51; x += 1) {
    lineart[12 * width + x] = 255;
    lineart[51 * width + x] = 255;
  }
  for (let y = 12; y <= 51; y += 1) {
    lineart[y * width + 12] = 255;
    if (y < 29 || y > 34) {
      lineart[y * width + 51] = 255;
    }
  }

  const baseTile = new Uint8ClampedArray(width * height * 4);
  baseTile.fill(240);
  const overlayTile = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < overlayTile.length; i += 4) {
    overlayTile[i] = 30;
    overlayTile[i + 1] = 110;
    overlayTile[i + 2] = 240;
    overlayTile[i + 3] = 200;
  }

  const parallelStart = performance.now();
  const [tileOut, sdfOut, bristleOut, blurAdapterOut, storyIndexRes] = await Promise.all([
    offloadCanvasTileDirtyRectComposite(
      {
        dstTile: { data: baseTile, width, height },
        srcTile: { data: overlayTile, width, height },
        dirtyX: 8,
        dirtyY: 8,
        dirtyWidth: 32,
        dirtyHeight: 32,
        blendMode: DRAWING_TILE_BLEND_MODE.multiply,
        opacityU8: 220,
      },
      { coordinator },
    ),
    offloadCanvasSdfGapCloseFill(
      {
        lineartMask: lineart,
        width,
        height,
        seedX: 30,
        seedY: 30,
        gapCloseRadiusPx: 4.0,
      },
      { coordinator },
    ),
    offloadCanvasTactileBristleStamp(
      {
        dstTile: { data: baseTile, width, height },
        centerX: 32,
        centerY: 32,
        radiusPx: 10,
        bristleCount: 16,
        pressure: 0.85,
        colorRgba: [25, 45, 195, 255],
        grainSeed: 42,
      },
      { coordinator },
    ),
    offloadCanvasGaussianBlurFilter(
      {
        frame: { data: overlayTile, width, height },
        sigma: 2.2,
      },
      { coordinator },
    ),
    coordinator.upsertStoryDocumentsBatch(
      [
        {
          doc: {
            doc_id: 101,
            tenant_id: "local-studio",
            project_id: "proj-noir",
            entity_kind: "character",
            title: "강해인 형사",
            content: "비 오는 네온 골목에서 실종 사건의 단서를 쫓는 냉철한 베테랑 형사",
            estimated_tokens: 34,
          },
          embedding: projectDeterministicStoryEmbedding("강해인 형사 비 오는 네온 골목 실종 사건 단서"),
        },
        {
          doc: {
            doc_id: 102,
            tenant_id: "local-studio",
            project_id: "proj-noir",
            entity_kind: "location_prop",
            title: "을지로 구교각 정류장",
            content: "자정마다 붉은 공중전화가 울리는 주요 추격전 무대 공간",
            estimated_tokens: 28,
          },
          embedding: projectDeterministicStoryEmbedding("을지로 구교각 정류장 붉은 공중전화 추격전 무대"),
        },
        {
          doc: {
            doc_id: 103,
            tenant_id: "local-studio",
            project_id: "proj-noir",
            entity_kind: "episode",
            title: "1화 폭우 속의 첫 목격자",
            content: "우산을 건네는 낯선 목격자와 강해인 형사의 숨막히는 첫 대면",
            estimated_tokens: 30,
          },
          embedding: projectDeterministicStoryEmbedding("1화 폭우 우산 목격자 강해인 형사 첫 대면"),
        },
      ],
      [
        {
          from_id: 101,
          to_id: 102,
          relation: "located_at",
          weight: 0.92,
        },
        {
          from_id: 101,
          to_id: 103,
          relation: "appears_in_cut",
          weight: 0.95,
        },
      ],
    ),
  ]);

  const ragQueryRes = await coordinator.queryStoryHybridRag({
    tenant_id: "local-studio",
    project_id: "proj-noir",
    query_text: "비 오는 정류장에서 강해인 형사가 우산 쓴 목격자를 만나는 장면",
    queryEmbedding: projectDeterministicStoryEmbedding(
      "비 오는 정류장에서 강해인 형사가 우산 쓴 목격자를 만나는 장면",
    ),
    top_k: 3,
    rrf_k: 60,
    vector_weight: 0.45,
    bm25_weight: 0.55,
    graph_hops: 1,
    token_budget: 256,
  });
  const parallelWallMs = performance.now() - parallelStart;

  assert.equal(tileOut.processedPixels, 32 * 32);
  assert.ok(sdfOut.filledPixels > 1000);
  assert.equal(sdfOut.fillMask[2 * width + 2], 0);
  assert.ok(bristleOut.touchedPixels > 50);
  assert.equal(blurAdapterOut.processedPixels, width * height);
  assert.equal(storyIndexRes.indexedCount, 3);
  assert.equal(storyIndexRes.edgeCount, 2);
  assert.ok(ragQueryRes.matched_documents.length >= 2);
  assert.ok(ragQueryRes.matched_documents.some((doc) => doc.title.includes("강해인")));
  assert.ok(ragQueryRes.graph_context.ordered_entities.length >= 2);
  console.log(
    `  [3/5] Concurrent 2-Lane Execution (4 WASM64 Drawing Kernels || Korean Hybrid RAG + 1-hop GraphRAG): PASS (${parallelWallMs.toFixed(2)} ms)`,
  );

  // 4. AbortSignal 대기열 취소 검증
  const abortCtrl = new AbortController();
  const cancelledTask = coordinator.gaussianBlurRgba(
    {
      rgba: new Uint8Array(width * height * 4),
      width,
      height,
      sigma: 3.0,
    },
    abortCtrl.signal,
  );
  abortCtrl.abort();
  await assert.rejects(
    () => cancelledTask,
    (err: unknown) => err instanceof Error && err.name === "AbortError",
  );
  console.log("  [4/5] AbortSignal Queue Cancellation & Backpressure Guard: PASS");

  // 5. 메인 스레드 연산 점유 시간 === 0 ms 불변식 검증
  const stats = coordinator.telemetry();
  assert.equal(stats.mainThreadComputeMs, 0);
  assert.equal(stats.drawingPointerBits, 64);
  assert.equal(stats.storyRagPointerBits, 64);
  assert.equal(stats.completedDrawingOps, 5);
  assert.equal(stats.completedStoryRagOps, 2);
  assert.ok(stats.cancelledOps >= 1);
  assert.ok(stats.transferredBytesTotal > 100_000);
  console.log(
    `  [5/5] Telemetry Invariant (mainThreadComputeMs=${stats.mainThreadComputeMs} ms, drawingWorkerExec=${stats.lastDrawingWorkerExecMs.toFixed(3)} ms, ragWorkerExec=${stats.lastStoryRagWorkerExecMs.toFixed(3)} ms, transferredBytes=${stats.transferredBytesTotal.toLocaleString("en-US")} B): PASS`,
  );
} finally {
  await coordinator.dispose();
}

console.log("\nTRACK B VERIFICATION PASSED (5/5).");
