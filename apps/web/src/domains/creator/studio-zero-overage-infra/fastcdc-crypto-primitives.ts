/**
 * 순수 TypeScript + WebCrypto 암호학 프리미티브.
 * - SHA-256 (동기/비동기 WebCrypto), RFC 2104 HMAC-SHA-256
 * - 상수 시간 비교(constantTimeEqualHex), 길이 접두 직렬화(구분자 충돌 차단)
 * - 실제 WebCrypto Ed25519 키 생성·서명·검증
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

const TEXT_ENCODER = new TextEncoder();

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/iu.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function sha256Bytes(data: Uint8Array | string): Uint8Array {
  const bytes = typeof data === "string" ? TEXT_ENCODER.encode(data) : data;
  const bitLen = bytes.length * 8;
  const paddedLen = ((bytes.length + 9 + 63) >> 6) << 6;
  const buffer = new Uint8Array(paddedLen);
  buffer.set(bytes);
  buffer[bytes.length] = 0x80;

  const view = new DataView(buffer.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x1_0000_0000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15]!, 7) ^ rotr32(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr32(w[i - 2]!, 17) ^ rotr32(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  const words = [h0, h1, h2, h3, h4, h5, h6, h7];
  for (let i = 0; i < 8; i += 1) outView.setUint32(i * 4, words[i]!, false);
  return out;
}

export function sha256Hex(data: Uint8Array | string): string {
  return bytesToHex(sha256Bytes(data));
}

function toArrayBufferSlice(bytes: Uint8Array): ArrayBuffer {
  if (bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/** WebCrypto 네이티브 SHA-256(브라우저/Workers/Node 20+ 가속 경로). */
export async function sha256HexAsync(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? TEXT_ENCODER.encode(data) : data;
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", toArrayBufferSlice(bytes));
    return bytesToHex(new Uint8Array(digest));
  }
  return sha256Hex(bytes);
}

/** RFC 2104 HMAC-SHA-256(64자리 전체 16진 태그 반환). */
export function hmacSha256Hex(secret: string | Uint8Array, message: string | Uint8Array): string {
  const rawKey = typeof secret === "string" ? TEXT_ENCODER.encode(secret) : secret;
  const msgBytes = typeof message === "string" ? TEXT_ENCODER.encode(message) : message;
  const blockSize = 64;
  const keyBlock = new Uint8Array(blockSize);
  keyBlock.set(rawKey.length > blockSize ? sha256Bytes(rawKey) : rawKey);

  const innerPad = new Uint8Array(blockSize + msgBytes.length);
  const outerPad = new Uint8Array(blockSize + 32);
  for (let i = 0; i < blockSize; i += 1) {
    innerPad[i] = keyBlock[i]! ^ 0x36;
    outerPad[i] = keyBlock[i]! ^ 0x5c;
  }
  innerPad.set(msgBytes, blockSize);
  outerPad.set(sha256Bytes(innerPad), blockSize);
  return bytesToHex(sha256Bytes(outerPad));
}

/** 상수 시간 16진 문자열 비교(타이밍 사이드채널 차단). */
export function constantTimeEqualHex(left: string, right: string): boolean {
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    const codeA = i < a.length ? a.charCodeAt(i) : 0;
    const codeB = i < b.length ? b.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0 && a.length > 0;
}

/** 길이 접두 필드 직렬화: `a|b` 같은 구분자 충돌 공격을 원천 차단한다. */
export function encodeLengthPrefixedFields(fields: readonly string[]): string {
  return fields
    .map((field) => `${TEXT_ENCODER.encode(field).byteLength}:${field};`)
    .join("");
}

function requireWebCryptoSubtle(): SubtleCrypto {
  if (typeof globalThis.crypto === "undefined" || !globalThis.crypto.subtle) {
    throw new Error("WEBCRYPTO_SUBTLE_UNAVAILABLE: Ed25519 서명·검증에는 WebCrypto SubtleCrypto가 필수입니다.");
  }
  return globalThis.crypto.subtle;
}

/** 실제 WebCrypto Ed25519 키쌍 생성. */
export async function generateEd25519KeyPairAsync(): Promise<CryptoKeyPair> {
  const subtle = requireWebCryptoSubtle();
  const pair = await subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  return pair as CryptoKeyPair;
}

/** 실제 WebCrypto Ed25519 분리 서명 생성(미서명 해시 폴백 없음). */
export async function signEd25519HexAsync(
  privateKey: CryptoKey,
  message: Uint8Array | string,
): Promise<string> {
  const subtle = requireWebCryptoSubtle();
  const bytes = typeof message === "string" ? TEXT_ENCODER.encode(message) : message;
  const sig = await subtle.sign({ name: "Ed25519" }, privateKey, toArrayBufferSlice(bytes));
  return bytesToHex(new Uint8Array(sig));
}

/** 실제 WebCrypto Ed25519 분리 서명 검증. */
export async function verifyEd25519HexAsync(
  publicKey: CryptoKey,
  signatureHex: string,
  message: Uint8Array | string,
): Promise<boolean> {
  const sigBytes = hexToBytes(signatureHex);
  if (!sigBytes || sigBytes.byteLength !== 64) return false;
  const subtle = requireWebCryptoSubtle();
  const bytes = typeof message === "string" ? TEXT_ENCODER.encode(message) : message;
  try {
    return await subtle.verify(
      { name: "Ed25519" },
      publicKey,
      toArrayBufferSlice(sigBytes),
      toArrayBufferSlice(bytes),
    );
  } catch {
    return false;
  }
}
