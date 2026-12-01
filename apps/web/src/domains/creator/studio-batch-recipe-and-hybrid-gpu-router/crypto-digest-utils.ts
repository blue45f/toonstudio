/**
 * 결정론적 SHA-256 · HMAC-SHA256 · CSPRNG 세션 키 · 엄격한 정규 JSON 직렬화 유틸리티.
 *
 * 브라우저, Web Worker, jsdom, Node 어디서나 동일하게 동기 실행되도록
 * 외부 런타임 의존성 없이 FIPS 180-4(SHA-256) 및 RFC 2104(HMAC-SHA256)를 구현한다.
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

const UTF8_ENCODER = new TextEncoder();
const HMAC_BLOCK_SIZE_BYTES = 64;

function rotateRight32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function toUtf8Bytes(input: string | Uint8Array): Uint8Array {
  return typeof input === "string" ? UTF8_ENCODER.encode(input) : input;
}

/** SHA-256 원시 32바이트 다이제스트를 계산한다. */
export function computeSha256Bytes(input: string | Uint8Array): Uint8Array {
  const bytes = toUtf8Bytes(input);
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes, 0);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLength / 0x100000000);
  const lowBits = bitLength >>> 0;
  view.setUint32(paddedLength - 8, highBits, false);
  view.setUint32(paddedLength - 4, lowBits, false);

  const hash = new Uint32Array(SHA256_INIT);
  const schedule = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      schedule[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 =
        rotateRight32(schedule[i - 15], 7) ^
        rotateRight32(schedule[i - 15], 18) ^
        (schedule[i - 15] >>> 3);
      const s1 =
        rotateRight32(schedule[i - 2], 17) ^
        rotateRight32(schedule[i - 2], 19) ^
        (schedule[i - 2] >>> 10);
      schedule[i] = (schedule[i - 16] + s0 + schedule[i - 7] + s1) >>> 0;
    }

    let a = hash[0];
    let b = hash[1];
    let c = hash[2];
    let d = hash[3];
    let e = hash[4];
    let f = hash[5];
    let g = hash[6];
    let h = hash[7];

    for (let i = 0; i < 64; i += 1) {
      const sum1 = rotateRight32(e, 6) ^ rotateRight32(e, 11) ^ rotateRight32(e, 25);
      const choose = (e & f) ^ (~e & g);
      const temp1 = (h + sum1 + choose + SHA256_K[i] + schedule[i]) >>> 0;
      const sum0 = rotateRight32(a, 2) ^ rotateRight32(a, 13) ^ rotateRight32(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sum0 + majority) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }

  const digest = new Uint8Array(32);
  const digestView = new DataView(digest.buffer);
  for (let i = 0; i < 8; i += 1) {
    digestView.setUint32(i * 4, hash[i], false);
  }
  return digest;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/** SHA-256 64자리 소문자 16진수 문자열을 반환한다. */
export function computeSha256Hex(input: string | Uint8Array): string {
  return bytesToHex(computeSha256Bytes(input));
}

/** RFC 2104 표준 HMAC-SHA256 64자리 16진수 다이제스트를 계산한다. */
export function computeHmacSha256Hex(
  keyInput: string | Uint8Array,
  messageInput: string | Uint8Array,
): string {
  const rawKey = toUtf8Bytes(keyInput);
  const normalizedKey =
    rawKey.length > HMAC_BLOCK_SIZE_BYTES ? computeSha256Bytes(rawKey) : rawKey;

  const keyBlock = new Uint8Array(HMAC_BLOCK_SIZE_BYTES);
  keyBlock.set(normalizedKey, 0);

  const innerPad = new Uint8Array(HMAC_BLOCK_SIZE_BYTES);
  const outerPad = new Uint8Array(HMAC_BLOCK_SIZE_BYTES);
  for (let i = 0; i < HMAC_BLOCK_SIZE_BYTES; i += 1) {
    innerPad[i] = keyBlock[i] ^ 0x36;
    outerPad[i] = keyBlock[i] ^ 0x5c;
  }

  const messageBytes = toUtf8Bytes(messageInput);
  const innerInput = new Uint8Array(HMAC_BLOCK_SIZE_BYTES + messageBytes.length);
  innerInput.set(innerPad, 0);
  innerInput.set(messageBytes, HMAC_BLOCK_SIZE_BYTES);
  const innerHash = computeSha256Bytes(innerInput);

  const outerInput = new Uint8Array(HMAC_BLOCK_SIZE_BYTES + innerHash.length);
  outerInput.set(outerPad, 0);
  outerInput.set(innerHash, HMAC_BLOCK_SIZE_BYTES);
  return bytesToHex(computeSha256Bytes(outerInput));
}

/** 상수 시간 문자열 비교(타이밍 사이드채널 방지). */
export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** CSPRNG 기반 에페메랄 세션 비밀키(소문자 hex)를 생성한다. */
export function generateEphemeralSessionKeyHex(byteLength = 32): string {
  if (!Number.isSafeInteger(byteLength) || byteLength < 16 || byteLength > 128) {
    throw new RangeError("세션 키 길이는 16~128바이트 안전 정수여야 합니다.");
  }
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== "function") {
    throw new Error("CSPRNG(crypto.getRandomValues)를 사용할 수 없습니다.");
  }
  const randomBytes = new Uint8Array(byteLength);
  cryptoObj.getRandomValues(randomBytes);
  return bytesToHex(randomBytes);
}

function isPlainJsonObject(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function serializeCanonicalNode(value: unknown, activeAncestors: WeakSet<object>): string {
  if (value === null) return "null";
  const kind = typeof value;
  if (kind === "boolean" || kind === "string") {
    return JSON.stringify(value);
  }
  if (kind === "number") {
    const num = value as number;
    if (!Number.isFinite(num)) {
      throw new RangeError("정규 JSON 직렬화는 NaN 또는 무한대 숫자를 허용하지 않습니다.");
    }
    return Object.is(num, -0) ? "0" : JSON.stringify(num);
  }
  if (kind !== "object") {
    throw new TypeError(`정규 JSON 직렬화에서 지원하지 않는 타입입니다: ${kind}`);
  }

  const obj = value as object;
  if (activeAncestors.has(obj)) {
    throw new TypeError("순환 참조 객체는 정규 JSON으로 직렬화할 수 없습니다.");
  }

  activeAncestors.add(obj);
  try {
    if (Array.isArray(obj)) {
      const serializedItems = obj.map((item) => serializeCanonicalNode(item, activeAncestors));
      return `[${serializedItems.join(",")}]`;
    }
    if (!isPlainJsonObject(obj)) {
      throw new TypeError("비순수 객체(Date/Map/Set/클래스 인스턴스 등)는 정규 JSON으로 직렬화할 수 없습니다.");
    }
    const record = obj as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    const pairs: string[] = [];
    for (const key of sortedKeys) {
      const entry = record[key];
      if (entry === undefined) {
        throw new TypeError(`속성 "${key}"의 undefined 값은 비단사 충돌 방지를 위해 거부됩니다.`);
      }
      pairs.push(`${JSON.stringify(key)}:${serializeCanonicalNode(entry, activeAncestors)}`);
    }
    return `{${pairs.join(",")}}`;
  } finally {
    activeAncestors.delete(obj);
  }
}

/**
 * 순환 참조, NaN/±Infinity, undefined, 함수/심볼, 비순수 객체를 엄격 차단하고
 * -0을 0으로 정규화한 결정론적·단사 정규 JSON 문자열을 생성한다.
 */
export function canonicalSerializeJson(value: unknown): string {
  return serializeCanonicalNode(value, new WeakSet<object>());
}
