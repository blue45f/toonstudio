/**
 * 조직 세계관 기록에 쓰는 서명·정규 직렬화·값 확인 함수.
 *
 * - 순수 TypeScript RFC 2104 HMAC-SHA256 (브라우저·jsdom·Node 호환)
 * - 상수 시간 다이제스트 비교(타이밍 누출 차단)
 * - 키를 정렬한 JSON 직렬화, 유한하지 않은 숫자 거부
 */

import { sha256HexPortable } from "../studio-sha256";

export type Sha256Digest = `sha256:${string}`;
export type HmacSha256Digest = `hmac-sha256:${string}`;

const MIN_SIGNING_SECRET_LENGTH = 8;
const SHA256_BLOCK_BYTES = 64;
const TEXT_ENCODER = new TextEncoder();
const SHA256_REGEX = /^sha256:[0-9a-f]{64}$/u;
const HMAC_SHA256_REGEX = /^hmac-sha256:[0-9a-f]{64}$/u;

/** 객체와 중첩 배열·프로퍼티를 재귀적으로 동결한다(런타임 Allowlist 변조 차단). */
export function deepFreeze<T>(value: T): Readonly<T> {
  if (value === null || typeof value !== "object") return value;
  Object.freeze(value);
  for (const prop of Object.values(value as Record<string, unknown>)) {
    if (prop !== null && typeof prop === "object" && !Object.isFrozen(prop)) {
      deepFreeze(prop);
    }
  }
  return value;
}

export function isValidSigningSecret(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= MIN_SIGNING_SECRET_LENGTH;
}

export function isValidSha256Digest(value: unknown): value is Sha256Digest {
  return typeof value === "string" && SHA256_REGEX.test(value);
}

export function isValidHmacSha256Digest(value: unknown): value is HmacSha256Digest {
  return typeof value === "string" && HMAC_SHA256_REGEX.test(value);
}

export function isSafePositiveTimestampMs(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function isSafeNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isSafePositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function normalizeNonEmptyText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** 키 정렬을 강제해 객체 직렬화 순서를 결정론적으로 고정한다. */
export function canonicalJsonSerialize(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new RangeError("비유한 숫자는 원장 직렬화에 넣을 수 없다.");
    }
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonSerialize(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    const pairs = entries.map(
      ([key, val]) => `${JSON.stringify(key)}:${canonicalJsonSerialize(val)}`,
    );
    return `{${pairs.join(",")}}`;
  }
  return "null";
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function concatBytes(first: Uint8Array, second: Uint8Array): Uint8Array {
  const merged = new Uint8Array(first.length + second.length);
  merged.set(first, 0);
  merged.set(second, first.length);
  return merged;
}

/**
 * 순수 TypeScript RFC 2104 HMAC-SHA256(소문자 64자리 16진수).
 * 블록 크기 64바이트, 초과 키 사전 해싱, 내부/외부 패드 XOR 연산을 표준 그대로 구현한다.
 */
export function computeHmacSha256Hex(
  key: Uint8Array | string,
  message: Uint8Array | string,
): string {
  const rawKey = typeof key === "string" ? TEXT_ENCODER.encode(key) : key;
  const msgBytes = typeof message === "string" ? TEXT_ENCODER.encode(message) : message;
  const normalizedKey =
    rawKey.length > SHA256_BLOCK_BYTES ? hexToBytes(sha256HexPortable(rawKey)) : rawKey;

  const keyBlock = new Uint8Array(SHA256_BLOCK_BYTES);
  keyBlock.set(normalizedKey, 0);

  const ipad = new Uint8Array(SHA256_BLOCK_BYTES);
  const opad = new Uint8Array(SHA256_BLOCK_BYTES);
  for (let i = 0; i < SHA256_BLOCK_BYTES; i += 1) {
    ipad[i] = keyBlock[i] ^ 0x36;
    opad[i] = keyBlock[i] ^ 0x5c;
  }

  const innerDigest = hexToBytes(sha256HexPortable(concatBytes(ipad, msgBytes)));
  return sha256HexPortable(concatBytes(opad, innerDigest));
}

/** 상수 시간 문자열 비교(길이와 모든 문자 차이를 끝까지 누적 비교한다). */
export function constantTimeEqualString(left: string, right: string): boolean {
  const maxLen = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < maxLen; i += 1) {
    const a = i < left.length ? left.charCodeAt(i) : 0;
    const b = i < right.length ? right.charCodeAt(i) : 0;
    diff |= a ^ b;
  }
  return diff === 0;
}

/** 도메인 분리 태그를 포함한 비키(unkeyed) 콘텐츠 SHA-256 다이제스트를 산출한다. */
export function computeOrgLedgerSha256(domainTag: string, payload: unknown): Sha256Digest {
  const canonical = `${domainTag}|${canonicalJsonSerialize(payload)}`;
  return `sha256:${sha256HexPortable(TEXT_ENCODER.encode(canonical))}`;
}

/** 서버 비밀 키와 도메인 태그로 RFC 2104 HMAC-SHA256 원장 서명을 산출한다. */
export function computeOrgLedgerHmacSha256(
  signingSecret: string,
  domainTag: string,
  payload: unknown,
): HmacSha256Digest {
  if (!isValidSigningSecret(signingSecret)) {
    throw new Error("유효한 HMAC 서명 비밀 키(signingSecret, 8자 이상)가 필요하다.");
  }
  const canonical = `${domainTag}|${canonicalJsonSerialize(payload)}`;
  return `hmac-sha256:${computeHmacSha256Hex(signingSecret, canonical)}`;
}

/** HMAC-SHA256 원장 서명을 상수 시간 비교로 Fail-Closed 검증한다(예외 발생 시 false). */
export function verifyOrgLedgerHmacSha256(
  signingSecret: unknown,
  domainTag: string,
  payload: unknown,
  expectedMac: unknown,
): boolean {
  try {
    if (!isValidSigningSecret(signingSecret) || !isValidHmacSha256Digest(expectedMac)) {
      return false;
    }
    const recomputed = computeOrgLedgerHmacSha256(signingSecret, domainTag, payload);
    return constantTimeEqualString(recomputed, expectedMac);
  } catch {
    return false;
  }
}
