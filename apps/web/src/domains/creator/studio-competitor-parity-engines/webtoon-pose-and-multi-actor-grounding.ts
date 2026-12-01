/**
 * 40종 웹툰 연출 포즈 라이브러리 & 다중 배우 바닥 접지·상호작용·시선 솔버.
 *
 * 액션(10) · 로맨스 커플(10) · 일상/학원/카페(10) · 대화/드라마(10) 포즈를 제공하고,
 * 모든 발 이펙터의 Y >= 0 접지, 비의도 몸통 충돌 해소, 배우 간 결정론 시선 벡터를 계산한다.
 */

import type { Vec3 } from "./parametric-strand-hair-and-sculpt";

export type WebtoonPoseCategory =
  | "action"
  | "romance_couple"
  | "daily_school_cafe"
  | "dramatic_dialogue";

export type WebtoonHandPreset =
  | "open_relaxed"
  | "clenched_fist"
  | "pointing"
  | "holding_cup"
  | "gentle_hold"
  | "weapon_grip"
  | "chin_rest"
  | "peace_sign";

export type WebtoonCameraShot =
  | "close_up"
  | "bust_up"
  | "waist_up"
  | "full_body"
  | "low_angle_hero"
  | "over_shoulder";

export type WebtoonPoseBone =
  | "hips"
  | "spine"
  | "chest"
  | "head"
  | "leftUpperArm"
  | "leftForearm"
  | "rightUpperArm"
  | "rightForearm"
  | "leftThigh"
  | "leftShin"
  | "rightThigh"
  | "rightShin";

export interface WebtoonCameraSuggestion {
  readonly shot: WebtoonCameraShot;
  readonly fovDeg: number;
  readonly pitchDeg: number;
  readonly yawDeg: number;
}

export interface WebtoonProceduralPosePreset {
  readonly id: string;
  readonly category: WebtoonPoseCategory;
  readonly labelKo: string;
  readonly pairRole: "lead" | "partner";
  readonly pairedWithPoseId?: string;
  readonly handPreset: WebtoonHandPreset;
  readonly cameraSuggestion: WebtoonCameraSuggestion;
  readonly rootOffsetY: number;
  readonly footFloorClearance: { readonly leftY: number; readonly rightY: number };
  readonly boneRotationsDeg: Readonly<Record<WebtoonPoseBone, Vec3>>;
}

type PoseSeed = readonly [
  id: string,
  category: WebtoonPoseCategory,
  labelKo: string,
  pairRole: "lead" | "partner",
  handPreset: WebtoonHandPreset,
  shot: WebtoonCameraShot,
  fovDeg: number,
  pitchDeg: number,
  yawDeg: number,
  spinePitch: number,
  armReach: number,
  legStride: number,
  pairedWithPoseId?: string,
];

function buildPosePreset(seed: PoseSeed): WebtoonProceduralPosePreset {
  const [
    id,
    category,
    labelKo,
    pairRole,
    handPreset,
    shot,
    fovDeg,
    pitchDeg,
    yawDeg,
    spinePitch,
    armReach,
    legStride,
    pairedWithPoseId,
  ] = seed;
  const sideSign = pairRole === "lead" ? 1 : -1;
  const airborneRight = Math.max(0, (legStride - 45) * 0.008);
  return {
    id,
    category,
    labelKo,
    pairRole,
    ...(pairedWithPoseId ? { pairedWithPoseId } : {}),
    handPreset,
    cameraSuggestion: { shot, fovDeg, pitchDeg, yawDeg },
    rootOffsetY: Math.max(0.68, Math.round((0.94 - Math.abs(legStride) * 0.0025) * 1000) / 1000),
    footFloorClearance: { leftY: 0, rightY: Math.round(airborneRight * 1000) / 1000 },
    boneRotationsDeg: {
      hips: [Math.round(spinePitch * 0.25), sideSign * 8, 0],
      spine: [spinePitch, sideSign * 6, 0],
      chest: [Math.round(spinePitch * 0.6), sideSign * 10, 0],
      head: [Math.round(-spinePitch * 0.4), -sideSign * 12, 0],
      leftUpperArm: [-armReach * 0.6, 12, -24],
      leftForearm: [-Math.max(10, armReach * 0.8), 0, 0],
      rightUpperArm: [-armReach, -14, 22],
      rightForearm: [-Math.max(12, armReach * 0.9), 0, 0],
      leftThigh: [-legStride * 0.55, 0, -4],
      leftShin: [Math.max(0, legStride * 0.65), 0, 0],
      rightThigh: [legStride * 0.45, 0, 4],
      rightShin: [Math.max(0, legStride * 0.8), 0, 0],
    },
  };
}

const POSE_SEEDS: readonly PoseSeed[] = [
  // 1) Action (10)
  ["action-hero-landing", "action", "무릎 꿇기 영웅 착지", "lead", "clenched_fist", "low_angle_hero", 34, 18, -15, 36, 48, 52],
  ["action-high-roundhouse", "action", "도약 돌려차기", "lead", "clenched_fist", "full_body", 38, 12, 22, -16, 55, 78],
  ["action-sword-draw", "action", "발도 직전 자세", "lead", "weapon_grip", "waist_up", 42, 6, -28, 22, 62, 34],
  ["action-guard-block", "action", "교차 팔 방어", "partner", "clenched_fist", "bust_up", 45, 4, 16, -12, 82, 26, "action-straight-punch"],
  ["action-straight-punch", "action", "전력 정권 지르기", "lead", "clenched_fist", "low_angle_hero", 35, 10, -20, 18, 92, 42, "action-guard-block"],
  ["action-sprint-dash", "action", "전속력 질주 돌파", "lead", "clenched_fist", "full_body", 36, 5, 30, 32, 68, 58],
  ["action-rooftop-crouch", "action", "옥상 난간 경계 웅크림", "lead", "open_relaxed", "low_angle_hero", 32, 16, 12, 42, 36, 62],
  ["action-backflip-evade", "action", "공중 백덤블링 회피", "partner", "open_relaxed", "full_body", 40, -10, -24, -28, 64, 65],
  ["action-spear-thrust", "action", "장병기 전진 찌르기", "lead", "weapon_grip", "full_body", 38, 8, -32, 24, 88, 48],
  ["action-final-stand", "action", "부상 후 버티기 대치", "partner", "clenched_fist", "waist_up", 50, 8, 14, 14, 30, 22],

  // 2) Romance Couple (10)
  ["romance-wall-pin-lead", "romance_couple", "벽 짚고 시선 맞추기(주도)", "lead", "open_relaxed", "close_up", 55, 2, -18, 12, 65, 12, "romance-wall-pin-partner"],
  ["romance-wall-pin-partner", "romance_couple", "벽 기대어 놀람(상대)", "partner", "open_relaxed", "close_up", 55, -2, 18, -6, 28, 8, "romance-wall-pin-lead"],
  ["romance-umbrella-share-lead", "romance_couple", "빗속 우산 기울여 주기", "lead", "gentle_hold", "waist_up", 48, 0, -12, 4, 58, 10, "romance-umbrella-share-partner"],
  ["romance-umbrella-share-partner", "romance_couple", "우산 아래 올려다보기", "partner", "gentle_hold", "waist_up", 48, 3, 12, -4, 32, 8, "romance-umbrella-share-lead"],
  ["romance-back-hug-lead", "romance_couple", "등 뒤에서 포옹", "lead", "gentle_hold", "bust_up", 52, 4, 20, 8, 66, 10, "romance-back-hug-partner"],
  ["romance-back-hug-partner", "romance_couple", "포옹에 손 포개기", "partner", "gentle_hold", "bust_up", 52, 4, -20, 2, 46, 8, "romance-back-hug-lead"],
  ["romance-wrist-catch-lead", "romance_couple", "돌아서는 손목 붙잡기", "lead", "gentle_hold", "waist_up", 45, 2, -25, 14, 78, 22, "romance-wrist-catch-partner"],
  ["romance-wrist-catch-partner", "romance_couple", "붙잡혀 뒤돌아보기", "partner", "open_relaxed", "waist_up", 45, 2, 25, -8, 42, 18, "romance-wrist-catch-lead"],
  ["romance-waltz-hold-lead", "romance_couple", "무도회 왈츠 리드", "lead", "gentle_hold", "full_body", 42, 0, -15, -4, 62, 16, "romance-waltz-hold-partner"],
  ["romance-waltz-hold-partner", "romance_couple", "무도회 왈츠 허리 젖힘", "partner", "gentle_hold", "full_body", 42, 0, 15, -18, 56, 14, "romance-waltz-hold-lead"],

  // 3) Daily School & Cafe (10)
  ["daily-cafe-chin-rest", "daily_school_cafe", "카페 테이블 턱 괴기", "lead", "chin_rest", "bust_up", 50, -4, 10, 16, 54, 4],
  ["daily-coffee-sip", "daily_school_cafe", "머그컵 두 손으로 들기", "partner", "holding_cup", "bust_up", 52, 0, -8, 6, 58, 4],
  ["daily-desk-doze", "daily_school_cafe", "교실 책상 엎드려 졸기", "lead", "open_relaxed", "over_shoulder", 46, -12, 18, 48, 62, 6],
  ["daily-window-gaze", "daily_school_cafe", "창가 기대어 바깥 보기", "lead", "open_relaxed", "waist_up", 48, 2, -24, 4, 24, 10],
  ["daily-backpack-walk", "daily_school_cafe", "책가방 한쪽 메고 등교", "lead", "gentle_hold", "full_body", 40, 0, 14, 6, 44, 24],
  ["daily-phone-scroll", "daily_school_cafe", "걸으며 스마트폰 확인", "partner", "holding_cup", "waist_up", 46, -6, -10, 14, 52, 18],
  ["daily-peace-selfie", "daily_school_cafe", "브이 포즈 인증샷", "partner", "peace_sign", "bust_up", 44, -2, 8, -4, 64, 10],
  ["daily-locker-lean", "daily_school_cafe", "사물함 기대어 팔짱", "lead", "open_relaxed", "full_body", 42, 2, -16, -6, 48, 12],
  ["daily-notebook-write", "daily_school_cafe", "노트 필기 집중", "partner", "pointing", "over_shoulder", 48, -14, 15, 24, 56, 6],
  ["daily-bench-stretch", "daily_school_cafe", "벤치 앉아 기지개", "lead", "open_relaxed", "full_body", 40, 4, 6, -14, 96, 8],

  // 4) Dramatic Dialogue (10)
  ["dialogue-accusation-point", "dramatic_dialogue", "손가락 지목 반박", "lead", "pointing", "waist_up", 46, 4, -18, 10, 84, 16, "dialogue-shocked-recoil"],
  ["dialogue-shocked-recoil", "dramatic_dialogue", "충격으로 뒷걸음질", "partner", "open_relaxed", "waist_up", 46, 2, 18, -14, 46, 20, "dialogue-accusation-point"],
  ["dialogue-arms-crossed-glare", "dramatic_dialogue", "팔짱 끼고 냉담한 응시", "lead", "open_relaxed", "bust_up", 54, 6, -10, -4, 52, 8],
  ["dialogue-pleading-hands", "dramatic_dialogue", "두 손 모아 간절한 부탁", "partner", "gentle_hold", "bust_up", 50, -8, 12, 18, 60, 10],
  ["dialogue-glasses-adjust", "dramatic_dialogue", "안경 치켜올리며 추리", "lead", "pointing", "close_up", 58, 2, -14, 2, 74, 6],
  ["dialogue-whisper-secret", "dramatic_dialogue", "귀 가까이 귓속말", "lead", "open_relaxed", "close_up", 56, 0, -22, 16, 38, 10, "dialogue-whisper-listen"],
  ["dialogue-whisper-listen", "dramatic_dialogue", "긴장하며 귓속말 경청", "partner", "open_relaxed", "close_up", 56, 0, 22, 4, 22, 8, "dialogue-whisper-secret"],
  ["dialogue-table-slam", "dramatic_dialogue", "책상 내리치며 항의", "lead", "open_relaxed", "waist_up", 42, -8, -12, 34, 72, 18],
  ["dialogue-quiet-turn-away", "dramatic_dialogue", "등을 돌리고 침묵", "partner", "open_relaxed", "over_shoulder", 48, 0, 32, 6, 20, 10],
  ["dialogue-confident-smirk", "dramatic_dialogue", "허리에 손 얹고 선언", "lead", "open_relaxed", "waist_up", 46, 8, -16, -8, 40, 14],
];

export const WEBTOON_PROCEDURAL_POSE_PRESETS: readonly WebtoonProceduralPosePreset[] =
  Object.freeze(POSE_SEEDS.map(buildPosePreset));

export function listWebtoonPosePresets(filter?: {
  readonly category?: WebtoonPoseCategory;
  readonly pairRole?: "lead" | "partner";
  readonly query?: string;
}): readonly WebtoonProceduralPosePreset[] {
  const normalizedQuery = filter?.query?.trim().toLowerCase() ?? "";
  return WEBTOON_PROCEDURAL_POSE_PRESETS.filter((preset) => {
    if (filter?.category && preset.category !== filter.category) return false;
    if (filter?.pairRole && preset.pairRole !== filter.pairRole) return false;
    if (normalizedQuery) {
      const hay = `${preset.id} ${preset.labelKo} ${preset.category}`.toLowerCase();
      if (!hay.includes(normalizedQuery)) return false;
    }
    return true;
  });
}

export type ActorInteractionMode =
  | "standard"
  | "romance_close_contact"
  | "combat_clinch";

export interface StageActorInput {
  readonly actorId: string;
  readonly poseId?: string;
  readonly position: Vec3;
  readonly yawDeg: number;
  readonly eyeHeightMeters?: number;
  readonly torsoRadiusMeters?: number;
  /** 루트 기준 왼발/오른발 로컬 Y 오프셋(보통 음수, 예: -0.92). */
  readonly leftFootLocalY?: number;
  readonly rightFootLocalY?: number;
  readonly interactionMode?: ActorInteractionMode;
  readonly closeContactPartnerId?: string;
  readonly gazeTargetActorId?: string;
}

export interface StageGroundingOptions {
  readonly minTorsoSeparationMeters?: number;
  readonly closeContactScale?: number;
  readonly maxIterations?: number;
}

export interface SolvedActorGaze {
  readonly targetActorId: string | null;
  readonly targetFound: boolean;
  readonly direction: Vec3;
  readonly yawDeg: number;
  readonly pitchDeg: number;
  readonly distanceMeters: number;
}

export interface SolvedStageActor {
  readonly actorId: string;
  readonly poseId: string | null;
  readonly position: Vec3;
  readonly yawDeg: number;
  readonly leftFootWorldY: number;
  readonly rightFootWorldY: number;
  readonly floorLiftAppliedMeters: number;
  readonly torsoDisplacementMeters: number;
  readonly eyeWorldPosition: Vec3;
  readonly gaze: SolvedActorGaze;
}

export interface MultiActorGroundingResult {
  readonly actors: readonly SolvedStageActor[];
  readonly allFeetGrounded: boolean;
  readonly collisionResolutions: number;
  readonly closeContactPairs: readonly (readonly [string, string])[];
}

function round4(value: number): number {
  const rounded = Math.round(value * 10_000) / 10_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function normalize3(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z);
  if (len < 1e-9) return [0, 0, 1];
  return [round4(x / len), round4(y / len), round4(z / len)];
}

/**
 * 다중 배우 무대 배치의 발 접지(Y >= 0), 몸통 충돌 분리(근접 연출 예외 포함),
 * 그리고 배우 쌍 간의 결정론적 시선(eye-line gaze) 벡터를 계산한다.
 */
export function solveMultiActorStageGrounding(
  actors: readonly StageActorInput[],
  options?: StageGroundingOptions,
): MultiActorGroundingResult {
  const minSep = Math.max(0, options?.minTorsoSeparationMeters ?? 0.06);
  const closeContactScale = Math.min(0.95, Math.max(0.35, options?.closeContactScale ?? 0.55));
  const maxIterations = Math.max(1, Math.min(20, Math.floor(options?.maxIterations ?? 8)));

  const seenIds = new Set<string>();
  const state = actors.map((actor) => {
    if (!actor.actorId.trim()) {
      throw new Error("actorId must not be empty");
    }
    if (seenIds.has(actor.actorId)) {
      throw new Error(`Duplicate actorId: ${actor.actorId}`);
    }
    seenIds.add(actor.actorId);
    const [x, y, z] = actor.position;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(actor.yawDeg)) {
      throw new RangeError(`Actor ${actor.actorId} has non-finite transform`);
    }
    const leftFootLocalY = actor.leftFootLocalY ?? -0.92;
    const rightFootLocalY = actor.rightFootLocalY ?? -0.92;
    const lowestFootY = Math.min(y + leftFootLocalY, y + rightFootLocalY);
    const lift = lowestFootY < 0 ? -lowestFootY : 0;
    const groundedY = y + lift;

    return {
      input: actor,
      startX: x,
      startZ: z,
      x,
      y: groundedY,
      z,
      leftFootLocalY,
      rightFootLocalY,
      floorLiftAppliedMeters: lift,
      torsoRadius: Math.max(0.12, actor.torsoRadiusMeters ?? 0.22),
      eyeHeight: Math.max(0.4, actor.eyeHeightMeters ?? 1.56),
    };
  });

  // 1) 결정론적 수평 몸통 충돌 분리 (의도적 로맨스/격투 근접 접촉은 허용 간격으로 축소)
  const order = state.map((_, index) => index).sort((a, b) =>
    state[a]!.input.actorId.localeCompare(state[b]!.input.actorId),
  );
  const closeContactPairSet = new Set<string>();
  const closeContactPairs: [string, string][] = [];
  let collisionResolutions = 0;

  for (let iter = 0; iter < maxIterations; iter += 1) {
    let movedInPass = false;
    for (let oi = 0; oi < order.length; oi += 1) {
      for (let oj = oi + 1; oj < order.length; oj += 1) {
        const a = state[order[oi]!]!;
        const b = state[order[oj]!]!;
        const isCloseContact =
          a.input.interactionMode !== undefined &&
          a.input.interactionMode !== "standard" &&
          b.input.interactionMode === a.input.interactionMode &&
          (a.input.closeContactPartnerId === b.input.actorId ||
            b.input.closeContactPartnerId === a.input.actorId);

        if (isCloseContact) {
          const pairKey = `${a.input.actorId}::${b.input.actorId}`;
          if (!closeContactPairSet.has(pairKey)) {
            closeContactPairSet.add(pairKey);
            closeContactPairs.push([a.input.actorId, b.input.actorId]);
          }
        }

        const radiusSum = a.torsoRadius + b.torsoRadius;
        const requiredDist = isCloseContact
          ? Math.max(0.16, radiusSum * closeContactScale)
          : radiusSum + minSep;

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist + 1e-6 < requiredDist) {
          const nx = dist > 1e-6 ? dx / dist : 1;
          const nz = dist > 1e-6 ? dz / dist : 0;
          const pushEach = (requiredDist - dist) * 0.5 + 1e-5;
          a.x -= nx * pushEach;
          a.z -= nz * pushEach;
          b.x += nx * pushEach;
          b.z += nz * pushEach;
          collisionResolutions += 1;
          movedInPass = true;
        }
      }
    }
    if (!movedInPass) break;
  }

  // 2) 시선 벡터 계산 (배우 간 눈높이 기준)
  const byId = new Map(state.map((entry) => [entry.input.actorId, entry]));
  const solvedActors: SolvedStageActor[] = state.map((entry) => {
    const leftFootWorldY = Math.max(0, round4(entry.y + entry.leftFootLocalY));
    const rightFootWorldY = Math.max(0, round4(entry.y + entry.rightFootLocalY));
    const eyePos: Vec3 = [
      round4(entry.x),
      round4(Math.min(leftFootWorldY, rightFootWorldY) + entry.eyeHeight),
      round4(entry.z),
    ];

    const targetId = entry.input.gazeTargetActorId ?? null;
    const target = targetId && targetId !== entry.input.actorId ? byId.get(targetId) : undefined;
    let gaze: SolvedActorGaze;
    if (target) {
      const targetLowestFoot = Math.max(0, Math.min(target.y + target.leftFootLocalY, target.y + target.rightFootLocalY));
      const targetEyeY = targetLowestFoot + target.eyeHeight;
      const gx = target.x - eyePos[0];
      const gy = targetEyeY - eyePos[1];
      const gz = target.z - eyePos[2];
      const dist = Math.hypot(gx, gy, gz);
      const dir = normalize3(gx, gy, gz);
      const horiz = Math.hypot(gx, gz);
      gaze = {
        targetActorId: target.input.actorId,
        targetFound: true,
        direction: dir,
        yawDeg: round4((Math.atan2(gx, gz) * 180) / Math.PI),
        pitchDeg: round4((Math.atan2(gy, Math.max(1e-6, horiz)) * 180) / Math.PI),
        distanceMeters: round4(dist),
      };
    } else {
      const yawRad = (entry.input.yawDeg * Math.PI) / 180;
      gaze = {
        targetActorId: targetId,
        targetFound: false,
        direction: normalize3(Math.sin(yawRad), 0, Math.cos(yawRad)),
        yawDeg: round4(entry.input.yawDeg),
        pitchDeg: 0,
        distanceMeters: 0,
      };
    }

    return {
      actorId: entry.input.actorId,
      poseId: entry.input.poseId ?? null,
      position: [round4(entry.x), round4(entry.y), round4(entry.z)],
      yawDeg: round4(entry.input.yawDeg),
      leftFootWorldY,
      rightFootWorldY,
      floorLiftAppliedMeters: round4(entry.floorLiftAppliedMeters),
      torsoDisplacementMeters: round4(Math.hypot(entry.x - entry.startX, entry.z - entry.startZ)),
      eyeWorldPosition: eyePos,
      gaze,
    };
  });

  const allFeetGrounded = solvedActors.every(
    (actor) => actor.leftFootWorldY >= 0 && actor.rightFootWorldY >= 0,
  );

  return {
    actors: solvedActors,
    allFeetGrounded,
    collisionResolutions,
    closeContactPairs,
  };
}
