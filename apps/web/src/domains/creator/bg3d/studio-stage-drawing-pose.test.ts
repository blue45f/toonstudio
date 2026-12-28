import {
  BufferAttribute, BufferGeometry, DoubleSide, Group, Matrix4, Quaternion, Ray, SkinnedMesh, Vector3, type Object3D,
} from "three";
import { computeBoundsTree, MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";

import { solveStudioMannequinDuoPlacement } from "../scene-3d/studio-mannequin-duo-composition";
import { computeStudioMannequinJointFrames, studioMannequinMat3Apply } from "../scene-3d/studio-mannequin-forward-kinematics";
import {
  buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, type StudioMannequinJointId,
} from "../scene-3d/studio-mannequin-model";
import { createStudioMannequinRestPose, findStudioMannequinPosePreset } from "../scene-3d/studio-mannequin-poses";
import { resolveStudioMannequinLibraryPresetPose } from "../scene-3d/studio-mannequin-preset-application";
import {
  highFiveHands, relaxedMannequinHands, resolveStudioMannequinLibraryHandState,
} from "../scene-3d/use-studio-mannequin-hand-pose";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { transferDrawingPose } from "./studio-stage-drawing-pose";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { readStageHand, stageHandRig, STAGE_OPEN_HAND } from "./studio-stage-hand-values";
import { STAGE_VICTORY_HAND } from "./studio-stage-illustrated-hands";
import { STAGE_POINTING_HAND, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";
import { WEBTOON_STAGE_CAST } from "./studio-stage-webtoon-scenes";

type Drawing = Parameters<typeof transferDrawingPose>[0];
type Side = "Left" | "Right";
const rest = { pose: createStudioMannequinRestPose(), hands: relaxedMannequinHands() };
const body = STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS;
function poseOf(id: string) {
  const preset = findStudioMannequinPosePreset(id);
  if (!preset) throw new Error(id);
  return resolveStudioMannequinLibraryPresetPose(preset, body, rest.pose);
}
const pair = solveStudioMannequinDuoPlacement({ presetId: "couple-high-five", leadPose: poseOf("couple-high-five") });
function highFive(figure: "lead" | "partner") {
  const hands = highFiveHands(pair, figure);
  if (!hands) throw new Error("두 사람의 맞닿은 손을 펼칠 수 없습니다.");
  return { pose: figure === "lead" ? pair.leadPose : pair.partnerPose, hands };
}
function gesture(id: string) {
  const hands = resolveStudioMannequinLibraryHandState(id);
  if (!hands) throw new Error(id);
  return hands;
}
const drawings = {
  rest, stand: { ...rest, pose: poseOf("stand") }, chair: { ...rest, pose: poseOf("sit-chair") },
  lead: highFive("lead"), partner: highFive("partner"),
  fist: { ...rest, hands: gesture("fist") }, open: { ...rest, hands: gesture("open") },
};

function bone(root: Object3D, name: string) {
  const node = root.getObjectByName("mixamorig" + name);
  if (!node) throw new Error(name);
  return node;
}
function point(root: Object3D, name: string) {
  return bone(root, name).getWorldPosition(new Vector3());
}
function palm(root: Object3D, side: Side) {
  const wrist = point(root, side + "Hand");
  const middle = point(root, side + "HandMiddle1").sub(wrist);
  const across = point(root, side + "HandIndex1").sub(point(root, side + "HandPinky1"));
  const normal = middle.cross(across).normalize().multiplyScalar(side === "Left" ? 1 : -1);
  const tip = point(root, side + "HandMiddle4").sub(wrist);
  return { wrist, tip, normal };
}

function transfer(drawing: Drawing, root: Object3D) {
  const pose = transferDrawingPose(drawing, root);
  if (!pose) throw new Error("인형 자세를 배역에 적용할 수 없습니다.");
  expect(pose.joints).toHaveLength(49);
  expect(new Set(pose.joints.map(turn => turn.jointKey)).size).toBe(49);
  return pose;
}

// 실제 스키닝 후 손 삼각형과 몸·옷 삼각형 사이의 거리를 잰다. 손목과 이어진 소매는 제외한다.
function checkHands(root: Object3D, label: string) {
  const skin = root.getObjectByProperty("isSkinnedMesh", true);
  if (!(skin instanceof SkinnedMesh) || !skin.geometry.index) throw new Error("배역의 스킨이 필요합니다.");
  const { position, skinIndex, skinWeight } = skin.geometry.attributes;
  const index = skin.geometry.index.array;
  const regions = skin.skeleton.bones.map(joint => /LeftHand/u.test(joint.name) ? 1 : /RightHand/u.test(joint.name) ? 2
    : /(?:Shoulder|Arm)/u.test(joint.name) ? 3 : 0);
  const triangles: number[][] = [[], [], []];
  const parts = new Uint8Array(position.count);
  const vertices = new BufferAttribute(new Float32Array(position.count * 3), 3);
  const vertex = new Vector3();
  for (let i = 0; i < position.count; i++) {
    let main = 0;
    for (let j = 1; j < 4; j++) if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, main)) main = j;
    parts[i] = regions[skinIndex.getComponent(i, main)];
    skin.getVertexPosition(i, vertex).applyMatrix4(skin.matrixWorld);
    vertices.setXYZ(i, vertex.x, vertex.y, vertex.z);
  }
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    if (parts[a] === parts[b] && parts[a] === parts[c]) triangles[parts[a]]?.push(a, b, c);
  }
  const [torso, left, right] = triangles.map(indices => {
    expect(indices.length).toBeGreaterThan(0);
    return new BufferGeometry().setAttribute("position", vertices).setIndex(indices);
  });
  const surface = new MeshBVH(torso);
  for (const [side, hand, sign] of [["Left", left, 1], ["Right", right, -1]] as const) {
    computeBoundsTree.call(hand);
    const gap = surface.closestPointToGeometry(hand, new Matrix4(), undefined, undefined, 0, 0.002);
    expect(gap?.distance ?? Infinity, label + side).toBeGreaterThan(0.0005);
    // 손이 통째로 옷 안에 들어가면 표면끼리 만나지 않아도 옆에서 보이지 않는다.
    if (label === "stand" || label === "rest") {
      const ray = new Ray(point(root, side + "HandMiddle1"), new Vector3(sign, 0, 0));
      expect(surface.raycastFirst(ray, DoubleSide), label + side).toBeNull();
    }
  }
}

function checkHighFive(root: Object3D, side: Side) {
  const { wrist, tip, normal } = palm(root, side);
  const shoulder = point(root, side + "Arm");
  expect(wrist.y).toBeGreaterThan(shoulder.y);
  expect(wrist.z).toBeGreaterThan(shoulder.z + 0.1);
  expect(wrist.x * (side === "Left" ? 1 : -1)).toBeGreaterThan(0.1);
  expect(tip.normalize().y).toBeGreaterThan(0.8);
  expect(normal.z).toBeGreaterThan(0.93);
  const other = side === "Left" ? "Right" : "Left";
  expect(point(root, other + "Hand").y).toBeLessThan(point(root, "Spine2").y);
}

describe.each(["desktop", "mobile"] as const)("데생 인형에서 웹툰 배역으로 · %s", profile => {
  it.each(WEBTOON_STAGE_CAST)("%s의 선 자세·앉은 자세와 두 방향 하이파이브에서 손과 옷을 분리한다", async name => {
    const { root, entry } = await loadStageActor(name, profile);
    prepareStageHandSurface(root, "sha256:" + entry.sha256);
    const controls = createStudioBg3dThreePoseController(root);
    expect(controls.joints).toHaveLength(65);
    for (const [kind, value] of Object.entries(drawings)) {
      const result = transfer(value, root);
      controls.applyFromRestPose(result);
      root.updateMatrixWorld(true);
      checkHands(root, kind);
      if (kind === "lead" || kind === "partner") checkHighFive(root, kind === "lead" ? "Right" : "Left");
      if (kind === "rest" || kind === "stand") {
        for (const side of ["Left", "Right"] as const) {
          const ankle = point(root, side + "Foot");
          const toe = point(root, side + "ToeBase");
          expect(toe.z).toBeGreaterThan(ankle.z + 0.05);
          expect(ankle.y).toBeLessThan(point(root, side + "Leg").y);
          expect(ankle.x * (side === "Left" ? 1 : -1)).toBeGreaterThan(0);
        }
      }
      controls.restoreRestPose();
    }
  });
});

const manual: Drawing = {
  pose: {
    pelvisOffset: [0.7, -0.08, 0.2],
    joints: {
      pelvis: [0.08, 0.26, 0.04], spine: [0.18, -0.06, -0.09], chest: [-0.06, -0.18, 0.03],
      neck: [0.12, 0.35, 0.16], head: [-0.18, 0.28, 0.06],
      leftShoulder: [0.08, -0.24, 0.13], leftUpperArm: [-0.42, 0.12, 1.56],
      leftLowerArm: [-0.36, 0.48, 0], leftHand: [0.26, 0.12, 0.3],
      rightShoulder: [-0.14, 0.18, 0.08], rightUpperArm: [-0.8, 0.11, -1.4],
      rightLowerArm: [-0.62, -0.35, 0], rightHand: [-0.24, -0.17, 0.16],
      leftUpperLeg: [-0.62, -0.08, 0.29], leftLowerLeg: [0.25, 0.12, 0.04], leftFoot: [0.32, 0.1, 0.08],
      rightUpperLeg: [0.28, 0.14, -0.18], rightLowerLeg: [0.44, -0.05, 0], rightFoot: [-0.15, -0.08, 0],
    },
  },
  hands: {
    fingerPose: { left: { thumb: [80, 40, 25], index: [0, 85, 0], little: [34, 0, 0] }, right: { index: [0, 0, 90] } },
    leftSplayDeg: { index: 13 }, rightSplayDeg: { index: -8 },
  },
};

describe.each(["sian", "eunha"] as const)("기준축이 다른 배역 · %s", name => {
  it("수동 자세를 저장하고 열어도 몸통, 양팔, 무릎, 발과 시선이 인형의 관절 방향을 따른다", async () => {
    const { root, entry } = await loadStageActor(name, "desktop");
    const controls = createStudioBg3dThreePoseController(root);
    const source = structuredClone(manual);
    const pose = transfer(source, root);
    expect(source).toEqual(manual);
    const [saved] = reopenStageActors([{ ...createBgCustomModelInstance(entry.id, 0), pose }], [entry]);
    const frames = computeStudioMannequinJointFrames(buildStudioMannequinSpec(body), source.pose);
    const direction = (id: StudioMannequinJointId, axis: readonly [number, number, number]) => {
      const frame = frames.get(id);
      if (!frame) throw new Error(id);
      return new Vector3(...studioMannequinMat3Apply(frame.rotation, axis));
    };
    controls.applyFromRestPose(saved.pose);
    root.updateMatrixWorld(true);
    for (const [id, joint] of [
      ["pelvis", "Hips"], ["spine", "Spine"], ["chest", "Spine2"], ["neck", "Neck"], ["head", "Head"],
      ["leftShoulder", "LeftShoulder"], ["rightShoulder", "RightShoulder"], ["leftFoot", "LeftFoot"], ["rightFoot", "RightFoot"],
    ] as const) {
      const node = bone(root, joint);
      const basis = controls.joints.find(item => item.name === node.name)?.restWorldRotation;
      if (!basis) throw new Error(joint);
      const delta = node.getWorldQuaternion(new Quaternion()).multiply(new Quaternion(...basis).invert());
      for (const axis of [[0, 1, 0], [0, 0, 1]] as const) {
        expect(new Vector3(...axis).applyQuaternion(delta).distanceTo(direction(id, axis)), id).toBeLessThan(1e-5);
      }
    }
    for (const [id, joint, child] of [
      ["leftUpperArm", "LeftArm", "LeftForeArm"], ["leftLowerArm", "LeftForeArm", "LeftHand"],
      ["rightUpperArm", "RightArm", "RightForeArm"], ["rightLowerArm", "RightForeArm", "RightHand"],
      ["leftUpperLeg", "LeftUpLeg", "LeftLeg"], ["leftLowerLeg", "LeftLeg", "LeftFoot"],
      ["rightUpperLeg", "RightUpLeg", "RightLeg"], ["rightLowerLeg", "RightLeg", "RightFoot"],
    ] as const) {
      const axis = point(root, child).sub(point(root, joint)).normalize();
      expect(axis.distanceTo(direction(id, [0, -1, 0])), id).toBeLessThan(1e-5);
    }
    for (const [id, side] of [["leftHand", "Left"], ["rightHand", "Right"]] as const) {
      expect(palm(root, side).normal.dot(direction(id, [0, 0, 1])), id).toBeGreaterThan(0.93);
    }
  });

  it("엄지와 소지를 포함해 직접 편집한 마디만 굽히고, 왼손과 오른손의 벌림 부호를 보존한다", async () => {
    const { root } = await loadStageActor(name, "mobile");
    const controls = createStudioBg3dThreePoseController(root);
    const pose = transfer(manual, root);
    const closed = gesture("fist");
    const fist = transfer({ ...manual, hands: closed }, root);
    const turn = (joint: string, layer = pose) => {
      const key = controls.joints.find(item => item.name === "mixamorig" + joint)?.key;
      const offset = layer.joints.find(item => item.jointKey === key);
      if (!offset) throw new Error(joint);
      return new Quaternion(...offset.rotationOffset);
    };
    const identity = new Quaternion();
    for (const [joint, bend] of [
      ["LeftHandThumb1", 0.8], ["LeftHandThumb2", 0.4], ["LeftHandThumb3", 0.25],
      ["LeftHandPinky1", 0.34], ["LeftHandPinky2", 0], ["LeftHandPinky3", 0],
      ["LeftHandIndex2", 0.85], ["LeftHandIndex3", 0], ["RightHandIndex2", 0], ["RightHandIndex3", 0.9],
      ["RightHandThumb1", 0], ["RightHandPinky1", 0], ["RightHandMiddle2", 0],
    ] as const) {
      const full = turn(joint, fist);
      expect(full.angleTo(identity), joint).toBeGreaterThan(0.01);
      expect(turn(joint).angleTo(identity.clone().slerp(full, bend)), joint).toBeLessThan(1e-5);
    }
    controls.applyFromRestPose(transfer({ ...manual, hands: rest.hands }, root));
    root.updateMatrixWorld(true);
    const index = (side: Side) => point(root, side + "HandIndex2").sub(point(root, side + "HandIndex1")).normalize();
    const before = { Left: index("Left"), Right: index("Right") };
    controls.applyFromRestPose(pose);
    root.updateMatrixWorld(true);
    for (const [side, direction] of [["Left", 1], ["Right", -1]] as const) {
      const across = point(root, side + "HandIndex1").sub(point(root, side + "HandPinky1")).normalize();
      expect(index(side).sub(before[side]).dot(across) * direction).toBeGreaterThan(0.08);
    }
  });

  it("브이·가리키기·펼침·주먹은 기존 손가락 조절기로 다시 읽을 수 있다", async () => {
    const { root } = await loadStageActor(name, "mobile");
    const { joints } = createStudioBg3dThreePoseController(root);
    const fist = STUDIO_STAGE_HAND_POSE_PRESETS.find(value => value.id === "closed-fist")?.spec;
    for (const [id, expected] of [
      ["peace", STAGE_VICTORY_HAND], ["point", STAGE_POINTING_HAND], ["open", STAGE_OPEN_HAND], ["fist", fist],
    ] as const) {
      const hands = gesture(id);
      if (!expected) throw new Error(id);
      const pose = transfer({ ...rest, hands }, root);
      for (const side of ["left", "right"] as const) {
        const rig = stageHandRig(joints, side, true);
        if (!rig) throw new Error(side);
        expect(readStageHand(rig, pose.joints).values, id).toEqual(expected);
      }
    }
  });
});

it("인형 이동량과 배역의 장면 변환은 한 번 더 적용하지 않고 원본 뼈를 바꾸지 않는다", async () => {
  const { root } = await loadStageActor("dahye", "desktop");
  const controls = createStudioBg3dThreePoseController(root);
  const snapshot = () => controls.joints.map(({ name }) => root.getObjectByName(name)?.quaternion.toArray());
  const before = snapshot();
  const original = transfer(manual, root);
  root.rotation.y = 1.16;
  root.scale.setScalar(1.3);
  root.position.set(2, 0.8, -3);
  const moved = transfer({ ...manual, pose: { ...manual.pose, pelvisOffset: [0, 0, 0] } }, root);
  expect(snapshot()).toEqual(before);
  for (const [i, turn] of original.joints.entries()) {
    const after = moved.joints[i];
    expect(turn.jointKey).toBe(after.jointKey);
    expect(new Quaternion(...turn.rotationOffset).angleTo(new Quaternion(...after.rotationOffset))).toBeLessThan(1e-5);
  }
});

it("잘못된 회전이나 손가락 수치, 누락·중복·길이 0인 뼈에서 부분 자세를 만들지 않는다", async () => {
  const { root } = await loadStageActor("sian", "mobile");
  expect(transferDrawingPose(manual, new Group())).toBeNull();
  expect(transferDrawingPose({ ...manual, pose: { ...manual.pose, joints: { head: [NaN, 0, 0] } } }, root)).toBeNull();
  expect(transferDrawingPose({ ...rest, hands: { ...rest.hands, leftSplayDeg: { thumb: Infinity } } }, root)).toBeNull();
  expect(transferDrawingPose({
    ...rest, hands: { ...rest.hands, fingerPose: { right: { index: [25, 103, 0] } } },
  }, root)).toBeNull();
  const tip = bone(root, "LeftHandThumb4");
  tip.name = "mixamorigLeftHandPinky4";
  expect(transferDrawingPose(manual, root)).toBeNull();
  tip.name = "mixamorigLeftHandThumb4";
  tip.position.setScalar(0);
  expect(transferDrawingPose(manual, root)).toBeNull();
});
