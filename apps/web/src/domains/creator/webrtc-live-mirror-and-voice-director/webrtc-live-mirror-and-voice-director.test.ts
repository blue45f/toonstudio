// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MIN_CANVAS_VIEWPORT_RATIO,
  PRECISION_INKING_MIN_VIEWPORT_RATIO,
  QR_PAIRING_PROTOCOL_PREFIX,
  STYLUS_DATAGRAM_BYTES,
  StudioWebRtcMirrorAndVoicePanel,
  VECTOR_BROADCAST_MAX_KBPS,
  VOICE_CONFIDENCE_THRESHOLD,
  WEBRTC_DUAL_CHANNEL_TOPOLOGY,
  buildReaderPulseAndSafeLayout,
  createStylusStreamFilter,
  decodeStylusDatagram,
  decodeWebRtcQrPairingOffer,
  encodeStylusDatagram,
  encodeWebRtcQrPairingOffer,
  evaluateNonBiometricAdaptiveChrome,
  findSafeBalloonSlot,
  hmacSha256Hex,
  ingestStylusDatagram,
  packVectorStrokeBroadcastChunk,
  parseVoiceStudioCommand,
  planPublicWebRtcCdnRelay,
  resolveCompanionDeviceMode,
  sha256Hex,
  unpackVectorStrokeBroadcastChunk,
  type CutReaderPulseSample,
  type StylusDatagramPacket,
  type VectorBroadcastPoint,
  type WebRtcQrPairingOfferInput,
} from "./index";

afterEach(() => { cleanup(); });

const SIGNING_SECRET = "toonstudio-test-secret-key-2026";
const BASE_NOW_MS = 1_764_576_000_000;

function makeOfferInput(overrides?: Partial<WebRtcQrPairingOfferInput>): WebRtcQrPairingOfferInput {
  return {
    sessionId: "sess-alpha-01",
    hostPeerId: "host-mac-studio",
    roomCode: "TS-4101",
    sdpFingerprint: "sha-256:AA:BB:CC:DD:EE:FF:00:11",
    iceCandidatesSummary: ["host:udp:192.168.0.10", "srflx:udp:direct"],
    issuedAtMs: BASE_NOW_MS,
    ttlMs: 120_000,
    hostDeviceName: "Mac Studio",
    initialOrientation: "portrait",
    ...overrides,
  };
}

function makeStylusPacket(overrides?: Partial<StylusDatagramPacket>): StylusDatagramPacket {
  return {
    seq: 1, timestampMs: 42_000, phase: "move", isEraserEnd: false, pointerId: 7,
    xNorm: 0.425, yNorm: 0.712, pressure: 0.68, tiltXDeg: 24.5, tiltYDeg: -18.25, barrelRollDeg: 132.4,
    ...overrides,
  };
}

function makeStrokePoints(count: number, hz: number): readonly VectorBroadcastPoint[] {
  const stepMs = Math.max(1, Math.round(1000 / hz));
  return Array.from({ length: count }, (_, idx) => ({
    x: 100 + idx * 2.5,
    y: 180 + Math.sin(idx * 0.2) * 14,
    pressure: 0.25 + ((idx % 12) * 0.05),
    timestampMs: idx * stepMs,
  }));
}

const SAMPLE_CUTS: readonly CutReaderPulseSample[] = [
  { cutIndex: 1, cutId: "c1", avgDwellSec: 2.8, dropOffRatePct: 3.1, replayRatePct: 6.2, reactionCount: 25 },
  { cutIndex: 2, cutId: "c2", avgDwellSec: 1.0, dropOffRatePct: 17.5, replayRatePct: 1.4, reactionCount: 8 },
  { cutIndex: 3, cutId: "c3", avgDwellSec: 5.1, dropOffRatePct: 3.4, replayRatePct: 26.0, reactionCount: 180 },
];

describe("1. WebRTC 이중 DataChannel 토폴로지 및 기기 방향 자동 모드", () => {
  it("reliable-control 채널은 순서 보장·무제한 재전송으로 페어링·제어·공개 CDN을 담당한다", () => {
    const reliable = WEBRTC_DUAL_CHANNEL_TOPOLOGY["reliable-control"];
    expect(reliable.ordered).toBe(true);
    expect(reliable.maxRetransmits).toBeNull();
    expect(reliable.purposes).toEqual([
      "qr-pairing-handshake",
      "layer-tool-sync",
      "reaction-pins",
      "published-episode-p2p-cdn-chunks",
    ]);
  });

  it("unreliable-realtime 채널은 ordered:false, maxRetransmits:0으로 240Hz 스타일러스·자이로·벡터 중계를 담당한다", () => {
    const realtime = WEBRTC_DUAL_CHANNEL_TOPOLOGY["unreliable-realtime"];
    expect(realtime.ordered).toBe(false);
    expect(realtime.maxRetransmits).toBe(0);
    expect(realtime.purposes).toEqual([
      "stylus-240hz-pen-packets",
      "gyro-25d-parallax-tilt",
      "delta-tile-mirror-frames",
      "vector-stroke-live-broadcast",
    ]);
  });

  it("세로(portrait) 방향은 자동으로 reader-live-mirror 모드로 전환한다", () => {
    const mode = resolveCompanionDeviceMode("portrait");
    expect(mode.mode).toBe("reader-live-mirror");
    expect(mode.supports240HzStylus).toBe(false);
    expect(mode.activeTouchControls.length).toBeGreaterThanOrEqual(3);
  });

  it("가로(landscape) 방향은 자동으로 left-hand-tourbox-palette 모드로 전환한다", () => {
    const mode = resolveCompanionDeviceMode("landscape");
    expect(mode.mode).toBe("left-hand-tourbox-palette");
    expect(mode.supports240HzStylus).toBe(true);
    expect(mode.activeTouchControls.some((label) => label.includes("240Hz"))).toBe(true);
  });
});

describe("2. QR 페어링 오퍼 인코딩/디코딩 및 만료·위변조 Fail-Closed", () => {
  it("유효한 QR 페어링 오퍼를 TSRTC1 접두사로 인코딩하고 TTL 내 정상 검증한다", () => {
    const { encodedOffer, payload } = encodeWebRtcQrPairingOffer(makeOfferInput(), SIGNING_SECRET);
    expect(encodedOffer.startsWith(`${QR_PAIRING_PROTOCOL_PREFIX}.`)).toBe(true);
    expect(payload.nonceHex).toMatch(/^[0-9a-f]{32}$/);
    expect(payload.macHex).toMatch(/^[0-9a-f]{64}$/);
    const decoded = decodeWebRtcQrPairingOffer(encodedOffer, SIGNING_SECRET, BASE_NOW_MS + 30_000);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.payload.roomCode).toBe("TS-4101");
      expect(decoded.remainingTtlMs).toBe(90_000);
    }
  });

  it("내장 SHA-256과 HMAC-SHA256이 표준 FIPS/RFC 테스트 벡터와 정확히 일치한다", () => {
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hmacSha256Hex("Jefe", "what do ya want for nothing?")).toBe(
      "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });

  it("만료된 QR 오퍼(nowMs >= expiresAtMs)는 fail-closed로 차단한다", () => {
    const { encodedOffer } = encodeWebRtcQrPairingOffer(makeOfferInput({ ttlMs: 30_000 }), SIGNING_SECRET);
    const decoded = decodeWebRtcQrPairingOffer(encodedOffer, SIGNING_SECRET, BASE_NOW_MS + 30_000);
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.reason).toBe("expired");
  });

  it("페이로드 필드(roomCode)가 위변조된 QR 오퍼는 서명 검증에서 차단한다", () => {
    const { payload } = encodeWebRtcQrPairingOffer(makeOfferInput(), SIGNING_SECRET);
    const tamperedJson = JSON.stringify({ ...payload, roomCode: "TS-9999" });
    const token = `${QR_PAIRING_PROTOCOL_PREFIX}.${btoa(tamperedJson).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")}`;
    const decoded = decodeWebRtcQrPairingOffer(token, SIGNING_SECRET, BASE_NOW_MS + 1_000);
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.reason).toBe("tampered-signature");
  });

  it("서명 비밀키가 다른 호스트에서는 QR 오퍼를 즉시 거부한다", () => {
    const { encodedOffer } = encodeWebRtcQrPairingOffer(makeOfferInput(), SIGNING_SECRET);
    const decoded = decodeWebRtcQrPairingOffer(encodedOffer, "wrong-secret", BASE_NOW_MS + 5_000);
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.reason).toBe("tampered-signature");
  });

  it("잘못된 접두사나 손상된 Base64URL/JSON 본문은 fail-closed로 거부한다", () => {
    const badPrefix = decodeWebRtcQrPairingOffer("INVALID.abc", SIGNING_SECRET, BASE_NOW_MS);
    expect(badPrefix.ok).toBe(false);
    if (!badPrefix.ok) expect(badPrefix.reason).toBe("invalid-prefix");
    const malformed = decodeWebRtcQrPairingOffer(`${QR_PAIRING_PROTOCOL_PREFIX}.***bad***`, SIGNING_SECRET, BASE_NOW_MS);
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.reason).toBe("malformed-payload");
  });

  it("발급 시각이 허용 시계 오차(60초)를 넘어 미래로 치우친 QR 오퍼는 차단한다", () => {
    const { encodedOffer } = encodeWebRtcQrPairingOffer(makeOfferInput({ issuedAtMs: BASE_NOW_MS + 120_000 }), SIGNING_SECRET);
    const decoded = decodeWebRtcQrPairingOffer(encodedOffer, SIGNING_SECRET, BASE_NOW_MS);
    expect(decoded.ok).toBe(false);
    if (!decoded.ok) expect(decoded.reason).toBe("clock-skew");
  });
});

describe("3. 240Hz 무선 스타일러스 24바이트 바이너리 코덱 및 단조 시퀀스 드롭 필터", () => {
  it("스타일러스 패킷을 정확히 24바이트로 인코딩하고 고정밀 왕복 복원한다", () => {
    const original = makeStylusPacket({ phase: "down", isEraserEnd: true });
    const bytes = encodeStylusDatagram(original);
    expect(bytes.byteLength).toBe(STYLUS_DATAGRAM_BYTES);
    const decoded = decodeStylusDatagram(bytes);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.packet.seq).toBe(original.seq);
      expect(decoded.packet.phase).toBe("down");
      expect(decoded.packet.isEraserEnd).toBe(true);
      expect(decoded.packet.xNorm).toBeCloseTo(original.xNorm, 4);
      expect(decoded.packet.yNorm).toBeCloseTo(original.yNorm, 4);
      expect(decoded.packet.pressure).toBeCloseTo(original.pressure, 4);
      expect(decoded.packet.tiltXDeg).toBeCloseTo(original.tiltXDeg, 2);
      expect(decoded.packet.tiltYDeg).toBeCloseTo(original.tiltYDeg, 2);
      expect(decoded.packet.barrelRollDeg).toBeCloseTo(original.barrelRollDeg, 2);
    }
  });

  it("음수 틸트와 음수·360도 초과 배럴 롤 각도를 안전하게 정규화한다", () => {
    const bytes = encodeStylusDatagram(makeStylusPacket({ tiltXDeg: -89.5, tiltYDeg: 89.25, barrelRollDeg: -45 }));
    const decoded = decodeStylusDatagram(bytes);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.packet.tiltXDeg).toBeCloseTo(-89.5, 2);
      expect(decoded.packet.tiltYDeg).toBeCloseTo(89.25, 2);
      expect(decoded.packet.barrelRollDeg).toBeCloseTo(315, 2);
    }
  });

  it("전송 중 바이트가 손상되면 체크섬 검증으로 즉시 폐기한다", () => {
    const bytes = encodeStylusDatagram(makeStylusPacket());
    bytes[16] = (bytes[16] ?? 0) ^ 0xff;
    expect(decodeStylusDatagram(bytes)).toEqual({ ok: false, reason: "checksum-mismatch" });
  });

  it("24바이트가 아니거나 버전이 다른 패킷은 거부한다", () => {
    expect(decodeStylusDatagram(new Uint8Array(12))).toEqual({ ok: false, reason: "invalid-length" });
    const badVer = encodeStylusDatagram(makeStylusPacket());
    badVer[0] = 9;
    expect(decodeStylusDatagram(badVer)).toEqual({ ok: false, reason: "unsupported-version" });
  });

  it("단조 증가 시퀀스(240Hz 연속 스트림)를 순서대로 수락한다", () => {
    let state = createStylusStreamFilter();
    for (let seq = 1; seq <= 10; seq += 1) {
      const step = ingestStylusDatagram(state, encodeStylusDatagram(makeStylusPacket({ seq })));
      expect(step.result.status).toBe("accepted");
      state = step.nextState;
    }
    expect(state.acceptedCount).toBe(10);
    expect(state.lastAcceptedSeq).toBe(10);
  });

  it("비순서 UDP 지연 패킷(stale)과 중복 패킷(duplicate)을 자동 폐기한다", () => {
    let state = createStylusStreamFilter();
    state = ingestStylusDatagram(state, encodeStylusDatagram(makeStylusPacket({ seq: 20 }))).nextState;
    const stale = ingestStylusDatagram(state, encodeStylusDatagram(makeStylusPacket({ seq: 18 })));
    expect(stale.result.status).toBe("dropped-stale");
    expect(stale.nextState.droppedStaleCount).toBe(1);
    const dup = ingestStylusDatagram(stale.nextState, encodeStylusDatagram(makeStylusPacket({ seq: 20 })));
    expect(dup.result.status).toBe("dropped-duplicate");
    expect(dup.nextState.droppedDuplicateCount).toBe(1);
  });
});

describe("4. 초저대역폭(<= 15 KB/s) 벡터 스트로크 라이브 브로드캐스트", () => {
  it("60Hz 1초 스트로크 패킹이 15 KB/s 예산보다 훨씬 낮게 유지됨을 증명한다", () => {
    const chunk = packVectorStrokeBroadcastChunk({
      strokeId: 77, brushId: "g-pen", colorOklch: "oklch(0.22 0.02 220)",
      widthPx: 4.5, layerIndex: 1, sampleRateHz: 60, points: makeStrokePoints(60, 60),
    });
    expect(chunk.withinUltraLowBandwidthBudget).toBe(true);
    expect(chunk.estimatedKiloBytesPerSec).toBeLessThan(VECTOR_BROADCAST_MAX_KBPS);
    expect(chunk.estimatedKiloBytesPerSec).toBeLessThan(2);
  });

  it("1080p 영상 중계(625 KB/s) 대비 99% 이상 대역폭을 절감한다", () => {
    const chunk = packVectorStrokeBroadcastChunk({
      strokeId: 88, brushId: "maru-pen", colorOklch: "oklch(0.2 0.01 90)",
      widthPx: 2.0, layerIndex: 0, sampleRateHz: 60, points: makeStrokePoints(120, 60),
    });
    expect(chunk.video1080pBaselineKiloBytesPerSec).toBe(625);
    expect(chunk.bandwidthSavingsRatio).toBeGreaterThan(0.99);
  });

  it("240Hz 초고속 펜 스트로크도 15 KB/s 한도 내에서 전송된다", () => {
    const chunk = packVectorStrokeBroadcastChunk({
      strokeId: 99, brushId: "ink-pro", colorOklch: "oklch(0.2 0.01 90)",
      widthPx: 3.0, layerIndex: 3, sampleRateHz: 240, points: makeStrokePoints(240, 240),
    });
    expect(chunk.withinUltraLowBandwidthBudget).toBe(true);
    expect(chunk.estimatedKiloBytesPerSec).toBeLessThan(VECTOR_BROADCAST_MAX_KBPS);
  });

  it("패킹된 벡터 브로드캐스트 청크를 손실 없이 언팩하고 잘못된 매직 헤더는 거부한다", () => {
    const points = makeStrokePoints(15, 60);
    const chunk = packVectorStrokeBroadcastChunk({
      strokeId: 305, brushId: "ink", colorOklch: "oklch(0.2 0.01 90)",
      widthPx: 6.5, layerIndex: 4, sampleRateHz: 60, points,
    });
    const unpacked = unpackVectorStrokeBroadcastChunk(chunk.payload);
    expect(unpacked?.strokeId).toBe(305);
    expect(unpacked?.layerIndex).toBe(4);
    expect(unpacked?.widthPx).toBeCloseTo(6.5, 1);
    expect(unpacked?.points.length).toBe(15);
    expect(unpacked?.points[14]?.x).toBeCloseTo(points[14]?.x ?? 0, 1);
    expect(unpackVectorStrokeBroadcastChunk(new Uint8Array([0, 0, 0, 0]))).toBeNull();
  });
});

describe("5. 공개 회차 전용 WebRTC P2P CDN 릴레이 스케줄러 (Fail-Closed)", () => {
  const validChunks = [
    { chunkId: "ch-1", cutIndex: 1, byteLength: 100_000, sha256Hex: sha256Hex("chunk-1") },
    { chunkId: "ch-2", cutIndex: 2, byteLength: 150_000, sha256Hex: sha256Hex("chunk-2") },
  ] as const;

  it("미공개(unpublished) 원고는 P2P 피어 공유를 전면 차단한다(fail-closed)", () => {
    const plan = planPublicWebRtcCdnRelay({
      episodeId: "ep-secret", visibility: "unpublished", rightsCleared: true,
      peerIds: ["peer-1", "peer-2"], chunks: validChunks, originBaseUrl: "https://cdn.toonstudio.cloud/ep-secret",
    });
    expect(plan.allowed).toBe(false);
    expect(plan.blockedReason).toBe("unpublished-manuscript-blocked");
    expect(plan.assignments).toHaveLength(0);
    expect(plan.p2pOffloadRatio).toBe(0);
    expect(plan.originFallbackChunks).toEqual(["ch-1", "ch-2"]);
  });

  it("private-draft와 scheduled 상태 원고도 동일하게 P2P 릴레이를 차단한다", () => {
    for (const visibility of ["private-draft", "scheduled"] as const) {
      const plan = planPublicWebRtcCdnRelay({
        episodeId: "ep-draft", visibility, rightsCleared: true,
        peerIds: ["peer-1"], chunks: validChunks, originBaseUrl: "https://cdn.toonstudio.cloud/ep-draft",
      });
      expect(plan.allowed).toBe(false);
      expect(plan.blockedReason).toBe("unpublished-manuscript-blocked");
    }
  });

  it("공개 회차라도 권리 확인(rightsCleared)이 미완료이면 릴레이를 보류한다", () => {
    const plan = planPublicWebRtcCdnRelay({
      episodeId: "ep-unverified", visibility: "published", rightsCleared: false,
      peerIds: ["peer-1"], chunks: validChunks, originBaseUrl: "https://cdn.toonstudio.cloud/ep-unverified",
    });
    expect(plan.allowed).toBe(false);
    expect(plan.blockedReason).toBe("rights-not-cleared");
  });

  it("SHA-256 해시 형식이 잘못된 청크가 하나라도 있으면 전체 릴레이를 차단한다", () => {
    const plan = planPublicWebRtcCdnRelay({
      episodeId: "ep-badhash", visibility: "published", rightsCleared: true, peerIds: ["peer-1"],
      chunks: [{ chunkId: "ch-bad", cutIndex: 1, byteLength: 50_000, sha256Hex: "not-a-sha256" }],
      originBaseUrl: "https://cdn.toonstudio.cloud/ep-badhash",
    });
    expect(plan.allowed).toBe(false);
    expect(plan.blockedReason).toBe("invalid-chunk-hash");
  });

  it("공개 회차 + 권리 검증 + SHA-256 유효 청크는 피어 분산 및 해시 검증 플래그를 활성화한다", () => {
    const plan = planPublicWebRtcCdnRelay({
      episodeId: "ep-pub-10", visibility: "published", rightsCleared: true,
      peerIds: ["peer-seoul", "peer-busan"], chunks: validChunks, originBaseUrl: "https://cdn.toonstudio.cloud/ep-pub-10",
    });
    expect(plan.allowed).toBe(true);
    expect(plan.channelRole).toBe("reliable-control");
    expect(plan.assignments).toHaveLength(2);
    expect(plan.assignments.every((item) => item.verifyHashBeforeRender)).toBe(true);
    expect(plan.p2pOffloadRatio).toBe(1);
    expect(plan.originEgressSavedBytes).toBe(250_000);

    const noPeers = planPublicWebRtcCdnRelay({
      episodeId: "ep-pub-10", visibility: "published", rightsCleared: true,
      peerIds: [], chunks: validChunks, originBaseUrl: "https://cdn.toonstudio.cloud/ep-pub-10",
    });
    expect(noPeers.allowed).toBe(false);
    expect(noPeers.blockedReason).toBe("no-available-peers");
  });
});

describe("6. 핸즈프리 한국어/영어 음성 캔버스 디렉터 파서 및 펜 다운 보호", () => {
  it("'지우개 30픽셀'을 select-eraser(30)로 파싱하고 파괴적/펜다운 지연 표시한다", () => {
    const res = parseVoiceStudioCommand({ transcript: "지우개 30픽셀", confidence: 0.94 });
    expect(res.status).toBe("matched");
    expect(res.intent).toEqual({ kind: "select-eraser", sizePx: 30 });
    expect(res.destructive).toBe(true);
    expect(res.deferWhilePenDown).toBe(true);
  });

  it("'브러시 12px'를 절대 크기 브러시 명령으로 파싱한다", () => {
    const res = parseVoiceStudioCommand({ transcript: "브러시 12px", confidence: 0.9 });
    expect(res.status).toBe("matched");
    expect(res.intent).toEqual({ kind: "set-brush-size", sizePx: 12, mode: "absolute" });
    expect(res.destructive).toBe(false);
  });

  it("'브러시 키워'와 '브러시 줄여'를 상대 크기 조정으로 파싱한다", () => {
    expect(parseVoiceStudioCommand({ transcript: "브러시 키워", confidence: 0.88 }).intent).toEqual({
      kind: "adjust-brush-size", deltaPx: 4, direction: "increase",
    });
    expect(parseVoiceStudioCommand({ transcript: "브러시 줄여", confidence: 0.88 }).intent).toEqual({
      kind: "adjust-brush-size", deltaPx: -4, direction: "decrease",
    });
  });

  it("'좌우 반전'과 '상하 반전'을 캔버스 반전으로 파싱한다", () => {
    expect(parseVoiceStudioCommand({ transcript: "좌우 반전", confidence: 0.92 }).intent).toEqual({ kind: "flip-canvas", axis: "horizontal" });
    expect(parseVoiceStudioCommand({ transcript: "상하 반전", confidence: 0.92 }).intent).toEqual({ kind: "flip-canvas", axis: "vertical" });
  });

  it("'캔버스 15도 회전', '반시계 30도 회전', '회전 초기화'를 회전 명령으로 파싱한다", () => {
    expect(parseVoiceStudioCommand({ transcript: "캔버스 15도 회전", confidence: 0.91 }).intent).toEqual({ kind: "rotate-canvas", angleDeg: 15, relative: true });
    expect(parseVoiceStudioCommand({ transcript: "반시계 30도 회전", confidence: 0.91 }).intent).toEqual({ kind: "rotate-canvas", angleDeg: -30, relative: true });
    expect(parseVoiceStudioCommand({ transcript: "회전 초기화", confidence: 0.91 }).intent).toEqual({ kind: "rotate-canvas", angleDeg: 0, relative: false });
  });

  it("'3획 되돌려'와 'undo 2'를 다단계 undo 명령으로 파싱한다", () => {
    expect(parseVoiceStudioCommand({ transcript: "3획 되돌려", confidence: 0.95 }).intent).toEqual({ kind: "undo", steps: 3 });
    expect(parseVoiceStudioCommand({ transcript: "undo 2", confidence: 0.95 }).intent).toEqual({ kind: "undo", steps: 2 });
  });

  it("'다시 실행'과 'redo 3'을 redo 명령으로 파싱한다", () => {
    expect(parseVoiceStudioCommand({ transcript: "다시 실행", confidence: 0.93 }).intent).toEqual({ kind: "redo", steps: 1 });
    expect(parseVoiceStudioCommand({ transcript: "redo 3", confidence: 0.93 }).intent).toEqual({ kind: "redo", steps: 3 });
  });

  it("'말풍선 넣어: 여기서 끝내자'와 외침 말풍선 대사를 정확히 추출한다", () => {
    expect(parseVoiceStudioCommand({ transcript: "말풍선 넣어: 여기서 끝내자", confidence: 0.92 }).intent).toEqual({
      kind: "add-speech-balloon", dialogueText: "여기서 끝내자", style: "normal",
    });
    expect(parseVoiceStudioCommand({ transcript: "외침 말풍선 추가: 멈춰!", confidence: 0.92 }).intent).toEqual({
      kind: "add-speech-balloon", dialogueText: "멈춰!", style: "shout",
    });
  });

  it("'다음 컷', '이전 컷', 'next cut 2'를 컷 이동 명령으로 파싱한다", () => {
    expect(parseVoiceStudioCommand({ transcript: "다음 컷", confidence: 0.89 }).intent).toEqual({ kind: "navigate-cut", direction: "next", steps: 1 });
    expect(parseVoiceStudioCommand({ transcript: "이전 컷", confidence: 0.89 }).intent).toEqual({ kind: "navigate-cut", direction: "prev", steps: 1 });
    expect(parseVoiceStudioCommand({ transcript: "next cut 2", confidence: 0.89 }).intent).toEqual({ kind: "navigate-cut", direction: "next", steps: 2 });
  });

  it("영어 명령 'eraser 24px'과 'brush 8px'을 정확히 파싱한다", () => {
    const eraser = parseVoiceStudioCommand({ transcript: "eraser 24px", confidence: 0.91 });
    expect(eraser.detectedLocale).toBe("en");
    expect(eraser.intent).toEqual({ kind: "select-eraser", sizePx: 24 });
    expect(parseVoiceStudioCommand({ transcript: "brush 8px", confidence: 0.91 }).intent).toEqual({
      kind: "set-brush-size", sizePx: 8, mode: "absolute",
    });
  });

  it("레이어 전환('선화 레이어')과 줌('200% 확대', 'zoom reset') 명령을 파싱한다", () => {
    expect(parseVoiceStudioCommand({ transcript: "선화 레이어", confidence: 0.9 }).intent).toEqual({ kind: "switch-layer", target: "선화" });
    expect(parseVoiceStudioCommand({ transcript: "200% 확대", confidence: 0.9 }).intent).toEqual({ kind: "zoom-canvas", scalePct: 200, direction: "absolute" });
    expect(parseVoiceStudioCommand({ transcript: "zoom reset", confidence: 0.9 }).intent).toEqual({ kind: "zoom-canvas", scalePct: 100, direction: "reset" });
  });

  it("신뢰도가 0.72 미만이면 오작동 방지를 위해 ignored-low-confidence로 무시한다", () => {
    const res = parseVoiceStudioCommand({ transcript: "3획 되돌려", confidence: VOICE_CONFIDENCE_THRESHOLD - 0.01 });
    expect(res.status).toBe("ignored-low-confidence");
    expect(res.intent).toBeNull();
    expect(res.executionMode).toBe("discarded");
  });

  it("펜 닿음(isPenDown:true) 중 파괴적 명령은 지연 예약하고 비파괴 브러시 조정은 즉시 실행한다", () => {
    const deferred = parseVoiceStudioCommand({ transcript: "3획 되돌려", confidence: 0.95, isPenDown: true });
    expect(deferred.status).toBe("deferred-while-pen-down");
    expect(deferred.deferWhilePenDown).toBe(true);
    expect(deferred.executionMode).toBe("queue-until-pen-up");

    const immediate = parseVoiceStudioCommand({ transcript: "브러시 키워", confidence: 0.95, isPenDown: true });
    expect(immediate.status).toBe("matched");
    expect(immediate.deferWhilePenDown).toBe(false);
    expect(immediate.executionMode).toBe("immediate");
  });
});

describe("7. 비생체(Non-Biometric) 어댑티브 크롬 불변량", () => {
  it("균형 상태에서 isBiometricOrMedical:false, 캔버스 >= 82%, Calm 컨트롤 5~9개를 보장한다", () => {
    const state = evaluateNonBiometricAdaptiveChrome({
      stylusPressureLoad: 0.25, viewportZoom: 1.0, sustainedInkingDurationSec: 3,
      undoBurstCountLast60s: 1, toolSwitchesLast60s: 2, activeTool: "pen",
    });
    expect(state.isBiometricOrMedical).toBe(false);
    expect(state.cameraOrEyeTrackingUsed).toBe(false);
    expect(state.sensorPolicy).toBe("stylus-and-canvas-telemetry-only");
    expect(state.canvasViewportRatio).toBeGreaterThanOrEqual(MIN_CANVAS_VIEWPORT_RATIO);
    expect(state.visibleControlCount).toBeGreaterThanOrEqual(5);
    expect(state.visibleControlCount).toBeLessThanOrEqual(9);
  });

  it("지속 정밀 펜선(zoom >= 2.0) 시 보조 패널을 접고 캔버스 점유율을 >= 88%로 확장한다", () => {
    const state = evaluateNonBiometricAdaptiveChrome({
      stylusPressureLoad: 0.72, viewportZoom: 2.4, sustainedInkingDurationSec: 18,
      undoBurstCountLast60s: 1, toolSwitchesLast60s: 2, activeTool: "pen",
    });
    expect(state.isBiometricOrMedical).toBe(false);
    expect(state.chromeLevel).toBe("precision-inking");
    expect(state.collapseSidePanels).toBe(true);
    expect(state.canvasViewportRatio).toBeGreaterThanOrEqual(PRECISION_INKING_MIN_VIEWPORT_RATIO);
  });

  it("실행취소 급증 시 calm-recovery 상태와 복구 힌트를 노출하되 >= 82% 점유율을 유지한다", () => {
    const state = evaluateNonBiometricAdaptiveChrome({
      stylusPressureLoad: 0.4, viewportZoom: 1.2, sustainedInkingDurationSec: 5,
      undoBurstCountLast60s: 9, toolSwitchesLast60s: 5, activeTool: "eraser",
    });
    expect(state.isBiometricOrMedical).toBe(false);
    expect(state.chromeLevel).toBe("calm-recovery");
    expect(state.showUndoRecoveryHint).toBe(true);
    expect(state.canvasViewportRatio).toBeGreaterThanOrEqual(MIN_CANVAS_VIEWPORT_RATIO);
  });

  it("사용자가 서랍을 수동 고정해도 비생체 불변량과 최소 82% 캔버스 점유율을 유지한다", () => {
    const state = evaluateNonBiometricAdaptiveChrome({
      stylusPressureLoad: 0.85, viewportZoom: 3.0, sustainedInkingDurationSec: 30,
      undoBurstCountLast60s: 0, toolSwitchesLast60s: 0, activeTool: "pen", manualDrawerPinned: true,
    });
    expect(state.isBiometricOrMedical).toBe(false);
    expect(state.collapseSidePanels).toBe(false);
    expect(state.canvasViewportRatio).toBeGreaterThanOrEqual(MIN_CANVAS_VIEWPORT_RATIO);
  });
});

describe("8. 컷별 독자 펄스 오버레이 & 얼굴 회피 말풍선 배치", () => {
  it("실측 애널리틱스(measured-reader-analytics)와 시뮬레이션 추정(wave149-simulation-estimate)을 엄격히 분리 표기한다", () => {
    const measured = buildReaderPulseAndSafeLayout({ dataSource: "measured-reader-analytics", cuts: SAMPLE_CUTS });
    const simulated = buildReaderPulseAndSafeLayout({ dataSource: "wave149-simulation-estimate", cuts: SAMPLE_CUTS });
    expect(measured.isMeasuredData).toBe(true);
    expect(measured.sourceDisclosureBadgeKo).toContain("실측");
    expect(simulated.isMeasuredData).toBe(false);
    expect(simulated.sourceDisclosureBadgeKo).toContain("시뮬레이션");
    expect(simulated.sourceDisclosureBadgeKo).toContain("실측 아님");
  });

  it("이탈 위험 컷과 하이라이트 컷을 분류하고 순수 oklch 색상을 할당한다", () => {
    const res = buildReaderPulseAndSafeLayout({ dataSource: "measured-reader-analytics", cuts: SAMPLE_CUTS });
    expect(res.dropOffRiskCutIndices).toEqual([2]);
    expect(res.peakHighlightCutIndices).toEqual([3]);
    expect(res.cuts.every((cut) => cut.heatOklchColor.startsWith("oklch("))).toBe(true);
  });

  it("중앙·복수 캐릭터 얼굴 영역과 겹침 0%(zero-face-overlap)인 말풍선 안전 슬롯을 찾는다", () => {
    const slot = findSafeBalloonSlot({
      cutId: "cut-03", cutIndex: 3, dialogueText: "여기서 끝내자", preferredWidth: 0.28, preferredHeight: 0.16,
      faceRegions: [
        { id: "f1", labelKo: "주인공", x: 0.34, y: 0.30, width: 0.30, height: 0.32 },
        { id: "f2", labelKo: "조연", x: 0.66, y: 0.48, width: 0.24, height: 0.28 },
      ],
    });
    expect(slot.faceOverlapArea).toBe(0);
    expect(slot.hasZeroFaceOverlap).toBe(true);
    expect(slot.marginFromNearestFace).toBeGreaterThan(0);
  });

  it("기존 말풍선과 얼굴 영역 모두를 회피하는 빈 안전 슬롯을 선택한다", () => {
    const slot = findSafeBalloonSlot({
      cutId: "cut-04", cutIndex: 4, dialogueText: "다음 장면으로", preferredWidth: 0.26, preferredHeight: 0.15,
      faceRegions: [{ id: "f1", labelKo: "얼굴", x: 0.35, y: 0.32, width: 0.3, height: 0.32 }],
      existingBalloons: [{ x: 0.03, y: 0.03, width: 0.26, height: 0.15 }],
    });
    expect(slot.faceOverlapArea).toBe(0);
    expect(slot.existingBalloonOverlapArea).toBe(0);
    expect(slot.hasZeroFaceOverlap).toBe(true);
  });
});

describe("9. 순수 OKLCH 색채 위생 & Calm Atelier React 패널 검증", () => {
  it("모듈 전체 소스에 원시 hex/rgb/hsl 색상과 transition-all이 0건이다", () => {
    const dir = path.resolve(process.cwd(), "apps/web/src/domains/creator/webrtc-live-mirror-and-voice-director");
    const files = [
      "webrtc-mirror-voice-types.ts",
      "webrtc-p2p-mirror-and-broadcast.ts",
      "voice-director-and-adaptive-layout.ts",
      "StudioWebRtcMirrorAndVoicePanel.tsx",
    ];
    for (const file of files) {
      const src = readFileSync(path.join(dir, file), "utf-8");
      expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src).not.toMatch(/\brgba?\s*\(/i);
      expect(src).not.toMatch(/\bhsla?\s*\(/i);
      expect(src).not.toMatch(/\btransition-all\b/);
    }
  });

  it("StudioWebRtcMirrorAndVoicePanel이 비생체 배지·순수 OKLCH SVG·15KB/s 중계 증명을 렌더링한다", () => {
    render(createElement(StudioWebRtcMirrorAndVoicePanel, {}));
    const bioBadge = screen.getByTestId("non-biometric-badge");
    expect(bioBadge.getAttribute("data-biometric")).toBe("false");
    expect(bioBadge.textContent).toContain("비생체");
    expect(screen.getByTestId("vector-broadcast-kbps").textContent).toContain("15 KB/s 이하");
    const svg = screen.getByTestId("reader-pulse-and-safe-balloon-svg");
    expect(svg.innerHTML).toContain("oklch(");
    expect(svg.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });

  it("세로 독자 미러 ↔ 가로 무선 타블렛 전환 시 모드 상태와 콜백이 갱신된다", () => {
    const onOrientationChange = vi.fn();
    render(createElement(StudioWebRtcMirrorAndVoicePanel, { onOrientationChange }));
    const summary = screen.getByTestId("companion-mode-summary");
    expect(summary.getAttribute("data-mode")).toBe("reader-live-mirror");
    fireEvent.click(screen.getByRole("button", { name: /가로 무선 타블렛/ }));
    expect(summary.getAttribute("data-mode")).toBe("left-hand-tourbox-palette");
    expect(onOrientationChange).toHaveBeenCalledWith("landscape");
  });

  it("음성 디렉터 UI가 펜 닿음 지연과 저신뢰도 무시 상태를 실시간 반영한다", () => {
    render(createElement(StudioWebRtcMirrorAndVoicePanel, {}));
    const resultBox = screen.getByTestId("voice-command-result");
    expect(resultBox.getAttribute("data-status")).toBe("matched");
    fireEvent.click(screen.getByRole("button", { name: /펜 뗌 상태/ }));
    expect(resultBox.getAttribute("data-status")).toBe("deferred-while-pen-down");
    expect(resultBox.getAttribute("data-execution-mode")).toBe("queue-until-pen-up");
    fireEvent.change(screen.getByLabelText(/신뢰도/), { target: { value: "0.55" } });
    expect(resultBox.getAttribute("data-status")).toBe("ignored-low-confidence");
  });

  it("독자 펄스 출처 토글과 정밀 펜선 프리셋이 실측/시뮬레이션 및 >=88% 점유율을 반영한다", () => {
    render(createElement(StudioWebRtcMirrorAndVoicePanel, {}));
    const badge = screen.getByTestId("reader-pulse-source-badge");
    expect(badge.getAttribute("data-measured")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "시뮬레이션 추정" }));
    expect(badge.getAttribute("data-measured")).toBe("false");
    expect(badge.textContent).toContain("시뮬레이션 추정치");
    fireEvent.click(screen.getByRole("button", { name: "정밀 펜선 2.4x" }));
    expect(screen.getByTestId("adaptive-viewport-ratio").textContent).toMatch(/8[89]%|9[0-4]%/);
  });
});
