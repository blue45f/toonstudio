/**
 * Cloudflare R2 커스텀 도메인 기반 무컴퓨트(Zero-Compute) HTTP-Range SQLite FTS5 검색 엔진 플래너.
 *
 * 보안·무결성 불변식:
 * - 브라우저 `fetch`에서 `Accept-Encoding`은 Forbidden Header이므로 R2 원본 객체를
 *   `Cache-Control: public, max-age=31536000, immutable, no-transform` + 비압축(`identity`)으로 저장하고,
 *   응답 검증(`assertIdentityEncodingForRangeResponse`)을 모든 경로의 필수 게이트로 집행한다.
 * - `SqliteRangePageLruCache`는 `${url}|${etag}|${pageNumber}` 키로 버전/DB 충돌을 원천 차단하고,
 *   `If-Range: <etag>` 전송·ETag 변경 시 자동 플러시·`bytes.slice()` 방어적 복사를 강제한다.
 * - FTS5 쿼리는 단일 따옴표(`'`)·`=`·SQL/FTS5 인젝션을 거부하며 바인드 파라미터(`MATCH ?`) 전용으로만 반환한다.
 */

export const SQLITE_DEFAULT_PAGE_SIZE = 4096;
export const VALID_SQLITE_PAGE_SIZES = Object.freeze([
  512, 1024, 2048, 4096, 8192, 16384, 32768, 65536,
] as const);
export const REQUIRED_RANGE_ACCEPT_ENCODING = "identity" as const;
export const MAX_FTS5_QUERY_LENGTH = 256;
export const MAX_FTS5_TOKEN_COUNT = 16;
export const TARGET_SEARCH_MIN_BYTES = 4 * 1024;
export const TARGET_SEARCH_MAX_BYTES = 16 * 1024;
export const DEFAULT_MAX_PAGES_PER_QUERY = 32;
export const DEFAULT_MAX_TOTAL_FETCH_BYTES = 128 * 1024;
export const DEFAULT_ALLOWED_R2_ORIGINS = Object.freeze([
  "https://assets.toonstudio.cloud",
  "https://www.toonstudio.cloud",
] as const);
export const SQLITE_HEADER_MAGIC = "SQLite format 3\0";

export type RangeRequestContext = "browser-fetch" | "worker-or-node";

export interface SqliteDatabaseAlignmentResult {
  readonly ok: boolean;
  readonly pageSize: number;
  readonly totalBytes: number;
  readonly totalPages: number;
  readonly headerVerified: boolean;
  readonly issues: readonly string[];
}

export interface R2RangeRequestDescriptor {
  readonly url: string;
  readonly etag: string | null;
  readonly startByte: number;
  readonly endByte: number;
  readonly byteLength: number;
  readonly pageNumbers: readonly number[];
  readonly headers: Readonly<Record<string, string>>;
}

export interface R2RangeResponseValidationInput {
  readonly status: number;
  readonly expectedStartByte: number;
  readonly expectedEndByte: number;
  readonly expectedTotalBytes: number;
  readonly actualBodyBytes: number;
  readonly contentEncoding?: string | null;
  readonly contentRange?: string | null;
  readonly expectedEtag?: string | null;
  readonly actualEtag?: string | null;
}

export interface R2RangeResponseValidationResult {
  readonly ok: boolean;
  readonly errorCode:
    | null
    | "UNEXPECTED_HTTP_STATUS"
    | "ENCODING_MISMATCH_BYTE_OFFSET_CORRUPTION"
    | "INVALID_CONTENT_RANGE"
    | "BYTE_LENGTH_MISMATCH"
    | "ETAG_VERSION_MISMATCH";
  readonly message: string;
}

export interface Fts5NormalizedQueryResult {
  readonly ok: boolean;
  readonly originalQuery: string;
  readonly normalizedQuery: string;
  readonly fts5MatchExpression: string;
  readonly bindParameterOnly: true;
  readonly sqlTemplate: "SELECT rowid, bm25(catalog_fts) AS rank FROM catalog_fts WHERE catalog_fts MATCH ? ORDER BY rank LIMIT ?";
  readonly tokens: readonly string[];
  readonly phraseTokens: readonly string[];
  readonly prefixTokens: readonly string[];
  readonly rejectedReason: string | null;
}

export interface BTreeRangePlanOptions {
  readonly databaseUrl: string;
  readonly totalBytes: number;
  readonly etag?: string;
  readonly pageSize?: number;
  readonly maxCoalescedPages?: number;
  readonly maxPagesPerQuery?: number;
  readonly maxTotalFetchBytes?: number;
  readonly allowedOrigins?: readonly string[];
  readonly requestContext?: RangeRequestContext;
}

export interface BTreeRangePlanResult {
  readonly ok: boolean;
  readonly requests: readonly R2RangeRequestDescriptor[];
  readonly requestedPageNumbers: readonly number[];
  readonly totalFetchBytes: number;
  readonly issues: readonly string[];
}

export interface ZeroComputeSearchMetrics {
  readonly totalRequestedPages: number;
  readonly cacheHitPages: number;
  readonly networkMissPages: number;
  readonly cacheHitRatio: number;
  readonly fetchedBytes: number;
  readonly savedBytesByCache: number;
  readonly httpRangeRequestCount: number;
  readonly withinTarget4To16KbBudget: boolean;
  readonly workerInvocations: 0;
  readonly postgresReads: 0;
  readonly d1Reads: 0;
  readonly r2EgressCostKrw: 0;
  readonly externalSearchFeeKrw: 0;
}

const CONTROL_CHARS_PATTERN = /[\p{Cc}\p{Cf}]/gu;
const SQL_INJECTION_PATTERNS: ReadonlyArray<{ readonly pattern: RegExp; readonly reason: string }> = [
  { pattern: /;/u, reason: "세미콜론(;) 다중 구문 주입이 감지되었습니다." },
  { pattern: /'/u, reason: "단일 따옴표(') 문자열 탈출 시퀀스가 감지되었습니다." },
  { pattern: /=/u, reason: "비교 연산자(=) 주입 시퀀스가 감지되었습니다." },
  { pattern: /--/u, reason: "SQL 주석 시퀀스(--)가 감지되었습니다." },
  { pattern: /\/\*|\*\//u, reason: "SQL 블록 주석(/* */)이 감지되었습니다." },
  {
    pattern: /\b(?:UNION\s+ALL|UNION\s+SELECT|DROP\s+TABLE|ALTER\s+TABLE|DELETE\s+FROM|INSERT\s+INTO|ATTACH\s+DATABASE|DETACH\s+DATABASE|PRAGMA\b|LOAD_EXTENSION)\b/iu,
    reason: "허용되지 않는 SQL 제어 키워드가 감지되었습니다.",
  },
  { pattern: /\bNEAR\s*\(/iu, reason: "복합 FTS5 NEAR() 연산자 주입은 차단됩니다." },
];
const DISALLOWED_FTS_BOOL_TOKEN = /^(?:AND|OR|NOT|NEAR)$/u;
const SAFE_PREFIX_TOKEN_PATTERN = /^[\p{L}\p{N}_-]+\*$/u;
const SAFE_PLAIN_TOKEN_PATTERN = /^[\p{L}\p{N}_-]+$/u;
const HANGUL_CHAR_PATTERN = /[\uAC00-\uD7A3]/u;
const SAFE_ETAG_PATTERN = /^(?:W\/)?"[A-Za-z0-9!#$%&'()*+,\-./:;<=>?@[\]^_`{|}~]{1,128}"$/u;

function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function parseStrictNonNegativeSafeInt(digits: string): number | null {
  if (!/^\d{1,16}$/u.test(digits)) return null;
  const big = BigInt(digits);
  if (big < BigInt(0) || big > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(big);
}

export function normalizeR2Etag(raw: string | undefined | null): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const quoted = trimmed.startsWith('"') || trimmed.startsWith('W/"') ? trimmed : `"${trimmed}"`;
  if (!SAFE_ETAG_PATTERN.test(quoted)) {
    throw new Error("유효하지 않은 HTTP ETag 형식입니다.");
  }
  return quoted;
}

/**
 * R2 객체 업로드 시 필수 정본 헤더(브라우저 fetch의 Forbidden Header 제약 보완:
 * CDN/프록시가 절대 자동 재압축하지 않도록 `Cache-Control: no-transform` + `Content-Encoding: identity` 고정).
 */
export function buildR2UncompressedObjectUploadHeaders(etag?: string): Readonly<Record<string, string>> {
  const normalizedEtag = normalizeR2Etag(etag);
  return Object.freeze({
    "Content-Type": "application/vnd.sqlite3",
    "Content-Encoding": REQUIRED_RANGE_ACCEPT_ENCODING,
    "Cache-Control": "public, max-age=31536000, immutable, no-transform",
    "Accept-Ranges": "bytes",
    ...(normalizedEtag ? { ETag: normalizedEtag } : {}),
  });
}

/** 4096바이트 페이지 정렬 및 SQLite 3 파일 헤더(선두 18바이트)를 검증한다. */
export function validatePageAlignedSqliteDatabase(input: {
  readonly totalBytes: number;
  readonly pageSize?: number;
  readonly headerBytes?: Uint8Array;
  readonly requireDefault4096?: boolean;
}): SqliteDatabaseAlignmentResult {
  const issues: string[] = [];
  const expectedPageSize = input.pageSize ?? SQLITE_DEFAULT_PAGE_SIZE;
  const require4096 = input.requireDefault4096 ?? true;

  if (!isPositiveSafeInt(expectedPageSize) || !VALID_SQLITE_PAGE_SIZES.includes(expectedPageSize as (typeof VALID_SQLITE_PAGE_SIZES)[number])) {
    issues.push(`유효하지 않은 SQLite 페이지 크기입니다: ${String(expectedPageSize)}`);
  }
  if (require4096 && expectedPageSize !== SQLITE_DEFAULT_PAGE_SIZE) {
    issues.push(`R2 Range 검색 카탈로그는 4096바이트 페이지 정렬이 필수입니다(현재 ${expectedPageSize}).`);
  }
  if (!isPositiveSafeInt(input.totalBytes)) {
    issues.push("totalBytes는 양의 안전 정수여야 합니다.");
  } else if (isPositiveSafeInt(expectedPageSize) && input.totalBytes % expectedPageSize !== 0) {
    issues.push(`파일 크기(${input.totalBytes}B)가 페이지 크기(${expectedPageSize}B)의 정수 배수가 아닙니다.`);
  }

  let headerVerified = false;
  let parsedHeaderPageSize = expectedPageSize;
  if (input.headerBytes) {
    if (input.headerBytes.byteLength < 18) {
      issues.push("SQLite 헤더 검증에는 최소 18바이트가 필요합니다.");
    } else {
      const magic = new TextDecoder("ascii").decode(input.headerBytes.subarray(0, 16));
      if (magic !== SQLITE_HEADER_MAGIC) {
        issues.push("SQLite 3 매직 헤더('SQLite format 3\\0')가 일치하지 않습니다.");
      } else {
        const rawSize = (input.headerBytes[16] << 8) | input.headerBytes[17];
        parsedHeaderPageSize = rawSize === 1 ? 65536 : rawSize;
        if (parsedHeaderPageSize !== expectedPageSize) {
          issues.push(`SQLite 헤더 페이지 크기(${parsedHeaderPageSize}B)가 기대값(${expectedPageSize}B)과 다릅니다.`);
        } else {
          headerVerified = true;
        }
      }
    }
  }

  const totalPages =
    isPositiveSafeInt(expectedPageSize) && isPositiveSafeInt(input.totalBytes)
      ? Math.floor(input.totalBytes / expectedPageSize)
      : 0;

  return { ok: issues.length === 0, pageSize: parsedHeaderPageSize, totalBytes: input.totalBytes, totalPages, headerVerified, issues };
}

/**
 * R2 HTTP Range 요청 헤더를 생성한다.
 * - `totalBytes` 상한(`endByte < totalBytes`) 및 `If-Range: <etag>`를 강제 검증한다.
 * - `browser-fetch` 컨텍스트에서는 Fetch Forbidden Header(`Accept-Encoding`)를 생략하고
 *   `worker-or-node` 컨텍스트에서는 `Accept-Encoding: identity`를 병행 강제한다.
 */
export function buildR2RangeRequestHeaders(input: {
  readonly startByte: number;
  readonly endByte: number;
  readonly totalBytes?: number;
  readonly ifRangeEtag?: string;
  readonly requestedAcceptEncoding?: string;
  readonly requestContext?: RangeRequestContext;
}): Readonly<Record<string, string>> {
  if (
    !Number.isSafeInteger(input.startByte)
    || !Number.isSafeInteger(input.endByte)
    || input.startByte < 0
    || input.endByte < input.startByte
  ) {
    throw new Error("HTTP Range 바이트 범위가 올바르지 않습니다(0 <= startByte <= endByte).");
  }
  if (input.totalBytes !== undefined) {
    if (!isPositiveSafeInt(input.totalBytes) || input.endByte >= input.totalBytes) {
      throw new Error(`HTTP Range 끝 오프셋(${input.endByte})이 전체 크기(${String(input.totalBytes)})를 초과했습니다.`);
    }
  }
  if (
    input.requestedAcceptEncoding !== undefined
    && input.requestedAcceptEncoding.trim().toLowerCase() !== REQUIRED_RANGE_ACCEPT_ENCODING
  ) {
    throw new Error(
      `R2 SQLite Range 요청은 바이트 오프셋 보존을 위해 Accept-Encoding: identity만 허용합니다(입력: ${input.requestedAcceptEncoding}).`,
    );
  }

  const etag = normalizeR2Etag(input.ifRangeEtag);
  const context = input.requestContext ?? "worker-or-node";
  const headers: Record<string, string> = {
    Range: `bytes=${input.startByte}-${input.endByte}`,
  };
  if (context === "worker-or-node") {
    headers["Accept-Encoding"] = REQUIRED_RANGE_ACCEPT_ENCODING;
  }
  if (etag) {
    headers["If-Range"] = etag;
  }
  return Object.freeze(headers);
}

/**
 * R2 Range 응답이 비압축(`identity`), 정확한 `206` 바이트 오프셋, `end < total`,
 * 안전한 정수 범위, 필수 본문 길이 및 ETag 버전 일치 조건을 모두 충족하는지 검증한다.
 */
export function assertIdentityEncodingForRangeResponse(
  input: R2RangeResponseValidationInput,
): R2RangeResponseValidationResult {
  if (input.status !== 206) {
    return { ok: false, errorCode: "UNEXPECTED_HTTP_STATUS", message: `HTTP 206 Partial Content가 필요합니다(실제 HTTP ${input.status}).` };
  }
  const normalizedEncoding = (input.contentEncoding ?? "").trim().toLowerCase();
  if (normalizedEncoding !== "" && normalizedEncoding !== REQUIRED_RANGE_ACCEPT_ENCODING) {
    return {
      ok: false,
      errorCode: "ENCODING_MISMATCH_BYTE_OFFSET_CORRUPTION",
      message: `응답 Content-Encoding('${normalizedEncoding}')이 identity가 아니므로 바이트 오프셋 손상 방지를 위해 폐기합니다.`,
    };
  }
  if (!isPositiveSafeInt(input.expectedTotalBytes) || !Number.isSafeInteger(input.actualBodyBytes) || input.actualBodyBytes <= 0) {
    return { ok: false, errorCode: "BYTE_LENGTH_MISMATCH", message: "expectedTotalBytes와 actualBodyBytes는 양의 안전 정수여야 합니다." };
  }

  const contentRange = (input.contentRange ?? "").trim();
  const rangeMatch = /^bytes\s+(\d+)-(\d+)\/(\d+)$/iu.exec(contentRange);
  if (!rangeMatch) {
    return { ok: false, errorCode: "INVALID_CONTENT_RANGE", message: `유효한 확정 크기 Content-Range(bytes S-E/T, '*' 금지)가 아닙니다: ${contentRange || "(없음)"}` };
  }

  const actualStart = parseStrictNonNegativeSafeInt(rangeMatch[1]);
  const actualEnd = parseStrictNonNegativeSafeInt(rangeMatch[2]);
  const actualTotal = parseStrictNonNegativeSafeInt(rangeMatch[3]);
  if (actualStart === null || actualEnd === null || actualTotal === null || actualStart > actualEnd || actualEnd >= actualTotal) {
    return { ok: false, errorCode: "INVALID_CONTENT_RANGE", message: `Content-Range 경계가 안전 정수 범위 또는 end < total 조건을 위반했습니다(${contentRange}).` };
  }
  if (actualStart !== input.expectedStartByte || actualEnd !== input.expectedEndByte || actualTotal !== input.expectedTotalBytes) {
    return {
      ok: false,
      errorCode: "INVALID_CONTENT_RANGE",
      message: `응답 Content-Range(${actualStart}-${actualEnd}/${actualTotal})가 기대값(${input.expectedStartByte}-${input.expectedEndByte}/${input.expectedTotalBytes})과 다릅니다.`,
    };
  }

  const expectedLength = input.expectedEndByte - input.expectedStartByte + 1;
  if (input.actualBodyBytes !== expectedLength) {
    return { ok: false, errorCode: "BYTE_LENGTH_MISMATCH", message: `실제 본문 크기(${input.actualBodyBytes}B)가 요청 범위 길이(${expectedLength}B)와 일치하지 않습니다.` };
  }

  if (input.expectedEtag && input.actualEtag) {
    if (normalizeR2Etag(input.expectedEtag) !== normalizeR2Etag(input.actualEtag)) {
      return { ok: false, errorCode: "ETAG_VERSION_MISMATCH", message: "응답 ETag가 기대한 카탈로그 버전과 달라 페이지 캐시 플러시가 필요합니다." };
    }
  }

  return { ok: true, errorCode: null, message: `HTTP 206 identity 검증 통과 (${expectedLength}B)` };
}

/** 한국어/영어 FTS5 검색어를 NFC 정규화하고 `'`·`=`·SQL/FTS5 인젝션을 차단해 바인드 전용 표현식을 반환한다. */
export function normalizeAndEscapeFts5Query(rawQuery: string): Fts5NormalizedQueryResult {
  const originalQuery = String(rawQuery ?? "");
  const cleaned = originalQuery.normalize("NFC").replace(CONTROL_CHARS_PATTERN, " ").trim();
  const sqlTemplate =
    "SELECT rowid, bm25(catalog_fts) AS rank FROM catalog_fts WHERE catalog_fts MATCH ? ORDER BY rank LIMIT ?" as const;

  const reject = (reason: string): Fts5NormalizedQueryResult => ({
    ok: false,
    originalQuery,
    normalizedQuery: cleaned,
    fts5MatchExpression: "",
    bindParameterOnly: true,
    sqlTemplate,
    tokens: [],
    phraseTokens: [],
    prefixTokens: [],
    rejectedReason: reason,
  });

  if (!cleaned) return reject("검색어가 비어 있습니다.");
  if (cleaned.length > MAX_FTS5_QUERY_LENGTH) return reject(`검색어가 최대 길이(${MAX_FTS5_QUERY_LENGTH}자)를 초과했습니다.`);
  for (const rule of SQL_INJECTION_PATTERNS) {
    if (rule.pattern.test(cleaned)) return reject(rule.reason);
  }
  if (((cleaned.match(/"/gu) ?? []).length) % 2 !== 0) return reject('닫히지 않은 큰따옴표(")가 포함되어 있습니다.');

  const rawSegments: Array<{ readonly isPhrase: boolean; readonly text: string }> = [];
  for (const match of cleaned.matchAll(/"([^"]+)"|(\S+)/gu)) {
    if (match[1] !== undefined) rawSegments.push({ isPhrase: true, text: match[1].trim() });
    else if (match[2] !== undefined) rawSegments.push({ isPhrase: false, text: match[2].trim() });
  }
  if (rawSegments.length === 0) return reject("유효한 검색 토큰이 없습니다.");
  if (rawSegments.length > MAX_FTS5_TOKEN_COUNT) return reject(`검색 토큰 수가 최대 허용치(${MAX_FTS5_TOKEN_COUNT}개)를 초과했습니다.`);

  const tokens: string[] = [];
  const phraseTokens: string[] = [];
  const prefixTokens: string[] = [];
  const expressionParts: string[] = [];

  for (const segment of rawSegments) {
    if (segment.isPhrase) {
      const phraseClean = segment.text.replace(/\s+/gu, " ").trim();
      if (!phraseClean) continue;
      if (/[:*^(){}[\]'=]/u.test(phraseClean)) return reject("구문 검색 내부에 허용되지 않는 기호가 포함되어 있습니다.");
      phraseTokens.push(phraseClean);
      tokens.push(phraseClean);
      expressionParts.push(`"${phraseClean.replace(/"/gu, '""')}"`);
      continue;
    }

    const token = segment.text;
    if (token.includes(":")) return reject("외부 FTS5 컬럼 지정자(column:term) 주입은 허용되지 않습니다.");
    if (DISALLOWED_FTS_BOOL_TOKEN.test(token)) return reject(`직접 FTS5 불리언 연산자(${token}) 주입은 허용되지 않습니다.`);
    if (token.includes("*")) {
      if (!SAFE_PREFIX_TOKEN_PATTERN.test(token)) return reject("와일드카드(*)는 단어 끝 접두사 검색에서만 1회 사용할 수 있습니다.");
      const stem = token.slice(0, -1);
      if (stem.length < (HANGUL_CHAR_PATTERN.test(stem) ? 1 : 2)) {
        return reject("접두사 검색어는 한글 1음절 이상 또는 영문/숫자 2자 이상이어야 합니다.");
      }
      prefixTokens.push(token);
      tokens.push(stem);
      expressionParts.push(`"${stem.replace(/"/gu, '""')}"*`);
      continue;
    }
    if (!SAFE_PLAIN_TOKEN_PATTERN.test(token)) return reject(`허용되지 않는 특수 기호가 포함된 토큰입니다: ${token}`);
    tokens.push(token);
    expressionParts.push(`"${token.replace(/"/gu, '""')}"`);
  }

  if (expressionParts.length === 0) return reject("정규화 후 유효한 검색어가 남지 않았습니다.");
  return {
    ok: true,
    originalQuery,
    normalizedQuery: tokens.join(" "),
    fts5MatchExpression: expressionParts.join(" "),
    bindParameterOnly: true,
    sqlTemplate,
    tokens,
    phraseTokens,
    prefixTokens,
    rejectedReason: null,
  };
}

/** SQLite 1-based 페이지 번호 목록을 출처 allowlist·페이지/바이트 상한 내에서 병합해 Range 요청 계획을 생성한다. */
export function planSqliteBTreeRangeRequests(
  pageNumbers: readonly number[],
  options: BTreeRangePlanOptions,
): BTreeRangePlanResult {
  const issues: string[] = [];
  const pageSize = options.pageSize ?? SQLITE_DEFAULT_PAGE_SIZE;
  const maxCoalesced = options.maxCoalescedPages ?? 4;
  if (!isPositiveSafeInt(maxCoalesced) || maxCoalesced > 16) {
    return { ok: false, requests: [], requestedPageNumbers: [], totalFetchBytes: 0, issues: ["maxCoalescedPages는 1~16 범위의 유한 안전 정수여야 합니다."] };
  }
  const maxPagesPerQuery = options.maxPagesPerQuery ?? DEFAULT_MAX_PAGES_PER_QUERY;
  const maxTotalFetchBytes = options.maxTotalFetchBytes ?? DEFAULT_MAX_TOTAL_FETCH_BYTES;
  if (!isPositiveSafeInt(maxPagesPerQuery) || !isPositiveSafeInt(maxTotalFetchBytes)) {
    return { ok: false, requests: [], requestedPageNumbers: [], totalFetchBytes: 0, issues: ["페이지/바이트 상한은 양의 안전 정수여야 합니다."] };
  }

  const alignment = validatePageAlignedSqliteDatabase({
    totalBytes: options.totalBytes,
    pageSize,
    requireDefault4096: pageSize === SQLITE_DEFAULT_PAGE_SIZE,
  });
  if (!alignment.ok) {
    return { ok: false, requests: [], requestedPageNumbers: [], totalFetchBytes: 0, issues: alignment.issues };
  }

  const allowedOrigins = new Set((options.allowedOrigins ?? DEFAULT_ALLOWED_R2_ORIGINS).map((o) => o.toLowerCase()));
  let normalizedUrl: string;
  try {
    const parsed = new URL(options.databaseUrl);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      issues.push("R2 SQLite 카탈로그 URL은 자격증명 없는 HTTPS URL이어야 합니다.");
    } else if (!allowedOrigins.has(parsed.origin.toLowerCase())) {
      issues.push(`허용되지 않은 R2 출처(${parsed.origin})입니다.`);
    }
    normalizedUrl = parsed.toString();
  } catch {
    return { ok: false, requests: [], requestedPageNumbers: [], totalFetchBytes: 0, issues: ["유효한 R2 SQLite 카탈로그 URL이 아닙니다."] };
  }

  let normalizedEtag: string | null = null;
  try {
    normalizedEtag = normalizeR2Etag(options.etag);
  } catch (error) {
    issues.push(error instanceof Error ? error.message : String(error));
  }

  const uniquePages = [...new Set(pageNumbers)].sort((a, b) => a - b);
  if (uniquePages.length > maxPagesPerQuery) {
    issues.push(`단일 검색 요청 페이지 수(${uniquePages.length})가 상한(${maxPagesPerQuery})을 초과했습니다.`);
  }
  for (const page of uniquePages) {
    if (!isPositiveSafeInt(page) || page > alignment.totalPages) {
      issues.push(`페이지 번호(${String(page)})가 유효 범위(1..${alignment.totalPages})를 벗어났습니다.`);
    }
  }
  if (uniquePages.length * pageSize > maxTotalFetchBytes) {
    issues.push(`요청 총 바이트(${uniquePages.length * pageSize}B)가 상한(${maxTotalFetchBytes}B)을 초과했습니다.`);
  }
  if (issues.length > 0) {
    return { ok: false, requests: [], requestedPageNumbers: uniquePages, totalFetchBytes: 0, issues };
  }

  const requests: R2RangeRequestDescriptor[] = [];
  let run: number[] = [];
  const flushRun = (): void => {
    if (run.length === 0) return;
    const startByte = (run[0] - 1) * pageSize;
    const endByte = run[run.length - 1] * pageSize - 1;
    const headers = buildR2RangeRequestHeaders({
      startByte,
      endByte,
      totalBytes: options.totalBytes,
      ifRangeEtag: normalizedEtag ?? undefined,
      requestContext: options.requestContext,
    });
    requests.push({ url: normalizedUrl, etag: normalizedEtag, startByte, endByte, byteLength: endByte - startByte + 1, pageNumbers: [...run], headers });
    run = [];
  };

  for (const page of uniquePages) {
    if (run.length === 0 || (page === run[run.length - 1] + 1 && run.length < maxCoalesced)) run.push(page);
    else { flushRun(); run.push(page); }
  }
  flushRun();

  const totalFetchBytes = requests.reduce((sum, req) => sum + req.byteLength, 0);
  return { ok: true, requests, requestedPageNumbers: uniquePages, totalFetchBytes, issues: [] };
}

/** R2 HTTP-Range SQLite FTS5 검색의 0원 서버리스 비용 및 4~16KB 전송 예산 준수 메트릭을 계산한다. */
export function evaluateZeroComputeSearchMetrics(input: {
  readonly totalRequestedPages: number;
  readonly cacheHitPages: number;
  readonly networkMissPages: number;
  readonly fetchedBytes: number;
  readonly httpRangeRequestCount: number;
  readonly pageSize?: number;
}): ZeroComputeSearchMetrics {
  const pageSize = input.pageSize ?? SQLITE_DEFAULT_PAGE_SIZE;
  const total = Math.max(0, input.totalRequestedPages);
  return {
    totalRequestedPages: total,
    cacheHitPages: input.cacheHitPages,
    networkMissPages: input.networkMissPages,
    cacheHitRatio: total > 0 ? Number((input.cacheHitPages / total).toFixed(4)) : 1,
    fetchedBytes: input.fetchedBytes,
    savedBytesByCache: Math.max(0, input.cacheHitPages * pageSize),
    httpRangeRequestCount: input.httpRangeRequestCount,
    withinTarget4To16KbBudget: input.fetchedBytes <= TARGET_SEARCH_MAX_BYTES,
    workerInvocations: 0,
    postgresReads: 0,
    d1Reads: 0,
    r2EgressCostKrw: 0,
    externalSearchFeeKrw: 0,
  };
}
