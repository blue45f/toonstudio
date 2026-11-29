/**
 * 생성 VRM 헤어 스프링의 콜라이더 — 몸통·두개골·아래팔·손 캡슐과 그룹, 그리고 그 반경을 정지
 * 헤어 안쪽에 맞추는 계산. 노드 번호는 레시피가 정하므로 `boneNode` 로 받는다.
 */
import type {
  StudioVrmExportCapsuleCollider,
  StudioVrmExportColliderGroup,
} from "./studio-vrm-export-vrm-extension";
import type { StudioVrmHairRig } from "./studio-vrm-hair-rig";
import { meshClamp } from "./studio-vrm-humanoid-mesh-geometry";
import {
  STUDIO_VRM_RIG_NEUTRAL_HEIGHT,
  type StudioVrmRig,
  type StudioVrmRigBone,
} from "./studio-vrm-humanoid-rig";

/**
 * 콜라이더 배율의 하한. 정지 헤어에 맞추려면 대개 0.6 근처까지 줄어드는데, 그건 이상 현상이
 * 아니라 표준적인 값이다 — 콜라이더는 살갗이 아니라 **살갗에서 가닥 반경만큼 안쪽**에 있어야
 * 가닥이 표면에 얹힌 채로 평형이 된다. 하한은 병적인 경우에 보호가 통째로 사라지는 것만 막는다.
 */
const COLLIDER_MIN_FIT = 0.5;

type SkullEllipsoid = {
  readonly center: readonly [number, number, number];
  readonly radiusX: number;
  readonly radiusY: number;
  readonly radiusZ: number;
};

/** 점에서 선분까지의 거리. three-vrm 의 캡슐 판정과 같은 식이다. */
function segmentDistance(
  point: readonly [number, number, number],
  from: readonly [number, number, number],
  to: readonly [number, number, number],
): number {
  const ax = to[0] - from[0];
  const ay = to[1] - from[1];
  const az = to[2] - from[2];
  const lengthSq = ax * ax + ay * ay + az * az;
  const px = point[0] - from[0];
  const py = point[1] - from[1];
  const pz = point[2] - from[2];
  const t = lengthSq === 0 ? 0 : meshClamp((px * ax + py * ay + pz * az) / lengthSq, 0, 1);
  return Math.hypot(px - ax * t, py - ay * t, pz - az * t);
}

/**
 * 헤어 마디들이 콜라이더에 남기는 최소 여유. `surfaceGap` 은 마디 위치에서 콜라이더 표면까지의
 * 거리이고, 거기서 `hitRadius` 를 뺀 값이 스프링 해석이 보는 침투량이다.
 *
 * 위치와 반경의 짝은 three-vrm 이 실제로 판정하는 대로 맞춘다. 로더는 이웃한 두 마디마다
 * 조인트 하나를 만들어 **앞 마디**의 `hitRadius` 를 주고, 충돌은 그 조인트의 꼬리인 **뒤 마디
 * 위치**에서만 본다. 그래서 마디 i(i ≥ 1)는 마디 i−1 의 반경으로 시험되고 체인 뿌리는 시험되지
 * 않는다. 예전처럼 모든 마디를 자기 반경으로 재면, 끝으로 갈수록 가늘어지는 가닥에서 실제
 * 침투를 놓쳤고(앞 마디가 더 굵다) 시험하지도 않는 뿌리 때문에 두개골을 필요 없이 줄였다.
 */
function hairJointClearance(
  chains: StudioVrmHairRig["chains"],
  origin: readonly [number, number, number],
  surfaceGap: (point: readonly [number, number, number]) => number,
): number {
  let worst = Number.POSITIVE_INFINITY;
  for (const chain of chains) {
    for (let index = 1; index < chain.joints.length; index += 1) {
      const head = chain.joints[index - 1];
      const tail = chain.joints[index];
      if (!head || !tail) continue;
      const point: [number, number, number] = [
        tail.worldRest[0] - origin[0],
        tail.worldRest[1] - origin[1],
        tail.worldRest[2] - origin[2],
      ];
      worst = Math.min(worst, surfaceGap(point) - head.hitRadius);
    }
  }
  return worst;
}

/**
 * 정지 헤어를 밀어내지 않는 가장 큰 반경을 찾는다. 여유는 반경에 대해 단조감소라 이분법으로
 * 정확히 푼다.
 */
function fitRadiusInsideHair(nominal: number, clearance: (radius: number) => number): number {
  if (clearance(nominal) >= 0) return nominal;
  const floor = nominal * COLLIDER_MIN_FIT;
  if (clearance(floor) < 0) return floor;
  let low = floor;
  let high = nominal;
  for (let step = 0; step < 24; step += 1) {
    const mid = (low + high) / 2;
    if (clearance(mid) >= 0) low = mid;
    else high = mid;
  }
  return low;
}

/** 배율 `fit` 로 줄인 두개골 캡슐 두 개에 대해, 모든 헤어 마디가 남기는 최소 여유. */
function skullClearance(
  skull: SkullEllipsoid,
  hairRig: StudioVrmHairRig,
  headJoint: readonly [number, number, number],
  fit: number,
): number {
  const verticalRadius = fit * Math.min(skull.radiusX, skull.radiusZ);
  const verticalHalf = Math.max(0, fit * skull.radiusY - verticalRadius);
  const lateralRadius = fit * Math.min(skull.radiusY, skull.radiusZ);
  const lateralHalf = Math.max(0, fit * skull.radiusX - lateralRadius);
  const [cx, cy, cz] = skull.center;
  return hairJointClearance(hairRig.chains, headJoint, (point) =>
    Math.min(
      segmentDistance(point, [cx, cy - verticalHalf, cz], [cx, cy + verticalHalf, cz]) -
        verticalRadius,
      segmentDistance(point, [cx - lateralHalf, cy, cz], [cx + lateralHalf, cy, cz]) - lateralRadius,
    ),
  );
}

/**
 * 두개골 콜라이더를 **정지 상태의 헤어 안쪽**에 맞추는 배율을 찾는다.
 *
 * 헤어는 렌더링된 두상 표면에 붙도록 저작된다. 그 표면은 원 타원체가 아니다 — 정면은
 * `headFrontFlatten` 으로 0.87 배 눌린다. 그래서 원 타원체에서 뽑은 캡슐은 이마 앞으로 1cm 넘게
 * 삐져나오고, 거기에 마디의 `hitRadius` 까지 더해져 **머리를 전혀 움직이지 않아도** 스프링
 * 해석이 앞머리를 4.5cm 앞으로 밀어냈다.
 *
 * 고칠 지점은 헤어가 아니라 콜라이더다. 정지 포즈가 곧 보이길 원하는 포즈이므로, 콜라이더는
 * 그 포즈를 밀어내지 않으면서 **그보다 더 파고드는 것만** 막아야 한다. 즉 정지 헤어에
 * 내접해야 한다 — 손으로 만든 VRM 에서 두상 콜라이더를 살갗보다 작게 두는 것과 같은 이유다.
 */
function skullColliderFit(
  skull: SkullEllipsoid,
  hairRig: StudioVrmHairRig,
  headJoint: readonly [number, number, number],
): number {
  if (hairRig.chains.length === 0) return 1;
  return fitRadiusInsideHair(1, (fit) => skullClearance(skull, hairRig, headJoint, fit));
}

/**
 * 아래팔·손 캡슐. VRoid Studio 가 헤어에 거는 팔 콜라이더 가운데 체형 슬라이더를 그대로 따라가는
 * 것만 둔다. 끝점은 본 기준이고 이 본들에는 회전·스케일이 없어 미터 값을 그대로 쓴다.
 *
 * - 아래팔: 팔꿈치 → 손목 앞 `radius`. 꼬리를 손목에 두면 끝 반구가 손목에서 반두께 0.0145B
 *   뿐인 손바닥 밖으로 나온다. 반경 0.018B 는 그 지점 팔 단면의 내접 반경(약 0.0186B) 아래다.
 * - 손: 손목 → 중지 뿌리 앞 `radius`, 손바닥 중심선(z 0). 반경 0.0088B·손 크기는 손바닥
 *   반두께(77% 지점 약 0.0093B·손 크기) 아래다. 손 크기는 노드 스케일이 아니라 관절 간격에
 *   굽혀 있으므로 여기서 직접 곱한다.
 *
 * 위팔과 목은 아직 두지 않는다. 생성 리그에는 어깨·목 본이 없어서, 포저의 체형 슬라이더가
 * 어깨 너비로 위팔 관절을 위아래로도 옮기고 목 길이로 머리만 옮긴다. 그때 내보낼 때 맞춘 반경이
 * 정지 헤어를 크게 밀어낸다(머리 비율 2 에서 옆머리 최대 18cm). 런타임에 다시 맞추는 장치가
 * 생길 때까지 남은 격차로 둔다.
 */
const LIMB_CAPSULES = [
  { name: "LeftLowerArm", bone: "leftLowerArm", reach: "leftHand", unitRadius: 0.018, handSized: false },
  { name: "RightLowerArm", bone: "rightLowerArm", reach: "rightHand", unitRadius: 0.018, handSized: false },
  { name: "LeftHand", bone: "leftHand", reach: "leftMiddleProximal", unitRadius: 0.0088, handSized: true },
  { name: "RightHand", bone: "rightHand", reach: "rightMiddleProximal", unitRadius: 0.0088, handSized: true },
] as const satisfies readonly {
  readonly name: string;
  readonly bone: StudioVrmRigBone;
  readonly reach: StudioVrmRigBone;
  readonly unitRadius: number;
  readonly handSized: boolean;
}[];

type FittedLimbCapsule = {
  readonly name: string;
  readonly node: number;
  readonly tail: readonly [number, number, number];
  readonly radius: number;
  /** 하한까지 줄여도 정지 상태에서 이 캡슐에 닿는 체인. 그 스프링에서만 이 그룹을 뺀다. */
  readonly excludedChains: ReadonlySet<string>;
};

/**
 * 팔·손 캡슐을 정지 헤어 안쪽에 맞추거나, 맞출 수 없는 가닥에서 뺀다.
 *
 * 몸통·두개골처럼 반경을 하한(공칭의 0.5배)까지 줄여 정지 헤어를 밀지 않게 한다. 다만 팔은
 * 머리카락 전체를 받치는 면이 아니라 지나가며 부딪히는 곳이라, 하한에서도 닿는 가닥 하나 때문에
 * 모든 가닥의 보호를 줄이거나 그 가닥을 첫 프레임부터 밀어내지 않는다. 그런 가닥은 그 그룹에서만
 * 빼고, 남은 가닥으로 반경을 맞춘다.
 */
function fitLimbCapsules(
  hairRig: StudioVrmHairRig,
  rig: StudioVrmRig,
  unit: number,
  boneNode: (bone: StudioVrmRigBone) => number,
): readonly FittedLimbCapsule[] {
  return LIMB_CAPSULES.map((capsule) => {
    const nominal = capsule.unitRadius * unit * (capsule.handSized ? rig.handScale : 1);
    const reach = rig.localTranslation[capsule.reach][0];
    const tail: [number, number, number] = [
      Math.sign(reach) * Math.max(0, Math.abs(reach) - nominal),
      0,
      0,
    ];
    const origin = rig.worldRest[capsule.bone];
    const clearance = (chains: StudioVrmHairRig["chains"], radius: number): number =>
      hairJointClearance(chains, origin, (point) => segmentDistance(point, [0, 0, 0], tail) - radius);
    const floor = nominal * COLLIDER_MIN_FIT;
    const kept = hairRig.chains.filter((chain) => clearance([chain], floor) >= 0);
    const excludedChains = new Set(
      hairRig.chains.filter((chain) => !kept.includes(chain)).map((chain) => chain.id),
    );
    return {
      name: capsule.name,
      node: boneNode(capsule.bone),
      tail,
      radius: fitRadiusInsideHair(nominal, (radius) => clearance(kept, radius)),
      excludedChains,
    };
  });
}

export type StudioVrmGeneratedHairColliders = {
  readonly colliders: readonly StudioVrmExportCapsuleCollider[];
  readonly colliderGroups: readonly StudioVrmExportColliderGroup[];
  /** 체인 하나가 받는 그룹 번호. [0] 몸통·[1] 두개골이 늘 앞에 온다. */
  readonly groupsForChain: (chainId: string) => number[];
};

/** 헤어 리그에 맞춘 콜라이더와 그룹. 헤어가 없으면 부를 일이 없다. */
export function buildStudioVrmGeneratedHairColliders(
  hairRig: StudioVrmHairRig,
  rig: StudioVrmRig,
  hairPivotNode: number,
  boneNode: (bone: StudioVrmRigBone) => number,
): StudioVrmGeneratedHairColliders {
  const spine = rig.worldRest.spine;
  const unit = rig.heightScale * STUDIO_VRM_RIG_NEUTRAL_HEIGHT;
  const spineNode = boneNode("spine");
  const torsoNominal = 0.076 * unit;
  // 캡슐의 **외곽**이 엉덩이~어깨가 되도록 끝점을 반경만큼 안으로 넣는다. 예전처럼 끝점을
  // 그대로 두면 위쪽 반구가 어깨보다 반경만큼(12cm) 더 올라가 목과 목덜미를 통째로 삼켰고,
  // 정지 상태의 나페·포니테일 뿌리가 그 안에 들어가 첫 프레임부터 3cm 밀려났다.
  const spanBottom = rig.worldRest.hips[1] - 0.02 * rig.heightScale;
  const spanTop = rig.worldRest.leftUpperArm[1] - 0.02 * rig.heightScale;
  // 끝점은 엉덩이·어깨 관절에 **그대로** 둔다. 반경만큼 안으로 넣어 겉면을 맞추던 방식은
  // 두 가지를 깨뜨렸다 — 체형이 바뀔 때 반경은 굵기(불변)를 따르고 끝점은 관절(가변)을 따르므로
  // 인셋이 함께 커지지 않아 캡슐이 어깨에서 7cm 모자랐고, 애초에 그 인셋은 캡슐이 목덜미를
  // 삼키지 못하게 하려던 장치인데 지금은 `fitRadiusInsideHair` 가 정지 헤어를 기준으로 반경을
  // 직접 줄여 같은 일을 더 정확히 한다. 관절에 붙여 두면 체형 배율이 그대로 곱해진다.

  // 두개골 캡슐 — 앞머리·옆머리가 이제 스프링 체인이라, 이게 없으면 고개를 흔들 때
  // 얼굴을 그대로 통과한다(실측: 두개골 정규거리 0.19~0.24 까지, 1.0 이 표면이다).
  // 예전에는 헤어가 `head` 에 강체로 묶여 있어 애초에 일어날 수 없던 일이다.
  //
  // 콜라이더는 **헤어 피벗**에 붙인다. 그 노드는 월드 스케일이 정확히 1 이라(머리 노드의
  // 조형 스케일을 상쇄한다) 반경·오프셋을 조형이 반영된 월드 단위로 그대로 줄 수 있다.
  // `head` 에 붙이면 비균등 스케일이 구/캡슐 반경에 모호하게 걸린다.
  const headScale = rig.nodeScale.head ?? [1, 1, 1];
  const headJoint = rig.worldRest.head;
  const skull = {
    center: [0, 1, 2].map(
      (axis) => (rig.head.center[axis] - headJoint[axis]) * headScale[axis],
    ) as [number, number, number],
    radiusX: rig.head.radiusX * headScale[0],
    radiusY: rig.head.radiusY * headScale[1],
    radiusZ: rig.head.radiusZ * headScale[2],
  };
  // 타원체를 캡슐 **두 개의 합집합**으로 덮는다. 하나로는 가로 두 축 중 작은 쪽밖에 못
  // 감싼다 — 폭 1.6 · 깊이 0.6 처럼 가로가 크게 찌그러진 머리에서 옆머리가 두개골 안으로
  // 10% 들어갔다.
  //  - 세로 캡슐: 반경 min(rx, rz), Y 축으로 신장 → 정수리·턱과 좁은 가로 축을 덮는다.
  //  - 가로 캡슐: 반경 min(ry, rz), X 축으로 신장 → 넓은 가로 축을 끝까지 덮는다.
  //
  // 그리고 그 합집합을 **정지 상태의 머리카락 안쪽으로** 집어넣는다(`skullColliderFit`).
  // 그러지 않으면 rest 자체가 평형이 아니어서, 고개를 전혀 움직이지 않아도 첫 프레임부터
  // 앞머리가 앞으로 튀어나간다.
  // 몸통도 같은 원칙으로 정지 헤어 안쪽에 넣는다. 끝점은 위에서 정한 채로 반경만 줄인다.
  const bottomY = spanBottom;
  const topY = spanTop;
  const torsoRadius = fitRadiusInsideHair(torsoNominal, (radius) =>
    hairJointClearance(hairRig.chains, [0, 0, 0], (point) =>
      segmentDistance(point, [spine[0], bottomY, spine[2]], [spine[0], topY, spine[2]]) - radius,
    ),
  );
  const fit = skullColliderFit(skull, hairRig, headJoint);
  const verticalRadius = fit * Math.min(skull.radiusX, skull.radiusZ);
  const verticalHalf = Math.max(0, fit * skull.radiusY - verticalRadius);
  const lateralRadius = fit * Math.min(skull.radiusY, skull.radiusZ);
  const lateralHalf = Math.max(0, fit * skull.radiusX - lateralRadius);
  // 팔·손은 몸통·두개골 **뒤에** 붙인다. three-vrm 의 `manager.colliders` 가 삽입 순서를
  // 따르므로, [0] 몸통·[1] 두개골이라는 기존 순서가 그대로 남는다.
  const limbs = fitLimbCapsules(hairRig, rig, unit, boneNode);
  const firstLimbCollider = 3;
  const firstLimbGroup = 2;

  return {
    colliders: [
      {
        node: spineNode,
        shape: "capsule",
        offset: [0, bottomY - spine[1], 0],
        radius: torsoRadius,
        tail: [0, topY - spine[1], 0],
      },
      {
        node: hairPivotNode,
        shape: "capsule",
        offset: [skull.center[0], skull.center[1] - verticalHalf, skull.center[2]],
        radius: verticalRadius,
        tail: [skull.center[0], skull.center[1] + verticalHalf, skull.center[2]],
      },
      {
        node: hairPivotNode,
        shape: "capsule",
        offset: [skull.center[0] - lateralHalf, skull.center[1], skull.center[2]],
        radius: lateralRadius,
        tail: [skull.center[0] + lateralHalf, skull.center[1], skull.center[2]],
      },
      ...limbs.map((limb): StudioVrmExportCapsuleCollider => ({
        node: limb.node,
        shape: "capsule",
        offset: [0, 0, 0],
        radius: limb.radius,
        tail: limb.tail,
      })),
    ],
    colliderGroups: [
      { name: "Torso", colliders: [0] },
      { name: "Skull", colliders: [1, 2] },
      ...limbs.map((limb, index) => ({ name: limb.name, colliders: [firstLimbCollider + index] })),
    ],
    groupsForChain: (chainId) => [
      0,
      1,
      ...limbs.flatMap((limb, index) =>
        limb.excludedChains.has(chainId) ? [] : [firstLimbGroup + index],
      ),
    ],
  };
}
