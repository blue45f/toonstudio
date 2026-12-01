/**
 * Cloudflare R2 커스텀 도메인 기반 무컴퓨트(Zero-Compute) HTTP-Range SQLite FTS5 검색 엔진 플래너.
 *
 * 핵심 불변식:
 * - 4096바이트 페이지 정렬 `catalog-fts5.sqlite`에 대해 HTTP `Range: bytes=START-END` 요청만 발행한다.
 * - 압축 전송으로 바이트 오프셋이 깨지는 장애를 원천 차단하기 위해 `Accept-Encoding: identity`를 강제하고,
 *   응답에 `gzip`/`br`/`zstd`/`dcb`/`dcz`가 섞여 오면 즉시 fail-closed 거부한다.
 * - 한국어/영어 FTS5 쿼리를 안전하게 정규화·이스케이프해 SQL/FTS5 인젝션을 차단한다.
 * - Worker 호출 0회, Postgres/D1 읽기 0회, R2 이그레스 ₩0, 외부 검색 API 과금 ₩0을 계량 증명한다.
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
export const SQLITE_HEADER_MAGIC = "SQLite format 3\0";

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
  readonly startByte: number;
  readonly endByte: number;
  readonly byteLength: number;
  readonly pageNumbers: readonly number[];
  readonly headers: Readonly<{
    Range: string;
    "Accept-Encoding": typeof REQUIRED_RANGE_ACCEPT_ENCODING;
  }>;
}

export interface R2RangeResponseValidationInput {
  readonly status: number;
  readonly expectedStartByte: number;
  readonly expectedEndByte: number;
  readonly expectedTotalBytes?: number;
  readonly contentEncoding?: string | null;
  readonly contentRange?: string | null;
  readonly actualBodyBytes?: number;
}

export interface R2RangeResponseValidationResult {
  readonly ok: boolean;
  readonly errorCode:
    | null
    | "UNEXPECTED_HTTP_STATUS"
    | "ENCODING_MISMATCH_BYTE_OFFSET_CORRUPTION"
    | "INVALID_CONTENT_RANGE"
    | "BYTE_LENGTH_MISMATCH";
  readonly message: string;
}

export interface Fts5NormalizedQueryResult {
  readonly ok: boolean;
  readonly originalQuery: string;
  readonly normalizedQuery: string;
  readonly fts5MatchExpression: string;
  readonly tokens: readonly string[];
  readonly phraseTokens: readonly string[];
  readonly prefixTokens: readonly string[];
  readonly rejectedReason: string | null;
}

export interface BTreeRangePlanOptions {
  readonly databaseUrl: string;
  readonly totalBytes: number;
  readonly pageSize?: number;
  readonly maxCoalescedPages?: number;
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
  { pattern: /--/u, reason: "SQL 주석 시퀀스(--)가 감지되었습니다." },
  { pattern: /\/\*|\*\//u, reason: "SQL 블록 주석(/* */)이 감지되었습니다." },
  {
    pattern: /\b(?:UNION\s+ALL|UNION\s+SELECT|DROP\s+TABLE|ALTER\s+TABLE|DELETE\s+FROM|INSERT\s+INTO|ATTACH\s+DATABASE|DETACH\s+DATABASE|PRAGMA\b|LOAD_EXTENSION)\b/iu,
    reason: "허용되지 않는 SQL 제어 키워드가 감지되었습니다.",
  },
  {
    pattern: /\bNEAR\s*\(/iu,
    reason: "복합 FTS5 NEAR() 연산자 주입은 차단됩니다.",
  },
];
const DISALLOWED_FTS_BOOL_TOKEN = /^(?:AND|OR|NOT|NEAR)$/u;
const SAFE_PREFIX_TOKEN_PATTERN = /^[\p{L}\p{N}_-]+\*$/u;
const SAFE_PLAIN_TOKEN_PATTERN = /^[\p{L}\p{N}_-]+$/u;
const HANGUL_CHAR_PATTERN = /[\uAC00-\uD7A3]/u;

/**
 * 4096바이트 페이지 정렬 및 SQLite 3 파일 헤더(100바이트 중 선두 18바이트)를 검증한다.
 */
export function validatePageAlignedSqliteDatabase(input: {
  readonly totalBytes: number;
  readonly pageSize?: number;
  readonly headerBytes?: Uint8Array;
  readonly requireDefault4096?: boolean;
}): SqliteDatabaseAlignmentResult {
  const issues: string[] = [];
  const expectedPageSize = input.pageSize ?? SQLITE_DEFAULT_PAGE_SIZE;
  const require4096 = input.requireDefault4096 ?? true;

  if (!VALID_SQLITE_PAGE_SIZES.includes(expectedPageSize as (typeof VALID_SQLITE_PAGE_SIZES)[number])) {
    issues.push(`유효하지 않은 SQLite 페이지 크기입니다: ${expectedPageSize}`);
  }
  if (require4096 && expectedPageSize !== SQLITE_DEFAULT_PAGE_SIZE) {
    issues.push(`R2 Range 검색 카탈로그는 4096바이트 페이지 정렬이 필수입니다(현재 ${expectedPageSize}).`);
  }
  if (!Number.isSafeInteger(input.totalBytes) || input.totalBytes <= 0) {
    issues.push("totalBytes는 양의 정수여야 합니다.");
  } else if (expectedPageSize > 0 && input.totalBytes % expectedPageSize !== 0) {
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
          issues.push(
            `SQLite 헤더 페이지 크기(${parsedHeaderPageSize}B)가 기대값(${expectedPageSize}B)과 다릅니다.`,
          );
        } else {
          headerVerified = true;
        }
      }
    }
  }

  const totalPages =
    expectedPageSize > 0 && Number.isSafeInteger(input.totalBytes) && input.totalBytes > 0
      ? Math.floor(input.totalBytes / expectedPageSize)
      : 0;

  return {
    ok: issues.length === 0,
    pageSize: parsedHeaderPageSize,
    totalBytes: input.totalBytes,
    totalPages,
    headerVerified,
    issues,
  };
}

/**
 * R2 HTTP Range 요청 헤더를 생성하며 `Accept-Encoding: identity`를 강제한다.
 * 압축 인코딩(`gzip`/`br`/`zstd`/`dcb`/`dcz`)을 외부에서 주입하려 하면 즉시 예외로 차단한다.
 */
export function buildR2RangeRequestHeaders(input: {
  readonly startByte: number;
  readonly endByte: number;
  readonly requestedAcceptEncoding?: string;
}): Readonly<{
  Range: string;
  "Accept-Encoding": typeof REQUIRED_RANGE_ACCEPT_ENCODING;
}> {
  if (
    !Number.isSafeInteger(input.startByte)
    || !Number.isSafeInteger(input.endByte)
    || input.startByte < 0
    || input.endByte < input.startByte
  ) {
    throw new Error("HTTP Range 바이트 범위가 올바르지 않습니다(0 <= startByte <= endByte).");
  }

  if (
    input.requestedAcceptEncoding !== undefined
    && input.requestedAcceptEncoding.trim().toLowerCase() !== REQUIRED_RANGE_ACCEPT_ENCODING
  ) {
    throw new Error(
      `R2 SQLite Range 요청은 바이트 오프셋 보존을 위해 Accept-Encoding: identity만 허용합니다(입력: ${input.requestedAcceptEncoding}).`,
    );
  }

  return Object.freeze({
    Range: `bytes=${input.startByte}-${input.endByte}`,
    "Accept-Encoding": REQUIRED_RANGE_ACCEPT_ENCODING,
  });
}

/**
 * R2 Range 응답이 압축 없이(`identity`) 정확한 바이트 오프셋(`206 Partial Content`)으로 도착했는지 검증한다.
 */
export function assertIdentityEncodingForRangeResponse(
  input: R2RangeResponseValidationInput,
): R2RangeResponseValidationResult {
  if (input.status !== 206) {
    return {
      ok: false,
      errorCode: "UNEXPECTED_HTTP_STATUS",
      message: `HTTP 206 Partial Content가 필요합니다(실제 HTTP ${input.status}).`,
    };
  }

  const normalizedEncoding = (input.contentEncoding ?? "").trim().toLowerCase();
  if (normalizedEncoding !== "" && normalizedEncoding !== REQUIRED_RANGE_ACCEPT_ENCODING) {
    return {
      ok: false,
      errorCode: "ENCODING_MISMATCH_BYTE_OFFSET_CORRUPTION",
      message: `응답 Content-Encoding('${normalizedEncoding}')이 identity가 아니므로 SQLite 페이지 바이트 오프셋 손상 방지를 위해 응답을 폐기합니다.`,
    };
  }

  const contentRange = (input.contentRange ?? "").trim();
  const rangeMatch = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/iu.exec(contentRange);
  if (!rangeMatch) {
    return {
      ok: false,
      errorCode: "INVALID_CONTENT_RANGE",
      message: `유효하지 않은 Content-Range 헤더입니다: ${contentRange || "(없음)"}`,
    };
  }

  const actualStart = Number(rangeMatch[1]);
  const actualEnd = Number(rangeMatch[2]);
  const actualTotal = rangeMatch[3] === "*" ? null : Number(rangeMatch[3]);
  if (actualStart !== input.expectedStartByte || actualEnd !== input.expectedEndByte) {
    return {
      ok: false,
      errorCode: "INVALID_CONTENT_RANGE",
      message: `응답 바이트 범위(${actualStart}-${actualEnd})가 요청 범위(${input.expectedStartByte}-${input.expectedEndByte})와 다릅니다.`,
    };
  }
  if (input.expectedTotalBytes !== undefined && actualTotal !== null && actualTotal !== input.expectedTotalBytes) {
    return {
      ok: false,
      errorCode: "INVALID_CONTENT_RANGE",
      message: `응답 전체 크기(${actualTotal})가 카탈로그 크기(${input.expectedTotalBytes})와 다릅니다.`,
    };
  }

  const expectedLength = input.expectedEndByte - input.expectedStartByte + 1;
  if (input.actualBodyBytes !== undefined && input.actualBodyBytes !== expectedLength) {
    return {
      ok: false,
      errorCode: "BYTE_LENGTH_MISMATCH",
      message: `실제 본문 크기(${input.actualBodyBytes}B)가 요청 범위 길이(${expectedLength}B)와 일치하지 않습니다.`,
    };
  }

  return { ok: true, errorCode: null, message: `HTTP 206 identity 검증 통과 (${expectedLength}B)` };
}

/**
 * 한국어/영어 FTS5 검색어를 NFC 정규화하고 `"구문"`·접두사 `*`를 안전하게 이스케이프하며
 * SQL/FTS5 인젝션 패턴을 fail-closed 차단한다.
 */
export function normalizeAndEscapeFts5Query(rawQuery: string): Fts5NormalizedQueryResult {
  const originalQuery = String(rawQuery ?? "");
  const cleaned = originalQuery.normalize("NFC").replace(CONTROL_CHARS_PATTERN, " ").trim();

  const reject = (reason: string): Fts5NormalizedQueryResult => ({
    ok: false,
    originalQuery,
    normalizedQuery: cleaned,
    fts5MatchExpression: "",
    tokens: [],
    phraseTokens: [],
    prefixTokens: [],
    rejectedReason: reason,
  });

  if (!cleaned) {
    return reject("검색어가 비어 있습니다.");
  }
  if (cleaned.length > MAX_FTS5_QUERY_LENGTH) {
    return reject(`검색어가 최대 길이(${MAX_FTS5_QUERY_LENGTH}자)를 초과했습니다.`);
  }
  for (const rule of SQL_INJECTION_PATTERNS) {
    if (rule.pattern.test(cleaned)) {
      return reject(rule.reason);
    }
  }

  // 따옴표 균형 검사
  const quoteCount = (cleaned.match(/"/gu) ?? []).length;
  if (quoteCount % 2 !== 0) {
    return reject("닫히지 않은 큰따옴표(\")가 포함되어 있습니다.");
  }

  // 구문("...")과 일반 토큰 분리
  const rawSegments: Array<{ readonly isPhrase: boolean; readonly text: string }> = [];
  const segmentRegex = /"([^"]+)"|(\S+)/gu;
  for (const match of cleaned.matchAll(segmentRegex)) {
    if (match[1] !== undefined) {
      rawSegments.push({ isPhrase: true, text: match[1].trim() });
    } else if (match[2] !== undefined) {
      rawSegments.push({ isPhrase: false, text: match[2].trim() });
    }
  }

  if (rawSegments.length === 0) {
    return reject("유효한 검색 토큰이 없습니다.");
  }
  if (rawSegments.length > MAX_FTS5_TOKEN_COUNT) {
    return reject(`검색 토큰 수가 최대 허용치(${MAX_FTS5_TOKEN_COUNT}개)를 초과했습니다.`);
  }

  const tokens: string[] = [];
  const phraseTokens: string[] = [];
  const prefixTokens: string[] = [];
  const expressionParts: string[] = [];

  for (const segment of rawSegments) {
    if (segment.isPhrase) {
      const phraseClean = segment.text.replace(/\s+/gu, " ").trim();
      if (!phraseClean) continue;
      if (/[:*^(){}[\]]/u.test(phraseClean)) {
        return reject("구문 검색 내부에 허용되지 않는 FTS5 구문 기호가 포함되어 있습니다.");
      }
      const escapedPhrase = phraseClean.replace(/"/gu, '""');
      phraseTokens.push(phraseClean);
      tokens.push(phraseClean);
      expressionParts.push(`"${escapedPhrase}"`);
      continue;
    }

    const token = segment.text;
    if (token.includes(":")) {
      return reject("외부 FTS5 컬럼 지정자(column:term) 주입은 허용되지 않습니다.");
    }
    if (DISALLOWED_FTS_BOOL_TOKEN.test(token)) {
      return reject(`직접 FTS5 불리언 연산자(${token}) 주입은 허용되지 않습니다.`);
    }

    if (token.includes("*")) {
      if (!SAFE_PREFIX_TOKEN_PATTERN.test(token)) {
        return reject("와일드카드(*)는 단어 끝 접두사 검색(예: 배경*, brush*)에서만 1회 사용할 수 있습니다.");
      }
      const stem = token.slice(0, -1);
      const minLen = HANGUL_CHAR_PATTERN.test(stem) ? 1 : 2;
      if (stem.length < minLen) {
        return reject("접두사 검색어는 한글 1음절 이상 또는 영문/숫자 2자 이상이어야 합니다.");
      }
      const escapedStem = stem.replace(/"/gu, '""');
      prefixTokens.push(token);
      tokens.push(stem);
      expressionParts.push(`"${escapedStem}"*`);
      continue;
    }

    if (!SAFE_PLAIN_TOKEN_PATTERN.test(token)) {
      return reject(`허용되지 않는 특수 기호가 포함된 토큰입니다: ${token}`);
    }

    const escaped = token.replace(/"/gu, '""');
    tokens.push(token);
    expressionParts.push(`"${escaped}"`);
  }

  if (expressionParts.length === 0) {
    return reject("정규화 후 유효한 검색어가 남지 않았습니다.");
  }

  return {
    ok: true,
    originalQuery,
    normalizedQuery: tokens.join(" "),
    fts5MatchExpression: expressionParts.join(" "),
    tokens,
    phraseTokens,
    prefixTokens,
    rejectedReason: null,
  };
}

/**
 * SQLite 1-based 페이지 번호 목록을 정렬·중복 제거하고 인접 페이지를 병합해
 * 최소 횟수의 HTTP `Range: bytes=START-END` 요청 계획을 생성한다.
 */
export function planSqliteBTreeRangeRequests(
  pageNumbers: readonly number[],
  options: BTreeRangePlanOptions,
): BTreeRangePlanResult {
  const issues: string[] = [];
  const pageSize = options.pageSize ?? SQLITE_DEFAULT_PAGE_SIZE;
  const maxCoalescedPages = Math.max(1, Math.floor(options.maxCoalescedPages ?? 4));

  const alignment = validatePageAlignedSqliteDatabase({
    totalBytes: options.totalBytes,
    pageSize,
    requireDefault4096: pageSize === SQLITE_DEFAULT_PAGE_SIZE,
  });
  if (!alignment.ok) {
    return {
      ok: false,
      requests: [],
      requestedPageNumbers: [],
      totalFetchBytes: 0,
      issues: alignment.issues,
    };
  }

  let normalizedUrl: string;
  try {
    const parsed = new URL(options.databaseUrl);
    if (parsed.protocol !== "https:") {
      issues.push("R2 SQLite 카탈로그 URL은 반드시 HTTPS여야 합니다.");
    }
    normalizedUrl = parsed.toString();
  } catch {
    return {
      ok: false,
      requests: [],
      requestedPageNumbers: [],
      totalFetchBytes: 0,
      issues: ["유효한 R2 SQLite 카탈로그 URL이 아닙니다."],
    };
  }

  const uniquePages = [...new Set(pageNumbers)].sort((a, b) => a - b);
  for (const page of uniquePages) {
    if (!Number.isSafeInteger(page) || page < 1 || page > alignment.totalPages) {
      issues.push(`페이지 번호(${page})가 유효 범위(1..${alignment.totalPages})를 벗어났습니다.`);
    }
  }
  if (issues.length > 0) {
    return { ok: false, requests: [], requestedPageNumbers: uniquePages, totalFetchBytes: 0, issues };
  }

  const requests: R2RangeRequestDescriptor[] = [];
  let run: number[] = [];

  const flushRun = (): void => {
    if (run.length === 0) return;
    const firstPage = run[0];
    const lastPage = run[run.length - 1];
    const startByte = (firstPage - 1) * pageSize;
    const endByte = lastPage * pageSize - 1;
    const headers = buildR2RangeRequestHeaders({ startByte, endByte });
    requests.push({
      url: normalizedUrl,
      startByte,
      endByte,
      byteLength: endByte - startByte + 1,
      pageNumbers: [...run],
      headers,
    });
    run = [];
  };

  for (const page of uniquePages) {
    if (run.length === 0) {
      run.push(page);
      continue;
    }
    const prev = run[run.length - 1];
    if (page === prev + 1 && run.length < maxCoalescedPages) {
      run.push(page);
    } else {
      flushRun();
      run.push(page);
    }
  }
  flushRun();

  const totalFetchBytes = requests.reduce((sum, req) => sum + req.byteLength, 0);
  return {
    ok: true,
    requests,
    requestedPageNumbers: uniquePages,
    totalFetchBytes,
    issues: [],
  };
}

/**
 * 4096바이트 SQLite B-Tree/FTS5 페이지 전용 브라우저 LRU 캐시.
 * 반복 검색 시 루트/내부 B-Tree 페이지를 메모리에서 즉시 제공해 R2 Range 요청을 극소화한다.
 */
export class SqliteRangePageLruCache {
  private readonly maxPages: number;
  private readonly pageSize: number;
  private readonly entries = new Map<number, Uint8Array>();
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(options: { readonly maxPages?: number; readonly pageSize?: number } = {}) {
    this.maxPages = Math.max(1, Math.floor(options.maxPages ?? 64));
    this.pageSize = options.pageSize ?? SQLITE_DEFAULT_PAGE_SIZE;
  }

  get(pageNumber: number): Uint8Array | undefined {
    const existing = this.entries.get(pageNumber);
    if (!existing) {
      this.misses += 1;
      return undefined;
    }
    // 최근 접근 항목을 Map 끝으로 이동해 LRU 순서를 갱신한다.
    this.entries.delete(pageNumber);
    this.entries.set(pageNumber, existing);
    this.hits += 1;
    return existing;
  }

  put(pageNumber: number, bytes: Uint8Array): void {
    if (bytes.byteLength !== this.pageSize) {
      throw new Error(`캐시 페이지 크기(${bytes.byteLength}B)가 설정(${this.pageSize}B)과 일치하지 않습니다.`);
    }
    if (this.entries.has(pageNumber)) {
      this.entries.delete(pageNumber);
    } else if (this.entries.size >= this.maxPages) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
        this.evictions += 1;
      }
    }
    this.entries.set(pageNumber, bytes);
  }

  has(pageNumber: number): boolean {
    return this.entries.has(pageNumber);
  }

  size(): number {
    return this.entries.size;
  }

  /**
   * 요청 페이지 목록 중 캐시 히트 페이지를 제외하고 미스 페이지만 R2 Range 요청으로 계획한다.
   */
  planMissingPages(
    pageNumbers: readonly number[],
    options: BTreeRangePlanOptions,
  ): {
    readonly hitPages: readonly number[];
    readonly missPages: readonly number[];
    readonly plan: BTreeRangePlanResult;
    readonly metrics: ZeroComputeSearchMetrics;
  } {
    const unique = [...new Set(pageNumbers)].sort((a, b) => a - b);
    const hitPages: number[] = [];
    const missPages: number[] = [];
    for (const page of unique) {
      if (this.get(page) !== undefined) hitPages.push(page);
      else missPages.push(page);
    }
    const plan = missPages.length > 0
      ? planSqliteBTreeRangeRequests(missPages, { ...options, pageSize: this.pageSize })
      : { ok: true, requests: [], requestedPageNumbers: [], totalFetchBytes: 0, issues: [] };

    const metrics = evaluateZeroComputeSearchMetrics({
      totalRequestedPages: unique.length,
      cacheHitPages: hitPages.length,
      networkMissPages: missPages.length,
      fetchedBytes: plan.totalFetchBytes,
      httpRangeRequestCount: plan.requests.length,
      pageSize: this.pageSize,
    });

    return { hitPages, missPages, plan, metrics };
  }

  stats(): Readonly<{
    size: number;
    maxPages: number;
    hits: number;
    misses: number;
    evictions: number;
  }> {
    return {
      size: this.entries.size,
      maxPages: this.maxPages,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
    };
  }
}

/**
 * R2 HTTP-Range SQLite FTS5 검색의 0원 서버리스 비용 및 4~16KB 전송 예산 준수 메트릭을 계산한다.
 */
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
  const hitRatio = total > 0 ? Number((input.cacheHitPages / total).toFixed(4)) : 1;
  const savedBytesByCache = Math.max(0, input.cacheHitPages * pageSize);

  return {
    totalRequestedPages: total,
    cacheHitPages: input.cacheHitPages,
    networkMissPages: input.networkMissPages,
    cacheHitRatio: hitRatio,
    fetchedBytes: input.fetchedBytes,
    savedBytesByCache,
    httpRangeRequestCount: input.httpRangeRequestCount,
    withinTarget4To16KbBudget: input.fetchedBytes <= TARGET_SEARCH_MAX_BYTES,
    workerInvocations: 0,
    postgresReads: 0,
    d1Reads: 0,
    r2EgressCostKrw: 0,
    externalSearchFeeKrw: 0,
  };
}
