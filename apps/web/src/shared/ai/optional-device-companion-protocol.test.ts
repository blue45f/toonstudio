import { describe, expect, it } from "vitest";

import {
  COMPANION_PAIRING_SCHEME,
  COMPANION_PAIRING_TTL_MS,
  COMPANION_RELAY_WEBSOCKET_URL,
  GYRO_CAMERA_FRAME_BYTE_LENGTH,
  applyGyroRecenter,
  createCompanionPairingToken,
  createGyroRecenterState,
  decodeAndValidateGyroCameraFrame,
  encodeGyroCameraFrame,
  parseCompanionPairingDeeplink,
  selectCompanionTransport,
  verifyCompanionPairingToken,
} from "./optional-device-companion-protocol";

const TEST_SIGNING_SECRET = "unit-test-hmac-key-for-companion-pairing-only";
const BASE_TIME_MS = 1_796_000_000_000;

describe("optional-device-companion-protocol", () => {
  it("120초 TTL HMAC 서명 toonstudio://pair 딥링크를 발급·파싱·검증한다", async () => {
    const token = await createCompanionPairingToken({
      sessionId: "sess_companion_01",
      shortCode: "482910",
      nonce: "0123456789abcdef0123456789abcdef",
      signingSecret: TEST_SIGNING_SECRET,
      issuedAtMs: BASE_TIME_MS,
    });

    expect(token.deeplinkUrl.startsWith(`${COMPANION_PAIRING_SCHEME}?`)).toBe(true);
    expect(token.expiresAtMs - token.issuedAtMs).toBe(COMPANION_PAIRING_TTL_MS);
    expect(token.shortCode).toBe("482910");

    const parsed = parseCompanionPairingDeeplink(token.deeplinkUrl);
    expect(parsed).not.toBeNull();
    expect(parsed?.sessionId).toBe("sess_companion_01");

    const ok = await verifyCompanionPairingToken(parsed!, TEST_SIGNING_SECRET, BASE_TIME_MS + 30_000);
    expect(ok.valid).toBe(true);
    expect(ok.reason).toBe("ok");
    expect(ok.remainingMs).toBe(90_000);
  });

  it("120초 TTL 만료·위조 서명·IP/포트 수동 주입 딥링크를 모두 거부한다", async () => {
    const token = await createCompanionPairingToken({
      sessionId: "sess_companion_02",
      shortCode: "903112",
      nonce: "fedcba9876543210fedcba9876543210",
      signingSecret: TEST_SIGNING_SECRET,
      issuedAtMs: BASE_TIME_MS,
    });

    const expired = await verifyCompanionPairingToken(
      token,
      TEST_SIGNING_SECRET,
      BASE_TIME_MS + COMPANION_PAIRING_TTL_MS,
    );
    expect(expired.valid).toBe(false);
    expect(expired.reason).toBe("expired");

    const tampered = await verifyCompanionPairingToken(
      { ...token, shortCode: "903113" },
      TEST_SIGNING_SECRET,
      BASE_TIME_MS + 10_000,
    );
    expect(tampered.valid).toBe(false);
    expect(tampered.reason).toBe("invalid_signature");

    const overTtl = await verifyCompanionPairingToken(
      { ...token, expiresAtMs: BASE_TIME_MS + COMPANION_PAIRING_TTL_MS + 1_000 },
      TEST_SIGNING_SECRET,
      BASE_TIME_MS + 10_000,
    );
    expect(overTtl.valid).toBe(false);
    expect(overTtl.reason).toBe("ttl_exceeds_limit");

    const withIpAndPort = `${token.deeplinkUrl}&ip=192.168.0.12&port=8443`;
    expect(parseCompanionPairingDeeplink(withIpAndPort)).toBeNull();
  });

  it("정확히 48바이트 자이로 쿼터니언 가상 카메라 패킷을 인코딩·CRC32 검증·디코딩한다", () => {
    const angleRad = Math.PI / 3;
    const raw = encodeGyroCameraFrame({
      sequence: 42,
      timestampMs: BASE_TIME_MS + 500,
      quaternion: {
        x: 0,
        y: Math.sin(angleRad / 2),
        z: 0,
        w: Math.cos(angleRad / 2),
      },
      fovDeg: 50,
      dollyOffsetMeters: -1.5,
      recenterRequested: false,
      angularVelocityGuarded: true,
    });

    expect(raw.byteLength).toBe(GYRO_CAMERA_FRAME_BYTE_LENGTH);

    const decoded = decodeAndValidateGyroCameraFrame(raw);
    expect(decoded.valid).toBe(true);
    if (decoded.valid) {
      expect(decoded.frame.sequence).toBe(42);
      expect(decoded.frame.fovDeg).toBeCloseTo(50, 4);
      expect(decoded.frame.dollyOffsetMeters).toBeCloseTo(-1.5, 4);
      expect(decoded.frame.recenterRequested).toBe(false);
      expect(decoded.frame.angularVelocityGuarded).toBe(true);
      expect(decoded.frame.quaternion.y).toBeCloseTo(Math.sin(angleRad / 2), 5);
    }

    // 1비트 변조 시 CRC32 즉시 차단
    const corrupted = new Uint8Array(raw);
    corrupted[20] ^= 0x01;
    const badCrc = decodeAndValidateGyroCameraFrame(corrupted);
    expect(badCrc.valid).toBe(false);
    if (!badCrc.valid) {
      expect(badCrc.reason).toBe("crc32_mismatch");
    }

    // 길이 불일치 차단
    const truncated = decodeAndValidateGyroCameraFrame(raw.subarray(0, 40));
    expect(truncated.valid).toBe(false);
    if (!truncated.valid) {
      expect(truncated.reason).toBe("invalid_byte_length");
    }
  });

  it("Recenter 요청 시 누적 드리프트를 원점 쿼터니언(0, 0, 0, 1)으로 정확히 초기화한다", () => {
    const halfAngle = Math.PI / 4;
    const driftedQuat = {
      x: 0,
      y: Math.sin(halfAngle / 2),
      z: 0,
      w: Math.cos(halfAngle / 2),
    };
    const initial = createGyroRecenterState();

    const recentered = applyGyroRecenter(initial, {
      sequence: 10,
      timestampMs: BASE_TIME_MS + 1000,
      quaternion: driftedQuat,
      fovDeg: 45,
      dollyOffsetMeters: 0,
      recenterRequested: true,
      angularVelocityGuarded: false,
    });

    expect(recentered.nextState.recenterCount).toBe(1);
    expect(recentered.nextState.lastRecenteredAtMs).toBe(BASE_TIME_MS + 1000);
    expect(recentered.relativeQuaternion.x).toBeCloseTo(0, 5);
    expect(recentered.relativeQuaternion.y).toBeCloseTo(0, 5);
    expect(recentered.relativeQuaternion.z).toBeCloseTo(0, 5);
    expect(recentered.relativeQuaternion.w).toBeCloseTo(1, 5);
  });

  it("보조 기기 미연결 시 단독 모드를 유지하고, WebRTC STUN 차단 시 realtime.toonstudio.cloud 좌표 릴레이로 자동 전환한다", () => {
    const standalone = selectCompanionTransport({
      companionOptedIn: false,
      webrtcSupported: true,
      webrtcStunReachable: true,
      websocketSupported: true,
    });
    expect(standalone.mode).toBe("standalone_disabled");
    expect(standalone.requiresCompanion).toBe(false);

    const p2p = selectCompanionTransport({
      companionOptedIn: true,
      webrtcSupported: true,
      webrtcStunReachable: true,
      websocketSupported: true,
    });
    expect(p2p.mode).toBe("webrtc_p2p_datachannel");
    expect(p2p.fallbackEndpointUrl).toBe(COMPANION_RELAY_WEBSOCKET_URL);
    expect(p2p.relayCoordinatesOnly).toBe(true);

    const relayFallback = selectCompanionTransport({
      companionOptedIn: true,
      webrtcSupported: true,
      webrtcStunReachable: false,
      websocketSupported: true,
    });
    expect(relayFallback.mode).toBe("websocket_coordinate_relay");
    expect(relayFallback.endpointUrl).toBe(COMPANION_RELAY_WEBSOCKET_URL);
    expect(relayFallback.relayCoordinatesOnly).toBe(true);
    expect(relayFallback.requiresCompanion).toBe(false);
  });
});
