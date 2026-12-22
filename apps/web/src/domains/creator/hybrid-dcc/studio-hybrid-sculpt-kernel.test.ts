import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createStudioEditableMeshFromPolygons,
  createStudioUnitCubeMesh,
  hashStudioEditableMesh,
  studioEditableMeshToTriangleSoup,
} from "../studio-editable-half-edge-mesh";
import {
  createSculptIcosphere,
  recomputeSculptNormals,
} from "../studio-sculpt-mesh";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";

import {
  applyStudioSculptStroke,
  buildStudioSculptSmoothAdjacency,
  createStudioHybridSculptArenaSession,
  createStudioSculptMask,
  recomputeStudioSculptNormalsWithWasm,
  type StudioSculptBrushKind,
} from "./studio-hybrid-sculpt-kernel";

function cubeCenter(): { x: number; y: number; z: number } {
  return { x: 0, y: 0, z: 0 };
}

describe("hybrid sculpt kernel — flatten / scrape / snakeHook", () => {
  it("accepts the expanded brush union and changes the mesh", () => {
    for (const kind of ["flatten", "scrape", "snakeHook"] as const) {
      const mesh = createStudioUnitCubeMesh();
      const result = applyStudioSculptStroke(mesh, {
        kind,
        center: cubeCenter(),
        radius: 1,
        strength: 0.3,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      if (kind !== "snakeHook") {
        expect(hashStudioEditableMesh(result.mesh)).not.toBe(hashStudioEditableMesh(mesh));
      }
    }
  });

  it("snake hook without explicit direction drags along the fallback surface axis", () => {
    const mesh = createStudioUnitCubeMesh();
    // 커널은 항상 triangle soup 으로 재구성하므로(쿼드→트라이) 무이동 기준선과 비교한다.
    const baseline = applyStudioSculptStroke(mesh, {
      kind: "snakeHook",
      center: cubeCenter(),
      radius: 1,
      strength: 0,
    });
    const result = applyStudioSculptStroke(mesh, {
      kind: "snakeHook",
      center: cubeCenter(),
      radius: 1,
      strength: 0.4,
    });
    expect(baseline.ok && result.ok).toBe(true);
    if (!baseline.ok || !result.ok) return;
    // 닫힌 메시의 평균 법선 퇴화 시 +y 폴백 축으로 끌린다.
    const baseMaxY = Math.max(...Array.from(baseline.mesh.vertices, (v) => v.position.y));
    const nextMaxY = Math.max(...Array.from(result.mesh.vertices, (v) => v.position.y));
    expect(nextMaxY).toBeGreaterThan(baseMaxY);
  });

  it("scrape respects the vertex mask so masked-out vertices stay frozen", () => {
    const mesh = createStudioUnitCubeMesh();
    const soupVertexCount = mesh.vertices.length;
    const mask = createStudioSculptMask(soupVertexCount, 1);
    const full = applyStudioSculptStroke(mesh, {
      kind: "scrape",
      center: cubeCenter(),
      radius: 1,
      strength: 0.5,
      direction: { x: 0, y: 1, z: 0 },
    });
    const frozen = applyStudioSculptStroke(
      mesh,
      {
        kind: "scrape",
        center: cubeCenter(),
        radius: 1,
        strength: 0.5,
        direction: { x: 0, y: 1, z: 0 },
      },
      (() => {
        mask.fill(0);
        return mask;
      })(),
    );
    const baseline = applyStudioSculptStroke(mesh, {
      kind: "scrape",
      center: cubeCenter(),
      radius: 1,
      strength: 0,
    });
    expect(full.ok && frozen.ok && baseline.ok).toBe(true);
    if (!full.ok || !frozen.ok || !baseline.ok) return;
    expect(hashStudioEditableMesh(frozen.mesh)).toBe(hashStudioEditableMesh(baseline.mesh));
    expect(hashStudioEditableMesh(full.mesh)).not.toBe(hashStudioEditableMesh(frozen.mesh));
  });

  it("rejects invalid brush parameters for the new kinds", () => {
    const mesh = createStudioUnitCubeMesh();
    expect(applyStudioSculptStroke(mesh, {
      kind: "flatten",
      center: cubeCenter(),
      radius: 0,
      strength: 0.5,
    }).ok).toBe(false);
    expect(applyStudioSculptStroke(mesh, {
      kind: "scrape",
      center: cubeCenter(),
      radius: 1,
      strength: Number.NaN,
    }).ok).toBe(false);
  });
});

describe("Hybrid DCC 8브러시 · CSR · 상주 아레나 · 법선 WASM64 실배선 검증", () => {
  let kernel64: Scene3dWasmKernel | null = null;

  beforeAll(async () => {
    const wasmPath = path.join(
      path.resolve(process.cwd()),
      "apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm",
    );
    expect(existsSync(wasmPath)).toBe(true);
    const raw = readFileSync(wasmPath);
    const bytes = new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    kernel64 = await loadScene3dWasmKernelFromBytes(bytes, {
      expectMemory64: true,
      resolvedUrl: SCENE3D_WASM64_URL,
      registerReady: false,
    });
  });

  afterAll(() => {
    resetScene3dWasmKernelCache(null);
    kernel64?.dispose();
    kernel64 = null;
  });

  function makeIcosphereEditable(subdiv = 1) {
    const ico = createSculptIcosphere(subdiv, 1.0);
    return {
      ico,
      editable: createStudioEditableMeshFromPolygons(
        Array.from({ length: ico.vertexCount }, (_, i) => ({
          x: ico.positions[i * 3]!,
          y: ico.positions[i * 3 + 1]!,
          z: ico.positions[i * 3 + 2]!,
        })),
        Array.from({ length: ico.triangleCount }, (_, t) => [
          ico.indices[t * 3]!,
          ico.indices[t * 3 + 1]!,
          ico.indices[t * 3 + 2]!,
        ]),
      ),
    };
  }

  it("8종 브러시 + mask + X/Y/Z 대칭이 WASM64와 TS 폴백 사이 1e-4 이하 패리티를 만족한다", () => {
    const { editable } = makeIcosphereEditable(1);
    const brushes: readonly StudioSculptBrushKind[] = [
      "grab", "smooth", "inflate", "clay", "crease", "flatten", "scrape", "snakeHook",
    ];
    const shortMask = new Float32Array([0, 0.5, 1, 0.25]);

    for (const kind of brushes) {
      const stroke = {
        kind,
        center: { x: 0.45, y: 0.35, z: 0.25 },
        radius: 0.9,
        strength: 0.3,
        direction: { x: 0.2, y: 0.85, z: 0.45 },
        symmetry: { x: true, z: true },
      } as const;

      resetScene3dWasmKernelCache(null);
      const tsRes = applyStudioSculptStroke(editable, stroke, shortMask);
      resetScene3dWasmKernelCache(kernel64);
      const wasmRes = applyStudioSculptStroke(editable, stroke, shortMask);
      resetScene3dWasmKernelCache(null);

      expect(tsRes.ok).toBe(true);
      expect(wasmRes.ok).toBe(true);
      if (!tsRes.ok || !wasmRes.ok) continue;
      const tsPos = studioEditableMeshToTriangleSoup(tsRes.mesh).positions;
      const wasmPos = studioEditableMeshToTriangleSoup(wasmRes.mesh).positions;
      expect(wasmPos.length).toBe(tsPos.length);
      for (let i = 0; i < wasmPos.length; i += 1) {
        expect(Math.abs(wasmPos[i]! - tsPos[i]!)).toBeLessThanOrEqual(1e-4);
      }
    }
  });

  it("CSR 인접 정점 테이블(중복 보존·정렬 중복제거)이 WASM64와 TS에서 비트 동일하다", () => {
    const { ico } = makeIcosphereEditable(2);
    for (const dedupSorted of [false, true]) {
      const tsCsr = buildStudioSculptSmoothAdjacency(ico.indices, ico.vertexCount, { dedupSorted, kernel: null });
      const wasmCsr = buildStudioSculptSmoothAdjacency(ico.indices, ico.vertexCount, { dedupSorted, kernel: kernel64 });
      expect(tsCsr.backend).toBe("ts-fallback");
      expect(wasmCsr.backend).toBe("wasm64");
      expect(Array.from(wasmCsr.offsets)).toEqual(Array.from(tsCsr.offsets));
      expect(Array.from(wasmCsr.neighbors)).toEqual(Array.from(tsCsr.neighbors));
    }
  });

  it("상주 아레나 세션(createStudioHybridSculptArenaSession)이 반복 dab을 Zero-Copy로 실행하고 법선/커밋 패리티를 지킨다", () => {
    const { editable } = makeIcosphereEditable(2);
    const mask = createStudioSculptMask(editable.vertices.length, 1);
    mask[0] = 0;
    const arenaStart = createStudioHybridSculptArenaSession(editable, { mask, kernel: kernel64 });
    const tsStart = createStudioHybridSculptArenaSession(editable, { mask, kernel: null });
    expect(arenaStart.ok && tsStart.ok).toBe(true);
    if (!arenaStart.ok || !tsStart.ok) return;

    const { session: wasmSession } = arenaStart;
    const { session: tsSession } = tsStart;
    try {
      expect(wasmSession.backend).toBe("wasm64-arena");
      expect(tsSession.backend).toBe("ts-fallback");

      const strokes = [
        { kind: "inflate" as const, center: { x: 0.6, y: 0.4, z: 0.3 }, radius: 0.85, strength: 0.12, symmetry: { x: true } },
        { kind: "clay" as const, center: { x: 0.5, y: 0.5, z: 0.3 }, radius: 0.85, strength: 0.15, symmetry: { x: true } },
        { kind: "smooth" as const, center: { x: 0.5, y: 0.4, z: 0.3 }, radius: 0.9, strength: 0.2 },
        { kind: "crease" as const, center: { x: 0.3, y: 0.6, z: 0.4 }, radius: 0.75, strength: 0.1 },
      ];
      for (let rep = 0; rep < 3; rep += 1) {
        for (const s of strokes) {
          const wr = wasmSession.applyStroke(s);
          const tr = tsSession.applyStroke(s);
          expect(wr.ok && tr.ok).toBe(true);
        }
      }
      const wView = wasmSession.readPositionsView();
      const tView = tsSession.readPositionsView();
      expect(wView.length).toBe(tView.length);
      for (let i = 0; i < wView.length; i += 1) {
        expect(Math.abs(wView[i]! - tView[i]!)).toBeLessThanOrEqual(1e-4);
      }
      const wNormals = wasmSession.recomputeNormals();
      expect(wNormals.length).toBe(wView.length);
      expect(Math.hypot(wNormals[0]!, wNormals[1]!, wNormals[2]!)).toBeCloseTo(1.0, 4);

      const stats = wasmSession.getArenaStats();
      expect(stats?.disposed).toBe(false);
      expect(stats?.memory64Active).toBe(true);
      expect(kernel64?.getSlabUsedBytes()).toBe(0);

      const committed = wasmSession.commitToEditableMesh();
      expect(committed.ok).toBe(true);
    } finally {
      wasmSession.dispose();
      tsSession.dispose();
    }
  });

  it("recomputeStudioSculptNormalsWithWasm이 Float32 법선 가속과 Float64 정밀도 폴백을 정확히 구분한다", () => {
    const mesh = createSculptIcosphere(2, 1.5);
    const refNormals = Float32Array.from(mesh.normals);
    mesh.normals.fill(0);
    const usedWasm = recomputeStudioSculptNormalsWithWasm(mesh, kernel64);
    expect(usedWasm).toBe(true);
    for (let i = 0; i < refNormals.length; i += 1) {
      expect(Math.abs(mesh.normals[i]! - refNormals[i]!)).toBeLessThanOrEqual(1e-5);
    }

    // Float64Array 출력은 f32 가속을 우회해 f64 결정적 경로를 보존한다.
    const f64Normals = new Float64Array(mesh.positions.length);
    const usedWasmOnF64 = recomputeStudioSculptNormalsWithWasm(
      { positions: mesh.positions, normals: f64Normals, indices: mesh.indices, vertexCount: mesh.vertexCount, triangleCount: mesh.triangleCount },
      kernel64,
    );
    expect(usedWasmOnF64).toBe(false);
    const expectedF64 = new Float64Array(mesh.positions.length);
    recomputeSculptNormals({
      positions: mesh.positions, normals: expectedF64, indices: mesh.indices,
      vertexCount: mesh.vertexCount, triangleCount: mesh.triangleCount,
    });
    expect(Array.from(f64Normals)).toEqual(Array.from(expectedF64));
  });
});
