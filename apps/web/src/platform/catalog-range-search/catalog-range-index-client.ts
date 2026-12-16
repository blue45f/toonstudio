import {
  decodeCatalogRangePostings,
  decodeCatalogRangeRows,
  findCatalogRangePostingChunk,
  findCatalogRangeRowChunk,
  parseCatalogRangeIndexManifest,
  type CatalogRangeIndexManifest,
} from "./catalog-range-index-format";
import {
  collectHangulIndexKeys,
  matchesHangulAlternative,
  planHangulSearch,
  type HangulSearchAlternative,
} from "./hangul-search-grams";

import type { Title } from "@/shared/lib/types";

/**
 * 브라우저에서 R2 Range 색인을 읽어 2음절·초성 검색을 서버 없이 끝낸다.
 *
 * - 매니페스트는 한 번 읽고 기억한다. 404·형식 오류면 일정 시간 "사용 불가"로 기억해 같은 세션에서
 *   불필요한 Worker 호출(무료 일일 한도)을 만들지 않는다.
 * - 청크는 `Range: bytes=a-b`로만 받는다. `206` + `Content-Range`가 요청과 정확히 맞아야 하며, 서버가
 *   Range를 무시하고 `200`을 주면 작은 객체일 때만 잘라 쓰고 큰 객체는 거부한다(수 MB 전체 다운로드 방지).
 * - 가까운 청크는 한 요청으로 합치고(간격 ≤ 4 KiB, 합계 ≤ 128 KiB), 받은 청크는 바이트 예산 LRU에 둔다.
 */

export const CATALOG_RANGE_MANIFEST_URL = "/assets/search/catalog-range-manifest.json";
const DEFAULT_CACHE_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_VERIFIED_CANDIDATES = 480;
const DEFAULT_UNAVAILABLE_COOLDOWN_MS = 10 * 60 * 1000;
const COALESCE_GAP_BYTES = 4 * 1024;
const COALESCE_MAX_BYTES = 128 * 1024;
const MAX_SINGLE_CHUNK_BYTES = 2 * 1024 * 1024;
const FULL_BODY_FALLBACK_MAX_BYTES = 256 * 1024;
const MAX_PARALLEL_RANGE_REQUESTS = 4;

export interface CatalogRangeSearchClientOptions {
  readonly manifestUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly maxCacheBytes?: number;
  readonly maxVerifiedCandidates?: number;
  readonly unavailableCooldownMs?: number;
  readonly now?: () => number;
}

export interface CatalogRangeSearchRequest {
  readonly page: number;
  readonly pageSize: number;
  readonly signal?: AbortSignal;
}

export interface CatalogRangeSearchPage {
  readonly items: Title[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  /** 이 질의에 쓴 Range 요청 수(관측·테스트용). */
  readonly rangeRequests: number;
}

export interface CatalogRangeSearchClient {
  /** 색인으로 처리할 수 없는 질의는 `null`. 색인 장애는 예외로 알린다(호출자가 API로 폴백). */
  search(query: string, request: CatalogRangeSearchRequest): Promise<CatalogRangeSearchPage | null>;
}

export class CatalogRangeSearchUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogRangeSearchUnavailableError";
  }
}

type CatalogRangeSearchFieldSource = Pick<Title, "title" | "altTitles" | "author" | "artist" | "genres" | "tags">;

/**
 * 색인 키를 만드는 필드와 최종 검증 필드는 반드시 같아야 한다. 서버 검색처럼 장르·태그("로맨스", "회빙환")도
 * 포함하지만, 길이가 긴 소개글(synopsis)은 게시 목록을 부풀리므로 넣지 않는다.
 */
export function catalogRangeSearchFields(title: CatalogRangeSearchFieldSource): string[] {
  return [
    title.title,
    ...(title.altTitles ?? []),
    title.author,
    ...(title.artist ? [title.artist] : []),
    ...title.genres,
    ...title.tags,
  ];
}

export function collectCatalogRangeTitleKeys(title: CatalogRangeSearchFieldSource): Set<string> {
  const keys = new Set<string>();
  for (const field of catalogRangeSearchFields(title)) collectHangulIndexKeys(field, keys);
  return keys;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

/** R2 행은 신뢰 경계 밖이다. 카드 렌더링이 의존하는 필드를 확인한 뒤에만 `Title`로 다룬다. */
export function isCatalogRangeTitleRow(value: unknown): value is Title {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && row.id.length > 0
    && typeof row.slug === "string"
    && (row.type === "webtoon" || row.type === "webnovel")
    && typeof row.title === "string"
    && typeof row.author === "string"
    && (row.artist === undefined || typeof row.artist === "string")
    && (row.altTitles === undefined || isStringArray(row.altTitles))
    && isStringArray(row.genres)
    && isStringArray(row.tags)
    && typeof row.synopsis === "string"
    && isStringArray(row.cover) && row.cover.length === 2
    && typeof row.status === "string"
    && typeof row.ageRating === "string"
    && typeof row.releaseYear === "number"
    && Array.isArray(row.availability)
    && typeof row.stats === "object" && row.stats !== null;
}

interface ByteSpan {
  readonly offset: number;
  readonly length: number;
}

class ChunkLruCache {
  private readonly entries = new Map<number, Uint8Array>();
  private bytes = 0;
  constructor(private readonly budget: number) {}

  get(offset: number): Uint8Array | undefined {
    const value = this.entries.get(offset);
    if (!value) return undefined;
    this.entries.delete(offset);
    this.entries.set(offset, value);
    return value;
  }

  set(offset: number, value: Uint8Array): void {
    const previous = this.entries.get(offset);
    if (previous) {
      this.bytes -= previous.byteLength;
      this.entries.delete(offset);
    }
    this.entries.set(offset, value);
    this.bytes += value.byteLength;
    while (this.bytes > this.budget && this.entries.size > 1) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.bytes -= this.entries.get(oldest.value)?.byteLength ?? 0;
      this.entries.delete(oldest.value);
    }
  }
}

/** 정렬된 청크 목록을 요청 단위로 묶는다. */
export function coalesceCatalogRangeSpans(spans: readonly ByteSpan[]): ByteSpan[][] {
  const sorted = [...new Map(spans.map((span) => [span.offset, span])).values()]
    .sort((left, right) => left.offset - right.offset);
  const groups: ByteSpan[][] = [];
  for (const span of sorted) {
    const group = groups.at(-1);
    const first = group?.[0];
    const last = group?.at(-1);
    if (group && first && last) {
      const gap = span.offset - (last.offset + last.length);
      const merged = span.offset + span.length - first.offset;
      if (gap >= 0 && gap <= COALESCE_GAP_BYTES && merged <= COALESCE_MAX_BYTES) {
        group.push(span);
        continue;
      }
    }
    groups.push([span]);
  }
  return groups;
}

const CONTENT_RANGE = /^bytes (\d+)-(\d+)\/(\d+|\*)$/u;

function intersectSorted(lists: readonly (readonly number[])[]): number[] {
  if (lists.length === 0) return [];
  const ordered = [...lists].sort((left, right) => left.length - right.length);
  let result = [...ordered[0]!];
  for (const list of ordered.slice(1)) {
    const next: number[] = [];
    let cursor = 0;
    for (const value of result) {
      while (cursor < list.length && list[cursor]! < value) cursor += 1;
      if (list[cursor] === value) next.push(value);
    }
    result = next;
    if (result.length === 0) break;
  }
  return result;
}

function abortError(): Error {
  try {
    return new DOMException("The operation was aborted.", "AbortError");
  } catch {
    const error = new Error("The operation was aborted.");
    error.name = "AbortError";
    return error;
  }
}

export function createCatalogRangeSearchClient(
  options: CatalogRangeSearchClientOptions = {},
): CatalogRangeSearchClient {
  const manifestUrl = options.manifestUrl ?? CATALOG_RANGE_MANIFEST_URL;
  const fetchImpl = options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  const cache = new ChunkLruCache(options.maxCacheBytes ?? DEFAULT_CACHE_BYTES);
  const maxVerified = options.maxVerifiedCandidates ?? DEFAULT_MAX_VERIFIED_CANDIDATES;
  const cooldownMs = options.unavailableCooldownMs ?? DEFAULT_UNAVAILABLE_COOLDOWN_MS;
  const now = options.now ?? Date.now;
  let manifestPromise: Promise<CatalogRangeIndexManifest> | null = null;
  let unavailableUntil = 0;

  function loadManifest(): Promise<CatalogRangeIndexManifest> {
    if (now() < unavailableUntil) {
      return Promise.reject(new CatalogRangeSearchUnavailableError("catalog range index cooling down"));
    }
    manifestPromise ??= (async () => {
      const response = await fetchImpl(manifestUrl, { cache: "default", credentials: "same-origin" });
      if (!response.ok) throw new CatalogRangeSearchUnavailableError(`manifest ${response.status}`);
      const manifest = parseCatalogRangeIndexManifest(await response.json());
      if (!manifest) throw new CatalogRangeSearchUnavailableError("manifest schema mismatch");
      return manifest;
    })().catch((error: unknown) => {
      manifestPromise = null;
      unavailableUntil = now() + cooldownMs;
      throw error;
    });
    return manifestPromise;
  }

  async function fetchGroup(
    manifest: CatalogRangeIndexManifest,
    group: readonly ByteSpan[],
    signal: AbortSignal | undefined,
    into: Map<number, Uint8Array>,
  ): Promise<void> {
    const start = group[0]!.offset;
    const last = group.at(-1)!;
    const end = last.offset + last.length - 1;
    const response = await fetchImpl(manifest.objectPath, {
      headers: { range: `bytes=${start}-${end}` },
      cache: "default",
      credentials: "same-origin",
      ...(signal ? { signal } : {}),
    });
    let body: Uint8Array;
    if (response.status === 206) {
      const match = CONTENT_RANGE.exec(response.headers.get("content-range") ?? "");
      if (!match || Number(match[1]) !== start || Number(match[2]) !== end
        || (match[3] !== "*" && Number(match[3]) !== manifest.objectBytes)) {
        await response.body?.cancel();
        throw new CatalogRangeSearchUnavailableError("content-range mismatch");
      }
      body = new Uint8Array(await response.arrayBuffer());
      if (body.byteLength !== end - start + 1) throw new CatalogRangeSearchUnavailableError("short range body");
    } else if (response.status === 200 && manifest.objectBytes <= FULL_BODY_FALLBACK_MAX_BYTES) {
      const whole = new Uint8Array(await response.arrayBuffer());
      if (whole.byteLength !== manifest.objectBytes) throw new CatalogRangeSearchUnavailableError("object size mismatch");
      body = whole.subarray(start, end + 1);
    } else {
      await response.body?.cancel();
      throw new CatalogRangeSearchUnavailableError(`range request rejected (${response.status})`);
    }
    for (const span of group) {
      const chunk = body.slice(span.offset - start, span.offset - start + span.length);
      cache.set(span.offset, chunk);
      into.set(span.offset, chunk);
    }
  }

  async function readSpans(
    manifest: CatalogRangeIndexManifest,
    spans: readonly ByteSpan[],
    signal: AbortSignal | undefined,
  ): Promise<{ readonly chunks: Map<number, Uint8Array>; readonly requests: number }> {
    if (spans.some((span) => span.length > MAX_SINGLE_CHUNK_BYTES)) {
      throw new CatalogRangeSearchUnavailableError("index chunk exceeds the client budget");
    }
    const chunks = new Map<number, Uint8Array>();
    const missing: ByteSpan[] = [];
    for (const span of spans) {
      const cached = cache.get(span.offset);
      if (cached) chunks.set(span.offset, cached);
      else missing.push(span);
    }
    const groups = coalesceCatalogRangeSpans(missing);
    for (let index = 0; index < groups.length; index += MAX_PARALLEL_RANGE_REQUESTS) {
      if (signal?.aborted) throw abortError();
      await Promise.all(groups.slice(index, index + MAX_PARALLEL_RANGE_REQUESTS)
        .map((group) => fetchGroup(manifest, group, signal, chunks)));
    }
    return { chunks, requests: groups.length };
  }

  async function readRows(
    manifest: CatalogRangeIndexManifest,
    docIds: readonly number[],
    signal: AbortSignal | undefined,
  ): Promise<{ readonly rows: Map<number, Title>; readonly requests: number }> {
    const descriptors = new Map<number, NonNullable<ReturnType<typeof findCatalogRangeRowChunk>>>();
    for (const docId of docIds) {
      const descriptor = findCatalogRangeRowChunk(manifest.rowChunks, docId);
      if (!descriptor) throw new CatalogRangeSearchUnavailableError(`row ${docId} outside directory`);
      descriptors.set(descriptor.offset, descriptor);
    }
    const { chunks, requests } = await readSpans(manifest, [...descriptors.values()], signal);
    const wanted = new Set(docIds);
    const rows = new Map<number, Title>();
    for (const descriptor of descriptors.values()) {
      for (const [docId, row] of decodeCatalogRangeRows(chunks.get(descriptor.offset)!, descriptor)) {
        if (!wanted.has(docId)) continue;
        if (!isCatalogRangeTitleRow(row)) throw new CatalogRangeSearchUnavailableError(`row ${docId} is not a title`);
        rows.set(docId, row);
      }
    }
    return { rows, requests };
  }

  async function verifyAlternative(
    manifest: CatalogRangeIndexManifest,
    alternative: HangulSearchAlternative,
    candidates: readonly number[],
    signal: AbortSignal | undefined,
  ): Promise<{ readonly matches: number[]; readonly requests: number }> {
    const { rows, requests } = await readRows(manifest, candidates, signal);
    const matches = candidates.filter((docId) => {
      const row = rows.get(docId);
      return row !== undefined
        && catalogRangeSearchFields(row).some((field) => matchesHangulAlternative(field, alternative));
    });
    return { matches, requests };
  }

  return {
    async search(query, request) {
      const plan = planHangulSearch(query);
      if (!plan) return null;
      const manifest = await loadManifest();
      const allKeys = new Set(plan.alternatives.flatMap((alternative) => alternative.keys));
      const spans = new Map<number, ByteSpan>();
      for (const key of allKeys) {
        const chunk = findCatalogRangePostingChunk(manifest.postingChunks, key);
        if (chunk) spans.set(chunk.offset, chunk);
      }
      const postingRead = await readSpans(manifest, [...spans.values()], request.signal);
      let rangeRequests = postingRead.requests;
      const postings = new Map<string, readonly number[]>();
      for (const chunk of postingRead.chunks.values()) {
        for (const [key, ids] of decodeCatalogRangePostings(chunk, allKeys, manifest.docCount)) postings.set(key, ids);
      }

      const matched = new Set<number>();
      for (const [index, alternative] of plan.alternatives.entries()) {
        const candidates = intersectSorted(alternative.keys.map((key) => postings.get(key) ?? []));
        if (alternative.exact) {
          for (const docId of candidates) matched.add(docId);
          continue;
        }
        if (candidates.length > maxVerified) {
          // 주 대안이 너무 넓으면 서버 검색이 더 정확하다. 받침 분리 보조 대안은 조용히 생략한다.
          if (index === 0) return null;
          continue;
        }
        const verified = await verifyAlternative(manifest, alternative, candidates, request.signal);
        rangeRequests += verified.requests;
        for (const docId of verified.matches) matched.add(docId);
      }

      const ordered = [...matched].sort((left, right) => left - right);
      const startIndex = (request.page - 1) * request.pageSize;
      const pageIds = ordered.slice(startIndex, startIndex + request.pageSize);
      const pageRows = pageIds.length > 0 ? await readRows(manifest, pageIds, request.signal) : null;
      rangeRequests += pageRows?.requests ?? 0;
      return {
        items: pageIds.flatMap((docId) => {
          const row = pageRows?.rows.get(docId);
          return row ? [row] : [];
        }),
        total: ordered.length,
        page: request.page,
        pageSize: request.pageSize,
        rangeRequests,
      };
    },
  };
}
