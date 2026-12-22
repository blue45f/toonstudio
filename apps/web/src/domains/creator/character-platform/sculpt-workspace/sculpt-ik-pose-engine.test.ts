import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  SHAPER_DUO_INTERACTION_PRESETS,
  SHAPER_HAND_SOCKET_PROPS,
  SHAPER_MANGA_PERSPECTIVE_PRESETS,
  STUDIO_STAGE_IK_SOLVER_METADATA,
  computeStageHandSocketGrip,
  computeWebtoonPerspectiveAndLineWeight,
  resolveStageDuoInteractionPose,
  solveMultiCharacterStageIkBatch,
  solveStageFootGroundAndLookAtIk,
  type StageBatchCharacterIkInput,
} from "./character-stage-ik-duo-solver";

describe("shaper-pro-ik-pose-engine (HORANG SHAPER v1.05 REA Pro)", () => {
  it("FinalIK 325개 타입 기반 REA 메타데이터와 6종 소품 소켓 자동 그립 IK를 정확히 계산한다", () => {
    expect(STUDIO_STAGE_IK_SOLVER_METADATA.finalIkTypeCount).toBe(325);
    expect(SHAPER_HAND_SOCKET_PROPS).toHaveLength(6);

    for (const spec of SHAPER_HAND_SOCKET_PROPS) {
      const result = computeStageHandSocketGrip({
        propKind: spec.kind,
        dominantHand: "right",
        twoHanded: spec.supportsTwoHanded,
      });

      expect(result.primaryHand.side).toBe("right");
      expect(result.primaryHand.residualMeters).toBeLessThan(0.02);
      expect(result.primaryHand.fingerCurlDeg.index).toBeGreaterThan(0);
      if (spec.supportsTwoHanded) {
        expect(result.twoHandedActive).toBe(true);
        expect(result.secondaryHand).not.toBeNull();
        expect(result.secondaryHand?.side).toBe("left");
      } else {
        expect(result.twoHandedActive).toBe(false);
        expect(result.secondaryHand).toBeNull();
      }
    }

    // 왼손 주 손 전환 시 미러링과 양손 검 그립 검증
    const leftSword = computeStageHandSocketGrip({
      propKind: "sword",
      dominantHand: "left",
      twoHanded: true,
    });
    expect(leftSword.primaryHand.side).toBe("left");
    expect(leftSword.secondaryHand?.side).toBe("right");
    expect(leftSword.dynamicBoneSwing.enabled).toBe(true);
  });

  it("바닥 발 접지 FootIK가 공중 부양·경사면 발목을 보정하고 LookAt IK가 척추·목·머리·안구 시선을 분배한다", () => {
    // 발이 바닥(y=0)에서 18cm 떠 있는 상태에서 골반 하강 및 발 접지 검증
    const grounded = solveStageFootGroundAndLookAtIk({
      floorY: 0,
      soleHeightMeters: 0.08,
      pelvisWorld: [0, 1.12, 0],
      leftLeg: {
        hipWorld: [0.095, 1.12, 0],
        kneeWorld: [0.1, 0.68, 0.03],
        footWorld: [0.1, 0.26, 0],
        floorHeightY: 0,
        floorNormal: [0, 0.96, 0.28],
      },
      rightLeg: {
        hipWorld: [-0.095, 1.12, 0],
        kneeWorld: [-0.1, 0.68, 0.03],
        footWorld: [-0.1, 0.26, 0],
        floorHeightY: 0.06,
      },
      lookAt: {
        headWorld: [0, 1.52, 0],
        targetWorld: [0.85, 1.82, 1.6],
      },
    });

    expect(grounded.pelvisDeltaY).toBeLessThan(0);
    expect(grounded.leftFoot.grounded).toBe(true);
    expect(grounded.rightFoot.grounded).toBe(true);
    expect(grounded.maxGroundResidualMeters).toBeLessThanOrEqual(0.012);
    expect(grounded.leftFoot.anklePitchDeg).toBeGreaterThan(10);

    // 시선 추적: 우측 상단 타깃이므로 yaw/pitch가 모두 양수이며 척추→목→머리→안구 순으로 합산 분배
    expect(grounded.lookAt.inComfortCone).toBe(true);
    expect(grounded.lookAt.rawYawDeg).toBeGreaterThan(20);
    expect(grounded.lookAt.rawPitchDeg).toBeGreaterThan(5);
    expect(grounded.lookAt.boneAnglesDeg.head[0]).toBeGreaterThan(grounded.lookAt.boneAnglesDeg.spine[0]);
    expect(Math.abs(grounded.lookAt.boneAnglesDeg.eyes[0])).toBeLessThanOrEqual(28);
  });

  it("2인 인터랙션 웹툰 포즈 12종이 두 캐릭터 신장차에 따라 접촉 높이·척추 숙임·시선 피치를 자동 보정한다", () => {
    expect(SHAPER_DUO_INTERACTION_PRESETS).toHaveLength(12);
    const labels = SHAPER_DUO_INTERACTION_PRESETS.map((p) => p.labelKo);
    expect(labels).toContain("벽치기");
    expect(labels).toContain("어깨동무");
    expect(labels).toContain("결투 대치");
    expect(labels).toContain("손잡고 달리기");
    expect(labels).toContain("카페 마주앉기");
    expect(labels).toContain("등맞대기");

    // 벽치기: 상대역이 작아질수록 접촉 손 높이가 내려가고 주연의 숙임이 커진다
    const kabedonTallB = resolveStageDuoInteractionPose({
      presetId: "kabedon",
      actorAHeightCm: 185,
      actorBHeightCm: 175,
    });
    const kabedonShortB = resolveStageDuoInteractionPose({
      presetId: "kabedon",
      actorAHeightCm: 185,
      actorBHeightCm: 155,
    });
    expect(kabedonShortB.contactAnchorWorld[1]).toBeLessThan(kabedonTallB.contactAnchorWorld[1]);
    expect(kabedonShortB.actorA.spinePitchDeg).toBeGreaterThan(kabedonTallB.actorA.spinePitchDeg);
    expect(kabedonShortB.actorA.gazePitchDeg).toBeLessThan(0);
    expect(kabedonShortB.actorB.gazePitchDeg).toBeGreaterThan(0);

    // 이마 맞대기: 키 큰 쪽이 숙이고 작은 쪽은 덜 숙이거나 올려다본다
    const forehead = resolveStageDuoInteractionPose({
      presetId: "forehead-touch",
      actorAHeightCm: 188,
      actorBHeightCm: 160,
    });
    expect(forehead.actorA.spinePitchDeg).toBeGreaterThan(0);
    expect(forehead.actorB.spinePitchDeg).toBeLessThan(0);

    // 공주님 안기: 상대역 골반이 바닥 위로 들어올려진다
    const carry = resolveStageDuoInteractionPose({
      presetId: "princess-carry",
      actorAHeightCm: 186,
      actorBHeightCm: 162,
    });
    expect(carry.actorB.hipLiftMeters).toBeGreaterThan(0.25);
    expect(carry.actorB.position[1]).toBeGreaterThan(0.25);
  });

  it("웹툰 컷 과장 원근(18mm~135mm)과 거리 감쇠 선화 두께 계산기가 렌즈별 FOV·과장 배율·선화 두께를 정확히 산출한다", () => {
    expect(SHAPER_MANGA_PERSPECTIVE_PRESETS[0]?.focalMm).toBe(18);
    expect(SHAPER_MANGA_PERSPECTIVE_PRESETS[SHAPER_MANGA_PERSPECTIVE_PRESETS.length - 1]?.focalMm).toBe(135);

    const wide18Close = computeWebtoonPerspectiveAndLineWeight({
      focalMm: 18,
      cameraDistanceMeters: 1.2,
      baseStrokePx: 2.0,
      mangaExaggeration: 0.9,
      outlinePressure: true,
    });
    const tele135Far = computeWebtoonPerspectiveAndLineWeight({
      focalMm: 135,
      cameraDistanceMeters: 5.5,
      baseStrokePx: 2.0,
      mangaExaggeration: 0.9,
      outlinePressure: true,
    });

    expect(wide18Close.verticalFovDeg).toBeGreaterThan(60);
    expect(tele135Far.verticalFovDeg).toBeLessThan(12);
    expect(wide18Close.foreshorteningBoost).toBeGreaterThan(1.5);
    expect(tele135Far.foreshorteningBoost).toBe(1);
    expect(tele135Far.telephotoCompression).toBe(1);
    expect(wide18Close.effectiveStrokePx).toBeGreaterThan(tele135Far.effectiveStrokePx);
    expect(wide18Close.partLineMultipliers.foregroundLimb).toBeGreaterThan(wide18Close.partLineMultipliers.faceContour);
    expect(wide18Close.partLineMultipliers.hairInline).toBe(0.35);
    expect(tele135Far.worldOutlineWidthFactor).toBeGreaterThan(0);
    expect(tele135Far.screenOutlineWidthFactor).toBeGreaterThan(0);
  });
});

describe("스테이지 다중 캐릭터 IK · 트위스트 · 시선 WASM64 배치 실배선 검증", () => {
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

  it("단일 캐릭터 발 접지 및 4분절 LookAt이 WASM64 예열 시 TS 정본과 일치한다", () => {
    const stageInput = {
      floorY: 0,
      soleHeightMeters: 0.08,
      pelvisWorld: [0, 1.12, 0] as const,
      leftLeg: {
        hipWorld: [0.095, 1.12, 0] as const,
        kneeWorld: [0.1, 0.68, 0.03] as const,
        footWorld: [0.1, 0.26, 0] as const,
        floorHeightY: 0,
        floorNormal: [0, 0.96, 0.28] as const,
      },
      rightLeg: {
        hipWorld: [-0.095, 1.12, 0] as const,
        kneeWorld: [-0.1, 0.68, 0.03] as const,
        footWorld: [-0.1, 0.26, 0] as const,
        floorHeightY: 0.06,
      },
      lookAt: {
        headWorld: [0, 1.52, 0] as const,
        targetWorld: [0.85, 1.82, 1.6] as const,
      },
    };

    resetScene3dWasmKernelCache(null);
    const tsSolved = solveStageFootGroundAndLookAtIk(stageInput);
    resetScene3dWasmKernelCache(kernel64);
    const wasmSolved = solveStageFootGroundAndLookAtIk(stageInput);
    resetScene3dWasmKernelCache(null);

    expect(wasmSolved.pelvisDeltaY).toBe(tsSolved.pelvisDeltaY);
    expect(wasmSolved.leftFoot.targetFootY).toBe(tsSolved.leftFoot.targetFootY);
    expect(wasmSolved.rightFoot.targetFootY).toBe(tsSolved.rightFoot.targetFootY);
    expect(wasmSolved.maxGroundResidualMeters).toBeLessThanOrEqual(0.008);
    expect(wasmSolved.lookAt.inComfortCone).toBe(tsSolved.lookAt.inComfortCone);
    expect(Math.abs(wasmSolved.lookAt.rawYawDeg - tsSolved.lookAt.rawYawDeg)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(wasmSolved.lookAt.rawPitchDeg - tsSolved.lookAt.rawPitchDeg)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(wasmSolved.lookAt.boneAnglesDeg.head[0] - tsSolved.lookAt.boneAnglesDeg.head[0])).toBeLessThanOrEqual(0.02);
    expect(Math.abs(wasmSolved.lookAt.boneAnglesDeg.eyes[1] - tsSolved.lookAt.boneAnglesDeg.eyes[1])).toBeLessThanOrEqual(0.02);
  });

  it("다중 캐릭터 8명 × 4사지(32사지) + 트위스트 16건 + 시선 8건 배치가 WASM64와 TS 사이 1e-4 패리티를 만족한다", () => {
    const characters: StageBatchCharacterIkInput[] = Array.from({ length: 8 }, (_, c) => {
      const xBase = (c - 3.5) * 1.2;
      const zBase = (c % 2) * 0.6;
      return {
        characterId: `actor-${c + 1}`,
        limbs: [
          {
            root: [xBase - 0.16, 1.42, zBase], pole: [xBase - 0.28, 1.18, zBase - 0.3],
            target: [xBase - 0.25, 1.12, zBase + 0.36], upperLen: 0.3, lowerLen: 0.27, poleRollMode: 0,
          },
          {
            root: [xBase + 0.16, 1.42, zBase], pole: [xBase + 0.28, 1.18, zBase - 0.3],
            target: [xBase + 0.22, 1.24, zBase + 0.34], upperLen: 0.3, lowerLen: 0.27, poleRollMode: 1,
          },
          {
            root: [xBase - 0.095, 0.98, zBase], pole: [xBase - 0.1, 0.56, zBase + 0.45],
            target: [xBase - 0.1, 0.02, zBase + 0.08], upperLen: 0.46, lowerLen: 0.45,
            poleRollMode: 0, floorY: 0, footSoleOffset: 0.08, clampFloor: true,
          },
          {
            root: [xBase + 0.095, 0.98, zBase], pole: [xBase + 0.1, 0.56, zBase + 0.45],
            target: [xBase + 0.1, 0.12, zBase - 0.05], upperLen: 0.46, lowerLen: 0.45,
            poleRollMode: 2, floorY: 0, footSoleOffset: 0.08, clampFloor: true,
          },
        ],
        twists: [
          { quat: [0.15, 0.42, -0.1, 0.89], weight: 0.5 },
          { quat: [-0.22, 0.35, 0.18, 0.89], weight: 0.35 },
        ],
        lookAt: {
          headWorld: [xBase, 1.56, zBase],
          targetWorld: [xBase + 0.55 * (c % 2 === 0 ? 1 : -1), 1.72, zBase + 1.4],
        },
      };
    });

    const tsBatch = solveMultiCharacterStageIkBatch(characters, null);
    const wasmBatch = solveMultiCharacterStageIkBatch(characters, kernel64);

    expect(tsBatch.backend).toBe("ts-fallback");
    expect(wasmBatch.backend).toBe("wasm64");
    expect(wasmBatch.totalLimbsSolved).toBe(32);
    expect(wasmBatch.totalTwistsSolved).toBe(16);
    expect(wasmBatch.totalGazesSolved).toBe(8);

    for (let c = 0; c < 8; c += 1) {
      const wc = wasmBatch.characters[c]!;
      const tc = tsBatch.characters[c]!;
      expect(wc.characterId).toBe(tc.characterId);
      expect(wc.limbs).toHaveLength(4);
      for (let l = 0; l < 4; l += 1) {
        const wl = wc.limbs[l]!;
        const tl = tc.limbs[l]!;
        expect(wl.statusBits).toBe(tl.statusBits);
        for (let a = 0; a < 3; a += 1) {
          expect(Math.abs(wl.mid[a]! - tl.mid[a]!)).toBeLessThanOrEqual(1e-4);
          expect(Math.abs(wl.end[a]! - tl.end[a]!)).toBeLessThanOrEqual(1e-4);
        }
        expect(Math.abs(wl.bendAngleRad - tl.bendAngleRad)).toBeLessThanOrEqual(1e-4);
      }
      for (let t = 0; t < 2; t += 1) {
        for (let k = 0; k < 4; k += 1) {
          expect(Math.abs(wc.twistQuats[t]![k]! - tc.twistQuats[t]![k]!)).toBeLessThanOrEqual(1e-4);
        }
      }
      expect(wc.lookAt).not.toBeNull();
      expect(tc.lookAt).not.toBeNull();
      expect(wc.lookAt!.inComfortCone).toBe(tc.lookAt!.inComfortCone);
      expect(Math.abs(wc.lookAt!.rawYawDeg - tc.lookAt!.rawYawDeg)).toBeLessThanOrEqual(1e-4);
      expect(Math.abs(wc.lookAt!.rawPitchDeg - tc.lookAt!.rawPitchDeg)).toBeLessThanOrEqual(1e-4);
      for (const bone of ["spine", "neck", "head", "eyes"] as const) {
        expect(Math.abs(wc.lookAt!.boneAnglesDeg[bone][0] - tc.lookAt!.boneAnglesDeg[bone][0])).toBeLessThanOrEqual(1e-4);
        expect(Math.abs(wc.lookAt!.boneAnglesDeg[bone][1] - tc.lookAt!.boneAnglesDeg[bone][1])).toBeLessThanOrEqual(1e-4);
        for (let k = 0; k < 4; k += 1) {
          expect(Math.abs(wc.lookAt!.boneQuats[bone][k]! - tc.lookAt!.boneQuats[bone][k]!)).toBeLessThanOrEqual(1e-4);
        }
      }
    }
    expect(kernel64?.getSlabUsedBytes()).toBe(0);
  });
});
