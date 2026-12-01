/**
 * WebRTC 초저지연 듀얼스크린 페어링 · 240Hz 무선 스타일러스 바이너리 패킷 코덱 ·
 * 15 KB/s 미만 벡터 스트로크 라이브 브로드캐스트 · 공개 에피소드 전용 P2P CDN 스케줄러.
 */

import {
  QR_PAIRING_MAX_CLOCK_SKEW_MS,
  QR_PAIRING_MAX_TTL_MS,
  QR_PAIRING_MIN_TTL_MS,
  QR_PAIRING_PROTOCOL_PREFIX,
  QR_PAIRING_VERSION,
  STYLUS_DATAGRAM_BYTES,
  STYLUS_DATAGRAM_VERSION,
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
  type WebRtcQrDecodeResult,
  type WebRtcQrPairingOfferInput,
  type WebRtcQrPairingPayload,
} from "./webrtc-mirror-voice-types";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

const STYLUS_PHASES: readonly StylusPacketPhase[] = ["hover", "down", "move", "up"];
const HEX_64_PATTERN = /^[0-9a-f]{64}$/i;
const HEX_NONCE_PATTERN = /^[0-9a-f]{16,64}$/i;
const VECTOR_CHUNK_MAGIC = [0x54, 0x53, 0x56, 0x31] as const; // "TSV1"
const VECTOR_HEADER_BYTES = 16;
const VECTOR_ANCHOR_BYTES = 6;
const VECTOR_DELTA_BYTES = 5;

const rotr32 = (value: number, bits: number): number => (value >>> bits) | (value << (32 - bits));
const encodeUtf8 = (input: string): Uint8Array => new TextEncoder().encode(input);
const decodeUtf8 = (bytes: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(bytes);
const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** 브라우저·Node 공통으로 동작하는 순수 ES2017 SHA-256 다이제스트. */
export function sha256Bytes(input: string | Uint8Array): Uint8Array {
  const data = typeof input === "string" ? encodeUtf8(input) : input;
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  const h = new Uint32Array(SHA256_INIT);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const w15 = w[i - 15] ?? 0;
      const w2 = w[i - 2] ?? 0;
      const s0 = rotr32(w15, 7) ^ rotr32(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr32(w2, 17) ^ rotr32(w2, 19) ^ (w2 >>> 10);
      w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) >>> 0;
    }

    let a = h[0] ?? 0;
    let b = h[1] ?? 0;
    let c = h[2] ?? 0;
    let d = h[3] ?? 0;
    let e = h[4] ?? 0;
    let f = h[5] ?? 0;
    let g = h[6] ?? 0;
    let hh = h[7] ?? 0;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + (SHA256_K[i] ?? 0) + (w[i] ?? 0)) >>> 0;
      const s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = ((h[0] ?? 0) + a) >>> 0;
    h[1] = ((h[1] ?? 0) + b) >>> 0;
    h[2] = ((h[2] ?? 0) + c) >>> 0;
    h[3] = ((h[3] ?? 0) + d) >>> 0;
    h[4] = ((h[4] ?? 0) + e) >>> 0;
    h[5] = ((h[5] ?? 0) + f) >>> 0;
    h[6] = ((h[6] ?? 0) + g) >>> 0;
    h[7] = ((h[7] ?? 0) + hh) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) {
    outView.setUint32(i * 4, h[i] ?? 0, false);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  }
  return out;
}

export function sha256Hex(input: string | Uint8Array): string {
  return bytesToHex(sha256Bytes(input));
}

/** RFC 2104 HMAC-SHA256 서명 계산 (QR 페어링 무결성 검증용). */
export function hmacSha256Hex(secret: string, message: string): string {
  const blockSize = 64;
  let keyBytes = encodeUtf8(secret);
  if (keyBytes.length > blockSize) {
    keyBytes = sha256Bytes(keyBytes);
  }
  const normalizedKey = new Uint8Array(blockSize);
  normalizedKey.set(keyBytes);

  const oKeyPad = new Uint8Array(blockSize);
  const iKeyPad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i += 1) {
    const k = normalizedKey[i] ?? 0;
    oKeyPad[i] = k ^ 0x5c;
    iKeyPad[i] = k ^ 0x36;
  }

  const msgBytes = encodeUtf8(message);
  const inner = new Uint8Array(blockSize + msgBytes.length);
  inner.set(iKeyPad, 0);
  inner.set(msgBytes, blockSize);
  const innerHash = sha256Bytes(inner);

  const outer = new Uint8Array(blockSize + innerHash.length);
  outer.set(oKeyPad, 0);
  outer.set(innerHash, blockSize);
  return bytesToHex(sha256Bytes(outer));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(encoded: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((encoded.length + 3) % 4);
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function buildCanonicalQrMacInput(p: Omit<WebRtcQrPairingPayload, "macHex">): string {
  return [
    String(p.version), p.sessionId, p.hostPeerId, p.roomCode, p.sdpFingerprint,
    p.iceCandidatesSummary.join(","), String(p.issuedAtMs), String(p.expiresAtMs),
    p.nonceHex, p.hostDeviceName, p.initialOrientation,
  ].join("|");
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

/** 만료 TTL과 HMAC-SHA256 세션 논스를 포함한 컴팩트 QR 페어링 오퍼를 인코딩한다. */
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
  const nonceHex =
    input.nonceHex && HEX_NONCE_PATTERN.test(input.nonceHex)
      ? input.nonceHex.toLowerCase()
      : sha256Hex(`${sessionId}:${hostPeerId}:${roomCode}:${issuedAtMs}`).slice(0, 32);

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

/** QR 페어링 오퍼를 검증하며 만료·위변조·형식 오류 시 즉시 차단(fail-closed)한다. */
export function decodeWebRtcQrPairingOffer(
  encodedOffer: string,
  signingSecret: string,
  nowMs: number,
): WebRtcQrDecodeResult {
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
    typeof issuedAtMs !== "number" || !Number.isFinite(issuedAtMs) ||
    typeof expiresAtMs !== "number" || !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= issuedAtMs || !validOrientation || !validIce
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
    acceptedCount: 0,
    droppedStaleCount: 0,
    droppedDuplicateCount: 0,
    droppedInvalidCount: 0,
  };
}

/** 비순서 UDP 채널(ordered:false, maxRetransmits:0)의 지연·역전 패킷을 단조 시퀀스로 폐기한다. */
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
  if (state.lastAcceptedSeq !== null) {
    if (packet.seq === state.lastAcceptedSeq) {
      return {
        nextState: { ...state, droppedDuplicateCount: state.droppedDuplicateCount + 1 },
        result: { status: "dropped-duplicate", seq: packet.seq },
      };
    }
    if (packet.seq < state.lastAcceptedSeq) {
      return {
        nextState: { ...state, droppedStaleCount: state.droppedStaleCount + 1 },
        result: { status: "dropped-stale", seq: packet.seq, lastAcceptedSeq: state.lastAcceptedSeq },
      };
    }
  }
  return {
    nextState: {
      ...state,
      lastAcceptedSeq: packet.seq,
      acceptedCount: state.acceptedCount + 1,
    },
    result: { status: "accepted", packet },
  };
}

/** 초저대역폭(<= 15 KB/s) 벡터 스트로크 라이브 브로드캐스트 바이너리 청크를 인코딩한다. */
export function packVectorStrokeBroadcastChunk(
  input: VectorStrokeBroadcastInput,
): VectorStrokeBroadcastChunk {
  const points = input.points;
  const sampleCount = points.length;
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
  view.setUint16(13, Math.min(65535, sampleCount), false);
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

/** 벡터 스트로크 라이브 브로드캐스트 바이너리 청크를 복원한다. */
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

  if (sampleCount === 0) {
    return { strokeId, layerIndex, widthPx, sampleRateHz, points: [] };
  }
  const expectedLength = VECTOR_HEADER_BYTES + VECTOR_ANCHOR_BYTES + (sampleCount - 1) * VECTOR_DELTA_BYTES;
  if (payload.byteLength !== expectedLength) return null;

  const points: { readonly x: number; readonly y: number; readonly pressure: number }[] = [];
  let accXDeci = view.getInt16(16, false);
  let accYDeci = view.getInt16(18, false);
  points.push({ x: accXDeci / 10, y: accYDeci / 10, pressure: view.getUint8(20) / 255 });

  for (let i = 1; i < sampleCount; i += 1) {
    const offset = VECTOR_HEADER_BYTES + VECTOR_ANCHOR_BYTES + (i - 1) * VECTOR_DELTA_BYTES;
    accXDeci += view.getInt16(offset, false);
    accYDeci += view.getInt16(offset + 2, false);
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
