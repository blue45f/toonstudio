/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  bakeStudioVrmXpbdGarmentPose,
  createStudioVrmXpbdGarmentTopology,
  type StudioVrmXpbdGarmentAnchorFrame,
  type StudioVrmXpbdGarmentBodyProxies,
  type StudioVrmXpbdGarmentCapsuleProxy,
  type StudioVrmXpbdGarmentKind,
  type StudioVrmXpbdGarmentMetrics,
  type StudioVrmXpbdGarmentVec3,
} from "../../vrm/studio-vrm-xpbd-garment-bake";
import {
  compileStudioClothXpbdModelV2,
  createStudioClothXpbdRuntimeV2,
  stepStudioClothXpbdV2,
  type StudioClothXpbdCapsuleFrameV2,
  type StudioClothXpbdCompiledModelV2,
} from "../../workspace/cloth-xpbd-kernel";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "./scene3d-wasm64-loader";
import {
  SCENE3D_XPBD_BUILD_SELF_COLLISION_PAIRS_EXPORT_NAME,
  SCENE3D_XPBD_FINALIZE_VELOCITY_METRICS_EXPORT_NAME,
  SCENE3D_XPBD_PROJECT_BODY_CAPSULES_EXPORT_NAME,
  SCENE3D_XPBD_SOLVE_CAPSULES_EXPORT_NAME,
  SCENE3D_XPBD_SOLVE_DISTANCE_EXPORT_NAME,
  SCENE3D_XPBD_SOLVE_SELF_COLLISION_EXPORT_NAME,
  SCENE3D_XPBD_STEP_SUBSTEP_EXPORT_NAME,
  tryWasmBuildXpbdSelfCollisionPairs,
  tryWasmFinalizeXpbdVelocityFrictionAndMetrics,
  tryWasmProjectVrmGarmentBodyCapsuleContacts,
  tryWasmSolveXpbdDistanceConstraints,
  tryWasmSolveXpbdSampledCapsules,
  tryWasmSolveXpbdSelfCollisionPairs,
  tryWasmStepXpbdSubstep,
  type WasmXpbdNamedBodyCapsule,
  type WasmXpbdSelectedCapsuleContact,
} from "./scene3d-wasm64-xpbd-cloth-ops";

const PUBLIC_WASM_DIR = path.join(path.resolve(process.cwd()), "apps/web/public/wasm");

function readWasmBinary(fileName: string): Uint8Array {
  const fullPath = path.join(PUBLIC_WASM_DIR, fileName);
  expect(existsSync(fullPath)).toBe(true);
  const raw = readFileSync(fullPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function buildClothGridModel(cols: number, rows: number): StudioClothXpbdCompiledModelV2 {
  const count = cols * rows;
  const restPositions = new Float32Array(count * 3);
  const spacing = 0.05;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = (r * cols + c) * 3;
      restPositions[idx] = (c - (cols - 1) * 0.5) * spacing;
      restPositions[idx + 1] = 1.4 - r * spacing;
      restPositions[idx + 2] = 0.16 + Math.sin(c * 0.3) * 0.01;
    }
  }
  const triList: number[] = [];
  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const i0 = r * cols + c;
      const i1 = i0 + 1;
      const i2 = i0 + cols;
      const i3 = i2 + 1;
      triList.push(i0, i2, i1, i1, i2, i3);
    }
  }
  const seamPairs = new Uint32Array([0, cols - 1, cols, 2 * cols - 1]);
  const res = compileStudioClothXpbdModelV2({
    restPositions,
    triangleIndices: Uint32Array.from(triList),
    fixedParticleIndices: new Uint32Array([0, cols - 1]),
    seams: [{ id: "top-hem", pairs: seamPairs, restLengths: new Float32Array([0.35, 0.35]), compliance: 0.0005 }],
    structuralCompliance: 0.000_002,
    bendCompliance: 0.000_06,
    selfCollisionEnabled: false,
    gravity: [0.4, -9.81, -0.3],
    solverIterations: 8,
  });
  if (!res.ok) throw new Error(`${res.code}: ${res.detail}`);
  return res.model;
}

const METRICS: StudioVrmXpbdGarmentMetrics = {
  totalHeight: 1.6,
  headUnits: 8,
  hipsHeight: 0.95,
  legLength: 0.86,
  shoulderSpan: 0.18,
};

const REST_CHEST: StudioVrmXpbdGarmentAnchorFrame = {
  center: [0, 1.42, 0], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, 1],
};
const CURRENT_CHEST: StudioVrmXpbdGarmentAnchorFrame = {
  center: [0.03, 1.45, 0.02], right: [0.98, 0, -0.2], up: [0, 1, 0], forward: [0.2, 0, 0.98],
};
const REST_WAIST: StudioVrmXpbdGarmentAnchorFrame = {
  center: [0, 0.95, 0], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, 1],
};
const CURRENT_WAIST: StudioVrmXpbdGarmentAnchorFrame = {
  center: [0.03, 0.98, 0.02], right: [0.98, 0, -0.2], up: [0, 1, 0], forward: [0.2, 0, 0.98],
};

function makeCapsule(
  restHead: StudioVrmXpbdGarmentVec3,
  restTail: StudioVrmXpbdGarmentVec3,
  currentHead: StudioVrmXpbdGarmentVec3,
  currentTail: StudioVrmXpbdGarmentVec3,
  radius: number,
): StudioVrmXpbdGarmentCapsuleProxy {
  return { restHead, restTail, currentHead, currentTail, radius, friction: 0.4 };
}

function makeTorsoBody(): StudioVrmXpbdGarmentBodyProxies {
  return {
    torso: makeCapsule([0, 1.02, 0], [0, 1.46, 0], [0.03, 1.05, 0.02], [0.03, 1.49, 0.02], 0.125),
    hips: makeCapsule([-0.1, 0.92, 0], [0.1, 0.92, 0], [-0.07, 0.95, 0.02], [0.13, 0.95, 0.02], 0.11),
    leftThigh: makeCapsule([-0.08, 0.88, 0], [-0.08, 0.5, 0], [-0.05, 0.91, 0.02], [-0.22, 0.56, 0.1], 0.075),
    rightThigh: makeCapsule([0.08, 0.88, 0], [0.08, 0.5, 0], [0.11, 0.91, 0.02], [0.22, 0.56, -0.08], 0.075),
    leftCalf: makeCapsule([-0.08, 0.5, 0], [-0.08, 0.14, 0], [-0.22, 0.56, 0.1], [-0.18, 0.17, 0.18], 0.065),
    rightCalf: makeCapsule([0.08, 0.5, 0], [0.08, 0.14, 0], [0.22, 0.56, -0.08], [0.2, 0.17, -0.16], 0.065),
    leftUpperArm: makeCapsule([-0.19, 1.42, 0], [-0.21, 1.16, 0], [-0.16, 1.45, 0.02], [-0.26, 1.2, 0.06], 0.05),
    rightUpperArm: makeCapsule([0.19, 1.42, 0], [0.21, 1.16, 0], [0.22, 1.45, 0.02], [0.3, 1.2, -0.04], 0.05),
  };
}

describe("XPBD 의상 거리 제약·스웹 캡슐 충돌·인체 캡슐 접촉 투영 WASM64/WASM32 정밀 동등성", () => {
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

  afterEach(() => {
    resetScene3dWasmKernelCache(null);
  });

  afterAll(() => {
    kernel64.dispose();
    kernel32.dispose();
  });

  it("실물 wasm64/wasm32 바이너리가 XPBD 7종 심볼(전체 63개 export)을 모두 export한다", () => {
    for (const kernel of [kernel64, kernel32]) {
      const ex = kernel.getRawAccess().exports;
      expect(Object.keys(ex).length).toBe(63);
      expect(typeof ex[SCENE3D_XPBD_SOLVE_DISTANCE_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_XPBD_SOLVE_CAPSULES_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_XPBD_PROJECT_BODY_CAPSULES_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_XPBD_SOLVE_SELF_COLLISION_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_XPBD_FINALIZE_VELOCITY_METRICS_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_XPBD_STEP_SUBSTEP_EXPORT_NAME]).toBe("function");
      expect(typeof ex[SCENE3D_XPBD_BUILD_SELF_COLLISION_PAIRS_EXPORT_NAME]).toBe("function");
    }
  });

  it("stepStudioClothXpbdV2가 JS 기준 구현과 WASM64/WASM32 사이에서 0-ULP 및 receiptSha256 완전 일치한다", () => {
    const model = buildClothGridModel(10, 10);
    const capsules: StudioClothXpbdCapsuleFrameV2[] = [
      {
        id: "torso",
        previousHead: [0, 0.9, 0.08],
        previousTail: [0, 1.45, 0.08],
        currentHead: [0.02, 0.92, 0.14],
        currentTail: [0.02, 1.47, 0.14],
        radius: 0.12,
        friction: 0.45,
        compliance: 0.000_01,
      },
      {
        id: "arm",
        previousHead: [-0.18, 1.35, 0.1],
        previousTail: [-0.25, 1.05, 0.12],
        currentHead: [-0.14, 1.36, 0.16],
        currentTail: [-0.2, 1.08, 0.18],
        radius: 0.06,
        friction: 0.3,
        compliance: 0,
      },
    ];
    const runSteps = (kernel: Scene3dWasmKernel | null) => {
      resetScene3dWasmKernelCache(kernel);
      const rt = createStudioClothXpbdRuntimeV2(model);
      if (!rt.ok) throw new Error(rt.detail);
      const receipts: string[] = [];
      for (let step = 0; step < 6; step += 1) {
        const res = stepStudioClothXpbdV2(rt.runtime, {
          expectedStepIndex: step,
          expectedTopologySha256: model.topologySha256,
          kinematicPins: [{
            particle: 4,
            previous: [model.restPositions[12]!, model.restPositions[13]! + step * 0.002, model.restPositions[14]!],
            current: [model.restPositions[12]!, model.restPositions[13]! + (step + 1) * 0.002, model.restPositions[14]!],
          }],
          capsules,
        });
        if (!res.ok) throw new Error(`${res.code}: ${res.detail}`);
        receipts.push(res.receipt.receiptSha256);
      }
      return { positions: rt.runtime.positions, velocities: rt.runtime.velocities, receipts };
    };

    const jsRes = runSteps(null);
    for (const kernel of [kernel64, kernel32]) {
      const wasmRes = runSteps(kernel);
      expect(wasmRes.receipts).toEqual(jsRes.receipts);
      expect(Array.from(wasmRes.positions)).toEqual(Array.from(jsRes.positions));
      expect(Array.from(wasmRes.velocities)).toEqual(Array.from(jsRes.velocities));
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }
  });

  it("5종 의상(bakeStudioVrmXpbdGarmentPose)의 JS vs WASM64/WASM32 receiptSha256과 좌표가 완전 일치한다", () => {
    const body = makeTorsoBody();
    const legBody: StudioVrmXpbdGarmentBodyProxies = {
      hips: body.hips,
      leftThigh: body.leftThigh,
      rightThigh: body.rightThigh,
      leftCalf: body.leftCalf,
      rightCalf: body.rightCalf,
    };
    const cases: Array<{
      kind: StudioVrmXpbdGarmentKind;
      rest: StudioVrmXpbdGarmentAnchorFrame;
      cur: StudioVrmXpbdGarmentAnchorFrame;
      b: StudioVrmXpbdGarmentBodyProxies;
    }> = [
      { kind: "top", rest: REST_CHEST, cur: CURRENT_CHEST, b: body },
      { kind: "outer-short", rest: REST_CHEST, cur: CURRENT_CHEST, b: body },
      { kind: "outer-long", rest: REST_CHEST, cur: CURRENT_CHEST, b: body },
      { kind: "bottom-pants", rest: REST_WAIST, cur: CURRENT_WAIST, b: legBody },
      { kind: "bottom-shorts", rest: REST_WAIST, cur: CURRENT_WAIST, b: legBody },
    ];

    for (const tc of cases) {
      const topoRes = createStudioVrmXpbdGarmentTopology({
        kind: tc.kind,
        metrics: METRICS,
        restAnchor: tc.rest,
        restBody: tc.b,
      });
      if (!topoRes.ok) throw new Error(topoRes.detail);
      const input = {
        expectedPoseGeneration: 11,
        poseGeneration: 11,
        expectedTopologySha256: topoRes.topology.topologySha256,
        currentAnchor: tc.cur,
        body: tc.b,
      };

      resetScene3dWasmKernelCache(null);
      const jsBake = bakeStudioVrmXpbdGarmentPose(topoRes.topology, input);
      if (!jsBake.ok) throw new Error(jsBake.detail);

      for (const kernel of [kernel64, kernel32]) {
        resetScene3dWasmKernelCache(kernel);
        const wasmBake = bakeStudioVrmXpbdGarmentPose(topoRes.topology, input);
        if (!wasmBake.ok) throw new Error(wasmBake.detail);
        expect(wasmBake.mesh.receipt.receiptSha256).toBe(jsBake.mesh.receipt.receiptSha256);
        expect(wasmBake.mesh.receipt.outputPositionsSha256).toBe(jsBake.mesh.receipt.outputPositionsSha256);
        expect(wasmBake.mesh.receipt.diagnostics).toEqual(jsBake.mesh.receipt.diagnostics);
        expect(Array.from(wasmBake.mesh.positions)).toEqual(Array.from(jsBake.mesh.positions));
        expect(kernel.getSlabUsedBytes()).toBe(0);
      }
    }
  });

  it("미로딩·해제·NaN·범위초과·길이 불일치 입력에서 호출자 버퍼를 손상시키지 않고 null(Fail-Closed)을 반환한다", async () => {
    const pos = new Float32Array([0, 0, 0, 2, 0, 0]);
    const invM = new Float32Array([0, 1]);
    const radii = new Float32Array([0.05, 0.05]);
    const kin = new Uint8Array([0, 0]);
    const pairs = new Uint32Array([0, 1]);
    const rest = new Float32Array([1]);
    const lam = new Float32Array([0]);
    const cLam = new Float32Array([0, 0]);
    const cMask = new Uint8Array([0, 0]);
    const sel: Array<WasmXpbdSelectedCapsuleContact | undefined> = [undefined, undefined];
    const sampledCaps: StudioClothXpbdCapsuleFrameV2[] = [{
      id: "c", previousHead: [0, -1, 0], previousTail: [0, 1, 0],
      currentHead: [0, -1, 0], currentTail: [0, 1, 0], radius: 0.2, friction: 0.3, compliance: 0,
    }];
    const bodyCaps: WasmXpbdNamedBodyCapsule[] = [{
      id: "torso", proxy: { currentHead: [0, -1, 0], currentTail: [0, 1, 0], radius: 0.2 },
    }];

    // 미로딩 상태 Fail-Closed
    resetScene3dWasmKernelCache(null);
    expect(tryWasmSolveXpbdDistanceConstraints(pos, invM, kin, pairs, rest, 0, lam)).toBeNull();
    expect(tryWasmSolveXpbdSampledCapsules(pos, invM, radii, kin, sampledCaps, cLam, cMask, sel)).toBeNull();
    expect(tryWasmProjectVrmGarmentBodyCapsuleContacts(pos, new Uint32Array([0]), radii, bodyCaps, [1, 0, 0], 8)).toBeNull();

    // NaN / OOB / 음수 / 길이 불일치 / 초과 예산 Fail-Closed + 버퍼 무손상 확인
    const posBefore = Array.from(pos);
    expect(tryWasmSolveXpbdDistanceConstraints(pos, invM, kin, pairs, rest, Number.NaN, lam, 1, kernel64)).toBeNull();
    expect(tryWasmSolveXpbdDistanceConstraints(pos, invM, kin, new Uint32Array([0, 99]), rest, 0, lam, 1, kernel64)).toBeNull();
    expect(tryWasmSolveXpbdDistanceConstraints(new Float32Array([1, 2]), invM, kin, pairs, rest, 0, lam, 1, kernel64)).toBeNull();
    expect(tryWasmSolveXpbdSampledCapsules(
      pos, invM, radii, kin,
      [{ ...sampledCaps[0]!, radius: Number.NaN }],
      cLam, cMask, sel, kernel64,
    )).toBeNull();
    expect(tryWasmProjectVrmGarmentBodyCapsuleContacts(pos, new Uint32Array([9]), radii, bodyCaps, [1, 0, 0], 8, kernel64)).toBeNull();
    expect(tryWasmProjectVrmGarmentBodyCapsuleContacts(pos, new Uint8Array([1, 0]), radii, bodyCaps, [Number.NaN, 0, 0], 8, kernel64)).toBeNull();
    expect(Array.from(pos)).toEqual(posBefore);

    const fakeHuge = Object.create(Float32Array.prototype, { length: { value: 40_000_000 * 3 } }) as Float32Array;
    expect(tryWasmSolveXpbdDistanceConstraints(fakeHuge, invM, kin, pairs, rest, 0, lam, 1, kernel64)).toBeNull();
    expect(tryWasmProjectVrmGarmentBodyCapsuleContacts(fakeHuge, kin, radii, bodyCaps, [1, 0, 0], 8, kernel64)).toBeNull();

    // 해제된 커널 Fail-Closed
    const ephemeral = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels.wasm"),
      { expectMemory64: false },
    );
    ephemeral.dispose();
    expect(tryWasmSolveXpbdDistanceConstraints(pos, invM, kin, pairs, rest, 0, lam, 1, ephemeral)).toBeNull();
    expect(tryWasmSolveXpbdSampledCapsules(pos, invM, radii, kin, sampledCaps, cLam, cMask, sel, ephemeral)).toBeNull();
    expect(tryWasmProjectVrmGarmentBodyCapsuleContacts(pos, kin, radii, bodyCaps, [1, 0, 0], 8, ephemeral)).toBeNull();
  });

  it("M-10/L-7 회귀: pen_f64 > prevF32가 동일 prevF32로 반올림될 때도 법선·속도를 누락하지 않고 hypot3 Kahan과 0-ULP 일치한다", () => {
    // M-10 PoC: prevF32 = Math.fround(0.15)에서 pen_f64 > prevF32이나 Math.fround(pen_f64) === prevF32인
    // 동일 capsuleIndex 업데이트가 법선 [1,0,0] -> [0,1,0]과 변경된 colliderVelocity를 정확히 기록해야 한다.
    const prevF32 = Math.fround(0.15);
    const py = Math.fround(0.1);
    const pRadius = Math.fround(0.05);
    const penF64 = prevF32 + 1e-10;
    expect(penF64 > prevF32).toBe(true);
    expect(Math.fround(penF64)).toBe(prevF32);

    const capsuleRadius = penF64 + py - pRadius;
    const capsules: StudioClothXpbdCapsuleFrameV2[] = [
      {
        id: "cap-0",
        previousHead: [0, 0, -1],
        previousTail: [0, 0, 1],
        currentHead: [0.01, 0, -1],
        currentTail: [0.01, 0, 1],
        radius: capsuleRadius,
        friction: 0.65,
        compliance: 0,
      },
    ];
    const initialContact: WasmXpbdSelectedCapsuleContact = {
      capsuleIndex: 0,
      penetration: prevF32,
      nx: 1,
      ny: 0,
      nz: 0,
      friction: 0.2,
      colliderVx: 0,
      colliderVy: 0,
      colliderVz: 0,
    };

    // JS 정본 solveCapsules 로직 참조 계산
    const jsPos = new Float32Array([0, py, 0]);
    const invM = new Float32Array([1]);
    const radii = new Float32Array([pRadius]);
    const kin = new Uint8Array([0]);
    const jsLam = new Float32Array([0]);
    const jsMask = new Uint8Array([0]);
    const jsSel: Array<WasmXpbdSelectedCapsuleContact | undefined> = [{ ...initialContact }];
    {
      const cap = capsules[0]!;
      let bestDist = Number.POSITIVE_INFINITY;
      let bestDx = 0;
      let bestDy = 0;
      let bestDz = 0;
      let bestProj = 0;
      for (const alpha of [0, 0.5, 1] as const) {
        const hx = cap.previousHead[0] + (cap.currentHead[0] - cap.previousHead[0]) * alpha;
        const hy = cap.previousHead[1] + (cap.currentHead[1] - cap.previousHead[1]) * alpha;
        const hz = cap.previousHead[2] + (cap.currentHead[2] - cap.previousHead[2]) * alpha;
        const tx = cap.previousTail[0] + (cap.currentTail[0] - cap.previousTail[0]) * alpha;
        const ty = cap.previousTail[1] + (cap.currentTail[1] - cap.previousTail[1]) * alpha;
        const tz = cap.previousTail[2] + (cap.currentTail[2] - cap.previousTail[2]) * alpha;
        const sx = tx - hx;
        const sy = ty - hy;
        const sz = tz - hz;
        const l2 = sx * sx + sy * sy + sz * sz;
        const pr = Math.max(0, Math.min(1, ((jsPos[0]! - hx) * sx + (jsPos[1]! - hy) * sy + (jsPos[2]! - hz) * sz) / l2));
        const dx = jsPos[0]! - (hx + sx * pr);
        const dy = jsPos[1]! - (hy + sy * pr);
        const dz = jsPos[2]! - (hz + sz * pr);
        const d = Math.hypot(dx, dy, dz);
        if (d < bestDist) {
          bestDist = d;
          bestDx = dx;
          bestDy = dy;
          bestDz = dz;
          bestProj = pr;
        }
      }
      const pen = cap.radius + pRadius - bestDist;
      const nx = bestDx / bestDist;
      const ny = bestDy / bestDist;
      const nz = bestDz / bestDist;
      const dt = 1 / 120;
      const prevCx = cap.previousHead[0] + (cap.previousTail[0] - cap.previousHead[0]) * bestProj;
      const curCx = cap.currentHead[0] + (cap.currentTail[0] - cap.currentHead[0]) * bestProj;
      const vx = (curCx - prevCx) / dt;
      jsLam[0] = Math.fround(pen);
      jsPos[0] = Math.fround(jsPos[0]! + nx * pen);
      jsPos[1] = Math.fround(jsPos[1]! + ny * pen);
      jsPos[2] = Math.fround(jsPos[2]! + nz * pen);
      jsMask[0] = 1;
      if (pen > jsSel[0]!.penetration) {
        jsSel[0] = {
          capsuleIndex: 0,
          penetration: Math.fround(pen),
          nx: Math.fround(nx),
          ny: Math.fround(ny),
          nz: Math.fround(nz),
          friction: Math.fround(cap.friction ?? 0),
          colliderVx: Math.fround(vx),
          colliderVy: 0,
          colliderVz: 0,
        };
      }
    }

    expect(jsSel[0]!.penetration).toBe(prevF32);
    expect(jsSel[0]!.nx).toBe(0);
    expect(jsSel[0]!.ny).toBe(1);
    expect(jsSel[0]!.colliderVx).toBeCloseTo(1.2, 5);

    for (const kernel of [kernel64, kernel32]) {
      const wPos = new Float32Array([0, py, 0]);
      const wLam = new Float32Array([0]);
      const wMask = new Uint8Array([0]);
      const wSel: Array<WasmXpbdSelectedCapsuleContact | undefined> = [{ ...initialContact }];
      expect(
        tryWasmSolveXpbdSampledCapsules(wPos, invM, radii, kin, capsules, wLam, wMask, wSel, kernel),
      ).toBe(true);
      expect(Array.from(wPos)).toEqual(Array.from(jsPos));
      expect(Array.from(wLam)).toEqual(Array.from(jsLam));
      expect(Array.from(wMask)).toEqual(Array.from(jsMask));
      expect(wSel[0]).toEqual(jsSel[0]);

      // 8개 필드 + capsuleIndex가 모두 Object.is-동일하면 기존 객체 참조를 유지한다
      const stableRef = wSel[0]!;
      const unchangedPos = new Float32Array([0, 2.0, 0]);
      const unchangedLam = new Float32Array([0]);
      const unchangedMask = new Uint8Array([0]);
      const unchangedSel: Array<WasmXpbdSelectedCapsuleContact | undefined> = [stableRef];
      expect(
        tryWasmSolveXpbdSampledCapsules(
          unchangedPos, invM, radii, kin, capsules, unchangedLam, unchangedMask, unchangedSel, kernel,
        ),
      ).toBe(true);
      expect(unchangedSel[0]).toBe(stableRef);
    }

    // L-7: V8 Math.hypot Kahan 보정 합산이 필요한 대각 벡터에서 거리 제약 0-ULP 일치 확인
    const diagDeltas: Array<[number, number, number]> = [
      [1, Math.fround(0.707_106_78), Math.fround(0.707_106_78)],
      [Math.fround(3.516_792_5), Math.fround(1.325_309_3), Math.fround(2.838_537_7)],
      [Math.fround(2.838_537_7), Math.fround(3.516_792_5), Math.fround(1.325_309_3)],
    ];
    for (const [dx, dy, dz] of diagDeltas) {
      const pRef = new Float32Array([0, 0, 0, dx, dy, dz]);
      const inv2 = new Float32Array([0, 1]);
      const kin2 = new Uint8Array([0, 0]);
      const pair2 = new Uint32Array([0, 1]);
      const rest2 = new Float32Array([Math.fround(1.0)]);
      const lamRef = new Float32Array([0]);
      const dJs = Math.hypot(pRef[3]! - pRef[0]!, pRef[4]! - pRef[1]!, pRef[5]! - pRef[2]!);
      const dlJs = -(dJs - rest2[0]!);
      lamRef[0] = Math.fround(dlJs);
      pRef[3] = Math.fround(pRef[3]! + (dx / dJs) * dlJs);
      pRef[4] = Math.fround(pRef[4]! + (dy / dJs) * dlJs);
      pRef[5] = Math.fround(pRef[5]! + (dz / dJs) * dlJs);

      for (const kernel of [kernel64, kernel32]) {
        const pWasm = new Float32Array([0, 0, 0, dx, dy, dz]);
        const lamWasm = new Float32Array([0]);
        expect(
          tryWasmSolveXpbdDistanceConstraints(pWasm, inv2, kin2, pair2, rest2, 0, lamWasm, 1, kernel),
        ).toBe(true);
        expect(Array.from(pWasm)).toEqual(Array.from(pRef));
        expect(Array.from(lamWasm)).toEqual(Array.from(lamRef));
      }
    }
  });

  it("V8 성능 실측: 거리 제약 · 스웹 캡슐 · 인체 접촉 투영 및 의상 베이크 가속 배수를 측정한다", () => {
    const body = makeTorsoBody();
    const topoRes = createStudioVrmXpbdGarmentTopology({
      kind: "outer-long",
      metrics: METRICS,
      restAnchor: REST_CHEST,
      restBody: body,
    });
    if (!topoRes.ok) throw new Error(topoRes.detail);
    const topo = topoRes.topology;
    const bakeInput = {
      expectedPoseGeneration: 3,
      poseGeneration: 3,
      expectedTopologySha256: topo.topologySha256,
      currentAnchor: CURRENT_CHEST,
      body,
    };

    // 1) 대규모 거리 제약 단독 커널 벤치 (2,048 particles, 8,000 constraints, 8 iterations)
    const pCnt = 2_048;
    const cCnt = 8_000;
    const basePos = new Float32Array(pCnt * 3);
    const invM = new Float32Array(pCnt).fill(1);
    const kin = new Uint8Array(pCnt);
    invM[0] = 0;
    for (let i = 0; i < pCnt; i += 1) {
      basePos[i * 3] = (i % 64) * 0.03;
      basePos[i * 3 + 1] = Math.floor(i / 64) * 0.03;
      basePos[i * 3 + 2] = ((i * 7) % 11) * 0.002;
    }
    const pairs = new Uint32Array(cCnt * 2);
    const rest = new Float32Array(cCnt);
    for (let c = 0; c < cCnt; c += 1) {
      const a = c % (pCnt - 1);
      const b = (a + 1 + (c % 5)) % pCnt;
      pairs[c * 2] = a;
      pairs[c * 2 + 1] = b === a ? (a + 1) % pCnt : b;
      rest[c] = 0.03;
    }
    const invDtSq = 1 / ((1 / 120) * (1 / 120));
    const runDistJs = (pos: Float32Array, lam: Float32Array, iters: number) => {
      for (let it = 0; it < iters; it += 1) {
        for (let c = 0; c < cCnt; c += 1) {
          const a = pairs[c * 2]!;
          const b = pairs[c * 2 + 1]!;
          const a3 = a * 3;
          const b3 = b * 3;
          const dx = pos[b3]! - pos[a3]!;
          const dy = pos[b3 + 1]! - pos[a3 + 1]!;
          const dz = pos[b3 + 2]! - pos[a3 + 2]!;
          const d = Math.hypot(dx, dy, dz);
          const nx = d > 1e-8 ? dx / d : 1;
          const ny = d > 1e-8 ? dy / d : 0;
          const nz = d > 1e-8 ? dz / d : 0;
          const wa = kin[a] === 0 ? invM[a]! : 0;
          const wb = kin[b] === 0 ? invM[b]! : 0;
          if (wa + wb === 0) continue;
          const at = 0.000_01 * invDtSq;
          const dl = (-(d - rest[c]!) - at * lam[c]!) / (wa + wb + at);
          lam[c] = Math.fround(lam[c]! + dl);
          if (wa > 0) {
            pos[a3] = Math.fround(pos[a3]! - wa * nx * dl);
            pos[a3 + 1] = Math.fround(pos[a3 + 1]! - wa * ny * dl);
            pos[a3 + 2] = Math.fround(pos[a3 + 2]! - wa * nz * dl);
          }
          if (wb > 0) {
            pos[b3] = Math.fround(pos[b3]! + wb * nx * dl);
            pos[b3 + 1] = Math.fround(pos[b3 + 1]! + wb * ny * dl);
            pos[b3 + 2] = Math.fround(pos[b3 + 2]! + wb * nz * dl);
          }
        }
      }
    };

    const rounds = 6;
    const t0 = performance.now();
    for (let r = 0; r < rounds; r += 1) {
      runDistJs(new Float32Array(basePos), new Float32Array(cCnt), 8);
    }
    const distJsMs = (performance.now() - t0) / rounds;

    const t1 = performance.now();
    for (let r = 0; r < rounds; r += 1) {
      expect(
        tryWasmSolveXpbdDistanceConstraints(new Float32Array(basePos), invM, kin, pairs, rest, 0.000_01, new Float32Array(cCnt), 8, kernel64),
      ).toBe(true);
    }
    const distWasm64Ms = (performance.now() - t1) / rounds;

    // 2) 스웹 캡슐 충돌 단독 커널 벤치 (2,048 particles × 12 capsules)
    const capCnt = 12;
    const capRadii = new Float32Array(pCnt).fill(0.015);
    const benchCaps: StudioClothXpbdCapsuleFrameV2[] = Array.from({ length: capCnt }, (_, i) => ({
      id: `cap-${i}`,
      previousHead: [(i - 6) * 0.15, 0.1, 0],
      previousTail: [(i - 6) * 0.15, 0.9, 0],
      currentHead: [(i - 6) * 0.15 + 0.01, 0.12, 0.01],
      currentTail: [(i - 6) * 0.15 + 0.01, 0.92, 0.01],
      radius: 0.09,
      friction: 0.4,
      compliance: 0.000_01,
    }));
    const runCapsJs = (pos: Float32Array, lam: Float32Array, mask: Uint8Array) => {
      const dt = 1 / 120;
      for (let p = 0; p < pCnt; p += 1) {
        const w = kin[p] === 0 ? invM[p]! : 0;
        if (w === 0) continue;
        const o = p * 3;
        for (let ci = 0; ci < capCnt; ci += 1) {
          const cap = benchCaps[ci]!;
          let bestD = Infinity;
          let bdx = 0;
          let bdy = 0;
          let bdz = 0;
          for (const a of [0, 0.5, 1]) {
            const hx = cap.previousHead[0] + (cap.currentHead[0] - cap.previousHead[0]) * a;
            const hy = cap.previousHead[1] + (cap.currentHead[1] - cap.previousHead[1]) * a;
            const hz = cap.previousHead[2] + (cap.currentHead[2] - cap.previousHead[2]) * a;
            const tx = cap.previousTail[0] + (cap.currentTail[0] - cap.previousTail[0]) * a;
            const ty = cap.previousTail[1] + (cap.currentTail[1] - cap.previousTail[1]) * a;
            const tz = cap.previousTail[2] + (cap.currentTail[2] - cap.previousTail[2]) * a;
            const sx = tx - hx;
            const sy = ty - hy;
            const sz = tz - hz;
            const l2 = sx * sx + sy * sy + sz * sz;
            const pr = l2 > 1e-8 ? Math.max(0, Math.min(1, ((pos[o]! - hx) * sx + (pos[o + 1]! - hy) * sy + (pos[o + 2]! - hz) * sz) / l2)) : 0;
            const dx = pos[o]! - (hx + sx * pr);
            const dy = pos[o + 1]! - (hy + sy * pr);
            const dz = pos[o + 2]! - (hz + sz * pr);
            const d = Math.hypot(dx, dy, dz);
            if (d < bestD) { bestD = d; bdx = dx; bdy = dy; bdz = dz; }
          }
          const pen = cap.radius + capRadii[p]! - bestD;
          const li = p * capCnt + ci;
          if (pen <= 0 && lam[li] === 0) continue;
          const at = (cap.compliance ?? 0) * (1 / (dt * dt));
          const nxt = Math.max(0, lam[li]! + (pen - at * lam[li]!) / (w + at));
          const dl = nxt - lam[li]!;
          lam[li] = Math.fround(nxt);
          const nx = bestD > 1e-8 ? bdx / bestD : 1;
          const ny = bestD > 1e-8 ? bdy / bestD : 0;
          const nz = bestD > 1e-8 ? bdz / bestD : 0;
          pos[o] = Math.fround(pos[o]! + w * nx * dl);
          pos[o + 1] = Math.fround(pos[o + 1]! + w * ny * dl);
          pos[o + 2] = Math.fround(pos[o + 2]! + w * nz * dl);
          if (pen > 0) mask[li] = 1;
        }
      }
    };
    const tc0 = performance.now();
    for (let r = 0; r < rounds; r += 1) {
      runCapsJs(new Float32Array(basePos), new Float32Array(pCnt * capCnt), new Uint8Array(pCnt * capCnt));
    }
    const capJsMs = (performance.now() - tc0) / rounds;
    const tc1 = performance.now();
    for (let r = 0; r < rounds; r += 1) {
      expect(
        tryWasmSolveXpbdSampledCapsules(
          new Float32Array(basePos), invM, capRadii, kin, benchCaps,
          new Float32Array(pCnt * capCnt), new Uint8Array(pCnt * capCnt),
          new Array<WasmXpbdSelectedCapsuleContact | undefined>(pCnt), kernel64,
        ),
      ).toBe(true);
    }
    const capWasm64Ms = (performance.now() - tc1) / rounds;

    // 3) 인체 캡슐 접촉 투영 단독 커널 벤치 (768 particles × 6 capsules × 8 passes)
    const projCnt = 768;
    const projBase = basePos.subarray(0, projCnt * 3);
    const projRad = capRadii.subarray(0, projCnt);
    const projPin = new Uint8Array(projCnt);
    projPin.fill(1, 0, 32);
    const projCaps: WasmXpbdNamedBodyCapsule[] = benchCaps.slice(0, 6).map((c) => ({
      id: c.id,
      proxy: { currentHead: c.currentHead, currentTail: c.currentTail, radius: c.radius },
    }));
    const runProjJs = (pos: Float32Array) => {
      for (let pass = 0; pass < 8; pass += 1) {
        for (let p = 0; p < projCnt; p += 1) {
          if (projPin[p] !== 0) continue;
          const o = p * 3;
          for (const named of projCaps) {
            const h = named.proxy.currentHead;
            const t = named.proxy.currentTail;
            const sx = t[0] - h[0];
            const sy = t[1] - h[1];
            const sz = t[2] - h[2];
            const l2 = sx * sx + sy * sy + sz * sz;
            const pr = l2 > 1e-12 ? Math.max(0, Math.min(1, ((pos[o]! - h[0]) * sx + (pos[o + 1]! - h[1]) * sy + (pos[o + 2]! - h[2]) * sz) / l2)) : 0;
            const cx = h[0] + sx * pr;
            const cy = h[1] + sy * pr;
            const cz = h[2] + sz * pr;
            const dx = pos[o]! - cx;
            const dy = pos[o + 1]! - cy;
            const dz = pos[o + 2]! - cz;
            const d = Math.hypot(dx, dy, dz);
            const target = named.proxy.radius + projRad[p]!;
            if (d >= target) continue;
            const nx = d > 1e-6 ? dx / d : 1;
            const ny = d > 1e-6 ? dy / d : 0;
            const nz = d > 1e-6 ? dz / d : 0;
            pos[o] = Math.fround(cx + nx * target);
            pos[o + 1] = Math.fround(cy + ny * target);
            pos[o + 2] = Math.fround(cz + nz * target);
          }
        }
      }
    };
    const tp0 = performance.now();
    for (let r = 0; r < rounds; r += 1) runProjJs(new Float32Array(projBase));
    const projJsMs = (performance.now() - tp0) / rounds;
    const tp1 = performance.now();
    for (let r = 0; r < rounds; r += 1) {
      expect(
        tryWasmProjectVrmGarmentBodyCapsuleContacts(new Float32Array(projBase), projPin, projRad, projCaps, [1, 0, 0], 8, kernel64),
      ).not.toBeNull();
    }
    const projWasm64Ms = (performance.now() - tp1) / rounds;

    // 4) 전체 의상 베이크(outer-long, 480 particles × 18 steps × 8 iters) JS vs WASM64/WASM32
    resetScene3dWasmKernelCache(null);
    const bakeJsStart = performance.now();
    let jsHash = "";
    for (let r = 0; r < 3; r += 1) {
      const b = bakeStudioVrmXpbdGarmentPose(topo, bakeInput);
      if (!b.ok) throw new Error(b.detail);
      jsHash = b.mesh.receipt.receiptSha256;
    }
    const bakeJsMs = (performance.now() - bakeJsStart) / 3;

    resetScene3dWasmKernelCache(kernel64);
    const bakeW64Start = performance.now();
    let w64Hash = "";
    for (let r = 0; r < 3; r += 1) {
      const b = bakeStudioVrmXpbdGarmentPose(topo, bakeInput);
      if (!b.ok) throw new Error(b.detail);
      w64Hash = b.mesh.receipt.receiptSha256;
    }
    const bakeW64Ms = (performance.now() - bakeW64Start) / 3;

    resetScene3dWasmKernelCache(kernel32);
    const bakeW32Start = performance.now();
    let w32Hash = "";
    for (let r = 0; r < 3; r += 1) {
      const b = bakeStudioVrmXpbdGarmentPose(topo, bakeInput);
      if (!b.ok) throw new Error(b.detail);
      w32Hash = b.mesh.receipt.receiptSha256;
    }
    const bakeW32Ms = (performance.now() - bakeW32Start) / 3;

    expect(w64Hash).toBe(jsHash);
    expect(w32Hash).toBe(jsHash);

    // 5) 자가충돌 + 후처리 속도/마찰/메트릭 단독 벤치
    const scPairCnt = 8_000;
    const scPairs = pairs.subarray(0, scPairCnt * 2);
    const scRadii = new Float32Array(pCnt).fill(0.025);
    const runSelfJs = (pos: Float32Array, lam: Float32Array) => {
      const at = 0.000_01 * invDtSq;
      for (let i = 0; i < scPairCnt; i += 1) {
        const a = scPairs[i * 2]!, b = scPairs[i * 2 + 1]!;
        const a3 = a * 3, b3 = b * 3;
        const dx = pos[b3]! - pos[a3]!, dy = pos[b3 + 1]! - pos[a3 + 1]!, dz = pos[b3 + 2]! - pos[a3 + 2]!;
        const d = Math.hypot(dx, dy, dz);
        const err = d - (scRadii[a]! + scRadii[b]!);
        if (err >= 0 && lam[i] === 0) continue;
        const nx = d > 1e-8 ? dx / d : 1, ny = d > 1e-8 ? dy / d : 0, nz = d > 1e-8 ? dz / d : 0;
        const wa = kin[a] === 0 ? invM[a]! : 0, wb = kin[b] === 0 ? invM[b]! : 0;
        if (wa + wb === 0) continue;
        const nxt = Math.max(0, lam[i]! + (-err - at * lam[i]!) / (wa + wb + at));
        const dl = nxt - lam[i]!;
        lam[i] = Math.fround(nxt);
        if (wa > 0) {
          pos[a3] = Math.fround(pos[a3]! - wa * nx * dl);
          pos[a3 + 1] = Math.fround(pos[a3 + 1]! - wa * ny * dl);
          pos[a3 + 2] = Math.fround(pos[a3 + 2]! - wa * nz * dl);
        }
        if (wb > 0) {
          pos[b3] = Math.fround(pos[b3]! + wb * nx * dl);
          pos[b3 + 1] = Math.fround(pos[b3 + 1]! + wb * ny * dl);
          pos[b3 + 2] = Math.fround(pos[b3 + 2]! + wb * nz * dl);
        }
      }
    };
    const ts0 = performance.now();
    for (let r = 0; r < rounds; r += 1) runSelfJs(new Float32Array(basePos), new Float32Array(scPairCnt));
    const selfJsMs = (performance.now() - ts0) / rounds;
    const ts1 = performance.now();
    for (let r = 0; r < rounds; r += 1) {
      expect(tryWasmSolveXpbdSelfCollisionPairs(new Float32Array(basePos), invM, scRadii, kin, scPairs, 0.000_01, new Float32Array(scPairCnt), 1, kernel64)).toBe(true);
    }
    const selfWasm64Ms = (performance.now() - ts1) / rounds;

    const finOld = new Float32Array(basePos);
    const finPos = new Float32Array(basePos);
    for (let i = 0; i < finPos.length; i += 1) finPos[i] = Math.fround(finOld[i]! + ((i % 7) - 3) * 0.001);
    const finSel: Array<WasmXpbdSelectedCapsuleContact | undefined> = Array.from({ length: pCnt }, (_, i) => (
      i % 2 === 0 ? { capsuleIndex: 0, penetration: 0.004, nx: 0, ny: 1, nz: 0, friction: 0.45, colliderVx: 0.3, colliderVy: 0.1, colliderVz: -0.2 } : undefined
    ));
    const finDistLam = new Float32Array(cCnt).fill(-0.003);
    const finSelfLam = new Float32Array(scPairCnt).fill(0.002);
    const finCapLam = new Float32Array(pCnt * capCnt).fill(0.001);
    const dt = 1 / 120;
    const runFinJs = (vel: Float32Array) => {
      for (let p = 0; p < pCnt; p += 1) {
        const o = p * 3;
        if (invM[p] === 0) { vel[o] = 0; vel[o + 1] = 0; vel[o + 2] = 0; continue; }
        let vx = (finPos[o]! - finOld[o]!) / dt, vy = (finPos[o + 1]! - finOld[o + 1]!) / dt, vz = (finPos[o + 2]! - finOld[o + 2]!) / dt;
        const sc = finSel[p];
        if (sc && sc.friction > 0) {
          let rvx = vx - sc.colliderVx, rvy = vy - sc.colliderVy, rvz = vz - sc.colliderVz;
          const nv = rvx * sc.nx + rvy * sc.ny + rvz * sc.nz;
          if (nv < 0) { rvx -= nv * sc.nx; rvy -= nv * sc.ny; rvz -= nv * sc.nz; }
          const anv = rvx * sc.nx + rvy * sc.ny + rvz * sc.nz;
          rvx -= (rvx - anv * sc.nx) * sc.friction; rvy -= (rvy - anv * sc.ny) * sc.friction; rvz -= (rvz - anv * sc.nz) * sc.friction;
          vx = rvx + sc.colliderVx; vy = rvy + sc.colliderVy; vz = rvz + sc.colliderVz;
        }
        vel[o] = Math.fround(vx); vel[o + 1] = Math.fround(vy); vel[o + 2] = Math.fround(vz);
      }
      let maxErr = 0, l1 = 0, maxSelf = 0, selfL1 = 0, maxCap = 0, capL1 = 0;
      for (let c = 0; c < cCnt; c += 1) {
        const a3 = pairs[c * 2]! * 3, b3 = pairs[c * 2 + 1]! * 3;
        maxErr = Math.max(maxErr, Math.abs(Math.hypot(finPos[b3]! - finPos[a3]!, finPos[b3 + 1]! - finPos[a3 + 1]!, finPos[b3 + 2]! - finPos[a3 + 2]!) - rest[c]!));
        l1 += Math.abs(finDistLam[c]!);
      }
      for (let i = 0; i < scPairCnt; i += 1) {
        const a = scPairs[i * 2]!, b = scPairs[i * 2 + 1]!, a3 = a * 3, b3 = b * 3;
        maxSelf = Math.max(maxSelf, scRadii[a]! + scRadii[b]! - Math.hypot(finPos[b3]! - finPos[a3]!, finPos[b3 + 1]! - finPos[a3 + 1]!, finPos[b3 + 2]! - finPos[a3 + 2]!));
        selfL1 += Math.abs(finSelfLam[i]!);
      }
      for (let p = 0; p < pCnt; p += 1) {
        if (kin[p] !== 0 || invM[p] === 0) continue;
        const o = p * 3;
        for (let ci = 0; ci < capCnt; ci += 1) {
          const cap = benchCaps[ci]!;
          let bestD = Infinity;
          for (const a of [0, 0.5, 1]) {
            const hx = cap.previousHead[0] + (cap.currentHead[0] - cap.previousHead[0]) * a;
            const hy = cap.previousHead[1] + (cap.currentHead[1] - cap.previousHead[1]) * a;
            const hz = cap.previousHead[2] + (cap.currentHead[2] - cap.previousHead[2]) * a;
            const sx = cap.previousTail[0] + (cap.currentTail[0] - cap.previousTail[0]) * a - hx;
            const sy = cap.previousTail[1] + (cap.currentTail[1] - cap.previousTail[1]) * a - hy;
            const sz = cap.previousTail[2] + (cap.currentTail[2] - cap.previousTail[2]) * a - hz;
            const l2 = sx * sx + sy * sy + sz * sz;
            const pr = l2 > 1e-8 ? Math.max(0, Math.min(1, ((finPos[o]! - hx) * sx + (finPos[o + 1]! - hy) * sy + (finPos[o + 2]! - hz) * sz) / l2)) : 0;
            bestD = Math.min(bestD, Math.hypot(finPos[o]! - (hx + sx * pr), finPos[o + 1]! - (hy + sy * pr), finPos[o + 2]! - (hz + sz * pr)));
          }
          maxCap = Math.max(maxCap, cap.radius + scRadii[p]! - bestD);
        }
      }
      for (let i = 0; i < finCapLam.length; i += 1) capL1 += Math.abs(finCapLam[i]!);
      return Math.fround(maxErr) + Math.fround(l1) + Math.fround(maxSelf) + Math.fround(selfL1) + Math.fround(maxCap) + Math.fround(capL1);
    };
    const tf0 = performance.now();
    for (let r = 0; r < rounds; r += 1) runFinJs(new Float32Array(pCnt * 3));
    const finJsMs = (performance.now() - tf0) / rounds;
    const tf1 = performance.now();
    for (let r = 0; r < rounds; r += 1) {
      expect(tryWasmFinalizeXpbdVelocityFrictionAndMetrics({
        positions: finPos, oldPositions: finOld, inverseMasses: invM, particleRadii: scRadii,
        kinematicMask: kin, selectedContacts: finSel, dt, velocities: new Float32Array(pCnt * 3),
        structuralPairs: pairs, structuralRestLengths: rest, structuralLambdas: finDistLam,
        selfPairs: scPairs, selfCollisionLambdas: finSelfLam, capsules: benchCaps, capsuleLambdas: finCapLam,
      }, kernel64)).not.toBeNull();
    }
    const finWasm64Ms = (performance.now() - tf1) / rounds;

    console.info(
      `[xpbd-cloth-wasm-bench] dist(8000x8): JS=${distJsMs.toFixed(2)}ms WASM64=${distWasm64Ms.toFixed(2)}ms (${(distJsMs / Math.max(0.01, distWasm64Ms)).toFixed(2)}x) | `
      + `capsules(2048x12): JS=${capJsMs.toFixed(2)}ms WASM64=${capWasm64Ms.toFixed(2)}ms (${(capJsMs / Math.max(0.01, capWasm64Ms)).toFixed(2)}x) | `
      + `project(768x6x8): JS=${projJsMs.toFixed(2)}ms WASM64=${projWasm64Ms.toFixed(2)}ms (${(projJsMs / Math.max(0.01, projWasm64Ms)).toFixed(2)}x) | `
      + `selfCollision(8000): JS=${selfJsMs.toFixed(2)}ms WASM64=${selfWasm64Ms.toFixed(2)}ms (${(selfJsMs / Math.max(0.01, selfWasm64Ms)).toFixed(2)}x) | `
      + `finalize(2048p+8000c+12cap): JS=${finJsMs.toFixed(2)}ms WASM64=${finWasm64Ms.toFixed(2)}ms (${(finJsMs / Math.max(0.01, finWasm64Ms)).toFixed(2)}x) | `
      + `outer-long bake: JS=${bakeJsMs.toFixed(2)}ms WASM64=${bakeW64Ms.toFixed(2)}ms (${(bakeJsMs / Math.max(0.01, bakeW64Ms)).toFixed(2)}x) WASM32=${bakeW32Ms.toFixed(2)}ms`,
    );
  });

  it("자가충돌·후처리 속도/마찰·10종 메트릭이 selfCollisionEnabled=true 다중 스텝에서 JS와 0-ULP 및 Fail-Closed 일치한다", async () => {
    // 겹치는 두 겹 천 메시 + 움직이는 캡슐 마찰 + 키네마틱 핀으로 5개 XPBD 커널을 모두 실행한다
    const restPositions = new Float32Array([
      0, 0.2, 0, 0.2, 0.2, 0, 0, 0, 0, 0.2, 0, 0,
      0.01, 0.2, 0.01, 0.21, 0.2, 0.01, 0.01, 0, 0.01, 0.21, 0, 0.01,
    ]);
    const triangleIndices = new Uint32Array([
      0, 2, 1, 1, 2, 3,
      4, 6, 5, 5, 6, 7,
    ]);
    const compiled = compileStudioClothXpbdModelV2({
      restPositions,
      triangleIndices,
      particleRadii: new Float32Array(8).fill(0.06),
      fixedParticleIndices: new Uint32Array([0]),
      seams: [{ id: "edge", pairs: new Uint32Array([1, 5]), restLengths: new Float32Array([0.05]), compliance: 0.0001 }],
      structuralCompliance: 0.000_01,
      bendCompliance: 0.000_05,
      selfCollisionCompliance: 0.000_02,
      selfCollisionEnabled: true,
      gravity: [0.3, -9.81, -0.2],
      solverIterations: 6,
    });
    if (!compiled.ok) throw new Error(compiled.detail);
    const capsules: StudioClothXpbdCapsuleFrameV2[] = [{
      id: "moving-arm",
      previousHead: [0.1, -0.1, -0.05],
      previousTail: [0.1, 0.3, -0.05],
      currentHead: [0.12, -0.09, 0.01],
      currentTail: [0.12, 0.31, 0.01],
      radius: 0.07,
      friction: 0.65,
      compliance: 0.000_01,
    }];

    const runAll = (kernel: Scene3dWasmKernel | null) => {
      resetScene3dWasmKernelCache(kernel);
      const rt = createStudioClothXpbdRuntimeV2(compiled.model);
      if (!rt.ok) throw new Error(rt.detail);
      const receipts: string[] = [];
      let peakSelfLambdaL1 = 0;
      let peakCapsuleLambdaL1 = 0;
      let lastDiag = null;
      for (let step = 0; step < 5; step += 1) {
        const res = stepStudioClothXpbdV2(rt.runtime, {
          expectedStepIndex: step,
          expectedTopologySha256: compiled.model.topologySha256,
          kinematicPins: [{
            particle: 4,
            previous: [0.01 + step * 0.002, 0.2, 0.01],
            current: [0.01 + (step + 1) * 0.002, 0.201, 0.01],
          }],
          capsules,
        });
        if (!res.ok) throw new Error(`${res.code}: ${res.detail}`);
        receipts.push(res.receipt.receiptSha256);
        peakSelfLambdaL1 = Math.max(peakSelfLambdaL1, res.receipt.diagnostics.selfCollisionLambdaL1);
        peakCapsuleLambdaL1 = Math.max(peakCapsuleLambdaL1, res.receipt.diagnostics.capsuleLambdaL1);
        lastDiag = res.receipt.diagnostics;
      }
      return { positions: rt.runtime.positions, velocities: rt.runtime.velocities, receipts, lastDiag, peakSelfLambdaL1, peakCapsuleLambdaL1 };
    };

    const jsRes = runAll(null);
    expect(jsRes.peakSelfLambdaL1).toBeGreaterThan(0);
    expect(jsRes.peakCapsuleLambdaL1).toBeGreaterThan(0);
    for (const kernel of [kernel64, kernel32]) {
      const wasmRes = runAll(kernel);
      expect(wasmRes.receipts).toEqual(jsRes.receipts);
      expect(wasmRes.lastDiag).toEqual(jsRes.lastDiag);
      expect(Array.from(wasmRes.positions)).toEqual(Array.from(jsRes.positions));
      expect(Array.from(wasmRes.velocities)).toEqual(Array.from(jsRes.velocities));
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }

    // 단독 uniform thickness 자가충돌 및 Fail-Closed 검증
    const uPos = new Float32Array([0, 0, 0, 0, 0, 0]);
    const uInv = new Float32Array([1, 1]);
    const uKin = new Uint8Array([0, 0]);
    const uPairs = new Uint32Array([0, 1]);
    const uLam = new Float32Array([0]);
    expect(tryWasmSolveXpbdSelfCollisionPairs(uPos, uInv, 0.14, uKin, uPairs, 0, uLam, 2, kernel64)).toBe(true);
    expect(Math.hypot(uPos[3]! - uPos[0]!, uPos[4]! - uPos[1]!, uPos[5]! - uPos[2]!)).toBeCloseTo(0.14, 5);

    const posSnap = Array.from(uPos);
    const velBuf = new Float32Array([7, 8, 9, 10, 11, 12]);
    const velSnap = Array.from(velBuf);
    resetScene3dWasmKernelCache(null);
    expect(tryWasmSolveXpbdSelfCollisionPairs(uPos, uInv, 0.14, uKin, uPairs, 0, uLam)).toBeNull();
    expect(tryWasmFinalizeXpbdVelocityFrictionAndMetrics({
      positions: uPos, oldPositions: uPos, inverseMasses: uInv, kinematicMask: uKin, dt: 1 / 120, velocities: velBuf,
    })).toBeNull();
    expect(tryWasmSolveXpbdSelfCollisionPairs(uPos, uInv, Number.NaN, uKin, uPairs, 0, uLam, 1, kernel64)).toBeNull();
    expect(tryWasmSolveXpbdSelfCollisionPairs(uPos, uInv, 0.14, uKin, new Uint32Array([0, 9]), 0, uLam, 1, kernel64)).toBeNull();
    expect(tryWasmFinalizeXpbdVelocityFrictionAndMetrics({
      positions: uPos, oldPositions: uPos, inverseMasses: uInv, kinematicMask: uKin, dt: 0, velocities: velBuf,
    }, kernel64)).toBeNull();
    expect(tryWasmFinalizeXpbdVelocityFrictionAndMetrics({
      positions: uPos, oldPositions: uPos, inverseMasses: uInv, kinematicMask: uKin, dt: 1 / 120, velocities: velBuf,
      pins: [{ particle: 9, previous: [0, 0, 0], current: [1, 0, 0] }],
    }, kernel64)).toBeNull();
    expect(Array.from(uPos)).toEqual(posSnap);
    expect(Array.from(velBuf)).toEqual(velSnap);

    const ephemeral = await loadScene3dWasmKernelFromBytes(readWasmBinary("studio-wasm64-scene3d-kernels.wasm"), { expectMemory64: false });
    ephemeral.dispose();
    expect(tryWasmSolveXpbdSelfCollisionPairs(uPos, uInv, 0.14, uKin, uPairs, 0, uLam, 1, ephemeral)).toBeNull();
    expect(tryWasmFinalizeXpbdVelocityFrictionAndMetrics({
      positions: uPos, oldPositions: uPos, inverseMasses: uInv, kinematicMask: uKin, dt: 1 / 120, velocities: velBuf,
    }, ephemeral)).toBeNull();
  });

  it("Export #51/#52: 단일 호출 융합 서브스텝 및 무문자열 정수 공간 해시 브로드페이즈가 JS 기준과 0-ULP·통계·예산 컷오프·receiptSha256 완전 일치한다", () => {
    // 1) 음수 좌표·다중 셀·정렬/비정렬 제외쌍이 섞인 브로드페이즈 비트 동등성 및 예산 컷오프 검증
    const n = 24;
    const bpPos = new Float32Array(n * 3);
    const bpRad = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const layer = i % 3;
      const cell = Math.floor(i / 3);
      bpPos[i * 3] = Math.fround((cell - 3) * 0.08 + layer * 0.015);
      bpPos[i * 3 + 1] = Math.fround(((cell % 2) - 0.5) * 0.09 - layer * 0.01);
      bpPos[i * 3 + 2] = Math.fround(((i % 5) - 2) * 0.012);
      bpRad[i] = Math.fround(0.045 + (i % 4) * 0.005);
    }
    const maxRad = Math.max(...bpRad);
    const cellSize = maxRad * 2;
    const sortedExcl = new Uint32Array([0, 1, 1, 2, 3, 4, 6, 7, 9, 10, 12, 13]);
    const unsortedExcl = new Uint32Array([13, 12, 1, 0, 7, 6, 2, 1, 4, 3, 10, 9]);

    // JS 기준 buildSelfCollisionPairs 로직 그대로 참조 계산
    const runJsBroadphase = (availWork: number, iters: number, maxPairs: number) => {
      let checks = 0;
      let work = sortedExcl.length / 2;
      let reserved = 0;
      if (work > availWork) return { kind: "work-budget-exceeded" as const, candidateCheckCount: checks, broadphaseWorkUnits: work };
      const cells = new Map<string, number[]>();
      const coords = new Float64Array(n * 3);
      for (let p = 0; p < n; p += 1) {
        const o = p * 3;
        const x = Math.floor(bpPos[o]! / cellSize);
        const y = Math.floor(bpPos[o + 1]! / cellSize);
        const z = Math.floor(bpPos[o + 2]! / cellSize);
        coords[o] = x; coords[o + 1] = y; coords[o + 2] = z;
        work += 1;
        if (work + reserved > availWork) return { kind: "work-budget-exceeded" as const, candidateCheckCount: checks, broadphaseWorkUnits: work };
        const key = `${x},${y},${z}`;
        const bucket = cells.get(key);
        if (bucket) bucket.push(p); else cells.set(key, [p]);
      }
      const exclSet = new Set<string>();
      for (let i = 0; i < sortedExcl.length; i += 2) exclSet.add(`${sortedExcl[i]}:${sortedExcl[i + 1]}`);
      const list: number[] = [];
      for (let a = 0; a < n; a += 1) {
        const a3 = a * 3;
        const cx = coords[a3]!, cy = coords[a3 + 1]!, cz = coords[a3 + 2]!;
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              work += 1;
              if (work + reserved > availWork) return { kind: "work-budget-exceeded" as const, candidateCheckCount: checks, broadphaseWorkUnits: work };
              const bucket = cells.get(`${cx + dx},${cy + dy},${cz + dz}`);
              if (!bucket) continue;
              for (const b of bucket) {
                checks += 1; work += 1;
                if (work + reserved > availWork) return { kind: "work-budget-exceeded" as const, candidateCheckCount: checks, broadphaseWorkUnits: work };
                if (b <= a) continue;
                work += 1;
                if (work + reserved > availWork) return { kind: "work-budget-exceeded" as const, candidateCheckCount: checks, broadphaseWorkUnits: work };
                if (exclSet.has(`${a}:${b}`)) continue;
                const b3 = b * 3;
                const sx = bpPos[b3]! - bpPos[a3]!, sy = bpPos[b3 + 1]! - bpPos[a3 + 1]!, sz = bpPos[b3 + 2]! - bpPos[a3 + 2]!;
                const md = bpRad[a]! + bpRad[b]!;
                if (sx * sx + sy * sy + sz * sz >= md * md) continue;
                list.push(a, b);
                reserved += iters;
                if (work + reserved > availWork) return { kind: "work-budget-exceeded" as const, candidateCheckCount: checks, broadphaseWorkUnits: work };
                if (list.length / 2 > maxPairs) return { kind: "pair-budget-exceeded" as const, candidateCheckCount: checks, broadphaseWorkUnits: work };
              }
            }
          }
        }
      }
      const cnt = list.length / 2;
      work += cnt > 1 ? cnt * (1 + Math.ceil(Math.log2(cnt))) : cnt;
      if (work + reserved > availWork) return { kind: "work-budget-exceeded" as const, candidateCheckCount: checks, broadphaseWorkUnits: work };
      const sorted = Array.from({ length: cnt }, (_, i) => [list[i * 2]!, list[i * 2 + 1]!] as const)
        .sort((l, r) => l[0] - r[0] || l[1] - r[1]);
      return { kind: "ok" as const, pairs: Uint32Array.from(sorted.flat()), candidateCheckCount: checks, broadphaseWorkUnits: work };
    };

    const jsFull = runJsBroadphase(500_000, 8, 1024);
    expect(jsFull.kind).toBe("ok");
    if (jsFull.kind !== "ok") throw new Error("expected ok");
    expect(jsFull.pairs.length).toBeGreaterThan(20);

    const jsWorkCut = runJsBroadphase(Math.floor(jsFull.broadphaseWorkUnits / 2), 8, 1024);
    expect(jsWorkCut.kind).toBe("work-budget-exceeded");
    const jsPairCut = runJsBroadphase(500_000, 8, Math.floor(jsFull.pairs.length / 4));
    expect(jsPairCut.kind).toBe("pair-budget-exceeded");

    for (const kernel of [kernel64, kernel32]) {
      for (const excl of [sortedExcl, unsortedExcl]) {
        const wFull = tryWasmBuildXpbdSelfCollisionPairs({
          positions: bpPos, particleRadii: bpRad, exclusionPairs: excl, cellSize,
          availableWorkUnits: 500_000, solverIterations: 8, maxSelfCollisionPairs: 1024,
        }, kernel);
        expect(wFull).toEqual(jsFull);
      }
      const wWorkCut = tryWasmBuildXpbdSelfCollisionPairs({
        positions: bpPos, particleRadii: bpRad, exclusionPairs: sortedExcl, cellSize,
        availableWorkUnits: Math.floor(jsFull.broadphaseWorkUnits / 2), solverIterations: 8, maxSelfCollisionPairs: 1024,
      }, kernel);
      expect(wWorkCut).toEqual(jsWorkCut);
      const wPairCut = tryWasmBuildXpbdSelfCollisionPairs({
        positions: bpPos, particleRadii: bpRad, exclusionPairs: sortedExcl, cellSize,
        availableWorkUnits: 500_000, solverIterations: 8, maxSelfCollisionPairs: Math.floor(jsFull.pairs.length / 4),
      }, kernel);
      expect(wPairCut).toEqual(jsPairCut);
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }

    // 2) 고정 + 정적(invMass=0, fixedMask=0) + 키네마틱 핀 + 캡슐 + 자가충돌 다중 스텝 + 예산 초과 오류 문자 단위 동등성
    const restPos = new Float32Array([
      0, 0.2, 0, 0.2, 0.2, 0, 0, 0, 0, 0.2, 0, 0,
      0.01, 0.2, 0.01, 0.21, 0.2, 0.01, 0.01, 0, 0.01, 0.21, 0, 0.01,
    ]);
    const tris = new Uint32Array([0, 2, 1, 1, 2, 3, 4, 6, 5, 5, 6, 7]);
    const invMasses = new Float32Array([0, 0, 1, 1, 1, 1, 1, 1]); // p=0 fixed, p=1 static(non-fixed)
    const modelRes = compileStudioClothXpbdModelV2({
      restPositions: restPos, triangleIndices: tris, inverseMasses: invMasses,
      particleRadii: new Float32Array(8).fill(0.065),
      fixedParticleIndices: new Uint32Array([0]),
      seams: [{ id: "hem", pairs: new Uint32Array([2, 6]), restLengths: new Float32Array([0.04]), compliance: 0.0002 }],
      structuralCompliance: 0.000_01, bendCompliance: 0.000_04, selfCollisionCompliance: 0.000_01,
      selfCollisionEnabled: true, dampingPerSecond: 0.75, gravity: [0.2, -9.81, -0.15], solverIterations: 6,
    });
    if (!modelRes.ok) throw new Error(modelRes.detail);
    const shiftedInit = new Float32Array(restPos);
    shiftedInit.set([0.23, 0.22, -0.02], 3); // static p=1 must keep initial position, not restPositions
    const caps: StudioClothXpbdCapsuleFrameV2[] = [{
      id: "body", previousHead: [0.1, -0.08, -0.04], previousTail: [0.1, 0.28, -0.04],
      currentHead: [0.11, -0.07, 0.015], currentTail: [0.11, 0.29, 0.015],
      radius: 0.065, friction: 0.55, compliance: 0.000_01,
    }];
    const runMulti = (kernel: Scene3dWasmKernel | null) => {
      resetScene3dWasmKernelCache(kernel);
      const rt = createStudioClothXpbdRuntimeV2(modelRes.model, { positions: shiftedInit });
      if (!rt.ok) throw new Error(rt.detail);
      const hashes: string[] = [];
      for (let step = 0; step < 5; step += 1) {
        const r = stepStudioClothXpbdV2(rt.runtime, {
          expectedStepIndex: step, expectedTopologySha256: modelRes.model.topologySha256,
          kinematicPins: [{ particle: 4, previous: [0.01 + step * 0.003, 0.2, 0.01], current: [0.01 + (step + 1) * 0.003, 0.202, 0.01] }],
          capsules: caps,
        });
        if (!r.ok) throw new Error(`${r.code}: ${r.detail}`);
        hashes.push(r.receipt.receiptSha256);
      }
      return { hashes, pos: Array.from(rt.runtime.positions), vel: Array.from(rt.runtime.velocities) };
    };
    const jsMulti = runMulti(null);
    expect(jsMulti.pos.slice(3, 6)).toEqual(Array.from(shiftedInit.slice(3, 6)));
    expect(jsMulti.vel.slice(3, 6)).toEqual([0, 0, 0]);
    for (const kernel of [kernel64, kernel32]) {
      const wMulti = runMulti(kernel);
      expect(wMulti).toEqual(jsMulti);
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }

    // 3) 적대적 예산 초과(work-budget-exceeded)에서 JS vs WASM64/WASM32 실패 detail 문자 단위 일치 + 런타임 미변형
    const advCount = 2_400;
    const advPos = new Float32Array(advCount * 3);
    const advTri = new Uint32Array(advCount);
    const advRad = new Float32Array(advCount).fill(Math.fround(0.000_001));
    advRad[0] = 100;
    for (let t = 0; t < advCount / 3; t += 1) {
      const p = t * 3;
      const x = (t % 20) * 0.1, y = (Math.floor(t / 20) % 20) * 0.1, z = Math.floor(t / 400) * 0.1;
      advPos.set([x, y, z, x + 0.002, y, z, x, y + 0.002, z], p * 3);
      advTri.set([p, p + 1, p + 2], p);
    }
    const advCompile = compileStudioClothXpbdModelV2({
      restPositions: advPos, triangleIndices: advTri, particleRadii: advRad,
      gravity: [0, 0, 0], structuralCompliance: 1, selfCollisionEnabled: true,
    });
    if (!advCompile.ok) throw new Error(advCompile.detail);
    const runAdv = (kernel: Scene3dWasmKernel | null) => {
      resetScene3dWasmKernelCache(kernel);
      const rt = createStudioClothXpbdRuntimeV2(advCompile.model);
      if (!rt.ok) throw new Error(rt.detail);
      const before = Array.from(rt.runtime.positions);
      const res = stepStudioClothXpbdV2(rt.runtime, { expectedStepIndex: 0 });
      expect(Array.from(rt.runtime.positions)).toEqual(before);
      expect(rt.runtime.stepIndex).toBe(0);
      return res;
    };
    const jsAdv = runAdv(null);
    expect(jsAdv).toMatchObject({ ok: false, code: "budget-exceeded" });
    for (const kernel of [kernel64, kernel32]) {
      expect(runAdv(kernel)).toEqual(jsAdv);
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }
  });

  it("Export #51/#52 Fail-Closed: 별칭 포인터·NaN/Inf·인덱스 범위초과·음수/0 셀 크기·극단 좌표 i64 오버플로 시 음수 오류와 출력 0-변형을 보장한다", async () => {
    for (const kernel of [kernel64, kernel32]) {
      const raw = kernel.getRawAccess();
      const buildFn = raw.exports[SCENE3D_XPBD_BUILD_SELF_COLLISION_PAIRS_EXPORT_NAME] as (...a: (number | bigint)[]) => number;
      const stepFn = raw.exports[SCENE3D_XPBD_STEP_SUBSTEP_EXPORT_NAME] as (...a: (number | bigint)[]) => number;

      // Raw C-ABI alias / negative cellSize / NaN / OOB / extreme i64 overflow check
      const posPtr = raw.alloc(18 * 4, 16), velPtr = raw.alloc(18 * 4, 16), restPtr = raw.alloc(18 * 4, 16);
      const invPtr = raw.alloc(6 * 4, 16), radPtr = raw.alloc(6 * 4, 16), fixPtr = raw.alloc(16, 16);
      const exclPtr = raw.alloc(4 * 4, 16), outPairsPtr = raw.alloc(16 * 4, 16), outStatsPtr = raw.alloc(4 * 4, 16);
      const paramsPtr = raw.alloc(9 * 8, 16), outMetPtr = raw.alloc(10 * 4, 16), outCntPtr = raw.alloc(5 * 4, 16);
      try {
        const initPos = new Float32Array([0, 0, 0, 0.05, 0, 0, 0, 0.1, 0, 0.05, 0.1, 0, 0, 0.2, 0, 0.05, 0.2, 0]);
        const initVel = new Float32Array(18).fill(3.5);
        const initOutPairs = new Uint32Array(16).fill(0xdead_beef);
        const initStats = new Uint32Array([11, 22, 33, 44]);
        const initMet = new Float32Array(10).fill(7.25);
        const initCnt = new Uint32Array([5, 6, 7, 8, 9]);
        const buf = raw.memory.buffer;
        new Float32Array(buf, raw.toOffset(posPtr), 18).set(initPos);
        new Float32Array(buf, raw.toOffset(velPtr), 18).set(initVel);
        new Float32Array(buf, raw.toOffset(restPtr), 18).set(initPos);
        new Float32Array(buf, raw.toOffset(invPtr), 6).set([0, 1, 1, 1, 1, 1]);
        new Float32Array(buf, raw.toOffset(radPtr), 6).fill(0.1);
        new Uint8Array(buf, raw.toOffset(fixPtr), 6).set([1, 0, 0, 0, 0, 0]);
        new Uint32Array(buf, raw.toOffset(exclPtr), 4).set([0, 1, 2, 99]); // OOB index 99
        new Uint32Array(buf, raw.toOffset(outPairsPtr), 16).set(initOutPairs);
        new Uint32Array(buf, raw.toOffset(outStatsPtr), 4).set(initStats);
        new Float64Array(buf, raw.toOffset(paramsPtr), 9).set([1 / 120, 0.995, 0, -9.81, 0, 0, 0, 0, 0.2]);
        new Float32Array(buf, raw.toOffset(outMetPtr), 10).set(initMet);
        new Uint32Array(buf, raw.toOffset(outCntPtr), 5).set(initCnt);

        // Export #52: alias (out_pairs == out_stats), negative cellSize, zero cellSize, NaN cellSize, OOB excl
        expect(buildFn(posPtr, 6, radPtr, raw.nullPtr, 0, 0.2, 10000, 4, 16, outPairsPtr, 8, outPairsPtr)).toBe(-1);
        expect(buildFn(posPtr, 6, radPtr, raw.nullPtr, 0, -0.2, 10000, 4, 16, outPairsPtr, 8, outStatsPtr)).toBe(-3);
        expect(buildFn(posPtr, 6, radPtr, raw.nullPtr, 0, 0, 10000, 4, 16, outPairsPtr, 8, outStatsPtr)).toBe(-3);
        expect(buildFn(posPtr, 6, radPtr, raw.nullPtr, 0, Number.NaN, 10000, 4, 16, outPairsPtr, 8, outStatsPtr)).toBe(-3);
        expect(buildFn(posPtr, 6, radPtr, exclPtr, 2, 0.2, 10000, 4, 16, outPairsPtr, 8, outStatsPtr)).toBe(-5);
        expect(Array.from(new Uint32Array(raw.memory.buffer, raw.toOffset(outPairsPtr), 16))).toEqual(Array.from(initOutPairs));
        expect(Array.from(new Uint32Array(raw.memory.buffer, raw.toOffset(outStatsPtr), 4))).toEqual(Array.from(initStats));

        // Export #51: alias (pos == vel, outMet == pos), OOB excl, NaN damping, Inf gravity
        expect(stepFn(posPtr, posPtr, restPtr, 6, invPtr, radPtr, fixPtr, raw.nullPtr, raw.nullPtr, 0, raw.nullPtr, raw.nullPtr, raw.nullPtr, raw.nullPtr, raw.nullPtr, 0, raw.nullPtr, 0, paramsPtr, 4, 1, 10000, 16, outMetPtr, outCntPtr)).toBe(-1);
        expect(stepFn(posPtr, velPtr, restPtr, 6, invPtr, radPtr, fixPtr, raw.nullPtr, raw.nullPtr, 0, raw.nullPtr, raw.nullPtr, raw.nullPtr, raw.nullPtr, raw.nullPtr, 0, exclPtr, 2, paramsPtr, 4, 1, 10000, 16, outMetPtr, outCntPtr)).toBe(-5);
        new Float64Array(raw.memory.buffer, raw.toOffset(paramsPtr), 9)[1] = Number.NaN;
        expect(stepFn(posPtr, velPtr, restPtr, 6, invPtr, radPtr, fixPtr, raw.nullPtr, raw.nullPtr, 0, raw.nullPtr, raw.nullPtr, raw.nullPtr, raw.nullPtr, raw.nullPtr, 0, raw.nullPtr, 0, paramsPtr, 4, 1, 10000, 16, outMetPtr, outCntPtr)).toBe(-3);
        new Float64Array(raw.memory.buffer, raw.toOffset(paramsPtr), 9).set([1 / 120, 0.995, Number.POSITIVE_INFINITY, -9.81, 0, 0, 0, 0, 0.2]);
        expect(stepFn(posPtr, velPtr, restPtr, 6, invPtr, radPtr, fixPtr, raw.nullPtr, raw.nullPtr, 0, raw.nullPtr, raw.nullPtr, raw.nullPtr, raw.nullPtr, raw.nullPtr, 0, raw.nullPtr, 0, paramsPtr, 4, 1, 10000, 16, outMetPtr, outCntPtr)).toBe(-3);
        expect(Array.from(new Float32Array(raw.memory.buffer, raw.toOffset(posPtr), 18))).toEqual(Array.from(initPos));
        expect(Array.from(new Float32Array(raw.memory.buffer, raw.toOffset(velPtr), 18))).toEqual(Array.from(initVel));
        expect(Array.from(new Float32Array(raw.memory.buffer, raw.toOffset(outMetPtr), 10))).toEqual(Array.from(initMet));
        expect(Array.from(new Uint32Array(raw.memory.buffer, raw.toOffset(outCntPtr), 5))).toEqual(Array.from(initCnt));
      } finally {
        raw.free(posPtr, 18 * 4, 16); raw.free(velPtr, 18 * 4, 16); raw.free(restPtr, 18 * 4, 16);
        raw.free(invPtr, 6 * 4, 16); raw.free(radPtr, 6 * 4, 16); raw.free(fixPtr, 16, 16);
        raw.free(exclPtr, 4 * 4, 16); raw.free(outPairsPtr, 16 * 4, 16); raw.free(outStatsPtr, 4 * 4, 16);
        raw.free(paramsPtr, 9 * 8, 16); raw.free(outMetPtr, 10 * 4, 16); raw.free(outCntPtr, 5 * 4, 16);
      }

      // TS 래퍼 Fail-Closed: 극단 좌표 i64 오버플로, 음수 셀 크기, NaN 입력, 해제된 커널
      const posBuf = new Float32Array([0, 0, 0, 0.05, 0, 0]);
      const velBuf = new Float32Array([1, 2, 3, 4, 5, 6]);
      const posSnap = Array.from(posBuf), velSnap = Array.from(velBuf);
      expect(tryWasmBuildXpbdSelfCollisionPairs({
        positions: new Float32Array([1e30, 0, 0, 0, 0, 0]), particleRadii: new Float32Array([0.1, 0.1]),
        exclusionPairs: new Uint32Array(0), cellSize: 1e-6, availableWorkUnits: 1000, solverIterations: 4, maxSelfCollisionPairs: 16,
      }, kernel)).toBeNull();
      expect(tryWasmBuildXpbdSelfCollisionPairs({
        positions: posBuf, particleRadii: new Float32Array([0.1, 0.1]),
        exclusionPairs: new Uint32Array(0), cellSize: -0.1, availableWorkUnits: 1000, solverIterations: 4, maxSelfCollisionPairs: 16,
      }, kernel)).toBeNull();
      expect(tryWasmStepXpbdSubstep({
        positions: posBuf, velocities: velBuf, restPositions: posBuf, inverseMasses: new Float32Array([0, 1]),
        particleRadii: new Float32Array([0.1, 0.1]), fixedMask: new Uint8Array([1, 0]),
        stepSeconds: 1 / 120, damping: Number.NaN, gravity: [0, -9.81, 0],
        structuralCompliance: 0, bendCompliance: 0, selfCollisionCompliance: 0,
        selfCollisionEnabled: true, selfCollisionCellSize: 0.2, solverIterations: 4, availableWorkUnits: 1000, maxSelfCollisionPairs: 16,
      }, kernel)).toBeNull();
      expect(Array.from(posBuf)).toEqual(posSnap);
      expect(Array.from(velBuf)).toEqual(velSnap);
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }

    const ephemeral = await loadScene3dWasmKernelFromBytes(readWasmBinary("studio-wasm64-scene3d-kernels.wasm"), { expectMemory64: false });
    ephemeral.dispose();
    expect(tryWasmBuildXpbdSelfCollisionPairs({
      positions: new Float32Array([0, 0, 0, 0.05, 0, 0]), particleRadii: new Float32Array([0.1, 0.1]),
      exclusionPairs: new Uint32Array(0), cellSize: 0.2, availableWorkUnits: 1000, solverIterations: 4, maxSelfCollisionPairs: 16,
    }, ephemeral)).toBeNull();
    expect(tryWasmStepXpbdSubstep({
      positions: new Float32Array([0, 0, 0, 0.05, 0, 0]), velocities: new Float32Array(6),
      restPositions: new Float32Array([0, 0, 0, 0.05, 0, 0]), inverseMasses: new Float32Array([0, 1]),
      particleRadii: new Float32Array([0.1, 0.1]), fixedMask: new Uint8Array([1, 0]),
      stepSeconds: 1 / 120, damping: 0.995, gravity: [0, -9.81, 0],
      structuralCompliance: 0, bendCompliance: 0, selfCollisionCompliance: 0,
      selfCollisionEnabled: false, selfCollisionCellSize: 0, solverIterations: 4, availableWorkUnits: 1000, maxSelfCollisionPairs: 16,
    }, ephemeral)).toBeNull();
  });

  it("XPBD 토폴로지 상주 아레나 캐시는 커널당 12개 LRU 상한을 지키며 퇴거 시 4~8개 슬롯을 모두 해제한다", async () => {
    const createTracked = async () => {
      const baseKernel = await loadScene3dWasmKernelFromBytes(
        readWasmBinary("studio-wasm64-scene3d-kernels-memory64.wasm"),
        { expectMemory64: true, resolvedUrl: SCENE3D_WASM64_URL },
      );
      const baseRaw = baseKernel.getRawAccess();
      const liveAllocs = new Map<string, number>();
      let allocCalls = 0;
      let freeCalls = 0;
      const trackedRaw = Object.freeze({
        ...baseRaw,
        alloc(bytesLen: number, align = 16) {
          const ptr = baseRaw.alloc(bytesLen, align);
          allocCalls += 1;
          liveAllocs.set(`${String(ptr)}:${bytesLen}:${Math.max(16, align)}`, bytesLen);
          return ptr;
        },
        free(ptr: number | bigint, bytesLen: number, align = 16) {
          freeCalls += 1;
          liveAllocs.delete(`${String(ptr)}:${bytesLen}:${Math.max(16, align)}`);
          baseRaw.free(ptr, bytesLen, align);
        },
      });
      return {
        kernel: { ...baseKernel, getRawAccess: () => trackedRaw } as Scene3dWasmKernel,
        liveAllocs,
        getAllocCalls: () => allocCalls,
        getFreeCalls: () => freeCalls,
      };
    };

    const makeSubstepInput = (withOptionalSlots: boolean) => {
      const rest = new Float32Array([0, 0, 0, 0.1, 0, 0]);
      return {
        positions: rest.slice(),
        velocities: new Float32Array(6),
        restPositions: rest,
        inverseMasses: new Float32Array([0, 1]),
        particleRadii: new Float32Array([0.02, 0.02]),
        fixedMask: new Uint8Array([1, 0]),
        ...(withOptionalSlots ? {
          structuralPairs: new Uint32Array([0, 1]),
          structuralRestLengths: new Float32Array([0.1]),
          seamPairs: new Uint32Array([0, 1]),
          seamRestLengths: new Float32Array([0.1]),
          seamCompliances: new Float32Array([0.001]),
          exclusionPairs: new Uint32Array([0, 1]),
        } : {}),
        stepSeconds: 1 / 120,
        damping: 0.995,
        gravity: [0, -9.81, 0] as const,
        structuralCompliance: 0,
        bendCompliance: 0,
        selfCollisionCompliance: 0,
        selfCollisionEnabled: false,
        selfCollisionCellSize: 0,
        solverIterations: 2,
        availableWorkUnits: 1000,
        maxSelfCollisionPairs: 16,
      };
    };

    // 8슬롯(전체 옵션 슬롯 포함) 퇴거 검증 + LRU 보존
    const full = await createTracked();
    const fullInputs = Array.from({ length: 13 }, () => makeSubstepInput(true));
    for (let i = 0; i < 12; i += 1) {
      expect(tryWasmStepXpbdSubstep(fullInputs[i]!, full.kernel)?.kind).toBe("ok");
    }
    expect(full.getFreeCalls()).toBe(0);
    const allocsBeforeTouch = full.getAllocCalls();
    tryWasmStepXpbdSubstep(fullInputs[0]!, full.kernel);
    expect(full.getAllocCalls()).toBe(allocsBeforeTouch);
    tryWasmStepXpbdSubstep(fullInputs[12]!, full.kernel);
    expect(full.getFreeCalls()).toBe(8);
    const allocsAfterEvict = full.getAllocCalls();
    tryWasmStepXpbdSubstep(fullInputs[0]!, full.kernel);
    expect(full.getAllocCalls()).toBe(allocsAfterEvict);
    tryWasmStepXpbdSubstep(fullInputs[1]!, full.kernel);
    expect(full.getAllocCalls() - allocsAfterEvict).toBe(8);
    expect(full.getFreeCalls()).toBe(16);
    full.kernel.dispose();
    expect(full.liveAllocs.size).toBe(0);

    // 4슬롯(최소 필수 슬롯) 퇴거 검증
    const minimal = await createTracked();
    const minInputs = Array.from({ length: 13 }, () => makeSubstepInput(false));
    for (let i = 0; i < 12; i += 1) {
      expect(tryWasmStepXpbdSubstep(minInputs[i]!, minimal.kernel)?.kind).toBe("ok");
    }
    expect(minimal.getFreeCalls()).toBe(0);
    tryWasmStepXpbdSubstep(minInputs[12]!, minimal.kernel);
    expect(minimal.getFreeCalls()).toBe(4);
    minimal.kernel.dispose();
    expect(minimal.liveAllocs.size).toBe(0);
  });
});
