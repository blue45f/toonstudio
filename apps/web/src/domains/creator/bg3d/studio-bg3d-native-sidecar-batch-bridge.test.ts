import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  STUDIO_BG3D_GLB_PREFLIGHT_PROFILE_BUDGETS,
  STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK,
  STUDIO_BG3D_LT_OUTPUT_FLAGS,
  STUDIO_BG3D_TSNB_FLAGS,
  STUDIO_BG3D_TSNB_MAX_CONTROL_PAYLOAD_BYTES,
  STUDIO_BG3D_TSNB_PROTOCOL_VERSION,
  StudioBg3dSidecarProtocolError,
  computeStudioBg3dTsnbCrc32,
  createStudioBg3dLoopbackSidecarTransport,
  createStudioBg3dSidecarSequenceCounter,
  decodeStudioBg3dGlbPreflightRequestPayload,
  decodeStudioBg3dGlbPreflightResponsePayload,
  decodeStudioBg3dGlbViolationNames,
  decodeStudioBg3dLtBakeRequestPayload,
  decodeStudioBg3dLtBakeResponsePayload,
  decodeStudioBg3dTsnbPacket,
  dispatchStudioBg3dBatchToSidecar,
  encodeStudioBg3dGlbPreflightRequestPayload,
  encodeStudioBg3dGlbPreflightResponsePayload,
  encodeStudioBg3dLtBakeRequestPayload,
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

function createSampleLtShot(shotId: string, width = 8, height = 8): StudioBg3dSidecarLtShotInput {
  const pixels = width * height;
  const colorRgba = new Uint8Array(pixels * 4);
  const depthF32 = new Float32Array(pixels);
  const normalRgba = new Uint8Array(pixels * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const off = idx * 4;
      const inFg = x >= 2 && x <= width - 3 && y >= 2 && y <= height - 3;
      colorRgba[off] = inFg ? 210 : 120;
      colorRgba[off + 1] = inFg ? 175 : 140;
      colorRgba[off + 2] = inFg ? 130 : 185;
      colorRgba[off + 3] = 255;
      depthF32[idx] = inFg ? 0.25 : 0.9;
      if (inFg && x >= Math.floor(width / 2)) {
        normalRgba.set([255, 128, 128, 255], off);
      } else {
        normalRgba.set([128, 128, 255, 255], off);
      }
    }
  }
  return {
    shotId,
    width,
    height,
    windowX: 0,
    windowY: 0,
    depthThreshold: 0.05,
    creaseAngleDeg: 35,
    lineStrength: 1,
    hiddenLineRemoval: true,
    toneMode: "cel",
    toneLevels: 4,
    toneOpacityU8: 204,
    toneFrequency: 12,
    toneAngleDeg: 45,
    inkColorRgb: [18, 22, 30],
    outputFlags: STUDIO_BG3D_LT_OUTPUT_FLAGS.COMPOSITE_RGBA | STUDIO_BG3D_LT_OUTPUT_FLAGS.LINE_RGBA,
    colorRgba,
    depthF32,
    normalRgba,
  };
}

function createMinimalGlbBytes(minY: number, height = 1.6): Uint8Array {
  const maxY = minY + height;
  const verts = [-0.5, minY, 0, 0.5, minY, 0, 0, maxY, 0];
  const bin = new Uint8Array(verts.length * 4);
  const bv = new DataView(bin.buffer);
  for (let i = 0; i < verts.length; i += 1) bv.setFloat32(i * 4, verts[i]!, true);
  const jsonText = JSON.stringify({
    asset: { version: "2.0" },
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.byteLength }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [-0.5, minY, 0],
        max: [0.5, maxY, 0],
      },
    ],
    materials: [{ name: "mat" }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
  });
  const enc = new TextEncoder().encode(jsonText);
  const jsonPad = (4 - (enc.byteLength & 3)) & 3;
  const jsonChunk = new Uint8Array(enc.byteLength + jsonPad);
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
  const binHeader = 20 + jsonChunk.byteLength;
  v.setUint32(binHeader, bin.byteLength, true);
  v.setUint32(binHeader + 4, 0x004e4942, true);
  glb.set(bin, binHeader + 8);
  return glb;
}

function createVariedMultishotLtInput(
  index: number,
  width: number,
  height: number,
): StudioBg3dSidecarLtShotInput {
  const pixels = width * height;
  const colorRgba = new Uint8Array(pixels * 4);
  const depthF32 = new Float32Array(pixels);
  const normalRgba = new Uint8Array(pixels * 4);
  const marginX = Math.min(Math.floor(width / 3), Math.floor(width / 8) + (index % 5) * 2);
  const marginY = Math.min(Math.floor(height / 3), Math.floor(height / 8) + (index % 4) * 2);
  const splitX = Math.floor(width / 2) - 4 + (index % 5) * 2;
  const accent = (index * 17) % 64;
  for (let y = 0; y < height; y += 1) {
    const inY = y >= marginY && y < height - marginY;
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const off = idx * 4;
      const inFg = inY && x >= marginX && x < width - marginX;
      colorRgba[off] = inFg ? Math.min(255, 180 + accent) : 120 + Math.floor(accent / 3);
      colorRgba[off + 1] = inFg ? Math.max(0, 175 - Math.floor(accent / 3)) : 145;
      colorRgba[off + 2] = inFg ? Math.min(255, 135 + Math.floor(accent / 2)) : 185;
      colorRgba[off + 3] = 255;
      depthF32[idx] = inFg ? 0.22 + (index % 4) * 0.03 : 0.91;
      if (inFg && x >= splitX) {
        normalRgba.set([245, 132, 128, 255], off);
      } else {
        normalRgba.set([128, 128, 255, 255], off);
      }
    }
  }
  const toneModes = ["cel", "screentone", "flat", "none"] as const;
  return {
    shotId: `multicore-cut-${String(index).padStart(2, "0")}`,
    width,
    height,
    windowX: index * 7,
    windowY: index * 5,
    depthThreshold: 0.05,
    creaseAngleDeg: 32 + (index % 4) * 4,
    lineStrength: 0.95,
    hiddenLineRemoval: index % 3 !== 0,
    toneMode: toneModes[index % toneModes.length]!,
    toneLevels: 4,
    toneOpacityU8: 204,
    toneFrequency: 12 + (index % 3) * 2,
    toneAngleDeg: 30 + (index % 4) * 15,
    inkColorRgb: [18, 22, 30],
    outputFlags:
      STUDIO_BG3D_LT_OUTPUT_FLAGS.COMPOSITE_RGBA |
      STUDIO_BG3D_LT_OUTPUT_FLAGS.LINE_RGBA |
      STUDIO_BG3D_LT_OUTPUT_FLAGS.TONE_RGBA,
    colorRgba,
    depthF32,
    normalRgba,
  };
}

function computeExpectedLtBatchCrc32(result: StudioBg3dSidecarLtBakeBatchResult): number {
  const feed = new Uint8Array(result.shots.length * 12);
  const view = new DataView(feed.buffer);
  result.shots.forEach((shot, index) => {
    const off = index * 12;
    view.setUint32(off, shot.lineLayerCrc32 >>> 0, true);
    view.setUint32(off + 4, shot.toneLayerCrc32 >>> 0, true);
    view.setUint32(off + 8, shot.compositeCrc32 >>> 0, true);
  });
  return computeStudioBg3dTsnbCrc32(feed);
}

function computeExpectedGlbBatchCrc32(result: StudioBg3dSidecarGlbPreflightBatchResult): number {
  const feed = new Uint8Array(result.items.length * 8);
  const view = new DataView(feed.buffer);
  result.items.forEach((item, index) => {
    const off = index * 8;
    view.setUint32(off, item.glbCrc32 >>> 0, true);
    view.setUint32(off + 4, item.violationMask >>> 0, true);
  });
  return computeStudioBg3dTsnbCrc32(feed);
}

interface DaemonSelfTestMulticorePayload {
  readonly ok: boolean;
  readonly lt_bake: { readonly shot_count: number };
  readonly glb_preflight: { readonly item_count: number };
  readonly multicore_benchmark: {
    readonly shot_count: number;
    readonly width: number;
    readonly height: number;
    readonly hardware_threads: number;
    readonly single_thread_us: number;
    readonly parallel_us: number;
    readonly speedup_ratio: number;
    readonly crc32_parity: boolean;
  };
}

function resolveCompiledDaemonBinary(): string | undefined {
  const repoRoot = path.resolve(process.cwd());
  const candidates = [
    path.join(repoRoot, "crates/target/release/studio-gpu-npu-bridge-daemon"),
    path.join(repoRoot, "crates/target/debug/studio-gpu-npu-bridge-daemon"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function createRealDaemonTransport(daemonBin: string): StudioBg3dNativeSidecarTransport {
  return {
    id: "real-rust-daemon-stdio",
    vendor: "apple",
    async sendTsnbPacket(packetBytes) {
      const framedIn = frameStudioBg3dStdioTsnbPacket(packetBytes);
      const proc = spawnSync(daemonBin, [], { input: Buffer.from(framedIn) });
      if (proc.status !== 0) {
        throw new Error(`데몬 실행 실패(exit=${String(proc.status)}): ${proc.stderr.toString("utf8")}`);
      }
      return unframeStudioBg3dStdioTsnbPacket(new Uint8Array(proc.stdout));
    },
  };
}

describe("studio-bg3d-native-sidecar-batch-bridge", () => {
  it("IEEE CRC-32 및 TSNB 패킷 와이어 레이아웃이 Rust 크레이트 골든 벡터와 일치한다", () => {
    expect(computeStudioBg3dTsnbCrc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(computeStudioBg3dTsnbCrc32(new Uint8Array())).toBe(0);

    const encoded = encodeStudioBg3dTsnbPacket({
      version: STUDIO_BG3D_TSNB_PROTOCOL_VERSION,
      kind: "frame-submit",
      vendor: "nvidia",
      sequence: BigInt(7),
      shm: { handleId: BigInt("0x1122334455667788"), byteOffset: 256, byteLength: 65_536 },
      flags: STUDIO_BG3D_TSNB_FLAGS.ZERO_COPY_SHM | STUDIO_BG3D_TSNB_FLAGS.MULTI_FRAME_GEN,
      frameBudgetUs: 8_333,
      actualLatencyUs: 2_400,
      payload: new TextEncoder().encode("W65"),
    });
    expect(encoded.byteLength).toBe(55);
    const decoded = decodeStudioBg3dTsnbPacket(encoded);
    expect(decoded.vendor).toBe("nvidia");
    expect(decoded.sequence).toBe(BigInt(7));
    expect(decoded.shm.handleId).toBe(BigInt("0x1122334455667788"));

    // 1바이트 변조 시 CRC-32 불일치를 검출해야 한다.
    const corrupted = encoded.slice();
    corrupted[49]! ^= 0x01;
    expect(() => decodeStudioBg3dTsnbPacket(corrupted)).toThrow(StudioBg3dSidecarProtocolError);

    // 일반 제어 패킷은 64KiB 초과를 거부하지만 Batch3d 패킷은 확장 상한을 허용한다.
    expect(() =>
      encodeStudioBg3dTsnbPacket({
        version: STUDIO_BG3D_TSNB_PROTOCOL_VERSION,
        kind: "heartbeat",
        vendor: "apple",
        sequence: BigInt(2),
        shm: { handleId: BigInt(0), byteOffset: 0, byteLength: 0 },
        flags: 0,
        frameBudgetUs: 8_333,
        actualLatencyUs: 0,
        payload: new Uint8Array(STUDIO_BG3D_TSNB_MAX_CONTROL_PAYLOAD_BYTES + 1),
      }),
    ).toThrow(StudioBg3dSidecarProtocolError);

    const largeBatchPacket = encodeStudioBg3dTsnbPacket({
      version: STUDIO_BG3D_TSNB_PROTOCOL_VERSION,
      kind: "batch3d-lt-bake-request",
      vendor: "apple",
      sequence: BigInt(3),
      shm: { handleId: BigInt(0), byteOffset: 0, byteLength: 0 },
      flags: 0,
      frameBudgetUs: 16_666,
      actualLatencyUs: 0,
      payload: new Uint8Array(STUDIO_BG3D_TSNB_MAX_CONTROL_PAYLOAD_BYTES + 256),
    });
    expect(decodeStudioBg3dTsnbPacket(largeBatchPacket).kind).toBe("batch3d-lt-bake-request");
  });

  it("B3LT/R3LT 및 B3GP/R3GP 바이너리 페이로드와 stdio 프레이밍이 무손실 왕복한다", () => {
    const shots = [createSampleLtShot("cut-01"), createSampleLtShot("cut-02")];
    const reqBytes = encodeStudioBg3dLtBakeRequestPayload(shots);
    const decodedShots = decodeStudioBg3dLtBakeRequestPayload(reqBytes);
    expect(decodedShots).toHaveLength(2);
    expect(decodedShots[0]!.shotId).toBe("cut-01");
    expect(decodedShots[0]!.depthF32[0]).toBeCloseTo(0.9, 5);

    const mockLtResult: StudioBg3dSidecarLtBakeBatchResult = {
      simdBackend: "aarch64-neon",
      totalProcessingUs: 145,
      totalActiveInkPixels: 64,
      batchCrc32: 0x1234abcd,
      shots: [
        {
          shotId: "cut-01",
          width: 8,
          height: 8,
          processingUs: 72,
          activeInkPixels: 32,
          silhouettePixels: 20,
          creasePixels: 12,
          lineLayerCrc32: 0x11112222,
          toneLayerCrc32: 0x33334444,
          compositeCrc32: 0x55556666,
          compositeRgba: new Uint8Array([10, 20, 30, 255]),
          lineRgba: new Uint8Array([1, 2, 3, 255]),
          toneRgba: new Uint8Array(),
        },
      ],
    };
    const respBytes = encodeStudioBg3dLtBakeResponsePayload(mockLtResult);
    expect(decodeStudioBg3dLtBakeResponsePayload(respBytes)).toEqual(mockLtResult);

    const glbItems: readonly StudioBg3dSidecarGlbPreflightItem[] = [
      {
        assetId: "hero-a",
        profile: "desktop-hero",
        declaredMaxTextureDim: 2_048,
        declaredTextureVramBytes: 16 * 1024 * 1024,
        glbBytes: createMinimalGlbBytes(0),
      },
    ];
    const glbReq = encodeStudioBg3dGlbPreflightRequestPayload(glbItems);
    expect(decodeStudioBg3dGlbPreflightRequestPayload(glbReq)).toEqual(glbItems);

    const glbRespModel: StudioBg3dSidecarGlbPreflightBatchResult = {
      passedCount: 1,
      failedCount: 0,
      totalProcessingUs: 54,
      batchCrc32: 0xdeadbeef,
      items: [
        {
          assetId: "hero-a",
          profile: "desktop-hero",
          passed: true,
          violationMask: 0,
          violations: [],
          fileBytes: glbItems[0]!.glbBytes.byteLength,
          triangleCount: 1,
          drawCallCount: 1,
          materialCount: 1,
          maxTextureDimension: 2_048,
          estimatedTextureVramBytes: 16 * 1024 * 1024,
          boundsMin: [-0.5, 0, 0],
          boundsMax: [0.5, 1.5, 0],
          groundYOffsetMeters: 0,
          glbCrc32: computeStudioBg3dTsnbCrc32(glbItems[0]!.glbBytes),
          processingUs: 54,
        },
      ],
    };
    const glbRespBytes = encodeStudioBg3dGlbPreflightResponsePayload(glbRespModel);
    expect(decodeStudioBg3dGlbPreflightResponsePayload(glbRespBytes)).toEqual(glbRespModel);

    const framed = frameStudioBg3dStdioTsnbPacket(respBytes);
    expect(unframeStudioBg3dStdioTsnbPacket(framed)).toEqual(respBytes);
    expect(STUDIO_BG3D_GLB_PREFLIGHT_PROFILE_BUDGETS["webtoon-scene-cluster"].maxTriangles).toBe(40_000);
    expect(
      decodeStudioBg3dGlbViolationNames(
        STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.GROUND_Y_OFFSET |
          STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.TRIANGLES_OVER_BUDGET,
      ),
    ).toEqual(["ground-y-offset", "triangles-over-budget"]);
  });

  it("미연결·지연 예산 초과(FLAG_FALLBACK_WEBGPU)·타임아웃·CRC 오류 시 명시적 출처로 안전 폴백한다", async () => {
    const seq = createStudioBg3dSidecarSequenceCounter(BigInt(10));
    const request = { kind: "lt-bake" as const, shots: [createSampleLtShot("cut-fallback")] };
    const fallbackStub: StudioBg3dSidecarLtBakeBatchResult = {
      simdBackend: "browser-worker-scalar",
      totalProcessingUs: 900,
      totalActiveInkPixels: 18,
      batchCrc32: 0x9999,
      shots: [],
    };

    // 1) 사이드카 미연결 → browser-worker-fallback
    const disconnected = await dispatchStudioBg3dBatchToSidecar(request, {
      transport: null,
      fallbackExecute: () => fallbackStub,
      nextSequence: seq,
    });
    expect(disconnected.executionLane).toBe("browser-worker-fallback");
    expect(disconnected.fallbackReason).toBe("sidecar-disconnected");
    expect(disconnected.result).toBe(fallbackStub);

    // 2) FLAG_FALLBACK_WEBGPU 설정 응답 → sidecar-latency-budget-exceeded
    const flaggedTransport: StudioBg3dNativeSidecarTransport = {
      vendor: "apple",
      async sendTsnbPacket(packetBytes) {
        const req = decodeStudioBg3dTsnbPacket(packetBytes);
        return encodeStudioBg3dTsnbPacket({
          ...req,
          kind: "batch3d-lt-bake-response",
          flags: STUDIO_BG3D_TSNB_FLAGS.FALLBACK_WEBGPU,
          actualLatencyUs: 25_000,
          payload: encodeStudioBg3dLtBakeResponsePayload(fallbackStub),
        });
      },
    };
    const overBudget = await dispatchStudioBg3dBatchToSidecar(request, {
      transport: flaggedTransport,
      frameBudgetUs: 16_666,
      fallbackExecute: () => fallbackStub,
      nextSequence: seq,
    });
    expect(overBudget.executionLane).toBe("browser-worker-fallback");
    expect(overBudget.fallbackReason).toBe("sidecar-latency-budget-exceeded");

    // 3) 타임아웃 → timeout
    const slowTransport = createStudioBg3dLoopbackSidecarTransport({
      sendFrame: () => new Promise<Uint8Array>(() => undefined),
    });
    const timedOut = await dispatchStudioBg3dBatchToSidecar(request, {
      transport: slowTransport,
      timeoutMs: 15,
      fallbackExecute: () => fallbackStub,
      nextSequence: seq,
    });
    expect(timedOut.executionLane).toBe("browser-worker-fallback");
    expect(timedOut.fallbackReason).toBe("timeout");

    // 4) CRC 손상 → protocol-or-crc-error
    const corruptTransport: StudioBg3dNativeSidecarTransport = {
      async sendTsnbPacket(packetBytes) {
        const raw = packetBytes.slice();
        raw[raw.byteLength - 1]! ^= 0xff;
        return raw;
      },
    };
    const corrupted = await dispatchStudioBg3dBatchToSidecar(request, {
      transport: corruptTransport,
      fallbackExecute: () => fallbackStub,
      nextSequence: seq,
    });
    expect(corrupted.executionLane).toBe("browser-worker-fallback");
    expect(corrupted.fallbackReason).toBe("protocol-or-crc-error");

    // 5) AbortSignal 취소 시 폴백하지 않고 AbortError를 전파한다.
    const abortController = new AbortController();
    abortController.abort();
    await expect(
      dispatchStudioBg3dBatchToSidecar(request, {
        transport: flaggedTransport,
        fallbackExecute: () => fallbackStub,
        signal: abortController.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("실제 컴파일된 Rust 데몬(studio-gpu-npu-bridge-daemon)과 TSNB 배치 패킷을 바이트-정확히 왕복 실행한다", async () => {
    const daemonBin = resolveCompiledDaemonBinary();
    if (!daemonBin) {
      return;
    }

    const daemonTransport = createRealDaemonTransport(daemonBin);

    const seq = createStudioBg3dSidecarSequenceCounter(BigInt(1));
    const ltOutcome = await dispatchStudioBg3dBatchToSidecar(
      {
        kind: "lt-bake",
        shots: [createSampleLtShot("daemon-shot-cel", 16, 16)],
      },
      {
        transport: daemonTransport,
        frameBudgetUs: 500_000,
        nextSequence: seq,
        fallbackExecute: () => {
          throw new Error("네이티브 사이드카 정상 경로에서 폴백이 호출되면 안 돼요.");
        },
      },
    );
    expect(ltOutcome.executionLane).toBe("native64-sidecar");
    expect(ltOutcome.result.shots).toHaveLength(1);
    expect(ltOutcome.result.totalActiveInkPixels).toBeGreaterThan(0);
    expect(ltOutcome.result.shots[0]!.compositeRgba.byteLength).toBe(16 * 16 * 4);
    expect(computeStudioBg3dTsnbCrc32(ltOutcome.result.shots[0]!.compositeRgba)).toBe(
      ltOutcome.result.shots[0]!.compositeCrc32,
    );

    const glbOutcome = await dispatchStudioBg3dBatchToSidecar(
      {
        kind: "glb-preflight",
        items: [
          {
            assetId: "daemon-hero-grounded",
            profile: "desktop-hero",
            declaredMaxTextureDim: 2_048,
            declaredTextureVramBytes: 16 * 1024 * 1024,
            glbBytes: createMinimalGlbBytes(0.0, 1.75),
          },
          {
            assetId: "daemon-prop-floating",
            profile: "webtoon-scene-cluster",
            declaredMaxTextureDim: 2_048,
            declaredTextureVramBytes: 64 * 1024 * 1024,
            glbBytes: createMinimalGlbBytes(0.18, 1.0),
          },
        ],
      },
      {
        transport: daemonTransport,
        frameBudgetUs: 500_000,
        nextSequence: seq,
        fallbackExecute: () => {
          throw new Error("네이티브 GLB 프리플라이트 정상 경로에서 폴백이 호출되면 안 돼요.");
        },
      },
    );
    expect(glbOutcome.executionLane).toBe("native64-sidecar");
    expect(glbOutcome.result.passedCount).toBe(1);
    expect(glbOutcome.result.failedCount).toBe(1);
    expect(glbOutcome.result.items[0]!.passed).toBe(true);
    expect(glbOutcome.result.items[1]!.passed).toBe(false);
    expect(glbOutcome.result.items[1]!.violations).toContain("ground-y-offset");
    expect(glbOutcome.result.items[1]!.violations).toContain("texture-dim-over-budget");
    expect(glbOutcome.result.items[1]!.violations).toContain("texture-vram-over-budget");
  });

  it("컴파일된 릴리스 데몬과 12샷 멀티샷 LT·대량 GLB TSNB 왕복에서 순서 보존·CRC-32 무결성·처리 시간·셀프 벤치마크를 검증한다", async () => {
    const daemonBin = resolveCompiledDaemonBinary();
    if (!daemonBin) {
      return;
    }

    const daemonTransport = createRealDaemonTransport(daemonBin);
    const seq = createStudioBg3dSidecarSequenceCounter(BigInt(100));
    const shots = Array.from({ length: 12 }, (_, index) => createVariedMultishotLtInput(index, 64, 64));

    const firstLt = await dispatchStudioBg3dBatchToSidecar(
      { kind: "lt-bake", shots },
      {
        transport: daemonTransport,
        frameBudgetUs: 2_000_000,
        nextSequence: seq,
        fallbackExecute: () => {
          throw new Error("멀티코어 12샷 LT 왕복에서 폴백이 호출되면 안 돼요.");
        },
      },
    );
    const secondLt = await dispatchStudioBg3dBatchToSidecar(
      { kind: "lt-bake", shots },
      {
        transport: daemonTransport,
        frameBudgetUs: 2_000_000,
        nextSequence: seq,
        fallbackExecute: () => {
          throw new Error("멀티코어 12샷 LT 반복 왕복에서 폴백이 호출되면 안 돼요.");
        },
      },
    );

    expect(firstLt.executionLane).toBe("native64-sidecar");
    expect(secondLt.executionLane).toBe("native64-sidecar");
    expect(firstLt.result.shots).toHaveLength(12);
    expect(firstLt.result.shots.map((shot) => shot.shotId)).toEqual(shots.map((shot) => shot.shotId));
    expect(firstLt.result.batchCrc32).toBe(computeExpectedLtBatchCrc32(firstLt.result));
    expect(secondLt.result.batchCrc32).toBe(firstLt.result.batchCrc32);
    expect(secondLt.result.totalActiveInkPixels).toBe(firstLt.result.totalActiveInkPixels);
    expect(firstLt.result.totalProcessingUs).toBeGreaterThan(0);
    expect(firstLt.result.totalProcessingUs).toBeLessThan(2_000_000);
    expect(firstLt.roundTripUs).toBeGreaterThan(0);

    for (let i = 0; i < shots.length; i += 1) {
      const a = firstLt.result.shots[i]!;
      const b = secondLt.result.shots[i]!;
      expect(a.compositeRgba.byteLength).toBe(64 * 64 * 4);
      expect(a.lineRgba.byteLength).toBe(64 * 64 * 4);
      expect(a.toneRgba.byteLength).toBe(64 * 64 * 4);
      expect(computeStudioBg3dTsnbCrc32(a.compositeRgba)).toBe(a.compositeCrc32);
      expect(computeStudioBg3dTsnbCrc32(a.lineRgba)).toBe(a.lineLayerCrc32);
      expect(computeStudioBg3dTsnbCrc32(a.toneRgba)).toBe(a.toneLayerCrc32);
      expect(b.compositeCrc32).toBe(a.compositeCrc32);
      expect(b.lineLayerCrc32).toBe(a.lineLayerCrc32);
      expect(b.toneLayerCrc32).toBe(a.toneLayerCrc32);
      expect(b.compositeRgba).toEqual(a.compositeRgba);
    }

    const glbItems: readonly StudioBg3dSidecarGlbPreflightItem[] = Array.from({ length: 12 }, (_, index) => {
      if (index % 3 === 0) {
        return {
          assetId: `multicore-glb-ok-${String(index).padStart(2, "0")}`,
          profile: "desktop-hero",
          declaredMaxTextureDim: 2_048,
          declaredTextureVramBytes: 32 * 1024 * 1024,
          glbBytes: createMinimalGlbBytes(0.0, 1.6 + index * 0.05),
        };
      }
      if (index % 3 === 1) {
        return {
          assetId: `multicore-glb-float-${String(index).padStart(2, "0")}`,
          profile: "mobile-hero",
          declaredMaxTextureDim: 1_024,
          declaredTextureVramBytes: 16 * 1024 * 1024,
          glbBytes: createMinimalGlbBytes(0.15 + index * 0.01, 1.2),
        };
      }
      return {
        assetId: `multicore-glb-corrupt-${String(index).padStart(2, "0")}`,
        profile: "webtoon-scene-cluster",
        declaredMaxTextureDim: 512,
        declaredTextureVramBytes: 4 * 1024 * 1024,
        glbBytes: new TextEncoder().encode(`INVALID_GLB_${String(index)}`),
      };
    });

    const firstGlb = await dispatchStudioBg3dBatchToSidecar(
      { kind: "glb-preflight", items: glbItems },
      {
        transport: daemonTransport,
        frameBudgetUs: 2_000_000,
        nextSequence: seq,
        fallbackExecute: () => {
          throw new Error("멀티코어 12건 GLB 프리플라이트 왕복에서 폴백이 호출되면 안 돼요.");
        },
      },
    );
    const secondGlb = await dispatchStudioBg3dBatchToSidecar(
      { kind: "glb-preflight", items: glbItems },
      {
        transport: daemonTransport,
        frameBudgetUs: 2_000_000,
        nextSequence: seq,
        fallbackExecute: () => {
          throw new Error("멀티코어 12건 GLB 반복 왕복에서 폴백이 호출되면 안 돼요.");
        },
      },
    );

    expect(firstGlb.executionLane).toBe("native64-sidecar");
    expect(secondGlb.executionLane).toBe("native64-sidecar");
    expect(firstGlb.result.passedCount).toBe(4);
    expect(firstGlb.result.failedCount).toBe(8);
    expect(firstGlb.result.items.map((item) => item.assetId)).toEqual(glbItems.map((item) => item.assetId));
    expect(firstGlb.result.batchCrc32).toBe(computeExpectedGlbBatchCrc32(firstGlb.result));
    expect(secondGlb.result.batchCrc32).toBe(firstGlb.result.batchCrc32);
    expect(firstGlb.result.totalProcessingUs).toBeGreaterThan(0);

    for (let i = 0; i < glbItems.length; i += 1) {
      const item = firstGlb.result.items[i]!;
      expect(item.glbCrc32).toBe(computeStudioBg3dTsnbCrc32(glbItems[i]!.glbBytes));
      if (i % 3 === 0) {
        expect(item.passed).toBe(true);
      } else if (i % 3 === 1) {
        expect(item.passed).toBe(false);
        expect(item.violations).toContain("ground-y-offset");
      } else {
        expect(item.passed).toBe(false);
        expect(item.violations).toContain("invalid-glb-header");
      }
    }

    const selfTestProc = spawnSync(daemonBin, ["--batch3d-self-test"], { encoding: "utf8" });
    expect(selfTestProc.status).toBe(0);
    const parsed = JSON.parse(selfTestProc.stdout.trim()) as DaemonSelfTestMulticorePayload;
    expect(parsed.ok).toBe(true);
    expect(parsed.lt_bake.shot_count).toBe(2);
    expect(parsed.glb_preflight.item_count).toBe(2);
    expect(parsed.multicore_benchmark.shot_count).toBe(16);
    expect(parsed.multicore_benchmark.width).toBe(256);
    expect(parsed.multicore_benchmark.height).toBe(256);
    expect(parsed.multicore_benchmark.hardware_threads).toBeGreaterThanOrEqual(1);
    expect(parsed.multicore_benchmark.single_thread_us).toBeGreaterThan(0);
    expect(parsed.multicore_benchmark.parallel_us).toBeGreaterThan(0);
    expect(parsed.multicore_benchmark.speedup_ratio).toBeGreaterThan(0);
    expect(parsed.multicore_benchmark.crc32_parity).toBe(true);
  });
});
