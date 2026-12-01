/**
 * 순수 TypeScript FIPS 180-4 SHA-256 · RFC 2104 HMAC-SHA256 · SHA-256 CTR PRNG ·
 * 32바이트(256비트) CSPRNG 로컬 세션 키 생성기.
 * 브라우저·Node 환경 모두에서 외부 런타임 의존성 없이 결정론적 무결성 증명을 제공한다.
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

function rotr32(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

export function utf8ToBytes(input: Uint8Array | string): Uint8Array {
  return typeof input === "string" ? UTF8_ENCODER.encode(input) : input;
}

/** FIPS 180-4 SHA-256 바이트 다이제스트를 계산한다. */
export function sha256Bytes(input: Uint8Array | string): Uint8Array {
  const bytes = utf8ToBytes(input);
  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000);
  const bitLenLo = (bytes.length * 8) >>> 0;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes, 0);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  const state = new Uint32Array(SHA256_INIT);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = state[0];
    let b = state[1];
    let c = state[2];
    let d = state[3];
    let e = state[4];
    let f = state[5];
    let g = state[6];
    let h = state[7];

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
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

    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0;
    state[5] = (state[5] + f) >>> 0;
    state[6] = (state[6] + g) >>> 0;
    state[7] = (state[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) {
    outView.setUint32(i * 4, state[i], false);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/** FIPS 180-4 SHA-256 16진수 다이제스트(소문자 64자)를 반환한다. */
export function sha256Hex(input: Uint8Array | string): string {
  return bytesToHex(sha256Bytes(input));
}

/** RFC 2104 HMAC-SHA256 16진수 서명(소문자 64자)을 계산한다. */
export function hmacSha256Hex(key: Uint8Array | string, message: Uint8Array | string): string {
  const rawKey = utf8ToBytes(key);
  const msgBytes = utf8ToBytes(message);
  const blockSize = 64;
  const normalizedKey = new Uint8Array(blockSize);
  normalizedKey.set(rawKey.length > blockSize ? sha256Bytes(rawKey) : rawKey, 0);

  const ipad = new Uint8Array(blockSize + msgBytes.length);
  const opad = new Uint8Array(blockSize + 32);
  for (let i = 0; i < blockSize; i += 1) {
    ipad[i] = normalizedKey[i] ^ 0x36;
    opad[i] = normalizedKey[i] ^ 0x5c;
  }
  ipad.set(msgBytes, blockSize);
  opad.set(sha256Bytes(ipad), blockSize);
  return sha256Hex(opad);
}

/** 타이밍 측채널 노출을 줄이는 상수시간 16진수 문자열 비교 */
export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * 256비트(32바이트) SHA-256 CTR 기반 결정론적 난수 스트림을 생성한다.
 * 각 카운터 블록마다 SHA-256(seedKey || uint64_be(counter))을 전개해 32비트 단위로 소비한다.
 */
export function createSha256CtrStream(seed: string): { nextUint32: () => number; nextUnit: () => number } {
  const seedHash = sha256Bytes(`toonstudio-sha256-ctr-v2|${seed}`);
  const blockInput = new Uint8Array(40);
  blockInput.set(seedHash, 0);
  const blockInputView = new DataView(blockInput.buffer);

  let counterHi = 0;
  let counterLo = 0;
  let words = new Uint32Array(8);
  let wordIdx = 8;

  const refill = (): void => {
    blockInputView.setUint32(32, counterHi, false);
    blockInputView.setUint32(36, counterLo, false);
    counterLo = (counterLo + 1) >>> 0;
    if (counterLo === 0) counterHi = (counterHi + 1) >>> 0;
    const digest = sha256Bytes(blockInput);
    const digestView = new DataView(digest.buffer);
    words = new Uint32Array(8);
    for (let i = 0; i < 8; i += 1) {
      words[i] = digestView.getUint32(i * 4, false);
    }
    wordIdx = 0;
  };

  const nextUint32 = (): number => {
    if (wordIdx >= 8) refill();
    const val = words[wordIdx];
    wordIdx += 1;
    return val;
  };

  return {
    nextUint32,
    nextUnit: () => nextUint32() / 4294967296,
  };
}

/** 로컬 무결성 서명 키가 32바이트(256비트) 이상이며 비예측성인지 검증한다. */
export function validateAttestationSecret(secret: string): { readonly ok: boolean; readonly reasonKo?: string } {
  if (typeof secret !== "string") {
    return { ok: false, reasonKo: "로컬 무결성 서명 키는 문자열이어야 합니다." };
  }
  const bytes = utf8ToBytes(secret);
  if (bytes.length < 32) {
    return { ok: false, reasonKo: "로컬 무결성 서명 키는 최소 32바이트(256비트) 이상이어야 합니다." };
  }
  if (secret.trim().length < 32) {
    return { ok: false, reasonKo: "공백을 제외한 유효 서명 키 길이가 32바이트 미만입니다." };
  }
  const uniqueChars = new Set(Array.from(secret)).size;
  if (uniqueChars < 8) {
    return { ok: false, reasonKo: "반복 문자 위주의 예측 가능한 키는 허용되지 않습니다(고유 문자 8종 이상 필요)." };
  }
  return { ok: true };
}

/** Web Crypto CSPRNG로 32바이트(256비트) 로컬 미리보기 세션 키(64자리 16진수)를 생성한다. */
export function generateLocalSessionAttestationKeyHex(): string {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== "function") {
    throw new Error("안전한 난수 생성기(crypto.getRandomValues)를 사용할 수 없습니다.");
  }
  const randomBytes = new Uint8Array(32);
  cryptoObj.getRandomValues(randomBytes);
  return bytesToHex(randomBytes);
}
