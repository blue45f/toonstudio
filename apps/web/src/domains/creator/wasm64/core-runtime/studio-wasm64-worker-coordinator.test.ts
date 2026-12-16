import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBrowserNpuAccelerator } from "../../sab-npu-pipeline/studio-browser-npu-accelerator";
import { DualAbiLinearMemory } from "./studio-wasm64-drawing-worker-engine";
import {
  StudioWasm64CrdtBridge,
  StudioWasm64HybridRagBridge,
} from "./studio-wasm64-kernel-bridge";
import {
  disposeSharedStudioNpuAccelerator,
  getSharedStudioNpuAccelerator,
} from "./studio-wasm64-worker-coordinator";

describe("getSharedStudioNpuAccelerator recovery and disposal", () => {
  afterEach(async () => {
    await disposeSharedStudioNpuAccelerator();
    vi.restoreAllMocks();
  });

  it("clears cached NPU init promise on rejection so subsequent calls recover", async () => {
    const destroy = vi.fn();
    const recoveredInstance = await StudioBrowserNpuAccelerator.create({
      ml: { createContext: vi.fn(async () => ({ deviceType: "npu", destroy })) },
    });
    const createSpy = vi
      .spyOn(StudioBrowserNpuAccelerator, "create")
      .mockRejectedValueOnce(new Error("transient NPU init failure"))
      .mockResolvedValueOnce(recoveredInstance);

    await expect(getSharedStudioNpuAccelerator()).rejects.toThrow(
      "transient NPU init failure",
    );

    const firstRecovered = await getSharedStudioNpuAccelerator();
    const secondRecovered = await getSharedStudioNpuAccelerator();
    expect(firstRecovered).toBe(recoveredInstance);
    expect(secondRecovered).toBe(recoveredInstance);
    expect(createSpy).toHaveBeenCalledTimes(2);

    await disposeSharedStudioNpuAccelerator();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(recoveredInstance.disposed).toBe(true);
  });
});

describe("DualAbiLinearMemory multi-slot scratch pool & KernelBridge staging reuse", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("DualAbiLinearMemory는 6개 이상의 동시 버퍼를 풀링해 재사용하고 dispose 시 전량 해제한다", () => {
    const memory = new WebAssembly.Memory({ initial: 2 });
    let bump = 64;
    const allocSpy = vi.fn((bytes: number | bigint) => {
      const p = bump;
      bump += (Number(bytes) + 15) & ~15;
      return p;
    });
    const freeSpy = vi.fn();

    const pool = new DualAbiLinearMemory(memory, 32, allocSpy, freeSpy);
    const firstPtrs = pool.withBuffers([64, 128, 256, 512, 64, 64], (ptrs) => ptrs.slice());
    expect(allocSpy).toHaveBeenCalledTimes(6);
    expect(freeSpy).toHaveBeenCalledTimes(0);

    for (let i = 0; i < 4; i += 1) {
      const reusedPtrs = pool.withBuffers([32, 96, 200, 400, 48, 64], (ptrs) => ptrs.slice());
      expect(reusedPtrs).toEqual(firstPtrs);
    }
    expect(allocSpy).toHaveBeenCalledTimes(6);
    expect(freeSpy).toHaveBeenCalledTimes(0);

    pool.dispose();
    expect(freeSpy).toHaveBeenCalledTimes(6);
  });

  it("StudioWasm64CrdtBridge와 StudioWasm64HybridRagBridge는 입력/임베딩 스테이징 슬롯을 재사용하고 dispose 시 정리한다", async () => {
    const memory = new WebAssembly.Memory({ initial: 2 });
    const encoder = new TextEncoder();
    const outText = JSON.stringify({
      element_id: "el1",
      cut_id: "cut1",
      layer_kind: "lineart",
      timestamp: { packed: 1, actor_id: 1 },
      value: "v1",
    });
    const outPtr = 16384;
    new Uint8Array(memory.buffer, outPtr, outText.length).set(encoder.encode(outText));

    let crdtAllocCalls = 0;
    let crdtFreeCalls = 0;
    let stagingCalls = 0;
    let crdtBump = 256;
    const mockCrdtInstance = {
      exports: {
        memory,
        studio_crdt_pointer_width_bits: () => 32,
        studio_crdt_wasm_alloc: (len: number) => {
          crdtAllocCalls += 1;
          const p = crdtBump;
          crdtBump += (len + 15) & ~15;
          return p;
        },
        studio_crdt_wasm_free: () => {
          crdtFreeCalls += 1;
        },
        studio_crdt_input_staging_ptr: () => {
          stagingCalls += 1;
          return 4096;
        },
        studio_crdt_create: () => 1,
        studio_crdt_destroy: () => 0,
        studio_crdt_set_actor_mask: () => 0,
        studio_crdt_apply_local: () => 1,
        studio_crdt_apply_remote_batch: () => 1,
        studio_crdt_undo_local: () => 1,
        studio_crdt_redo_local: () => 1,
        studio_crdt_get_live_value: () => outText.length,
        studio_crdt_last_output_ptr: () => outPtr,
        studio_crdt_last_output_len: () => outText.length,
      },
    } as unknown as WebAssembly.Instance;

    const instSpy = vi.spyOn(WebAssembly, "instantiate").mockResolvedValue(mockCrdtInstance);
    const crdt = await StudioWasm64CrdtBridge.create({ wasm32Bytes: new Uint8Array(8) }, 1);
    for (let i = 0; i < 4; i += 1) {
      const op = crdt.applyLocalEdit({
        elementId: "el1",
        cutId: "cut1",
        layerKind: "lineart",
        value: "v1",
        wallMs: 100 + i,
      });
      expect(op.element_id).toBe("el1");
      expect(crdt.getLiveValue("el1")).toBe(outText);
    }
    expect(stagingCalls).toBe(8);
    expect(crdtAllocCalls).toBe(0);
    expect(crdtFreeCalls).toBe(0);
    crdt.dispose();

    const fallbackCrdtInstance = {
      exports: { ...mockCrdtInstance.exports, studio_crdt_input_staging_ptr: undefined },
    } as unknown as WebAssembly.Instance;
    instSpy.mockResolvedValueOnce(fallbackCrdtInstance);
    const crdtFallback = await StudioWasm64CrdtBridge.create({ wasm32Bytes: new Uint8Array(8) }, 2);
    for (let i = 0; i < 4; i += 1) {
      expect(crdtFallback.getLiveValue("el1")).toBe(outText);
    }
    expect(crdtAllocCalls).toBe(1);
    expect(crdtFreeCalls).toBe(0);
    crdtFallback.dispose();
    expect(crdtFreeCalls).toBe(1);

    const ragOut = JSON.stringify({
      rrf_hits: [],
      matched_documents: [],
      graph_context: { ordered_entities: [], total_tokens: 0, truncated_by_budget: false },
    });
    const ragOutPtr = 20480;
    new Uint8Array(memory.buffer, ragOutPtr, ragOut.length).set(encoder.encode(ragOut));
    let ragAllocCalls = 0;
    let ragFreeCalls = 0;
    let ragBump = 8192;
    const mockRagInstance = {
      exports: {
        memory,
        studio_rag_pointer_width_bits: () => 32,
        studio_rag_wasm_alloc: (len: number) => {
          ragAllocCalls += 1;
          const p = ragBump;
          ragBump += (len + 15) & ~15;
          return p;
        },
        studio_rag_wasm_free: () => {
          ragFreeCalls += 1;
        },
        studio_rag_create: () => 1,
        studio_rag_destroy: () => 0,
        studio_rag_upsert_document: () => 1,
        studio_rag_add_edge: () => 0,
        studio_rag_query: () => ragOut.length,
        studio_rag_last_output_ptr: () => ragOutPtr,
        studio_rag_last_output_len: () => ragOut.length,
      },
    } as unknown as WebAssembly.Instance;

    instSpy.mockResolvedValue(mockRagInstance);
    const rag = await StudioWasm64HybridRagBridge.create({ wasm32Bytes: new Uint8Array(8) }, 4);
    for (let i = 0; i < 4; i += 1) {
      rag.upsertDocument(
        {
          doc_id: i + 1,
          tenant_id: "t1",
          project_id: "p1",
          entity_kind: "dialogue",
          title: "t",
          content: "c",
          estimated_tokens: 4,
        },
        [0.1, 0.2, 0.3, 0.4],
      );
    }
    expect(ragAllocCalls).toBe(2);
    expect(ragFreeCalls).toBe(0);
    rag.dispose();
    expect(ragFreeCalls).toBe(2);
  });
});
