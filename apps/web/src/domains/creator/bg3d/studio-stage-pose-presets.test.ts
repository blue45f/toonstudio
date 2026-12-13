import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  buildStagePoseJointOverrides,
  resolveStageHumanoidJointMap,
  stageEulerDegreesToQuaternion,
  STUDIO_STAGE_ACTING_POSE_PRESETS,
} from "./studio-stage-pose-presets";

const joints = [
  "Hips", "Spine02", "Spine01", "Spine", "neck", "Head", "head_end", "headfront",
  "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
  "RightShoulder", "RightArm", "RightForeArm", "RightHand",
  "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
  "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
].map(name => ({ key: `joint-${name}`, name }));

type Rotation = readonly [number, number, number, number];
type Limb = "LeftArm" | "LeftForeArm" | "RightArm" | "RightForeArm" | "LeftUpLeg" | "LeftLeg" | "RightUpLeg" | "RightLeg";
type Rig = Readonly<Record<Limb, Rotation>>;

// 두 GLB의 기준 자세에서 상위 관절까지 누적한 회전이다. 반올림 오차는 단위화로 없앤다.
const rigs: readonly Rig[] = [
  {
    LeftArm: [-0.345, -0.0303, -0.9203, 0.182], LeftForeArm: [-0.2269, -0.0471, -0.9391, 0.2536],
    RightArm: [-0.3256, 0.0297, 0.9229, 0.2033], RightForeArm: [-0.24, 0.0508, 0.9396, 0.2388],
    LeftUpLeg: [0.9954, 0.0324, 0.0324, 0.0838], LeftLeg: [0.9998, -0.0047, -0.0047, 0.0195],
    RightUpLeg: [0.9954, -0.0327, -0.0327, 0.0844], RightLeg: [0.9987, 0, 0, -0.0504],
  },
  {
    LeftArm: [-0.3449, -0.0214, -0.9196, 0.187], LeftForeArm: [-0.2133, -0.089, -0.9414, 0.2458],
    RightArm: [-0.3289, 0.0271, 0.9223, 0.2011], RightForeArm: [-0.2236, 0.083, 0.9413, 0.2387],
    LeftUpLeg: [0.9942, 0.0456, 0.0456, 0.0864], LeftLeg: [0.9942, 0.0372, 0.0372, -0.094],
    RightUpLeg: [0.9939, -0.0492, -0.0492, 0.086], RightLeg: [0.9976, -0.0303, -0.0303, -0.0547],
  },
];

function preset(id: string) {
  const found = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === id);
  if (!found) throw new Error(`포즈를 찾을 수 없어요. ${id}`);
  return found;
}

// 몸통 기준으로 두 마디의 방향을 계산한다. 런타임과 같은 순서로 본의 로컬 회전을 곱한다.
function limbDirections(rig: Rig, pose: string, upper: Limb, lower: Limb) {
  const offsets = buildStagePoseJointOverrides(joints, preset(pose));
  const rotation = (name: Limb) => {
    const offset = offsets.find(item => item.jointKey === `joint-${name}`);
    if (!offset) throw new Error(`관절 회전이 누락됐어요. ${pose} / ${name}`);
    return new Quaternion(...offset.rotation).normalize();
  };
  const parent = new Quaternion(...rig[upper]).normalize();
  const child = new Quaternion(...rig[lower]).normalize();
  const childLocal = parent.clone().invert().multiply(child);
  parent.multiply(rotation(upper));
  const finalChild = parent.clone().multiply(childLocal).multiply(rotation(lower));
  return {
    upper: new Vector3(0, 1, 0).applyQuaternion(parent),
    lower: new Vector3(0, 1, 0).applyQuaternion(finalChild),
  };
}

describe("팔을 내린 24관절 인물의 연기 포즈", () => {
  it("관절 목록 순서와 무관하게 허리·가슴·양 무릎을 포함한 17개 부위를 구분한다", () => {
    const slots = resolveStageHumanoidJointMap([...joints].reverse());
    expect(new Set([...slots.values()].map(joint => joint.key)).size).toBe(17);
    expect(slots.get("spine")?.name).toBe("Spine02");
    expect(slots.get("chest")?.name).toBe("Spine");
    expect(slots.get("leftLowerLeg")?.name).toBe("LeftLeg");
    expect(slots.get("rightLowerLeg")?.name).toBe("RightLeg");
  });

  it("일반 T자 리그와 직접 입력한 포즈에는 전용 보정을 적용하지 않는다", () => {
    const ordinary = joints.filter(joint => joint.name !== "headfront");
    const regularPose = buildStagePoseJointOverrides(ordinary, preset("relaxed-stand"));
    expect(regularPose.find(item => item.jointKey === "joint-LeftArm")?.rotation)
      .toEqual(stageEulerDegreesToQuaternion(4, 0, -68));
    const custom = buildStagePoseJointOverrides(joints, {
      id: "manual", labelKo: "직접 입력", labelEn: "Manual", summaryKo: "", summaryEn: "",
      rotationsDeg: { leftUpperArm: [10, 20, 30] },
    });
    expect(custom).toEqual([{ jointKey: "joint-LeftArm", rotation: stageEulerDegreesToQuaternion(10, 20, 30) }]);
  });

  it("자연 서기에서는 양팔이 몸통 바깥에서 아래로 향하고 손은 살짝 앞으로 나온다", () => {
    for (const rig of rigs) {
      const left = limbDirections(rig, "relaxed-stand", "LeftArm", "LeftForeArm");
      const right = limbDirections(rig, "relaxed-stand", "RightArm", "RightForeArm");
      expect(left.upper.x).toBeGreaterThan(0.2);
      expect(right.upper.x).toBeLessThan(-0.2);
      for (const arm of [left, right]) {
        expect(arm.upper.y).toBeLessThan(-0.9);
        expect(arm.lower.y).toBeLessThan(-0.9);
        expect(arm.lower.z).toBeGreaterThan(0.1);
      }
    }
  });

  it("착석할 때 양쪽 허벅지는 앞쪽으로, 정강이는 아래로 향한다", () => {
    for (const rig of rigs) {
      const left = limbDirections(rig, "chair-seated", "LeftUpLeg", "LeftLeg");
      const right = limbDirections(rig, "chair-seated", "RightUpLeg", "RightLeg");
      for (const leg of [left, right]) {
        expect(leg.upper.z).toBeGreaterThan(0.95);
        expect(leg.lower.y).toBeLessThan(-0.95);
        expect(Math.abs(leg.upper.dot(leg.lower))).toBeLessThan(0.25);
      }
    }
  });

  it("팔짱·지목·대화·놀람·짝다리·걷기 동작에서 양팔과 다리의 방향이 구분된다", () => {
    for (const rig of rigs) {
      const left = (id: string) => limbDirections(rig, id, "LeftArm", "LeftForeArm");
      const right = (id: string) => limbDirections(rig, id, "RightArm", "RightForeArm");
      expect(left("confident-crossed").lower.x).toBeLessThan(-0.8);
      expect(right("confident-crossed").lower.x).toBeGreaterThan(0.8);
      expect(right("dramatic-point").lower.z).toBeGreaterThan(0.95);
      expect(right("dialogue-explain").lower.y).toBeGreaterThan(0.2);
      expect(right("surprised-step-back").lower.y).toBeGreaterThan(0.5);
      expect(right("contrapposto-idle").upper.x).toBeLessThan(-0.5);
      expect(left("walk-forward").upper.z).toBeLessThan(-0.25);
      expect(limbDirections(rig, "walk-forward", "LeftUpLeg", "LeftLeg").upper.z).toBeGreaterThan(0.4);
    }
  });
});

type Point = readonly [number, number, number];
type Side = "Left" | "Right";
type MeasuredJoint = Limb | "Hips" | "Spine02" | "Spine" | "LeftHand" | "RightHand" | "LeftFoot" | "RightFoot";
interface MeasuredRig {
  readonly positions: Readonly<Record<MeasuredJoint, Point>>;
  readonly orientations: Readonly<Record<MeasuredJoint, Rotation>>;
}

interface ExtendedArmRig extends MeasuredRig {
  readonly fingertips: Readonly<Record<Side, Point>>;
  readonly seatedContacts: Readonly<Record<Side, readonly [hand: Point, trouser: Point]>>;
  readonly wristHeight: number;
  readonly heel: Point;
  readonly seatedHeight: number;
  readonly walkingToe: Point;
  readonly walkingHeel: Point;
  readonly heelFootWeight: number;
  readonly retreatingToe: Point;
}

// T자 원본의 관절 중심(미터)과 누적 회전, 피부·바지·신발에서 채집한 표본점이다.
const extendedRigs: readonly ExtendedArmRig[] = [
  {
    positions: {
      Hips: [-0.00356, 0.99088, -0.02168], Spine02: [-0.00356, 1.08105, -0.02852],
      Spine: [-0.00356, 1.26414, -0.04241],
      LeftArm: [0.16374, 1.28064, -0.04438], LeftForeArm: [0.33461, 1.23792, -0.04356],
      RightArm: [-0.1673, 1.28064, -0.04531], RightForeArm: [-0.3524, 1.24148, -0.04456],
      LeftHand: [0.54463, 1.23436, -0.04063], RightHand: [-0.55887, 1.23436, -0.04052],
      LeftUpLeg: [0.06429, 0.89505, -0.02168], LeftLeg: [0.09255, 0.51175, 0.02607],
      LeftFoot: [0.09136, 0.13041, 0.03579], RightFoot: [-0.09523, 0.12965, 0.03063],
      RightUpLeg: [-0.06899, 0.89505, -0.02168], RightLeg: [-0.09611, 0.51175, 0.02607],
    },
    orientations: {
      Hips: [-0.03784, 0, 0, 0.99928], Spine02: [-0.03784, 0, 0, 0.99928],
      Spine: [-0.03784, 0, 0, 0.99928],
      LeftArm: [-0.10229, -0.07693, 0.78154, -0.61059], LeftForeArm: [-0.20372, -0.1909, 0.68336, -0.6746],
      RightArm: [0.1147, -0.09044, 0.76832, 0.62317], RightForeArm: [0.2012, -0.18131, 0.69047, 0.67074],
      LeftHand: [0.28084, 0.22326, -0.61509, 0.70211], RightHand: [0.24284, -0.238, 0.64349, 0.68579],
      LeftUpLeg: [0.99666, 0.03897, 0.03898, 0.06033], LeftLeg: [0.99992, -0.00158, -0.00157, 0.01274],
      LeftFoot: [0.91585, 0.20232, 0.20233, 0.28167], RightFoot: [0.90244, -0.238, -0.238, 0.26892],
      RightUpLeg: [0.99677, -0.03741, -0.03741, 0.06046], RightLeg: [0.99998, 0.00116, 0.00115, 0.00596],
    },
    fingertips: { Left: [0.74798, 1.25818, -0.04286], Right: [-0.74911, 1.25503, -0.04322] },
    seatedContacts: {
      Left: [[0.66416, 1.20855, -0.00083], [0.06007, 0.66895, 0.06573]],
      Right: [[-0.66795, 1.21076, 0.00156], [-0.05608, 0.67389, 0.06695]],
    },
    wristHeight: 0.905,
    walkingHeel: [0.07182, 0.00441, -0.13009], heelFootWeight: 0.55424,
    heel: [-0.05515, 0.00429, -0.12767], seatedHeight: 0.351,
    walkingToe: [-0.14537, 0.00125, 0.18417], retreatingToe: [-0.11528, 0.00106, 0.18515],
  },
  {
    positions: {
      Hips: [-0.00755, 0.99808, -0.03093], Spine02: [-0.0063, 1.10796, -0.03256],
      Spine: [-0.00378, 1.33105, -0.03588],
      LeftArm: [0.18122, 1.37713, -0.05382], LeftForeArm: [0.37376, 1.32805, -0.04722],
      RightArm: [-0.18122, 1.37713, -0.05395], RightForeArm: [-0.38887, 1.33182, -0.04718],
      LeftHand: [0.61161, 1.32805, -0.03776], RightHand: [-0.62294, 1.32427, -0.0352],
      LeftUpLeg: [0.06665, 0.90551, -0.03093], LeftLeg: [0.09816, 0.53522, 0.01075],
      LeftFoot: [0.10949, 0.11992, -0.0289], RightFoot: [-0.12081, 0.11992, -0.05241],
      RightUpLeg: [-0.0792, 0.90626, -0.03093], RightLeg: [-0.10949, 0.53899, 0.01075],
    },
    orientations: {
      Hips: [-0.00747, -0.00563, -0.00563, 0.99994], Spine02: [-0.00747, -0.00563, -0.00563, 0.99994],
      Spine: [-0.0076, -0.01312, -0.01312, 0.9998],
      LeftArm: [-0.10933, -0.0641, 0.78197, -0.61029], LeftForeArm: [0.21652, 0.18962, -0.67314, 0.68121],
      RightArm: [0.12115, -0.07737, 0.76932, 0.62248], RightForeArm: [0.21229, -0.17131, 0.68632, 0.67421],
      LeftHand: [0.27561, 0.23847, -0.6112, 0.70257], RightHand: [0.32465, -0.19467, 0.58564, 0.71675],
      LeftUpLeg: [0.99654, 0.04469, 0.04469, 0.05391], LeftLeg: [0.99869, 0.01297, 0.01297, -0.04774],
      LeftFoot: [0.87492, 0.25979, 0.25979, 0.31549], RightFoot: [0.87203, -0.22635, -0.22635, 0.37027],
      RightUpLeg: [0.99663, -0.04334, -0.04334, 0.05449], RightLeg: [0.99704, -0.01246, -0.01246, -0.07487],
    },
    fingertips: { Left: [0.81288, 1.33681, -0.01346], Right: [-0.81237, 1.33749, -0.01246] },
    seatedContacts: {
      Left: [[0.66898, 1.30281, 0.00822], [0.09867, 0.74471, 0.08525]],
      Right: [[-0.72331, 1.30143, 0.02953], [-0.0784, 0.67948, 0.07053]],
    },
    wristHeight: 0.952,
    walkingHeel: [0.11053, 0.00019, -0.12223], heelFootWeight: 0.7221,
    heel: [-0.07368, 0.00014, -0.11388], seatedHeight: 0.328,
    walkingToe: [-0.16314, 0.01209, 0.16062], retreatingToe: [-0.15348, 0.01045, 0.15481],
  },
];

/** 관절의 로컬 회전을 기준 좌표계로 옮겨 손끝·발끝 쪽부터 역순으로 점에 적용한다. */
function posedPoint(rig: MeasuredRig, id: string, rest: Point, chain: readonly MeasuredJoint[]) {
  const positions = new Map(Object.entries(rig.positions));
  const descriptors = joints.map(joint => {
    const restPosition = positions.get(joint.name);
    return restPosition ? { ...joint, restPosition } : joint;
  });
  const offsets = buildStagePoseJointOverrides(descriptors, preset(id));
  const point = new Vector3(...rest);
  for (const name of chain) {
    const offset = offsets.find(item => item.jointKey === `joint-${name}`);
    if (!offset) continue;
    const axis = new Quaternion(...rig.orientations[name]).normalize();
    const center = new Vector3(...rig.positions[name]);
    point.sub(center).applyQuaternion(axis.clone().invert())
      .applyQuaternion(new Quaternion(...offset.rotation).normalize()).applyQuaternion(axis).add(center);
  }
  return point;
}

const torso = ["Spine", "Spine02", "Hips"] as const;
const sides = ["Left", "Right"] as const;

function posedHand(rig: ExtendedArmRig, id: string, side: Side, rest: Point) {
  return posedPoint(rig, id, rest, [`${side}Hand`, `${side}ForeArm`, `${side}Arm`, ...torso]);
}

function posedElbow(rig: ExtendedArmRig, id: string, side: Side) {
  return posedPoint(rig, id, rig.positions[`${side}ForeArm`], [`${side}Arm`, ...torso]);
}

describe("같은 본 이름을 쓰는 T자 인물의 기준 자세 보정", () => {
  it("상체 회전까지 적용한 손목 높이와 범위가 서기·대화·팔짱·짝다리·착석·걷기·놀람·지목에 맞는다", () => {
    for (const rig of extendedRigs) {
      const wrist = (id: string) => posedHand(rig, id, "Right", rig.positions.RightHand);
      expect(wrist("relaxed-stand").y).toBeCloseTo(rig.wristHeight, 2);
      expect(wrist("dialogue-explain").z).toBeGreaterThan(0.2);
      expect(Math.abs(wrist("confident-crossed").x)).toBeLessThan(0.08);
      expect(wrist("contrapposto-idle").y).toBeGreaterThan(rig.wristHeight + 0.07);
      expect(wrist("chair-seated").y).toBeGreaterThan(rig.positions.Hips[1]);
      expect(wrist("walk-forward").z).toBeGreaterThan(0.15);
      expect(wrist("surprised-step-back").y).toBeGreaterThan(rig.positions.RightArm[1]);
      expect(wrist("dramatic-point").z).toBeGreaterThan(0.32);
    }
  });

  it("서 있을 때 팔꿈치는 어깨에서 살짝 벌어지고 손끝은 허벅지 옆으로 모인다", () => {
    for (const rig of extendedRigs) {
      for (const side of sides) {
        const elbow = posedElbow(rig, "relaxed-stand", side);
        const tip = posedHand(rig, "relaxed-stand", side, rig.fingertips[side]);
        const gap = Math.abs(elbow.x) - Math.abs(rig.positions[`${side}Arm`][0]);
        expect(gap).toBeGreaterThan(0.025);
        expect(gap).toBeLessThan(0.065);
        expect(Math.abs(tip.x)).toBeLessThan(0.21);
        expect(tip.z).toBeGreaterThan(0);
        expect(tip.y).toBeLessThan(rig.wristHeight - 0.15);
      }
    }
  });

  it("팔짱을 끼면 위아래 손끝이 반대편 팔꿈치의 위와 아래를 감싼다", () => {
    for (const rig of extendedRigs) {
      const id = "confident-crossed";
      const top = posedHand(rig, id, "Left", rig.fingertips.Left);
      const bottom = posedHand(rig, id, "Right", rig.fingertips.Right);
      const left = posedElbow(rig, id, "Left");
      const right = posedElbow(rig, id, "Right");
      expect(top.x).toBeLessThan(-0.15);
      expect(bottom.x).toBeGreaterThan(0.15);
      expect(top.y).toBeGreaterThan(right.y);
      expect(bottom.y).toBeLessThan(left.y);
      expect(top.distanceTo(right)).toBeLessThan(0.125);
      expect(bottom.distanceTo(left)).toBeLessThan(0.095);
    }
  });

  it("상체와 팔의 길이 비율이 달라도 착석한 양손과 허벅지의 접점이 1cm 안에 있다", () => {
    for (const rig of extendedRigs) {
      for (const side of sides) {
        const [hand, trouser] = rig.seatedContacts[side];
        const palm = posedHand(rig, "chair-seated", side, hand);
        const thigh = posedPoint(rig, "chair-seated", trouser, [`${side}UpLeg`, "Hips"]);
        expect(palm.distanceTo(thigh)).toBeLessThan(0.01);
      }
    }
  });

  it("짝다리에서는 왼발을 골반 아래 두고 오른쪽 무릎을 앞으로 굽힌다", () => {
    for (const rig of extendedRigs) {
      const id = "contrapposto-idle";
      const support = posedPoint(rig, id, rig.positions.LeftFoot, ["LeftLeg", "LeftUpLeg", "Hips"]);
      const free = posedPoint(rig, id, rig.positions.RightFoot, ["RightLeg", "RightUpLeg", "Hips"]);
      const knee = posedPoint(rig, id, rig.positions.RightLeg, ["RightUpLeg", "Hips"]);
      expect(Math.abs(support.x - rig.positions.Hips[0])).toBeLessThan(0.08);
      expect(free.x).toBeLessThan(-0.14);
      expect(knee.z).toBeGreaterThan(free.z + 0.035);
    }
  });

  it("정강이 기울기가 다른 두 인물의 발끝이 바닥에 닿고 착석 시 뒤꿈치 높이가 유지된다", () => {
    for (const rig of extendedRigs) {
      const foot = (id: string, point: Point) => posedPoint(rig, id, point, ["RightFoot", "RightLeg", "RightUpLeg", "Hips"]);
      const toe = foot("walk-forward", rig.walkingToe);
      expect(Math.abs(toe.y)).toBeLessThan(0.002);
      // 내디딘 왼발 뒤꿈치의 주된 두 본에 실제 스킨 가중치를 적용한다.
      const shin = posedPoint(rig, "walk-forward", rig.walkingHeel, ["LeftLeg", "LeftUpLeg", "Hips"]);
      const ankle = posedPoint(rig, "walk-forward", rig.walkingHeel, ["LeftFoot", "LeftLeg", "LeftUpLeg", "Hips"]);
      const heel = shin.lerp(ankle, rig.heelFootWeight);
      expect(Math.abs(heel.y - toe.y)).toBeLessThan(0.01);
      expect(heel.z).toBeGreaterThan(toe.z + 0.1);
      expect(Math.abs(foot("surprised-step-back", rig.retreatingToe).y)).toBeLessThan(0.002);
      // 뒤꿈치에는 정강이 가중치가 섞여 있어 발 하나에 고정한 표본에 5mm 오차를 허용한다.
      expect(Math.abs(foot("chair-seated", rig.heel).y - rig.seatedHeight)).toBeLessThan(0.005);
    }
  });

  it("기준 좌표가 없거나 팔을 이미 내린 경우 T자 보정을 적용하지 않는다", () => {
    const rest = new Map<string, Point>([
      ["LeftArm", [0.146, 1.281, -0.044]],
      ["LeftForeArm", [0.221, 1.085, -0.059]],
    ]);
    const lowered = joints.map(joint => {
      const restPosition = rest.get(joint.name);
      return restPosition ? { ...joint, restPosition } : joint;
    });
    expect(buildStagePoseJointOverrides(lowered, preset("relaxed-stand")))
      .toEqual(buildStagePoseJointOverrides(joints, preset("relaxed-stand")));
  });
});

type SkinVertex = readonly [rest: Point, ...weights: (readonly [MeasuredJoint, number])[]];
type ContactPair = readonly [hand: SkinVertex, fabric: SkinVertex];

interface ContactRig extends MeasuredRig {
  readonly seatedLeft: ContactPair;
  readonly seatedRight: ContactPair;
  readonly crossedLeft: ContactPair;
  readonly crossedRight: ContactPair;
  readonly hipLeft: ContactPair;
  readonly hipRight: ContactPair;
  readonly dialogueLeft: ContactPair;
  readonly restRight: ContactPair;
  readonly heel: SkinVertex;
  readonly toe: SkinVertex;
}

// 승마복·제복 등 체형과 옷의 두께가 다른 T자 인물의 기준 관절, 접점과 스킨 가중치.
// 회전이 없는 발끝·어깨는 바로 위의 발·가슴 가중치에 합쳤다.
const contactRigs: readonly ContactRig[] = [
  {
    positions: {
      Hips: [-0.00729, 0.94563, -0.01341], Spine02: [-0.00609, 1.04669, -0.01669],
      Spine: [-0.00365, 1.25187, -0.02335],
      LeftArm: [0.13126, 1.28616, -0.02747], LeftForeArm: [0.31355, 1.24605, -0.03189],
      RightArm: [-0.12761, 1.28251, -0.02772], RightForeArm: [-0.32449, 1.24605, -0.03229],
      LeftHand: [0.52137, 1.2497, -0.02833], RightHand: [-0.53231, 1.2497, -0.02815],
      LeftUpLeg: [0.06431, 0.85769, -0.01341], LeftLeg: [0.09479, 0.50593, 0.04251],
      RightUpLeg: [-0.08137, 0.85623, -0.01341], RightLeg: [-0.11302, 0.49863, 0.04251],
      LeftFoot: [0.11934, 0.1261, -0.04253], RightFoot: [-0.1266, 0.12571, 0.0163],
    },
    orientations: {
      Hips: [-0.01626, -0.00585, -0.00585, 0.99983], Spine02: [-0.01626, -0.00585, -0.00585, 0.99983],
      Spine: [-0.01649, -0.01366, -0.01366, 0.99968],
      LeftArm: [-0.10337, -0.09812, 0.77247, -0.61885], LeftForeArm: [0.21302, 0.20514, -0.66772, 0.68315],
      RightArm: [0.11469, -0.11007, 0.76017, 0.62997], RightForeArm: [0.21397, -0.2042, 0.66742, 0.68343],
      LeftHand: [0.25918, 0.32506, -0.56982, 0.70885], RightHand: [0.26694, -0.31762, 0.56711, 0.71151],
      LeftUpLeg: [0.99491, 0.04643, 0.04643, 0.07645], LeftLeg: [0.99305, 0.02851, 0.02851, -0.11061],
      RightUpLeg: [0.99493, -0.04735, -0.04735, 0.07509], RightLeg: [0.99907, -0.01753, -0.01753, -0.03538],
      LeftFoot: [0.87222, 0.21943, 0.21943, 0.37807], RightFoot: [0.92505, -0.16463, -0.16463, 0.30014],
    },
    seatedLeft: [
      [[0.6801, 1.24734, -0.07273], ["LeftHand", 1]],
      [[0.1133, 0.57758, 0.07929], ["LeftUpLeg", 0.94824], ["LeftLeg", 0.05176]],
    ],
    seatedRight: [
      [[-0.60701, 1.24045, 0.00657], ["RightHand", 0.99512], ["RightForeArm", 0.00488]],
      [[-0.08902, 0.66673, 0.14719], ["RightUpLeg", 0.9729], ["LeftUpLeg", 0.0271]],
    ],
    crossedLeft: [
      [[0.65232, 1.25257, -0.09538], ["LeftHand", 1]],
      [[-0.33386, 1.25329, 0.0013], ["RightForeArm", 0.66984], ["RightArm", 0.33016]],
    ],
    crossedRight: [
      [[-0.68157, 1.24919, -0.07825], ["RightHand", 1]],
      [[0.30905, 1.24562, -0.06494], ["LeftArm", 0.51234], ["LeftForeArm", 0.48766]],
    ],
    hipLeft: [
      [[0.57783, 1.23035, -0.00727], ["LeftHand", 0.97925], ["LeftForeArm", 0.02075]],
      [[0.16381, 0.85906, 0.04825], ["LeftUpLeg", 0.75898], ["Hips", 0.13822], ["RightUpLeg", 0.1028]],
    ],
    hipRight: [
      [[-0.71004, 1.26433, -0.04415], ["RightHand", 1]],
      [[-0.14664, 0.88601, 0.09411], ["RightUpLeg", 0.64845], ["Hips", 0.19654], ["LeftUpLeg", 0.15015], ["Spine02", 0.00487]],
    ],
    dialogueLeft: [
      [[0.58946, 1.23011, 0.00134], ["LeftHand", 1]],
      [[0.16836, 0.83993, 0.02187], ["LeftUpLeg", 0.85713], ["Hips", 0.09136], ["RightUpLeg", 0.05151]],
    ],
    restRight: [
      [[-0.68597, 1.24839, -0.07683], ["RightHand", 1]],
      [[-0.21375, 0.74053, 0.01893], ["RightUpLeg", 1]],
    ],
    heel: [[0.11965, 0.00021, -0.06835], ["LeftFoot", 0.94287], ["LeftLeg", 0.05713]],
    toe: [[-0.14848, 0.01329, 0.17307], ["RightFoot", 1]],
  },
  {
    positions: {
      Hips: [-0.00794, 1.02956, -0.02882], Spine02: [-0.00728, 1.15059, -0.03188],
      Spine: [-0.00595, 1.39633, -0.03808],
      LeftArm: [0.17863, 1.44398, -0.05029], LeftForeArm: [0.38902, 1.38841, -0.05001],
      RightArm: [-0.18657, 1.44398, -0.05153], RightForeArm: [-0.40886, 1.39238, -0.05072],
      LeftHand: [0.64704, 1.38444, -0.04238], RightHand: [-0.65498, 1.38047, -0.02902],
      LeftUpLeg: [0.05927, 0.9362, -0.02882], LeftLeg: [0.08733, 0.56274, 0.01366],
      RightUpLeg: [-0.06976, 0.9354, -0.02882], RightLeg: [-0.09527, 0.55877, 0.01366],
      LeftFoot: [0.08733, 0.13006, -0.01344], RightFoot: [-0.09527, 0.13403, -0.0395],
    },
    orientations: {
      Hips: [-0.01263, -0.00267, -0.00267, 0.99991], Spine02: [-0.01263, -0.00267, -0.00267, 0.99991],
      Spine: [-0.01268, -0.00623, -0.00623, 0.99988],
      LeftArm: [-0.09656, -0.07355, 0.78637, -0.60572], LeftForeArm: [-0.20935, -0.18623, 0.68107, -0.67648],
      RightArm: [0.10784, -0.08342, 0.77552, 0.61642], RightForeArm: [0.22016, -0.15128, 0.68964, 0.67308],
      LeftHand: [0.24924, 0.26481, -0.62099, 0.69435], RightHand: [0.21227, -0.34987, 0.59842, 0.68879],
      LeftUpLeg: [0.99692, 0.03952, 0.03951, 0.05496], LeftLeg: [0.99951, 0, -1e-05, -0.03127],
      RightUpLeg: [0.99723, -0.03563, -0.03565, 0.05479], RightLeg: [0.99806, 0, -2e-05, -0.06221],
      LeftFoot: [0.89586, 0.242, 0.242, 0.28338], RightFoot: [0.89495, -0.21442, -0.21443, 0.32728],
    },
    seatedLeft: [
      [[0.81909, 1.39365, -0.06939], ["LeftHand", 1]],
      [[0.10078, 0.63171, 0.05781], ["LeftUpLeg", 0.95044], ["LeftLeg", 0.04956]],
    ],
    seatedRight: [
      [[-0.84069, 1.3915, -0.03857], ["RightHand", 1]],
      [[-0.09957, 0.62226, 0.05557], ["RightUpLeg", 0.94948], ["RightLeg", 0.04881], ["LeftUpLeg", 0.00171]],
    ],
    crossedLeft: [
      [[0.82222, 1.39095, -0.09917], ["LeftHand", 1]],
      [[-0.40914, 1.38397, 0.00794], ["RightForeArm", 0.50477], ["RightArm", 0.49523]],
    ],
    crossedRight: [
      [[-0.74613, 1.3699, -0.00785], ["RightHand", 0.99683], ["RightForeArm", 0.00317]],
      [[0.49453, 1.39998, -0.10852], ["LeftForeArm", 0.97729], ["LeftArm", 0.02271]],
    ],
    hipLeft: [
      [[0.72811, 1.37577, -0.07205], ["LeftHand", 0.9917], ["LeftForeArm", 0.0083]],
      [[0.19417, 0.90684, 0.01786], ["LeftUpLeg", 0.7626], ["Hips", 0.17781], ["RightUpLeg", 0.05959]],
    ],
    hipRight: [
      [[-0.86159, 1.38973, -0.0388], ["RightHand", 1]],
      [[-0.13222, 1.02063, 0.07618], ["RightUpLeg", 0.37592], ["Hips", 0.35051], ["Spine02", 0.15633], ["LeftUpLeg", 0.11724]],
    ],
    dialogueLeft: [
      [[0.72704, 1.36953, -0.02617], ["LeftHand", 1]],
      [[0.19446, 0.90576, 0.00742], ["LeftUpLeg", 0.77681], ["Hips", 0.16995], ["RightUpLeg", 0.05324]],
    ],
    restRight: [
      [[-0.74033, 1.37881, -0.07734], ["RightHand", 0.98657], ["RightForeArm", 0.01343]],
      [[-0.19179, 0.90509, 0.02176], ["RightUpLeg", 0.7585], ["Hips", 0.1641], ["LeftUpLeg", 0.07741]],
    ],
    heel: [[0.09929, 0.0003, -0.10297], ["LeftFoot", 0.77778], ["LeftLeg", 0.22222]],
    toe: [[-0.14147, 0.01228, 0.18247], ["RightFoot", 1]],
  },
  {
    positions: {
      Hips: [-0.00371, 0.9921, -0.00671], Spine02: [-0.00371, 1.09495, -0.01014],
      Spine: [-0.00371, 1.30378, -0.01711],
      LeftArm: [0.15214, 1.33497, -0.02336], LeftForeArm: [0.34509, 1.29786, -0.02369],
      RightArm: [-0.15214, 1.33497, -0.02409], RightForeArm: [-0.36736, 1.29786, -0.02522],
      LeftHand: [0.57515, 1.30651, -0.02468], RightHand: [-0.59056, 1.30678, -0.02254],
      LeftUpLeg: [0.05413, 0.90186, -0.00671], LeftLeg: [0.07792, 0.54088, 0.04987],
      RightUpLeg: [-0.05902, 0.90037, -0.00671], RightLeg: [-0.08164, 0.53346, 0.04987],
      LeftFoot: [0.06308, 0.14384, -0.0057], RightFoot: [-0.0705, 0.14384, -0.0057],
    },
    orientations: {
      Hips: [-0.01669, 0, 0, 0.99986], Spine02: [-0.01669, 0, 0, 0.99986],
      Spine: [-0.01669, 0, 0, 0.99986],
      LeftArm: [-0.11911, -0.09947, 0.76173, -0.62903], LeftForeArm: [0.21025, 0.22123, -0.66106, 0.68546],
      RightArm: [0.12431, -0.10804, 0.75465, 0.63512], RightForeArm: [0.21633, -0.21692, 0.65821, 0.68768],
      LeftHand: [0.27021, 0.22249, -0.62619, 0.69668], RightHand: [0.26742, -0.20329, 0.63992, 0.69113],
      LeftUpLeg: [0.99583, 0.03534, 0.03533, 0.07632], LeftLeg: [0.99726, -0.01734, -0.01735, -0.06974],
      RightUpLeg: [0.99607, -0.03301, -0.03301, 0.07526], RightLeg: [0.99731, 0.01324, 0.01323, -0.07093],
      LeftFoot: [0.94214, 0.0298, 0.0298, 0.33255], RightFoot: [0.9432, -0.00487, -0.00487, 0.33215],
    },
    seatedLeft: [
      [[0.63637, 1.29531, -0.03999], ["LeftHand", 0.96045], ["LeftForeArm", 0.03955]],
      [[0.10044, 0.70779, 0.11955], ["LeftUpLeg", 0.93774], ["RightUpLeg", 0.06226]],
    ],
    seatedRight: [
      [[-0.6336, 1.29582, -0.02626], ["RightHand", 0.94873], ["RightForeArm", 0.05127]],
      [[-0.09786, 0.71637, 0.12136], ["RightUpLeg", 0.93211], ["LeftUpLeg", 0.06789]],
    ],
    crossedLeft: [
      [[0.72939, 1.29986, -0.07313], ["LeftHand", 1]],
      [[-0.3526, 1.28791, 0.02774], ["RightArm", 0.67155], ["RightForeArm", 0.32845]],
    ],
    crossedRight: [
      [[-0.74925, 1.29908, -0.0754], ["RightHand", 1]],
      [[0.36847, 1.27919, -0.06418], ["LeftForeArm", 0.76582], ["LeftArm", 0.23418]],
    ],
    hipLeft: [
      [[0.63395, 1.27651, 0.012], ["LeftHand", 0.99683], ["LeftForeArm", 0.00317]],
      [[0.17112, 0.87674, 0.06241], ["LeftUpLeg", 0.74794], ["Hips", 0.15486], ["RightUpLeg", 0.0916], ["Spine02", 0.0056]],
    ],
    hipRight: [
      [[-0.75082, 1.30247, -0.0776], ["RightHand", 1]],
      [[-0.16379, 0.93515, 0.0408], ["RightUpLeg", 0.53577], ["Hips", 0.25373], ["LeftUpLeg", 0.11159], ["Spine02", 0.09891]],
    ],
    dialogueLeft: [
      [[0.69818, 1.27321, 0.04216], ["LeftHand", 1]],
      [[0.17992, 0.80067, 0.047], ["LeftUpLeg", 0.93236], ["RightUpLeg", 0.04175], ["Hips", 0.02589]],
    ],
    restRight: [
      [[-0.73869, 1.29801, -0.07558], ["RightHand", 1]],
      [[-0.17617, 0.76793, 0.00317], ["RightUpLeg", 0.98633], ["LeftUpLeg", 0.01367]],
    ],
    heel: [[0.07116, 0.00138, -0.04131], ["LeftFoot", 0.92475], ["LeftLeg", 0.07525]],
    toe: [[-0.06251, 0.01741, 0.18195], ["RightFoot", 1]],
  },
  {
    positions: {
      Hips: [-0.00395, 1.02791, -0.01757], Spine02: [-0.0033, 1.15193, -0.01946],
      Spine: [-0.00197, 1.40374, -0.02331],
      LeftArm: [0.1974, 1.46772, -0.04129], LeftForeArm: [0.40664, 1.42429, -0.03878],
      RightArm: [-0.1895, 1.47167, -0.04154], RightForeArm: [-0.41849, 1.42824, -0.03849],
      LeftHand: [0.65142, 1.43613, -0.02549], RightHand: [-0.66721, 1.43613, -0.02486],
      LeftUpLeg: [0.08392, 0.93348, -0.01757], LeftLeg: [0.12239, 0.55573, 0.03964],
      RightUpLeg: [-0.09182, 0.93348, -0.01757], RightLeg: [-0.13028, 0.55573, 0.03964],
      LeftFoot: [0.16187, 0.1333, -0.02449], RightFoot: [-0.16581, 0.1333, -0.05063],
    },
    orientations: {
      Hips: [-0.00764, -0.00261, -0.00261, 0.99996], Spine02: [-0.00764, -0.00261, -0.00261, 0.99996],
      Spine: [-0.00766, -0.00608, -0.00608, 0.99993],
      LeftArm: [-0.11841, -0.08886, 0.76654, -0.6249], LeftForeArm: [0.23262, 0.20682, -0.64943, 0.6938],
      RightArm: [0.1246, -0.09481, 0.76002, 0.63075], RightForeArm: [0.22907, -0.19898, 0.65703, 0.69011],
      LeftHand: [0.22938, 0.2762, -0.63273, 0.68612], RightHand: [0.28413, -0.31951, 0.54712, 0.71961],
      LeftUpLeg: [0.99445, 0.05429, 0.0543, 0.07195], LeftLeg: [0.99519, 0.04291, 0.04291, -0.07694],
      RightUpLeg: [0.99445, -0.0543, -0.0543, 0.07195], RightLeg: [0.99294, -0.03729, -0.0373, -0.10627],
      LeftFoot: [0.88315, 0.23388, 0.23388, 0.33264], RightFoot: [0.8695, -0.2273, -0.2273, 0.37501],
    },
    seatedLeft: [
      [[0.85628, 1.43799, -0.04203], ["LeftHand", 1]],
      [[0.13226, 0.62328, 0.0897], ["LeftUpLeg", 0.94751], ["LeftLeg", 0.05249]],
    ],
    seatedRight: [
      [[-0.82688, 1.43268, -0.03634], ["RightHand", 1]],
      [[-0.13197, 0.65826, 0.09733], ["RightUpLeg", 1]],
    ],
    crossedLeft: [
      [[0.7478, 1.45829, -0.06832], ["LeftHand", 1]],
      [[-0.54336, 1.40697, -0.00584], ["RightForeArm", 1]],
    ],
    crossedRight: [
      [[-0.83268, 1.43353, -0.03018], ["RightHand", 1]],
      [[0.47926, 1.43491, -0.08717], ["LeftForeArm", 0.91942], ["LeftArm", 0.08058]],
    ],
    hipLeft: [
      [[0.73074, 1.43321, -0.05718], ["LeftHand", 1]],
      [[0.23809, 0.94381, -0.00349], ["LeftUpLeg", 0.47692], ["Hips", 0.29792], ["Spine02", 0.20366], ["RightUpLeg", 0.0215]],
    ],
    hipRight: [
      [[-0.83129, 1.43319, -0.04386], ["RightHand", 1]],
      [[-0.1857, 1.07214, 0.06471], ["Hips", 0.35735], ["Spine02", 0.3913], ["RightUpLeg", 0.25135]],
    ],
    dialogueLeft: [
      [[0.73198, 1.42708, 0.00931], ["LeftHand", 0.98682], ["LeftForeArm", 0.01318]],
      [[0.24001, 0.94169, -0.00085], ["LeftUpLeg", 0.47826], ["Hips", 0.29726], ["Spine02", 0.20273], ["RightUpLeg", 0.02174]],
    ],
    restRight: [
      [[-0.74315, 1.43568, -0.05966], ["RightHand", 0.9917], ["RightForeArm", 0.0083]],
      [[-0.23857, 0.94177, -0.00105], ["RightUpLeg", 0.48083], ["Hips", 0.29816], ["Spine02", 0.18975], ["LeftUpLeg", 0.03127]],
    ],
    heel: [[0.16675, 0.00106, -0.10396], ["LeftFoot", 0.77949], ["LeftLeg", 0.22051]],
    toe: [[-0.21864, 0.00844, 0.18451], ["RightFoot", 1]],
  },
];

const parentJoint: Readonly<Record<MeasuredJoint, MeasuredJoint | null>> = {
  Hips: null, Spine02: "Hips", Spine: "Spine02",
  LeftArm: "Spine", LeftForeArm: "LeftArm", LeftHand: "LeftForeArm",
  RightArm: "Spine", RightForeArm: "RightArm", RightHand: "RightForeArm",
  LeftUpLeg: "Hips", LeftLeg: "LeftUpLeg", LeftFoot: "LeftLeg",
  RightUpLeg: "Hips", RightLeg: "RightUpLeg", RightFoot: "RightLeg",
};

function posedVertex(rig: ContactRig, id: string, [point, ...weights]: SkinVertex) {
  const result = new Vector3();
  for (const [bone, weight] of weights) {
    const chain: MeasuredJoint[] = [];
    let current: MeasuredJoint | null = bone;
    while (current) {
      chain.push(current);
      current = parentJoint[current];
    }
    result.addScaledVector(posedPoint(rig, id, point, chain), weight);
  }
  return result;
}

function contactGap(rig: ContactRig, id: string, [hand, fabric]: ContactPair) {
  return posedVertex(rig, id, hand).sub(posedVertex(rig, id, fabric));
}

describe("어깨와 골반의 너비, 팔다리의 비율이 다른 T자 인물의 접점", () => {
  it("자연 서기와 대화 자세에서 내린 손이 겉옷의 바깥선을 따른다", () => {
    for (const rig of contactRigs) {
      const left = contactGap(rig, "dialogue-explain", rig.dialogueLeft);
      const right = contactGap(rig, "relaxed-stand", rig.restRight);
      expect(left.x).toBeGreaterThan(-0.002);
      expect(right.x).toBeLessThan(0.006);
    }
  });

  it("착석한 양손이 옷자락에 파묻히거나 허벅지에서 뜨지 않는다", () => {
    for (const rig of contactRigs) {
      for (const pair of [rig.seatedLeft, rig.seatedRight]) {
        const gap = contactGap(rig, "chair-seated", pair);
        expect(gap.y).toBeGreaterThan(-0.006);
        expect(gap.length()).toBeLessThan(0.015);
      }
    }
  });

  it("팔짱을 낀 손이 반대편 소매에 닿는다", () => {
    for (const rig of contactRigs) {
      for (const pair of [rig.crossedLeft, rig.crossedRight]) {
        expect(contactGap(rig, "confident-crossed", pair).length()).toBeLessThan(0.01);
      }
    }
  });

  it("짝다리에서는 내린 손이 바지 밖에 있고 반대편 손은 허리에 닿는다", () => {
    for (const rig of contactRigs) {
      expect(contactGap(rig, "contrapposto-idle", rig.hipLeft).x).toBeGreaterThan(-0.005);
      expect(contactGap(rig, "contrapposto-idle", rig.hipRight).length()).toBeLessThan(0.012);
    }
  });

  it("걸음을 내디딘 앞발 뒤꿈치와 뒷발 발끝이 같은 바닥을 짚는다", () => {
    for (const rig of contactRigs) {
      const heel = posedVertex(rig, "walk-forward", rig.heel);
      const toe = posedVertex(rig, "walk-forward", rig.toe);
      expect(Math.abs(heel.y - toe.y)).toBeLessThan(0.008);
      expect(heel.z).toBeGreaterThan(toe.z + 0.12);
    }
  });

  it("기준 좌표의 단위와 원점을 바꿔도 같은 보정을 반복 적용한다", () => {
    for (const rig of contactRigs) {
      const points = new Map(Object.entries(rig.positions));
      const atScale = (scale: number) => joints.map(joint => {
        const position = points.get(joint.name);
        if (!position) return joint;
        const [x, y, z] = position;
        return { ...joint, restPosition: [scale * x, scale * y + 4, scale * z - 3] as const };
      });
      for (const id of ["relaxed-stand", "dialogue-explain", "chair-seated", "confident-crossed", "contrapposto-idle", "walk-forward"]) {
        const unit = buildStagePoseJointOverrides(atScale(1), preset(id));
        const scaled = buildStagePoseJointOverrides(atScale(100), preset(id));
        expect(unit.length).toBe(scaled.length);
        for (const joint of unit) {
          const target = scaled.find(item => item.jointKey === joint.jointKey);
          joint.rotation.forEach((value, index) => expect(target?.rotation[index]).toBeCloseTo(value, 8));
        }
        expect(buildStagePoseJointOverrides(atScale(1), preset(id))).toEqual(unit);
      }
    }
  });
});
