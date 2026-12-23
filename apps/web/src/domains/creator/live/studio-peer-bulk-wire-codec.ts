export const STUDIO_PEER_BULK_WIRE = "studio-peer-bulk-v1" as const;
export const STUDIO_PEER_BULK_DEFAULT_CHUNK_BYTES = 24 * 1024;
export const STUDIO_PEER_BULK_MAX_CHUNK_BYTES = 32 * 1024;
export const STUDIO_PEER_BULK_MAX_BYTES = 256 * 1024 * 1024;
export const STUDIO_PEER_BULK_MAX_CHUNKS = 16_384;
export const STUDIO_PEER_BULK_SEND_WINDOW = 8;

export const STUDIO_PEER_BULK_KINDS = [
  "work-asset",
  "recovery-package",
  "offline-branch",
  "library-cas",
  "clipboard-attachment",
  "reference-capture",
  "compute-input",
  "compute-output",
  "render-output",
] as const;
export type StudioPeerBulkKind = (typeof STUDIO_PEER_BULK_KINDS)[number];

export interface StudioPeerBulkOffer {
  readonly transferId: string;
  readonly kind: StudioPeerBulkKind;
  readonly name: string;
  readonly mimeType: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly chunkSize: number;
  readonly chunkCount: number;
  readonly metadata: Readonly<Record<string, string>>;
}

export type StudioPeerBulkMessage =
  | ({ readonly type: "offer" } & StudioPeerBulkOffer)
  | { readonly type: "accept"; readonly transferId: string }
  | { readonly type: "reject"; readonly transferId: string; readonly reason: string }
  | {
      readonly type: "chunk";
      readonly transferId: string;
      readonly index: number;
      readonly data: string;
    }
  | { readonly type: "ack"; readonly transferId: string; readonly index: number }
  | { readonly type: "complete"; readonly transferId: string; readonly sha256: string }
  | {
      readonly type: "receipt";
      readonly transferId: string;
      readonly status: "completed" | "failed";
      readonly reason?: string;
    }
  | { readonly type: "cancel"; readonly transferId: string; readonly reason: string };

export const PEER_BULK_KIND_SET = new Set<string>(STUDIO_PEER_BULK_KINDS);
export const PEER_BULK_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/u;
export const PEER_BULK_MIME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+/-]{0,127}$/u;
const SHA256_PATTERN = /^[a-f0-9]{64}$/u;
const METADATA_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/u;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length
    && actual.every((key, index) => key === expected[index]);
}

export function validPeerBulkMetadata(value: unknown): value is Readonly<Record<string, string>> {
  if (!isRecord(value) || Object.keys(value).length > 16) return false;
  return Object.entries(value).every(([key, entry]) =>
    METADATA_KEY_PATTERN.test(key)
    && typeof entry === "string"
    && entry.length <= 500
  );
}

export function encodePeerBulkBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.byteLength; offset += 8_192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8_192));
  }
  return btoa(binary);
}

export function decodePeerBulkBase64(value: string): Uint8Array | null {
  if (!BASE64_PATTERN.test(value)) return null;
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

export async function peerBulkSha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("이 브라우저는 SHA-256 검증을 지원하지 않아요.");
  const exact = new Uint8Array(bytes.byteLength);
  exact.set(bytes);
  const digest = await subtle.digest("SHA-256", exact);
  return Array.from(new Uint8Array(digest), (value) =>
    value.toString(16).padStart(2, "0")
  ).join("");
}

export function defaultPeerBulkTransferId(): string {
  const value = globalThis.crypto?.randomUUID?.();
  if (!value || !PEER_BULK_ID_PATTERN.test(value)) {
    throw new Error("P2P 전송 식별자를 안전하게 생성할 수 없어요.");
  }
  return value;
}

export function parsePeerBulkOffer(value: Record<string, unknown>): StudioPeerBulkOffer | null {
  const byteLength = Number(value.byteLength);
  const chunkSize = Number(value.chunkSize);
  const chunkCount = Number(value.chunkCount);
  if (
    typeof value.transferId !== "string" || !PEER_BULK_ID_PATTERN.test(value.transferId)
    || typeof value.kind !== "string" || !PEER_BULK_KIND_SET.has(value.kind)
    || typeof value.name !== "string" || value.name.length < 1 || value.name.length > 240
    || typeof value.mimeType !== "string" || !PEER_BULK_MIME_PATTERN.test(value.mimeType)
    || !Number.isSafeInteger(byteLength) || byteLength < 1 || byteLength > STUDIO_PEER_BULK_MAX_BYTES
    || typeof value.sha256 !== "string" || !SHA256_PATTERN.test(value.sha256)
    || !Number.isSafeInteger(chunkSize) || chunkSize < 1024 || chunkSize > STUDIO_PEER_BULK_MAX_CHUNK_BYTES
    || !Number.isSafeInteger(chunkCount) || chunkCount < 1 || chunkCount > STUDIO_PEER_BULK_MAX_CHUNKS
    || chunkCount !== Math.ceil(byteLength / chunkSize)
    || !validPeerBulkMetadata(value.metadata)
  ) return null;
  return {
    transferId: value.transferId,
    kind: value.kind as StudioPeerBulkKind,
    name: value.name,
    mimeType: value.mimeType,
    byteLength,
    sha256: value.sha256,
    chunkSize,
    chunkCount,
    metadata: Object.freeze({ ...value.metadata }),
  };
}

export function parsePeerBulkMessage(value: unknown): StudioPeerBulkMessage | null {
  if (!isRecord(value) || typeof value.type !== "string") return null;
  const transferId = value.transferId;
  if (typeof transferId !== "string" || !PEER_BULK_ID_PATTERN.test(transferId)) return null;
  switch (value.type) {
    case "offer": {
      if (!exactKeys(value, [
        "type", "transferId", "kind", "name", "mimeType", "byteLength",
        "sha256", "chunkSize", "chunkCount", "metadata",
      ])) return null;
      const offer = parsePeerBulkOffer(value);
      return offer ? { type: "offer", ...offer } : null;
    }
    case "accept":
      return exactKeys(value, ["type", "transferId"])
        ? { type: "accept", transferId }
        : null;
    case "reject":
    case "cancel":
      return exactKeys(value, ["type", "transferId", "reason"])
        && typeof value.reason === "string"
        && value.reason.length > 0 && value.reason.length <= 240
        ? { type: value.type, transferId, reason: value.reason }
        : null;
    case "chunk":
      return exactKeys(value, ["type", "transferId", "index", "data"])
        && Number.isSafeInteger(value.index) && Number(value.index) >= 0
        && Number(value.index) < STUDIO_PEER_BULK_MAX_CHUNKS
        && typeof value.data === "string"
        && value.data.length <= Math.ceil(STUDIO_PEER_BULK_MAX_CHUNK_BYTES / 3) * 4
        && BASE64_PATTERN.test(value.data)
        ? { type: "chunk", transferId, index: Number(value.index), data: value.data }
        : null;
    case "ack":
      return exactKeys(value, ["type", "transferId", "index"])
        && Number.isSafeInteger(value.index) && Number(value.index) >= 0
        && Number(value.index) < STUDIO_PEER_BULK_MAX_CHUNKS
        ? { type: "ack", transferId, index: Number(value.index) }
        : null;
    case "complete":
      return exactKeys(value, ["type", "transferId", "sha256"])
        && typeof value.sha256 === "string" && SHA256_PATTERN.test(value.sha256)
        ? { type: "complete", transferId, sha256: value.sha256 }
        : null;
    case "receipt": {
      const keys = value.reason === undefined
        ? ["type", "transferId", "status"]
        : ["type", "transferId", "status", "reason"];
      if (!exactKeys(value, keys)
        || (value.status !== "completed" && value.status !== "failed")
        || (value.reason !== undefined
          && (typeof value.reason !== "string" || value.reason.length > 240))) return null;
      return {
        type: "receipt",
        transferId,
        status: value.status,
        ...(typeof value.reason === "string" ? { reason: value.reason } : {}),
      };
    }
    default:
      return null;
  }
}
