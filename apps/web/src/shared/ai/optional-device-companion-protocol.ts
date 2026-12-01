/**
 * 선택형 동반 기기 제로-마찰 QR 페어링 및 48바이트 자이로 쿼터니언 가상 카메라 프로토콜.
 *
 * - 동반 기기 연결은 선택 사항이며 미연결 시 웹 스튜디오 단독 실행을 유지한다.
 * - IP·포트 입력 없이 120초 TTL HMAC-SHA256 서명 `toonstudio://pair` 딥링크·QR·6자리 코드만 사용한다.
 * - 48바이트 바이너리(CRC32 포함) 자이로 쿼터니언 패킷 검증·Recenter 드리프트 보정·
 *   STUN 차단 시 `wss://realtime.toonstudio.cloud/companion-relay` 좌표 릴레이 폴백을 제공한다.
 */

export const COMPANION_PAIRING_SCHEME = "toonstudio://pair";
export const COMPANION_PAIRING_TTL_MS = 120_000;
export const COMPANION_PAIRING_MAX_CLOCK_SKEW_MS = 5_000;
export const COMPANION_RELAY_WEBSOCKET_URL = "wss://realtime.toonstudio.cloud/companion-relay";

export const GYRO_CAMERA_FRAME_BYTE_LENGTH = 48;
export const GYRO_CAMERA_FRAME_MAGIC = 0x54534731; // "TSG1"
export const GYRO_FLAG_RECENTER_REQUESTED = 1 << 0;
export const GYRO_FLAG_ANGULAR_VELOCITY_GUARD = 1 << 1;

const SESSION_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{7,47}$/u;
const SHORT_CODE_PATTERN = /^\d{6}$/u;
const NONCE_PATTERN = /^[a-f0-9]{16,64}$/u;
const SIGNATURE_HEX_PATTERN = /^[a-f0-9]{64}$/u;
const FORBIDDEN_HOST_OR_PORT_PATTERN =
  /(?:^|[?&])(?:ip|host|port|addr|lan)=|(?:\b\d{1,3}(?:\.\d{1,3}){3}\b)|localhost:\d+/iu;

export interface CompanionPairingToken {
  readonly sessionId: string;
  readonly shortCode: string;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly nonce: string;
  readonly signatureHex: string;
  readonly deeplinkUrl: string;
  readonly qrPayload: string;
}

export interface CreateCompanionPairingTokenInput {
  readonly sessionId: string;
  readonly shortCode: string;
  readonly nonce: string;
  readonly signingSecret: string;
  readonly issuedAtMs: number;
  readonly ttlMs?: number;
}

export interface CompanionPairingVerificationResult {
  readonly valid: boolean;
  readonly reason: "ok" | "invalid_format" | "ttl_exceeds_limit" | "expired" | "issued_in_future" | "invalid_signature";
  readonly remainingMs: number;
}

export interface GyroQuaternion {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface GyroCameraFrame {
  readonly sequence: number;
  readonly timestampMs: number;
  readonly quaternion: GyroQuaternion;
  readonly fovDeg: number;
  readonly dollyOffsetMeters: number;
  readonly recenterRequested: boolean;
  readonly angularVelocityGuarded: boolean;
}

export interface GyroRecenterState {
  readonly referenceQuaternion: GyroQuaternion;
  readonly recenterCount: number;
  readonly lastRecenteredAtMs: number | null;
}

export interface CompanionTransportProbe {
  readonly companionOptedIn: boolean;
  readonly webrtcSupported: boolean;
  readonly webrtcStunReachable: boolean;
  readonly websocketSupported: boolean;
}

export interface CompanionTransportPlan {
  readonly mode: "standalone_disabled" | "webrtc_p2p_datachannel" | "websocket_coordinate_relay";
  readonly requiresCompanion: boolean;
  readonly endpointUrl: string | null;
  readonly fallbackEndpointUrl: string | null;
  readonly relayCoordinatesOnly: boolean;
  readonly labelKo: string;
  readonly guidanceKo: string;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (0xedb88320 ^ (crc >>> 1)) >>> 0 : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array, length: number): number {
  let crc = 0xffffffff;
  for (let i = 0; i < length; i += 1) {
    crc = (CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

function constantTimeHexEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

function canonicalPairingMessage(t: Pick<CompanionPairingToken, "sessionId" | "shortCode" | "issuedAtMs" | "expiresAtMs" | "nonce">): string {
  return ["toonstudio-companion-pair", t.sessionId, t.shortCode, String(t.issuedAtMs), String(t.expiresAtMs), t.nonce].join("|");
}

async function signHmacSha256Hex(secret: string, message: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("Web Crypto Subtle API가 없어 페어링 서명을 생성할 수 없어요.");
  const encoder = new TextEncoder();
  const key = await subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await subtle.sign("HMAC", key, encoder.encode(message));
  return bytesToHex(new Uint8Array(signature));
}

function validatePairingFields(t: Pick<CompanionPairingToken, "sessionId" | "shortCode" | "nonce" | "issuedAtMs" | "expiresAtMs">): boolean {
  return (
    SESSION_ID_PATTERN.test(t.sessionId) &&
    SHORT_CODE_PATTERN.test(t.shortCode) &&
    NONCE_PATTERN.test(t.nonce) &&
    Number.isSafeInteger(t.issuedAtMs) &&
    Number.isSafeInteger(t.expiresAtMs) &&
    t.issuedAtMs > 0 &&
    t.expiresAtMs > t.issuedAtMs
  );
}

/** 120초 TTL의 HMAC-SHA256 서명 기반 QR·6자리 페어링 토큰과 `toonstudio://pair` 딥링크를 발급한다. */
export async function createCompanionPairingToken(input: CreateCompanionPairingTokenInput): Promise<CompanionPairingToken> {
  const ttlMs = input.ttlMs ?? COMPANION_PAIRING_TTL_MS;
  if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0 || ttlMs > COMPANION_PAIRING_TTL_MS) {
    throw new Error("페어링 토큰 TTL은 1ms~120,000ms 범위여야 해요.");
  }
  if (!input.signingSecret || input.signingSecret.trim().length < 16) {
    throw new Error("페어링 서명 키 길이가 최소 기준(16자) 미만이에요.");
  }
  const expiresAtMs = input.issuedAtMs + ttlMs;
  const base = { sessionId: input.sessionId, shortCode: input.shortCode, nonce: input.nonce, issuedAtMs: input.issuedAtMs, expiresAtMs };
  if (!validatePairingFields(base)) {
    throw new Error("유효하지 않은 페어링 세션·6자리 코드·논스 형식이에요.");
  }
  const signatureHex = await signHmacSha256Hex(input.signingSecret, canonicalPairingMessage(base));
  const params = new URLSearchParams({
    session: input.sessionId, code: input.shortCode, iat: String(input.issuedAtMs),
    exp: String(expiresAtMs), nonce: input.nonce, sig: signatureHex,
  });
  const deeplinkUrl = `${COMPANION_PAIRING_SCHEME}?${params.toString()}`;
  return Object.freeze({ ...base, signatureHex, deeplinkUrl, qrPayload: deeplinkUrl });
}

/** `toonstudio://pair` 딥링크를 파싱한다. IP·포트 수동 매개변수가 포함되면 즉시 거부한다. */
export function parseCompanionPairingDeeplink(uri: string): CompanionPairingToken | null {
  if (!uri.startsWith(`${COMPANION_PAIRING_SCHEME}?`) || FORBIDDEN_HOST_OR_PORT_PATTERN.test(uri)) return null;
  const params = new URLSearchParams(uri.slice(COMPANION_PAIRING_SCHEME.length + 1));
  const base = {
    sessionId: params.get("session") ?? "",
    shortCode: params.get("code") ?? "",
    issuedAtMs: Number(params.get("iat") ?? ""),
    expiresAtMs: Number(params.get("exp") ?? ""),
    nonce: params.get("nonce") ?? "",
  };
  const signatureHex = (params.get("sig") ?? "").toLowerCase();
  if (!validatePairingFields(base) || !SIGNATURE_HEX_PATTERN.test(signatureHex)) return null;
  return Object.freeze({ ...base, signatureHex, deeplinkUrl: uri, qrPayload: uri });
}

/** 페어링 토큰의 120초 TTL과 HMAC-SHA256 서명을 상수 시간 비교로 검증한다. */
export async function verifyCompanionPairingToken(
  token: Pick<CompanionPairingToken, "sessionId" | "shortCode" | "issuedAtMs" | "expiresAtMs" | "nonce" | "signatureHex">,
  signingSecret: string,
  nowMs: number,
): Promise<CompanionPairingVerificationResult> {
  if (!signingSecret || !validatePairingFields(token) || !SIGNATURE_HEX_PATTERN.test(token.signatureHex.toLowerCase())) {
    return Object.freeze({ valid: false, reason: "invalid_format", remainingMs: 0 });
  }
  if (token.expiresAtMs - token.issuedAtMs > COMPANION_PAIRING_TTL_MS) {
    return Object.freeze({ valid: false, reason: "ttl_exceeds_limit", remainingMs: 0 });
  }
  if (token.issuedAtMs > nowMs + COMPANION_PAIRING_MAX_CLOCK_SKEW_MS) {
    return Object.freeze({ valid: false, reason: "issued_in_future", remainingMs: 0 });
  }
  if (nowMs >= token.expiresAtMs) {
    return Object.freeze({ valid: false, reason: "expired", remainingMs: 0 });
  }
  const expectedHex = await signHmacSha256Hex(signingSecret, canonicalPairingMessage(token));
  if (!constantTimeHexEqual(expectedHex, token.signatureHex.toLowerCase())) {
    return Object.freeze({ valid: false, reason: "invalid_signature", remainingMs: 0 });
  }
  return Object.freeze({ valid: true, reason: "ok", remainingMs: token.expiresAtMs - nowMs });
}

function normalizeUnitQuaternion(q: GyroQuaternion): GyroQuaternion | null {
  if (!Number.isFinite(q.x) || !Number.isFinite(q.y) || !Number.isFinite(q.z) || !Number.isFinite(q.w)) return null;
  const norm = Math.hypot(q.x, q.y, q.z, q.w);
  if (!Number.isFinite(norm) || Math.abs(norm - 1) > 0.05) return null;
  return Object.freeze({ x: q.x / norm, y: q.y / norm, z: q.z / norm, w: q.w / norm });
}

function multiplyQuaternions(a: GyroQuaternion, b: GyroQuaternion): GyroQuaternion {
  return Object.freeze({
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  });
}

function conjugateQuaternion(q: GyroQuaternion): GyroQuaternion {
  return Object.freeze({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
}

/** 스마트폰 자이로 가상 카메라 프레임을 정확히 48바이트 바이너리(CRC32 포함)로 직렬화한다. */
export function encodeGyroCameraFrame(frame: GyroCameraFrame): Uint8Array {
  const unitQ = normalizeUnitQuaternion(frame.quaternion);
  if (!unitQ) throw new Error("자이로 쿼터니언이 단위 길이 허용 오차(±0.05)를 벗어났어요.");
  if (!Number.isInteger(frame.sequence) || frame.sequence < 0 || frame.sequence > 0xffffffff) {
    throw new Error("패킷 시퀀스 번호가 uint32 범위를 벗어났어요.");
  }
  if (!Number.isFinite(frame.timestampMs) || frame.timestampMs < 0) throw new Error("유효하지 않은 타임스탬프예요.");
  if (!Number.isFinite(frame.fovDeg) || frame.fovDeg < 15 || frame.fovDeg > 120) {
    throw new Error("가상 카메라 화각(FOV)은 15~120도 범위여야 해요.");
  }
  if (!Number.isFinite(frame.dollyOffsetMeters) || frame.dollyOffsetMeters < -20 || frame.dollyOffsetMeters > 20) {
    throw new Error("돌리 이동량은 -20~20m 범위여야 해요.");
  }
  const buffer = new ArrayBuffer(GYRO_CAMERA_FRAME_BYTE_LENGTH);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  view.setUint32(0, GYRO_CAMERA_FRAME_MAGIC, true);
  view.setUint32(4, frame.sequence, true);
  view.setFloat64(8, frame.timestampMs, true);
  view.setFloat32(16, unitQ.x, true);
  view.setFloat32(20, unitQ.y, true);
  view.setFloat32(24, unitQ.z, true);
  view.setFloat32(28, unitQ.w, true);
  view.setFloat32(32, frame.fovDeg, true);
  view.setFloat32(36, frame.dollyOffsetMeters, true);
  const flags =
    (frame.recenterRequested ? GYRO_FLAG_RECENTER_REQUESTED : 0) |
    (frame.angularVelocityGuarded ? GYRO_FLAG_ANGULAR_VELOCITY_GUARD : 0);
  view.setUint32(40, flags, true);
  view.setUint32(44, computeCrc32(bytes, 44), true);
  return bytes;
}

/** 48바이트 자이로 바이너리 패킷의 길이·매직 헤더·CRC32·쿼터니언 정규성을 검증한다. */
export function decodeAndValidateGyroCameraFrame(
  bytes: Uint8Array,
): { readonly valid: true; readonly frame: GyroCameraFrame } | { readonly valid: false; readonly reason: string } {
  if (bytes.byteLength !== GYRO_CAMERA_FRAME_BYTE_LENGTH) return Object.freeze({ valid: false, reason: "invalid_byte_length" });
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GYRO_CAMERA_FRAME_MAGIC) return Object.freeze({ valid: false, reason: "invalid_magic" });
  if (view.getUint32(44, true) !== computeCrc32(bytes, 44)) return Object.freeze({ valid: false, reason: "crc32_mismatch" });

  const sequence = view.getUint32(4, true);
  const timestampMs = view.getFloat64(8, true);
  const quaternion = normalizeUnitQuaternion({
    x: view.getFloat32(16, true), y: view.getFloat32(20, true),
    z: view.getFloat32(24, true), w: view.getFloat32(28, true),
  });
  const fovDeg = view.getFloat32(32, true);
  const dollyOffsetMeters = view.getFloat32(36, true);
  const flags = view.getUint32(40, true);

  if (!quaternion) return Object.freeze({ valid: false, reason: "invalid_quaternion" });
  if (!Number.isFinite(timestampMs) || timestampMs < 0) return Object.freeze({ valid: false, reason: "invalid_timestamp" });
  if (!Number.isFinite(fovDeg) || fovDeg < 15 || fovDeg > 120) return Object.freeze({ valid: false, reason: "fov_out_of_range" });
  if (!Number.isFinite(dollyOffsetMeters) || dollyOffsetMeters < -20 || dollyOffsetMeters > 20) {
    return Object.freeze({ valid: false, reason: "dolly_out_of_range" });
  }
  return Object.freeze({
    valid: true,
    frame: Object.freeze({
      sequence, timestampMs, quaternion, fovDeg, dollyOffsetMeters,
      recenterRequested: (flags & GYRO_FLAG_RECENTER_REQUESTED) !== 0,
      angularVelocityGuarded: (flags & GYRO_FLAG_ANGULAR_VELOCITY_GUARD) !== 0,
    }),
  });
}

/** Recenter(중앙 재정렬) 드리프트 보정 초기 상태를 생성한다. */
export function createGyroRecenterState(): GyroRecenterState {
  return Object.freeze({
    referenceQuaternion: Object.freeze({ x: 0, y: 0, z: 0, w: 1 }),
    recenterCount: 0,
    lastRecenteredAtMs: null,
  });
}

/** Recenter 요청 시 현재 센서 방향을 원점으로 재고정해 누적 드리프트를 즉시 제거한다. */
export function applyGyroRecenter(
  state: GyroRecenterState,
  frame: GyroCameraFrame,
  forceRecenter = false,
): { readonly nextState: GyroRecenterState; readonly relativeQuaternion: GyroQuaternion } {
  const unitRaw = normalizeUnitQuaternion(frame.quaternion) ?? { x: 0, y: 0, z: 0, w: 1 };
  const nextState: GyroRecenterState =
    forceRecenter || frame.recenterRequested
      ? Object.freeze({ referenceQuaternion: unitRaw, recenterCount: state.recenterCount + 1, lastRecenteredAtMs: frame.timestampMs })
      : state;
  const rawRelative = multiplyQuaternions(conjugateQuaternion(nextState.referenceQuaternion), unitRaw);
  const normalized = normalizeUnitQuaternion(rawRelative) ?? { x: 0, y: 0, z: 0, w: 1 };
  const canonical =
    normalized.w < 0
      ? Object.freeze({ x: -normalized.x, y: -normalized.y, z: -normalized.z, w: -normalized.w })
      : normalized;
  return Object.freeze({ nextState, relativeQuaternion: canonical });
}

/** 동반 기기 전송 경로 선택기: WebRTC STUN 차단 시 `realtime.toonstudio.cloud` 좌표 릴레이로 자동 전환한다. */
export function selectCompanionTransport(probe: CompanionTransportProbe): CompanionTransportPlan {
  if (!probe.companionOptedIn) {
    return Object.freeze({
      mode: "standalone_disabled", requiresCompanion: false, endpointUrl: null, fallbackEndpointUrl: null,
      relayCoordinatesOnly: true, labelKo: "단독 실행 모드 (보조 기기 미연결)",
      guidanceKo: "보조 기기를 연결하지 않아도 모든 핵심 스튜디오 기능을 그대로 쓸 수 있어요.",
    });
  }
  if (probe.webrtcSupported && probe.webrtcStunReachable) {
    return Object.freeze({
      mode: "webrtc_p2p_datachannel", requiresCompanion: false, endpointUrl: "webrtc://p2p-datachannel",
      fallbackEndpointUrl: COMPANION_RELAY_WEBSOCKET_URL, relayCoordinatesOnly: true,
      labelKo: "직접 연결 (WebRTC P2P)",
      guidanceKo: "같은 네트워크에서 지연이 낮은 직접 연결로 48바이트 카메라 좌표를 주고받아요.",
    });
  }
  return Object.freeze({
    mode: "websocket_coordinate_relay", requiresCompanion: false,
    endpointUrl: probe.websocketSupported ? COMPANION_RELAY_WEBSOCKET_URL : null,
    fallbackEndpointUrl: null, relayCoordinatesOnly: true,
    labelKo: "실시간 좌표 릴레이 (WebSocket 자동 전환)",
    guidanceKo: "방화벽·모바일 망에서 STUN 직접 연결이 막혀 realtime.toonstudio.cloud 좌표 릴레이로 자동 전환했어요(원본 그림은 전송하지 않아요).",
  });
}
