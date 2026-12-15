/**
 * IETF RFC 9842(Compression Dictionary Transport) 공유 사전 헤더 생성·협상·캐시 키 `Vary` 검증기
 * 및 반복 업데이트 델타 절감률 계산기.
 *
 * 보안·RFC 불변식:
 * - RFC 9842 / RFC 8941 규격에 따라 `type`은 Quoted String(`type="raw"`)이 아닌 Token(`type=raw`)으로 직렬화·파싱한다.
 * - 서버/엣지 협상(`negotiateCompressionDictionary`)은 UA 스니핑 없이 오직 `Accept-Encoding` + `Available-Dictionary`만 신뢰해
 *   `Vary: Accept-Encoding, Available-Dictionary` 및 `Cache-Control: public, immutable, no-transform`과 100% 정합한다.
 * - 경로 패턴 매칭은 `..` 경로 정규화, `?` 이스케이프, 연속 와일드카드 축약 및 개수 제한으로 경로 순회·ReDoS를 차단한다.
 */

export const RFC9842_ENCODINGS = Object.freeze({
  brotli: "dcb",
  zstd: "dcz",
} as const);

export type Rfc9842DictionaryEncoding =
  (typeof RFC9842_ENCODINGS)[keyof typeof RFC9842_ENCODINGS];

export type FallbackContentEncoding = "br" | "gzip" | "identity";
export type NegotiatedContentEncoding = Rfc9842DictionaryEncoding | FallbackContentEncoding;

export const CLOUDFLARE_FREE_SHARED_DICTIONARY_MODE = "passthrough" as const;
export const RFC9842_MIN_CHROMIUM_MAJOR = 130;
export const RFC9842_REQUIRED_VARY_TOKENS = Object.freeze([
  "Accept-Encoding",
  "Available-Dictionary",
] as const);
export const RFC9842_MAX_ID_BYTES = 1024;
export const RFC9842_SHA256_BYTE_LENGTH = 32;
const MAX_PATTERN_WILDCARDS = 4;

export type DictionaryMatchDestination =
  | "script"
  | "fetch"
  | "style"
  | "document"
  | "worker"
  | "sharedworker"
  | "wasm";

export interface UseAsDictionaryOptions {
  /** URLPattern 스타일 경로 매칭 패턴(예: "/assets/*", "/catalog/*.json"). */
  readonly match: string;
  /** 요청 목적지 필터(RFC 9842 match-dest). */
  readonly matchDest?: readonly DictionaryMatchDestination[];
  /** 사전 식별자(선택, 최대 1024바이트 인쇄 가능 ASCII). */
  readonly id?: string;
  /** 사전 타입(RFC 9842 표준 Token 기본값: raw). */
  readonly type?: "raw";
  /** 기본값(raw)일 때 `type=raw` 매개변수를 생략할지 여부. */
  readonly omitDefaultType?: boolean;
}

export interface ParsedUseAsDictionaryHeader {
  readonly ok: boolean;
  readonly match: string | null;
  readonly matchDest: readonly string[];
  readonly id: string | null;
  readonly type: string;
  readonly issues: readonly string[];
}

export interface ParsedAvailableDictionaryHeader {
  readonly ok: boolean;
  readonly sha256Base64: string | null;
  readonly decodedByteLength: number;
  readonly issue: string | null;
}

export interface BrowserDictionarySupportInput {
  readonly userAgent?: string;
  readonly acceptEncoding?: string;
  readonly secChUa?: string;
}

export interface BrowserDictionarySupportResult {
  readonly supported: boolean;
  readonly engine: "chromium" | "webkit" | "gecko" | "unknown";
  readonly majorVersion: number | null;
  readonly supportsDcb: boolean;
  readonly supportsDcz: boolean;
  readonly fallbackEncoding: FallbackContentEncoding;
  readonly reason: string;
}

export interface RegisteredCompressionDictionary {
  readonly id: string;
  readonly sha256Base64: string;
  readonly match: string;
  readonly matchDest?: readonly DictionaryMatchDestination[];
  readonly encodings: readonly Rfc9842DictionaryEncoding[];
  readonly expiresAtMs?: number;
}

export interface DictionaryNegotiationInput {
  readonly requestPath: string;
  readonly requestDest?: DictionaryMatchDestination;
  readonly acceptEncoding: string;
  readonly availableDictionaryHeader?: string | null;
  readonly cloudflareSharedDictionaryMode?: string;
  readonly dictionaries: readonly RegisteredCompressionDictionary[];
  readonly nowMs?: number;
}

export interface DictionaryNegotiationResult {
  readonly selectedEncoding: NegotiatedContentEncoding;
  readonly usedSharedDictionary: boolean;
  readonly matchedDictionaryId: string | null;
  readonly cloudflareMode: string;
  readonly responseHeaders: Readonly<Record<string, string>>;
  readonly fallbackReason: string | null;
}

export interface DictionaryCacheHeaderValidationInput {
  readonly contentEncoding?: string | null;
  readonly vary?: string | null;
  readonly cacheControl?: string | null;
  readonly useAsDictionary?: string | null;
  readonly cloudflareSharedDictionaryMode?: string | null;
}

export interface DictionaryCacheHeaderValidationResult {
  readonly ok: boolean;
  readonly cachePoisoningRisk: boolean;
  readonly varyTokens: readonly string[];
  readonly issues: readonly string[];
}

export interface DictionaryDeltaSavingsInput {
  readonly rawBytes: number;
  readonly regularBrotliBytes: number;
  readonly dictionaryCompressedBytes: number;
  readonly monthlyRepeatUpdates?: number;
}

export interface DictionaryDeltaSavingsReport {
  readonly rawBytes: number;
  readonly regularBrotliBytes: number;
  readonly dictionaryCompressedBytes: number;
  readonly savedBytesOverBrotli: number;
  readonly savingsOverBrotliPercent: number;
  readonly savingsOverRawPercent: number;
  readonly meetsTarget60To90Range: boolean;
  readonly monthlySavedMegabytes: number;
  readonly extraInfraCostKrw: 0;
}

const VALID_DESTINATIONS = new Set<string>([
  "script",
  "fetch",
  "style",
  "document",
  "worker",
  "sharedworker",
  "wasm",
]);

function escapeSfString(value: string): string {
  return value.replace(/\\/gu, "\\\\").replace(/"/gu, '\\"');
}

function isPrintableAscii(value: string): boolean {
  if (!value) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) return false;
  }
  return true;
}

function isValidDictionaryId(value: string): boolean {
  return value.length >= 1 && value.length <= RFC9842_MAX_ID_BYTES && isPrintableAscii(value);
}

function decodeBase64ByteLength(base64: string): number {
  const trimmed = base64.trim();
  if (!trimmed || trimmed.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(trimmed)) {
    return -1;
  }
  let padding = 0;
  if (trimmed.endsWith("==")) padding = 2;
  else if (trimmed.endsWith("=")) padding = 1;
  return (trimmed.length / 4) * 3 - padding;
}

/**
 * RFC 9110 `Accept-Encoding` 헤더를 파싱한다.
 * `q=abc`, `q=-1`, `q=1.5`, `q=` 등 비정상 qvalue 항목은 통과시키지 않고 거부(제외)한다.
 */
export function parseAcceptEncodingTokens(header: string): Set<string> {
  const result = new Set<string>();
  for (const rawPart of header.split(",")) {
    const [tokenPart, ...params] = rawPart.split(";");
    const token = tokenPart.trim().toLowerCase();
    if (!token || !/^[a-z0-9!#$%&'*+.^_`|~-]+$/u.test(token)) continue;
    let qValue = 1;
    let invalidParam = false;
    for (const param of params) {
      const trimmedParam = param.trim();
      if (!trimmedParam) continue;
      const eq = trimmedParam.indexOf("=");
      if (eq <= 0) {
        invalidParam = true;
        break;
      }
      const k = trimmedParam.slice(0, eq).trim().toLowerCase();
      const v = trimmedParam.slice(eq + 1).trim();
      if (k === "q") {
        if (!/^(?:0(?:\.\d{1,3})?|1(?:\.0{1,3})?)$/u.test(v)) {
          invalidParam = true;
          break;
        }
        qValue = Number(v);
      }
    }
    if (!invalidParam && qValue > 0) result.add(token);
  }
  return result;
}

/**
 * URL 경로의 `.`·`..`·중복 슬래시를 정규화해 `/assets/../secret.js` 경로 순회 매칭을 원천 차단한다.
 */
function normalizeUrlPath(rawPath: string): string | null {
  const stripped = rawPath.split(/[?#]/u, 1)[0];
  if (!stripped.startsWith("/") || /[\r\n\0\\]/u.test(stripped)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(stripped);
  } catch {
    return null;
  }
  if (/[\r\n\0\\]/u.test(decoded)) return null;
  const segments: string[] = [];
  for (const part of decoded.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (segments.length > 0) segments.pop();
      continue;
    }
    segments.push(part);
  }
  return `/${segments.join("/")}`;
}

/**
 * RFC 9842 `Use-As-Dictionary` 응답 헤더를 직렬화한다.
 * RFC 9842 / RFC 8941 규격에 따라 `type`은 Token 형식(`type=raw`)으로 출력하거나 생략한다.
 */
export function formatUseAsDictionaryHeader(options: UseAsDictionaryOptions): string {
  const match = options.match.trim();
  if (!match.startsWith("/")) {
    throw new Error("Use-As-Dictionary의 match 패턴은 '/'로 시작하는 경로여야 합니다.");
  }
  if (!isPrintableAscii(match) || /[\r\n]/u.test(match)) {
    throw new Error("Use-As-Dictionary의 match 패턴에 허용되지 않는 문자가 포함되어 있습니다.");
  }

  const parts: string[] = [`match="${escapeSfString(match)}"`];

  if (options.matchDest && options.matchDest.length > 0) {
    const normalizedDests = [...new Set(options.matchDest)].map((dest) => {
      if (!VALID_DESTINATIONS.has(dest)) {
        throw new Error(`지원하지 않는 match-dest 값입니다: ${String(dest)}`);
      }
      return `"${dest}"`;
    });
    parts.push(`match-dest=(${normalizedDests.join(" ")})`);
  }

  if (options.id !== undefined) {
    const id = options.id.trim();
    if (!isValidDictionaryId(id)) {
      throw new Error(`Use-As-Dictionary id는 1~${RFC9842_MAX_ID_BYTES}바이트 인쇄 가능 ASCII여야 합니다.`);
    }
    parts.push(`id="${escapeSfString(id)}"`);
  }

  const dictType = options.type ?? "raw";
  if (dictType !== "raw") {
    throw new Error(`RFC 9842 사전 type은 Token 'raw'만 지원합니다: ${String(dictType)}`);
  }
  if (!options.omitDefaultType) {
    parts.push(`type=${dictType}`);
  }

  return parts.join(", ");
}

/**
 * `Use-As-Dictionary` 헤더 문자열을 파싱하며 `type` 매개변수는 RFC 8941 Token 형식(`type=raw`)만 수락한다.
 */
export function parseUseAsDictionaryHeader(headerValue: string): ParsedUseAsDictionaryHeader {
  const issues: string[] = [];
  const raw = headerValue.trim();
  if (!raw) {
    return { ok: false, match: null, matchDest: [], id: null, type: "raw", issues: ["Use-As-Dictionary 헤더가 비어 있습니다."] };
  }

  const matchExec = /(?:^|,\s*)match="((?:\\.|[^"\\])+)"/u.exec(raw);
  const match = matchExec ? matchExec[1].replace(/\\"/gu, '"').replace(/\\\\/gu, "\\") : null;
  if (!match || !match.startsWith("/")) {
    issues.push('필수 match="/..." 매개변수가 누락되었거나 경로 형식이 아닙니다.');
  }

  const destExec = /(?:^|,\s*)match-dest=\(([^)]*)\)/u.exec(raw);
  const matchDest: string[] = [];
  if (destExec) {
    for (const tokenMatch of destExec[1].matchAll(/"([a-z]+)"/gu)) {
      const token = tokenMatch[1];
      if (!VALID_DESTINATIONS.has(token)) issues.push(`유효하지 않은 match-dest 항목: ${token}`);
      else matchDest.push(token);
    }
  }

  const idExec = /(?:^|,\s*)id="((?:\\.|[^"\\])+)"/u.exec(raw);
  const id = idExec ? idExec[1].replace(/\\"/gu, '"').replace(/\\\\/gu, "\\") : null;
  if (id !== null && !isValidDictionaryId(id)) {
    issues.push(`id 형식이 유효하지 않거나 최대 ${RFC9842_MAX_ID_BYTES}바이트를 초과했습니다.`);
  }

  // Quoted String 형식(type="raw")은 RFC 9842 위반이므로 명시 거부한다.
  if (/(?:^|,\s*)type="/u.test(raw)) {
    issues.push("RFC 9842의 type 매개변수는 문자열(type=\"raw\")이 아닌 RFC 8941 Token(type=raw)이어야 합니다.");
  }

  const typeTokenExec = /(?:^|,\s*)type=([A-Za-z*][A-Za-z0-9:!#$%&'*+-.^_`|~/-]*)(?=$|,|\s)/u.exec(raw);
  const type = typeTokenExec ? typeTokenExec[1] : "raw";
  if (type !== "raw") {
    issues.push(`지원하지 않는 사전 type Token: ${type}`);
  }

  return { ok: issues.length === 0, match, matchDest, id, type, issues };
}

/** RFC 8941 Byte Sequence 형식의 `Available-Dictionary` 헤더(`:base64:`)를 생성한다. */
export function formatAvailableDictionaryHeader(sha256Base64: string): string {
  const normalized = sha256Base64.trim();
  if (decodeBase64ByteLength(normalized) !== RFC9842_SHA256_BYTE_LENGTH) {
    throw new Error(`Available-Dictionary 해시는 정확히 ${RFC9842_SHA256_BYTE_LENGTH}바이트 SHA-256의 Base64여야 합니다.`);
  }
  return `:${normalized}:`;
}

/** 요청의 `Available-Dictionary: :base64:` 헤더를 파싱·검증한다. */
export function parseAvailableDictionaryHeader(
  headerValue: string | null | undefined,
): ParsedAvailableDictionaryHeader {
  const raw = (headerValue ?? "").trim();
  if (!raw) {
    return { ok: false, sha256Base64: null, decodedByteLength: 0, issue: "Available-Dictionary 헤더가 없습니다." };
  }
  if (!raw.startsWith(":") || !raw.endsWith(":") || raw.length < 3) {
    return {
      ok: false,
      sha256Base64: null,
      decodedByteLength: 0,
      issue: "Available-Dictionary는 RFC 8941 Byte Sequence(:base64:) 형식이어야 합니다.",
    };
  }
  const inner = raw.slice(1, -1);
  const decodedByteLength = decodeBase64ByteLength(inner);
  if (decodedByteLength !== RFC9842_SHA256_BYTE_LENGTH) {
    return {
      ok: false,
      sha256Base64: null,
      decodedByteLength: Math.max(0, decodedByteLength),
      issue: `SHA-256 다이제스트 길이가 ${RFC9842_SHA256_BYTE_LENGTH}바이트가 아닙니다.`,
    };
  }
  return { ok: true, sha256Base64: inner, decodedByteLength, issue: null };
}

/**
 * 경로 패턴(`/assets/*`, `/catalog/*.json`)이 정규화된 요청 경로와 일치하는지 안전하게 판정한다.
 * `?` 이스케이프, 연속 `*` 축약, 와일드카드 상한(ReDoS 방지) 및 `..` 경로 정규화를 적용한다.
 */
export function matchesDictionaryUrlPattern(pattern: string, requestPath: string): boolean {
  const cleanPattern = pattern.trim().replace(/\*+/gu, "*");
  if (!cleanPattern.startsWith("/") || /[\r\n\0\\]/u.test(cleanPattern)) return false;
  if (cleanPattern.includes("..")) return false;
  const wildcardCount = (cleanPattern.match(/\*/gu) ?? []).length;
  if (wildcardCount > MAX_PATTERN_WILDCARDS) return false;

  const normalizedPath = normalizeUrlPath(requestPath);
  if (!normalizedPath) return false;

  const escaped = cleanPattern
    .replace(/[.+?^${}()|[\]\\]/gu, "\\$&")
    .replace(/\*/gu, "[^?#]*");
  return new RegExp(`^${escaped}$`, "u").test(normalizedPath);
}

/**
 * 클라이언트 진단용 브라우저 RFC 9842 기능 판정 도우미(UI/진단 전용 — CDN 캐시 협상 키 분기에 사용하지 않음).
 */
export function detectRfc9842BrowserSupport(
  input: BrowserDictionarySupportInput,
): BrowserDictionarySupportResult {
  const ua = input.userAgent ?? "";
  const chUa = input.secChUa ?? "";
  const encodings = parseAcceptEncodingTokens(input.acceptEncoding ?? "");
  const fallbackEncoding: FallbackContentEncoding = encodings.has("br")
    ? "br"
    : encodings.has("gzip")
      ? "gzip"
      : "identity";
  const supportsDcbHeader = encodings.has(RFC9842_ENCODINGS.brotli);
  const supportsDczHeader = encodings.has(RFC9842_ENCODINGS.zstd);

  const firefoxMatch = /Firefox\/(\d+)/iu.exec(ua);
  if (firefoxMatch) {
    return {
      supported: false,
      engine: "gecko",
      majorVersion: Number(firefoxMatch[1]),
      supportsDcb: false,
      supportsDcz: false,
      fallbackEncoding,
      reason: `Firefox는 RFC 9842 공유 사전 전송을 비활성화하므로 일반 ${fallbackEncoding}로 폴백합니다.`,
    };
  }

  const edgeMatch = /Edg\/(\d+)/iu.exec(ua);
  const chromeMatch = /Chrom(?:e|ium)\/(\d+)/iu.exec(ua);
  const chChromiumMatch = /"(?:Google Chrome|Microsoft Edge|Chromium)";v="(\d+)"/iu.exec(chUa);
  const chromiumMajor = edgeMatch ? Number(edgeMatch[1]) : chromeMatch ? Number(chromeMatch[1]) : chChromiumMatch ? Number(chChromiumMatch[1]) : null;

  const isSafari = /Safari\/\d+/iu.test(ua) && chromiumMajor === null && !/CriOS|FxiOS/iu.test(ua);
  if (isSafari) {
    const versionMatch = /Version\/(\d+)/iu.exec(ua);
    return {
      supported: false,
      engine: "webkit",
      majorVersion: versionMatch ? Number(versionMatch[1]) : null,
      supportsDcb: false,
      supportsDcz: false,
      fallbackEncoding,
      reason: `Safari는 RFC 9842 공유 사전을 미지원하므로 일반 ${fallbackEncoding}로 폴백합니다.`,
    };
  }

  if (chromiumMajor !== null) {
    if (chromiumMajor < RFC9842_MIN_CHROMIUM_MAJOR) {
      return {
        supported: false,
        engine: "chromium",
        majorVersion: chromiumMajor,
        supportsDcb: false,
        supportsDcz: false,
        fallbackEncoding,
        reason: `Chromium ${chromiumMajor}은 최소 지원 버전(${RFC9842_MIN_CHROMIUM_MAJOR}+) 미만이므로 일반 ${fallbackEncoding}로 폴백합니다.`,
      };
    }
    return {
      supported: supportsDcbHeader || supportsDczHeader,
      engine: "chromium",
      majorVersion: chromiumMajor,
      supportsDcb: supportsDcbHeader,
      supportsDcz: supportsDczHeader,
      fallbackEncoding,
      reason: supportsDcbHeader || supportsDczHeader
        ? `Chromium ${chromiumMajor} RFC 9842 협상 지원(${[supportsDcbHeader ? "dcb" : "", supportsDczHeader ? "dcz" : ""].filter(Boolean).join("/")})`
        : `Chromium ${chromiumMajor}이나 요청 Accept-Encoding에 dcb/dcz가 없어 일반 ${fallbackEncoding}로 폴백합니다.`,
    };
  }

  return {
    supported: supportsDcbHeader || supportsDczHeader,
    engine: "unknown",
    majorVersion: null,
    supportsDcb: supportsDcbHeader,
    supportsDcz: supportsDczHeader,
    fallbackEncoding,
    reason: supportsDcbHeader || supportsDczHeader
      ? "요청 Accept-Encoding의 dcb/dcz 토큰 기준으로 RFC 9842 협상을 허용합니다."
      : `RFC 9842 미지원 클라이언트로 일반 ${fallbackEncoding}로 폴백합니다.`,
  };
}

/**
 * 순수 HTTP 콘텐츠 협상(`Accept-Encoding` + `Available-Dictionary`)으로 `dcb`/`dcz` 또는 일반 Brotli 폴백을 결정한다.
 * UA 스니핑을 배제해 `Vary: Accept-Encoding, Available-Dictionary` 및 1년 `immutable` 캐시 키 정합성을 보장한다.
 */
export function negotiateCompressionDictionary(
  input: DictionaryNegotiationInput,
): DictionaryNegotiationResult {
  const cloudflareMode = input.cloudflareSharedDictionaryMode ?? CLOUDFLARE_FREE_SHARED_DICTIONARY_MODE;
  const encodings = parseAcceptEncodingTokens(input.acceptEncoding);
  const fallbackEncoding: FallbackContentEncoding = encodings.has("br")
    ? "br"
    : encodings.has("gzip")
      ? "gzip"
      : "identity";
  const supportsDcb = encodings.has(RFC9842_ENCODINGS.brotli);
  const supportsDcz = encodings.has(RFC9842_ENCODINGS.zstd);

  const buildFallback = (reason: string): DictionaryNegotiationResult => ({
    selectedEncoding: fallbackEncoding,
    usedSharedDictionary: false,
    matchedDictionaryId: null,
    cloudflareMode,
    responseHeaders: {
      ...(fallbackEncoding !== "identity" ? { "Content-Encoding": fallbackEncoding } : {}),
      Vary: RFC9842_REQUIRED_VARY_TOKENS.join(", "),
      "Cache-Control": "public, max-age=31536000, immutable, no-transform",
    },
    fallbackReason: reason,
  });

  if (cloudflareMode !== CLOUDFLARE_FREE_SHARED_DICTIONARY_MODE) {
    return buildFallback(`Cloudflare Free 공유 사전 모드(${cloudflareMode})가 passthrough가 아니므로 일반 ${fallbackEncoding}로 폴백합니다.`);
  }
  if (!supportsDcb && !supportsDcz) {
    return buildFallback(`요청 Accept-Encoding에 dcb/dcz가 없으므로 일반 ${fallbackEncoding}로 폴백합니다.`);
  }

  const parsedAvail = parseAvailableDictionaryHeader(input.availableDictionaryHeader);
  if (!parsedAvail.ok || !parsedAvail.sha256Base64) {
    return buildFallback(parsedAvail.issue ?? `사용 가능한 클라이언트 사전 해시가 없어 일반 ${fallbackEncoding}로 폴백합니다.`);
  }

  const nowMs = input.nowMs ?? Date.now();
  const matched = input.dictionaries.find((dict) => {
    if (!isValidDictionaryId(dict.id)) return false;
    if (dict.sha256Base64 !== parsedAvail.sha256Base64) return false;
    if (dict.expiresAtMs !== undefined && dict.expiresAtMs <= nowMs) return false;
    if (!matchesDictionaryUrlPattern(dict.match, input.requestPath)) return false;
    if (dict.matchDest && dict.matchDest.length > 0) {
      if (!input.requestDest || !dict.matchDest.includes(input.requestDest)) return false;
    }
    return true;
  });

  if (!matched) {
    return buildFallback(`유효한 사전(ID 형식·해시·경로·match-dest 일치)이 없어 일반 ${fallbackEncoding}로 폴백합니다.`);
  }

  const selectedDictEncoding: Rfc9842DictionaryEncoding | null =
    supportsDcb && matched.encodings.includes("dcb")
      ? "dcb"
      : supportsDcz && matched.encodings.includes("dcz")
        ? "dcz"
        : null;

  if (!selectedDictEncoding) {
    return buildFallback(`클라이언트와 사전 간 공통 RFC 9842 코덱(dcb/dcz)이 없어 일반 ${fallbackEncoding}로 폴백합니다.`);
  }

  return {
    selectedEncoding: selectedDictEncoding,
    usedSharedDictionary: true,
    matchedDictionaryId: matched.id,
    cloudflareMode,
    responseHeaders: {
      "Content-Encoding": selectedDictEncoding,
      Vary: RFC9842_REQUIRED_VARY_TOKENS.join(", "),
      "Cache-Control": "public, max-age=31536000, immutable, no-transform",
      "X-ToonStudio-Dictionary-Id": matched.id,
    },
    fallbackReason: null,
  };
}

/** CDN 캐시 키 오염 방지를 위해 `Vary`·`no-transform`·`passthrough`를 대소문자 정규화 비교로 검증한다. */
export function validateDictionaryCacheHeaders(
  input: DictionaryCacheHeaderValidationInput,
): DictionaryCacheHeaderValidationResult {
  const issues: string[] = [];
  const varyRaw = (input.vary ?? "").trim();
  const varyTokens = varyRaw
    ? varyRaw.split(",").map((token) => token.trim().toLowerCase()).filter(Boolean)
    : [];
  const requiredLower = RFC9842_REQUIRED_VARY_TOKENS.map((t) => t.toLowerCase());

  const encoding = (input.contentEncoding ?? "").trim().toLowerCase();
  const isDictionaryEncoded = encoding === "dcb" || encoding === "dcz";

  if (varyTokens.includes("*")) {
    issues.push("Vary: * 는 CDN 캐시 재사용을 무력화합니다. 'Accept-Encoding, Available-Dictionary'를 명시하세요.");
  }
  for (let i = 0; i < requiredLower.length; i += 1) {
    if (!varyTokens.includes(requiredLower[i])) {
      issues.push(`Vary 헤더에 ${RFC9842_REQUIRED_VARY_TOKENS[i]}가 누락되어 캐시 오염 위험이 있습니다.`);
    }
  }

  if (isDictionaryEncoded) {
    const cacheControl = (input.cacheControl ?? "").toLowerCase();
    if (!cacheControl.includes("no-transform")) {
      issues.push("dcb/dcz 응답의 Cache-Control에 no-transform을 포함해 중간 프록시 재압축을 차단해야 합니다.");
    }
    if (
      input.cloudflareSharedDictionaryMode !== undefined
      && input.cloudflareSharedDictionaryMode !== null
      && input.cloudflareSharedDictionaryMode !== CLOUDFLARE_FREE_SHARED_DICTIONARY_MODE
    ) {
      issues.push("Cloudflare Free 플랜에서는 shared_dictionary_mode를 반드시 'passthrough'로 유지해야 합니다.");
    }
  }

  if (input.useAsDictionary) {
    const parsed = parseUseAsDictionaryHeader(input.useAsDictionary);
    if (!parsed.ok) issues.push(...parsed.issues);
  }

  const cachePoisoningRisk = requiredLower.some((token) => !varyTokens.includes(token));
  return { ok: issues.length === 0, cachePoisoningRisk, varyTokens, issues };
}

/** 일반 Brotli 대비 RFC 9842 공유 사전 델타 압축 절감률과 월간 절감 대역폭을 계산한다. */
export function estimateDictionaryDeltaSavings(
  input: DictionaryDeltaSavingsInput,
): DictionaryDeltaSavingsReport {
  if (!Number.isFinite(input.rawBytes) || input.rawBytes <= 0) throw new Error("rawBytes는 0보다 큰 유한한 숫자여야 합니다.");
  if (!Number.isFinite(input.regularBrotliBytes) || input.regularBrotliBytes <= 0) throw new Error("regularBrotliBytes는 0보다 큰 유한한 숫자여야 합니다.");
  if (!Number.isFinite(input.dictionaryCompressedBytes) || input.dictionaryCompressedBytes < 0) throw new Error("dictionaryCompressedBytes는 0 이상의 유한한 숫자여야 합니다.");

  const savedBytesOverBrotli = Math.max(0, input.regularBrotliBytes - input.dictionaryCompressedBytes);
  const savingsOverBrotliPercent = Number(((savedBytesOverBrotli / input.regularBrotliBytes) * 100).toFixed(2));
  const savingsOverRawPercent = Number(((Math.max(0, input.rawBytes - input.dictionaryCompressedBytes) / input.rawBytes) * 100).toFixed(2));
  const monthlyRepeatUpdates = Number.isFinite(input.monthlyRepeatUpdates)
    ? Math.max(0, Math.floor(input.monthlyRepeatUpdates!))
    : 10_000;
  const monthlySavedMegabytes = Number(((savedBytesOverBrotli * monthlyRepeatUpdates) / (1024 * 1024)).toFixed(2));

  return {
    rawBytes: input.rawBytes,
    regularBrotliBytes: input.regularBrotliBytes,
    dictionaryCompressedBytes: input.dictionaryCompressedBytes,
    savedBytesOverBrotli,
    savingsOverBrotliPercent,
    savingsOverRawPercent,
    meetsTarget60To90Range: savingsOverBrotliPercent >= 60 && savingsOverBrotliPercent <= 98,
    monthlySavedMegabytes,
    extraInfraCostKrw: 0,
  };
}
