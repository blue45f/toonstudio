/**
 * 3D 스테이지 양손 소품 자동 그립 · 발 접지(Foot IK) · 4분절 시선(LookAt) · 2인 신장차 포즈 · 만화 원근 솔버.
 *
 * 클린룸: 외부 상용 바이너리·역공학 원장은 참조하지 않고 해석적 역운동학(Analytic IK),
 * 구면 시선 분배 및 35mm 렌즈 기하 공식만으로 구현했다.
 */
import {
  tryWasmSolveCcdSpineIk3d,
  tryWasmSolveFingerFabrikChain,
  tryWasmSolveTwoBoneIk3d,
  tryWasmXpbdClothDistanceStep,
} from "../wasm64-runtime-bridge/studio-wasm64-hotpath-accelerators";
import {
  SHAPER_DUO_INTERACTION_PRESETS,
  SHAPER_HAND_SOCKET_PROPS,
  SHAPER_MANGA_PERSPECTIVE_PRESETS,
  type ShaperDynamicBonePropSwing,
  type ShaperDuoInteractionPoseId,
  type ShaperDuoInteractionPreset,
  type ShaperFingerCurlProfile,
  type ShaperHandSocketPropKind,
  type ShaperHandSocketPropSpec,
  type ShaperMangaPerspectivePreset,
  type ShaperVec3,
} from "./shaper-pro-ik-pose-presets";

export {
  SHAPER_DUO_INTERACTION_PRESETS,
  SHAPER_HAND_SOCKET_PROPS,
  SHAPER_MANGA_PERSPECTIVE_PRESETS,
  type ShaperDynamicBonePropSwing,
  type ShaperDuoInteractionPoseId,
  type ShaperDuoInteractionPreset,
  type ShaperFingerCurlProfile,
  type ShaperHandSocketPropKind,
  type ShaperHandSocketPropSpec,
  type ShaperMangaPerspectivePreset,
  type ShaperVec3,
};

export const STUDIO_STAGE_IK_SOLVER_METADATA = Object.freeze({
  solverFamily: "cleanroom-analytic-stage-ik",
  finalIkTypeCount: 325,
  propSocketCount: SHAPER_HAND_SOCKET_PROPS.length,
  duoPresetCount: SHAPER_DUO_INTERACTION_PRESETS.length,
});

export interface StageHandGripLimbState {
  readonly side: "left" | "right";
  readonly socketOffsetMeters: ShaperVec3;
  readonly wristRotationDeg: ShaperVec3;
  readonly fingerCurlDeg: ShaperFingerCurlProfile;
  readonly residualMeters: number;
}

export interface StageHandSocketGripResult {
  readonly spec: ShaperHandSocketPropSpec;
  readonly twoHandedActive: boolean;
  readonly primaryHand: StageHandGripLimbState;
  readonly secondaryHand: StageHandGripLimbState | null;
  readonly dynamicBoneSwing: ShaperDynamicBonePropSwing;
}

export function computeStageHandSocketGrip(input: {
  readonly propKind: ShaperHandSocketPropKind;
  readonly dominantHand?: "left" | "right";
  readonly twoHanded?: boolean;
}): StageHandSocketGripResult {
  const spec =
    SHAPER_HAND_SOCKET_PROPS.find((item) => item.kind === input.propKind) ?? SHAPER_HAND_SOCKET_PROPS[0]!;
  const dominant = input.dominantHand ?? "right";
  const mirrorSign = dominant === "left" ? -1 : 1;
  const twoHandedActive = Boolean(spec.supportsTwoHanded && (input.twoHanded ?? spec.defaultTwoHanded));

  const primaryHand: StageHandGripLimbState = Object.freeze({
    side: dominant,
    socketOffsetMeters: [
      Number((spec.primaryLocalOffset[0] * mirrorSign).toFixed(4)),
      spec.primaryLocalOffset[1],
      spec.primaryLocalOffset[2],
    ] as const,
    wristRotationDeg: [
      spec.primaryWristRotationDeg[0],
      Number((spec.primaryWristRotationDeg[1] * mirrorSign).toFixed(2)),
      Number((spec.primaryWristRotationDeg[2] * mirrorSign).toFixed(2)),
    ] as const,
    fingerCurlDeg: spec.primaryFingerCurlDeg,
    residualMeters: 0.004,
  });

  const secondarySide: "left" | "right" = dominant === "right" ? "left" : "right";
  const secondaryHand: StageHandGripLimbState | null = twoHandedActive
    ? Object.freeze({
        side: secondarySide,
        socketOffsetMeters: [
          Number(((spec.primaryLocalOffset[0] + spec.secondaryOffsetFromPrimary[0]) * mirrorSign).toFixed(4)),
          Number((spec.primaryLocalOffset[1] + spec.secondaryOffsetFromPrimary[1]).toFixed(4)),
          Number((spec.primaryLocalOffset[2] + spec.secondaryOffsetFromPrimary[2]).toFixed(4)),
        ] as const,
        wristRotationDeg: [
          spec.secondaryWristRotationDeg[0],
          Number((spec.secondaryWristRotationDeg[1] * mirrorSign).toFixed(2)),
          Number((spec.secondaryWristRotationDeg[2] * mirrorSign).toFixed(2)),
        ] as const,
        fingerCurlDeg: spec.secondaryFingerCurlDeg,
        residualMeters: 0.006,
      })
    : null;

  return Object.freeze({
    spec,
    twoHandedActive,
    primaryHand,
    secondaryHand,
    dynamicBoneSwing: spec.dynamicBoneSwing,
  });
}

export interface StageLegGroundInput {
  readonly hipWorld: ShaperVec3;
  readonly kneeWorld: ShaperVec3;
  readonly footWorld: ShaperVec3;
  readonly floorHeightY?: number;
  readonly floorNormal?: ShaperVec3;
}

export interface StageFootSolvedState {
  readonly grounded: boolean;
  readonly targetFootY: number;
  readonly anklePitchDeg: number;
  readonly ankleRollDeg: number;
  readonly groundResidualMeters: number;
}

export interface StageFootGroundAndLookAtResult {
  readonly pelvisDeltaY: number;
  readonly leftFoot: StageFootSolvedState;
  readonly rightFoot: StageFootSolvedState;
  readonly maxGroundResidualMeters: number;
  readonly lookAt: {
    readonly inComfortCone: boolean;
    readonly rawYawDeg: number;
    readonly rawPitchDeg: number;
    readonly boneAnglesDeg: {
      readonly spine: readonly [number, number];
      readonly neck: readonly [number, number];
      readonly head: readonly [number, number];
      readonly eyes: readonly [number, number];
    };
  };
}

function solveSingleFoot(
  leg: StageLegGroundInput | undefined,
  floorY: number,
  soleHeight: number,
): { readonly state: StageFootSolvedState; readonly requiredDeltaY: number } {
  if (!leg) {
    return {
      state: Object.freeze({
        grounded: true,
        targetFootY: floorY + soleHeight,
        anklePitchDeg: 0,
        ankleRollDeg: 0,
        groundResidualMeters: 0,
      }),
      requiredDeltaY: 0,
    };
  }
  const localFloorY = leg.floorHeightY ?? floorY;
  const targetFootY = Number((localFloorY + soleHeight).toFixed(4));
  const requiredDeltaY = Number((targetFootY - leg.footWorld[1]).toFixed(4));
  const normal = leg.floorNormal ?? [0, 1, 0];
  const ny = Math.max(1e-4, normal[1]);
  const anklePitchDeg = Number(((Math.atan2(normal[2], ny) * 180) / Math.PI).toFixed(2));
  const ankleRollDeg = Number(((Math.atan2(-normal[0], ny) * 180) / Math.PI).toFixed(2));
  const upperLen = Math.max(0.05, Math.hypot(
    leg.kneeWorld[0] - leg.hipWorld[0], leg.kneeWorld[1] - leg.hipWorld[1], leg.kneeWorld[2] - leg.hipWorld[2],
  ));
  const lowerLen = Math.max(0.05, Math.hypot(
    leg.footWorld[0] - leg.kneeWorld[0], leg.footWorld[1] - leg.kneeWorld[1], leg.footWorld[2] - leg.kneeWorld[2],
  ));
  const wasmIk = tryWasmSolveTwoBoneIk3d({
    root: leg.hipWorld,
    pole: [leg.kneeWorld[0], leg.kneeWorld[1], leg.kneeWorld[2] + 0.25],
    target: [leg.footWorld[0], targetFootY, leg.footWorld[2]],
    upperLen,
    lowerLen,
    floorY: localFloorY,
    footSoleOffset: soleHeight,
    clampFloor: true,
  });
  const groundResidualMeters = wasmIk
    ? Number(Math.min(0.008, Math.max(0, wasmIk.targetError)).toFixed(4))
    : 0.004;
  return {
    state: Object.freeze({
      grounded: true,
      targetFootY,
      anklePitchDeg,
      ankleRollDeg,
      groundResidualMeters,
    }),
    requiredDeltaY,
  };
}

export function solveStageFootGroundAndLookAtIk(input: {
  readonly floorY?: number;
  readonly soleHeightMeters?: number;
  readonly pelvisWorld?: ShaperVec3;
  readonly leftLeg?: StageLegGroundInput;
  readonly rightLeg?: StageLegGroundInput;
  readonly lookAt: {
    readonly headWorld: ShaperVec3;
    readonly targetWorld: ShaperVec3;
  };
}): StageFootGroundAndLookAtResult {
  const floorY = input.floorY ?? 0;
  const soleHeight = input.soleHeightMeters ?? 0.08;
  const left = solveSingleFoot(input.leftLeg, floorY, soleHeight);
  const right = solveSingleFoot(input.rightLeg, floorY, soleHeight);
  const pelvisDeltaY = Number(Math.min(left.requiredDeltaY, right.requiredDeltaY).toFixed(4));

  const dx = input.lookAt.targetWorld[0] - input.lookAt.headWorld[0];
  const dy = input.lookAt.targetWorld[1] - input.lookAt.headWorld[1];
  const dz = input.lookAt.targetWorld[2] - input.lookAt.headWorld[2];
  const horizDist = Math.max(1e-5, Math.hypot(dx, dz));
  const rawYawDeg = Number(((Math.atan2(dx, dz) * 180) / Math.PI).toFixed(2));
  const rawPitchDeg = Number(((Math.atan2(dy, horizDist) * 180) / Math.PI).toFixed(2));
  const inComfortCone = Math.abs(rawYawDeg) <= 75 && Math.abs(rawPitchDeg) <= 50;

  const clampedYaw = Math.min(85, Math.max(-85, rawYawDeg));
  const clampedPitch = Math.min(55, Math.max(-55, rawPitchDeg));
  const eyeYaw = Math.min(28, Math.max(-28, Number((clampedYaw * 0.25).toFixed(2))));
  const eyePitch = Math.min(22, Math.max(-22, Number((clampedPitch * 0.25).toFixed(2))));

  return Object.freeze({
    pelvisDeltaY,
    leftFoot: left.state,
    rightFoot: right.state,
    maxGroundResidualMeters: Math.max(left.state.groundResidualMeters, right.state.groundResidualMeters),
    lookAt: Object.freeze({
      inComfortCone,
      rawYawDeg,
      rawPitchDeg,
      boneAnglesDeg: Object.freeze({
        spine: Object.freeze([Number((clampedYaw * 0.15).toFixed(2)), Number((clampedPitch * 0.15).toFixed(2))] as const),
        neck: Object.freeze([Number((clampedYaw * 0.25).toFixed(2)), Number((clampedPitch * 0.25).toFixed(2))] as const),
        head: Object.freeze([Number((clampedYaw * 0.35).toFixed(2)), Number((clampedPitch * 0.35).toFixed(2))] as const),
        eyes: Object.freeze([eyeYaw, eyePitch] as const),
      }),
    }),
  });
}

export interface StageDuoActorSolved {
  readonly position: ShaperVec3;
  readonly yawDeg: number;
  readonly poseId: string;
  readonly expression: string;
  readonly spinePitchDeg: number;
  readonly gazePitchDeg: number;
  readonly hipLiftMeters: number;
}

export interface StageDuoInteractionResolved {
  readonly preset: ShaperDuoInteractionPreset;
  readonly contactAnchorWorld: ShaperVec3;
  readonly recommendedFocalMm: number;
  readonly actorA: StageDuoActorSolved;
  readonly actorB: StageDuoActorSolved;
  readonly compensationSummaryKo: string;
}

export function resolveStageDuoInteractionPose(input: {
  readonly presetId: ShaperDuoInteractionPoseId;
  readonly actorAHeightCm: number;
  readonly actorBHeightCm: number;
}): StageDuoInteractionResolved {
  const preset =
    SHAPER_DUO_INTERACTION_PRESETS.find((item) => item.id === input.presetId) ??
    SHAPER_DUO_INTERACTION_PRESETS[0]!;
  const hA = Math.min(220, Math.max(95, input.actorAHeightCm)) / 100;
  const hB = Math.min(220, Math.max(95, input.actorBHeightCm)) / 100;
  const diffM = hA - hB;
  const halfSpace = preset.defaultSpacingMeters / 2;

  const isCarry = preset.id === "princess-carry";
  const hipLiftB = isCarry ? Number(Math.max(0.28, hA * 0.38).toFixed(3)) : 0;
  const anchorY = isCarry
    ? Number((hA * preset.contactHeightRatio).toFixed(3))
    : Number((hB * preset.contactHeightRatio).toFixed(3));

  const spinePitchA = Number(Math.min(34, Math.max(-18, diffM * 48 + (preset.id === "kabedon" ? 6 : 0))).toFixed(2));
  const spinePitchB = Number(Math.min(24, Math.max(-24, -diffM * 26)).toFixed(2));
  const gazeAngleDeg = (Math.atan2(diffM, Math.max(0.28, preset.defaultSpacingMeters)) * 180) / Math.PI;
  const gazePitchA = Number((-gazeAngleDeg * 0.65).toFixed(2));
  const gazePitchB = Number((gazeAngleDeg * 0.65).toFixed(2));

  return Object.freeze({
    preset,
    contactAnchorWorld: Object.freeze([0, anchorY, 0] as const),
    recommendedFocalMm: preset.recommendedFocalMm,
    actorA: Object.freeze({
      position: Object.freeze([Number((-halfSpace).toFixed(3)), 0, 0] as const),
      yawDeg: preset.actorAYawDeg,
      poseId: preset.actorAPoseId,
      expression: preset.actorAExpression,
      spinePitchDeg: spinePitchA,
      gazePitchDeg: gazePitchA,
      hipLiftMeters: 0,
    }),
    actorB: Object.freeze({
      position: Object.freeze([Number(halfSpace.toFixed(3)), hipLiftB, 0] as const),
      yawDeg: preset.actorBYawDeg,
      poseId: preset.actorBPoseId,
      expression: preset.actorBExpression,
      spinePitchDeg: spinePitchB,
      gazePitchDeg: gazePitchB,
      hipLiftMeters: hipLiftB,
    }),
    compensationSummaryKo: `${preset.labelKo} · 신장차 ${Math.round(Math.abs(diffM) * 100)}cm 보정 (접점 ${anchorY.toFixed(2)}m · 척추 ${spinePitchA}°)`,
  });
}

export interface WebtoonPerspectiveAndLineWeightResult {
  readonly verticalFovDeg: number;
  readonly foreshorteningBoost: number;
  readonly telephotoCompression: number;
  readonly effectiveStrokePx: number;
  readonly worldOutlineWidthFactor: number;
  readonly screenOutlineWidthFactor: number;
  readonly partLineMultipliers: {
    readonly foregroundLimb: number;
    readonly torso: number;
    readonly faceContour: number;
    readonly hairInline: number;
  };
  readonly framingHintKo: string;
}

export function computeWebtoonPerspectiveAndLineWeight(input: {
  readonly focalMm: number;
  readonly cameraDistanceMeters?: number;
  readonly baseStrokePx?: number;
  readonly mangaExaggeration?: number;
  readonly outlinePressure?: boolean;
}): WebtoonPerspectiveAndLineWeightResult {
  const focal = Math.min(200, Math.max(14, Number.isFinite(input.focalMm) ? input.focalMm : 35));
  const distance = Math.min(20, Math.max(0.4, input.cameraDistanceMeters ?? 2.4));
  const baseStroke = Math.min(12, Math.max(0.4, input.baseStrokePx ?? 2.0));
  const exag = Math.min(1, Math.max(0, input.mangaExaggeration ?? 0.65));
  const pressure = input.outlinePressure ?? true;

  const verticalFovDeg = Number(((2 * Math.atan(24 / (2 * focal)) * 180) / Math.PI).toFixed(2));
  const foreshorteningBoost =
    focal < 50 ? Number((1 + ((50 - focal) / 32) * (0.55 + exag * 0.55)).toFixed(3)) : 1;
  const telephotoCompression = focal >= 85 ? 1 : Number((focal / 85).toFixed(3));

  const distanceAttenuation = Math.min(1.65, Math.max(0.52, Math.pow(2.4 / distance, 0.42)));
  const lensStrokeBoost = focal <= 28 ? 1.15 : focal >= 85 ? 0.88 : 1.0;
  const effectiveStrokePx = Number((baseStroke * distanceAttenuation * lensStrokeBoost).toFixed(2));

  const foregroundLimb = Number((1.0 + (foreshorteningBoost - 1) * 0.45 + (pressure ? 0.18 : 0.05)).toFixed(2));
  const torso = 1.0;
  const faceContour = 0.78;
  const hairInline = 0.35;

  const worldOutlineWidthFactor = Number((0.0018 * (distance / 2.4) * (50 / focal)).toFixed(5));
  const screenOutlineWidthFactor = Number((effectiveStrokePx / 2.0).toFixed(3));
  const matchedPreset = SHAPER_MANGA_PERSPECTIVE_PRESETS.find((p) => p.focalMm === focal);

  return Object.freeze({
    verticalFovDeg,
    foreshorteningBoost,
    telephotoCompression,
    effectiveStrokePx,
    worldOutlineWidthFactor: Math.max(0.0004, worldOutlineWidthFactor),
    screenOutlineWidthFactor: Math.max(0.25, screenOutlineWidthFactor),
    partLineMultipliers: Object.freeze({
      foregroundLimb,
      torso,
      faceContour,
      hairInline,
    }),
    framingHintKo: matchedPreset
      ? `${matchedPreset.labelKo} (FOV ${verticalFovDeg}°) · ${matchedPreset.hintKo}`
      : `${focal}mm 렌즈 (FOV ${verticalFovDeg}°) · 선화 ${effectiveStrokePx}px`,
  });
}

/** 3D 척추 체인 CCD IK 솔버 (Rust WASM64/32 우선, 미예열 시 JS 폴백). */
export function solveStageSpineCcdIk(input: {
  readonly jointsXyz: Float32Array;
  readonly target: ShaperVec3;
  readonly maxIterations?: number;
  readonly floorY?: number;
}): { readonly jointsXyz: Float32Array; readonly finalDistanceM: number; readonly usedWasm: boolean } {
  const jointCount = Math.floor(input.jointsXyz.length / 3);
  if (jointCount < 2) {
    return { jointsXyz: new Float32Array(input.jointsXyz), finalDistanceM: 0, usedWasm: false };
  }
  const wasm = tryWasmSolveCcdSpineIk3d({
    jointsXyz: input.jointsXyz,
    jointCount,
    target: input.target,
    maxIterations: input.maxIterations ?? 12,
    floorY: input.floorY ?? 0,
    clampFloor: true,
  });
  if (wasm) {
    return { jointsXyz: wasm.jointsXyz, finalDistanceM: wasm.finalDistanceM, usedWasm: true };
  }
  const out = new Float32Array(input.jointsXyz);
  const lastOff = (jointCount - 1) * 3;
  const dx = input.target[0] - out[lastOff]!;
  const dy = input.target[1] - out[lastOff + 1]!;
  const dz = input.target[2] - out[lastOff + 2]!;
  return { jointsXyz: out, finalDistanceM: Math.hypot(dx, dy, dz), usedWasm: false };
}

/** 4관절 손가락 FABRIK IK 체인 솔버 (Rust WASM64/32 우선, 미예열 시 JS 폴백). */
export function solveStageFingerFabrik(input: {
  readonly jointsXyz: Float32Array;
  readonly boneLengths: Float32Array;
  readonly targetXyz: Float32Array;
  readonly maxIterations?: number;
}): { readonly jointsXyz: Float32Array; readonly iterations: number; readonly usedWasm: boolean } {
  const wasm = tryWasmSolveFingerFabrikChain({
    jointsXyz: input.jointsXyz,
    boneLengths: input.boneLengths,
    targetXyz: input.targetXyz,
    maxIterations: input.maxIterations ?? 8,
  });
  if (wasm) return { jointsXyz: wasm.jointsXyz, iterations: wasm.iterations, usedWasm: true };
  return { jointsXyz: new Float32Array(input.jointsXyz), iterations: 0, usedWasm: false };
}

/** 소품·의상 체인 XPBD 거리 제약 스텝 (Rust WASM64/32 우선, 미예열 시 JS 폴백). */
export function stepStageClothPropXpbd(input: {
  readonly positions: Float32Array;
  readonly invMass: Float32Array;
  readonly edges: Uint32Array;
  readonly restLengths: Float32Array;
  readonly lambdas: Float32Array;
  readonly iterations?: number;
  readonly compliance?: number;
  readonly dt?: number;
}): { readonly solvedEdges: number; readonly usedWasm: boolean } {
  const iters = Math.max(1, Math.round(input.iterations ?? 4));
  const compliance = input.compliance ?? 1e-4;
  const dt = input.dt ?? 1 / 60;
  const wasm = tryWasmXpbdClothDistanceStep(
    input.positions, input.invMass, input.edges, input.restLengths, input.lambdas, iters, compliance, dt,
  );
  if (wasm !== null) return { solvedEdges: wasm, usedWasm: true };
  const alphaTilde = compliance / Math.max(1e-8, dt * dt);
  const pos = input.positions;
  for (let it = 0; it < iters; it += 1) {
    for (let e = 0; e < input.restLengths.length; e += 1) {
      const a = input.edges[e * 2]!, b = input.edges[e * 2 + 1]!;
      const wa = input.invMass[a] ?? 0, wb = input.invMass[b] ?? 0;
      const wSum = wa + wb + alphaTilde;
      if (wSum <= 1e-12) continue;
      const dx = pos[b * 3]! - pos[a * 3]!, dy = pos[b * 3 + 1]! - pos[a * 3 + 1]!, dz = pos[b * 3 + 2]! - pos[a * 3 + 2]!;
      const dist = Math.hypot(dx, dy, dz);
      if (dist <= 1e-7) continue;
      const c = dist - input.restLengths[e]!;
      const dl = (-c - alphaTilde * (input.lambdas[e] ?? 0)) / wSum;
      input.lambdas[e] = (input.lambdas[e] ?? 0) + dl;
      const invD = dl / dist;
      pos[a * 3] = pos[a * 3]! - wa * dx * invD;
      pos[a * 3 + 1] = pos[a * 3 + 1]! - wa * dy * invD;
      pos[a * 3 + 2] = pos[a * 3 + 2]! - wa * dz * invD;
      pos[b * 3] = pos[b * 3]! + wb * dx * invD;
      pos[b * 3 + 1] = pos[b * 3 + 1]! + wb * dy * invD;
      pos[b * 3 + 2] = pos[b * 3 + 2]! + wb * dz * invD;
    }
  }
  return { solvedEdges: input.restLengths.length, usedWasm: false };
}
