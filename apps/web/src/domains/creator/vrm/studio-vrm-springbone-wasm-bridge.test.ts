/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  defaultStudioVrmSpringBoneAuthoring,
  type StudioVrmSpringBoneRig,
} from "./studio-vrm-springbone-authoring";
import {
  bindStudioVrmSpringBoneJoints,
  settleStudioVrmSpringBoneRigBatch,
  type SpringBoneJointLike,
  type SpringBoneVrmLike,
} from "./studio-vrm-springbone-bridge";
import {
  SPRING_QUAT_IDENTITY,
  SPRING_SETTLE_DT,
  createStudioVrmSpringBoneState,
  displaceStudioVrmSpringBoneTail,
  settleStudioVrmSpringBones,
  settleStudioVrmSpringBonesUntilStable,
  snapshotStudioVrmSpringBoneState,
  studioVrmSpringBoneJointLengths,
  studioVrmSpringBoneSnapshotDelta,
  type SpringChainDef,
  type SpringCollider,
  type SpringWind,
} from "./studio-vrm-springbone-core";
import {
  StudioVrmSpringBoneWasmScratch,
  packStudioVrmSpringBoneStateToFlat,
  settleStudioVrmSpringBonesWithWasm,
} from "./studio-vrm-springbone-wasm-bridge";

const WASM64_PATH = path.resolve(process.cwd(), "apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm");

function readWasm64Bytes(): Uint8Array {
  expect(existsSync(WASM64_PATH)).toBe(true);
  const raw = readFileSync(WASM64_PATH);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function makeRichSpringBoneState(chainCount: number, jointsPerChain: number, withWind = true) {
  const chains: SpringChainDef[] = [];
  for (let c = 0; c < chainCount; c += 1) {
    const angle = (c / Math.max(1, chainCount)) * Math.PI * 2;
    chains.push({
      id: `chain-${c}`,
      origin: { x: Math.cos(angle) * 0.15, y: 1.45, z: Math.sin(angle) * 0.15 },
      rootRotation: { ...SPRING_QUAT_IDENTITY },
      joints: Array.from({ length: jointsPerChain }, (_, j) => ({
        name: `chain-${c}-j-${j}`,
        restDir: { x: 0.15 * Math.cos(angle), y: -1, z: 0.15 * Math.sin(angle) },
        length: 0.12,
        settings: {
          stiffness: 0.75 + (c % 3) * 0.25,
          drag: 0.45 + (j % 2) * 0.1,
          gravityPower: 0.35,
          gravityDir: { x: 0, y: -1, z: 0 },
          hitRadius: 0.02,
        },
      })),
    });
  }
  const colliders: SpringCollider[] = [
    { kind: "sphere", center: { x: 0, y: 1.25, z: 0 }, radius: 0.11, inside: false },
    { kind: "capsule", head: { x: 0, y: 1.15, z: 0 }, tail: { x: 0, y: 0.75, z: 0 }, radius: 0.13, inside: false },
  ];
  const wind: SpringWind = withWind
    ? { dir: { x: 0.85, y: 0.1, z: 0.5 }, strength: 0.7, turbulence: 0.55, seed: 4242, phase: 0.2, phaseStep: 0.08 }
    : { dir: { x: 1, y: 0, z: 0 }, strength: 0, turbulence: 0, seed: 1, phase: 0, phaseStep: 0 };

  const state = createStudioVrmSpringBoneState({ chains, colliders, wind, collisionIterations: 4 });
  for (let c = 0; c < chainCount; c += 1) {
    displaceStudioVrmSpringBoneTail(state, c, 0, { x: 0.3, y: 1.45, z: 0.05 });
  }
  return state;
}

describe("VRM SpringBone WASM64 다중 스텝 정착 브리지 및 수치 패리티", () => {
  let kernel64: Scene3dWasmKernel;

  beforeAll(async () => {
    kernel64 = await loadScene3dWasmKernelFromBytes(readWasm64Bytes(), {
      expectMemory64: true,
      resolvedUrl: SCENE3D_WASM64_URL,
    });
  });

  afterEach(() => {
    resetScene3dWasmKernelCache(null);
  });

  afterAll(() => {
    kernel64.dispose();
  });

  it("1. 실물 WASM64 적분과 JS three-vrm 3.5.3 적분 결과가 1e-5 이내 수치 패리티를 만족한다", () => {
    const wasmState = makeRichSpringBoneState(4, 4, true);
    const jsState = makeRichSpringBoneState(4, 4, true);

    const flat = packStudioVrmSpringBoneStateToFlat(wasmState);
    expect(flat.chainCount).toBe(4);
    expect(flat.totalJoints).toBe(16);
    expect(flat.colliderCount).toBe(2);

    const wasmRes = settleStudioVrmSpringBonesWithWasm(wasmState, {
      dt: SPRING_SETTLE_DT,
      maxSteps: 90,
      settleEps: 0,
      includeWorldQuats: true,
      kernel: kernel64,
    });
    settleStudioVrmSpringBones(jsState, 90, SPRING_SETTLE_DT, "ts-reference");

    expect(wasmRes.backend).toBe("wasm64");
    expect(wasmRes.addressBits).toBe(64);
    expect(wasmRes.steps).toBe(90);
    expect(wasmRes.worldQuats?.length).toBe(16 * 4);
    expect(wasmState.stepIndex).toBe(jsState.stepIndex);

    const maxPosDiff = studioVrmSpringBoneSnapshotDelta(
      snapshotStudioVrmSpringBoneState(wasmState),
      snapshotStudioVrmSpringBoneState(jsState),
    );
    expect(maxPosDiff).toBeLessThan(1e-5);

    // 모든 조인트 길이 보존 및 출력 월드 쿼터니언 단위 길이 확인
    for (const chain of wasmState.chains) {
      for (const len of studioVrmSpringBoneJointLengths(chain)) {
        expect(Math.abs(len - 0.12)).toBeLessThan(1e-5);
      }
    }
    const quats = wasmRes.worldQuats!;
    for (let i = 0; i < quats.length; i += 4) {
      const qLen = Math.hypot(quats[i]!, quats[i + 1]!, quats[i + 2]!, quats[i + 3]!);
      expect(Math.abs(qLen - 1)).toBeLessThan(1e-5);
    }
  });

  it("2. studio-vrm-springbone-core.ts의 settle/until-stable 배선 및 명시적 미준비 예외를 검증한다", () => {
    const stateUnready = makeRichSpringBoneState(1, 2, false);
    expect(() =>
      settleStudioVrmSpringBonesWithWasm(stateUnready, { dt: SPRING_SETTLE_DT, maxSteps: 10, kernel: null }),
    ).toThrow(/WASM 커널이 준비되지 않아/);

    resetScene3dWasmKernelCache(kernel64);
    const a = makeRichSpringBoneState(2, 3, false);
    const b = makeRichSpringBoneState(2, 3, false);
    const repWasm = settleStudioVrmSpringBonesUntilStable(a, { dt: SPRING_SETTLE_DT, epsilon: 1e-4, maxSteps: 400 });
    const repJs = settleStudioVrmSpringBonesUntilStable(b, {
      dt: SPRING_SETTLE_DT,
      epsilon: 1e-4,
      maxSteps: 400,
      backend: "ts-reference",
    });

    expect(repWasm.settled).toBe(true);
    expect(repJs.settled).toBe(true);
    expect(Math.abs(repWasm.steps - repJs.steps)).toBeLessThanOrEqual(2);
    expect(
      studioVrmSpringBoneSnapshotDelta(snapshotStudioVrmSpringBoneState(a), snapshotStudioVrmSpringBoneState(b)),
    ).toBeLessThan(1e-5);
  });

  it("3. studio-vrm-springbone-bridge.ts 일괄 리그 정착이 바인딩 조인트 쿼터니언에 반영된다", () => {
    resetScene3dWasmKernelCache(kernel64);
    const authoring = defaultStudioVrmSpringBoneAuthoring();
    authoring.wind = { ...authoring.wind, strength: 0.6, turbulence: 0, phaseStep: 0 };

    const makeJoint = (name: string): SpringBoneJointLike => ({
      settings: {
        hitRadius: 0.02,
        stiffness: 0.7,
        gravityPower: 0.28,
        gravityDir: { x: 0, y: -1, z: 0, set() { return this; } },
        dragForce: 0.45,
      },
      bone: { name, quaternion: { x: 0, y: 0, z: 0, w: 1 }, parent: null },
    });
    const joints = [makeJoint("J_Sec_Hair1_01"), makeJoint("J_Sec_Hair1_02")];
    const fakeVrm: SpringBoneVrmLike = {
      update() {},
      springBoneManager: { joints, reset() {} },
    };
    const bindings = bindStudioVrmSpringBoneJoints(fakeVrm, authoring);
    const rig: StudioVrmSpringBoneRig = {
      chains: [
        {
          chainId: "longHair",
          origin: [0, 1.5, 0],
          joints: [
            { name: "J_Sec_Hair1_01", restDir: [0, -1, 0], length: 0.15 },
            { name: "J_Sec_Hair1_02", restDir: [0, -1, 0], length: 0.15 },
          ],
        },
      ],
    };

    const report = settleStudioVrmSpringBoneRigBatch(authoring, rig, { bindings });
    expect(report.backend).toBe("wasm64");
    expect(report.settled).toBe(true);
    expect(report.applied).toBe(2);
    // 바람(+X)에 의해 루트와 팁 조인트 회전 쿼터니언이 항등 회전을 벗어나야 한다.
    const q0 = joints[0]!.bone.quaternion;
    expect(Math.hypot(q0.x, q0.y, q0.z, q0.w)).toBeCloseTo(1, 5);
    expect(Math.hypot(q0.x, q0.y, q0.z)).toBeGreaterThan(1e-3);
  });

  it("4. 다중 체인(16체인 × 6조인트 × 120스텝) WASM64 vs JS 정착 속도를 측정한다", () => {
    const scratch = new StudioVrmSpringBoneWasmScratch();
    const wasmState = makeRichSpringBoneState(16, 6, true);
    const jsState = makeRichSpringBoneState(16, 6, true);

    // 워밍업 1회
    settleStudioVrmSpringBonesWithWasm(makeRichSpringBoneState(4, 4, true), {
      dt: SPRING_SETTLE_DT,
      maxSteps: 10,
      settleEps: 0,
      kernel: kernel64,
    }, scratch);

    const t0 = performance.now();
    settleStudioVrmSpringBonesWithWasm(wasmState, {
      dt: SPRING_SETTLE_DT,
      maxSteps: 120,
      settleEps: 0,
      kernel: kernel64,
    }, scratch);
    const wasmMs = performance.now() - t0;

    const t1 = performance.now();
    settleStudioVrmSpringBones(jsState, 120, SPRING_SETTLE_DT, "ts-reference");
    const jsMs = performance.now() - t1;

    const diff = studioVrmSpringBoneSnapshotDelta(
      snapshotStudioVrmSpringBoneState(wasmState),
      snapshotStudioVrmSpringBoneState(jsState),
    );
    expect(diff).toBeLessThan(1e-5);
    console.info(
      `[BENCH][vrm-springbone] 96joints×120steps wasm64=${wasmMs.toFixed(2)}ms js=${jsMs.toFixed(2)}ms speedup=${(jsMs / Math.max(0.01, wasmMs)).toFixed(2)}x maxDiff=${diff.toExponential(2)}`,
    );
  });
});
