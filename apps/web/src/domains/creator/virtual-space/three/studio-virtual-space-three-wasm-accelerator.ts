/**
 * 가상 스튜디오 3D 무대용 Rust WASM64 가속 브리지 (`cull_scene_frustum_and_hiz_into` + `resolve_sphere_overlaps`).
 * - 동적 `import()`만 사용해 `check:studio-eager-graph` 번들 예산을 0B로 유지한다.
 * - WASM64 미준비·Headless·Canvas 폴백 환경에서는 순수 JS 절두체 컬링 및 구 충돌 해소로 자동 폴백한다.
 */

import * as THREE from "three";

import type { StudioWasm64ExtendedSuiteRuntime, WasmStageCullInput } from "../../wasm64-runtime-bridge/wasm64-extended-suite-types";
import type { StudioThreeActorNode } from "./studio-virtual-space-three-scene";

export type StudioThreeAccelBackend = "wasm64" | "js-fallback";

export interface StudioThreeAccelTelemetry {
  readonly backend: StudioThreeAccelBackend;
  readonly memory64Active: boolean;
  readonly visibleActors: number;
  readonly frustumCulled: number;
  readonly occlusionCulled: number;
  readonly resolvedOverlapPairs: number;
}

export type StudioThreeCullEntitiesInput = Omit<WasmStageCullInput, "depthRange">;

export interface StudioThreeCullEntitiesResult {
  readonly backend: StudioThreeAccelBackend;
  readonly visibleIndices: Uint32Array;
  readonly visibleLods: Uint8Array;
  readonly visibleCount: number;
  readonly frustumCulledCount: number;
  readonly occlusionCulledCount: number;
}

export interface StudioThreeOverlapResolveResult {
  readonly backend: StudioThreeAccelBackend;
  readonly spheres: Float32Array;
  readonly resolvedPairs: number;
}

export interface StudioThreeWasmStageAccelerator {
  warmUp(): Promise<boolean>;
  isWasmReady(): boolean;
  cullSceneEntities(input: StudioThreeCullEntitiesInput): StudioThreeCullEntitiesResult;
  resolveAvatarPropOverlaps(
    spheres: Float32Array,
    options?: { readonly cellSize?: number; readonly iterations?: number; readonly relaxation?: number },
  ): StudioThreeOverlapResolveResult;
  getTelemetry(): StudioThreeAccelTelemetry;
  dispose(): void;
}

let sharedExtendedSuitePromise: Promise<StudioWasm64ExtendedSuiteRuntime | null> | null = null;

async function acquireSharedWasm64ExtendedSuite(): Promise<StudioWasm64ExtendedSuiteRuntime | null> {
  if (!sharedExtendedSuitePromise) {
    sharedExtendedSuitePromise = import("../../wasm64-runtime-bridge/wasm64-extended-suite-loader")
      .then((loader) => loader.loadStudioWasm64ExtendedSuiteRuntime({ preferMemory64: true }))
      .catch(() => null);
  }
  return sharedExtendedSuitePromise;
}

function cullFrustumFallback(input: StudioThreeCullEntitiesInput): StudioThreeCullEntitiesResult {
  const count = Math.floor(input.aabbs.length / 7);
  const m = input.viewProj;
  // Gribb/Hartmann column-major clip-space 6-plane extraction (Left, Right, Bottom, Top, Near, Far)
  const planes = [
    m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12],
    m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12],
    m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13],
    m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13],
    m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14],
    m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14],
  ];
  const visibleIndices = new Uint32Array(count);
  const visibleLods = new Uint8Array(count);
  let visibleCount = 0;
  let frustumCulledCount = 0;
  const [camX, camY, camZ] = input.cameraPos;
  const [lod0, lod1, lod2] = input.lodDistances;

  for (let i = 0; i < count; i += 1) {
    const base = i * 7;
    const minX = input.aabbs[base], minY = input.aabbs[base + 1], minZ = input.aabbs[base + 2];
    const maxX = input.aabbs[base + 3], maxY = input.aabbs[base + 4], maxZ = input.aabbs[base + 5];
    let inside = true;
    for (let p = 0; p < 24; p += 4) {
      const a = planes[p], b = planes[p + 1], c = planes[p + 2], d = planes[p + 3];
      if (a * (a >= 0 ? maxX : minX) + b * (b >= 0 ? maxY : minY) + c * (c >= 0 ? maxZ : minZ) + d < 0) {
        inside = false;
        break;
      }
    }
    const dist = Math.hypot((minX + maxX) * 0.5 - camX, (minY + maxY) * 0.5 - camY, (minZ + maxZ) * 0.5 - camZ);
    if (!inside || dist > lod2) { frustumCulledCount += 1; continue; }
    visibleIndices[visibleCount] = i;
    visibleLods[visibleCount] = dist <= lod0 ? 0 : dist <= lod1 ? 1 : 2;
    visibleCount += 1;
  }

  return {
    backend: "js-fallback",
    visibleIndices: visibleIndices.subarray(0, visibleCount),
    visibleLods: visibleLods.subarray(0, visibleCount),
    visibleCount, frustumCulledCount, occlusionCulledCount: 0,
  };
}

function resolveSphereOverlapsFallback(spheres: Float32Array, iterations: number, relaxation: number): StudioThreeOverlapResolveResult {
  const count = Math.floor(spheres.length / 5);
  let resolvedPairs = 0;
  for (let iter = 0; iter < iterations; iter += 1) {
    for (let i = 0; i < count; i += 1) {
      const a = i * 5, invMassA = spheres[a + 4];
      for (let j = i + 1; j < count; j += 1) {
        const b = j * 5, invMassB = spheres[b + 4], totalMass = invMassA + invMassB;
        if (totalMass <= 0) continue;
        const dx = spheres[b] - spheres[a], dy = spheres[b + 1] - spheres[a + 1], dz = spheres[b + 2] - spheres[a + 2];
        const minDist = spheres[a + 3] + spheres[b + 3], distSq = dx * dx + dy * dy + dz * dz;
        if (distSq >= minDist * minDist) continue;
        const dist = Math.sqrt(distSq);
        const nx = dist > 1e-5 ? dx / dist : 1, ny = dist > 1e-5 ? dy / dist : 0, nz = dist > 1e-5 ? dz / dist : 0;
        const correction = ((minDist - dist) * relaxation) / totalMass;
        if (invMassA > 0) { spheres[a] -= nx * correction * invMassA; spheres[a + 1] -= ny * correction * invMassA; spheres[a + 2] -= nz * correction * invMassA; }
        if (invMassB > 0) { spheres[b] += nx * correction * invMassB; spheres[b + 1] += ny * correction * invMassB; spheres[b + 2] += nz * correction * invMassB; }
        resolvedPairs += 1;
      }
    }
  }
  return { backend: "js-fallback", spheres, resolvedPairs };
}

/** 3D 가상 스튜디오용 비동기 WASM64(동적 로드) + 자동 JS 폴백 가속기를 생성한다. */
export function createStudioThreeWasmStageAccelerator(options?: {
  readonly loadRuntime?: () => Promise<StudioWasm64ExtendedSuiteRuntime | null>;
}): StudioThreeWasmStageAccelerator {
  let wasmRuntime: StudioWasm64ExtendedSuiteRuntime | null = null;
  let disposed = false;
  let telemetry: StudioThreeAccelTelemetry = {
    backend: "js-fallback", memory64Active: false, visibleActors: 0, frustumCulled: 0, occlusionCulled: 0, resolvedOverlapPairs: 0,
  };

  return {
    async warmUp() {
      const loaded = await (options?.loadRuntime ?? acquireSharedWasm64ExtendedSuite)();
      if (disposed || !loaded) return false;
      const meta = loaded.getMetadata();
      if ((meta.atelierStageCapabilitiesMask & 0x03) !== 0x03) return false;
      wasmRuntime = loaded;
      telemetry = { ...telemetry, backend: "wasm64", memory64Active: meta.memory64Active };
      return true;
    },
    isWasmReady: () => wasmRuntime !== null,
    cullSceneEntities(input) {
      if (Math.floor(input.aabbs.length / 7) === 0) {
        return { backend: wasmRuntime ? "wasm64" : "js-fallback", visibleIndices: new Uint32Array(0), visibleLods: new Uint8Array(0), visibleCount: 0, frustumCulledCount: 0, occlusionCulledCount: 0 };
      }
      if (wasmRuntime) {
        const res = wasmRuntime.cullStageFrustumHiz({ ...input, depthRange: "neg-one-to-one" });
        telemetry = { ...telemetry, backend: "wasm64", visibleActors: res.visibleCount, frustumCulled: res.frustumCulledCount, occlusionCulled: res.occlusionCulledCount };
        return { ...res, backend: "wasm64" };
      }
      const res = cullFrustumFallback(input);
      telemetry = { ...telemetry, backend: "js-fallback", visibleActors: res.visibleCount, frustumCulled: res.frustumCulledCount, occlusionCulled: 0 };
      return res;
    },
    resolveAvatarPropOverlaps(spheres, opts) {
      const iterations = Math.max(1, Math.min(8, opts?.iterations ?? 3));
      const relaxation = Math.max(0.1, Math.min(1.0, opts?.relaxation ?? 0.55));
      const cellSize = Math.max(0.5, opts?.cellSize ?? 1.6);
      if (wasmRuntime) {
        const res = wasmRuntime.resolveStageSphereOverlaps(spheres, { cellSize, iterations, relaxation, mutateInPlace: true });
        telemetry = { ...telemetry, backend: "wasm64", resolvedOverlapPairs: res.resolvedPairs };
        return { ...res, backend: "wasm64" };
      }
      const res = resolveSphereOverlapsFallback(spheres, iterations, relaxation);
      telemetry = { ...telemetry, backend: "js-fallback", resolvedOverlapPairs: res.resolvedPairs };
      return res;
    },
    getTelemetry: () => telemetry,
    dispose() { disposed = true; wasmRuntime = null; },
  };
}

const tempViewProjMatrix = new THREE.Matrix4();
const viewProjScratch = new Float32Array(16);

/** Three.js 렌더 프레임에서 액터·소품 절두체/Hi-Z 컬링과 구 충돌 분리를 적용한다. */
export function applyStudioThreeFrameWasmAcceleration(params: {
  readonly accelerator: StudioThreeWasmStageAccelerator;
  readonly camera: THREE.PerspectiveCamera;
  readonly actorNodes: ReadonlyMap<string, StudioThreeActorNode>;
  readonly propsGroup?: THREE.Group;
  readonly activeIsHeroScene: boolean;
}): StudioThreeAccelTelemetry {
  const { accelerator, camera, actorNodes, propsGroup, activeIsHeroScene } = params;
  if (activeIsHeroScene || actorNodes.size === 0) return accelerator.getTelemetry();

  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  tempViewProjMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  viewProjScratch.set(tempViewProjMatrix.elements);

  const actorIds: string[] = [];
  const cullEntries: Array<{ id: string; node: StudioThreeActorNode }> = [];
  for (const [id, node] of actorNodes) {
    if (id !== "self" && node.group.visible) { actorIds.push(id); cullEntries.push({ id, node }); }
  }

  const propObjects = propsGroup && propsGroup.visible ? propsGroup.children.slice(0, 48) : [];
  const totalEntities = cullEntries.length + propObjects.length;
  if (totalEntities > 0) {
    const aabbs = new Float32Array(totalEntities * 7);
    for (let i = 0; i < cullEntries.length; i += 1) {
      const p = cullEntries[i].node.group.position, b = i * 7;
      aabbs[b] = p.x - 0.55; aabbs[b + 1] = p.y; aabbs[b + 2] = p.z - 0.55;
      aabbs[b + 3] = p.x + 0.55; aabbs[b + 4] = p.y + 1.9; aabbs[b + 5] = p.z + 0.55; aabbs[b + 6] = 0;
    }
    for (let i = 0; i < propObjects.length; i += 1) {
      const p = propObjects[i].position, b = (cullEntries.length + i) * 7;
      aabbs[b] = p.x - 0.85; aabbs[b + 1] = p.y; aabbs[b + 2] = p.z - 0.85;
      aabbs[b + 3] = p.x + 0.85; aabbs[b + 4] = p.y + 1.6; aabbs[b + 5] = p.z + 0.85; aabbs[b + 6] = 1;
    }
    const culled = accelerator.cullSceneEntities({
      viewProj: viewProjScratch, cameraPos: [camera.position.x, camera.position.y, camera.position.z], lodDistances: [14, 30, 68], aabbs,
    });
    const visibleActorSet = new Set<string>();
    for (let i = 0; i < culled.visibleCount; i += 1) {
      const idx = culled.visibleIndices[i];
      if (idx < actorIds.length) visibleActorSet.add(actorIds[idx]);
    }
    for (const entry of cullEntries) {
      if (!visibleActorSet.has(entry.id)) entry.node.group.visible = false;
    }
  }

  const dynamicNodes = Array.from(actorNodes.entries()).filter(([, node]) => node.group.visible);
  const sphereCount = dynamicNodes.length + propObjects.length;
  if (sphereCount > 1) {
    const spheres = new Float32Array(sphereCount * 5);
    for (let i = 0; i < dynamicNodes.length; i += 1) {
      const [id, node] = dynamicNodes[i], b = i * 5;
      spheres[b] = node.group.position.x; spheres[b + 1] = 0; spheres[b + 2] = node.group.position.z;
      spheres[b + 3] = 0.48; spheres[b + 4] = id === "self" ? 1.0 : id.startsWith("peer:") ? 0.45 : 0;
    }
    for (let i = 0; i < propObjects.length; i += 1) {
      const b = (dynamicNodes.length + i) * 5;
      spheres[b] = propObjects[i].position.x; spheres[b + 1] = 0; spheres[b + 2] = propObjects[i].position.z;
      spheres[b + 3] = 0.72; spheres[b + 4] = 0;
    }
    const resolved = accelerator.resolveAvatarPropOverlaps(spheres, { cellSize: 1.6, iterations: 2, relaxation: 0.5 });
    if (resolved.resolvedPairs > 0) {
      for (let i = 0; i < dynamicNodes.length; i += 1) {
        const b = i * 5;
        if (resolved.spheres[b + 4] > 0) {
          dynamicNodes[i][1].group.position.x = resolved.spheres[b];
          dynamicNodes[i][1].group.position.z = resolved.spheres[b + 2];
        }
      }
    }
  }
  return accelerator.getTelemetry();
}
