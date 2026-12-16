/**
 * R2 `206 Partial Content`로 부분 읽기하는 카탈로그 검색 색인 형식(v1).
 *
 * 하나의 콘텐츠 주소 객체(`/assets/search/catalog-range-<sha256>.bin`)가 두 구역을 담는다.
 *
 * 1. 게시 목록 청크: `varint keyBytes · key(UTF-8) · varint count · varint docIdDelta…` 항목이 키 사전순으로
 *    이어진다. 문서 ID는 인기순 순위라 작은 ID가 더 인기 있는 작품이고, 교집합 결과를 그대로 자르면
 *    관련도(인기) 순 첫 페이지가 된다.
 * 2. 행 청크: 연속 문서 ID의 `varint jsonBytes · Title JSON` 행.
 *
 * 작은 JSON 매니페스트(`catalog-range-manifest.json`)가 청크 디렉터리(키 범위·문서 범위 → 바이트 범위)를
 * 갖고 있어, 질의 하나는 매니페스트 1회 + 게시 목록 청크 1~N개 + 행 청크 몇 개의 Range 요청으로 끝난다.
 * 6만 편 전체 SQLite/JSON을 Static Assets(파일당 25 MiB·배포당 2만 개)에 밀어 넣지 않는다.
 */

export const CATALOG_RANGE_INDEX_SCHEMA = "toonstudio.catalog-range-index.v1";
export const CATALOG_RANGE_INDEX_OBJECT_PATTERN = /^\/assets\/search\/catalog-range-[a-f0-9]{64}\.bin$/u;
export const CATALOG_RANGE_DEFAULT_CHUNK_BYTES = 16 * 1024;
const MAX_MANIFEST_CHUNKS = 65_536;
const MAX_KEY_BYTES = 255;

export interface CatalogRangePostingChunk {
  readonly first: string;
  readonly last: string;
  readonly offset: number;
  readonly length: number;
}

export interface CatalogRangeRowChunk {
  readonly firstDoc: number;
  readonly lastDoc: number;
  readonly offset: number;
  readonly length: number;
}

export interface CatalogRangeIndexManifest {
  readonly schema: typeof CATALOG_RANGE_INDEX_SCHEMA;
  readonly objectPath: string;
  readonly objectBytes: number;
  readonly docCount: number;
  readonly postingChunks: readonly CatalogRangePostingChunk[];
  readonly rowChunks: readonly CatalogRangeRowChunk[];
}

export interface CatalogRangeIndexDocument {
  /** 행으로 저장할 JSON 값(앱의 `Title`). */
  readonly row: unknown;
  /** 이 문서에서 나온 색인 키(`collectHangulIndexKeys`). */
  readonly keys: ReadonlySet<string>;
}

export interface EncodedCatalogRangeIndex {
  readonly bytes: Uint8Array;
  /** `objectPath`는 호출자가 `bytes`의 SHA-256으로 채운다. */
  readonly manifest: Omit<CatalogRangeIndexManifest, "objectPath">;
}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

class ByteWriter {
  private chunks: Uint8Array[] = [];
  private pending: number[] = [];
  length = 0;

  varint(value: number): void {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError("varint must be a non-negative safe integer");
    let remaining = value;
    while (remaining >= 0x80) {
      this.pending.push((remaining % 0x80) | 0x80);
      remaining = Math.floor(remaining / 0x80);
      this.length += 1;
    }
    this.pending.push(remaining);
    this.length += 1;
  }

  bytes(value: Uint8Array): void {
    this.flushPending();
    this.chunks.push(value);
    this.length += value.byteLength;
  }

  finish(): Uint8Array {
    this.flushPending();
    const out = new Uint8Array(this.length);
    let cursor = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, cursor);
      cursor += chunk.byteLength;
    }
    return out;
  }

  private flushPending(): void {
    if (this.pending.length === 0) return;
    this.chunks.push(Uint8Array.from(this.pending));
    this.pending = [];
  }
}

export class CatalogRangeIndexFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogRangeIndexFormatError";
  }
}

/** 정렬 비교는 런타임과 빌드가 같아야 하므로 UTF-16 코드 단위 사전순으로 고정한다. */
export function compareCatalogRangeKeys(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function encodePostingEntry(writer: ByteWriter, key: string, docIds: readonly number[]): void {
  const keyBytes = TEXT_ENCODER.encode(key);
  if (keyBytes.byteLength === 0 || keyBytes.byteLength > MAX_KEY_BYTES) {
    throw new CatalogRangeIndexFormatError(`index key out of bounds: ${key}`);
  }
  writer.varint(keyBytes.byteLength);
  writer.bytes(keyBytes);
  writer.varint(docIds.length);
  let previous = 0;
  for (const [position, docId] of docIds.entries()) {
    writer.varint(position === 0 ? docId : docId - previous);
    previous = docId;
  }
}

/**
 * 빌드 시점 인코더. `documents` 순서가 곧 인기 순위(문서 ID)다. 같은 입력은 항상 같은 바이트를 만든다.
 */
export function encodeCatalogRangeIndex(
  documents: readonly CatalogRangeIndexDocument[],
  chunkBytes: number = CATALOG_RANGE_DEFAULT_CHUNK_BYTES,
): EncodedCatalogRangeIndex {
  const postings = new Map<string, number[]>();
  for (const [docId, document] of documents.entries()) {
    for (const key of document.keys) {
      const list = postings.get(key);
      if (list) list.push(docId);
      else postings.set(key, [docId]);
    }
  }
  const sortedKeys = [...postings.keys()].sort(compareCatalogRangeKeys);
  const parts: Uint8Array[] = [];
  let offset = 0;
  const postingChunks: CatalogRangePostingChunk[] = [];
  let chunkWriter = new ByteWriter();
  let chunkFirst: string | null = null;
  let chunkLast = "";
  const closePostingChunk = () => {
    if (chunkFirst === null) return;
    const bytes = chunkWriter.finish();
    postingChunks.push({ first: chunkFirst, last: chunkLast, offset, length: bytes.byteLength });
    parts.push(bytes);
    offset += bytes.byteLength;
    chunkWriter = new ByteWriter();
    chunkFirst = null;
  };
  for (const key of sortedKeys) {
    encodePostingEntry(chunkWriter, key, postings.get(key) ?? []);
    chunkFirst ??= key;
    chunkLast = key;
    if (chunkWriter.length >= chunkBytes) closePostingChunk();
  }
  closePostingChunk();

  const rowChunks: CatalogRangeRowChunk[] = [];
  let rowWriter = new ByteWriter();
  let firstDoc = 0;
  const closeRowChunk = (lastDoc: number) => {
    if (lastDoc < firstDoc) return;
    const bytes = rowWriter.finish();
    rowChunks.push({ firstDoc, lastDoc, offset, length: bytes.byteLength });
    parts.push(bytes);
    offset += bytes.byteLength;
    rowWriter = new ByteWriter();
    firstDoc = lastDoc + 1;
  };
  for (const [docId, document] of documents.entries()) {
    const json = TEXT_ENCODER.encode(JSON.stringify(document.row));
    rowWriter.varint(json.byteLength);
    rowWriter.bytes(json);
    if (rowWriter.length >= chunkBytes) closeRowChunk(docId);
  }
  closeRowChunk(documents.length - 1);

  const bytes = new Uint8Array(offset);
  let cursor = 0;
  for (const part of parts) {
    bytes.set(part, cursor);
    cursor += part.byteLength;
  }
  return {
    bytes,
    manifest: {
      schema: CATALOG_RANGE_INDEX_SCHEMA,
      objectBytes: bytes.byteLength,
      docCount: documents.length,
      postingChunks,
      rowChunks,
    },
  };
}

class ByteReader {
  cursor = 0;
  constructor(private readonly view: Uint8Array) {}

  get done(): boolean {
    return this.cursor >= this.view.byteLength;
  }

  varint(): number {
    let result = 0;
    let multiplier = 1;
    for (let step = 0; step < 8; step += 1) {
      const byte = this.view[this.cursor];
      if (byte === undefined) throw new CatalogRangeIndexFormatError("truncated varint");
      this.cursor += 1;
      result += (byte & 0x7f) * multiplier;
      if (byte < 0x80) {
        if (!Number.isSafeInteger(result)) throw new CatalogRangeIndexFormatError("varint overflow");
        return result;
      }
      multiplier *= 0x80;
    }
    throw new CatalogRangeIndexFormatError("varint too long");
  }

  take(length: number): Uint8Array {
    const end = this.cursor + length;
    if (end > this.view.byteLength) throw new CatalogRangeIndexFormatError("truncated payload");
    const slice = this.view.subarray(this.cursor, end);
    this.cursor = end;
    return slice;
  }
}

/** 게시 목록 청크에서 원하는 키만 꺼낸다. 없는 키는 결과에 넣지 않는다. */
export function decodeCatalogRangePostings(
  chunk: Uint8Array,
  wantedKeys: ReadonlySet<string>,
  docCount: number,
): Map<string, readonly number[]> {
  const reader = new ByteReader(chunk);
  const found = new Map<string, readonly number[]>();
  while (!reader.done && found.size < wantedKeys.size) {
    const key = TEXT_DECODER.decode(reader.take(reader.varint()));
    const count = reader.varint();
    if (count > docCount) throw new CatalogRangeIndexFormatError("posting count exceeds document count");
    const wanted = wantedKeys.has(key);
    const ids: number[] = wanted ? new Array<number>(count) : [];
    let previous = 0;
    for (let index = 0; index < count; index += 1) {
      const value = reader.varint();
      const docId = index === 0 ? value : previous + value;
      if (docId >= docCount || (index > 0 && value === 0)) {
        throw new CatalogRangeIndexFormatError("posting list is not strictly increasing");
      }
      previous = docId;
      if (wanted) ids[index] = docId;
    }
    if (wanted) found.set(key, ids);
  }
  return found;
}

/** 행 청크를 문서 ID → JSON 값으로 푼다. */
export function decodeCatalogRangeRows(chunk: Uint8Array, descriptor: CatalogRangeRowChunk): Map<number, unknown> {
  const reader = new ByteReader(chunk);
  const rows = new Map<number, unknown>();
  for (let docId = descriptor.firstDoc; docId <= descriptor.lastDoc; docId += 1) {
    const json = TEXT_DECODER.decode(reader.take(reader.varint()));
    try {
      rows.set(docId, JSON.parse(json) as unknown);
    } catch {
      throw new CatalogRangeIndexFormatError(`row ${docId} is not valid JSON`);
    }
  }
  return rows;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isByteRange(value: Record<string, unknown>, objectBytes: number): boolean {
  const { offset, length } = value;
  return Number.isSafeInteger(offset) && Number.isSafeInteger(length)
    && (offset as number) >= 0 && (length as number) > 0
    && (offset as number) + (length as number) <= objectBytes;
}

/** 매니페스트는 신뢰 경계 밖(R2 객체)에서 오므로 범위·정렬·경로를 모두 확인한다. */
export function parseCatalogRangeIndexManifest(value: unknown): CatalogRangeIndexManifest | null {
  if (!isRecord(value) || value.schema !== CATALOG_RANGE_INDEX_SCHEMA) return null;
  const { objectPath, objectBytes, docCount, postingChunks, rowChunks } = value;
  if (typeof objectPath !== "string" || !CATALOG_RANGE_INDEX_OBJECT_PATTERN.test(objectPath)) return null;
  if (!Number.isSafeInteger(objectBytes) || (objectBytes as number) <= 0) return null;
  if (!Number.isSafeInteger(docCount) || (docCount as number) <= 0) return null;
  if (!Array.isArray(postingChunks) || !Array.isArray(rowChunks)) return null;
  if (postingChunks.length > MAX_MANIFEST_CHUNKS || rowChunks.length > MAX_MANIFEST_CHUNKS) return null;
  const bytes = objectBytes as number;
  const postings: CatalogRangePostingChunk[] = [];
  for (const entry of postingChunks) {
    if (!isRecord(entry) || typeof entry.first !== "string" || typeof entry.last !== "string") return null;
    if (!isByteRange(entry, bytes) || compareCatalogRangeKeys(entry.first, entry.last) > 0) return null;
    const previous = postings.at(-1);
    if (previous && compareCatalogRangeKeys(previous.last, entry.first) >= 0) return null;
    postings.push({ first: entry.first, last: entry.last, offset: entry.offset as number, length: entry.length as number });
  }
  const rows: CatalogRangeRowChunk[] = [];
  let expectedFirst = 0;
  for (const entry of rowChunks) {
    if (!isRecord(entry) || !isByteRange(entry, bytes)) return null;
    if (entry.firstDoc !== expectedFirst || !Number.isSafeInteger(entry.lastDoc)) return null;
    if ((entry.lastDoc as number) < expectedFirst) return null;
    rows.push({ firstDoc: expectedFirst, lastDoc: entry.lastDoc as number, offset: entry.offset as number, length: entry.length as number });
    expectedFirst = (entry.lastDoc as number) + 1;
  }
  if (expectedFirst !== docCount) return null;
  return {
    schema: CATALOG_RANGE_INDEX_SCHEMA,
    objectPath,
    objectBytes: bytes,
    docCount: docCount as number,
    postingChunks: postings,
    rowChunks: rows,
  };
}

/** 키가 들어 있을 수 있는 게시 목록 청크(이진 탐색). 범위 밖 키는 `null`. */
export function findCatalogRangePostingChunk(
  chunks: readonly CatalogRangePostingChunk[],
  key: string,
): CatalogRangePostingChunk | null {
  let low = 0;
  let high = chunks.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const chunk = chunks[middle]!;
    if (compareCatalogRangeKeys(key, chunk.first) < 0) high = middle - 1;
    else if (compareCatalogRangeKeys(key, chunk.last) > 0) low = middle + 1;
    else return chunk;
  }
  return null;
}

export function findCatalogRangeRowChunk(
  chunks: readonly CatalogRangeRowChunk[],
  docId: number,
): CatalogRangeRowChunk | null {
  let low = 0;
  let high = chunks.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const chunk = chunks[middle]!;
    if (docId < chunk.firstDoc) high = middle - 1;
    else if (docId > chunk.lastDoc) low = middle + 1;
    else return chunk;
  }
  return null;
}
