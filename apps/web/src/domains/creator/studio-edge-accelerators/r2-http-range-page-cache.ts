/**
 * `${url}|${etag}|${pageNumber}` 네임스페이스 키 기반 R2 SQLite 페이지 LRU 캐시.
 * - ETag 변경 시 해당 URL의 이전 버전 페이지를 자동 플러시하고 `If-Range: <etag>`와 연동한다.
 * - `maxPages`/`pageSize`/`pageNumber` 양의 안전 정수 검증 및 `bytes.slice()` 방어적 복사를 강제한다.
 */
import {
  SQLITE_DEFAULT_PAGE_SIZE,
  VALID_SQLITE_PAGE_SIZES,
  evaluateZeroComputeSearchMetrics,
  normalizeR2Etag,
  planSqliteBTreeRangeRequests,
  type BTreeRangePlanOptions,
  type BTreeRangePlanResult,
  type ZeroComputeSearchMetrics,
} from "./r2-http-range-sqlite-fts5";

function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

export class SqliteRangePageLruCache {
  private readonly maxPages: number;
  private readonly pageSize: number;
  private readonly entries = new Map<string, Uint8Array>();
  private readonly activeEtagByUrl = new Map<string, string>();
  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private etagFlushes = 0;

  constructor(options: { readonly maxPages?: number; readonly pageSize?: number } = {}) {
    const maxPages = options.maxPages ?? 64;
    const pageSize = options.pageSize ?? SQLITE_DEFAULT_PAGE_SIZE;
    if (!isPositiveSafeInt(maxPages)) throw new Error("maxPages는 양의 안전 정수여야 합니다.");
    if (!isPositiveSafeInt(pageSize) || !VALID_SQLITE_PAGE_SIZES.includes(pageSize as (typeof VALID_SQLITE_PAGE_SIZES)[number])) {
      throw new Error("pageSize는 유효한 양의 SQLite 페이지 크기여야 합니다.");
    }
    this.maxPages = maxPages;
    this.pageSize = pageSize;
  }

  private buildKey(databaseUrl: string, etag: string, pageNumber: number): string {
    if (!isPositiveSafeInt(pageNumber)) throw new Error(`유효하지 않은 페이지 번호입니다: ${String(pageNumber)}`);
    const normalizedUrl = new URL(databaseUrl).toString();
    const normalizedEtag = normalizeR2Etag(etag);
    if (!normalizedEtag) throw new Error("캐시 키 생성에는 유효한 ETag가 필수입니다.");
    return `${normalizedUrl}|${normalizedEtag}|${pageNumber}`;
  }

  /** 지정 URL의 ETag가 변경되면 이전 버전의 모든 캐시 페이지를 즉시 플러시한다. */
  syncEtag(databaseUrl: string, etag: string): number {
    const normalizedUrl = new URL(databaseUrl).toString();
    const normalizedEtag = normalizeR2Etag(etag);
    if (!normalizedEtag) throw new Error("유효한 ETag가 필요합니다.");
    const previous = this.activeEtagByUrl.get(normalizedUrl);
    if (previous && previous !== normalizedEtag) {
      let flushed = 0;
      const prefix = `${normalizedUrl}|`;
      for (const key of [...this.entries.keys()]) {
        if (key.startsWith(prefix)) {
          this.entries.delete(key);
          flushed += 1;
        }
      }
      this.etagFlushes += flushed;
      this.activeEtagByUrl.set(normalizedUrl, normalizedEtag);
      return flushed;
    }
    this.activeEtagByUrl.set(normalizedUrl, normalizedEtag);
    return 0;
  }

  get(databaseUrl: string, etag: string, pageNumber: number): Uint8Array | undefined {
    const key = this.buildKey(databaseUrl, etag, pageNumber);
    const existing = this.entries.get(key);
    if (!existing) {
      this.misses += 1;
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, existing);
    this.hits += 1;
    return existing.slice();
  }

  put(databaseUrl: string, etag: string, pageNumber: number, bytes: Uint8Array): void {
    if (bytes.byteLength !== this.pageSize) {
      throw new Error(`캐시 페이지 크기(${bytes.byteLength}B)가 설정(${this.pageSize}B)과 일치하지 않습니다.`);
    }
    this.syncEtag(databaseUrl, etag);
    const key = this.buildKey(databaseUrl, etag, pageNumber);
    const ownedCopy = bytes.slice();
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxPages) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
        this.evictions += 1;
      }
    }
    this.entries.set(key, ownedCopy);
  }

  has(databaseUrl: string, etag: string, pageNumber: number): boolean {
    return this.entries.has(this.buildKey(databaseUrl, etag, pageNumber));
  }

  size(): number {
    return this.entries.size;
  }

  planMissingPages(
    pageNumbers: readonly number[],
    options: BTreeRangePlanOptions & { readonly etag: string },
  ): {
    readonly hitPages: readonly number[];
    readonly missPages: readonly number[];
    readonly flushedStalePages: number;
    readonly plan: BTreeRangePlanResult;
    readonly metrics: ZeroComputeSearchMetrics;
  } {
    const flushedStalePages = this.syncEtag(options.databaseUrl, options.etag);
    const unique = [...new Set(pageNumbers)].sort((a, b) => a - b);
    const hitPages: number[] = [];
    const missPages: number[] = [];
    for (const page of unique) {
      if (this.get(options.databaseUrl, options.etag, page) !== undefined) hitPages.push(page);
      else missPages.push(page);
    }
    const plan = missPages.length > 0
      ? planSqliteBTreeRangeRequests(missPages, { ...options, pageSize: this.pageSize })
      : { ok: true, requests: [], requestedPageNumbers: [], totalFetchBytes: 0, issues: [] };

    return {
      hitPages,
      missPages,
      flushedStalePages,
      plan,
      metrics: evaluateZeroComputeSearchMetrics({
        totalRequestedPages: unique.length,
        cacheHitPages: hitPages.length,
        networkMissPages: missPages.length,
        fetchedBytes: plan.totalFetchBytes,
        httpRangeRequestCount: plan.requests.length,
        pageSize: this.pageSize,
      }),
    };
  }

  stats(): Readonly<{ size: number; maxPages: number; hits: number; misses: number; evictions: number; etagFlushes: number }> {
    return { size: this.entries.size, maxPages: this.maxPages, hits: this.hits, misses: this.misses, evictions: this.evictions, etagFlushes: this.etagFlushes };
  }
}
