/**
 * ToonStudio P2P 엔진 v2 — 단기 HMAC-TURN(TCP/443 폴백) 검증기.
 *
 * - RFC 7065 엄격 정규식 + 호스트 allowlist 검증으로 userinfo(@)·경로·프래그먼트·비허용 호스트 차단.
 * - userId 문자 삭제 없이 엄격 문자셋 검증(사용자 충돌 원천 차단).
 * - urls·만료시각·credential 전체를 길이 접두 grantMacHex로 바인딩하고 실제 잔여 TTL <= 600초 강제.
 */

import {
  assertSafeIdentifier,
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  constantTimeEqualBytes,
  encodeLengthPrefixedFields,
  encodeUtf8Bytes,
  hexToBytes,
  hmacDigest,
  isSafeIdentifier,
  randomBytes,
} from "./p2p-crypto-primitives";

export const MAX_TURN_CREDENTIAL_TTL_SECONDS = 600;
export const MIN_TURN_CREDENTIAL_TTL_SECONDS = 30;
export const MIN_TURN_SECRET_BYTES = 32;
export const DEFAULT_ALLOWED_TURN_HOSTS: readonly string[] = Object.freeze([
  "relay-kr.toonstudio.cloud",
  "relay-ap.toonstudio.cloud",
]);
export const DEFAULT_TURN_FALLBACK_URLS: readonly string[] = Object.freeze([
  "turns:relay-kr.toonstudio.cloud:443?transport=tcp",
]);

const RFC7065_STRICT_TCP443_TURN_PATTERN =
  /^turns:([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*):443\?transport=tcp$/;
const STRICT_EPOCH_SECONDS_PATTERN = /^\d{1,12}$/;

export interface ShortLivedTurnCredentialGrant {
  readonly username: string;
  readonly credential: string;
  readonly algorithm: "SHA-256" | "SHA-1";
  readonly ttlSeconds: number;
  readonly issuedAtEpochSeconds: number;
  readonly expiresAtEpochSeconds: number;
  readonly urls: readonly string[];
  readonly transportPolicy: "tls-tcp-443-fallback";
  readonly grantMacHex: string;
}

export interface TurnFallbackUrlValidation {
  readonly valid: boolean;
  readonly reasonKo: string | null;
}

export function validateTurnTcp443FallbackUrls(
  urls: readonly string[],
  allowedHosts: readonly string[] = DEFAULT_ALLOWED_TURN_HOSTS,
): TurnFallbackUrlValidation {
  if (urls.length === 0) {
    return { valid: false, reasonKo: "최소 1개의 TURN 폴백 URL이 필요합니다." };
  }
  if (allowedHosts.length === 0) {
    return { valid: false, reasonKo: "허용된 TURN 호스트 allowlist가 비어 있습니다." };
  }
  const allowSet = new Set(allowedHosts.map((host) => host.trim().toLowerCase()));

  for (const rawUrl of urls) {
    if (typeof rawUrl !== "string") {
      return { valid: false, reasonKo: "TURN URL은 문자열이어야 합니다." };
    }
    const match = RFC7065_STRICT_TCP443_TURN_PATTERN.exec(rawUrl);
    if (!match) {
      return {
        valid: false,
        reasonKo: `RFC 7065 TCP/443 규격(turns:<host>:443?transport=tcp)에 맞지 않습니다: ${rawUrl}`,
      };
    }
    const host = match[1];
    if (!host || !allowSet.has(host)) {
      return {
        valid: false,
        reasonKo: `허용 호스트 allowlist에 없는 TURN 서버입니다: ${host ?? rawUrl}`,
      };
    }
  }
  return { valid: true, reasonKo: null };
}

export function generateEphemeralTurnSharedSecret(): Uint8Array {
  return randomBytes(MIN_TURN_SECRET_BYTES);
}

async function computeTurnGrantMacHex(
  sharedSecretBytes: Uint8Array,
  grant: Omit<ShortLivedTurnCredentialGrant, "grantMacHex">,
): Promise<string> {
  const payload = encodeLengthPrefixedFields([
    "toonstudio-turn-grant-v2",
    grant.username,
    grant.credential,
    grant.algorithm,
    grant.ttlSeconds,
    grant.issuedAtEpochSeconds,
    grant.expiresAtEpochSeconds,
    grant.transportPolicy,
    grant.urls.length,
    ...grant.urls,
  ]);
  const mac = await hmacDigest(sharedSecretBytes, payload, "SHA-256");
  return bytesToHex(mac);
}

export async function issueShortLivedTurnCredentials(input: {
  readonly userId: string;
  readonly ttlSeconds: number;
  readonly nowEpochSeconds: number;
  readonly sharedSecretBytes: Uint8Array;
  readonly fallbackUrls?: readonly string[];
  readonly allowedHosts?: readonly string[];
  readonly algorithm?: "SHA-256" | "SHA-1";
}): Promise<ShortLivedTurnCredentialGrant> {
  const userId = assertSafeIdentifier(input.userId, "userId");
  if (!Number.isFinite(input.nowEpochSeconds) || input.nowEpochSeconds <= 0) {
    throw new RangeError("nowEpochSeconds는 유한한 양수여야 합니다.");
  }
  if (
    !Number.isFinite(input.ttlSeconds) ||
    !Number.isInteger(input.ttlSeconds) ||
    input.ttlSeconds < MIN_TURN_CREDENTIAL_TTL_SECONDS ||
    input.ttlSeconds > MAX_TURN_CREDENTIAL_TTL_SECONDS
  ) {
    throw new RangeError(
      `TURN 자격증명 TTL은 ${MIN_TURN_CREDENTIAL_TTL_SECONDS}초 이상 ${MAX_TURN_CREDENTIAL_TTL_SECONDS}초 이하 정수여야 합니다.`,
    );
  }
  if (input.sharedSecretBytes.byteLength < MIN_TURN_SECRET_BYTES) {
    throw new RangeError(`TURN HMAC 비밀키는 최소 ${MIN_TURN_SECRET_BYTES}바이트 이상이어야 합니다.`);
  }

  const urls = input.fallbackUrls ?? DEFAULT_TURN_FALLBACK_URLS;
  const urlValidation = validateTurnTcp443FallbackUrls(urls, input.allowedHosts);
  if (!urlValidation.valid) {
    throw new RangeError(urlValidation.reasonKo ?? "유효하지 않은 TURN 폴백 URL입니다.");
  }

  const issuedAtEpochSeconds = Math.floor(input.nowEpochSeconds);
  const expiresAtEpochSeconds = issuedAtEpochSeconds + input.ttlSeconds;
  const algorithm = input.algorithm ?? "SHA-256";
  const username = `${expiresAtEpochSeconds}:${userId}`;
  const mac = await hmacDigest(input.sharedSecretBytes, encodeUtf8Bytes(username), algorithm);

  const unsignedGrant: Omit<ShortLivedTurnCredentialGrant, "grantMacHex"> = {
    username,
    credential: bytesToBase64(mac),
    algorithm,
    ttlSeconds: input.ttlSeconds,
    issuedAtEpochSeconds,
    expiresAtEpochSeconds,
    urls: [...urls],
    transportPolicy: "tls-tcp-443-fallback",
  };
  const grantMacHex = await computeTurnGrantMacHex(input.sharedSecretBytes, unsignedGrant);
  return { ...unsignedGrant, grantMacHex };
}

export async function verifyShortLivedTurnCredential(input: {
  readonly grant: ShortLivedTurnCredentialGrant;
  readonly sharedSecretBytes: Uint8Array;
  readonly nowEpochSeconds: number;
  readonly allowedHosts?: readonly string[];
}): Promise<{ readonly valid: boolean; readonly reasonKo: string | null }> {
  const { grant, sharedSecretBytes, nowEpochSeconds } = input;
  if (!Number.isFinite(nowEpochSeconds) || nowEpochSeconds <= 0) {
    return { valid: false, reasonKo: "검증 기준 시각이 유한하지 않습니다." };
  }
  if (sharedSecretBytes.byteLength < MIN_TURN_SECRET_BYTES) {
    return { valid: false, reasonKo: "검증 비밀키 길이가 안전 기준 미만입니다." };
  }
  if (
    !Number.isSafeInteger(grant.ttlSeconds) ||
    grant.ttlSeconds < MIN_TURN_CREDENTIAL_TTL_SECONDS ||
    grant.ttlSeconds > MAX_TURN_CREDENTIAL_TTL_SECONDS
  ) {
    return { valid: false, reasonKo: "허용 TTL 상한(600초)을 벗어난 자격증명입니다." };
  }

  const urlCheck = validateTurnTcp443FallbackUrls(grant.urls, input.allowedHosts);
  if (!urlCheck.valid) return { valid: false, reasonKo: urlCheck.reasonKo };

  const sepIdx = grant.username.indexOf(":");
  if (sepIdx <= 0 || grant.username.indexOf(":", sepIdx + 1) !== -1) {
    return { valid: false, reasonKo: "TURN username 형식이 올바르지 않습니다." };
  }
  const expiryToken = grant.username.slice(0, sepIdx);
  const userToken = grant.username.slice(sepIdx + 1);
  if (!STRICT_EPOCH_SECONDS_PATTERN.test(expiryToken) || !isSafeIdentifier(userToken)) {
    return { valid: false, reasonKo: "TURN 만료 시각 또는 사용자 식별자 형식이 유효하지 않습니다." };
  }
  const parsedExpiry = Number(expiryToken);
  if (!Number.isSafeInteger(parsedExpiry) || parsedExpiry !== grant.expiresAtEpochSeconds) {
    return { valid: false, reasonKo: "TURN 만료 타임스탬프가 위변조되었습니다." };
  }
  if (grant.expiresAtEpochSeconds - grant.issuedAtEpochSeconds > MAX_TURN_CREDENTIAL_TTL_SECONDS) {
    return { valid: false, reasonKo: "발급 수명이 최대 600초를 초과했습니다." };
  }
  if (nowEpochSeconds >= parsedExpiry) {
    return { valid: false, reasonKo: "TURN 임시 자격증명이 만료되었습니다." };
  }
  if (parsedExpiry - nowEpochSeconds > MAX_TURN_CREDENTIAL_TTL_SECONDS) {
    return { valid: false, reasonKo: "잔여 TTL이 최대 600초를 초과해 거부되었습니다." };
  }

  const suppliedGrantMac = hexToBytes(grant.grantMacHex);
  if (!suppliedGrantMac || suppliedGrantMac.byteLength !== 32) {
    return { valid: false, reasonKo: "TURN grant 무결성 MAC 형식이 유효하지 않습니다." };
  }
  const expectedGrantMacHex = await computeTurnGrantMacHex(sharedSecretBytes, {
    username: grant.username,
    credential: grant.credential,
    algorithm: grant.algorithm,
    ttlSeconds: grant.ttlSeconds,
    issuedAtEpochSeconds: grant.issuedAtEpochSeconds,
    expiresAtEpochSeconds: grant.expiresAtEpochSeconds,
    urls: grant.urls,
    transportPolicy: grant.transportPolicy,
  });
  const expectedGrantMac = hexToBytes(expectedGrantMacHex);
  if (!expectedGrantMac || !constantTimeEqualBytes(suppliedGrantMac, expectedGrantMac)) {
    return { valid: false, reasonKo: "TURN grant 메타데이터(URL/만료시각) 서명이 일치하지 않습니다." };
  }

  const suppliedMac = base64ToBytes(grant.credential);
  if (!suppliedMac) return { valid: false, reasonKo: "TURN credential Base64 디코딩에 실패했습니다." };
  const expectedMac = await hmacDigest(
    sharedSecretBytes,
    encodeUtf8Bytes(grant.username),
    grant.algorithm,
  );
  if (!constantTimeEqualBytes(suppliedMac, expectedMac)) {
    return { valid: false, reasonKo: "TURN HMAC 서명이 일치하지 않습니다." };
  }
  return { valid: true, reasonKo: null };
}
