/**
 * ToonStudio P2P 엔진 v2 공통 암호 프리미티브 (fail-closed · 길이 접두 인코딩 · 프로토타입 안전 검증).
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export const SAFE_IDENTIFIER_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
export const LOWERCASE_SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

const FORBIDDEN_PROTO_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "valueOf",
  "hasOwnProperty",
]);

export function encodeUtf8Bytes(text: string): Uint8Array {
  return textEncoder.encode(text);
}

export function decodeUtf8Bytes(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

export function isSafeIdentifier(value: string): boolean {
  return SAFE_IDENTIFIER_PATTERN.test(value) && !FORBIDDEN_PROTO_KEYS.has(value);
}

export function assertSafeIdentifier(value: string, fieldName: string): string {
  if (typeof value !== "string" || !isSafeIdentifier(value)) {
    throw new RangeError(
      `${fieldName}은(는) 1~64자 영문/숫자/._-만 허용하며 예약 프로토타입 키를 쓸 수 없습니다.`,
    );
  }
  return value;
}

export function assertPositiveSafeInteger(value: number, fieldName: string): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${fieldName}은(는) 1 이상의 안전한 정수여야 합니다.`);
  }
  return value;
}

export function assertNonNegativeSafeInteger(value: number, fieldName: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${fieldName}은(는) 0 이상의 안전한 정수여야 합니다.`);
  }
  return value;
}

export function requireCrypto(): Crypto {
  if (
    typeof globalThis.crypto === "undefined" ||
    typeof globalThis.crypto.getRandomValues !== "function" ||
    !globalThis.crypto.subtle
  ) {
    throw new Error("안전한 Web Crypto(getRandomValues/subtle) 런타임이 필요합니다.");
  }
  return globalThis.crypto;
}

export function randomBytes(byteLength: number): Uint8Array {
  const out = new Uint8Array(byteLength);
  requireCrypto().getRandomValues(out);
  return out;
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/**
 * 구분자 충돌을 원천 차단하는 길이 접두(uint32BE length + UTF-8 bytes) 직렬화.
 */
export function encodeLengthPrefixedFields(
  fields: readonly (string | number | Uint8Array)[],
): Uint8Array {
  const encodedParts: Uint8Array[] = [];
  for (const field of fields) {
    const raw =
      field instanceof Uint8Array
        ? field
        : textEncoder.encode(typeof field === "number" ? String(field) : field);
    const header = new Uint8Array(4);
    new DataView(header.buffer).setUint32(0, raw.byteLength >>> 0, false);
    encodedParts.push(header, raw);
  }
  return concatBytes(encodedParts);
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToBytes(encoded: string): Uint8Array | null {
  if (typeof encoded !== "string" || encoded.length === 0) return null;
  try {
    const binary = atob(encoded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const digest = await requireCrypto().subtle.digest("SHA-256", toArrayBuffer(bytes));
  return new Uint8Array(digest);
}

export async function hkdfSha256(
  ikm: Uint8Array,
  salt: Uint8Array,
  infoBytes: Uint8Array,
  lengthBytes: number,
): Promise<Uint8Array> {
  const subtle = requireCrypto().subtle;
  const baseKey = await subtle.importKey("raw", toArrayBuffer(ikm), "HKDF", false, ["deriveBits"]);
  const bits = await subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(infoBytes),
    },
    baseKey,
    lengthBytes * 8,
  );
  return new Uint8Array(bits);
}

export async function hmacDigest(
  secretBytes: Uint8Array,
  messageBytes: Uint8Array,
  algorithm: "SHA-256" | "SHA-1" = "SHA-256",
): Promise<Uint8Array> {
  const subtle = requireCrypto().subtle;
  const key = await subtle.importKey(
    "raw",
    toArrayBuffer(secretBytes),
    { name: "HMAC", hash: algorithm },
    false,
    ["sign"],
  );
  const sig = await subtle.sign("HMAC", key, toArrayBuffer(messageBytes));
  return new Uint8Array(sig);
}

export async function importAes256GcmKey(rawKeyBytes: Uint8Array): Promise<CryptoKey> {
  if (rawKeyBytes.byteLength !== 32) {
    throw new RangeError("AES-GCM-256 키는 정확히 32바이트여야 합니다.");
  }
  return requireCrypto().subtle.importKey(
    "raw",
    toArrayBuffer(rawKeyBytes),
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function generateEcdsaSigningKeyPair(): Promise<CryptoKeyPair> {
  return requireCrypto().subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signEcdsaP256(
  privateKey: CryptoKey,
  data: Uint8Array,
): Promise<Uint8Array> {
  const sig = await requireCrypto().subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    toArrayBuffer(data),
  );
  return new Uint8Array(sig);
}

export async function verifyEcdsaP256(
  publicKey: CryptoKey,
  signature: Uint8Array,
  data: Uint8Array,
): Promise<boolean> {
  return requireCrypto().subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    publicKey,
    toArrayBuffer(signature),
    toArrayBuffer(data),
  );
}
