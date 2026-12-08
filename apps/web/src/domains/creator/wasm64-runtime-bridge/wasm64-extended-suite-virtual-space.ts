/**
 * Virtual Studio 2D/3D 물리·공간 음향·NPC 조향·다중 캐릭터 3D 배치·IK WASM64 어댑터.
 */
import {
  assertFfiOk,
  type ExtendedSuiteArenaManager,
  type RawExtendedSuiteExports,
} from "./wasm64-extended-suite-arena";

export const WASM_OFFICE2D_BODY_STRIDE = 11 as const;
export const WASM_OFFICE2D_WALL_STRIDE = 5 as const;
export const WASM_AUDIO_WALL_STRIDE = 5 as const;
export const WASM_AUDIO_PEER_IN_STRIDE = 3 as const;
export const WASM_AUDIO_PEER_OUT_STRIDE = 7 as const;
export const WASM_NPC_STEER_STRIDE = 8 as const;
export const WASM_STAGE_ACTOR_3D_STRIDE = 8 as const;
export const WASM_STAGE_PROP_3D_STRIDE = 8 as const;

export interface WasmOffice2dPhysicsInput {
  readonly bodiesSoa: Float32Array;
  readonly bodyCount: number;
  readonly wallsSoa: Float32Array;
  readonly wallCount: number;
  readonly worldWidth: number;
  readonly worldHeight: number;
  readonly dtSec: number;
  readonly moveX: number;
  readonly moveY: number;
  readonly sprint: boolean;
}

export interface WasmOffice2dPhysicsResult {
  readonly bodiesSoa: Float32Array;
  readonly substeps: number;
  readonly avatarMovedDistancePx: number;
  readonly collidedWallFlags: Uint32Array;
  readonly pushedPropFlags: Uint32Array;
}

export interface WasmSpatialAudioEvalInput {
  readonly peersInSoa: Float32Array;
  readonly peerCount: number;
  readonly wallsSoa: Float32Array;
  readonly wallCount: number;
  readonly listenerX: number;
  readonly listenerY: number;
  readonly listenerRoomIdx: number;
  readonly talkRadiusPx: number;
  readonly maxHearRadiusPx: number;
  readonly cellSizePx: number;
}

export interface WasmSpatialAudioEvalResult {
  readonly nearbyCount: number;
  readonly peerAudioOutSoa: Float32Array;
}

export interface WasmNpcCrowdSteerInput {
  readonly npcsSoa: Float32Array;
  readonly npcCount: number;
  readonly obstaclesSoa: Float32Array;
  readonly obstacleCount: number;
  readonly dtSec: number;
  readonly maxSpeed: number;
  readonly accel: number;
  readonly damping: number;
  readonly arrivalRadius: number;
  readonly separationRadius: number;
  readonly separationWeight: number;
  readonly obstacleAvoidWeight: number;
  readonly worldHalfX: number;
  readonly worldHalfZ: number;
}

export interface WasmNpcCrowdSteerResult {
  readonly npcsSoa: Float32Array;
  readonly activeMovingCount: number;
}

export interface WasmMultiActorStageAabbInput {
  readonly actorsSoa: Float32Array;
  readonly actorCount: number;
  readonly propsSoa: Float32Array;
  readonly propCount: number;
  readonly snapGround?: boolean;
  readonly maxIterations?: number;
}

export interface WasmMultiActorStageAabbResult {
  readonly actorsSoa: Float32Array;
  readonly propsSoa: Float32Array;
  readonly iterations: number;
  readonly resolvedPairs: number;
  readonly remainingOverlaps: number;
}

export interface WasmTwoBoneIkInput {
  readonly root: readonly [number, number, number];
  readonly pole: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly upperLen: number;
  readonly lowerLen: number;
  readonly softExtensionRatio?: number;
  readonly minBendAngleRad?: number;
  readonly floorY?: number;
  readonly footSoleOffset?: number;
  readonly clampFloor?: boolean;
}

export interface WasmTwoBoneIkResult {
  readonly mid: readonly [number, number, number];
  readonly end: readonly [number, number, number];
  readonly clampedTarget: readonly [number, number, number];
  readonly bendAngleRad: number;
  readonly targetError: number;
  readonly statusBits: number;
}

export interface WasmCcdSpineIkInput {
  readonly jointsXyz: Float32Array;
  readonly jointCount: number;
  readonly target: readonly [number, number, number];
  readonly maxIterations?: number;
  readonly clampFloor?: boolean;
  readonly tolerance?: number;
  readonly maxStepAngleRad?: number;
  readonly damping?: number;
  readonly maxJointBendRad?: number;
  readonly floorY?: number;
  readonly floorClearance?: number;
}

export interface WasmCcdSpineIkResult {
  readonly jointsXyz: Float32Array;
  readonly finalDistanceM: number;
  readonly statusCode: number;
}

export interface WasmBatchBoneTransformObbInput {
  readonly transformsTrsSoa: Float32Array;
  readonly halfExtentsSoa: Float32Array;
  readonly count: number;
  readonly snapGround?: boolean;
  readonly useSlabArena?: boolean;
}

export interface WasmBatchBoneTransformObbResult {
  readonly transformsTrsSoa: Float32Array;
  readonly matrices4x4: Float32Array;
  readonly overlapFlags: Uint32Array;
  readonly overlappingCount: number;
}

export interface WasmInterpolateStrokePathResult {
  readonly pointsXy: Float32Array;
  readonly writtenPoints: number;
}

export interface ExtendedVirtualSpaceOps {
  readonly allocSlab: (byteLen: number, align?: number) => number;
  readonly resetSlabArena: () => number;
  readonly slabArenaUsedBytes: () => number;
  readonly stepOffice2dPhysicsSoa: (input: WasmOffice2dPhysicsInput) => WasmOffice2dPhysicsResult;
  readonly evalSpatialAudioOcclusion2d: (input: WasmSpatialAudioEvalInput) => WasmSpatialAudioEvalResult;
  readonly stepNpcCrowdSteering: (input: WasmNpcCrowdSteerInput) => WasmNpcCrowdSteerResult;
  readonly solveMultiActorStageAabb3d: (input: WasmMultiActorStageAabbInput) => WasmMultiActorStageAabbResult;
  readonly solveTwoBoneIk3d: (input: WasmTwoBoneIkInput) => WasmTwoBoneIkResult;
  readonly solveCcdSpineIk3d: (input: WasmCcdSpineIkInput) => WasmCcdSpineIkResult;
  readonly batchBoneTransformObb3d: (input: WasmBatchBoneTransformObbInput) => WasmBatchBoneTransformObbResult;
  readonly interpolateStrokePath2d: (
    ctrlXy: Float32Array,
    pointCount: number,
    subdivPerSeg: number,
  ) => WasmInterpolateStrokePathResult;
  readonly spatialHashHitTest2d: (
    pointsXy: Float32Array,
    pointCount: number,
    queryX: number,
    queryY: number,
    radius: number,
    cellSize: number,
    maxOut?: number,
  ) => Uint32Array;
}

export function createExtendedVirtualSpaceOps(
  e: RawExtendedSuiteExports,
  manager: ExtendedSuiteArenaManager,
): ExtendedVirtualSpaceOps {
  const { assertActive, withArena } = manager;

  const stepOffice2dPhysicsSoa = (input: WasmOffice2dPhysicsInput): WasmOffice2dPhysicsResult =>
    withArena((arena) => {
      const bodyCount = Math.max(1, input.bodyCount);
      const wallCount = Math.max(0, input.wallCount);
      const propCount = Math.max(0, bodyCount - 1);
      const bodiesPtr = arena.copyF32(input.bodiesSoa);
      const wallsPtr = wallCount > 0 ? arena.copyF32(input.wallsSoa) : 0;
      const paramsPtr = arena.copyF32([
        input.worldWidth,
        input.worldHeight,
        input.dtSec,
        input.moveX,
        input.moveY,
        input.sprint ? 1 : 0,
      ]);
      const wallFlagsPtr = wallCount > 0 ? arena.zeroU32(wallCount) : 0;
      const propFlagsPtr = propCount > 0 ? arena.zeroU32(propCount) : 0;
      const statsPtr = arena.zeroF32(4);

      const rc = e.wasm_step_office2d_physics_soa(
        bodiesPtr,
        bodyCount,
        wallsPtr,
        wallCount,
        paramsPtr,
        6,
        wallFlagsPtr,
        wallCount,
        propFlagsPtr,
        propCount,
        statsPtr,
        4,
      );
      assertFfiOk(rc, "wasm_step_office2d_physics_soa");

      const stats = arena.readF32(statsPtr, 4);
      return {
        bodiesSoa: arena.readF32(bodiesPtr, bodyCount * WASM_OFFICE2D_BODY_STRIDE),
        substeps: Math.round(stats[0] ?? 0),
        avatarMovedDistancePx: stats[1] ?? 0,
        collidedWallFlags: wallCount > 0 ? arena.readU32(wallFlagsPtr, wallCount) : new Uint32Array(0),
        pushedPropFlags: propCount > 0 ? arena.readU32(propFlagsPtr, propCount) : new Uint32Array(0),
      };
    });

  const evalSpatialAudioOcclusion2d = (input: WasmSpatialAudioEvalInput): WasmSpatialAudioEvalResult =>
    withArena((arena) => {
      const peerCount = Math.max(0, input.peerCount);
      const wallCount = Math.max(0, input.wallCount);
      if (peerCount === 0) {
        return { nearbyCount: 0, peerAudioOutSoa: new Float32Array(0) };
      }
      const peersPtr = arena.copyF32(input.peersInSoa);
      const wallsPtr = wallCount > 0 ? arena.copyF32(input.wallsSoa) : 0;
      const paramsPtr = arena.copyF32([
        input.listenerX,
        input.listenerY,
        input.listenerRoomIdx,
        input.talkRadiusPx,
        input.maxHearRadiusPx,
        input.cellSizePx,
      ]);
      const outLen = peerCount * WASM_AUDIO_PEER_OUT_STRIDE;
      const outPtr = arena.zeroF32(outLen);

      const nearbyCount = assertFfiOk(
        e.wasm_eval_spatial_audio_occlusion_2d(
          peersPtr,
          peerCount,
          wallsPtr,
          wallCount,
          paramsPtr,
          6,
          outPtr,
          outLen,
        ),
        "wasm_eval_spatial_audio_occlusion_2d",
      );

      return {
        nearbyCount,
        peerAudioOutSoa: arena.readF32(outPtr, outLen),
      };
    });

  const stepNpcCrowdSteering = (input: WasmNpcCrowdSteerInput): WasmNpcCrowdSteerResult =>
    withArena((arena) => {
      const npcCount = Math.max(0, input.npcCount);
      if (npcCount === 0) {
        return { npcsSoa: new Float32Array(0), activeMovingCount: 0 };
      }
      const obstacleCount = Math.max(0, input.obstacleCount);
      const npcsPtr = arena.copyF32(input.npcsSoa);
      const obsPtr = obstacleCount > 0 ? arena.copyF32(input.obstaclesSoa) : 0;
      const paramsPtr = arena.copyF32([
        input.dtSec,
        input.maxSpeed,
        input.accel,
        input.damping,
        input.arrivalRadius,
        input.separationRadius,
        input.separationWeight,
        input.obstacleAvoidWeight,
        input.worldHalfX,
        input.worldHalfZ,
      ]);

      const activeMovingCount = assertFfiOk(
        e.wasm_step_virtual_space_npc_steering(npcsPtr, npcCount, obsPtr, obstacleCount, paramsPtr, 10),
        "wasm_step_virtual_space_npc_steering",
      );

      return {
        npcsSoa: arena.readF32(npcsPtr, npcCount * WASM_NPC_STEER_STRIDE),
        activeMovingCount,
      };
    });

  const solveMultiActorStageAabb3d = (
    input: WasmMultiActorStageAabbInput,
  ): WasmMultiActorStageAabbResult =>
    withArena((arena) => {
      const actorCount = Math.max(0, input.actorCount);
      const propCount = Math.max(0, input.propCount);
      const actorsPtr = actorCount > 0 ? arena.copyF32(input.actorsSoa) : 0;
      const propsPtr = propCount > 0 ? arena.copyF32(input.propsSoa) : 0;
      const statsPtr = arena.zeroU32(3);

      assertFfiOk(
        e.wasm_solve_multi_actor_stage_aabb_3d(
          actorsPtr,
          actorCount,
          propsPtr,
          propCount,
          input.snapGround ? 1 : 0,
          input.maxIterations ?? 24,
          statsPtr,
          3,
        ),
        "wasm_solve_multi_actor_stage_aabb_3d",
      );

      const stats = arena.readU32(statsPtr, 3);
      return {
        actorsSoa: actorCount > 0 ? arena.readF32(actorsPtr, actorCount * WASM_STAGE_ACTOR_3D_STRIDE) : new Float32Array(0),
        propsSoa: propCount > 0 ? arena.readF32(propsPtr, propCount * WASM_STAGE_PROP_3D_STRIDE) : new Float32Array(0),
        iterations: stats[0] ?? 0,
        resolvedPairs: stats[1] ?? 0,
        remainingOverlaps: stats[2] ?? 0,
      };
    });

  const solveTwoBoneIk3d = (input: WasmTwoBoneIkInput): WasmTwoBoneIkResult =>
    withArena((arena) => {
      assertActive();
      const paramsPtr = arena.copyF32([
        input.root[0],
        input.root[1],
        input.root[2],
        input.pole[0],
        input.pole[1],
        input.pole[2],
        input.target[0],
        input.target[1],
        input.target[2],
        input.upperLen,
        input.lowerLen,
        input.softExtensionRatio ?? 0.995,
        input.minBendAngleRad ?? 0.05,
        input.floorY ?? 0,
        input.footSoleOffset ?? 0,
      ]);
      const outPtr = arena.zeroF32(12);
      assertFfiOk(
        e.wasm_solve_two_bone_ik_3d(paramsPtr, input.clampFloor ? 1 : 0, outPtr),
        "wasm_solve_two_bone_ik_3d",
      );
      const out = arena.readF32(outPtr, 12);
      return {
        mid: [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0],
        end: [out[3] ?? 0, out[4] ?? 0, out[5] ?? 0],
        clampedTarget: [out[6] ?? 0, out[7] ?? 0, out[8] ?? 0],
        bendAngleRad: out[9] ?? 0,
        targetError: out[10] ?? 0,
        statusBits: Math.round(out[11] ?? 0),
      };
    });

  const solveCcdSpineIk3d = (input: WasmCcdSpineIkInput): WasmCcdSpineIkResult =>
    withArena((arena) => {
      const jointCount = Math.max(2, input.jointCount);
      const jointsPtr = arena.copyF32(input.jointsXyz);
      const targetPtr = arena.copyF32([input.target[0], input.target[1], input.target[2]]);
      const paramsPtr = arena.copyF32([
        input.tolerance ?? 0.002,
        input.maxStepAngleRad ?? 0.35,
        input.damping ?? 0.85,
        input.maxJointBendRad ?? 0.75,
        input.floorY ?? 0,
        input.floorClearance ?? 0.02,
      ]);
      const rc = assertFfiOk(
        e.wasm_solve_ccd_spine_ik_3d(
          jointsPtr,
          jointCount,
          targetPtr,
          input.maxIterations ?? 12,
          input.clampFloor ? 1 : 0,
          paramsPtr,
        ),
        "wasm_solve_ccd_spine_ik_3d",
      );
      const nextJoints = arena.readF32(jointsPtr, jointCount * 3);
      const tip = (jointCount - 1) * 3;
      const dx = (nextJoints[tip] ?? 0) - input.target[0];
      const dy = (nextJoints[tip + 1] ?? 0) - input.target[1];
      const dz = (nextJoints[tip + 2] ?? 0) - input.target[2];
      return {
        jointsXyz: nextJoints,
        finalDistanceM: Math.hypot(dx, dy, dz),
        statusCode: rc,
      };
    });

  const allocSlab = (byteLen: number, align = 16): number => {
    assertActive();
    return e.wasm_alloc_slab(byteLen >>> 0, align >>> 0);
  };

  const resetSlabArena = (): number => {
    assertActive();
    return e.wasm_reset_slab_arena() >>> 0;
  };

  const slabArenaUsedBytes = (): number => {
    assertActive();
    return e.wasm_slab_arena_used_bytes() >>> 0;
  };

  const batchBoneTransformObb3d = (
    input: WasmBatchBoneTransformObbInput,
  ): WasmBatchBoneTransformObbResult => {
    const count = Math.max(0, Math.floor(input.count));
    if (count === 0) {
      return {
        transformsTrsSoa: new Float32Array(0),
        matrices4x4: new Float32Array(0),
        overlapFlags: new Uint32Array(0),
        overlappingCount: 0,
      };
    }
    const run = (
      allocF32: (src: Float32Array | number) => number,
      allocU32Zero: (len: number) => number,
      readF32: (ptr: number, len: number) => Float32Array,
      readU32: (ptr: number, len: number) => Uint32Array,
    ): WasmBatchBoneTransformObbResult => {
      const trsPtr = allocF32(input.transformsTrsSoa);
      const hePtr = allocF32(input.halfExtentsSoa);
      const matsPtr = allocF32(count * 16);
      const flagsPtr = allocU32Zero(count);
      const overlappingCount = assertFfiOk(
        e.wasm_batch_bone_transform_obb_3d(
          trsPtr,
          hePtr,
          count,
          input.snapGround ? 1 : 0,
          matsPtr,
          flagsPtr,
        ),
        "wasm_batch_bone_transform_obb_3d",
      );
      return {
        transformsTrsSoa: readF32(trsPtr, count * 10),
        matrices4x4: readF32(matsPtr, count * 16),
        overlapFlags: readU32(flagsPtr, count),
        overlappingCount,
      };
    };

    if (input.useSlabArena) {
      assertActive();
      e.wasm_reset_slab_arena();
      try {
        const slabCopyF32 = (src: Float32Array | number): number => {
          const len = typeof src === "number" ? src : src.length;
          const ptr = e.wasm_alloc_slab(len * 4, 16);
          if (ptr <= 0) throw new Error("wasm_alloc_slab overflow");
          if (typeof src !== "number") {
            new Float32Array(e.memory.buffer, ptr, len).set(src);
          } else {
            new Float32Array(e.memory.buffer, ptr, len).fill(0);
          }
          return ptr;
        };
        const slabZeroU32 = (len: number): number => {
          const ptr = e.wasm_alloc_slab(len * 4, 16);
          if (ptr <= 0) throw new Error("wasm_alloc_slab overflow");
          new Uint32Array(e.memory.buffer, ptr, len).fill(0);
          return ptr;
        };
        return run(
          slabCopyF32,
          slabZeroU32,
          (ptr, len) => new Float32Array(e.memory.buffer, ptr, len).slice(),
          (ptr, len) => new Uint32Array(e.memory.buffer, ptr, len).slice(),
        );
      } finally {
        e.wasm_reset_slab_arena();
      }
    }

    return withArena((arena) =>
      run(
        (src) => (typeof src === "number" ? arena.zeroF32(src) : arena.copyF32(src)),
        (len) => arena.zeroU32(len),
        arena.readF32,
        arena.readU32,
      ),
    );
  };

  const interpolateStrokePath2d = (
    ctrlXy: Float32Array,
    pointCount: number,
    subdivPerSeg: number,
  ): WasmInterpolateStrokePathResult =>
    withArena((arena) => {
      assertActive();
      const count = Math.max(0, Math.floor(pointCount));
      const subdiv = Math.max(1, Math.floor(subdivPerSeg));
      const maxPts = count <= 1 ? count : (count - 1) * subdiv + 1;
      const outFloats = maxPts * 2;
      const ctrlPtr = arena.copyF32(ctrlXy);
      const outPtr = arena.zeroF32(outFloats);
      const writtenPoints = assertFfiOk(
        e.wasm_interpolate_stroke_path_2d(ctrlPtr, count, subdiv, outPtr, outFloats),
        "wasm_interpolate_stroke_path_2d",
      );
      return {
        pointsXy: arena.readF32(outPtr, writtenPoints * 2),
        writtenPoints,
      };
    });

  const spatialHashHitTest2d = (
    pointsXy: Float32Array,
    pointCount: number,
    queryX: number,
    queryY: number,
    radius: number,
    cellSize: number,
    maxOut = Math.max(16, pointCount),
  ): Uint32Array =>
    withArena((arena) => {
      assertActive();
      const cap = Math.max(1, Math.floor(maxOut));
      const ptsPtr = arena.copyF32(pointsXy);
      const outPtr = arena.zeroU32(cap);
      const hits = assertFfiOk(
        e.wasm_spatial_hash_hit_test_2d(
          ptsPtr,
          Math.max(0, Math.floor(pointCount)),
          queryX,
          queryY,
          radius,
          cellSize,
          outPtr,
          cap,
        ),
        "wasm_spatial_hash_hit_test_2d",
      );
      return arena.readU32(outPtr, hits);
    });

  return {
    allocSlab,
    resetSlabArena,
    slabArenaUsedBytes,
    stepOffice2dPhysicsSoa,
    evalSpatialAudioOcclusion2d,
    stepNpcCrowdSteering,
    solveMultiActorStageAabb3d,
    solveTwoBoneIk3d,
    solveCcdSpineIk3d,
    batchBoneTransformObb3d,
    interpolateStrokePath2d,
    spatialHashHitTest2d,
  };
}
