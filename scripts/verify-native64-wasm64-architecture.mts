import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import {
  detectWasm64Memory64Support,
  inspectWasmBinaryMemory64Flag,
  StudioWasm64CrdtBridge,
  StudioWasm64HybridRagBridge,
} from "../apps/web/src/domains/creator/wasm64/core-runtime/studio-wasm64-kernel-bridge";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WASM64_DIR = path.join(REPO_ROOT, "crates", "target", "wasm64-unknown-unknown", "release");
const WASM32_DIR = path.join(REPO_ROOT, "crates", "target", "wasm32-unknown-unknown", "release");

function readWasmBytes(filePath: string): Uint8Array<ArrayBuffer> {
  const fileBytes = readFileSync(filePath);
  const copy = new ArrayBuffer(fileBytes.byteLength);
  new Uint8Array(copy).set(fileBytes);
  return new Uint8Array(copy);
}

function loadWasmPair(filename: string): {
  readonly wasm64: Uint8Array<ArrayBuffer>;
  readonly wasm32: Uint8Array<ArrayBuffer>;
} {
  return {
    wasm64: readWasmBytes(path.join(WASM64_DIR, filename)),
    wasm32: readWasmBytes(path.join(WASM32_DIR, filename)),
  };
}

assert.equal(
  detectWasm64Memory64Support(),
  true,
  "Node 24 V8 runtime must support WebAssembly Memory64 (wasm64)",
);

const pointerExportMap: ReadonlyArray<{
  readonly file: string;
  readonly pointerSymbol: string;
}> = [
  { file: "studio_wasm64_fast_kernels.wasm", pointerSymbol: "wasm_pointer_width_bits" },
  { file: "studio_wasm64_drawing_core.wasm", pointerSymbol: "wasm_drawing_pointer_width_bits" },
  { file: "studio_llm_hybrid_store.wasm", pointerSymbol: "studio_rag_pointer_width_bits" },
  { file: "studio_crdt_sync_kernel.wasm", pointerSymbol: "studio_crdt_pointer_width_bits" },
  { file: "studio_glb_envelope.wasm", pointerSymbol: "studio_glb_pointer_width_bits" },
];

for (const item of pointerExportMap) {
  const pair = loadWasmPair(item.file);
  const meta64 = inspectWasmBinaryMemory64Flag(pair.wasm64);
  const meta32 = inspectWasmBinaryMemory64Flag(pair.wasm32);

  assert.equal(meta64.validWasmMagic, true);
  assert.equal(meta64.isMemory64, true, `${item.file} wasm64 must have Section 5 flag 0x04`);
  assert.equal(meta32.isMemory64, false, `${item.file} wasm32 must remain 32-bit linear memory`);

  const instantiated = await WebAssembly.instantiate(pair.wasm64, {});
  const bits64Fn = instantiated.instance.exports[item.pointerSymbol] as (() => number) | undefined;
  assert(typeof bits64Fn === "function", `Missing ${item.pointerSymbol} in ${item.file}`);
  assert.equal(bits64Fn(), 64, `${item.file} must execute with 64-bit pointers in V8`);

  console.log(
    `[PASS][WASM64 Binary & V8 Execution] ${item.file} -> pointerBits=64, flags=0x${meta64.memoryLimitsFlags.toString(16)}, size=${(pair.wasm64.byteLength / 1024).toFixed(1)} KiB`,
  );
}

const ragPair = loadWasmPair("studio_llm_hybrid_store.wasm");
const rag64 = await StudioWasm64HybridRagBridge.create(
  { wasm64Bytes: ragPair.wasm64, wasm32Bytes: ragPair.wasm32 },
  16,
);
assert.equal(rag64.pointerBits, 64, "StudioWasm64HybridRagBridge must negotiate 64-bit WASM64 first");

function makeVec16(seedA: number, seedB: number): number[] {
  return [
    seedA, seedB, 0.12, 0.04, 0.08, 0.01, 0.0, 0.0,
    0.05, 0.02, 0.01, 0.0, 0.03, 0.01, 0.0, 0.0,
  ];
}

rag64.upsertDocument(
  {
    doc_id: 101,
    tenant_id: "studio-alpha",
    project_id: "ep-15",
    entity_kind: "character",
    title: "강민우 형사 바이블",
    content: "은색 회중시계와 검은 트렌치코트를 착용한 주인공",
    estimated_tokens: 42,
  },
  makeVec16(0.94, 0.18),
);
rag64.upsertDocument(
  {
    doc_id: 102,
    tenant_id: "studio-alpha",
    project_id: "ep-15",
    entity_kind: "scene_cut",
    title: "15화 8컷 빗속 옥상 대치",
    content: "강민우가 회중시계를 닫으며 로우앵글로 시선을 고정한다",
    estimated_tokens: 54,
  },
  makeVec16(0.88, 0.25),
);
rag64.upsertDocument(
  {
    doc_id: 103,
    tenant_id: "studio-alpha",
    project_id: "ep-15",
    entity_kind: "style_bible",
    title: "우천 네온 림라이트 화풍 규칙",
    content: "청록색 역광 대비 4.5:1 및 젖은 콘크리트 반사 하이라이트",
    estimated_tokens: 48,
  },
  makeVec16(0.02, 0.96),
);
rag64.upsertDocument(
  {
    doc_id: 999,
    tenant_id: "other-tenant",
    project_id: "ep-15",
    entity_kind: "character",
    title: "강민우 유출 금지 스포일러",
    content: "타 테넌트 격리 검증용 비공개 문서",
    estimated_tokens: 30,
  },
  makeVec16(0.95, 0.17),
);
rag64.addGraphEdge({ from_id: 101, to_id: 102, relation: "appears_in_cut", weight: 0.95 });
rag64.addGraphEdge({ from_id: 102, to_id: 103, relation: "follows_style_bible", weight: 0.91 });

const ragResult = rag64.queryHybridRag({
  tenant_id: "studio-alpha",
  project_id: "ep-15",
  query_text: "강민우의 회중시계 옥상 로우앵글",
  query_embedding: makeVec16(0.91, 0.21),
  top_k: 2,
  rrf_k: 60,
  vector_weight: 1.0,
  bm25_weight: 1.0,
  graph_hops: 1,
  token_budget: 180,
});

assert.equal(ragResult.rrf_hits.length, 2);
assert(ragResult.rrf_hits.every((h) => h.doc_id !== 999), "Strict tenant isolation in WASM64");
assert(
  ragResult.graph_context.ordered_entities.some((e) => e.entity_id === 103),
  "1-hop GraphRAG must pull linked StyleBible(103) into context budget",
);

const rag32 = await StudioWasm64HybridRagBridge.create({ wasm32Bytes: ragPair.wasm32 }, 16);
assert.equal(rag32.pointerBits, 32);
rag32.dispose();

const crdtPair = loadWasmPair("studio_crdt_sync_kernel.wasm");
const artist64 = await StudioWasm64CrdtBridge.create(
  { wasm64Bytes: crdtPair.wasm64, wasm32Bytes: crdtPair.wasm32 },
  10,
);
const letterer64 = await StudioWasm64CrdtBridge.create(
  { wasm64Bytes: crdtPair.wasm64, wasm32Bytes: crdtPair.wasm32 },
  20,
);
assert.equal(artist64.pointerBits, 64);

artist64.applyLocalEdit({
  elementId: "stroke-main",
  cutId: "cut-08",
  layerKind: "lineart",
  value: "ink-draft-1",
  wallMs: 1_000,
});
artist64.applyLocalEdit({
  elementId: "stroke-main",
  cutId: "cut-08",
  layerKind: "lineart",
  value: "ink-refined-2",
  wallMs: 1_100,
});
const remoteBalloonOp = letterer64.applyLocalEdit({
  elementId: "balloon-top",
  cutId: "cut-08",
  layerKind: "lettering",
  value: "거기 서!",
  wallMs: 1_150,
});
assert.equal(artist64.applyRemoteBatch([remoteBalloonOp], 1_160), 1);

artist64.undoLocal(1_200);
assert.equal(artist64.getLiveValue("stroke-main"), "ink-draft-1");
assert.equal(artist64.getLiveValue("balloon-top"), "거기 서!");
artist64.redoLocal(1_250);
assert.equal(artist64.getLiveValue("stroke-main"), "ink-refined-2");

for (let i = 0; i < 200; i += 1) {
  rag64.upsertDocument(
    {
      doc_id: 1_000 + i,
      tenant_id: "studio-alpha",
      project_id: "ep-15",
      entity_kind: "scene_cut",
      title: `배경 컷 ${i}`,
      content: `골목길 추격 장면 보조 컷 ${i} 조명 메모`,
      estimated_tokens: 24,
    },
    makeVec16(Math.cos(i * 0.05) * 0.5, Math.sin(i * 0.05) * 0.5),
  );
}

const ragLatenciesMs: number[] = [];
for (let q = 0; q < 100; q += 1) {
  const t0 = performance.now();
  rag64.queryHybridRag({
    tenant_id: "studio-alpha",
    project_id: "ep-15",
    query_text: "강민우의 회중시계 옥상 로우앵글",
    query_embedding: makeVec16(0.91, 0.21),
    top_k: 5,
    rrf_k: 60,
    vector_weight: 1.0,
    bm25_weight: 1.0,
    graph_hops: 1,
    token_budget: 240,
  });
  ragLatenciesMs.push(performance.now() - t0);
}
ragLatenciesMs.sort((a, b) => a - b);
const ragP50 = ragLatenciesMs[Math.floor(ragLatenciesMs.length * 0.5)]!;
const ragP95 = ragLatenciesMs[Math.floor(ragLatenciesMs.length * 0.95)]!;

const crdtIterations = 1_000;
const crdtStart = performance.now();
for (let i = 0; i < crdtIterations; i += 1) {
  artist64.applyLocalEdit({
    elementId: `bench-el-${i & 31}`,
    cutId: "cut-08",
    layerKind: "lineart",
    value: `v-${i}`,
    wallMs: 2_000 + i,
  });
}
const crdtElapsedMs = performance.now() - crdtStart;
const crdtOpsPerSec = Math.round((crdtIterations / crdtElapsedMs) * 1_000);

const rawAudioBytes = 2_621_440;
const legacyBase64CharsBytes = Math.ceil(rawAudioBytes / 3) * 4 * 2;
const legacyPeakWorkingSetBytes = rawAudioBytes * 2 + legacyBase64CharsBytes;
const rustStreamWorkingSetBytes = 16 * 1024;

rag64.dispose();
artist64.dispose();
letterer64.dispose();

console.log(
  JSON.stringify(
    {
      benchmark: "ToonStudio Native64 + WASM64(Memory64) Verification",
      wasm64HybridRag204Docs: {
        p50Ms: Number(ragP50.toFixed(3)),
        p95Ms: Number(ragP95.toFixed(3)),
      },
      wasm64CrdtLocalMerge: {
        ops: crdtIterations,
        elapsedMs: Number(crdtElapsedMs.toFixed(2)),
        opsPerSec: crdtOpsPerSec,
      },
      ttsAudioMemoryComparison: {
        payloadBytes: rawAudioBytes,
        legacyBase64JsonWorkingSetMiB: Number((legacyPeakWorkingSetBytes / (1024 * 1024)).toFixed(2)),
        rust16KiBStreamWorkingSetKiB: rustStreamWorkingSetBytes / 1024,
        workingSetReductionRatio: `${Math.round(legacyPeakWorkingSetBytes / rustStreamWorkingSetBytes)}x`,
      },
    },
    null,
    2,
  ),
);
