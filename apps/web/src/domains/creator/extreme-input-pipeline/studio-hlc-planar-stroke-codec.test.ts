import { describe, expect, it } from "vitest";
import {
  StudioHybridLogicalClock,
  StudioPlanarZigZagStrokeCodec,
  compareHlcStamps,
} from "./studio-hlc-planar-stroke-codec";
import {
  StudioCanvas2dOffscreenFallbackBackend,
  decodeFloat16Bits,
} from "./studio-offscreen-canvas2d-fallback-backend";
import { mixKubelkaMunkPigmentRgba8Into } from "./studio-webgpu-spectral-tile-dispatcher";

describe("StudioHybridLogicalClock & StudioPlanarZigZagStrokeCodec", () => {
  it("64비트 HLC 인과율 단조 증가 및 원격 시계 스큐 병합을 보장한다", () => {
    const local = new StudioHybridLogicalClock("seoul-a", 1_765_000_000_000);
    const s1 = local.tick(1_765_000_000_000);
    const s2 = local.tick(1_765_000_000_000);
    expect(compareHlcStamps(s1, s2)).toBeLessThan(0);

    const remoteFuture = { wallMs: 1_765_000_005_000, logical: 12, nodeId: "tokyo-b" };
    const merged = local.receiveRemote(remoteFuture, 1_765_000_000_100);
    expect(merged.wallMs).toBe(1_765_000_005_000);
    expect(merged.logical).toBe(13);
    expect(compareHlcStamps(remoteFuture, merged)).toBeLessThan(0);
  });

  it("2차 차분 평면형 ZigZag-LEB128 코덱이 JSON 대비 10배 이상 압축하며 Q12.4·12비트 필압을 무손실 복원한다", () => {
    const n = 256;
    const x = new Float64Array(n);
    const y = new Float64Array(n);
    const pressure = new Float64Array(n);
    const tiltX = new Float64Array(n);
    const tiltY = new Float64Array(n);
    const dtMs = new Float64Array(n);
    const jsonPoints: Array<Record<string, number>> = [];

    for (let i = 0; i < n; i += 1) {
      x[i] = 40 + i * 1.25;
      y[i] = 80 + i * 0.75;
      pressure[i] = Math.min(1, 0.25 + (i % 64) * 0.01);
      tiltX[i] = 0;
      tiltY[i] = 0;
      dtMs[i] = i === 0 ? 0 : 4.2;
      jsonPoints.push({
        x: x[i]!,
        y: y[i]!,
        pressure: pressure[i]!,
        tiltX: 0,
        tiltY: 0,
        dtMs: dtMs[i]!,
      });
    }

    const codec = new StudioPlanarZigZagStrokeCodec();
    const wire = codec.encodeStroke({
      strokeId: "stk-seoul-01",
      layerId: "lyr-0",
      brushId: 2,
      rgba: 0x1038d8ff,
      hlc: { wallMs: 1_765_000_010_000, logical: 3, nodeId: "seoul-a" },
      points: { count: n, x, y, pressure, tiltX, tiltY, dtMs },
    });

    const jsonBytes = new TextEncoder().encode(
      JSON.stringify({
        strokeId: "stk-seoul-01",
        layerId: "lyr-0",
        brushId: 2,
        rgba: 0x1038d8ff,
        points: jsonPoints,
      }),
    ).byteLength;

    expect(jsonBytes / wire.byteLength).toBeGreaterThanOrEqual(10);

    const decoded = codec.decodeStroke(wire);
    expect(decoded.hasTilt).toBe(false);
    expect(decoded.pointCount).toBe(n);
    expect(decoded.strokeId).toBe("stk-seoul-01");
    for (let i = 0; i < n; i += 1) {
      expect(Math.abs((decoded.x[i] ?? 0) - x[i]!)).toBeLessThanOrEqual(1 / 32);
      expect(Math.abs((decoded.y[i] ?? 0) - y[i]!)).toBeLessThanOrEqual(1 / 32);
      expect(Math.abs((decoded.pressure[i] ?? 0) - pressure[i]!)).toBeLessThanOrEqual(1 / 4095);
    }
  });

  it("코발트 블루와 한자 옐로 다중 획 감산 혼색이 에메랄드 그린(G 우세)을 생성하고 float16/Canvas2D 폴백을 검증한다", () => {
    const mixed = new Uint8Array(4);
    mixKubelkaMunkPigmentRgba8Into(0x10, 0x38, 0xd8, 190, 0xf0, 0xc4, 0x08, 190, mixed, 0);
    expect(mixed[1]).toBeGreaterThan(mixed[0]!);
    expect(mixed[1]).toBeGreaterThan(mixed[2]!);
    expect(mixed[3]).toBeGreaterThan(190);

    expect(decodeFloat16Bits(0x3c00)).toBeCloseTo(1.0, 5);
    expect(decodeFloat16Bits(0x3800)).toBeCloseTo(0.5, 5);
    expect(decodeFloat16Bits(0x0000)).toBe(0);

    const fakeOffscreen = { getContext: () => null } as unknown as OffscreenCanvas;
    const fallback = new StudioCanvas2dOffscreenFallbackBackend(fakeOffscreen);
    const atlas = new Float32Array([0.12, 0.64, 0.28, 1.0]);
    fallback.dispatchComputeWorkgroups(2);
    fallback.presentOffscreenSwapchain(atlas, 1, 1);
    expect(fallback.getDiagnostics().backendKind).toBe("canvas2d-fallback");
    expect(fallback.getDiagnostics().totalGpuComputeDispatches).toBe(2);
    return expect(fallback.readbackGpuPixelRgba(0, 0)).resolves.toEqual([
      expect.closeTo(0.12, 4),
      expect.closeTo(0.64, 4),
      expect.closeTo(0.28, 4),
      1,
    ]);
  });
});
