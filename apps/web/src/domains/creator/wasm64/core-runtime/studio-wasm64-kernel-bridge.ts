/**
 * 브라우저/V8 유니버설 `WASM64` (WebAssembly Memory64, `flags = 0x04`, 64-bit `BigInt` 포인터, 최대 16GiB 선형 메모리)
 * 우선 협상 + `WASM32` (`32-bit` 포인터) 자동 폴백 런타임 커널 브리지.
 */

export type WasmAddressWidthBits = 64 | 32;
type WasmRawPtr = number | bigint;

export interface Wasm64BinaryInspection {
  readonly validWasmMagic: boolean;
  readonly hasMemorySection: boolean;
  readonly memoryLimitsFlags: number;
  readonly isMemory64: boolean;
}

const MINIMAL_WASM64_PROBE_MODULE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d,
  0x01, 0x00, 0x00, 0x00,
  0x05, 0x03, 0x01, 0x04, 0x01,
]);

export function detectWasm64Memory64Support(): boolean {
  try {
    return typeof WebAssembly !== "undefined" && WebAssembly.validate(MINIMAL_WASM64_PROBE_MODULE);
  } catch {
    return false;
  }
}

function readUnsignedLeb128(
  bytes: Uint8Array,
  startOffset: number,
): { readonly value: number; readonly nextOffset: number } {
  let result = 0;
  let shift = 0;
  let cursor = startOffset;
  while (cursor < bytes.byteLength) {
    const byte = bytes[cursor]!;
    cursor += 1;
    result += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) {
      return { value: result, nextOffset: cursor };
    }
    shift += 7;
  }
  throw new Error("손상된 WASM LEB128 헤더입니다.");
}

export function inspectWasmBinaryMemory64Flag(bytes: Uint8Array): Wasm64BinaryInspection {
  if (
    bytes.byteLength < 8
    || bytes[0] !== 0x00
    || bytes[1] !== 0x61
    || bytes[2] !== 0x73
    || bytes[3] !== 0x6d
  ) {
    return {
      validWasmMagic: false,
      hasMemorySection: false,
      memoryLimitsFlags: 0,
      isMemory64: false,
    };
  }

  let cursor = 8;
  while (cursor < bytes.byteLength) {
    const sectionId = bytes[cursor]!;
    cursor += 1;
    const sizeInfo = readUnsignedLeb128(bytes, cursor);
    const sectionStart = sizeInfo.nextOffset;
    const sectionEnd = sectionStart + sizeInfo.value;
    if (sectionEnd > bytes.byteLength) break;

    if (sectionId === 5) {
      const countInfo = readUnsignedLeb128(bytes, sectionStart);
      if (countInfo.value > 0 && countInfo.nextOffset < sectionEnd) {
        const flagsInfo = readUnsignedLeb128(bytes, countInfo.nextOffset);
        return {
          validWasmMagic: true,
          hasMemorySection: true,
          memoryLimitsFlags: flagsInfo.value,
          isMemory64: (flagsInfo.value & 0x04) !== 0,
        };
      }
    }
    cursor = sectionEnd;
  }

  return {
    validWasmMagic: true,
    hasMemorySection: false,
    memoryLimitsFlags: 0,
    isMemory64: false,
  };
}

function toSafeOffset(ptr: WasmRawPtr): number {
  const num = typeof ptr === "bigint" ? Number(ptr) : ptr;
  if (!Number.isSafeInteger(num) || num < 0) {
    throw new Error(`유효하지 않은 WASM 선형 메모리 오프셋입니다: ${String(ptr)}`);
  }
  return num;
}

function toAbiUsize(byteLength: number, bits: WasmAddressWidthBits): WasmRawPtr {
  return bits === 64 ? BigInt(byteLength) : byteLength;
}

export interface DualTargetWasmSources {
  readonly wasm64Bytes?: BufferSource;
  readonly wasm32Bytes?: BufferSource;
}

async function instantiatePreferredWasmTarget(
  sources: DualTargetWasmSources,
): Promise<WebAssembly.Instance> {
  if (sources.wasm64Bytes && detectWasm64Memory64Support()) {
    const instantiated = await WebAssembly.instantiate(sources.wasm64Bytes, {});
    return "instance" in instantiated ? instantiated.instance : instantiated;
  }
  if (sources.wasm32Bytes) {
    const instantiated = await WebAssembly.instantiate(sources.wasm32Bytes, {});
    return "instance" in instantiated ? instantiated.instance : instantiated;
  }
  throw new Error("실행 가능한 WASM64 또는 WASM32 바이너리 소스가 제공되지 않았습니다.");
}

interface RawRagWasmExports {
  readonly memory: WebAssembly.Memory;
  readonly studio_rag_pointer_width_bits: () => number;
  readonly studio_rag_wasm_alloc: (len: WasmRawPtr) => WasmRawPtr;
  readonly studio_rag_wasm_free: (ptr: WasmRawPtr, len: WasmRawPtr) => void;
  readonly studio_rag_create: (dimension: number) => number;
  readonly studio_rag_destroy: (handle: number) => number;
  readonly studio_rag_upsert_document: (
    handle: number,
    jsonPtr: WasmRawPtr,
    jsonLen: WasmRawPtr,
    embPtr: WasmRawPtr,
    embLen: WasmRawPtr,
  ) => number;
  readonly studio_rag_add_edge: (
    handle: number,
    jsonPtr: WasmRawPtr,
    jsonLen: WasmRawPtr,
  ) => number;
  readonly studio_rag_query: (
    handle: number,
    queryPtr: WasmRawPtr,
    queryLen: WasmRawPtr,
  ) => number;
  readonly studio_rag_last_output_ptr: () => WasmRawPtr;
  readonly studio_rag_last_output_len: () => WasmRawPtr;
}

export interface WasmHybridDocumentInput {
  readonly doc_id: number;
  readonly tenant_id: string;
  readonly project_id: string;
  readonly entity_kind: "series" | "episode" | "scene_cut" | "character" | "dialogue" | "style_bible" | "location_prop";
  readonly title: string;
  readonly content: string;
  readonly estimated_tokens: number;
}

export interface WasmStoryGraphEdgeInput {
  readonly from_id: number;
  readonly to_id: number;
  readonly relation:
    | "appears_in_cut"
    | "speaks_dialogue"
    | "follows_cut"
    | "follows_style_bible"
    | "located_at"
    | "relationship_with";
  readonly weight: number;
}

export interface WasmHybridRagQueryInput {
  readonly tenant_id: string;
  readonly project_id: string;
  readonly query_text: string;
  readonly query_embedding: readonly number[];
  readonly top_k: number;
  readonly rrf_k: number;
  readonly vector_weight: number;
  readonly bm25_weight: number;
  readonly graph_hops: number;
  readonly token_budget: number;
}

export interface WasmHybridRagQueryResult {
  readonly rrf_hits: ReadonlyArray<{
    readonly doc_id: number;
    readonly rrf_score: number;
  }>;
  readonly matched_documents: ReadonlyArray<WasmHybridDocumentInput>;
  readonly graph_context: {
    readonly ordered_entities: ReadonlyArray<{
      readonly entity_id: number;
      readonly title: string;
      readonly estimated_tokens: number;
    }>;
    readonly total_tokens: number;
    readonly truncated_by_budget: boolean;
  };
}

const MAX_RETAINED_BRIDGE_STAGING_BYTES = 4 * 1024 * 1024;

interface RetainedBridgeSlot {
  ptr: WasmRawPtr;
  offset: number;
  cap: number;
  busy: boolean;
}

export class StudioWasm64HybridRagBridge {
  readonly pointerBits: WasmAddressWidthBits;
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder("utf-8", { fatal: true });
  private readonly utf8Slot: RetainedBridgeSlot = { ptr: 0, offset: 0, cap: 0, busy: false };
  private readonly embSlot: RetainedBridgeSlot = { ptr: 0, offset: 0, cap: 0, busy: false };
  private handle: number;

  private constructor(
    private readonly exports: RawRagWasmExports,
    dimension: number,
  ) {
    const bits = exports.studio_rag_pointer_width_bits();
    if (bits !== 64 && bits !== 32) {
      throw new Error(`예상치 못한 WASM 포인터 비트폭입니다: ${bits}`);
    }
    this.pointerBits = bits;
    this.handle = exports.studio_rag_create(dimension);
    if (this.handle === 0) {
      throw new Error("StudioWasm64HybridRagBridge 엔진 초기화에 실패했습니다.");
    }
  }

  static async create(
    sources: DualTargetWasmSources,
    dimension: number,
  ): Promise<StudioWasm64HybridRagBridge> {
    const instance = await instantiatePreferredWasmTarget(sources);
    return new StudioWasm64HybridRagBridge(
      instance.exports as unknown as RawRagWasmExports,
      dimension,
    );
  }

  private ensureRagSlot(slot: RetainedBridgeSlot, minBytes: number): { readonly ptr: WasmRawPtr; readonly offset: number; readonly cap: number } {
    const targetCap = Math.max(256, minBytes);
    if (slot.cap >= targetCap && slot.offset !== 0) {
      return { ptr: slot.ptr, offset: slot.offset, cap: slot.cap };
    }
    if (slot.cap > 0) {
      const oldPtr = slot.ptr;
      const oldCap = slot.cap;
      slot.ptr = 0;
      slot.offset = 0;
      slot.cap = 0;
      this.exports.studio_rag_wasm_free(oldPtr, toAbiUsize(oldCap, this.pointerBits));
    }
    const abiCap = toAbiUsize(targetCap, this.pointerBits);
    const ptr = this.exports.studio_rag_wasm_alloc(abiCap);
    const offset = toSafeOffset(ptr);
    if (offset === 0) throw new Error("WASM64 스테이징 버퍼 할당 실패");
    slot.ptr = ptr;
    slot.offset = offset;
    slot.cap = targetCap;
    return { ptr, offset, cap: targetCap };
  }

  private withUtf8Buffer<T>(text: string, fn: (ptr: WasmRawPtr, len: WasmRawPtr) => T): T {
    const worstBytes = text.length * 3;
    if (!this.utf8Slot.busy && worstBytes <= MAX_RETAINED_BRIDGE_STAGING_BYTES) {
      this.utf8Slot.busy = true;
      try {
        const { ptr, offset, cap } = this.ensureRagSlot(this.utf8Slot, Math.max(1, worstBytes));
        const written =
          text.length === 0
            ? 0
            : this.encoder.encodeInto(text, new Uint8Array(this.exports.memory.buffer, offset, cap)).written;
        return fn(ptr, toAbiUsize(written, this.pointerBits));
      } finally {
        this.utf8Slot.busy = false;
      }
    }
    const encoded = this.encoder.encode(text);
    const allocBytes = Math.max(1, encoded.byteLength);
    const allocAbiLen = toAbiUsize(allocBytes, this.pointerBits);
    const textAbiLen = toAbiUsize(encoded.byteLength, this.pointerBits);
    const ptr = this.exports.studio_rag_wasm_alloc(allocAbiLen);
    const offset = toSafeOffset(ptr);
    if (offset === 0) throw new Error("WASM64 UTF-8 버퍼 할당 실패");
    try {
      if (encoded.byteLength > 0) {
        new Uint8Array(this.exports.memory.buffer, offset, encoded.byteLength).set(encoded);
      }
      return fn(ptr, textAbiLen);
    } finally {
      this.exports.studio_rag_wasm_free(ptr, allocAbiLen);
    }
  }

  upsertDocument(doc: WasmHybridDocumentInput, embedding: Float32Array | readonly number[]): number {
    const embLen = embedding.length;
    const embBytesLen = embLen * 4;
    const abiEmbCount = toAbiUsize(embLen, this.pointerBits);
    const docJson = JSON.stringify(doc);
    if (!this.embSlot.busy && embBytesLen <= MAX_RETAINED_BRIDGE_STAGING_BYTES) {
      this.embSlot.busy = true;
      try {
        const { ptr: embPtr, offset: embOffset } = this.ensureRagSlot(this.embSlot, Math.max(16, embBytesLen));
        if (embLen > 0) new Float32Array(this.exports.memory.buffer, embOffset, embLen).set(embedding);
        return this.withUtf8Buffer(docJson, (jsonPtr, jsonLen) => {
          const count = this.exports.studio_rag_upsert_document(
            this.handle,
            jsonPtr,
            jsonLen,
            embPtr,
            abiEmbCount,
          );
          if (count < 0) {
            throw new Error(`WASM64 문서 색인 실패 (코드 ${count})`);
          }
          return count;
        });
      } finally {
        this.embSlot.busy = false;
      }
    }
    const abiEmbBytes = toAbiUsize(embBytesLen, this.pointerBits);
    const embPtr = this.exports.studio_rag_wasm_alloc(abiEmbBytes);
    const embOffset = toSafeOffset(embPtr);
    if (embOffset === 0) throw new Error("WASM64 임베딩 버퍼 할당 실패");

    try {
      if (embLen > 0) new Float32Array(this.exports.memory.buffer, embOffset, embLen).set(embedding);
      return this.withUtf8Buffer(docJson, (jsonPtr, jsonLen) => {
        const count = this.exports.studio_rag_upsert_document(
          this.handle,
          jsonPtr,
          jsonLen,
          embPtr,
          abiEmbCount,
        );
        if (count < 0) {
          throw new Error(`WASM64 문서 색인 실패 (코드 ${count})`);
        }
        return count;
      });
    } finally {
      this.exports.studio_rag_wasm_free(embPtr, abiEmbBytes);
    }
  }

  addGraphEdge(edge: WasmStoryGraphEdgeInput): void {
    this.withUtf8Buffer(JSON.stringify(edge), (ptr, len) => {
      const code = this.exports.studio_rag_add_edge(this.handle, ptr, len);
      if (code < 0) throw new Error(`WASM64 그래프 간선 추가 실패 (코드 ${code})`);
    });
  }

  queryHybridRag(query: WasmHybridRagQueryInput): WasmHybridRagQueryResult {
    return this.withUtf8Buffer(JSON.stringify(query), (ptr, len) => {
      const outLenCode = this.exports.studio_rag_query(this.handle, ptr, len);
      if (outLenCode < 0) {
        throw new Error(`WASM64 하이브리드 RAG 질의 실패 (코드 ${outLenCode})`);
      }
      const outPtr = toSafeOffset(this.exports.studio_rag_last_output_ptr());
      const outLen = toSafeOffset(this.exports.studio_rag_last_output_len());
      const slice = new Uint8Array(this.exports.memory.buffer, outPtr, outLen);
      return JSON.parse(this.decoder.decode(slice)) as WasmHybridRagQueryResult;
    });
  }

  dispose(): void {
    if (this.utf8Slot.cap > 0) {
      this.exports.studio_rag_wasm_free(this.utf8Slot.ptr, toAbiUsize(this.utf8Slot.cap, this.pointerBits));
      this.utf8Slot.ptr = 0;
      this.utf8Slot.offset = 0;
      this.utf8Slot.cap = 0;
    }
    if (this.embSlot.cap > 0) {
      this.exports.studio_rag_wasm_free(this.embSlot.ptr, toAbiUsize(this.embSlot.cap, this.pointerBits));
      this.embSlot.ptr = 0;
      this.embSlot.offset = 0;
      this.embSlot.cap = 0;
    }
    if (this.handle !== 0) {
      this.exports.studio_rag_destroy(this.handle);
      this.handle = 0;
    }
  }
}

interface RawCrdtWasmExports {
  readonly memory: WebAssembly.Memory;
  readonly studio_crdt_pointer_width_bits: () => number;
  readonly studio_crdt_wasm_alloc: (len: WasmRawPtr) => WasmRawPtr;
  readonly studio_crdt_wasm_free: (ptr: WasmRawPtr, len: WasmRawPtr) => void;
  readonly studio_crdt_input_staging_ptr?: (minBytes: WasmRawPtr) => WasmRawPtr;
  readonly studio_crdt_create: (localActorId: number) => number;
  readonly studio_crdt_destroy: (handle: number) => number;
  readonly studio_crdt_set_actor_mask: (handle: number, actorId: number, mask: number) => number;
  readonly studio_crdt_apply_local: (
    handle: number,
    jsonPtr: WasmRawPtr,
    jsonLen: WasmRawPtr,
  ) => number;
  readonly studio_crdt_apply_remote_batch: (
    handle: number,
    opsPtr: WasmRawPtr,
    opsLen: WasmRawPtr,
    wallMs: bigint,
  ) => number;
  readonly studio_crdt_undo_local: (handle: number, wallMs: bigint) => number;
  readonly studio_crdt_redo_local: (handle: number, wallMs: bigint) => number;
  readonly studio_crdt_get_live_value: (
    handle: number,
    idPtr: WasmRawPtr,
    idLen: WasmRawPtr,
  ) => number;
  readonly studio_crdt_last_output_ptr: () => WasmRawPtr;
  readonly studio_crdt_last_output_len: () => WasmRawPtr;
}

export type WasmCrdtLayerKind = "storyboard" | "lineart" | "coloring" | "lettering" | "bg3d";

export interface WasmCrdtElementOp {
  readonly element_id: string;
  readonly cut_id: string;
  readonly layer_kind: WasmCrdtLayerKind;
  readonly timestamp: {
    readonly packed: number;
    readonly actor_id: number;
  };
  readonly value: string | null;
}

export class StudioWasm64CrdtBridge {
  readonly pointerBits: WasmAddressWidthBits;
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder("utf-8", { fatal: true });
  private readonly utf8Slot: RetainedBridgeSlot = { ptr: 0, offset: 0, cap: 0, busy: false };
  private handle: number;

  private constructor(
    private readonly exports: RawCrdtWasmExports,
    localActorId: number,
  ) {
    const bits = exports.studio_crdt_pointer_width_bits();
    if (bits !== 64 && bits !== 32) {
      throw new Error(`예상치 못한 CRDT WASM 포인터 비트폭입니다: ${bits}`);
    }
    this.pointerBits = bits;
    this.handle = exports.studio_crdt_create(localActorId);
    if (this.handle === 0) {
      throw new Error("StudioWasm64CrdtBridge 초기화에 실패했습니다.");
    }
  }

  static async create(
    sources: DualTargetWasmSources,
    localActorId: number,
  ): Promise<StudioWasm64CrdtBridge> {
    const instance = await instantiatePreferredWasmTarget(sources);
    return new StudioWasm64CrdtBridge(
      instance.exports as unknown as RawCrdtWasmExports,
      localActorId,
    );
  }

  private ensureCrdtSlot(minBytes: number): { readonly ptr: WasmRawPtr; readonly offset: number; readonly cap: number } {
    const targetCap = Math.max(256, minBytes);
    if (this.utf8Slot.cap >= targetCap && this.utf8Slot.offset !== 0) {
      return { ptr: this.utf8Slot.ptr, offset: this.utf8Slot.offset, cap: this.utf8Slot.cap };
    }
    if (this.utf8Slot.cap > 0) {
      const oldPtr = this.utf8Slot.ptr;
      const oldCap = this.utf8Slot.cap;
      this.utf8Slot.ptr = 0;
      this.utf8Slot.offset = 0;
      this.utf8Slot.cap = 0;
      this.exports.studio_crdt_wasm_free(oldPtr, toAbiUsize(oldCap, this.pointerBits));
    }
    const abiCap = toAbiUsize(targetCap, this.pointerBits);
    const ptr = this.exports.studio_crdt_wasm_alloc(abiCap);
    const offset = toSafeOffset(ptr);
    if (offset === 0) throw new Error("WASM64 CRDT 버퍼 할당 실패");
    this.utf8Slot.ptr = ptr;
    this.utf8Slot.offset = offset;
    this.utf8Slot.cap = targetCap;
    return { ptr, offset, cap: targetCap };
  }

  private withUtf8<T>(text: string, fn: (ptr: WasmRawPtr, len: WasmRawPtr) => T): T {
    const worstBytes = text.length * 3;
    if (!this.utf8Slot.busy && worstBytes <= MAX_RETAINED_BRIDGE_STAGING_BYTES) {
      this.utf8Slot.busy = true;
      try {
        const minBytes = Math.max(1, worstBytes);
        const stagingFn = this.exports.studio_crdt_input_staging_ptr;
        if (typeof stagingFn === "function") {
          const ptr = stagingFn(toAbiUsize(minBytes, this.pointerBits));
          const offset = toSafeOffset(ptr);
          if (offset !== 0) {
            const written =
              text.length === 0
                ? 0
                : this.encoder.encodeInto(text, new Uint8Array(this.exports.memory.buffer, offset, minBytes)).written;
            return fn(ptr, toAbiUsize(written, this.pointerBits));
          }
        }
        const { ptr, offset, cap } = this.ensureCrdtSlot(minBytes);
        const written =
          text.length === 0
            ? 0
            : this.encoder.encodeInto(text, new Uint8Array(this.exports.memory.buffer, offset, cap)).written;
        return fn(ptr, toAbiUsize(written, this.pointerBits));
      } finally {
        this.utf8Slot.busy = false;
      }
    }
    const encoded = this.encoder.encode(text);
    const allocBytes = Math.max(1, encoded.byteLength);
    const allocAbiLen = toAbiUsize(allocBytes, this.pointerBits);
    const textAbiLen = toAbiUsize(encoded.byteLength, this.pointerBits);
    const ptr = this.exports.studio_crdt_wasm_alloc(allocAbiLen);
    const offset = toSafeOffset(ptr);
    if (offset === 0) throw new Error("WASM64 CRDT 버퍼 할당 실패");
    try {
      if (encoded.byteLength > 0) {
        new Uint8Array(this.exports.memory.buffer, offset, encoded.byteLength).set(encoded);
      }
      return fn(ptr, textAbiLen);
    } finally {
      this.exports.studio_crdt_wasm_free(ptr, allocAbiLen);
    }
  }

  private readLastOutputText(): string {
    const outPtr = toSafeOffset(this.exports.studio_crdt_last_output_ptr());
    const outLen = toSafeOffset(this.exports.studio_crdt_last_output_len());
    return this.decoder.decode(new Uint8Array(this.exports.memory.buffer, outPtr, outLen));
  }

  setActorLayerMask(actorId: number, mask: number): void {
    const rc = this.exports.studio_crdt_set_actor_mask(this.handle, actorId, mask);
    if (rc < 0) throw new Error(`CRDT 권한 마스크 설정 실패 (${rc})`);
  }

  applyLocalEdit(input: {
    readonly elementId: string;
    readonly cutId: string;
    readonly layerKind: WasmCrdtLayerKind;
    readonly value: string | null;
    readonly wallMs: number;
  }): WasmCrdtElementOp {
    return this.withUtf8(JSON.stringify(input), (ptr, len) => {
      const rc = this.exports.studio_crdt_apply_local(this.handle, ptr, len);
      if (rc < 0) throw new Error(`CRDT 로컬 편집 거부 (${rc})`);
      return JSON.parse(this.readLastOutputText()) as WasmCrdtElementOp;
    });
  }

  applyRemoteBatch(ops: readonly WasmCrdtElementOp[], wallMs: number): number {
    return this.withUtf8(JSON.stringify(ops), (ptr, len) => {
      const applied = this.exports.studio_crdt_apply_remote_batch(
        this.handle,
        ptr,
        len,
        BigInt(Math.trunc(wallMs)),
      );
      if (applied < 0) throw new Error(`CRDT 원격 배치 권한 거부 (${applied})`);
      return applied;
    });
  }

  undoLocal(wallMs: number): WasmCrdtElementOp | null {
    const rc = this.exports.studio_crdt_undo_local(this.handle, BigInt(Math.trunc(wallMs)));
    if (rc === 0) return null;
    if (rc < 0) throw new Error(`CRDT 로컬 Undo 실패 (${rc})`);
    return JSON.parse(this.readLastOutputText()) as WasmCrdtElementOp;
  }

  redoLocal(wallMs: number): WasmCrdtElementOp | null {
    const rc = this.exports.studio_crdt_redo_local(this.handle, BigInt(Math.trunc(wallMs)));
    if (rc === 0) return null;
    if (rc < 0) throw new Error(`CRDT 로컬 Redo 실패 (${rc})`);
    return JSON.parse(this.readLastOutputText()) as WasmCrdtElementOp;
  }

  getLiveValue(elementId: string): string | null {
    return this.withUtf8(elementId, (ptr, len) => {
      const rc = this.exports.studio_crdt_get_live_value(this.handle, ptr, len);
      if (rc === -10) return null;
      if (rc < 0) throw new Error(`CRDT 값 조회 실패 (${rc})`);
      return this.readLastOutputText();
    });
  }

  dispose(): void {
    if (this.utf8Slot.cap > 0) {
      this.exports.studio_crdt_wasm_free(this.utf8Slot.ptr, toAbiUsize(this.utf8Slot.cap, this.pointerBits));
      this.utf8Slot.ptr = 0;
      this.utf8Slot.offset = 0;
      this.utf8Slot.cap = 0;
    }
    if (this.handle !== 0) {
      this.exports.studio_crdt_destroy(this.handle);
      this.handle = 0;
    }
  }
}
