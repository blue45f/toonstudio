import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1,
  STUDIO_BG3D_THREE_WEBGL_CAPTURE_IMPLEMENTATION_V1,
} from "./studio-bg3d-capture-adapter";
import {
  STUDIO_BG3D_LT_OUTPUT_FLAGS,
  STUDIO_BG3D_TSNB_FLAGS,
  createStudioBg3dSidecarSequenceCounter,
  decodeStudioBg3dTsnbPacket,
  encodeStudioBg3dGlbPreflightResponsePayload,
  encodeStudioBg3dLtBakeResponsePayload,
  encodeStudioBg3dTsnbPacket,
  frameStudioBg3dStdioTsnbPacket,
  unframeStudioBg3dStdioTsnbPacket,
  type StudioBg3dNativeSidecarTransport,
  type StudioBg3dSidecarGlbPreflightBatchResult,
  type StudioBg3dSidecarGlbPreflightItem,
  type StudioBg3dSidecarLtBakeBatchResult,
  type StudioBg3dSidecarLtShotInput,
} from "./studio-bg3d-native-sidecar-batch-bridge";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  serializeStudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import {
  STUDIO_BG3D_SHOT_BATCH_LT_PIPELINE_V1,
  STUDIO_BG3D_SHOT_BATCH_PNG_ENCODING_V1,
  STUDIO_BG3D_SHOT_BATCH_PSD_ENCODING_V1,
  createStudioBg3dShotBatchPlan,
} from "./studio-bg3d-shot-batch-plan";
import {
  createStudioBg3dShotBatchQueue,
  dispatchStudioBg3dShotBatchQueueToSidecar,
  failStudioBg3dShotBatchQueueItem,
  isStudioBg3dShotBatchQueueCompatible,
  offloadStudioBg3dShotBatchGlbPreflight,
  offloadStudioBg3dShotBatchLtBake,
  retryStudioBg3dShotBatchQueue,
  startStudioBg3dShotBatchQueueItem,
  studioBg3dShotBatchQueueCompletedCount,
  succeedStudioBg3dShotBatchQueueItem,
  waitForStudioBg3dBatchDocumentVisible,
} from "./studio-bg3d-shot-batch-queue";

async function plan(revision = "scene-a") {
  const shots = [
    { id: "shot-a", name: "A" },
    { id: "shot-b", name: "B" },
  ];
  const sourceRevision = serializeStudioBg3dSceneDocument({
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    shots,
    render: {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.render,
      exposure: revision === "scene-a" ? 1 : 1.1,
    },
    output: {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output,
      exportHeight: 360,
    },
  });
  if (!sourceRevision) throw new Error("canonical test scene unavailable");
  const result = await createStudioBg3dShotBatchPlan(shots, {
    sourceRevision,
    scope: {
      durability: "durable",
      authUserId: "user-a",
      workId: "work-a",
      pageId: "page-a",
      elementId: "element-a",
    },
    capture: {
      owner: {
        backend: "three-webgl",
        engineId: "three",
        engineRevision: "184",
        implementationRevision: STUDIO_BG3D_THREE_WEBGL_CAPTURE_IMPLEMENTATION_V1,
        graphicsApi: "webgl2",
        profileId: STUDIO_BG3D_CAPTURE_PROFILE_RGBA8_DEPTH_V1,
        sourceWidth: 640,
        sourceHeight: 360,
        maxPixels: 1_000_000,
        maxEdge: 4_096,
        deviceProfile: "desktop",
        textureScale: 1,
        lodBias: 0,
        ltPipelineId: STUDIO_BG3D_SHOT_BATCH_LT_PIPELINE_V1,
        pngEncodingId: STUDIO_BG3D_SHOT_BATCH_PNG_ENCODING_V1,
        psdEncodingId: STUDIO_BG3D_SHOT_BATCH_PSD_ENCODING_V1,
      },
      shots: shots.map(({ id }) => ({
        shotId: id,
        width: 640,
        height: 360,
        requestedHeight: 360,
        wasReduced: false,
        includeDepth: false,
        shadows: true,
        shadowMapSize: 1_024,
        background: { color: "#ffffff", alpha: 1 },
      })),
    },
  });
  if (!result.ok) throw new Error(result.subcode);
  return result.plan;
}

describe("Studio BG3D retryable shot queue", () => {
  it("allows only pending→running→succeeded|failed and preserves successes on retry", async () => {
    const initial = createStudioBg3dShotBatchQueue(await plan());
    const runningA = startStudioBg3dShotBatchQueueItem(initial, "shot-a")!;
    expect(startStudioBg3dShotBatchQueueItem(runningA, "shot-b")).toBeNull();
    expect(succeedStudioBg3dShotBatchQueueItem(initial, "shot-a")).toBeNull();
    const succeededA = succeedStudioBg3dShotBatchQueueItem(runningA, "shot-a")!;
    const runningB = startStudioBg3dShotBatchQueueItem(succeededA, "shot-b")!;
    const failedB = failStudioBg3dShotBatchQueueItem(runningB, "shot-b", "capture-failed")!;
    const retry = retryStudioBg3dShotBatchQueue(failedB);

    expect(studioBg3dShotBatchQueueCompletedCount(retry)).toBe(1);
    expect(retry.items).toEqual([
      { shotId: "shot-a", status: "succeeded", attempts: 1 },
      { shotId: "shot-b", status: "pending", attempts: 1 },
    ]);
    expect(initial.items.every(({ status }) => status === "pending")).toBe(true);
  });

  it("invalidates recovery when the canonical source or scope changes", async () => {
    const first = await plan("scene-a");
    const queue = createStudioBg3dShotBatchQueue(first);
    expect(isStudioBg3dShotBatchQueueCompatible(queue, await plan("scene-a"))).toBe(true);
    expect(isStudioBg3dShotBatchQueueCompatible(queue, await plan("scene-b"))).toBe(false);
  });

  it("turns interrupted running/failed work back into pending without replaying successes", async () => {
    const initial = createStudioBg3dShotBatchQueue(await plan());
    const running = startStudioBg3dShotBatchQueueItem(initial, "shot-a")!;
    const recovered = retryStudioBg3dShotBatchQueue(running);
    expect(recovered.items).toEqual([
      { shotId: "shot-a", status: "pending", attempts: 1 },
      { shotId: "shot-b", status: "pending", attempts: 0 },
    ]);
  });

  it("waits while hidden, resumes on visibility, and removes listeners on abort", async () => {
    let visibilityState = "hidden";
    const listeners = new Set<() => void>();
    const visibilityDocument = {
      get visibilityState() { return visibilityState; },
      addEventListener: vi.fn((_type: "visibilitychange", listener: () => void) => listeners.add(listener)),
      removeEventListener: vi.fn((_type: "visibilitychange", listener: () => void) => listeners.delete(listener)),
    };
    let resolved = false;
    const waiting = waitForStudioBg3dBatchDocumentVisible(visibilityDocument).then(() => {
      resolved = true;
    });
    await Promise.resolve();
    expect(resolved).toBe(false);
    visibilityState = "visible";
    for (const listener of listeners) listener();
    await waiting;
    expect(resolved).toBe(true);
    expect(listeners.size).toBe(0);

    visibilityState = "hidden";
    const controller = new AbortController();
    const aborted = waitForStudioBg3dBatchDocumentVisible(visibilityDocument, controller.signal);
    controller.abort();
    await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
    expect(listeners.size).toBe(0);
  });
});

function createSampleLtShot(shotId: string, width = 8, height = 8): StudioBg3dSidecarLtShotInput {
  const pixels = width * height;
  const colorRgba = new Uint8Array(pixels * 4).fill(200);
  const depthF32 = new Float32Array(pixels).fill(0.5);
  const normalRgba = new Uint8Array(pixels * 4);
  for (let i = 0; i < pixels; i += 1) {
    normalRgba.set([128, 128, 255, 255], i * 4);
    if (i % width < Math.floor(width / 2)) depthF32[i] = 0.2;
  }
  return {
    shotId,
    width,
    height,
    depthThreshold: 0.05,
    creaseAngleDeg: 35,
    lineStrength: 1,
    hiddenLineRemoval: true,
    toneMode: "cel",
    toneLevels: 4,
    toneOpacityU8: 204,
    toneFrequency: 12,
    toneAngleDeg: 45,
    outputFlags: STUDIO_BG3D_LT_OUTPUT_FLAGS.COMPOSITE_RGBA,
    colorRgba,
    depthF32,
    normalRgba,
  };
}

function createMinimalGlbBytes(minY = 0): Uint8Array {
  const verts = [-0.5, minY, 0, 0.5, minY, 0, 0, minY + 1.5, 0];
  const bin = new Uint8Array(verts.length * 4);
  const bv = new DataView(bin.buffer);
  for (let i = 0; i < verts.length; i += 1) bv.setFloat32(i * 4, verts[i]!, true);
  const jsonText = JSON.stringify({
    asset: { version: "2.0" },
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.byteLength }],
    accessors: [{
      bufferView: 0,
      componentType: 5126,
      count: 3,
      type: "VEC3",
      min: [-0.5, minY, 0],
      max: [0.5, minY + 1.5, 0],
    }],
    materials: [{ name: "mat" }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
  });
  const enc = new TextEncoder().encode(jsonText);
  const pad = (4 - (enc.byteLength & 3)) & 3;
  const jsonChunk = new Uint8Array(enc.byteLength + pad);
  jsonChunk.set(enc, 0);
  jsonChunk.fill(0x20, enc.byteLength);
  const totalLen = 12 + 8 + jsonChunk.byteLength + 8 + bin.byteLength;
  const glb = new Uint8Array(totalLen);
  const v = new DataView(glb.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 2, true);
  v.setUint32(8, totalLen, true);
  v.setUint32(12, jsonChunk.byteLength, true);
  v.setUint32(16, 0x4e4f534a, true);
  glb.set(jsonChunk, 20);
  const binOff = 20 + jsonChunk.byteLength;
  v.setUint32(binOff, bin.byteLength, true);
  v.setUint32(binOff + 4, 0x004e4942, true);
  glb.set(bin, binOff + 8);
  return glb;
}

describe("Studio BG3D shot-batch queue Native64 sidecar offload hooks", () => {
  it("로컬 Native64 사이드카가 연결되면 LT 베이크와 GLB 프리플라이트를 오프로딩하고 큐 전이·provenance를 보존한다", async () => {
    const queue = createStudioBg3dShotBatchQueue(await plan());
    const seq = createStudioBg3dSidecarSequenceCounter(BigInt(100));
    const ltResultStub: StudioBg3dSidecarLtBakeBatchResult = {
      simdBackend: "aarch64-neon",
      totalProcessingUs: 120,
      totalActiveInkPixels: 42,
      batchCrc32: 0x11223344,
      shots: [
        {
          shotId: "shot-a",
          width: 8,
          height: 8,
          processingUs: 60,
          activeInkPixels: 21,
          silhouettePixels: 14,
          creasePixels: 7,
          lineLayerCrc32: 1,
          toneLayerCrc32: 2,
          compositeCrc32: 3,
          compositeRgba: new Uint8Array(8 * 8 * 4),
          lineRgba: new Uint8Array(),
          toneRgba: new Uint8Array(),
        },
        {
          shotId: "shot-b",
          width: 8,
          height: 8,
          processingUs: 60,
          activeInkPixels: 21,
          silhouettePixels: 14,
          creasePixels: 7,
          lineLayerCrc32: 4,
          toneLayerCrc32: 5,
          compositeCrc32: 6,
          compositeRgba: new Uint8Array(8 * 8 * 4),
          lineRgba: new Uint8Array(),
          toneRgba: new Uint8Array(),
        },
      ],
    };
    const glbResultStub: StudioBg3dSidecarGlbPreflightBatchResult = {
      passedCount: 1,
      failedCount: 0,
      totalProcessingUs: 32,
      batchCrc32: 0xabcdef01,
      items: [
        {
          assetId: "bg-street",
          profile: "desktop-hero",
          passed: true,
          violationMask: 0,
          violations: [],
          fileBytes: 512,
          triangleCount: 1,
          drawCallCount: 1,
          materialCount: 1,
          maxTextureDimension: 1024,
          estimatedTextureVramBytes: 4 * 1024 * 1024,
          boundsMin: [-0.5, 0, 0],
          boundsMax: [0.5, 1.5, 0],
          groundYOffsetMeters: 0,
          glbCrc32: 0x55aa55aa,
          processingUs: 32,
        },
      ],
    };

    const transport: StudioBg3dNativeSidecarTransport = {
      id: "loopback-native64",
      vendor: "apple",
      isConnected: () => true,
      async sendTsnbPacket(packetBytes) {
        const req = decodeStudioBg3dTsnbPacket(packetBytes);
        if (req.kind === "batch3d-lt-bake-request") {
          return encodeStudioBg3dTsnbPacket({
            ...req,
            kind: "batch3d-lt-bake-response",
            actualLatencyUs: 120,
            payload: encodeStudioBg3dLtBakeResponsePayload(ltResultStub),
          });
        }
        return encodeStudioBg3dTsnbPacket({
          ...req,
          kind: "batch3d-glb-preflight-response",
          actualLatencyUs: 32,
          payload: encodeStudioBg3dGlbPreflightResponsePayload(glbResultStub),
        });
      },
    };

    const fallbackSpy = vi.fn(() => {
      throw new Error("사이드카 정상 경로에서 폴백이 호출되면 안 돼요.");
    });

    const ltOutcome = await offloadStudioBg3dShotBatchLtBake(
      queue,
      [createSampleLtShot("shot-a"), createSampleLtShot("shot-b")],
      {
        transport,
        advanceQueue: true,
        nextSequence: seq,
        fallbackExecute: fallbackSpy,
      },
    );

    expect(fallbackSpy).not.toHaveBeenCalled();
    expect(ltOutcome.dispatch.executionLane).toBe("native64-sidecar");
    expect(ltOutcome.provenance.executionLane).toBe("native64-sidecar");
    expect(ltOutcome.provenance.fallbackReason).toBeNull();
    expect(ltOutcome.provenance.resumeKey).toBe(queue.resumeKey);
    expect(ltOutcome.provenance.sidecarVendor).toBe("apple");
    expect(ltOutcome.provenance.itemCount).toBe(2);
    expect(studioBg3dShotBatchQueueCompletedCount(ltOutcome.queue)).toBe(2);
    // 영속 복구 레코드의 exactKeys 계약 보존 확인
    expect(Object.keys(ltOutcome.queue).sort()).toEqual(["items", "resumeKey", "version"]);
    for (const item of ltOutcome.queue.items) {
      expect(Object.keys(item).sort()).toEqual(["attempts", "shotId", "status"]);
    }

    const glbItems: readonly StudioBg3dSidecarGlbPreflightItem[] = [
      { assetId: "bg-street", profile: "desktop-hero", glbBytes: createMinimalGlbBytes(0) },
    ];
    const glbOutcome = await offloadStudioBg3dShotBatchGlbPreflight(ltOutcome.queue, glbItems, {
      transport,
      nextSequence: seq,
      fallbackExecute: fallbackSpy,
    });
    expect(glbOutcome.dispatch.executionLane).toBe("native64-sidecar");
    expect(glbOutcome.provenance.requestKind).toBe("glb-preflight");
    expect(glbOutcome.dispatch.result.passedCount).toBe(1);
  });

  it("미연결·지연 예산 초과 시 브라우저 워커로 명시적 provenance와 함께 폴백하고 미등록 shotId 및 취소를 지킨다", async () => {
    const queue = createStudioBg3dShotBatchQueue(await plan());
    const shots = [createSampleLtShot("shot-a")];
    const fallbackWorkerResult = { lane: "browser-worker", completedShotIds: ["shot-a"] };

    // 1) 미연결 → browser-worker-fallback
    const disconnected = await offloadStudioBg3dShotBatchLtBake(queue, shots, {
      transport: null,
      advanceQueue: true,
      fallbackExecute: (_req, ctx) => {
        expect(ctx.reason).toBe("sidecar-disconnected");
        return fallbackWorkerResult;
      },
    });
    expect(disconnected.dispatch.executionLane).toBe("browser-worker-fallback");
    expect(disconnected.provenance.fallbackReason).toBe("sidecar-disconnected");
    expect(disconnected.dispatch.result).toBe(fallbackWorkerResult);
    expect(studioBg3dShotBatchQueueCompletedCount(disconnected.queue)).toBe(1);

    // 2) 지연 예산 초과(FLAG_FALLBACK_WEBGPU) → browser-worker-fallback
    const overBudgetTransport: StudioBg3dNativeSidecarTransport = {
      vendor: "apple",
      async sendTsnbPacket(packetBytes) {
        const req = decodeStudioBg3dTsnbPacket(packetBytes);
        return encodeStudioBg3dTsnbPacket({
          ...req,
          kind: "batch3d-lt-bake-response",
          flags: STUDIO_BG3D_TSNB_FLAGS.FALLBACK_WEBGPU,
          actualLatencyUs: 50_000,
          payload: encodeStudioBg3dLtBakeResponsePayload({
            simdBackend: "aarch64-neon",
            totalProcessingUs: 50_000,
            totalActiveInkPixels: 0,
            batchCrc32: 0,
            shots: [],
          }),
        });
      },
    };
    const overBudget = await dispatchStudioBg3dShotBatchQueueToSidecar(
      queue,
      { kind: "lt-bake", shots },
      {
        transport: overBudgetTransport,
        frameBudgetUs: 16_666,
        fallbackExecute: (_req, ctx) => ({ reason: ctx.reason }),
      },
    );
    expect(overBudget.provenance.executionLane).toBe("browser-worker-fallback");
    expect(overBudget.provenance.fallbackReason).toBe("sidecar-latency-budget-exceeded");

    // 3) 큐에 없는 shotId는 즉시 거절
    await expect(
      offloadStudioBg3dShotBatchLtBake(queue, [createSampleLtShot("unknown-shot")], {
        transport: null,
        fallbackExecute: () => fallbackWorkerResult,
      }),
    ).rejects.toThrow(RangeError);

    // 4) AbortSignal은 폴백 없이 AbortError 전파
    const abortController = new AbortController();
    abortController.abort();
    await expect(
      offloadStudioBg3dShotBatchLtBake(queue, shots, {
        transport: null,
        signal: abortController.signal,
        fallbackExecute: () => fallbackWorkerResult,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("실제 컴파일된 Native64 데몬이 존재하면 큐 오프로딩 훅으로 LT/GLB 왕복을 수행한다", async () => {
    const repoRoot = path.resolve(process.cwd());
    const daemonBin = [
      path.join(repoRoot, "crates/target/release/studio-gpu-npu-bridge-daemon"),
      path.join(repoRoot, "crates/target/debug/studio-gpu-npu-bridge-daemon"),
    ].find((candidate) => fs.existsSync(candidate));
    if (!daemonBin) return;

    const daemonTransport: StudioBg3dNativeSidecarTransport = {
      id: "real-daemon-stdio",
      vendor: "apple",
      async sendTsnbPacket(packetBytes) {
        const proc = spawnSync(daemonBin, [], {
          input: Buffer.from(frameStudioBg3dStdioTsnbPacket(packetBytes)),
        });
        if (proc.status !== 0) {
          throw new Error(`데몬 실행 실패: ${proc.stderr.toString("utf8")}`);
        }
        return unframeStudioBg3dStdioTsnbPacket(new Uint8Array(proc.stdout));
      },
    };

    const queue = createStudioBg3dShotBatchQueue(await plan());
    const ltOutcome = await offloadStudioBg3dShotBatchLtBake(
      queue,
      [createSampleLtShot("shot-a", 12, 12), createSampleLtShot("shot-b", 12, 12)],
      {
        transport: daemonTransport,
        frameBudgetUs: 500_000,
        advanceQueue: true,
        fallbackExecute: () => {
          throw new Error("실제 데몬 정상 경로에서 폴백이 호출되면 안 돼요.");
        },
      },
    );
    expect(ltOutcome.provenance.executionLane).toBe("native64-sidecar");
    expect(ltOutcome.dispatch.result.shots).toHaveLength(2);
    expect(studioBg3dShotBatchQueueCompletedCount(ltOutcome.queue)).toBe(2);

    const glbOutcome = await offloadStudioBg3dShotBatchGlbPreflight(
      ltOutcome.queue,
      [{ assetId: "hero-grounded", profile: "desktop-hero", glbBytes: createMinimalGlbBytes(0) }],
      {
        transport: daemonTransport,
        frameBudgetUs: 500_000,
        fallbackExecute: () => {
          throw new Error("실제 데몬 GLB 프리플라이트 정상 경로에서 폴백이 호출되면 안 돼요.");
        },
      },
    );
    expect(glbOutcome.provenance.executionLane).toBe("native64-sidecar");
    expect(glbOutcome.dispatch.result.passedCount).toBe(1);
  });
});
