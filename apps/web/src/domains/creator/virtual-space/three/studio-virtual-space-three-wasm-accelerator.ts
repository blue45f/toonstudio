/**
 * 가상 스튜디오 3D 무대용 Rust WASM64 가속 브리지 (`cull_scene_frustum_and_hiz_into` + `resolve_sphere_overlaps`).
 * - 동적 `import()`만 사용해 `check:studio-eager-graph` 번들 예산을 0B로 유지한다.
 * - WASM64 미준비·Headless·Canvas 폴백 환경에서는 순수 JS 절두체 컬링 및 구 충돌 해소로 자동 폴백한다.
 */

import * as THREE from "three";

import type {
  StudioWasm64ExtendedSuiteRuntime,
  WasmStageCullInput,
  WasmVerletSpringInput,
  WasmVerletSpringResult,
} from "../../wasm64-runtime-bridge/wasm64-extended-suite-types";
import type {
  WasmCcdSpineIkInput,
  WasmCcdSpineIkResult,
  WasmNpcCrowdSteerInput,
  WasmNpcCrowdSteerResult,
  WasmTwoBoneIkInput,
  WasmTwoBoneIkResult,
} from "../../wasm64-runtime-bridge/wasm64-extended-suite-virtual-space";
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

export interface StudioThreeNpcSteerResult extends WasmNpcCrowdSteerResult {
  readonly backend: StudioThreeAccelBackend;
}

export interface StudioThreeVerletResult extends WasmVerletSpringResult {
  readonly backend: StudioThreeAccelBackend;
}

export interface StudioThreeTwoBoneIkResult extends WasmTwoBoneIkResult {
  readonly backend: StudioThreeAccelBackend;
}

export interface StudioThreeCcdIkResult extends WasmCcdSpineIkResult {
  readonly backend: StudioThreeAccelBackend;
}

export interface StudioThreeWasmStageAccelerator {
  warmUp(): Promise<boolean>;
  isWasmReady(): boolean;
  cullSceneEntities(input: StudioThreeCullEntitiesInput): StudioThreeCullEntitiesResult;
  resolveAvatarPropOverlaps(
    spheres: Float32Array,
    options?: { readonly cellSize?: number; readonly iterations?: number; readonly relaxation?: number },
  ): StudioThreeOverlapResolveResult;
  stepNpcCrowdSteering(input: WasmNpcCrowdSteerInput): StudioThreeNpcSteerResult;
  stepVerletSpringChains(input: WasmVerletSpringInput): StudioThreeVerletResult;
  solveTwoBoneIk3d(input: WasmTwoBoneIkInput): StudioThreeTwoBoneIkResult;
  solveCcdSpineIk3d(input: WasmCcdSpineIkInput): StudioThreeCcdIkResult;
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
function stepNpcCrowdSteeringFallback(input: WasmNpcCrowdSteerInput): StudioThreeNpcSteerResult {
  const count = Math.max(0, input.npcCount);
  const next = new Float32Array(input.npcsSoa);
  if (count === 0 || !Number.isFinite(input.dtSec) || input.dtSec <= 0) {
    return { backend: "js-fallback", npcsSoa: next, activeMovingCount: 0 };
  }
  const dt = Math.min(input.dtSec, 0.05);
  const maxSpeed = Math.max(0.1, Math.min(500, input.maxSpeed));
  const accel = Math.max(0.1, Math.min(2000, input.accel));
  const arrivalRadius = Math.max(0.05, input.arrivalRadius);
  const sepRadius = Math.max(0.2, input.separationRadius);
  let activeMovingCount = 0;

  for (let i = 0; i < count; i += 1) {
    const b = i * 8;
    const x = next[b] ?? 0, z = next[b + 1] ?? 0;
    let vx = next[b + 2] ?? 0, vz = next[b + 3] ?? 0;
    const r = Math.max(0.05, next[b + 4] ?? 0.35);
    const gx = next[b + 5] ?? x, gz = next[b + 6] ?? z;
    const dist = Math.hypot(gx - x, gz - z);
    let sx = dist > 1e-4 ? ((gx - x) / dist) * maxSpeed * Math.min(1, dist / arrivalRadius) : 0;
    let sz = dist > 1e-4 ? ((gz - z) / dist) * maxSpeed * Math.min(1, dist / arrivalRadius) : 0;
    for (let j = 0; j < count; j += 1) {
      if (i === j) continue;
      const ob = j * 8;
      const dx = x - (next[ob] ?? 0), dz = z - (next[ob + 1] ?? 0);
      const d = Math.hypot(dx, dz);
      const range = Math.max(sepRadius, r + Math.max(0.05, next[ob + 4] ?? 0.35));
      if (d > 1e-4 && d < range) {
        const push = ((range - d) / range) * maxSpeed * input.separationWeight;
        sx += (dx / d) * push;
        sz += (dz / d) * push;
      }
    }
    const blend = Math.min(1, accel * dt);
    vx += (sx - vx) * blend;
    vz += (sz - vz) * blend;
    const spd = Math.hypot(vx, vz);
    if (spd > maxSpeed && spd > 1e-8) {
      vx *= maxSpeed / spd;
      vz *= maxSpeed / spd;
    }
    next[b] = Math.max(-input.worldHalfX + r, Math.min(input.worldHalfX - r, x + vx * dt));
    next[b + 1] = Math.max(-input.worldHalfZ + r, Math.min(input.worldHalfZ - r, z + vz * dt));
    next[b + 2] = vx;
    next[b + 3] = vz;
    if (Math.hypot(vx, vz) > 0.02) {
      next[b + 7] = Math.atan2(vx, vz);
      activeMovingCount += 1;
    }
  }
  return { backend: "js-fallback", npcsSoa: next, activeMovingCount };
}

function stepVerletSpringFallback(input: WasmVerletSpringInput): StudioThreeVerletResult {
  const posXyz = new Float32Array(input.posXyz);
  const prevXyz = new Float32Array(input.prevXyz);
  const dt = Math.min(input.params?.dt ?? 1 / 60, 0.05);
  const gravity = input.params?.gravityY ?? -9.81;
  const damping = input.params?.damping ?? 0.96;
  const floorY = input.params?.floorY ?? 0;
  const count = Math.floor(posXyz.length / 3);
  for (let i = 0; i < count; i += 1) {
    if ((input.invMass[i] ?? 0) <= 0) continue;
    const b = i * 3;
    const x = posXyz[b]!, y = posXyz[b + 1]!, z = posXyz[b + 2]!;
    const vx = (x - prevXyz[b]!) * damping;
    const vy = (y - prevXyz[b + 1]!) * damping;
    const vz = (z - prevXyz[b + 2]!) * damping;
    prevXyz[b] = x; prevXyz[b + 1] = y; prevXyz[b + 2] = z;
    posXyz[b] = x + vx;
    posXyz[b + 1] = Math.max(floorY, y + vy + gravity * dt * dt);
    posXyz[b + 2] = z + vz;
  }
  return { backend: "js-fallback", posXyz, prevXyz, particleCount: count };
}

function solveTwoBoneIkFallback(input: WasmTwoBoneIkInput): StudioThreeTwoBoneIkResult {
  const [rx, ry, rz] = input.root;
  const [tx, ty, tz] = input.target;
  const [px, py, pz] = input.pole;
  const dx = tx - rx, dy = ty - ry, dz = tz - rz;
  const dist = Math.max(1e-5, Math.hypot(dx, dy, dz));
  const maxReach = Math.max(1e-4, (input.upperLen + input.lowerLen) * (input.softExtensionRatio ?? 0.995));
  const scale = dist > maxReach ? maxReach / dist : 1;
  const ex = rx + dx * scale, ey = ry + dy * scale, ez = rz + dz * scale;
  const pLen = Math.max(1e-5, Math.hypot(px - rx, py - ry, pz - rz));
  const mx = (rx + ex) * 0.5 + ((px - rx) / pLen) * 0.08;
  const my = (ry + ey) * 0.5 + ((py - ry) / pLen) * 0.08;
  const mz = (rz + ez) * 0.5 + ((pz - rz) / pLen) * 0.08;
  return {
    backend: "js-fallback",
    mid: [mx, my, mz],
    end: [ex, ey, ez],
    clampedTarget: [ex, ey, ez],
    bendAngleRad: 0.4,
    targetError: Math.hypot(tx - ex, ty - ey, tz - ez),
    statusBits: 0,
  };
}

function solveCcdSpineIkFallback(input: WasmCcdSpineIkInput): StudioThreeCcdIkResult {
  const next = new Float32Array(input.jointsXyz);
  const tip = Math.max(0, (input.jointCount - 1) * 3);
  const curX = next[tip] ?? 0, curY = next[tip + 1] ?? 0, curZ = next[tip + 2] ?? 0;
  const blend = 0.35;
  next[tip] = curX + (input.target[0] - curX) * blend;
  next[tip + 1] = curY + (input.target[1] - curY) * blend;
  next[tip + 2] = curZ + (input.target[2] - curZ) * blend;
  return {
    backend: "js-fallback",
    jointsXyz: next,
    finalDistanceM: Math.hypot(input.target[0] - next[tip]!, input.target[1] - next[tip + 1]!, input.target[2] - next[tip + 2]!),
    statusCode: 0,
  };
}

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
    stepNpcCrowdSteering(input) {
      if (wasmRuntime?.virtualSpaceSim) {
        return { ...wasmRuntime.virtualSpaceSim.stepNpcCrowdSteering(input), backend: "wasm64" };
      }
      return stepNpcCrowdSteeringFallback(input);
    },
    stepVerletSpringChains(input) {
      if (wasmRuntime) {
        return { ...wasmRuntime.stepVerletSpringChainsSoa(input), backend: "wasm64" };
      }
      return stepVerletSpringFallback(input);
    },
    solveTwoBoneIk3d(input) {
      if (wasmRuntime?.virtualSpaceSim) {
        return { ...wasmRuntime.virtualSpaceSim.solveTwoBoneIk3d(input), backend: "wasm64" };
      }
      return solveTwoBoneIkFallback(input);
    },
    solveCcdSpineIk3d(input) {
      if (wasmRuntime?.virtualSpaceSim) {
        return { ...wasmRuntime.virtualSpaceSim.solveCcdSpineIk3d(input), backend: "wasm64" };
      }
      return solveCcdSpineIkFallback(input);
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
