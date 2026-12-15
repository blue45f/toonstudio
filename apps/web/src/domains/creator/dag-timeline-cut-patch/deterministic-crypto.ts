/**
 * 순수 TypeScript FIPS 180-4 SHA-256 · RFC 2104 HMAC-SHA-256 ·
 * CSPRNG · 상수 시간 비교 · 정규 직렬화 · Base64URL UTF-8 · 경로/식별자 안전성 유틸리티.
 */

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

const BASE64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const BASE64URL_DECODE_MAP: Readonly<Record<string, number>> = Object.fromEntries(
  BASE64URL_ALPHABET.split("").map((ch, idx) => [ch, idx]),
);

const STRICT_IDENTIFIER_RE = /^[A-Za-z0-9][\w:.-]{0,127}$/;
const SAFE_RELATIVE_URI_RE = /^[A-Za-z0-9._/-]+$/;
const FORBIDDEN_PROTO_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "valueOf",
  "hasOwnProperty",
]);

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function toUtf8Bytes(input: string | Uint8Array): Uint8Array {
  return typeof input === "string" ? UTF8_ENCODER.encode(input) : input;
}

/** 문자열의 정확한 UTF-8 바이트 길이를 반환한다. */
export function utf8ByteLength(input: string): number {
  return UTF8_ENCODER.encode(input).length;
}

/** CSPRNG(crypto.getRandomValues)로 최소 128비트 이상 암호학적 난수 16진수 문자열을 생성한다. */
export function generateCsprngHex(byteLength = 16): string {
  if (!Number.isInteger(byteLength) || byteLength < 16 || byteLength > 64) {
    throw new Error("CSPRNG 바이트 길이는 16~64 정수여야 합니다.");
  }
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
    throw new Error("안전한 CSPRNG(crypto.getRandomValues)를 사용할 수 없습니다.");
  }
  const bytes = new Uint8Array(byteLength);
  cryptoApi.getRandomValues(bytes);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, "0");
  return hex;
}

/** FIPS 180-4 SHA-256 32바이트 다이제스트를 결정론적으로 계산한다. */
export function sha256Bytes(input: string | Uint8Array): Uint8Array {
  const bytes = toUtf8Bytes(input);
  const bitLenHi = Math.floor(bytes.length / 0x20000000);
  const bitLenLo = (bytes.length << 3) >>> 0;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let [h0, h1, h2, h3, h4, h5, h6, h7] = SHA256_INIT;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = [h0, h1, h2, h3, h4, h5, h6, h7];
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((word, idx) => outView.setUint32(idx * 4, word, false));
  return out;
}

/** 32바이트 SHA-256 다이제스트를 64자 소문자 16진수 문자열로 반환한다. */
export function sha256Hex(input: string | Uint8Array): string {
  const digest = sha256Bytes(input);
  let hex = "";
  for (let i = 0; i < digest.length; i += 1) hex += digest[i].toString(16).padStart(2, "0");
  return hex;
}

/** RFC 2104 HMAC-SHA-256 64자 소문자 16진수 서명을 계산한다. */
export function hmacSha256Hex(secret: string | Uint8Array, message: string | Uint8Array): string {
  const blockSize = 64;
  const rawKey = toUtf8Bytes(secret);
  const key = rawKey.length > blockSize ? sha256Bytes(rawKey) : rawKey;
  const paddedKey = new Uint8Array(blockSize);
  paddedKey.set(key);

  const innerPad = new Uint8Array(blockSize);
  const outerPad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i += 1) {
    innerPad[i] = paddedKey[i] ^ 0x36;
    outerPad[i] = paddedKey[i] ^ 0x5c;
  }

  const msgBytes = toUtf8Bytes(message);
  const innerInput = new Uint8Array(blockSize + msgBytes.length);
  innerInput.set(innerPad);
  innerInput.set(msgBytes, blockSize);
  const innerDigest = sha256Bytes(innerInput);

  const outerInput = new Uint8Array(blockSize + innerDigest.length);
  outerInput.set(outerPad);
  outerInput.set(innerDigest, blockSize);
  return sha256Hex(outerInput);
}

/** 상수 시간 문자열 비교(길이가 다르면 즉시 false, 동일 길이는 전 바이트 XOR 누적). */
export function constantTimeEqualHex(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * 키 정렬된 결정론적 정규 직렬화.
 * undefined · null · NaN · +Infinity · -Infinity · -0 을 서로 충돌하지 않는 고유 태그로 구분한다.
 */
export function canonicalSerialize(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return '{"$tag":"undefined"}';
  if (typeof value === "number") {
    if (Number.isNaN(value)) return '{"$tag":"NaN"}';
    if (value === Number.POSITIVE_INFINITY) return '{"$tag":"+Infinity"}';
    if (value === Number.NEGATIVE_INFINITY) return '{"$tag":"-Infinity"}';
    if (Object.is(value, -0)) return '{"$tag":"-0"}';
    return JSON.stringify(value);
  }
  if (typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalSerialize(item)).join(",")}]`;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalSerialize(record[k])}`).join(",")}}`;
  }
  return JSON.stringify(String(value));
}

/** UTF-8 문자열을 패딩 없는 Base64URL 문자열로 인코딩한다. */
export function encodeBase64UrlUtf8(text: string): string {
  const bytes = UTF8_ENCODER.encode(text);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const triple = (b0 << 16) | ((hasB1 ? bytes[i + 1] : 0) << 8) | (hasB2 ? bytes[i + 2] : 0);
    out += BASE64URL_ALPHABET[(triple >>> 18) & 0x3f];
    out += BASE64URL_ALPHABET[(triple >>> 12) & 0x3f];
    if (hasB1) out += BASE64URL_ALPHABET[(triple >>> 6) & 0x3f];
    if (hasB2) out += BASE64URL_ALPHABET[triple & 0x3f];
  }
  return out;
}

/** Base64URL 문자열을 UTF-8 문자열로 디코딩한다(손상 시 null). */
export function decodeBase64UrlUtf8(encoded: string): string | null {
  if (encoded.length === 0 || encoded.length % 4 === 1) return null;
  const values: number[] = [];
  for (let i = 0; i < encoded.length; i += 1) {
    const val = BASE64URL_DECODE_MAP[encoded[i]];
    if (val === undefined) return null;
    values.push(val);
  }
  const byteLength = Math.floor((values.length * 3) / 4);
  const bytes = new Uint8Array(byteLength);
  let idx = 0;
  for (let i = 0; i < values.length; i += 4) {
    const triple =
      (values[i] << 18) |
      (values[i + 1] << 12) |
      ((i + 2 < values.length ? values[i + 2] : 0) << 6) |
      (i + 3 < values.length ? values[i + 3] : 0);
    if (idx < byteLength) bytes[idx++] = (triple >>> 16) & 0xff;
    if (idx < byteLength) bytes[idx++] = (triple >>> 8) & 0xff;
    if (idx < byteLength) bytes[idx++] = triple & 0xff;
  }
  try {
    return UTF8_DECODER.decode(bytes);
  } catch {
    return null;
  }
}

function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

/** 프로토타입 키와 경로 순회를 배제한 엄격한 식별자 검증(`/^[A-Za-z0-9][\w:.-]{0,127}$/`). */
export function isStrictSafeIdentifier(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!STRICT_IDENTIFIER_RE.test(value)) return false;
  if (value.includes("..") || FORBIDDEN_PROTO_KEYS.has(value)) return false;
  return true;
}

/** 다중 퍼센트 인코딩 경로 순회(`%2e%2e`), 절대 경로, 위험 스킴(`file:`, `javascript:`, `data:`)을 탐지한다. */
export function hasUnsafePathOrTraversal(rawPath: string): boolean {
  if (typeof rawPath !== "string") return true;
  const value = rawPath.trim();
  if (value.length === 0 || hasControlChars(value) || value.includes("\\")) return true;
  let decoded = value;
  for (let round = 0; round < 3; round += 1) {
    const next = decoded.replace(/%([0-9a-fA-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
    if (next === decoded) break;
    decoded = next;
  }
  if (hasControlChars(decoded) || decoded.includes("..") || decoded.includes("\\")) return true;
  if (decoded.startsWith("/") || /^[a-z]:/i.test(decoded)) return true;
  const lower = decoded.toLowerCase();
  return (
    lower.startsWith("javascript:") ||
    lower.startsWith("file:") ||
    lower.startsWith("data:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("blob:")
  );
}

/** 미디어·에셋 URI가 허용 스킴(`toonstudio://`) 또는 안전한 상대 경로인지 allowlist 검증한다. */
export function isAllowedStudioAssetUri(uri: string): boolean {
  if (hasUnsafePathOrTraversal(uri)) return false;
  const trimmed = uri.trim();
  if (trimmed.startsWith("toonstudio://")) {
    const rest = trimmed.slice("toonstudio://".length);
    return rest.length > 0 && !rest.startsWith("/") && !rest.includes("://") && !hasUnsafePathOrTraversal(rest);
  }
  return !trimmed.includes(":") && SAFE_RELATIVE_URI_RE.test(trimmed);
}

/** 워터마크 표시 문자열에서 제어 문자 및 Unicode Bidi 위조 문자를 제거한다. */
export function sanitizeWatermarkText(input: string, maxLength = 80): string {
  let cleaned = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    const isCtrl = code <= 0x1f || (code >= 0x7f && code <= 0x9f);
    const isBidi =
      code === 0x061c ||
      code === 0x200e ||
      code === 0x200f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069);
    if (!isCtrl && !isBidi) cleaned += input[i];
  }
  return cleaned.replace(/\s+/g, " ").trim().slice(0, maxLength);
}
