/**
 * WebRTC 초저지연 듀얼스크린 페어링 · 240Hz 무선 스타일러스 바이너리 패킷 코덱 ·
 * 15 KB/s 미만 벡터 스트로크 라이브 브로드캐스트 · 공개 에피소드 전용 P2P CDN 스케줄러.
 */

import {
  constantTimeEqual,
  decodeUtf8,
  encodeUtf8,
  fromBase64Url,
  generateCsprngNonceHex,
  hmacSha256Hex,
  sha256Bytes,
  sha256Hex,
  toBase64Url,
} from "./webrtc-crypto-primitives";
import {
  QR_PAIRING_MAX_CLOCK_SKEW_MS,
  QR_PAIRING_MAX_TTL_MS,
  QR_PAIRING_MIN_TTL_MS,
  QR_PAIRING_PROTOCOL_PREFIX,
  QR_PAIRING_VERSION,
  STYLUS_DATAGRAM_BYTES,
  STYLUS_DATAGRAM_VERSION,
  STYLUS_HALF_SEQ_SPACE,
  STYLUS_MAX_FORWARD_SEQ_JUMP,
  VECTOR_BROADCAST_MAX_KBPS,
  VIDEO_1080P_BASELINE_KBPS,
  type CompanionDeviceModeState,
  type CompanionDeviceOrientation,
  type PublicWebRtcCdnChunkAssignment,
  type PublicWebRtcCdnRelayInput,
  type PublicWebRtcCdnRelayPlan,
  type StylusDatagramDecodeResult,
  type StylusDatagramPacket,
  type StylusPacketPhase,
  type StylusStreamFilterState,
  type StylusStreamIngestResult,
  type UnpackedVectorStrokeChunk,
  type VectorStrokeBroadcastChunk,
  type VectorStrokeBroadcastInput,
  type WebRtcQrDecodeOptions,
  type WebRtcQrDecodeResult,
  type WebRtcQrPairingOfferInput,
  type WebRtcQrPairingPayload,
} from "./webrtc-mirror-voice-types";

export { generateCsprngNonceHex, hmacSha256Hex, sha256Bytes, sha256Hex };

const STYLUS_PHASES: readonly StylusPacketPhase[] = ["hover", "down", "move", "up"];
const HEX_64_PATTERN = /^[0-9a-f]{64}$/i;
const HEX_NONCE_PATTERN = /^[0-9a-f]{16,64}$/i;
const VECTOR_CHUNK_MAGIC = [0x54, 0x53, 0x56, 0x31] as const; // "TSV1"
const VECTOR_HEADER_BYTES = 16;
const VECTOR_ANCHOR_BYTES = 6;
const VECTOR_DELTA_BYTES = 5;
const VECTOR_MAX_SAMPLES = 65535;
const VECTOR_MAX_COORD_DECI = 32760;

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** JSON 배열 직렬화로 구분자(`|`/`,`) 주입 공격을 원천 차단하는 QR MAC 정규화 입력을 생성한다. */
function buildCanonicalQrMacInput(p: Omit<WebRtcQrPairingPayload, "macHex">): string {
  return JSON.stringify([
    "toonstudio-qr-v1",
    p.version,
    p.sessionId,
    p.hostPeerId,
    p.roomCode,
    p.sdpFingerprint,
    p.iceCandidatesSummary,
    p.issuedAtMs,
    p.expiresAtMs,
    p.nonceHex,
    p.hostDeviceName,
    p.initialOrientation,
  ]);
}

/** 모바일/태블릿 방향에 따라 독자 미러와 왼손 투어박스 팔레트 모드를 자동 전환한다. */
export function resolveCompanionDeviceMode(
  orientation: CompanionDeviceOrientation,
  viewportAspectRatio?: number,
): CompanionDeviceModeState {
  if (orientation === "portrait") {
    return {
      orientation: "portrait",
      mode: "reader-live-mirror",
      viewportAspectRatio: viewportAspectRatio ?? 0.46,
      supports240HzStylus: false,
      activeTouchControls: ["스크롤 미리보기", "말풍선 가독성 배율", "자이로 2.5D 시차", "리액션 핀 꽂기"],
      labelKo: "세로 · 독자 라이브 미러",
      descriptionKo: "스마트폰 독자 시점으로 컷 호흡, 말풍선 크기, 세로 스크롤 리듬을 지연 없이 확인합니다.",
    };
  }
  return {
    orientation: "landscape",
    mode: "left-hand-tourbox-palette",
    viewportAspectRatio: viewportAspectRatio ?? 1.78,
    supports240HzStylus: true,
    activeTouchControls: ["240Hz 무선 필압 패드", "브러시 크기 다이얼", "실행 취소·다시 실행", "캔버스 회전 휠", "스포이드 홀드"],
    labelKo: "가로 · 왼손 투어박스·무선 타블렛",
    descriptionKo: "240Hz 스타일러스 필압·틸트 패킷과 왼손 단축 다이얼을 비신뢰 실시간 채널로 전송합니다.",
  };
}

/** 만료 TTL과 128비트 CSPRNG 논스·HMAC-SHA256 서명을 포함한 컴팩트 QR 페어링 오퍼를 인코딩한다. */
export function encodeWebRtcQrPairingOffer(
  input: WebRtcQrPairingOfferInput,
  signingSecret: string,
): { readonly encodedOffer: string; readonly payload: WebRtcQrPairingPayload } {
  const sessionId = input.sessionId.trim();
  const hostPeerId = input.hostPeerId.trim();
  const roomCode = input.roomCode.trim();
  const sdpFingerprint = input.sdpFingerprint.trim();
  const hostDeviceName = input.hostDeviceName.trim();

  if (!sessionId || !hostPeerId || !roomCode || !sdpFingerprint || !hostDeviceName || !signingSecret.trim()) {
    throw new Error("QR 페어링 오퍼 필수 항목 또는 서명 비밀값이 비어 있습니다.");
  }
  if (!Number.isFinite(input.issuedAtMs) || !Number.isFinite(input.ttlMs)) {
    throw new Error("발급 시각과 만료 TTL은 유한한 숫자여야 합니다.");
  }

  const ttlMs = Math.round(clamp(input.ttlMs, QR_PAIRING_MIN_TTL_MS, QR_PAIRING_MAX_TTL_MS));
  const issuedAtMs = Math.round(input.issuedAtMs);
  const expiresAtMs = issuedAtMs + ttlMs;
  if (!Number.isSafeInteger(issuedAtMs) || !Number.isSafeInteger(expiresAtMs)) {
    throw new Error("QR 페어링 시각은 안전한 정수(SafeInteger) 범위여야 합니다.");
  }

  let nonceHex: string;
  if (input.nonceHexOverride !== undefined) {
    if (!HEX_NONCE_PATTERN.test(input.nonceHexOverride)) {
      throw new Error("nonceHexOverride는 16~64자리 16진수 문자열이어야 합니다.");
    }
    nonceHex = input.nonceHexOverride.toLowerCase();
  } else {
    nonceHex = generateCsprngNonceHex(16);
  }

  const unsigned: Omit<WebRtcQrPairingPayload, "macHex"> = {
    version: QR_PAIRING_VERSION,
    sessionId,
    hostPeerId,
    roomCode,
    sdpFingerprint,
    iceCandidatesSummary: input.iceCandidatesSummary.map((item) => item.trim()).filter((item) => item.length > 0),
    issuedAtMs,
    expiresAtMs,
    nonceHex,
    hostDeviceName,
    initialOrientation: input.initialOrientation,
  };
  const macHex = hmacSha256Hex(signingSecret, buildCanonicalQrMacInput(unsigned));
  const payload: WebRtcQrPairingPayload = { ...unsigned, macHex };
  const encodedOffer = `${QR_PAIRING_PROTOCOL_PREFIX}.${toBase64Url(encodeUtf8(JSON.stringify(payload)))}`;
  return { encodedOffer, payload };
}

/**
 * QR 페어링 오퍼를 검증하며 빈 비밀값·비유한 시각·만료·위변조·논스 재사용(Replay) 시 즉시 차단(fail-closed)한다.
 */
export function decodeWebRtcQrPairingOffer(
  encodedOffer: string,
  signingSecret: string,
  nowMs: number,
  options?: WebRtcQrDecodeOptions,
): WebRtcQrDecodeResult {
  if (typeof signingSecret !== "string" || signingSecret.trim().length === 0) {
    return { ok: false, reason: "invalid-secret", messageKo: "QR 서명 비밀값이 비어 있어 검증을 차단했습니다." };
  }
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) {
    return { ok: false, reason: "invalid-timestamp", messageKo: "현재 시각이 유효하지 않아 QR 만료 검증을 차단했습니다." };
  }

  const trimmed = encodedOffer.trim();
  const prefix = `${QR_PAIRING_PROTOCOL_PREFIX}.`;
  if (!trimmed.startsWith(prefix)) {
    return { ok: false, reason: "invalid-prefix", messageKo: "지원하지 않는 QR 페어링 접두사입니다." };
  }
  const bytes = fromBase64Url(trimmed.slice(prefix.length));
  if (!bytes) {
    return { ok: false, reason: "malformed-payload", messageKo: "QR 페어링 본문을 해석할 수 없습니다." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeUtf8(bytes));
  } catch {
    return { ok: false, reason: "malformed-payload", messageKo: "QR 페어링 JSON 형식이 손상되었습니다." };
  }
  if (!isRecord(parsed)) {
    return { ok: false, reason: "malformed-payload", messageKo: "QR 페어링 객체 구조가 올바르지 않습니다." };
  }
  if (parsed.version !== QR_PAIRING_VERSION) {
    return { ok: false, reason: "unsupported-version", messageKo: "지원하지 않는 QR 페어링 프로토콜 버전입니다." };
  }

  const {
    sessionId, hostPeerId, roomCode, sdpFingerprint, iceCandidatesSummary,
    issuedAtMs, expiresAtMs, nonceHex, macHex, hostDeviceName, initialOrientation,
  } = parsed;

  const validOrientation = initialOrientation === "portrait" || initialOrientation === "landscape";
  const validIce = Array.isArray(iceCandidatesSummary) && iceCandidatesSummary.every((item) => typeof item === "string");
  if (
    typeof sessionId !== "string" || sessionId.length === 0 ||
    typeof hostPeerId !== "string" || hostPeerId.length === 0 ||
    typeof roomCode !== "string" || roomCode.length === 0 ||
    typeof sdpFingerprint !== "string" || sdpFingerprint.length === 0 ||
    typeof hostDeviceName !== "string" || hostDeviceName.length === 0 ||
    typeof nonceHex !== "string" || !HEX_NONCE_PATTERN.test(nonceHex) ||
    typeof macHex !== "string" || !HEX_64_PATTERN.test(macHex) ||
    typeof issuedAtMs !== "number" || !Number.isSafeInteger(issuedAtMs) ||
    typeof expiresAtMs !== "number" || !Number.isSafeInteger(expiresAtMs) ||
    expiresAtMs <= issuedAtMs ||
    expiresAtMs - issuedAtMs > QR_PAIRING_MAX_TTL_MS ||
    !validOrientation || !validIce
  ) {
    return { ok: false, reason: "invalid-fields", messageKo: "QR 페어링 필수 필드가 누락되었거나 유효하지 않습니다." };
  }

  if (issuedAtMs > nowMs + QR_PAIRING_MAX_CLOCK_SKEW_MS) {
    return { ok: false, reason: "clock-skew", messageKo: "호스트 시각이 허용 오차를 벗어나 페어링을 차단했습니다." };
  }
  if (nowMs >= expiresAtMs) {
    return { ok: false, reason: "expired", messageKo: "QR 페어링 코드가 만료되었습니다. 새 코드를 발급해 주세요." };
  }

  const payload: WebRtcQrPairingPayload = {
    version: 1, sessionId, hostPeerId, roomCode, sdpFingerprint, iceCandidatesSummary,
    issuedAtMs, expiresAtMs, nonceHex: nonceHex.toLowerCase(), macHex: macHex.toLowerCase(),
    hostDeviceName, initialOrientation,
  };
  const expectedMac = hmacSha256Hex(signingSecret, buildCanonicalQrMacInput(payload));
  if (!constantTimeEqual(expectedMac, payload.macHex)) {
    return { ok: false, reason: "tampered-signature", messageKo: "QR 서명 검증에 실패했습니다. 위변조된 코드일 수 있습니다." };
  }

  const consumedNonces = options?.consumedNonces;
  if (consumedNonces) {
    for (const [key, expMs] of consumedNonces.entries()) {
      if (!Number.isFinite(expMs) || expMs <= nowMs) {
        consumedNonces.delete(key);
      }
    }
    const replayKey = `${payload.sessionId}:${payload.nonceHex}`;
    if (consumedNonces.has(replayKey)) {
      return { ok: false, reason: "replayed", messageKo: "이미 소비된 QR 논스입니다. 재사용(Replay) 시도를 차단했습니다." };
    }
    consumedNonces.set(replayKey, payload.expiresAtMs);
  }

  return { ok: true, payload, remainingTtlMs: expiresAtMs - nowMs };
}

function computeStylusChecksum(bytes: Uint8Array): number {
  let acc = 0x5a;
  for (let i = 0; i < STYLUS_DATAGRAM_BYTES; i += 1) {
    if (i === 3) continue;
    acc = ((acc << 1) | (acc >>> 7)) & 0xff;
    acc ^= bytes[i] ?? 0;
  }
  return acc & 0xff;
}

/** 240Hz 무선 스타일러스 입력을 24바이트 고정 바이너리 데이터그램으로 패킹한다. */
export function encodeStylusDatagram(packet: StylusDatagramPacket): Uint8Array {
  const bytes = new Uint8Array(STYLUS_DATAGRAM_BYTES);
  const view = new DataView(bytes.buffer);
  const phaseIndex = Math.max(0, STYLUS_PHASES.indexOf(packet.phase)) & 0x03;
  const flags = phaseIndex | (packet.isEraserEnd ? 0x04 : 0);
  const normalizedRoll = ((packet.barrelRollDeg % 360) + 360) % 360;

  view.setUint8(0, STYLUS_DATAGRAM_VERSION);
  view.setUint8(1, flags);
  view.setUint8(2, clamp(Math.round(packet.pointerId), 0, 255));
  view.setUint32(4, Math.max(0, Math.round(packet.seq)) >>> 0, false);
  view.setUint32(8, Math.max(0, Math.round(packet.timestampMs)) >>> 0, false);
  view.setUint16(12, Math.round(clamp(packet.xNorm, 0, 1) * 65535), false);
  view.setUint16(14, Math.round(clamp(packet.yNorm, 0, 1) * 65535), false);
  view.setUint16(16, Math.round(clamp(packet.pressure, 0, 1) * 65535), false);
  view.setInt16(18, Math.round(clamp(packet.tiltXDeg, -90, 90) * 100), false);
  view.setInt16(20, Math.round(clamp(packet.tiltYDeg, -90, 90) * 100), false);
  view.setUint16(22, Math.min(35999, Math.round(normalizedRoll * 100)), false);
  view.setUint8(3, computeStylusChecksum(bytes));
  return bytes;
}

/** 24바이트 스타일러스 바이너리 데이터그램을 복원하며 길이·버전·체크섬을 검증한다. */
export function decodeStylusDatagram(bytes: Uint8Array): StylusDatagramDecodeResult {
  if (bytes.byteLength !== STYLUS_DATAGRAM_BYTES) {
    return { ok: false, reason: "invalid-length" };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== STYLUS_DATAGRAM_VERSION) {
    return { ok: false, reason: "unsupported-version" };
  }
  if (view.getUint8(3) !== computeStylusChecksum(bytes)) {
    return { ok: false, reason: "checksum-mismatch" };
  }
  const flags = view.getUint8(1);
  const phase = STYLUS_PHASES[flags & 0x03] ?? "move";
  return {
    ok: true,
    packet: {
      seq: view.getUint32(4, false),
      timestampMs: view.getUint32(8, false),
      phase,
      isEraserEnd: (flags & 0x04) !== 0,
      pointerId: view.getUint8(2),
      xNorm: view.getUint16(12, false) / 65535,
      yNorm: view.getUint16(14, false) / 65535,
      pressure: view.getUint16(16, false) / 65535,
      tiltXDeg: view.getInt16(18, false) / 100,
      tiltYDeg: view.getInt16(20, false) / 100,
      barrelRollDeg: view.getUint16(22, false) / 100,
    },
  };
}

export function createStylusStreamFilter(): StylusStreamFilterState {
  return {
    lastAcceptedSeq: null,
    lastAcceptedSeqByPointer: {},
    acceptedCount: 0,
    droppedStaleCount: 0,
    droppedDuplicateCount: 0,
    droppedInvalidJumpCount: 0,
    droppedInvalidCount: 0,
    resetCount: 0,
  };
}

/** 연결 재설정 시 전체 또는 특정 pointerId의 시퀀스 기준을 안전하게 초기화한다. */
export function resetStylusStreamFilter(
  state: StylusStreamFilterState,
  pointerId?: number,
): StylusStreamFilterState {
  if (pointerId === undefined) {
    return {
      ...state,
      lastAcceptedSeq: null,
      lastAcceptedSeqByPointer: {},
      resetCount: state.resetCount + 1,
    };
  }
  const nextByPointer: Record<number, number> = { ...state.lastAcceptedSeqByPointer };
  delete nextByPointer[pointerId];
  return {
    ...state,
    lastAcceptedSeq: Object.keys(nextByPointer).length === 0 ? null : state.lastAcceptedSeq,
    lastAcceptedSeqByPointer: nextByPointer,
    resetCount: state.resetCount + 1,
  };
}

/**
 * 비순서 UDP 채널(ordered:false, maxRetransmits:0)의 스타일러스 시퀀스를 pointerId별로 추적한다.
 * 부호 없는 32비트 모듈러 차이로 랩어라운드를 허용하고 0xFFFFFFFF 포이즈닝·비정상 점프(> 1200)를 차단하며,
 * 새 획 시작(phase === "down") 시 해당 pointerId의 기준 시퀀스를 안전하게 재설정한다.
 */
export function ingestStylusDatagram(
  state: StylusStreamFilterState,
  bytes: Uint8Array,
): { readonly nextState: StylusStreamFilterState; readonly result: StylusStreamIngestResult } {
  const decoded = decodeStylusDatagram(bytes);
  if (!decoded.ok) {
    return {
      nextState: { ...state, droppedInvalidCount: state.droppedInvalidCount + 1 },
      result: { status: "dropped-invalid", reason: decoded.reason },
    };
  }

  const { packet } = decoded;
  const prevSeq = state.lastAcceptedSeqByPointer[packet.pointerId];

  if (prevSeq !== undefined && packet.phase !== "down") {
    const delta = (packet.seq - prevSeq) >>> 0;
    if (delta === 0) {
      return {
        nextState: { ...state, droppedDuplicateCount: state.droppedDuplicateCount + 1 },
        result: { status: "dropped-duplicate", seq: packet.seq, pointerId: packet.pointerId },
      };
    }
    if (delta >= STYLUS_HALF_SEQ_SPACE) {
      return {
        nextState: { ...state, droppedStaleCount: state.droppedStaleCount + 1 },
        result: { status: "dropped-stale", seq: packet.seq, lastAcceptedSeq: prevSeq, pointerId: packet.pointerId },
      };
    }
    if (delta > STYLUS_MAX_FORWARD_SEQ_JUMP) {
      return {
        nextState: { ...state, droppedInvalidJumpCount: state.droppedInvalidJumpCount + 1 },
        result: {
          status: "dropped-invalid-jump",
          seq: packet.seq,
          lastAcceptedSeq: prevSeq,
          delta,
          pointerId: packet.pointerId,
        },
      };
    }
  }

  const sequenceReset = prevSeq !== undefined && packet.phase === "down";
  const nextByPointer: Record<number, number> = {
    ...state.lastAcceptedSeqByPointer,
    [packet.pointerId]: packet.seq,
  };
  return {
    nextState: {
      ...state,
      lastAcceptedSeq: packet.seq,
      lastAcceptedSeqByPointer: nextByPointer,
      acceptedCount: state.acceptedCount + 1,
      resetCount: sequenceReset ? state.resetCount + 1 : state.resetCount,
    },
    result: sequenceReset ? { status: "accepted", packet, sequenceReset: true } : { status: "accepted", packet },
  };
}

/** 초저대역폭(<= 15 KB/s) 벡터 스트로크 라이브 브로드캐스트 바이너리 청크를 인코딩한다. */
export function packVectorStrokeBroadcastChunk(
  input: VectorStrokeBroadcastInput,
): VectorStrokeBroadcastChunk {
  const points = input.points;
  const sampleCount = points.length;
  if (sampleCount > VECTOR_MAX_SAMPLES) {
    throw new RangeError(`벡터 스트로크 샘플 수(${sampleCount})가 최대 허용치(${VECTOR_MAX_SAMPLES})를 초과했습니다.`);
  }

  const sampleRateHz = Math.max(1, Math.round(clamp(input.sampleRateHz, 1, 240)));
  const deltaCount = Math.max(0, sampleCount - 1);
  const byteLength =
    sampleCount === 0
      ? VECTOR_HEADER_BYTES
      : VECTOR_HEADER_BYTES + VECTOR_ANCHOR_BYTES + deltaCount * VECTOR_DELTA_BYTES;

  const payload = new Uint8Array(byteLength);
  const view = new DataView(payload.buffer);
  const colorDigest = sha256Bytes(`${input.brushId}|${input.colorOklch}`);

  payload[0] = VECTOR_CHUNK_MAGIC[0];
  payload[1] = VECTOR_CHUNK_MAGIC[1];
  payload[2] = VECTOR_CHUNK_MAGIC[2];
  payload[3] = VECTOR_CHUNK_MAGIC[3];
  view.setUint32(4, Math.max(0, Math.round(input.strokeId)) >>> 0, false);
  view.setUint8(8, clamp(Math.round(input.layerIndex), 0, 255));
  view.setUint16(9, Math.round(clamp(input.widthPx, 0.5, 600) * 10), false);
  view.setUint16(11, sampleRateHz, false);
  view.setUint16(13, sampleCount, false);
  view.setUint8(15, colorDigest[0] ?? 0);

  let prevXDeci = 0;
  let prevYDeci = 0;
  if (sampleCount > 0) {
    const first = points[0];
    if (first) {
      prevXDeci = Math.round(clamp(first.x, -3276, 3276) * 10);
      prevYDeci = Math.round(clamp(first.y, -3276, 3276) * 10);
      view.setInt16(16, prevXDeci, false);
      view.setInt16(18, prevYDeci, false);
      view.setUint8(20, Math.round(clamp(first.pressure, 0, 1) * 255));
      view.setUint8(21, 0);
    }
    for (let i = 1; i < sampleCount; i += 1) {
      const pt = points[i];
      if (!pt) continue;
      const xDeci = Math.round(clamp(pt.x, -3276, 3276) * 10);
      const yDeci = Math.round(clamp(pt.y, -3276, 3276) * 10);
      const dx = clamp(xDeci - prevXDeci, -32768, 32767);
      const dy = clamp(yDeci - prevYDeci, -32768, 32767);
      prevXDeci += dx;
      prevYDeci += dy;
      const offset = VECTOR_HEADER_BYTES + VECTOR_ANCHOR_BYTES + (i - 1) * VECTOR_DELTA_BYTES;
      view.setInt16(offset, dx, false);
      view.setInt16(offset + 2, dy, false);
      view.setUint8(offset + 4, Math.round(clamp(pt.pressure, 0, 1) * 255));
    }
  }

  const firstTs = points[0]?.timestampMs ?? 0;
  const lastTs = points[sampleCount - 1]?.timestampMs ?? 0;
  const observedSpanMs = sampleCount >= 2 ? Math.max(1, lastTs - firstTs) : 0;
  const nominalSpanMs = Math.max(1, Math.round((sampleCount / sampleRateHz) * 1000));
  const durationMs = Math.max(observedSpanMs, nominalSpanMs);
  const measuredBytesPerSec = (byteLength / durationMs) * 1000;
  const sustainedBytesPerSec = VECTOR_HEADER_BYTES + VECTOR_ANCHOR_BYTES + sampleRateHz * VECTOR_DELTA_BYTES;
  const estimatedBytesPerSec = Math.round(Math.max(measuredBytesPerSec, sustainedBytesPerSec));
  const estimatedKiloBytesPerSec = Number((estimatedBytesPerSec / 1024).toFixed(2));
  const bandwidthSavingsRatio = Number(
    clamp(1 - estimatedKiloBytesPerSec / VIDEO_1080P_BASELINE_KBPS, 0, 1).toFixed(4),
  );

  return {
    strokeId: Math.max(0, Math.round(input.strokeId)),
    sampleCount,
    durationMs,
    payload,
    byteLength,
    estimatedBytesPerSec,
    estimatedKiloBytesPerSec,
    video1080pBaselineKiloBytesPerSec: VIDEO_1080P_BASELINE_KBPS,
    bandwidthSavingsRatio,
    withinUltraLowBandwidthBudget: estimatedKiloBytesPerSec <= VECTOR_BROADCAST_MAX_KBPS,
    maxBudgetKiloBytesPerSec: VECTOR_BROADCAST_MAX_KBPS,
  };
}

/** 벡터 스트로크 라이브 브로드캐스트 바이너리 청크를 복원하며 경계·샘플레이트·폭·좌표 범위를 검증한다. */
export function unpackVectorStrokeBroadcastChunk(payload: Uint8Array): UnpackedVectorStrokeChunk | null {
  if (payload.byteLength < VECTOR_HEADER_BYTES) return null;
  if (
    payload[0] !== VECTOR_CHUNK_MAGIC[0] ||
    payload[1] !== VECTOR_CHUNK_MAGIC[1] ||
    payload[2] !== VECTOR_CHUNK_MAGIC[2] ||
    payload[3] !== VECTOR_CHUNK_MAGIC[3]
  ) {
    return null;
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const strokeId = view.getUint32(4, false);
  const layerIndex = view.getUint8(8);
  const widthPx = view.getUint16(9, false) / 10;
  const sampleRateHz = view.getUint16(11, false);
  const sampleCount = view.getUint16(13, false);

  if (sampleRateHz < 1 || sampleRateHz > 240 || widthPx < 0.5 || widthPx > 600) {
    return null;
  }
  if (sampleCount === 0) {
    if (payload.byteLength !== VECTOR_HEADER_BYTES) return null;
    return { strokeId, layerIndex, widthPx, sampleRateHz, points: [] };
  }
  const expectedLength = VECTOR_HEADER_BYTES + VECTOR_ANCHOR_BYTES + (sampleCount - 1) * VECTOR_DELTA_BYTES;
  if (payload.byteLength !== expectedLength) return null;

  const points: { readonly x: number; readonly y: number; readonly pressure: number }[] = [];
  let accXDeci = view.getInt16(16, false);
  let accYDeci = view.getInt16(18, false);
  if (Math.abs(accXDeci) > VECTOR_MAX_COORD_DECI || Math.abs(accYDeci) > VECTOR_MAX_COORD_DECI) {
    return null;
  }
  points.push({ x: accXDeci / 10, y: accYDeci / 10, pressure: view.getUint8(20) / 255 });

  for (let i = 1; i < sampleCount; i += 1) {
    const offset = VECTOR_HEADER_BYTES + VECTOR_ANCHOR_BYTES + (i - 1) * VECTOR_DELTA_BYTES;
    accXDeci += view.getInt16(offset, false);
    accYDeci += view.getInt16(offset + 2, false);
    if (Math.abs(accXDeci) > VECTOR_MAX_COORD_DECI || Math.abs(accYDeci) > VECTOR_MAX_COORD_DECI) {
      return null;
    }
    points.push({
      x: accXDeci / 10,
      y: accYDeci / 10,
      pressure: view.getUint8(offset + 4) / 255,
    });
  }

  return { strokeId, layerIndex, widthPx, sampleRateHz, points };
}

function buildBlockedCdnPlan(
  episodeId: string,
  allChunkIds: readonly string[],
  blockedReason: NonNullable<PublicWebRtcCdnRelayPlan["blockedReason"]>,
  summaryKo: string,
): PublicWebRtcCdnRelayPlan {
  return {
    episodeId,
    allowed: false,
    channelRole: "reliable-control",
    failClosedPolicy: "unpublished-never-relayed",
    blockedReason,
    assignments: [],
    originFallbackChunks: allChunkIds,
    p2pOffloadRatio: 0,
    originEgressSavedBytes: 0,
    summaryKo,
  };
}

/**
 * 공개 에피소드 전용 WebRTC P2P CDN 청크 릴레이 계획을 수립한다.
 * 미공개·비공개·예약 원고는 fail-closed로 P2P 피어 공유를 원천 차단한다.
 */
export function planPublicWebRtcCdnRelay(input: PublicWebRtcCdnRelayInput): PublicWebRtcCdnRelayPlan {
  const allChunkIds = input.chunks.map((chunk) => chunk.chunkId);

  if (input.visibility !== "published") {
    return buildBlockedCdnPlan(
      input.episodeId,
      allChunkIds,
      "unpublished-manuscript-blocked",
      "미공개 원고는 보호 정책에 따라 공개 P2P 릴레이를 전면 차단하고 로컬/원본 경로만 사용합니다.",
    );
  }
  if (!input.rightsCleared) {
    return buildBlockedCdnPlan(
      input.episodeId,
      allChunkIds,
      "rights-not-cleared",
      "권리 확인(Rights BOM)이 완료되지 않아 P2P 분산 전송을 보류했습니다.",
    );
  }
  const invalidHashChunk = input.chunks.find(
    (chunk) => !HEX_64_PATTERN.test(chunk.sha256Hex) || chunk.byteLength <= 0,
  );
  if (invalidHashChunk) {
    return buildBlockedCdnPlan(
      input.episodeId,
      allChunkIds,
      "invalid-chunk-hash",
      "SHA-256 무결성 해시가 누락되거나 잘못된 청크가 있어 P2P 릴레이를 중단했습니다.",
    );
  }
  const healthyPeers = input.peerIds.map((peer) => peer.trim()).filter((peer) => peer.length > 0);
  if (healthyPeers.length === 0) {
    return buildBlockedCdnPlan(
      input.episodeId,
      allChunkIds,
      "no-available-peers",
      "현재 연결 가능한 공개 피어가 없어 원본 CDN에서 직접 전송합니다.",
    );
  }

  const assignments: PublicWebRtcCdnChunkAssignment[] = [];
  let savedBytes = 0;
  let totalBytes = 0;

  for (let i = 0; i < input.chunks.length; i += 1) {
    const chunk = input.chunks[i];
    if (!chunk) continue;
    totalBytes += chunk.byteLength;
    const peerId = healthyPeers[i % healthyPeers.length] ?? healthyPeers[0] ?? "";
    assignments.push({
      chunkId: chunk.chunkId,
      cutIndex: chunk.cutIndex,
      peerId,
      sha256Hex: chunk.sha256Hex.toLowerCase(),
      byteLength: chunk.byteLength,
      verifyHashBeforeRender: true,
    });
    savedBytes += chunk.byteLength;
  }

  const p2pOffloadRatio = totalBytes > 0 ? Number((savedBytes / totalBytes).toFixed(4)) : 0;
  return {
    episodeId: input.episodeId,
    allowed: true,
    channelRole: "reliable-control",
    failClosedPolicy: "unpublished-never-relayed",
    blockedReason: null,
    assignments,
    originFallbackChunks: [],
    p2pOffloadRatio,
    originEgressSavedBytes: savedBytes,
    summaryKo: `공개 회차 청크 ${assignments.length}건을 피어 ${healthyPeers.length}곳에서 SHA-256 검증 후 분산 수신합니다.`,
  };
}
