import { describe, expect, it, vi } from "vitest";

import {
  decodeWave65Packet,
  DesktopNativeGpuNpuDaemonClient,
  encodeWave65Packet,
  startLoopbackGpuNpuBridgeServer,
  WAVE65_IPC_PROTOCOL_VERSION,
  type Wave65IpcPacketKind,
} from "../../apps/desktop-sync/src/native-gpu-npu-bridge-transport";
import { probeDesktopLoopbackBridge } from "../../apps/web/src/domains/creator/runtime-loopback-extensions/desktop-loopback-bridge-transport";

function samplePacket(kind: Wave65IpcPacketKind, summary: string) {
  return decodeWave65Packet(encodeWave65Packet({
    version: WAVE65_IPC_PROTOCOL_VERSION,
    kind,
    vendor: "apple",
    sequence: BigInt(1),
    shm: { handleId: BigInt(0), byteOffset: 0, byteLength: 0 },
    flags: 0,
    frameBudgetUs: 8_333,
    actualLatencyUs: 0,
    payload: new TextEncoder().encode(summary),
  }));
}

describe("데스크톱 브릿지와 웹 엔진 상태 계약", () => {
  it("실제 HTTP 응답을 웹 파서가 읽어 연결 준비 상태를 올바르게 표시한다", async () => {
    // 실제 루프백 HTTP 서버/웹 클라이언트 연결을 사용하고 하드웨어 데몬만 입력 fixture로 분리한다.
    const client = new DesktopNativeGpuNpuDaemonClient();
    let running = true;
    vi.spyOn(client, "isRunning", "get").mockImplementation(() => running);
    const handshake = samplePacket("handshake-response", "vendor=apple;backend=metal3;adapter=Sample desktop;zero_copy=false");
    vi.spyOn(client, "lastNegotiatedPlan", "get").mockReturnValue(handshake.summary);
    vi.spyOn(client, "handshake").mockResolvedValue({ ...handshake, negotiatedSummary: handshake.summary });
    const heartbeat = vi.spyOn(client, "heartbeat").mockResolvedValue(samplePacket("heartbeat", "alive=true"));
    const server = await startLoopbackGpuNpuBridgeServer({ port: 0, client });
    try {
      const config = { baseUrl: server.baseUrl, token: server.token, timeoutMs: 500 };
      const connected = await probeDesktopLoopbackBridge(config);
      if (!connected.connected) throw new Error(connected.fallbackReason);
      expect(connected.health.status).toBe("ok");
      expect(connected.health.protocolVersion).toBe(WAVE65_IPC_PROTOCOL_VERSION);
      expect(connected.health.vendor).toBe("apple");
      expect(connected.health.backend).toBe("metal3");
      expect(connected.health.deviceName).toBe("Sample desktop");
      expect(connected.health.zeroCopyEnabled).toBe(false);

      heartbeat.mockResolvedValueOnce(samplePacket("heartbeat", "alive=false"));
      const unconfirmed = await probeDesktopLoopbackBridge(config);
      expect(unconfirmed).toMatchObject({ connected: false, webgpuFallbackReady: true });

      // 정상 종료 후에는 기존 연결을 재사용하는 사용자에게 준비 완료를 보고하지 않는다.
      running = false;
      const stopped = await probeDesktopLoopbackBridge(config);
      expect(stopped).toMatchObject({ connected: false, webgpuFallbackReady: true });
    } finally {
      await server.close();
      vi.restoreAllMocks();
    }
  });
});
