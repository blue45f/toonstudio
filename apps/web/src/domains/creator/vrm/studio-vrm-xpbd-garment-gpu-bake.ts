/**
 * VRM 의상·스커트 XPBD 포즈 확정 WebGPU 베이크 오케스트레이터.
 * - `studio-vrm-xpbd-garment-bake.ts`의 예산·펜스·캡슐 규격을 따른다.
 * - 솔브는 `dispatchStudioVrmXpbdGarmentWebGpu`에 위임하며 CPU 자동 폴백을 금지한다(ADR-0018).
 */
import { sha256HexPortable } from "../studio-sha256";
import {
  buildStudioVrmXpbdGarmentCsrGraph, dispatchStudioVrmXpbdGarmentWebGpu,
  type StudioVrmXpbdGarmentCapsule, type StudioVrmXpbdGarmentGpuDeviceLike,
  type StudioVrmXpbdGarmentPinTarget, type StudioVrmXpbdGarmentPoolStats,
  type StudioVrmXpbdGarmentUnavailableReason,
} from "./studio-vrm-webgpu-xpbd-garment-compute";
import {
  STUDIO_VRM_XPBD_GARMENT_BAKE_BUDGETS, STUDIO_VRM_XPBD_GARMENT_BAKE_VERSION,
  STUDIO_VRM_XPBD_GARMENT_SELF_COLLISION_ENABLED, STUDIO_VRM_XPBD_GARMENT_SIMULATION_MODE,
  type StudioVrmXpbdGarmentAnchorFrame, type StudioVrmXpbdGarmentBakeInput,
  type StudioVrmXpbdGarmentCapsuleProxy, type StudioVrmXpbdGarmentKind,
  type StudioVrmXpbdGarmentTopology, type StudioVrmXpbdGarmentUnavailableCode,
  type StudioVrmXpbdGarmentVec3,
} from "./studio-vrm-xpbd-garment-bake";

const CAPSULE_IDS_BY_KIND: Readonly<Record<StudioVrmXpbdGarmentKind, readonly string[]>> = Object.freeze({
  top: Object.freeze(["torso", "hips", "leftThigh", "rightThigh", "leftUpperArm", "rightUpperArm"]),
  "outer-short": Object.freeze(["torso", "hips", "leftThigh", "rightThigh", "leftUpperArm", "rightUpperArm"]),
  "outer-long": Object.freeze(["torso", "hips", "leftThigh", "rightThigh", "leftCalf", "rightCalf"]),
  "bottom-pants": Object.freeze(["hips", "leftThigh", "rightThigh", "leftCalf", "rightCalf"]),
  "bottom-shorts": Object.freeze(["hips", "leftThigh", "rightThigh"]),
});
const DEFAULT_STEPS: Readonly<Record<StudioVrmXpbdGarmentKind, number>> = {
  top: 12, "outer-short": 14, "outer-long": 18, "bottom-pants": 16, "bottom-shorts": 10,
};

export interface StudioVrmXpbdGarmentGpuBakeOptions {
  readonly device?: StudioVrmXpbdGarmentGpuDeviceLike | null;
  readonly useDevicePool?: boolean;
  readonly label?: string;
  readonly globalClearance?: number;
  readonly maxFinalPenetrationM?: number;
}

export interface StudioVrmXpbdGarmentGpuBakeReceipt {
  readonly kind: "studio-vrm-xpbd-garment-gpu-bake-receipt";
  readonly backend: "webgpu-compute";
  readonly version: typeof STUDIO_VRM_XPBD_GARMENT_BAKE_VERSION;
  readonly complete: true;
  readonly mode: typeof STUDIO_VRM_XPBD_GARMENT_SIMULATION_MODE;
  readonly garmentKind: StudioVrmXpbdGarmentKind;
  readonly slot: StudioVrmXpbdGarmentTopology["slot"];
  readonly poseGeneration: number;
  readonly restToPoseSteps: number;
  readonly solverIterations: number;
  readonly particleCount: number;
  readonly triangleCount: number;
  readonly capsuleCount: number;
  readonly capsuleIds: readonly string[];
  readonly selfCollisionEnabled: typeof STUDIO_VRM_XPBD_GARMENT_SELF_COLLISION_ENABLED;
  readonly topologySha256: string;
  readonly kernelTopologySha256: string;
  readonly outputPositionsSha256: string;
  readonly outputSha256: string;
  readonly diagnostics: {
    readonly maxCapsulePenetration: number;
    readonly penetrationCount: number;
    readonly finalCapsulePenetrationById: Readonly<Record<string, number>>;
    readonly bakeWorkUnits: number;
    readonly nonFiniteCount: 0;
    readonly warmBufferAllocations: number;
    readonly pooledBuffersReused: number;
    readonly warmPipelineHits: number;
  };
  readonly receiptSha256: string;
}

export interface StudioVrmXpbdGarmentGpuBakedMesh {
  readonly positions: Float32Array;
  readonly uvs: Float32Array;
  readonly triangleIndices: Uint32Array;
  readonly receipt: StudioVrmXpbdGarmentGpuBakeReceipt;
}

export type StudioVrmXpbdGarmentGpuBakeResult =
  | {
      readonly ok: true;
      readonly status: "ready";
      readonly autoFallbackOccurred: false;
      readonly elapsedMs: number;
      readonly warmBufferAllocations: number;
      readonly penetrationCount: number;
      readonly maxCapsulePenetration: number;
      readonly poolStats: StudioVrmXpbdGarmentPoolStats;
      readonly mesh: StudioVrmXpbdGarmentGpuBakedMesh;
    }
  | {
      readonly ok: false;
      readonly status: "unavailable";
      readonly code: StudioVrmXpbdGarmentUnavailableCode;
      readonly reason: string;
      readonly detail: string;
      readonly autoFallbackOccurred: false;
      readonly elapsedMs: number;
      readonly warmBufferAllocations: number;
      readonly penetrationCount: number;
      readonly maxCapsulePenetration: number;
      readonly poolStats: StudioVrmXpbdGarmentPoolStats | null;
    };

const nowMs = (): number => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
const f32 = (v: number): number => Math.fround(v);
const isRecord = (v: unknown): v is Record<PropertyKey, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const dot = (a: StudioVrmXpbdGarmentVec3, b: StudioVrmXpbdGarmentVec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: StudioVrmXpbdGarmentVec3, b: StudioVrmXpbdGarmentVec3): StudioVrmXpbdGarmentVec3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const normVec = (v: StudioVrmXpbdGarmentVec3): StudioVrmXpbdGarmentVec3 | null => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return Number.isFinite(l) && l >= 1e-6 ? [f32(v[0] / l), f32(v[1] / l), f32(v[2] / l)] : null;
};
const hashText = (text: string): string => sha256HexPortable(new TextEncoder().encode(text));
const hashF32 = (arr: Float32Array): string => {
  const bytes = new Uint8Array(4 + arr.length * 4);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, arr.length, true);
  for (let i = 0; i < arr.length; i += 1) view.setFloat32(4 + i * 4, arr[i]!, true);
  return sha256HexPortable(bytes);
};
const checkVec3 = (v: unknown): v is StudioVrmXpbdGarmentVec3 =>
  Array.isArray(v) && v.length === 3 && v.every((c) => typeof c === "number" && Number.isFinite(c) && Math.abs(c) <= STUDIO_VRM_XPBD_GARMENT_BAKE_BUDGETS.maxCoordinateMagnitude);

function fail(
  code: StudioVrmXpbdGarmentUnavailableCode,
  reason: string,
  detail: string,
  startMs: number,
  extra?: { readonly warmBufferAllocations?: number; readonly penetrationCount?: number; readonly maxCapsulePenetration?: number; readonly poolStats?: StudioVrmXpbdGarmentPoolStats | null },
): StudioVrmXpbdGarmentGpuBakeResult {
  return Object.freeze({
    ok: false, status: "unavailable", code, reason, detail, autoFallbackOccurred: false,
    elapsedMs: Math.max(0, nowMs() - startMs), warmBufferAllocations: extra?.warmBufferAllocations ?? 0,
    penetrationCount: extra?.penetrationCount ?? 0, maxCapsulePenetration: extra?.maxCapsulePenetration ?? 0,
    poolStats: extra?.poolStats ?? null,
  });
}

function normalizeFrame(value: unknown): StudioVrmXpbdGarmentAnchorFrame | null {
  if (!isRecord(value) || !checkVec3(value.center) || !checkVec3(value.right) || !checkVec3(value.up) || !checkVec3(value.forward)) return null;
  const r = normVec(value.right); const su = normVec(value.up); const sf = normVec(value.forward);
  if (!r || !su || !sf) return null;
  const dRU = dot(r, su);
  const u = normVec([su[0] - r[0] * dRU, su[1] - r[1] * dRU, su[2] - r[2] * dRU]);
  const f = u ? normVec(cross(r, u)) : null;
  if (!u || !f || dot(f, sf) < 0.5) return null;
  return { center: [f32(value.center[0]), f32(value.center[1]), f32(value.center[2])], right: r, up: u, forward: f };
}

function extractValidatedCapsules(
  kind: StudioVrmXpbdGarmentKind,
  body: unknown,
  clearance: number,
): readonly StudioVrmXpbdGarmentCapsule[] | { readonly code: StudioVrmXpbdGarmentUnavailableCode; readonly detail: string } {
  if (!isRecord(body)) return { code: "missing-input", detail: "인체 캡슐 프록시 정보가 필요해요." };
  const out: StudioVrmXpbdGarmentCapsule[] = [];
  for (const id of CAPSULE_IDS_BY_KIND[kind]) {
    const raw = body[id];
    if (!isRecord(raw)) return { code: "missing-input", detail: `인체 캡슐(${id})이 누락됐어요.` };
    const c = raw as unknown as StudioVrmXpbdGarmentCapsuleProxy;
    if (!checkVec3(c.restHead) || !checkVec3(c.restTail) || !checkVec3(c.currentHead) || !checkVec3(c.currentTail)) {
      return { code: "invalid-input", detail: `인체 캡슐(${id}) 좌표가 유효하지 않아요.` };
    }
    if (typeof c.radius !== "number" || !Number.isFinite(c.radius) || c.radius < 0.004 || c.radius > 0.5) {
      return { code: "invalid-input", detail: `인체 캡슐(${id}) 반지름이 범위를 벗어났어요.` };
    }
    if (c.friction !== undefined && (typeof c.friction !== "number" || !Number.isFinite(c.friction) || c.friction < 0 || c.friction > 1)) {
      return { code: "invalid-input", detail: `인체 캡슐(${id}) 마찰계수가 범위를 벗어났어요.` };
    }
    out.push({ id, restHead: c.restHead, restTail: c.restTail, currentHead: c.currentHead, currentTail: c.currentTail, radius: f32(c.radius), clearance, friction: f32(c.friction ?? 0.35) });
  }
  return out;
}

function buildPinTargets(
  topology: StudioVrmXpbdGarmentTopology,
  currentAnchor: StudioVrmXpbdGarmentAnchorFrame,
  capsules: readonly StudioVrmXpbdGarmentCapsule[],
): readonly StudioVrmXpbdGarmentPinTarget[] {
  const rw = topology.restAnchor;
  if (topology.kind !== "bottom-pants" && topology.kind !== "bottom-shorts") {
    return Array.from(topology.pinnedParticleIndices, (particle) => {
      const o = particle * 3;
      const [rx, ry, rz] = [topology.restPositions[o]!, topology.restPositions[o + 1]!, topology.restPositions[o + 2]!];
      const d: StudioVrmXpbdGarmentVec3 = [rx - rw.center[0], ry - rw.center[1], rz - rw.center[2]];
      const [lx, ly, lz] = [dot(d, rw.right), dot(d, rw.up), dot(d, rw.forward)];
      return {
        particle, restPosition: [rx, ry, rz] as const,
        currentPosition: [
          f32(currentAnchor.center[0] + currentAnchor.right[0] * lx + currentAnchor.up[0] * ly + currentAnchor.forward[0] * lz),
          f32(currentAnchor.center[1] + currentAnchor.right[1] * lx + currentAnchor.up[1] * ly + currentAnchor.forward[1] * lz),
          f32(currentAnchor.center[2] + currentAnchor.right[2] * lx + currentAnchor.up[2] * ly + currentAnchor.forward[2] * lz),
        ] as const,
      };
    });
  }
  const targets: StudioVrmXpbdGarmentPinTarget[] = [];
  for (let tubeIdx = 0; tubeIdx < topology.tubeCount; tubeIdx += 1) {
    const dim = topology.tubes[tubeIdx]!;
    const thigh = capsules.find((c) => c.id === (tubeIdx === 0 ? "leftThigh" : "rightThigh"))!;
    const axis = normVec([thigh.currentTail[0] - thigh.currentHead[0], thigh.currentTail[1] - thigh.currentHead[1], thigh.currentTail[2] - thigh.currentHead[2]]) ?? [0, -1, 0];
    const proj = dot(currentAnchor.right, axis);
    const right = normVec([currentAnchor.right[0] - axis[0] * proj, currentAnchor.right[1] - axis[1] * proj, currentAnchor.right[2] - axis[2] * proj]) ?? currentAnchor.forward;
    const forward = normVec(cross(axis, right)) ?? [0, 0, 1];
    for (let seg = 0; seg < topology.segmentCount; seg += 1) {
      const particle = tubeIdx * topology.segmentCount * topology.ringCount + seg;
      const o = particle * 3; const angle = (seg / topology.segmentCount) * Math.PI * 2;
      const [cx, cz] = [Math.cos(angle) * dim.startRadiusX, Math.sin(angle) * dim.startRadiusX];
      targets.push({
        particle, restPosition: [topology.restPositions[o]!, topology.restPositions[o + 1]!, topology.restPositions[o + 2]!] as const,
        currentPosition: [f32(thigh.currentHead[0] + right[0] * cx + forward[0] * cz), f32(thigh.currentHead[1] + right[1] * cx + forward[1] * cz), f32(thigh.currentHead[2] + right[2] * cx + forward[2] * cz)] as const,
      });
    }
  }
  return targets;
}

function pointSegmentDist(p: StudioVrmXpbdGarmentVec3, h: StudioVrmXpbdGarmentVec3, t: StudioVrmXpbdGarmentVec3): number {
  const [sx, sy, sz] = [t[0] - h[0], t[1] - h[1], t[2] - h[2]];
  const lenSq = sx * sx + sy * sy + sz * sz;
  const k = lenSq > 1e-12 ? Math.min(1, Math.max(0, ((p[0] - h[0]) * sx + (p[1] - h[1]) * sy + (p[2] - h[2]) * sz) / lenSq)) : 0;
  return Math.hypot(p[0] - (h[0] + sx * k), p[1] - (h[1] + sy * k), p[2] - (h[2] + sz * k));
}

const mapGpuReason = (r: StudioVrmXpbdGarmentUnavailableReason): StudioVrmXpbdGarmentUnavailableCode =>
  r === "invalid-input" ? "invalid-input" : r === "budget-exceeded" ? "budget-exceeded" : "solver-unavailable";

/** 확정된 VRM 의상 포즈를 WebGPU `@compute` 풀에서 1회 베이크한다(ADR-0018: CPU 자동 폴백 금지). */
export async function bakeStudioVrmXpbdGarmentPoseGpu(
  topology: StudioVrmXpbdGarmentTopology,
  input: StudioVrmXpbdGarmentBakeInput,
  options: StudioVrmXpbdGarmentGpuBakeOptions = {},
): Promise<StudioVrmXpbdGarmentGpuBakeResult> {
  const startMs = nowMs();
  if (!isRecord(topology) || !isRecord(input)) return fail("missing-input", "missing-input", "토폴로지와 베이크 입력이 필요해요.", startMs);
  if (input.expectedTopologySha256 === undefined || input.expectedPoseGeneration === undefined || input.poseGeneration === undefined) {
    return fail("missing-input", "missing-input", "포즈 세대와 토폴로지 SHA-256 펜스가 필요해요.", startMs);
  }
  if (!Number.isSafeInteger(input.expectedPoseGeneration) || !Number.isSafeInteger(input.poseGeneration) || input.expectedPoseGeneration < 0 || input.poseGeneration < 0) {
    return fail("invalid-input", "invalid-input", "포즈 세대 번호는 0 이상의 정수여야 해요.", startMs);
  }
  if (input.expectedPoseGeneration !== input.poseGeneration) return fail("stale-input", "stale-input", "요청한 포즈 세대와 현재 세대가 달라요.", startMs);
  if (input.expectedTopologySha256 !== topology.topologySha256) return fail("stale-input", "stale-input", "의상 토폴로지 해시가 오래됐어요.", startMs);
  if (topology.compiledModel.particleCount !== topology.particleCount || topology.restPositions.length !== topology.particleCount * 3) {
    return fail("topology-mismatch", "topology-mismatch", "의상 토폴로지 정점 수와 컴파일 모델이 일치하지 않아요.", startMs);
  }
  const currentAnchor = normalizeFrame(input.currentAnchor);
  if (!currentAnchor) return fail("invalid-input", "invalid-input", "현재 앵커 기준 좌표계가 유효하지 않아요.", startMs);
  const globalClearance = options.globalClearance ?? 0;
  const maxPenAllowed = options.maxFinalPenetrationM ?? 0.001;
  if (!Number.isFinite(globalClearance) || globalClearance < 0 || !Number.isFinite(maxPenAllowed) || maxPenAllowed < 0) {
    return fail("invalid-input", "invalid-input", "관통 허용 오차·여유 간격 설정이 유효하지 않아요.", startMs);
  }
  const capsulesOrErr = extractValidatedCapsules(topology.kind, input.body, globalClearance);
  if ("code" in capsulesOrErr) return fail(capsulesOrErr.code, capsulesOrErr.code, capsulesOrErr.detail, startMs);
  const capsules = capsulesOrErr;
  const restToPoseSteps = input.restToPoseSteps ?? DEFAULT_STEPS[topology.kind];
  const solverIterations = input.solverIterations ?? topology.solverIterations;
  const budgets = STUDIO_VRM_XPBD_GARMENT_BAKE_BUDGETS;
  if (!Number.isInteger(restToPoseSteps) || restToPoseSteps < 1 || restToPoseSteps > budgets.maxRestToPoseSteps) {
    return fail(restToPoseSteps > budgets.maxRestToPoseSteps ? "budget-exceeded" : "invalid-input", "invalid-steps", "restToPoseSteps 범위가 유효하지 않아요.", startMs);
  }
  if (!Number.isInteger(solverIterations) || solverIterations < 1 || solverIterations > budgets.maxSolverIterations) {
    return fail(solverIterations > budgets.maxSolverIterations ? "budget-exceeded" : "invalid-input", "invalid-iterations", "solverIterations 범위가 유효하지 않아요.", startMs);
  }
  const bakeWorkUnits = topology.particleCount * solverIterations * restToPoseSteps;
  if (bakeWorkUnits > budgets.maxBakeWorkUnits) return fail("budget-exceeded", "budget-exceeded", "의상 베이크 연산 예산을 초과했어요.", startMs);

  try {
    const model = topology.compiledModel;
    const csrGraph = buildStudioVrmXpbdGarmentCsrGraph({
      particleCount: topology.particleCount, restPositions: topology.restPositions,
      structuralPairs: model.structuralPairs, structuralRestLengths: model.structuralRestLengths,
      structuralCompliance: model.structuralCompliance, bendPairs: model.bendPairs,
      bendRestLengths: model.bendRestLengths, bendCompliance: model.bendCompliance,
    });
    const gpuRes = await dispatchStudioVrmXpbdGarmentWebGpu({
      device: options.device ?? null, readback: true, useDevicePool: options.useDevicePool ?? true,
      label: options.label ?? "studio-vrm-xpbd-garment-gpu-bake",
      simulation: {
        restPositions: topology.restPositions, particleRadii: model.particleRadii, csrGraph,
        pinTargets: buildPinTargets(topology, currentAnchor, capsules), capsules,
        substeps: restToPoseSteps, iterations: solverIterations, globalClearance,
      },
    });
    if (gpuRes.status !== "dispatched") return fail(mapGpuReason(gpuRes.reason), gpuRes.reason, gpuRes.messageKo, startMs);
    const positions = gpuRes.positions;
    if (!positions || positions.length !== topology.particleCount * 3) {
      return fail("numerical-failure", "missing-readback", "GPU 리드백 좌표 버퍼가 비어 있거나 길이가 맞지 않아요.", startMs, { warmBufferAllocations: gpuRes.poolStats.newBuffersAllocated, poolStats: gpuRes.poolStats });
    }
    for (let i = 0; i < positions.length; i += 1) {
      if (!Number.isFinite(positions[i]!)) {
        return fail("numerical-failure", "non-finite-position", "베이크 결과 좌표에 비유한 값이 포함됐어요.", startMs, { warmBufferAllocations: gpuRes.poolStats.newBuffersAllocated, poolStats: gpuRes.poolStats });
      }
    }
    const pinnedSet = new Set(topology.pinnedParticleIndices);
    const byId: Record<string, number> = Object.fromEntries(capsules.map((c) => [c.id ?? "capsule", 0]));
    let maxCapsulePenetration = 0; let penetrationCount = 0;
    for (let p = 0; p < topology.particleCount; p += 1) {
      if (pinnedSet.has(p)) continue;
      const pt: StudioVrmXpbdGarmentVec3 = [positions[p * 3]!, positions[p * 3 + 1]!, positions[p * 3 + 2]!];
      let hit = false;
      for (const cap of capsules) {
        const pen = Math.max(0, cap.radius + (cap.clearance ?? 0) + model.particleRadii[p]! - pointSegmentDist(pt, cap.currentHead, cap.currentTail));
        const key = cap.id ?? "capsule";
        if (pen > byId[key]!) byId[key] = f32(pen);
        if (pen > maxCapsulePenetration) maxCapsulePenetration = pen;
        if (pen > maxPenAllowed) hit = true;
      }
      if (hit) penetrationCount += 1;
    }
    const roundedMaxPen = f32(maxCapsulePenetration);
    if (penetrationCount > 0) {
      return fail("collision-unresolved", "collision-unresolved", `인체 캡슐 관통 정점 ${penetrationCount}개(최대 ${(roundedMaxPen * 1000).toFixed(2)}mm)가 남아 있어요.`, startMs, { warmBufferAllocations: gpuRes.poolStats.newBuffersAllocated, penetrationCount, maxCapsulePenetration: roundedMaxPen, poolStats: gpuRes.poolStats });
    }
    const outputPositionsSha256 = hashF32(positions);
    const bodyWithoutHash: Omit<StudioVrmXpbdGarmentGpuBakeReceipt, "receiptSha256"> = {
      kind: "studio-vrm-xpbd-garment-gpu-bake-receipt", backend: "webgpu-compute",
      version: STUDIO_VRM_XPBD_GARMENT_BAKE_VERSION, complete: true, mode: STUDIO_VRM_XPBD_GARMENT_SIMULATION_MODE,
      garmentKind: topology.kind, slot: topology.slot, poseGeneration: input.poseGeneration,
      restToPoseSteps, solverIterations, particleCount: topology.particleCount, triangleCount: topology.triangleCount,
      capsuleCount: capsules.length, capsuleIds: Object.freeze(capsules.map((c) => c.id ?? "capsule")),
      selfCollisionEnabled: STUDIO_VRM_XPBD_GARMENT_SELF_COLLISION_ENABLED,
      topologySha256: topology.topologySha256, kernelTopologySha256: model.topologySha256, outputPositionsSha256,
      outputSha256: hashText(`${topology.topologySha256}|${outputPositionsSha256}|pose=${input.poseGeneration}|backend=webgpu`),
      diagnostics: Object.freeze({
        maxCapsulePenetration: roundedMaxPen, penetrationCount: 0, finalCapsulePenetrationById: Object.freeze(byId),
        bakeWorkUnits, nonFiniteCount: 0, warmBufferAllocations: gpuRes.poolStats.newBuffersAllocated,
        pooledBuffersReused: gpuRes.poolStats.pooledBuffersReused, warmPipelineHits: gpuRes.poolStats.warmPipelineHits,
      }),
    };
    return Object.freeze({
      ok: true, status: "ready", autoFallbackOccurred: false, elapsedMs: Math.max(0, nowMs() - startMs),
      warmBufferAllocations: gpuRes.poolStats.newBuffersAllocated, penetrationCount: 0,
      maxCapsulePenetration: roundedMaxPen, poolStats: gpuRes.poolStats,
      mesh: Object.freeze({ positions, uvs: new Float32Array(topology.uvs), triangleIndices: new Uint32Array(topology.triangleIndices), receipt: Object.freeze({ ...bodyWithoutHash, receiptSha256: hashText(JSON.stringify(bodyWithoutHash)) }) }),
    });
  } catch (error) {
    return fail("invalid-input", "bake-exception", error instanceof Error ? error.message : String(error), startMs);
  }
}
