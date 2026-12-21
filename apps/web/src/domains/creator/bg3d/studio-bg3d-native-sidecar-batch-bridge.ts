/**
 * 로컬 Native64 사이드카(`crates/studio-native-gpu-npu-bridge`) 3D 멀티샷 LT 베이크 및
 * 대량 GLB 프리플라이트용 TypeScript 바이너리 IPC 브리지.
 *
 * - Rust `ipc_protocol.rs` · `scene3d_batch_pipeline` 와 바이트-정확히 일치하는 TSNB(IEEE CRC-32)
 *   패킷 및 리틀 엔디언 페이로드 인코더/디코더를 제공한다.
 * - 사이드카 미연결·시간 초과·CRC/프로토콜 오류·지연 예산 초과(`FLAG_FALLBACK_WEBGPU`) 시
 *   명시적 실행 출처(`executionLane: "native64-sidecar" | "browser-worker-fallback"`)와
 *   폴백 사유(`fallbackReason`)를 기록해 안전하게 브라우저 워커 폴백으로 위임한다.
 */

export const STUDIO_BG3D_TSNB_MAGIC_BYTES: readonly [number, number, number, number] = [0x54, 0x53, 0x4e, 0x42];
export const STUDIO_BG3D_TSNB_PROTOCOL_VERSION = 1;
export const STUDIO_BG3D_TSNB_HEADER_BYTES = 48;
export const STUDIO_BG3D_TSNB_TRAILER_BYTES = 4;
export const STUDIO_BG3D_TSNB_MIN_PACKET_BYTES = STUDIO_BG3D_TSNB_HEADER_BYTES + STUDIO_BG3D_TSNB_TRAILER_BYTES;
export const STUDIO_BG3D_TSNB_MAX_CONTROL_PAYLOAD_BYTES = 65_536;
export const STUDIO_BG3D_TSNB_MAX_BATCH3D_PAYLOAD_BYTES = 16 * 1024 * 1024;
export const STUDIO_BG3D_BATCH_PAYLOAD_VERSION = 1;
export const STUDIO_BG3D_GLB_GROUND_Y_TOLERANCE_M = 1e-3;

export const STUDIO_BG3D_TSNB_FLAGS = {
  ZERO_COPY_SHM: 1 << 0, LOW_LATENCY_MARK: 1 << 1, NPU_ASSISTED: 1 << 2,
  MULTI_FRAME_GEN: 1 << 3, FALLBACK_WEBGPU: 1 << 4,
} as const;

export const STUDIO_BG3D_LT_OUTPUT_FLAGS = { COMPOSITE_RGBA: 1 << 0, LINE_RGBA: 1 << 1, TONE_RGBA: 1 << 2 } as const;

export const STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK = {
  INVALID_GLB_HEADER: 1 << 0, INVALID_GLB_CHUNKS: 1 << 1, INVALID_GLTF_JSON: 1 << 2,
  MISSING_GEOMETRY_BOUNDS: 1 << 3, GROUND_Y_OFFSET: 1 << 4, TRIANGLES_OVER_BUDGET: 1 << 5,
  DRAW_CALLS_OVER_BUDGET: 1 << 6, TEXTURE_DIM_OVER_BUDGET: 1 << 7, TEXTURE_VRAM_OVER_BUDGET: 1 << 8,
  FILE_SIZE_OVER_BUDGET: 1 << 9, MATERIALS_OVER_BUDGET: 1 << 10,
} as const;

const VENDORS = ["webgpu-fallback", "apple", "nvidia", "amd", "intel", "arm", "qualcomm"] as const;
const PACKET_KINDS = [
  "handshake-request", "handshake-response", "frame-submit", "frame-complete", "pso-prewarm-hint",
  "heartbeat", "error-notice", "batch3d-lt-bake-request", "batch3d-lt-bake-response",
  "batch3d-glb-preflight-request", "batch3d-glb-preflight-response",
] as const;
const TONE_MODES = ["none", "flat", "cel", "screentone"] as const;
const GLB_PROFILES = ["desktop-hero", "mobile-hero", "webtoon-scene-cluster"] as const;

export type StudioBg3dSidecarGpuVendor = (typeof VENDORS)[number];
export type StudioBg3dTsnbPacketKind = (typeof PACKET_KINDS)[number];
export type StudioBg3dLtToneMode = (typeof TONE_MODES)[number];
export type StudioBg3dGlbPreflightProfile = (typeof GLB_PROFILES)[number];

export interface StudioBg3dGlbPreflightProfileBudget {
  readonly maxTriangles: number; readonly maxDrawCalls: number; readonly maxTextureDimension: number;
  readonly maxTextureVramBytes: number; readonly maxFileBytes: number; readonly maxMaterials: number;
}

export const STUDIO_BG3D_GLB_PREFLIGHT_PROFILE_BUDGETS: Readonly<Record<StudioBg3dGlbPreflightProfile, StudioBg3dGlbPreflightProfileBudget>> = {
  "desktop-hero": { maxTriangles: 500_000, maxDrawCalls: 8, maxTextureDimension: 4_096, maxTextureVramBytes: 256 * 1024 * 1024, maxFileBytes: 20 * 1024 * 1024, maxMaterials: 4 },
  "mobile-hero": { maxTriangles: 150_000, maxDrawCalls: 4, maxTextureDimension: 2_048, maxTextureVramBytes: 128 * 1024 * 1024, maxFileBytes: 6 * 1024 * 1024, maxMaterials: 2 },
  "webtoon-scene-cluster": { maxTriangles: 40_000, maxDrawCalls: 2, maxTextureDimension: 1_024, maxTextureVramBytes: 32 * 1024 * 1024, maxFileBytes: 2 * 1024 * 1024, maxMaterials: 3 },
};

export interface StudioBg3dTsnbSharedMemoryMeta {
  readonly handleId: bigint; readonly byteOffset: number; readonly byteLength: number;
}

export interface StudioBg3dTsnbFramePacket {
  readonly version: number; readonly kind: StudioBg3dTsnbPacketKind; readonly vendor: StudioBg3dSidecarGpuVendor;
  readonly sequence: bigint; readonly shm: StudioBg3dTsnbSharedMemoryMeta; readonly flags: number;
  readonly frameBudgetUs: number; readonly actualLatencyUs: number; readonly payload: Uint8Array;
}

export interface StudioBg3dSidecarLtShotInput {
  readonly shotId: string; readonly width: number; readonly height: number;
  readonly windowX?: number; readonly windowY?: number;
  readonly depthThreshold: number; readonly creaseAngleDeg: number; readonly lineStrength: number;
  readonly hiddenLineRemoval: boolean; readonly toneMode: StudioBg3dLtToneMode;
  readonly toneLevels: number; readonly toneOpacityU8: number; readonly toneFrequency: number; readonly toneAngleDeg: number;
  readonly inkColorRgb?: readonly [number, number, number]; readonly outputFlags?: number;
  readonly colorRgba: Uint8Array | Uint8ClampedArray; readonly depthF32: Float32Array; readonly normalRgba: Uint8Array | Uint8ClampedArray;
}

export interface StudioBg3dSidecarLtShotOutput {
  readonly shotId: string; readonly width: number; readonly height: number; readonly processingUs: number;
  readonly activeInkPixels: number; readonly silhouettePixels: number; readonly creasePixels: number;
  readonly lineLayerCrc32: number; readonly toneLayerCrc32: number; readonly compositeCrc32: number;
  readonly compositeRgba: Uint8Array; readonly lineRgba: Uint8Array; readonly toneRgba: Uint8Array;
}

export interface StudioBg3dSidecarLtBakeBatchResult {
  readonly simdBackend: string; readonly totalProcessingUs: number; readonly totalActiveInkPixels: number;
  readonly batchCrc32: number; readonly shots: readonly StudioBg3dSidecarLtShotOutput[];
}

export interface StudioBg3dSidecarGlbPreflightItem {
  readonly assetId: string; readonly profile: StudioBg3dGlbPreflightProfile;
  readonly declaredMaxTextureDim?: number; readonly declaredTextureVramBytes?: number; readonly glbBytes: Uint8Array;
}

export interface StudioBg3dSidecarGlbPreflightItemResult {
  readonly assetId: string; readonly profile: StudioBg3dGlbPreflightProfile;
  readonly passed: boolean; readonly violationMask: number; readonly violations: readonly string[];
  readonly fileBytes: number; readonly triangleCount: number; readonly drawCallCount: number;
  readonly materialCount: number; readonly maxTextureDimension: number; readonly estimatedTextureVramBytes: number;
  readonly boundsMin: readonly [number, number, number]; readonly boundsMax: readonly [number, number, number];
  readonly groundYOffsetMeters: number; readonly glbCrc32: number; readonly processingUs: number;
}

export interface StudioBg3dSidecarGlbPreflightBatchResult {
  readonly passedCount: number; readonly failedCount: number; readonly totalProcessingUs: number;
  readonly batchCrc32: number; readonly items: readonly StudioBg3dSidecarGlbPreflightItemResult[];
}

export type StudioBg3dSidecarProtocolErrorCode =
  | "packet-truncated" | "invalid-magic" | "unsupported-version" | "unknown-packet-kind"
  | "unknown-vendor" | "invalid-sequence" | "payload-too-large" | "length-mismatch"
  | "crc-mismatch" | "invalid-shm-handle" | "shm-range-overflow" | "invalid-batch-payload";

export class StudioBg3dSidecarProtocolError extends Error {
  readonly code: StudioBg3dSidecarProtocolErrorCode;
  constructor(code: StudioBg3dSidecarProtocolErrorCode, message: string) {
    super(message);
    this.name = "StudioBg3dSidecarProtocolError";
    this.code = code;
  }
}

export interface StudioBg3dNativeSidecarTransport {
  readonly id?: string;
  readonly vendor?: StudioBg3dSidecarGpuVendor;
  isConnected?(): boolean;
  sendTsnbPacket(
    packetBytes: Uint8Array,
    options: { readonly timeoutMs: number; readonly signal?: AbortSignal },
  ): Promise<Uint8Array>;
}

export type StudioBg3dBatchExecutionLane = "native64-sidecar" | "browser-worker-fallback";
export type StudioBg3dSidecarFallbackReason =
  | "sidecar-disconnected" | "sidecar-latency-budget-exceeded"
  | "timeout" | "protocol-or-crc-error" | "transport-error";

export interface StudioBg3dSidecarBatchFallbackContext {
  readonly reason: StudioBg3dSidecarFallbackReason;
  readonly detail: string;
  readonly packetFlags: number;
  readonly roundTripUs: number;
  readonly frameBudgetUs: number;
}

export type StudioBg3dSidecarBatchRequest =
  | { readonly kind: "lt-bake"; readonly shots: readonly StudioBg3dSidecarLtShotInput[] }
  | { readonly kind: "glb-preflight"; readonly items: readonly StudioBg3dSidecarGlbPreflightItem[] };

export type StudioBg3dSidecarNativeResultFor<TReq extends StudioBg3dSidecarBatchRequest> =
  TReq extends { readonly kind: "lt-bake" }
    ? StudioBg3dSidecarLtBakeBatchResult
    : StudioBg3dSidecarGlbPreflightBatchResult;

export interface StudioBg3dSidecarBatchDispatchOptions<
  TReq extends StudioBg3dSidecarBatchRequest,
  TFallback = StudioBg3dSidecarNativeResultFor<TReq>,
> {
  readonly transport: StudioBg3dNativeSidecarTransport | null | undefined;
  readonly fallbackExecute: (request: TReq, context: StudioBg3dSidecarBatchFallbackContext) => Promise<TFallback> | TFallback;
  readonly vendor?: StudioBg3dSidecarGpuVendor;
  readonly frameBudgetUs?: number;
  readonly timeoutMs?: number;
  readonly enforceLatencyBudget?: boolean;
  readonly nextSequence?: () => bigint;
  readonly signal?: AbortSignal;
  readonly nowMs?: () => number;
}

interface StudioBg3dSidecarBatchOutcomeBase {
  readonly roundTripUs: number;
  readonly frameBudgetUs: number;
  readonly packetFlags: number;
}

export interface StudioBg3dSidecarBatchNativeSuccess<TNative> extends StudioBg3dSidecarBatchOutcomeBase {
  readonly executionLane: "native64-sidecar";
  readonly result: TNative;
  readonly fallbackReason: null;
  readonly fallbackDetail: null;
  readonly sequence: bigint;
  readonly actualLatencyUs: number;
  readonly sidecarVendor: StudioBg3dSidecarGpuVendor;
}

export interface StudioBg3dSidecarBatchFallbackSuccess<TFallback> extends StudioBg3dSidecarBatchOutcomeBase {
  readonly executionLane: "browser-worker-fallback";
  readonly result: TFallback;
  readonly fallbackReason: StudioBg3dSidecarFallbackReason;
  readonly fallbackDetail: string;
  readonly sequence: bigint | null;
  readonly actualLatencyUs: number | null;
  readonly sidecarVendor: StudioBg3dSidecarGpuVendor | null;
}

export type StudioBg3dSidecarBatchDispatchResult<TNative, TFallback = TNative> =
  | StudioBg3dSidecarBatchNativeSuccess<TNative>
  | StudioBg3dSidecarBatchFallbackSuccess<TFallback>;

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const ZERO_U64 = BigInt(0);
const ONE_U64 = BigInt(1);
const SHIFT_32 = BigInt(32);
const U32_MASK = BigInt(0xffffffff);
const MAX_U64 = (ONE_U64 << BigInt(64)) - ONE_U64;
const MAX_U32 = 0xffffffff;
const DEFAULT_INK_RGB: readonly [number, number, number] = [18, 22, 30];

function failProto(code: StudioBg3dSidecarProtocolErrorCode, message: string): never {
  throw new StudioBg3dSidecarProtocolError(code, message);
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let b = 0; b < 8; b += 1) crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    table[i] = crc >>> 0;
  }
  return table;
})();

/** IEEE 802.3 CRC-32 체크섬을 계산한다 (Rust `crc32_ieee`와 바이트-정확히 일치). */
export function computeStudioBg3dTsnbCrc32(bytes: Uint8Array, length = bytes.length): number {
  let crc = 0xffffffff;
  const end = Math.min(length, bytes.length);
  for (let i = 0; i < end; i += 1) crc = (crc >>> 8) ^ CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]!;
  return (crc ^ 0xffffffff) >>> 0;
}

function maxPayloadBytesForKind(kind: StudioBg3dTsnbPacketKind): number {
  return kind.startsWith("batch3d-")
    ? STUDIO_BG3D_TSNB_MAX_BATCH3D_PAYLOAD_BYTES
    : STUDIO_BG3D_TSNB_MAX_CONTROL_PAYLOAD_BYTES;
}

function writeU64Le(view: DataView, offset: number, value: bigint): void {
  view.setUint32(offset, Number(value & U32_MASK), true);
  view.setUint32(offset + 4, Number((value >> SHIFT_32) & U32_MASK), true);
}

function readU64Le(view: DataView, offset: number): bigint {
  return BigInt(view.getUint32(offset, true)) | (BigInt(view.getUint32(offset + 4, true)) << SHIFT_32);
}

function validateSharedMemory(shm: StudioBg3dTsnbSharedMemoryMeta, requireZeroCopy: boolean): void {
  if (shm.handleId < ZERO_U64 || shm.handleId > MAX_U64) failProto("invalid-shm-handle", "SHM handleId u64 범위 초과.");
  if (!Number.isInteger(shm.byteOffset) || !Number.isInteger(shm.byteLength) || shm.byteOffset < 0 || shm.byteLength < 0 || shm.byteOffset + shm.byteLength > MAX_U32) {
    failProto("shm-range-overflow", "SHM 오프셋/길이가 u32 상한을 초과했어요.");
  }
  if (requireZeroCopy && (shm.handleId === ZERO_U64 || shm.byteLength === 0)) {
    failProto("invalid-shm-handle", "Zero-Copy 핸들과 길이는 0일 수 없어요.");
  }
}

/** Rust `encode_ipc_packet`과 바이트-정확히 일치하는 TSNB 바이너리 프레임을 생성한다. */
export function encodeStudioBg3dTsnbPacket(packet: StudioBg3dTsnbFramePacket): Uint8Array {
  if (packet.version !== STUDIO_BG3D_TSNB_PROTOCOL_VERSION) failProto("unsupported-version", `미지원 버전: ${packet.version}`);
  if (packet.sequence < ONE_U64 || packet.sequence > MAX_U64) failProto("invalid-sequence", "시퀀스는 1 이상 u64 정수여야 해요.");
  const maxBytes = maxPayloadBytesForKind(packet.kind);
  if (packet.payload.byteLength > maxBytes) failProto("payload-too-large", `페이로드(${packet.payload.byteLength}B) 상한(${maxBytes}B) 초과.`);
  validateSharedMemory(packet.shm, (packet.flags & STUDIO_BG3D_TSNB_FLAGS.ZERO_COPY_SHM) !== 0);

  const bodyLen = STUDIO_BG3D_TSNB_HEADER_BYTES + packet.payload.byteLength;
  const out = new Uint8Array(bodyLen + STUDIO_BG3D_TSNB_TRAILER_BYTES);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  out.set(STUDIO_BG3D_TSNB_MAGIC_BYTES, 0);
  view.setUint16(4, packet.version, true);
  out[6] = PACKET_KINDS.indexOf(packet.kind) + 1;
  out[7] = VENDORS.indexOf(packet.vendor);
  writeU64Le(view, 8, packet.sequence);
  writeU64Le(view, 16, packet.shm.handleId);
  view.setUint32(24, packet.flags >>> 0, true);
  view.setUint32(28, packet.shm.byteOffset >>> 0, true);
  view.setUint32(32, packet.shm.byteLength >>> 0, true);
  view.setUint32(36, packet.frameBudgetUs >>> 0, true);
  view.setUint32(40, packet.actualLatencyUs >>> 0, true);
  view.setUint32(44, packet.payload.byteLength >>> 0, true);
  out.set(packet.payload, STUDIO_BG3D_TSNB_HEADER_BYTES);
  view.setUint32(bodyLen, computeStudioBg3dTsnbCrc32(out, bodyLen), true);
  return out;
}

/** TSNB 바이너리 프레임의 매직·버전·길이·CRC-32·SHM 불변식을 검증하고 디코딩한다. */
export function decodeStudioBg3dTsnbPacket(bytes: Uint8Array): StudioBg3dTsnbFramePacket {
  if (bytes.byteLength < STUDIO_BG3D_TSNB_MIN_PACKET_BYTES) failProto("packet-truncated", `최소 패킷 길이 미달(${bytes.byteLength}B).`);
  for (let i = 0; i < 4; i += 1) {
    if (bytes[i] !== STUDIO_BG3D_TSNB_MAGIC_BYTES[i]) failProto("invalid-magic", "TSNB 매직 바이트 불일치.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, true);
  if (version !== STUDIO_BG3D_TSNB_PROTOCOL_VERSION) failProto("unsupported-version", `미지원 버전: ${version}`);
  const kind = PACKET_KINDS[bytes[6]! - 1] ?? failProto("unknown-packet-kind", `미지 패킷 종류: ${bytes[6]}`);
  const vendor = VENDORS[bytes[7]!] ?? failProto("unknown-vendor", `미지 벤더 ID: ${bytes[7]}`);
  const sequence = readU64Le(view, 8);
  if (sequence === ZERO_U64) failProto("invalid-sequence", "시퀀스는 0일 수 없어요.");
  const shm: StudioBg3dTsnbSharedMemoryMeta = {
    handleId: readU64Le(view, 16), byteOffset: view.getUint32(28, true), byteLength: view.getUint32(32, true),
  };
  const flags = view.getUint32(24, true);
  const frameBudgetUs = view.getUint32(36, true);
  const actualLatencyUs = view.getUint32(40, true);
  const payloadLen = view.getUint32(44, true);
  if (payloadLen > maxPayloadBytesForKind(kind)) failProto("payload-too-large", `페이로드(${payloadLen}B) 상한 초과.`);
  const expectedLen = STUDIO_BG3D_TSNB_HEADER_BYTES + payloadLen + STUDIO_BG3D_TSNB_TRAILER_BYTES;
  if (bytes.byteLength !== expectedLen) failProto("length-mismatch", `패킷 길이 불일치(${expectedLen}B vs ${bytes.byteLength}B).`);
  const bodyEnd = STUDIO_BG3D_TSNB_HEADER_BYTES + payloadLen;
  const trailerCrc = view.getUint32(bodyEnd, true);
  const computedCrc = computeStudioBg3dTsnbCrc32(bytes, bodyEnd);
  if (trailerCrc !== computedCrc) failProto("crc-mismatch", `CRC-32 불일치(0x${trailerCrc.toString(16)} vs 0x${computedCrc.toString(16)}).`);
  validateSharedMemory(shm, (flags & STUDIO_BG3D_TSNB_FLAGS.ZERO_COPY_SHM) !== 0);
  return { version, kind, vendor, sequence, shm, flags, frameBudgetUs, actualLatencyUs, payload: bytes.slice(STUDIO_BG3D_TSNB_HEADER_BYTES, bodyEnd) };
}

/** 데몬 stdio 프로토콜용 `u32 LE` 길이 접두 프레임을 감싼다. */
export function frameStudioBg3dStdioTsnbPacket(packetBytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + packetBytes.byteLength);
  new DataView(out.buffer, out.byteOffset, out.byteLength).setUint32(0, packetBytes.byteLength >>> 0, true);
  out.set(packetBytes, 4);
  return out;
}

/** 데몬 stdio 프로토콜용 `u32 LE` 길이 접두 프레임을 검증·분리한다. */
export function unframeStudioBg3dStdioTsnbPacket(framedBytes: Uint8Array): Uint8Array {
  if (framedBytes.byteLength < 4) failProto("packet-truncated", "stdio 프레임 길이 헤더(4B)가 부족해요.");
  const len = new DataView(framedBytes.buffer, framedBytes.byteOffset, framedBytes.byteLength).getUint32(0, true);
  if (framedBytes.byteLength !== 4 + len) failProto("length-mismatch", `stdio 프레임 길이 불일치(${len}B vs ${framedBytes.byteLength - 4}B).`);
  return framedBytes.slice(4);
}

const VIOLATION_LABELS: readonly (readonly [number, string])[] = [
  [STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.INVALID_GLB_HEADER, "invalid-glb-header"],
  [STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.INVALID_GLB_CHUNKS, "invalid-glb-chunks"],
  [STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.INVALID_GLTF_JSON, "invalid-gltf-json"],
  [STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.MISSING_GEOMETRY_BOUNDS, "missing-geometry-bounds"],
  [STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.GROUND_Y_OFFSET, "ground-y-offset"],
  [STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.TRIANGLES_OVER_BUDGET, "triangles-over-budget"],
  [STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.DRAW_CALLS_OVER_BUDGET, "draw-calls-over-budget"],
  [STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.TEXTURE_DIM_OVER_BUDGET, "texture-dim-over-budget"],
  [STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.TEXTURE_VRAM_OVER_BUDGET, "texture-vram-over-budget"],
  [STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.FILE_SIZE_OVER_BUDGET, "file-size-over-budget"],
  [STUDIO_BG3D_GLB_PREFLIGHT_VIOLATION_MASK.MATERIALS_OVER_BUDGET, "materials-over-budget"],
];

/** 위반 비트마스크를 사람이 읽을 수 있는 코드 배열로 디코딩한다. */
export function decodeStudioBg3dGlbViolationNames(violationMask: number): readonly string[] {
  return VIOLATION_LABELS.filter(([bit]) => (violationMask & bit) !== 0).map(([, label]) => label);
}

class BinaryWriter {
  private buf: Uint8Array;
  private view: DataView;
  private pos = 0;
  constructor(initialCapacity = 256) {
    this.buf = new Uint8Array(Math.max(64, initialCapacity));
    this.view = new DataView(this.buf.buffer);
  }
  private ensure(extra: number): void {
    const need = this.pos + extra;
    if (need <= this.buf.byteLength) return;
    let nextCap = this.buf.byteLength * 2;
    while (nextCap < need) nextCap *= 2;
    const grown = new Uint8Array(nextCap);
    grown.set(this.buf.subarray(0, this.pos), 0);
    this.buf = grown;
    this.view = new DataView(this.buf.buffer);
  }
  header(tag: string, count: number): void {
    this.ensure(8);
    for (let i = 0; i < 4; i += 1) this.buf[this.pos + i] = tag.charCodeAt(i);
    this.view.setUint16(this.pos + 4, STUDIO_BG3D_BATCH_PAYLOAD_VERSION, true);
    this.view.setUint16(this.pos + 6, count & 0xffff, true);
    this.pos += 8;
  }
  u8(v: number): void { this.ensure(1); this.buf[this.pos] = v & 0xff; this.pos += 1; }
  u16(v: number): void { this.ensure(2); this.view.setUint16(this.pos, v & 0xffff, true); this.pos += 2; }
  u32(v: number): void { this.ensure(4); this.view.setUint32(this.pos, v >>> 0, true); this.pos += 4; }
  u64(v: number): void { this.ensure(8); writeU64Le(this.view, this.pos, BigInt(Math.max(0, Math.trunc(v)))); this.pos += 8; }
  f32(v: number): void { this.ensure(4); this.view.setFloat32(this.pos, v, true); this.pos += 4; }
  raw(bytes: Uint8Array | Uint8ClampedArray): void {
    this.ensure(bytes.byteLength);
    this.buf.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), this.pos);
    this.pos += bytes.byteLength;
  }
  str(value: string, maxLen: number, field: string): void {
    const encoded = TEXT_ENCODER.encode(value);
    if (encoded.byteLength > maxLen) failProto("invalid-batch-payload", `${field} 길이 상한(${maxLen}B) 초과.`);
    this.u16(encoded.byteLength);
    this.raw(encoded);
  }
  finish(): Uint8Array { return this.buf.slice(0, this.pos); }
}

class BinaryReader {
  private readonly view: DataView;
  private pos = 0;
  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  private take(len: number, field: string): number {
    if (len < 0 || this.pos + len > this.bytes.byteLength) failProto("invalid-batch-payload", `${field} 바이트 부족.`);
    const start = this.pos;
    this.pos += len;
    return start;
  }
  u8(field: string): number { return this.bytes[this.take(1, field)]!; }
  u16(field: string): number { return this.view.getUint16(this.take(2, field), true); }
  u32(field: string): number { return this.view.getUint32(this.take(4, field), true); }
  u64(field: string): number { return Number(readU64Le(this.view, this.take(8, field))); }
  f32(field: string): number {
    const val = this.view.getFloat32(this.take(4, field), true);
    if (!Number.isFinite(val)) failProto("invalid-batch-payload", `${field} 유한 f32 아님.`);
    return val;
  }
  slice(len: number, field: string): Uint8Array { const s = this.take(len, field); return this.bytes.slice(s, s + len); }
  str(maxLen: number, field: string): string {
    const len = this.u16(field);
    if (len > maxLen) failProto("invalid-batch-payload", `${field} 길이 상한 초과.`);
    try { return TEXT_DECODER.decode(this.slice(len, field)); } catch { failProto("invalid-batch-payload", `${field} UTF-8 오류.`); }
  }
  expectHeader(magic: string): number {
    const raw = this.slice(4, "magic");
    for (let i = 0; i < 4; i += 1) {
      if (raw[i] !== magic.charCodeAt(i)) failProto("invalid-batch-payload", `${magic} 매직 불일치.`);
    }
    if (this.u16("version") !== STUDIO_BG3D_BATCH_PAYLOAD_VERSION) failProto("invalid-batch-payload", `미지원 ${magic} 버전.`);
    return this.u16("count");
  }
  expectEof(): void { if (this.pos !== this.bytes.byteLength) failProto("invalid-batch-payload", "미소비 바이트 존재."); }
}

/** Rust `encode_batch3d_lt_bake_request`와 바이트-정확히 일치하는 `B3LT` 요청 페이로드를 직렬화한다. */
export function encodeStudioBg3dLtBakeRequestPayload(shots: readonly StudioBg3dSidecarLtShotInput[]): Uint8Array {
  if (shots.length > 64) failProto("invalid-batch-payload", "최대 64개 샷까지 요청할 수 있어요.");
  const w = new BinaryWriter(512);
  w.header("B3LT", shots.length);
  for (const s of shots) {
    if (s.shotId.length === 0) failProto("invalid-batch-payload", "shotId가 비어 있어요.");
    const pixels = s.width * s.height;
    const rgbaLen = pixels * 4;
    if (!Number.isSafeInteger(pixels) || pixels < 1 || s.colorRgba.byteLength !== rgbaLen || s.depthF32.length !== pixels || s.normalRgba.byteLength !== rgbaLen) {
      failProto("invalid-batch-payload", "G-Buffer 타일 버퍼 길이가 일치하지 않아요.");
    }
    w.str(s.shotId, 128, "shotId");
    w.u32(s.width); w.u32(s.height); w.u32(s.windowX ?? 0); w.u32(s.windowY ?? 0);
    w.f32(s.depthThreshold); w.f32(s.creaseAngleDeg); w.f32(s.lineStrength); w.f32(s.toneFrequency); w.f32(s.toneAngleDeg);
    w.u8(s.hiddenLineRemoval ? 1 : 0); w.u8(TONE_MODES.indexOf(s.toneMode)); w.u8(s.toneLevels); w.u8(s.toneOpacityU8);
    const ink = s.inkColorRgb ?? DEFAULT_INK_RGB;
    w.u8(ink[0]); w.u8(ink[1]); w.u8(ink[2]); w.u8(s.outputFlags ?? STUDIO_BG3D_LT_OUTPUT_FLAGS.COMPOSITE_RGBA);
    w.raw(s.colorRgba);
    for (let i = 0; i < pixels; i += 1) w.f32(s.depthF32[i]!);
    w.raw(s.normalRgba);
  }
  return w.finish();
}

/** `B3LT` 요청 페이로드를 디코딩한다. */
export function decodeStudioBg3dLtBakeRequestPayload(bytes: Uint8Array): readonly StudioBg3dSidecarLtShotInput[] {
  const r = new BinaryReader(bytes);
  const count = r.expectHeader("B3LT");
  const shots: StudioBg3dSidecarLtShotInput[] = [];
  for (let i = 0; i < count; i += 1) {
    const shotId = r.str(128, "shotId");
    const width = r.u32("width"); const height = r.u32("height");
    const windowX = r.u32("windowX"); const windowY = r.u32("windowY");
    const depthThreshold = r.f32("depthThreshold"); const creaseAngleDeg = r.f32("creaseAngleDeg");
    const lineStrength = r.f32("lineStrength"); const toneFrequency = r.f32("toneFrequency"); const toneAngleDeg = r.f32("toneAngleDeg");
    const hlr = r.u8("hiddenLineRemoval");
    const toneMode = TONE_MODES[r.u8("toneMode")];
    if (!toneMode || hlr > 1) failProto("invalid-batch-payload", "잘못된 LT 옵션 값이에요.");
    const toneLevels = r.u8("toneLevels"); const toneOpacityU8 = r.u8("toneOpacityU8");
    const inkColorRgb: readonly [number, number, number] = [r.u8("inkR"), r.u8("inkG"), r.u8("inkB")];
    const outputFlags = r.u8("outputFlags");
    const pixels = width * height;
    const colorRgba = r.slice(pixels * 4, "colorRgba");
    const depthF32 = new Float32Array(pixels);
    for (let px = 0; px < pixels; px += 1) depthF32[px] = r.f32("depthF32");
    shots.push({
      shotId, width, height, windowX, windowY, depthThreshold, creaseAngleDeg, lineStrength,
      hiddenLineRemoval: hlr === 1, toneMode, toneLevels, toneOpacityU8, toneFrequency, toneAngleDeg,
      inkColorRgb, outputFlags, colorRgba, depthF32, normalRgba: r.slice(pixels * 4, "normalRgba"),
    });
  }
  r.expectEof();
  return shots;
}

/** Rust `decode_batch3d_lt_bake_response`와 바이트-정확히 일치하는 `R3LT` 응답 페이로드를 직렬화한다. */
export function encodeStudioBg3dLtBakeResponsePayload(result: StudioBg3dSidecarLtBakeBatchResult): Uint8Array {
  const w = new BinaryWriter(256);
  w.header("R3LT", result.shots.length);
  w.u32(result.totalProcessingUs); w.u32(result.totalActiveInkPixels); w.u32(result.batchCrc32);
  w.str(result.simdBackend, 64, "simdBackend");
  for (const s of result.shots) {
    w.str(s.shotId, 128, "shotId");
    w.u32(s.width); w.u32(s.height); w.u32(s.processingUs);
    w.u32(s.activeInkPixels); w.u32(s.silhouettePixels); w.u32(s.creasePixels);
    w.u32(s.lineLayerCrc32); w.u32(s.toneLayerCrc32); w.u32(s.compositeCrc32);
    for (const buf of [s.compositeRgba, s.lineRgba, s.toneRgba]) { w.u32(buf.byteLength); w.raw(buf); }
  }
  return w.finish();
}

/** Rust `encode_batch3d_lt_bake_response`가 반환한 `R3LT` 페이로드를 디코딩한다. */
export function decodeStudioBg3dLtBakeResponsePayload(bytes: Uint8Array): StudioBg3dSidecarLtBakeBatchResult {
  const r = new BinaryReader(bytes);
  const count = r.expectHeader("R3LT");
  const totalProcessingUs = r.u32("totalProcessingUs");
  const totalActiveInkPixels = r.u32("totalActiveInkPixels");
  const batchCrc32 = r.u32("batchCrc32");
  const simdBackend = r.str(64, "simdBackend");
  const shots: StudioBg3dSidecarLtShotOutput[] = [];
  for (let i = 0; i < count; i += 1) {
    shots.push({
      shotId: r.str(128, "shotId"),
      width: r.u32("width"), height: r.u32("height"), processingUs: r.u32("processingUs"),
      activeInkPixels: r.u32("activeInkPixels"), silhouettePixels: r.u32("silhouettePixels"), creasePixels: r.u32("creasePixels"),
      lineLayerCrc32: r.u32("lineLayerCrc32"), toneLayerCrc32: r.u32("toneLayerCrc32"), compositeCrc32: r.u32("compositeCrc32"),
      compositeRgba: r.slice(r.u32("compositeLen"), "compositeRgba"),
      lineRgba: r.slice(r.u32("lineLen"), "lineRgba"),
      toneRgba: r.slice(r.u32("toneLen"), "toneRgba"),
    });
  }
  r.expectEof();
  return { simdBackend, totalProcessingUs, totalActiveInkPixels, batchCrc32, shots };
}

/** Rust `decode_batch3d_glb_preflight_request`와 일치하는 `B3GP` 요청 페이로드를 직렬화한다. */
export function encodeStudioBg3dGlbPreflightRequestPayload(items: readonly StudioBg3dSidecarGlbPreflightItem[]): Uint8Array {
  if (items.length > 128) failProto("invalid-batch-payload", "최대 128개 GLB까지 요청할 수 있어요.");
  const w = new BinaryWriter(512);
  w.header("B3GP", items.length);
  for (const item of items) {
    if (item.assetId.length === 0) failProto("invalid-batch-payload", "assetId가 비어 있어요.");
    w.str(item.assetId, 256, "assetId");
    w.u8(GLB_PROFILES.indexOf(item.profile)); w.u8(0); w.u8(0); w.u8(0);
    w.u32(item.declaredMaxTextureDim ?? 0); w.u64(item.declaredTextureVramBytes ?? 0);
    w.u32(item.glbBytes.byteLength); w.raw(item.glbBytes);
  }
  return w.finish();
}

/** `B3GP` 요청 페이로드를 디코딩한다. */
export function decodeStudioBg3dGlbPreflightRequestPayload(bytes: Uint8Array): readonly StudioBg3dSidecarGlbPreflightItem[] {
  const r = new BinaryReader(bytes);
  const count = r.expectHeader("B3GP");
  const items: StudioBg3dSidecarGlbPreflightItem[] = [];
  for (let i = 0; i < count; i += 1) {
    const assetId = r.str(256, "assetId");
    const profile = GLB_PROFILES[r.u8("profile")] ?? failProto("invalid-batch-payload", "미지 GLB 프로필 ID.");
    r.slice(3, "reserved");
    items.push({
      assetId, profile,
      declaredMaxTextureDim: r.u32("declaredMaxTextureDim"),
      declaredTextureVramBytes: r.u64("declaredTextureVramBytes"),
      glbBytes: r.slice(r.u32("glbLen"), "glbBytes"),
    });
  }
  r.expectEof();
  return items;
}

/** `R3GP` 응답 페이로드를 직렬화한다. */
export function encodeStudioBg3dGlbPreflightResponsePayload(result: StudioBg3dSidecarGlbPreflightBatchResult): Uint8Array {
  const w = new BinaryWriter(256);
  w.header("R3GP", result.items.length);
  w.u32(result.passedCount); w.u32(result.failedCount); w.u32(result.totalProcessingUs); w.u32(result.batchCrc32);
  for (const item of result.items) {
    w.str(item.assetId, 256, "assetId");
    w.u8(GLB_PROFILES.indexOf(item.profile)); w.u8(item.passed ? 1 : 0); w.u8(0); w.u8(0);
    w.u32(item.violationMask); w.u32(item.fileBytes); w.u32(item.triangleCount);
    w.u32(item.drawCallCount); w.u32(item.materialCount); w.u32(item.maxTextureDimension);
    w.u64(item.estimatedTextureVramBytes);
    for (const v of item.boundsMin) w.f32(v);
    for (const v of item.boundsMax) w.f32(v);
    w.f32(item.groundYOffsetMeters); w.u32(item.glbCrc32); w.u32(item.processingUs);
  }
  return w.finish();
}

/** Rust `encode_batch3d_glb_preflight_response`가 반환한 `R3GP` 페이로드를 디코딩한다. */
export function decodeStudioBg3dGlbPreflightResponsePayload(bytes: Uint8Array): StudioBg3dSidecarGlbPreflightBatchResult {
  const r = new BinaryReader(bytes);
  const count = r.expectHeader("R3GP");
  const passedCount = r.u32("passedCount");
  const failedCount = r.u32("failedCount");
  const totalProcessingUs = r.u32("totalProcessingUs");
  const batchCrc32 = r.u32("batchCrc32");
  const items: StudioBg3dSidecarGlbPreflightItemResult[] = [];
  for (let i = 0; i < count; i += 1) {
    const assetId = r.str(256, "assetId");
    const profile = GLB_PROFILES[r.u8("profile")];
    const passedByte = r.u8("passed");
    if (!profile || passedByte > 1) failProto("invalid-batch-payload", "잘못된 GLB 응답 레코드예요.");
    r.slice(2, "reserved");
    const violationMask = r.u32("violationMask");
    items.push({
      assetId, profile, passed: passedByte === 1, violationMask,
      violations: decodeStudioBg3dGlbViolationNames(violationMask),
      fileBytes: r.u32("fileBytes"), triangleCount: r.u32("triangleCount"), drawCallCount: r.u32("drawCallCount"),
      materialCount: r.u32("materialCount"), maxTextureDimension: r.u32("maxTextureDimension"),
      estimatedTextureVramBytes: r.u64("estimatedTextureVramBytes"),
      boundsMin: [r.f32("minX"), r.f32("minY"), r.f32("minZ")],
      boundsMax: [r.f32("maxX"), r.f32("maxY"), r.f32("maxZ")],
      groundYOffsetMeters: r.f32("groundYOffsetMeters"),
      glbCrc32: r.u32("glbCrc32"), processingUs: r.u32("processingUs"),
    });
  }
  r.expectEof();
  return { passedCount, failedCount, totalProcessingUs, batchCrc32, items };
}

/** 기존 루프백 전송기(`sendFrame`)를 `StudioBg3dNativeSidecarTransport` 인터페이스로 어댑트한다. */
export function createStudioBg3dLoopbackSidecarTransport(
  loopback: { sendFrame(packetBytes: Uint8Array, timeoutMs: number): Promise<Uint8Array> },
  options?: { readonly id?: string; readonly vendor?: StudioBg3dSidecarGpuVendor; readonly isConnected?: () => boolean },
): StudioBg3dNativeSidecarTransport {
  return {
    id: options?.id ?? "desktop-loopback-sidecar",
    vendor: options?.vendor ?? "webgpu-fallback",
    isConnected: options?.isConnected,
    sendTsnbPacket(packetBytes, { timeoutMs }) { return loopback.sendFrame(packetBytes, timeoutMs); },
  };
}

/** 단조 증가하는 TSNB 시퀀스 생성기를 만든다. */
export function createStudioBg3dSidecarSequenceCounter(initialSequence = ONE_U64): () => bigint {
  let next = initialSequence >= ONE_U64 ? initialSequence : ONE_U64;
  return () => { const current = next; next += ONE_U64; return current; };
}

function defaultNowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
}

function createAbortError(): Error {
  const err = new Error("3D 사이드카 배치 요청이 취소되었어요.");
  err.name = "AbortError";
  return err;
}

function invokeTransportWithTimeout(
  transport: StudioBg3dNativeSidecarTransport,
  packetBytes: Uint8Array,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (signal?.aborted) return Promise.reject(createAbortError());
  return new Promise<Uint8Array>((resolve, reject) => {
    let settled = false;
    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      cb();
    };
    const onAbort = () => finish(() => reject(createAbortError()));
    const timer = setTimeout(() => finish(() => {
      const err = new Error(`네이티브 사이드카 응답 시간 초과(${timeoutMs}ms).`);
      err.name = "SidecarTimeoutError";
      reject(err);
    }), timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    transport.sendTsnbPacket(packetBytes, { timeoutMs, signal }).then(
      (res) => finish(() => resolve(res)),
      (err: unknown) => finish(() => reject(err)),
    );
  });
}

const DEFAULT_SEQUENCE_GENERATOR = createStudioBg3dSidecarSequenceCounter();

/**
 * 3D 멀티샷 LT 베이크 또는 대량 GLB 프리플라이트를 로컬 Native64 사이드카로 전달하고,
 * 미연결·시간 초과·예산 초과(`FLAG_FALLBACK_WEBGPU`)·무결성 오류 시 명시적 출처(`browser-worker-fallback`)와 함께 안전 폴백한다.
 */
export async function dispatchStudioBg3dBatchToSidecar<
  TReq extends StudioBg3dSidecarBatchRequest,
  TFallback = StudioBg3dSidecarNativeResultFor<TReq>,
>(
  request: TReq,
  options: StudioBg3dSidecarBatchDispatchOptions<TReq, TFallback>,
): Promise<StudioBg3dSidecarBatchDispatchResult<StudioBg3dSidecarNativeResultFor<TReq>, TFallback>> {
  if (options.signal?.aborted) throw createAbortError();
  const frameBudgetUs = Math.max(1, Math.round(options.frameBudgetUs ?? 33_333));
  const timeoutMs = Math.max(1, Math.round(options.timeoutMs ?? 2_000));
  const enforceLatencyBudget = options.enforceLatencyBudget ?? true;
  const nowMs = options.nowMs ?? defaultNowMs;
  const startedMs = nowMs();

  const fallback = async (
    reason: StudioBg3dSidecarFallbackReason,
    detail: string,
    sequence: bigint | null = null,
    actualLatencyUs: number | null = null,
    packetFlags: number = STUDIO_BG3D_TSNB_FLAGS.FALLBACK_WEBGPU,
    sidecarVendor: StudioBg3dSidecarGpuVendor | null = null,
  ): Promise<StudioBg3dSidecarBatchFallbackSuccess<TFallback>> => {
    const roundTripUs = Math.max(0, Math.round((nowMs() - startedMs) * 1_000));
    const result = await options.fallbackExecute(request, { reason, detail, packetFlags, roundTripUs, frameBudgetUs });
    return {
      executionLane: "browser-worker-fallback", result, fallbackReason: reason, fallbackDetail: detail,
      sequence, roundTripUs, actualLatencyUs, frameBudgetUs, packetFlags, sidecarVendor,
    };
  };

  const transport = options.transport;
  if (!transport || transport.isConnected?.() === false) {
    return fallback("sidecar-disconnected", "로컬 Native64 사이드카가 연결되어 있지 않아요.");
  }

  const sequence = (options.nextSequence ?? DEFAULT_SEQUENCE_GENERATOR)();
  const isLt = request.kind === "lt-bake";
  const reqKind: StudioBg3dTsnbPacketKind = isLt ? "batch3d-lt-bake-request" : "batch3d-glb-preflight-request";
  const expectedKind: StudioBg3dTsnbPacketKind = isLt ? "batch3d-lt-bake-response" : "batch3d-glb-preflight-response";

  let decodedPacket: StudioBg3dTsnbFramePacket;
  try {
    const payload = isLt
      ? encodeStudioBg3dLtBakeRequestPayload(request.shots)
      : encodeStudioBg3dGlbPreflightRequestPayload(request.items);
    const requestPacket = encodeStudioBg3dTsnbPacket({
      version: STUDIO_BG3D_TSNB_PROTOCOL_VERSION, kind: reqKind,
      vendor: options.vendor ?? transport.vendor ?? "webgpu-fallback", sequence,
      shm: { handleId: ZERO_U64, byteOffset: 0, byteLength: 0 }, flags: 0,
      frameBudgetUs, actualLatencyUs: 0, payload,
    });
    const rawResponse = await invokeTransportWithTimeout(transport, requestPacket, timeoutMs, options.signal);
    decodedPacket = decodeStudioBg3dTsnbPacket(rawResponse);
  } catch (caught) {
    if (caught instanceof Error && caught.name === "AbortError") throw caught;
    const reason: StudioBg3dSidecarFallbackReason =
      caught instanceof StudioBg3dSidecarProtocolError ? "protocol-or-crc-error"
        : caught instanceof Error && caught.name === "SidecarTimeoutError" ? "timeout"
          : "transport-error";
    return fallback(reason, caught instanceof Error ? caught.message : String(caught), sequence);
  }

  const roundTripUs = Math.max(0, Math.round((nowMs() - startedMs) * 1_000));
  const fallbackFlags = decodedPacket.flags | STUDIO_BG3D_TSNB_FLAGS.FALLBACK_WEBGPU;
  if (decodedPacket.kind !== expectedKind || decodedPacket.sequence !== sequence) {
    const detail = decodedPacket.kind === "error-notice"
      ? `사이드카 오류 응답: ${new TextDecoder().decode(decodedPacket.payload)}`
      : `응답 패킷 종류(${decodedPacket.kind}) 또는 시퀀스(${decodedPacket.sequence.toString()}) 불일치.`;
    return fallback("protocol-or-crc-error", detail, sequence, decodedPacket.actualLatencyUs, fallbackFlags, decodedPacket.vendor);
  }

  const flaggedFallback = (decodedPacket.flags & STUDIO_BG3D_TSNB_FLAGS.FALLBACK_WEBGPU) !== 0;
  if (flaggedFallback || (enforceLatencyBudget && decodedPacket.actualLatencyUs > frameBudgetUs)) {
    const detail = flaggedFallback
      ? `사이드카가 FLAG_FALLBACK_WEBGPU를 반환했어요(${decodedPacket.actualLatencyUs}µs / ${frameBudgetUs}µs).`
      : `사이드카 처리 지연(${decodedPacket.actualLatencyUs}µs)이 예산(${frameBudgetUs}µs)을 초과했어요.`;
    return fallback("sidecar-latency-budget-exceeded", detail, sequence, decodedPacket.actualLatencyUs, fallbackFlags, decodedPacket.vendor);
  }

  try {
    const result = (isLt
      ? decodeStudioBg3dLtBakeResponsePayload(decodedPacket.payload)
      : decodeStudioBg3dGlbPreflightResponsePayload(decodedPacket.payload)) as StudioBg3dSidecarNativeResultFor<TReq>;
    return {
      executionLane: "native64-sidecar", result, fallbackReason: null, fallbackDetail: null, sequence,
      roundTripUs, actualLatencyUs: decodedPacket.actualLatencyUs, frameBudgetUs,
      packetFlags: decodedPacket.flags, sidecarVendor: decodedPacket.vendor,
    };
  } catch (caught) {
    return fallback(
      "protocol-or-crc-error", caught instanceof Error ? caught.message : String(caught),
      sequence, decodedPacket.actualLatencyUs, fallbackFlags, decodedPacket.vendor,
    );
  }
}
