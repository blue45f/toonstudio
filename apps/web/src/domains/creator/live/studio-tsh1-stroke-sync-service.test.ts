// @vitest-environment jsdom
/// <reference types="node" />

import { readFileSync } from "node:fs";
import path from "node:path";

import {
  decodeTshbStrokeBatch,
  getStudioBrushWorkflowWasm64,
} from "@toonstudio/studio-brush-platform";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioWebGpuTileKmDualTierPipelinesAsync } from "../render/studio-webgpu-tile-km-dual-pipeline";
import type { DrawEl } from "../studio-element-model";
import {
  attachStudioBrushWorkflowWasm64FromBytes,
  ensureStudioBrushWorkflowWasm64Booted,
  resetStudioBrushWorkflowWasm64BootForTests,
} from "../wasm64/runtime-bridge/studio-wasm64-brush-workflow-boot";
import {
  STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL,
  STUDIO_WASM64_WORKFLOW_KERNELS_URL,
} from "../wasm64/runtime-bridge/workflow-kernels-wasm64-loader";
import {
  encodeDrawElementsToTshbBatch,
  STUDIO_STROKES_TSH1_ENDPOINT,
  StudioTsh1StrokeSyncClient,
} from "./studio-tsh1-stroke-sync-service";

const REPO_ROOT = path.resolve(process.cwd());
const MEM64_WORKFLOW_PATH = path.join(
  REPO_ROOT,
  "apps/web/public/wasm/studio-wasm64-workflow-kernels-memory64.wasm",
);
const WASM32_WORKFLOW_PATH = path.join(
  REPO_ROOT,
  "apps/web/public/wasm/studio-wasm64-workflow-kernels.wasm",
);

function makeWasmResponse(bytes: Uint8Array): Response {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Response(copy.buffer, {
    status: 200,
    headers: {
      "content-type": "application/wasm",
      "content-length": String(bytes.byteLength),
    },
  });
}

function makeSampleDrawEl(
  id: string,
  recipeId: string,
  pointCount: number,
  offsetY: number,
): DrawEl & { brushStudioRecipeId?: string } {
  const points: number[] = [];
  const pressures: number[] = [];
  for (let i = 0; i < pointCount; i += 1) {
    points.push(40 + i * 3.5, offsetY + Math.sin(i * 0.25) * 14);
    pressures.push(Math.min(1, Math.max(0.1, 0.25 + Math.sin((i / pointCount) * Math.PI) * 0.7)));
  }
  return {
    id,
    type: "draw",
    kind: "freehand",
    mode: "pen",
    brush: "gpen",
    brushStudioRecipeId: recipeId,
    color: "#0284c7",
    size: 14,
    opacity: 0.9,
    points,
    pressures,
  } as unknown as DrawEl & { brushStudioRecipeId?: string };
}

afterEach(() => {
  vi.restoreAllMocks();
  resetStudioBrushWorkflowWasm64BootForTests();
});

describe("실서비스 WASM64 브러시 커널 스트리밍 부트 & TSHB 바이너리 스트로크 동기화 + 듀얼 K-M 파이프라인", () => {
  it("실물 memory64 WASM 바이너리를 스트리밍 로드하고 미지원 시 wasm32로 자동 폴백한다", async () => {
    const mem64Bytes = new Uint8Array(readFileSync(MEM64_WORKFLOW_PATH));
    const wasm32Bytes = new Uint8Array(readFileSync(WASM32_WORKFLOW_PATH));

    const fetch64 = vi.fn(async (input: RequestInfo | URL) =>
      String(input) === STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL
        ? makeWasmResponse(mem64Bytes)
        : new Response(null, { status: 404 }),
    );

    const receipt64 = await ensureStudioBrushWorkflowWasm64Booted({
      fetchFn: fetch64 as unknown as typeof fetch,
      preferMemory64: true,
    });
    expect(receipt64.active).toBe(true);
    expect(receipt64.addressBits).toBe(64);
    expect(receipt64.memory64Active).toBe(true);
    expect(getStudioBrushWorkflowWasm64()?.addressBits).toBe(64);

    resetStudioBrushWorkflowWasm64BootForTests();
    expect(getStudioBrushWorkflowWasm64()).toBeNull();

    const fetch32 = vi.fn(async (input: RequestInfo | URL) =>
      String(input) === STUDIO_WASM64_WORKFLOW_KERNELS_URL
        ? makeWasmResponse(wasm32Bytes)
        : new Response(null, { status: 404 }),
    );
    const receipt32 = await ensureStudioBrushWorkflowWasm64Booted({
      fetchFn: fetch32 as unknown as typeof fetch,
      preferMemory64: true,
      validateFn: () => false,
    });
    expect(receipt32.active).toBe(true);
    expect(receipt32.addressBits).toBe(32);
    expect(receipt32.memory64Active).toBe(false);
    expect(getStudioBrushWorkflowWasm64()?.addressBits).toBe(32);
  });

  it("확정된 다중 DrawEl 배치를 WASM64 1-Euro C2 원심 정제 + TSHB 바이너리로 전송·오프라인 복구·리플레이·Undo Tombstone 처리한다", async () => {
    const mem64Bytes = new Uint8Array(readFileSync(MEM64_WORKFLOW_PATH));
    await attachStudioBrushWorkflowWasm64FromBytes(mem64Bytes);
    expect(getStudioBrushWorkflowWasm64()?.memory64Active).toBe(true);

    const s1 = makeSampleDrawEl("st-km38-wash-1", "v6:v10-extreme-watercolor-clean-wash", 28, 120);
    const s2 = makeSampleDrawEl("st-km38-gpen-2", "v6:v10-extreme-razor-gpen-ink", 20, 220);

    const encoded = encodeDrawElementsToTshbBatch(
      {
        roomId: "work-live-900",
        pageId: "cut-03",
        actorKey: "artist-uid-77",
        strokes: [s1, s2],
        fencingEpoch: 4,
      },
      () => 1_760_000_000_000,
    );
    expect(encoded).not.toBeNull();
    expect(encoded!.encodedStrokeCount).toBe(2);
    // WASM64 1-Euro + C2 원심 적응 세분화가 적용되어 원본(48점) 이상의 샘플로 정제됨
    expect(encoded!.totalSamples).toBeGreaterThanOrEqual(48);
    expect(String.fromCharCode(...encoded!.tshbBytes.subarray(0, 4))).toBe("TSHB");

    const parsedBatch = decodeTshbStrokeBatch(encoded!.tshbBytes);
    expect(parsedBatch.items).toHaveLength(2);
    expect(parsedBatch.items[0]!.strokeId).toBe("st-km38-wash-1");
    expect(parsedBatch.items[1]!.strokeId).toBe("st-km38-gpen-2");

    // 인메모리 Core API `/api/studio/strokes/tsh1` 시뮬레이터 (초기 오프라인 1회 실패 -> 재전송 성공 -> GET 리플레이 -> DELETE)
    let storedTshb: Uint8Array | null = null;
    const deletedIds: string[] = [];
    let failNextPost = true;

    const mockServerFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "https://toonstudio.local");
      expect(url.pathname).toBe(STUDIO_STROKES_TSH1_ENDPOINT);
      const method = (init?.method ?? "GET").toUpperCase();

      if (method === "POST") {
        if (failNextPost) {
          failNextPost = false;
          throw new TypeError("Simulated transient offline disconnect");
        }
        const raw = new Uint8Array(init?.body as ArrayBuffer);
        const batch = decodeTshbStrokeBatch(raw);
        storedTshb = raw;
        return new Response(
          JSON.stringify({
            roomId: url.searchParams.get("roomId"),
            materialDomainId: url.searchParams.get("materialDomainId"),
            wireFormat: "tshb",
            ingestedCount: batch.items.length,
            totalSamples: encoded!.totalSamples,
            committedWalRecords: batch.items.length,
            orderedDomainCount: batch.items.length,
            stateVersion: 1,
            canonicalDigestHex: "a1b2c3d4e5f60718",
            durableFileBacked: true,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (method === "GET") {
        return new Response(storedTshb ? (storedTshb.slice().buffer as ArrayBuffer) : new ArrayBuffer(0), {
          status: 200,
          headers: { "content-type": "application/octet-stream" },
        });
      }

      if (method === "DELETE") {
        const sid = url.searchParams.get("strokeId") ?? "";
        deletedIds.push(sid);
        return new Response(JSON.stringify({ tombstoned: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      return new Response(null, { status: 405 });
    });

    const client = new StudioTsh1StrokeSyncClient({
      baseUrl: "https://toonstudio.local",
      fetchFn: mockServerFetch as unknown as typeof fetch,
      nowFn: () => 1_760_000_000_500,
    });

    // 1차 전송: 네트워크 단절 시 오프라인 큐에 유실 없이 보류됨
    const firstAttempt = await client.syncCommittedBatch({
      roomId: "work-live-900",
      pageId: "cut-03",
      actorKey: "artist-uid-77",
      strokes: [s1, s2],
      fencingEpoch: 4,
    });
    expect(firstAttempt).toBeNull();
    expect(client.queuedBatchCount).toBe(1);

    // 온라인 복귀 후 flushOfflineQueue 호출 시 즉시 서버 WAL 커밋 완료
    const receipt = await client.flushOfflineQueue();
    expect(client.queuedBatchCount).toBe(0);
    expect(receipt?.wireFormat).toBe("tshb");
    expect(receipt?.ingestedCount).toBe(2);

    // GET 바이너리 TSHB 스트림 리플레이 디코딩 검증
    const replayed = await client.fetchOrderedDomainStrokes("work-live-900", "cut-03:km38-material");
    expect(replayed).toHaveLength(2);
    expect(replayed[0]!.strokeId).toBe("st-km38-wash-1");
    expect(replayed[0]!.points.length).toBe(replayed[0]!.sampleCount * 2);
    expect(replayed[0]!.flags & 2).toBe(2);

    // DELETE Undo Tombstone 전파 검증
    const tombOk = await client.sendUndoStrokeTombstone({
      roomId: "work-live-900",
      materialDomainId: "cut-03:km38-material",
      strokeId: "st-km38-wash-1",
      actorKey: "artist-uid-77",
      fencingEpoch: 4,
    });
    expect(tombOk).toBe(true);
    expect(deletedIds).toEqual(["st-km38-wash-1"]);
  });

  it("명시적 GPUPipelineLayout 및 비동기 createComputePipelineAsync로 38/8밴드 듀얼 K-M 파이프라인을 공유 컴파일하고 반전 임계치에 따라 전환한다", async () => {
    const sharedBindGroupLayout = { label: "shared-bgl" } as unknown as GPUBindGroupLayout;
    const sharedPipelineLayout = { label: "shared-pl" } as unknown as GPUPipelineLayout;
    const createComputePipelineAsync = vi.fn(async (desc: GPUComputePipelineDescriptor) => ({
      label: desc.label,
      layout: desc.layout,
      entryPoint: desc.compute.entryPoint,
    })) as unknown as GPUDevice["createComputePipelineAsync"];

    const mockDevice = {
      createShaderModule: vi.fn((desc: GPUShaderModuleDescriptor) => ({ code: desc.code })),
      createBindGroupLayout: vi.fn(() => sharedBindGroupLayout),
      createPipelineLayout: vi.fn(() => sharedPipelineLayout),
      createComputePipelineAsync,
      createComputePipeline: vi.fn(),
    } as unknown as GPUDevice;

    const dual = await createStudioWebGpuTileKmDualTierPipelinesAsync(mockDevice);
    expect(mockDevice.createBindGroupLayout).toHaveBeenCalledTimes(1);
    expect(mockDevice.createPipelineLayout).toHaveBeenCalledTimes(1);
    expect(createComputePipelineAsync).toHaveBeenCalledTimes(2);
    expect(mockDevice.createComputePipeline).not.toHaveBeenCalled();
    expect(dual.pipelineLayout).toBe(sharedPipelineLayout);

    // 일반 부하: 38밴드 풀 스펙트럼 선택
    const normal = dual.selectForTelemetry({
      dirtyTileCount: 32,
      totalCanvasTiles: 256,
      gpuTimestampP99Ms: 2.1,
    });
    expect(normal.decision.spectralBands).toBe(38);
    expect(normal.pipeline).toBe(dual.pipeline38Band);

    // 반전 임계치(>65% 더티 타일 + GPU p99 > 6.50ms) 초과 시 동일 BindGroup 호환 8밴드 고속 파이프라인 선택
    const heavy = dual.selectForTelemetry({
      dirtyTileCount: 200,
      totalCanvasTiles: 256,
      gpuTimestampP99Ms: 7.2,
    });
    expect(heavy.decision.spectralBands).toBe(8);
    expect(heavy.pipeline).toBe(dual.pipeline8BandFast);
  });

  it("오프라인 적재 배치를 네이티브 deflate-raw로 압축 보관하고 온라인 복구 시 원본 TSHB 바이트 그대로 전송한다", async () => {
    // 1024B 초과·반복 패턴이 풍부한 다중 스트로크 배치를 생성해 실제 오프라인 메모리 절감을 검증한다.
    const denseStrokes = Array.from({ length: 12 }, (_, idx) =>
      makeSampleDrawEl(`st-offline-${String(idx)}`, "gpen", 64, 80 + idx * 18),
    );
    const input = {
      roomId: "work-offline-compaction",
      pageId: "cut-07",
      actorKey: "artist-offline-01",
      strokes: denseStrokes,
      fencingEpoch: 9,
    } as const;

    const reference = encodeDrawElementsToTshbBatch(input, () => 1_760_000_100_000);
    expect(reference).not.toBeNull();
    expect(reference!.tshbBytes.byteLength).toBeGreaterThan(2048);

    let offline = true;
    const receivedBodies: Uint8Array[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (offline) {
        throw new TypeError("Offline network unavailable");
      }
      const raw = new Uint8Array(init?.body as ArrayBuffer);
      receivedBodies.push(raw);
      const parsed = decodeTshbStrokeBatch(raw);
      return new Response(
        JSON.stringify({
          roomId: input.roomId,
          materialDomainId: reference!.primaryDomainId,
          wireFormat: "tshb",
          ingestedCount: parsed.items.length,
          totalSamples: reference!.totalSamples,
          committedWalRecords: parsed.items.length,
          orderedDomainCount: parsed.items.length,
          stateVersion: receivedBodies.length,
          canonicalDigestHex: "f0e1d2c3b4a59687",
          durableFileBacked: true,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const client = new StudioTsh1StrokeSyncClient({
      baseUrl: "https://toonstudio.local",
      fetchFn: mockFetch as unknown as typeof fetch,
      nowFn: () => 1_760_000_100_000,
    });

    const queuedFirst = await client.syncEncodedCommittedBatch(input, reference!);
    const queuedSecond = await client.syncEncodedCommittedBatch(input, reference!);
    expect(queuedFirst).toBeNull();
    expect(queuedSecond).toBeNull();

    const statsWhileOffline = client.getOfflineQueueMemoryStats();
    expect(statsWhileOffline.queuedBatches).toBe(2);
    expect(statsWhileOffline.compressedCount).toBe(2);
    expect(statsWhileOffline.originalBytes).toBe(reference!.tshbBytes.byteLength * 2);
    expect(statsWhileOffline.storedBytes).toBeLessThan(statsWhileOffline.originalBytes * 0.6);

    offline = false;
    const receipt = await client.flushOfflineQueue();
    expect(receipt?.wireFormat).toBe("tshb");
    expect(receipt?.ingestedCount).toBe(12);
    expect(receivedBodies).toHaveLength(2);
    expect(receivedBodies[0]).toEqual(reference!.tshbBytes);
    expect(receivedBodies[1]).toEqual(reference!.tshbBytes);

    expect(client.getOfflineQueueMemoryStats()).toEqual({
      queuedBatches: 0,
      storedBytes: 0,
      originalBytes: 0,
      compressedCount: 0,
    });
  });

  it("503 일시 오류 시에도 오프라인 큐 배치를 압축 보관했다가 재시도 성공 시 무손실 전송한다", async () => {
    const strokes = Array.from({ length: 10 }, (_, idx) =>
      makeSampleDrawEl(`st-retry503-${String(idx)}`, "gpen", 56, 60 + idx * 14),
    );
    const input = {
      roomId: "work-retry-503",
      pageId: "cut-08",
      actorKey: "artist-retry-02",
      strokes,
      fencingEpoch: 2,
    } as const;
    const reference = encodeDrawElementsToTshbBatch(input, () => 1_760_000_200_000);
    expect(reference).not.toBeNull();

    let attempts = 0;
    let delivered: Uint8Array | null = null;
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      attempts += 1;
      if (attempts === 1) {
        return new Response("upstream busy", { status: 503 });
      }
      delivered = new Uint8Array(init?.body as ArrayBuffer);
      return new Response(
        JSON.stringify({
          roomId: input.roomId,
          materialDomainId: reference!.primaryDomainId,
          wireFormat: "tshb",
          ingestedCount: 10,
          totalSamples: reference!.totalSamples,
          committedWalRecords: 10,
          orderedDomainCount: 10,
          stateVersion: 1,
          canonicalDigestHex: "0011223344556677",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const client = new StudioTsh1StrokeSyncClient({
      baseUrl: "https://toonstudio.local",
      fetchFn: mockFetch as unknown as typeof fetch,
      nowFn: () => 1_760_000_200_000,
    });

    expect(await client.syncEncodedCommittedBatch(input, reference!)).toBeNull();
    const midStats = client.getOfflineQueueMemoryStats();
    expect(midStats.queuedBatches).toBe(1);
    expect(midStats.compressedCount).toBe(1);
    expect(midStats.storedBytes).toBeLessThan(midStats.originalBytes);

    const recovered = await client.flushOfflineQueue();
    expect(recovered?.ingestedCount).toBe(10);
    expect(delivered).toEqual(reference!.tshbBytes);
  });
});
