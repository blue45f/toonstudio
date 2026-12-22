/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  loadScene3dWasmKernelFromBytes,
  SCENE3D_ARCH_ROLE,
  SCENE3D_SCULPT_MODE,
  SCENE3D_SYMMETRY_AXIS,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "./scene3d-wasm64-loader";
import { createScene3dPersistentArena } from "./scene3d-wasm64-persistent-arena";
import {
  SCENE3D_HYBRID_SCULPT_BRUSH,
  SCENE3D_IK_FLAG_CLAMP_FLOOR,
  SCENE3D_IK_LIMB_IN_STRIDE,
  SCENE3D_IK_LIMB_OUT_STRIDE,
} from "./scene3d-wasm64-extended-ops";

const PUBLIC_WASM_DIR = path.join(path.resolve(process.cwd()), "apps/web/public/wasm");

function readWasmBinary(fileName: string): Uint8Array {
  const fullPath = path.join(PUBLIC_WASM_DIR, fileName);
  expect(existsSync(fullPath)).toBe(true);
  const raw = readFileSync(fullPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

describe("Zero-Copy 상주 아레나(createScene3dPersistentArena) wasm64/wasm32 검증", () => {
  let kernel64: Scene3dWasmKernel;
  let kernel32: Scene3dWasmKernel;

  beforeAll(async () => {
    kernel64 = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels-memory64.wasm"),
      { expectMemory64: true, resolvedUrl: SCENE3D_WASM64_URL },
    );
    kernel32 = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels.wasm"),
      { expectMemory64: false, resolvedUrl: SCENE3D_WASM32_URL },
    );
  });

  afterAll(() => {
    kernel64.dispose();
    kernel32.dispose();
  });

  it("1. 선형 메모리 상주 뷰 재사용(0-rebind), memory.grow() 자동 재바인딩 및 resize/dispose를 검증한다", () => {
    expect(createScene3dPersistentArena(null)).toBeNull();

    for (const kernel of [kernel64, kernel32]) {
      const arena = createScene3dPersistentArena(kernel);
      expect(arena).not.toBeNull();
      if (!arena) continue;

      const posSlot = arena.allocF32("positions", 12, 32);
      expect(posSlot.byteOffset % 32).toBe(0);
      expect(arena.getSlot<Float32Array>("positions")).toBe(posSlot);

      const v1 = posSlot.getView();
      v1.set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      const v2 = posSlot.getView();
      // memory.buffer 미변경 시 동일 TypedArray 인스턴스 반환(0-할당, 0-복사)
      expect(v2).toBe(v1);
      expect(arena.getStats().rebindCount).toBe(0);

      // 선형 메모리 확장(memory.grow) 시 detach를 감지해 1회 자동 재바인딩하며 데이터 유지
      const growDelta = (kernel.memory64Active ? BigInt(1) : 1) as unknown as number;
      kernel.getRawAccess().memory.grow(growDelta);
      const v3 = posSlot.getView();
      expect(Object.is(v3, v1)).toBe(false);
      expect(v1.buffer.byteLength).toBe(0);
      expect(Array.from(v3)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      expect(arena.getStats().rebindCount).toBe(1);
      expect(posSlot.getView()).toBe(v3);

      // 용량 이내 축소는 재할당 없이 뷰 길이만 조정, 초과는 데이터 보존 확장
      const shrunk = posSlot.resize(6);
      expect(Array.from(shrunk)).toEqual([1, 2, 3, 4, 5, 6]);
      const grown = posSlot.resize(24);
      expect(Array.from(grown.subarray(0, 6))).toEqual([1, 2, 3, 4, 5, 6]);
      expect(posSlot.length).toBe(24);

      arena.dispose();
      expect(arena.getStats().disposed).toBe(true);
      expect(arena.getStats().slotCount).toBe(0);
      expect(() => posSlot.getView()).toThrow();
    }
  });

  it("2. 반복 스컬프트·법선·컬링·SpringBone·희소 모프·배치 IK를 복사 없이 제자리 실행한다", () => {
    for (const kernel of [kernel64, kernel32]) {
      const arena = createScene3dPersistentArena(kernel)!;
      try {
        // (a) 스컬프트 + Hybrid 8브러시 + 법선 재계산 상주 루프
        const pos = arena.allocF32("mesh_pos", 12);
        const idx = arena.allocU32("mesh_idx", 6);
        const nrm = arena.allocF32("mesh_nrm", 12);
        pos.getView().set([1, 0, 0, -1, 0, 0, 0, 1, 0, 0, 0, 1]);
        idx.getView().set([0, 2, 3, 1, 3, 2]);

        for (let step = 0; step < 5; step += 1) {
          const hits = arena.runSculptInPlace({
            positions: pos,
            mode: SCENE3D_SCULPT_MODE.Grab,
            symmetryMask: SCENE3D_SYMMETRY_AXIS.X,
            center: [1, 0, 0],
            delta: [0.02, 0.01, 0],
            radius: 0.5,
            strength: 1.0,
          });
          expect(hits).toBe(2);
        }
        expect(pos.getView()[0]).toBeGreaterThan(1.08);
        expect(pos.getView()[3]).toBeLessThan(-1.08);

        const hybridHits = arena.runHybridSculptInPlace({
          positions: pos,
          indices: idx,
          brushKind: SCENE3D_HYBRID_SCULPT_BRUSH.Clay,
          center: [0, 1, 0],
          radius: 1.2,
          strength: 0.2,
        });
        expect(hybridHits).toBeGreaterThan(0);

        const nrmCount = arena.runRecomputeNormalsInPlace(pos, idx, nrm);
        expect(nrmCount).toBe(4);
        const n0 = nrm.getView();
        expect(Math.hypot(n0[0]!, n0[1]!, n0[2]!)).toBeCloseTo(1.0, 4);

        // (b) 절두체 컬링 + Cutaway + Indirect 패킹 상주 루프
        const vp = arena.allocF32("cull_vp", 16);
        vp.getView().set([0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 1]);
        const bn = arena.allocF32("cull_bn", 4 * 9);
        bn.getView().set([
          -2, 2.8, -2, 2, 3.2, 2, 0, -1, 0,
          -2, -0.2, -2, 2, 0.2, 2, 0, 1, 0,
          50, 0, 0, 52, 2, 2, 0, 1, 0,
          0, 0, 0, 1, 1, 1, 0, 1, 0,
        ]);
        const rg = arena.allocU32("cull_rg", 8);
        rg.getView().set([SCENE3D_ARCH_ROLE.Ceiling, 2, SCENE3D_ARCH_ROLE.Floor, 1, SCENE3D_ARCH_ROLE.Generic, 3, SCENE3D_ARCH_ROLE.Generic, 1]);
        const dt = arena.allocU32("cull_dt", 20);
        dt.getView().set([36, 1, 0, 0, 0, 12, 2, 36, 4, 1, 18, 1, 48, 8, 2, 24, 1, 66, 12, 3]);
        const vis = arena.allocU8("cull_vis", 4);
        const opa = arena.allocF32("cull_opa", 4);
        const lod = arena.allocU8("cull_lod", 4);
        const ind = arena.allocU32("cull_ind", 20);
        const spans = arena.allocU32("cull_spans", 12);

        const cullRes = arena.runFrustumCullInPlace({
          viewProj: vp, boundsAndNormals: bn, rolesAndGroups: rg, drawTemplates: dt,
          outVisibility: vis, outOpacity: opa, outLod: lod, outIndirect: ind, outGroupSpans: spans,
          objectCount: 4, cameraPos: [0, 5, -5], targetPos: [0, 1, 0],
          lodDistancesM: [4, 8, 14], cutawayOpacity: 0.0,
        });
        expect(cullRes.cutawayCount).toBe(1);
        expect(cullRes.visibleDrawCount).toBe(2);
        expect(vis.getView()[2]).toBe(0);

        // (c) SpringBone 정착 + 희소 모프 + 배치 IK 상주 실행
        const cm = arena.allocU32("sb_cm", 2);
        cm.getView().set([0, 1]);
        const cr = arena.allocF32("sb_cr", 7);
        cr.getView().set([0, 1.5, 0, 0, 0, 0, 1]);
        const jp = arena.allocF32("sb_jp", 11);
        jp.getView().set([0, -1, 0, 0.2, 0.8, 0.4, 1.0, 0, -1, 0, 0.02]);
        const js = arena.allocF32("sb_js", 6);
        js.getView().set([0.2, 1.5, 0, 0.2, 1.5, 0]);
        const wq = arena.allocF32("sb_wq", 4);
        const sb = arena.runSpringBoneInPlace({
          chainMeta: cm, chainRoots: cr, jointParams: jp, jointState: js, outWorldQuats: wq,
          chainCount: 1, jointCount: 1, dt: 1 / 60, settleEps: 1e-4, maxSteps: 200,
        });
        expect(sb.settled).toBe(true);
        expect(js.getView()[1]).toBeLessThan(1.4);

        const mBase = arena.allocF32("m_base", 6);
        mBase.getView().set([1, 2, 3, 4, 5, 6]);
        const mDelta = arena.allocF32("m_delta", 12);
        mDelta.getView().set([2, 2, 2, 2, 2, 2, 9, 9, 9, 9, 9, 9]);
        const mW = arena.allocF32("m_w", 2);
        mW.getView().set([0.5, 0.0]);
        const mOut = arena.allocF32("m_out", 6);
        expect(arena.runSparseMorphInPlace({ basePositions: mBase, targetDeltas: mDelta, weights: mW, outPositions: mOut })).toBe(1);
        expect(Array.from(mOut.getView())).toEqual([2, 3, 4, 5, 6, 7]);

        const ikIn = arena.allocF32("ik_in", SCENE3D_IK_LIMB_IN_STRIDE);
        const ikOut = arena.allocF32("ik_out", SCENE3D_IK_LIMB_OUT_STRIDE);
        ikIn.getView().set([0, 1, 0, 0, 0.5, 1, 0, -0.3, 0.2, 0.5, 0.5, 0, 0, 0.06, SCENE3D_IK_FLAG_CLAMP_FLOOR, 0.999]);
        expect(arena.runBatchTwoBoneIkInPlace(ikIn, ikOut, 1)).toBe(1);
        expect(ikOut.getView()[4]).toBeCloseTo(0.06, 4);

        // 상주 아레나는 프레임 슬랩을 건드리지 않는다
        expect(kernel.getSlabUsedBytes()).toBe(0);
      } finally {
        arena.dispose();
      }
    }
  });
});
