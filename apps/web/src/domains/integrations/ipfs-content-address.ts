/**
 * IPFS 콘텐츠 주소(CID) 도구 — 제로 의존성 Web Crypto · Base32/Base58 구현.
 *
 * 채택 경위:
 * - js-ipfs는 저장소가 archived되고 README에 "DEPRECATED: superseded by
 *   Helia, 보안 수정이 제공되지 않는다"고 명시돼 있어 어떤 경우에도 넣지 않는다.
 * - 후계 Helia 생태계의 @helia/verified-fetch도 전이 의존성 보안 권고(node-forge,
 *   braces)가 해소되지 않아 제외했다.
 * - 이후 단일 호출처만 쓰던 `multiformats` 패키지도 제거하고, 실제로 닫히는 범위 —
 *   Web Crypto `SHA-256`과 RFC 4648 Base32/Base58btc를 이용한 CIDv1(raw 0x55) 생성·검증,
 *   CIDv0/CIDv1 파싱, 공개 게이트웨이 검증 fetch — 만 직접 구현해 의존성을 줄였다.
 *
 * 정직한 경계:
 * - 여기서 만드는 CID는 raw 코덱(0x55) 단일 블록 주소다. 바이트열 자체가
 *   블록이라 해시 검증이 곧 콘텐츠 검증이다. 큰 파일을 UnixFS로 쪼갠
 *   dag-pb CID와는 주소가 다르다 — 같은 파일이라도 두 주소는 호환되지 않는다.
 * - 가져오기는 공개 게이트웨이를 경유하고, 내려받은 바이트를 CID 해시와
 *   직접 대조해 검증한다. 게이트웨이가 거짓 데이터를 주면 검증에서 걸러진다.
 * - 브라우저에서 네트워크에 콘텐츠를 "제공(provide)"하는 기능은 없다.
 *   CID는 무결성 주소·공유 링크로 쓰고, 실제 바이트 배포는 게이트웨이와
 *   기존 서버 표면이 맡는다.
 */

export const IPFS_RAW_CODEC_CODE = 0x55;
export const IPFS_DAG_PB_CODEC_CODE = 0x70;
export const IPFS_SHA2_256_CODE = 0x12;

const BASE32_LOWER_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const BASE58_BTC_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const SHA2_256_DIGEST_LENGTH = 32;
const MAX_CID_TEXT_LENGTH = 4096;
const MAX_CID_INPUT_LENGTH = 8192;
const CID_V0_BYTE_LENGTH = 34; // [0x12, 0x20, ...32 bytes]

const BASE32_DECODE_TABLE = new Int8Array(128).fill(-1);
for (let i = 0; i < BASE32_LOWER_ALPHABET.length; i += 1) {
  BASE32_DECODE_TABLE[BASE32_LOWER_ALPHABET.charCodeAt(i)] = i;
}

const BASE58_DECODE_TABLE = new Int8Array(128).fill(-1);
for (let i = 0; i < BASE58_BTC_ALPHABET.length; i += 1) {
  BASE58_DECODE_TABLE[BASE58_BTC_ALPHABET.charCodeAt(i)] = i;
}

function encodeBase32Lower(bytes: Uint8Array): string {
  let out = "";
  let bits = 0;
  let value = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i]!;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_LOWER_ALPHABET[(value >>> (bits - 5)) & 31]!;
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_LOWER_ALPHABET[(value << (5 - bits)) & 31]!;
  }
  return out;
}

function decodeBase32Lower(input: string): Uint8Array | null {
  if (!input) return null;
  const rem = input.length % 8;
  // RFC 4648 unpadded base32 길이는 mod 8 기준 0, 2, 4, 5, 7만 유효하다.
  if (rem === 1 || rem === 3 || rem === 6) return null;
  const out = new Uint8Array(Math.floor((input.length * 5) / 8));
  let bits = 0;
  let value = 0;
  let offset = 0;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 128) return null;
    const digit = BASE32_DECODE_TABLE[code]!;
    if (digit === -1) return null;
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      out[offset] = (value >>> (bits - 8)) & 0xff;
      offset += 1;
      bits -= 8;
    }
  }
  // 남은 패딩 비트는 모두 0이어야 정규 인코딩이다.
  if (bits > 0 && (value & ((1 << bits) - 1)) !== 0) return null;
  return out;
}

function decodeBase58Btc(input: string): Uint8Array | null {
  if (!input) return null;
  let leadingZeros = 0;
  while (leadingZeros < input.length && input[leadingZeros] === "1") {
    leadingZeros += 1;
  }
  const bytes: number[] = [];
  for (let i = leadingZeros; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 128) return null;
    const digit = BASE58_DECODE_TABLE[code]!;
    if (digit === -1) return null;
    let carry = digit;
    for (let j = bytes.length - 1; j >= 0; j -= 1) {
      carry += bytes[j]! * 58;
      bytes[j] = carry & 0xff;
      carry >>>= 8;
    }
    while (carry > 0) {
      bytes.unshift(carry & 0xff);
      carry >>>= 8;
    }
  }
  const out = new Uint8Array(leadingZeros + bytes.length);
  out.set(bytes, leadingZeros);
  return out;
}

function readUnsignedVarint(
  bytes: Uint8Array,
  startOffset: number,
): { value: number; nextOffset: number } | null {
  let value = 0;
  let shift = 0;
  let offset = startOffset;
  while (offset < bytes.length) {
    const byte = bytes[offset]!;
    offset += 1;
    // JS 안전 정수(53비트)를 넘기지 않도록 9바이트 이상 및 53비트 초과 거절
    if (shift > 49 || (shift === 49 && byte > 0x0f)) return null;
    const chunk = byte & 0x7f;
    // 마지막 바이트가 0인 비정규 varint(예: 0x80 0x00)를 거절한다.
    if ((byte & 0x80) === 0 && offset - startOffset > 1 && chunk === 0) return null;
    value += chunk * 2 ** shift;
    if ((byte & 0x80) === 0) {
      return { value, nextOffset: offset };
    }
    shift += 7;
  }
  return null;
}

async function sha256Digest(bytes: Uint8Array): Promise<Uint8Array> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("이 환경에서는 Web Crypto SHA-256을 사용할 수 없어요.");
  }
  // SharedArrayBuffer 등 비표준 뷰를 피하려고 ArrayBuffer 기반 복사본을 넘긴다.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Uint8Array(await subtle.digest("SHA-256", copy));
}

export const DEFAULT_IPFS_GATEWAYS: readonly string[] = [
  "https://ipfs.io",
  "https://dweb.link",
];

/**
 * 검증 가져오기가 브라우저 fetch로 접속하는 게이트웨이 목록 (링크용과 별개).
 * 운영 CSP(config/http-response-headers.json)의 connect-src에 없으면 브라우저가 연결을 막으므로,
 * 화면 안내(IpfsContentAddressPanel)와 CSP 설정이 어긋나지 않는지 테스트가 이 목록을 대조한다.
 */
export const VERIFIED_FETCH_GATEWAYS: readonly string[] = [
  "https://trustless-gateway.link",
  ...DEFAULT_IPFS_GATEWAYS,
];

export interface ParsedContentCid {
  /** 정규화된 CID 문자열 (ipfs:// 접두사 제거) */
  cid: string;
  version: 0 | 1;
  /** 멀티코덱 코드 (raw=0x55, dag-pb=0x70 등) */
  codecCode: number;
  codecName: "raw" | "dag-pb" | "unknown";
  /** 멀티해시 코드 (sha2-256=0x12) */
  hashCode: number;
  hashName: "sha2-256" | "identity" | "unknown";
}

/** "ipfs://<cid>", 앞뒤 공백, 게이트웨이 URL 형태까지 받아 CID 문자열만 뽑는다. */
export function extractCidText(input: string): string | null {
  if (input.length > MAX_CID_INPUT_LENGTH) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const withoutScheme = trimmed.replace(/^ipfs:\/\//iu, "");
  const gatewayMatch = /^https?:\/\/[^/]+\/ipfs\/([^/?#]+)/u.exec(withoutScheme);
  if (gatewayMatch?.[1]) {
    try {
      const cid = decodeURIComponent(gatewayMatch[1]);
      return cid.length <= MAX_CID_TEXT_LENGTH ? cid : null;
    } catch {
      return null;
    }
  }
  const bare = withoutScheme.split(/[/?#]/u)[0] ?? "";
  return bare && bare.length <= MAX_CID_TEXT_LENGTH ? bare : null;
}

interface ParsedContentCidWithDigest extends ParsedContentCid {
  digest: Uint8Array;
}

function parseCidInternal(input: string): ParsedContentCidWithDigest | null {
  const text = extractCidText(input);
  if (!text) return null;

  // CIDv0 (Base58btc "Qm...", 고정 34바이트: [0x12, 0x20, ...32바이트 해시])
  if (text.length === 46 && text.startsWith("Qm")) {
    const raw = decodeBase58Btc(text);
    if (
      !raw
      || raw.length !== CID_V0_BYTE_LENGTH
      || raw[0] !== IPFS_SHA2_256_CODE
      || raw[1] !== SHA2_256_DIGEST_LENGTH
    ) {
      return null;
    }
    return {
      cid: text,
      version: 0,
      codecCode: IPFS_DAG_PB_CODEC_CODE,
      codecName: "dag-pb",
      hashCode: IPFS_SHA2_256_CODE,
      hashName: "sha2-256",
      digest: raw.slice(2),
    };
  }

  // CIDv1: Base32('b'/'B') 또는 Base58btc('z') 멀티베이스를 같은 정본으로 정규화한다.
  const prefix = text[0];
  if (prefix !== "b" && prefix !== "B" && prefix !== "z") return null;
  const body = text.slice(1);
  if (
    (prefix === "b" && body !== body.toLowerCase())
    || (prefix === "B" && body !== body.toUpperCase())
  ) {
    return null;
  }
  const decoded = prefix === "z" ? decodeBase58Btc(body) : decodeBase32Lower(body.toLowerCase());
  if (!decoded || decoded.length < 4) return null;

  const version = readUnsignedVarint(decoded, 0);
  if (!version || version.value !== 1) return null;
  const codec = readUnsignedVarint(decoded, version.nextOffset);
  if (!codec) return null;
  const hashCode = readUnsignedVarint(decoded, codec.nextOffset);
  if (!hashCode) return null;
  const digestLength = readUnsignedVarint(decoded, hashCode.nextOffset);
  if (!digestLength) return null;
  if (digestLength.nextOffset + digestLength.value !== decoded.length) return null;

  return {
    cid: `b${encodeBase32Lower(decoded)}`,
    version: 1,
    codecCode: codec.value,
    codecName: codec.value === IPFS_RAW_CODEC_CODE
      ? "raw"
      : codec.value === IPFS_DAG_PB_CODEC_CODE
        ? "dag-pb"
        : "unknown",
    hashCode: hashCode.value,
    hashName: hashCode.value === IPFS_SHA2_256_CODE
      ? "sha2-256"
      : hashCode.value === 0
        ? "identity"
        : "unknown",
    digest: decoded.slice(digestLength.nextOffset),
  };
}

/** CID 문자열·ipfs:// URI·게이트웨이 URL을 파싱한다. 형식이 깨졌으면 null. */
export function parseContentCid(input: string): ParsedContentCid | null {
  const parsed = parseCidInternal(input);
  if (!parsed) return null;
  return {
    cid: parsed.cid,
    version: parsed.version,
    codecCode: parsed.codecCode,
    codecName: parsed.codecName,
    hashCode: parsed.hashCode,
    hashName: parsed.hashName,
  };
}

/**
 * 바이트열의 raw CID를 만든다. 같은 바이트는 언제 어디서든 같은 CID가 된다 —
 * 서버 위치가 아니라 내용 자체가 주소다.
 */
export async function computeContentCid(bytes: Uint8Array): Promise<string> {
  const digest = await sha256Digest(bytes);
  const cidBytes = new Uint8Array(4 + digest.length);
  cidBytes[0] = 0x01;
  cidBytes[1] = IPFS_RAW_CODEC_CODE;
  cidBytes[2] = IPFS_SHA2_256_CODE;
  cidBytes[3] = digest.length;
  cidBytes.set(digest, 4);
  return `b${encodeBase32Lower(cidBytes)}`;
}

export type ContentCidVerification =
  | "match"
  | "mismatch"
  | "invalid-cid"
  | "unsupported-hash"
  | "unsupported-codec";

/**
 * 바이트열이 주어진 CID의 내용과 같은지 검증한다.
 * raw + sha2-256 조합에서만 바이트 단위 판정이 가능하다. dag-pb는 직렬화된
 * UnixFS 블록이 해시 대상이라 임의 파일 바이트와 직접 대조할 수 없어
 * "unsupported-codec"으로 정직하게 구분한다(파일 검증은 UnixFS 재조립 필요).
 */
export async function verifyContentBytes(
  bytes: Uint8Array,
  cidInput: string,
): Promise<ContentCidVerification> {
  const parsed = parseCidInternal(cidInput);
  if (!parsed) return "invalid-cid";
  if (parsed.hashName !== "sha2-256") return "unsupported-hash";
  if (parsed.codecName !== "raw") return "unsupported-codec";
  const digest = await sha256Digest(bytes);
  const expected = parsed.digest;
  if (expected.length !== digest.length) return "mismatch";
  for (let i = 0; i < expected.length; i += 1) {
    if (expected[i] !== digest[i]) return "mismatch";
  }
  return "match";
}

/** ipfs:// URI를 만든다. 파싱할 수 없는 입력이면 null. */
export function toIpfsUri(cidInput: string): string | null {
  const parsed = parseContentCid(cidInput);
  return parsed ? `ipfs://${parsed.cid}` : null;
}

/** 공개 게이트웨이에서 바로 열 수 있는 HTTPS 링크를 만든다(내보내기·공유용). */
export function toIpfsGatewayUrl(
  cidInput: string,
  gateway: string = DEFAULT_IPFS_GATEWAYS[0],
): string | null {
  const parsed = parseContentCid(cidInput);
  if (!parsed) return null;
  return `${gateway.replace(/\/+$/u, "")}/ipfs/${parsed.cid}`;
}

/** 공개 게이트웨이에서 검증 가져오기를 시도할 때 네트워크 타임아웃 상한. */
const VERIFIED_FETCH_TIMEOUT_MS = 15_000;

let verifiedFetchPromise: Promise<((url: string) => Promise<Response>) | null> | null = null;

async function loadVerifiedFetch(): Promise<((url: string) => Promise<Response>) | null> {
  verifiedFetchPromise ??= (async () => {
    const baseFetch: typeof fetch | undefined =
      typeof fetch === "function" ? fetch.bind(globalThis) : undefined;
    if (!baseFetch) return null;
    return async (url: string) => {
      const cid = url.replace(/^ipfs:\/\//iu, "").split(/[/?#]/u)[0] ?? "";
      let lastError: unknown = null;
      for (const gateway of VERIFIED_FETCH_GATEWAYS) {
        const target = `${gateway.replace(/\/+$/u, "")}/ipfs/${encodeURIComponent(cid)}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), VERIFIED_FETCH_TIMEOUT_MS);
        try {
          const response = await baseFetch(target, { signal: controller.signal });
          if (!response.ok) {
            lastError = new Error(`게이트웨이 응답 ${response.status}`);
            continue;
          }
          const bytes = new Uint8Array(await response.arrayBuffer());
          const verdict = await verifyContentBytes(bytes, cid);
          if (verdict !== "match") {
            throw new Error(`게이트웨이가 돌려준 내용이 CID와 일치하지 않아요 (${verdict}).`);
          }
          return new Response(bytes.slice().buffer, {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          });
        } catch (cause) {
          if (cause instanceof Error && cause.message.includes("CID와 일치하지")) throw cause;
          lastError = cause;
        } finally {
          clearTimeout(timer);
        }
      }
      throw lastError instanceof Error ? lastError : new Error("게이트웨이에서 콘텐츠를 가져오지 못했어요.");
    };
  })();
  return verifiedFetchPromise;
}

/**
 * CID로 콘텐츠를 가져오되, 게이트웨이가 돌려준 바이트 해시를 CID와 대조해
 * 검증한다. 검증에 실패하면 응답이 오지 않고 던져진다 —
 * 호출자는 실패를 그대로 사용자에게 보여주면 된다.
 * `fetchImpl`은 테스트 주입용이다.
 */
export async function fetchVerifiedContent(
  cidInput: string,
  fetchImpl?: (url: string) => Promise<Response>,
): Promise<Response> {
  const uri = toIpfsUri(cidInput);
  if (!uri) throw new Error("CID 형식이 올바르지 않아요.");
  const fetcher = fetchImpl ?? (await loadVerifiedFetch());
  if (!fetcher) throw new Error("검증 가져오기를 초기화하지 못했어요.");
  return fetcher(uri);
}

/** 테스트 전용: 캐시된 검증 가져오기를 비운다. */
export function resetIpfsForTests(): void {
  verifiedFetchPromise = null;
}
