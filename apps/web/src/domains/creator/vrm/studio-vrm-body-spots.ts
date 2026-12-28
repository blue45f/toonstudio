import { Matrix4, Quaternion, Vector3 } from "three";

import { depthOnStudioVrmTriangle, STUDIO_VRM_TORSO, visitStudioVrmTrianglesInPose } from "./studio-vrm-body-surface";

import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/**
 * 손을 대는 몸의 자리. 눈썹 끝과 귀는 대는 손과 같은 쪽, 가슴은 앞가슴에서 반대쪽으로 조금 치우친 곳이다. 위팔과 팔꿈치는 반대쪽
 * 팔의 앞면으로, 위팔은 한가운데이고 팔꿈치는 바로 위다. 무릎은 대는 손과 같은 쪽이다.
 */
export type StudioVrmBodySpot = "chin" | "mouth" | "brow" | "ear" | "chest" | "upperArm" | "elbow" | "knee";

type Triangle = readonly [Vector3, Vector3, Vector3];

const HEAD: ReadonlySet<VRMHumanBoneName> = new Set<VRMHumanBoneName>(["head"]);

/** (x, y) 자리에서 가장 앞에 나온 살갗. 아무것도 없으면 null이다. */
function frontmost(triangles: readonly Triangle[], x: number, y: number): Vector3 | null {
  let front: number | null = null;
  for (const [a, b, c] of triangles) {
    const depth = depthOnStudioVrmTriangle(a, b, c, x, y);
    if (depth !== null && (front === null || depth > front)) front = depth;
  }
  return front === null ? null : new Vector3(x, y, front);
}

/**
 * 얼굴 한가운데를 자른 옆모습에서 턱을 찾는다. 턱은 앞아래 45°로 가장 튀어나온 점이다. 코나 모자챙은 더 앞에 있어도 그보다 더
 * 위에 있고, 목은 더 아래에 있어도 그보다 더 뒤에 있다. `top`은 옆모습에서 가장 높은 곳이다.
 */
function findChin(triangles: readonly Triangle[], middle: number): { readonly chin: Vector3; readonly top: number } | null {
  let chin: Vector3 | null = null;
  let top = Number.NEGATIVE_INFINITY;
  for (const [a, b, c] of triangles) {
    for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
      const before = from.x - middle;
      const after = to.x - middle;
      if (before * after > 0) continue;
      const point = before === after ? from : from.clone().lerp(to, before / (before - after));
      top = Math.max(top, point.y);
      if (!chin || point.z - point.y > chin.z - chin.y) chin = point;
    }
  }
  return chin && { chin, top };
}

const jointAt = (posed: VRM, bone: VRMHumanBoneName) => posed.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3());

/** 위팔에 수직이면서 가장 앞을 보는 쪽. */
function frontOfArm(posed: VRM, arm: "left" | "right"): Vector3 {
  const down = jointAt(posed, `${arm}LowerArm`).sub(jointAt(posed, `${arm}UpperArm`)).normalize();
  return new Vector3(0, 0, 1).addScaledVector(down, -down.z).normalize();
}

/** 접은 무릎이 튀어나온 쪽. 허벅지와 정강이가 무릎에서 만나며 벌린 각의 바깥쪽 한가운데다. */
function outOfKnee(posed: VRM, leg: "left" | "right"): Vector3 {
  const [hip, knee, ankle] = [jointAt(posed, `${leg}UpperLeg`), jointAt(posed, `${leg}LowerLeg`), jointAt(posed, `${leg}Foot`)];
  return knee.clone().sub(hip).normalize().add(knee.sub(ankle).normalize()).normalize();
}

/** 앞(+Z)을 보던 얼굴이 지금 보는 쪽으로 돌아간 회전. */
const turnOfFace = (posed: VRM) => (
  posed.humanoid.getNormalizedBoneNode("head")!.getWorldQuaternion(new Quaternion()).multiply(posed.scene.getWorldQuaternion(new Quaternion()).invert())
);

function findFaceSpot(vrm: VRM, posed: VRM, spot: "chin" | "mouth" | "brow" | "ear", side: 1 | -1): Vector3 | null {
  const head = posed.humanoid.getNormalizedBoneNode("head")!;
  // 고개를 어떻게 돌렸든 얼굴이 앞(+Z)을 보는 좌표로 옮겨 찾는다.
  const toWorld = new Matrix4().makeRotationFromQuaternion(turnOfFace(posed)).setPosition(head.getWorldPosition(new Vector3()));
  const toFace = toWorld.clone().invert();
  const triangles: Triangle[] = [];
  visitStudioVrmTrianglesInPose(vrm, posed, HEAD, (a, b, c) => { triangles.push([a, b, c]); }, toFace);
  const [left, right] = (["leftEye", "rightEye"] as const).map((bone) => (
    posed.humanoid.getNormalizedBoneNode(bone)?.getWorldPosition(new Vector3()).applyMatrix4(toFace)
  ));
  const eyes = left && right ? { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2, apart: Math.abs(left.x - right.x) } : null;
  const middle = eyes?.x ?? 0;
  const profile = findChin(triangles, middle);
  if (!profile) return null;
  const { chin, top } = profile;
  if (spot === "chin") return chin.clone().applyMatrix4(toWorld);

  // 눈 뼈가 없는 캐릭터는 눈이 턱과 정수리 사이의 45% 높이에 있다고 본다.
  const eyeHeight = eyes ? eyes.y - chin.y : (top - chin.y) * 0.45;
  if (spot === "ear") {
    // 귀 쪽에서 본 모습으로 돌려 가장 바깥에 나온 살갗을 찾는다.
    const seen = triangles.map((triangle) => triangle.map(({ x, y, z }) => new Vector3(-side * z, y, side * x)) as unknown as Triangle);
    const ear = frontmost(seen, 0, chin.y + eyeHeight * 0.75);
    return ear && new Vector3(side * ear.z, ear.y, 0).applyMatrix4(toWorld);
  }
  if (spot === "mouth") return frontmost(triangles, middle, chin.y + eyeHeight * 0.28)?.applyMatrix4(toWorld) ?? null;
  // 뾰족한 모자를 쓰면 모자 끝을 정수리로 보아 눈썹을 너무 높이 잡는다. 거기에 아무것도 없으면 내려가며 처음 만나는 모자챙이나 이마를 쓴다.
  const browX = middle + side * (eyes ? eyes.apart * 0.8 : eyeHeight * 0.5);
  for (let height = 1.3; height > 0.5; height -= 0.1) {
    const brow = frontmost(triangles, browX, chin.y + eyeHeight * height);
    if (brow) return brow.applyMatrix4(toWorld);
  }
  return null;
}

function findChestSpot(vrm: VRM, posed: VRM, side: 1 | -1): Vector3 | null {
  const at = (bone: VRMHumanBoneName) => posed.humanoid.getNormalizedBoneNode(bone)?.getWorldPosition(new Vector3());
  const [left, right] = [at("leftUpperArm")!, at("rightUpperArm")!];
  const low = at("upperChest") ?? at("chest") ?? at("spine")!;
  const triangles: Triangle[] = [];
  visitStudioVrmTrianglesInPose(vrm, posed, STUDIO_VRM_TORSO, (a, b, c) => { triangles.push([a, b, c]); });
  const shoulders = (left.y + right.y) / 2;
  const x = (left.x + right.x) / 2 - side * Math.abs(left.x - right.x) * 0.1;
  const hips = at("hips")!.y;
  // 머리가 가슴 앞을 덮은 캐릭터는 그 높이에 앞가슴이 없고 등만 있다. 가슴 뼈보다 앞에 살갗이 나올 때까지 내려간다.
  for (let y = low.y + (shoulders - low.y) * 0.45; y > hips; y -= (shoulders - hips) * 0.05) {
    const skin = frontmost(triangles, x, y);
    if (skin && skin.z > low.z) return skin;
  }
  return null;
}

/**
 * 어깨에서 팔꿈치까지 `along`만큼 내려간 자리에서 위팔의 가장 앞에 나온 곳. 소매는 어깨 뼈에, 팔꿈치 둘레의 살갗은 아래팔 뼈에 묶인
 * 캐릭터가 있어 함께 본다.
 */
function findArmSpot(vrm: VRM, posed: VRM, arm: "left" | "right", along: number): Vector3 | null {
  const [shoulder, elbow] = [jointAt(posed, `${arm}UpperArm`), jointAt(posed, `${arm}LowerArm`)];
  // 팔을 세로로 세우고 그 팔의 앞면이 앞(+Z)을 보는 좌표로 옮겨 찾는다.
  const front = frontOfArm(posed, arm);
  const down = elbow.clone().sub(shoulder).normalize();
  const toWorld = new Matrix4().makeBasis(down.clone().cross(front), down, front).setPosition(shoulder.lerp(elbow, along));
  const parts = new Set<VRMHumanBoneName>([`${arm}Shoulder`, `${arm}UpperArm`, `${arm}LowerArm`]);
  const triangles: Triangle[] = [];
  visitStudioVrmTrianglesInPose(vrm, posed, parts, (a, b, c) => { triangles.push([a, b, c]); }, toWorld.clone().invert());
  return frontmost(triangles, 0, 0)?.applyMatrix4(toWorld) ?? null;
}

function findKneeSpot(vrm: VRM, posed: VRM, leg: "left" | "right"): Vector3 | null {
  const toWorld = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), outOfKnee(posed, leg)))
    .setPosition(jointAt(posed, `${leg}LowerLeg`));
  const triangles: Triangle[] = [];
  visitStudioVrmTrianglesInPose(vrm, posed, new Set<VRMHumanBoneName>([`${leg}UpperLeg`, `${leg}LowerLeg`]), (a, b, c) => { triangles.push([a, b, c]); }, toWorld.clone().invert());
  return frontmost(triangles, 0, 0)?.applyMatrix4(toWorld) ?? null;
}

/** +Z를 보고 선 `posed`의 자세에서 `hand`를 댈 몸의 자리(장면 좌표). 그 자리에 살갗이 없는 캐릭터는 null이다. */
export function findStudioVrmBodySpotInPose(
  vrm: VRM,
  posed: VRM,
  spot: StudioVrmBodySpot,
  hand: "leftHand" | "rightHand",
): Vector3 | null {
  const side = hand === "leftHand" ? 1 : -1;
  if (spot === "chest") return findChestSpot(vrm, posed, side);
  if (spot === "knee") return findKneeSpot(vrm, posed, side === 1 ? "left" : "right");
  if (spot === "upperArm" || spot === "elbow") return findArmSpot(vrm, posed, side === 1 ? "right" : "left", spot === "elbow" ? 0.9 : 0.5);
  return findFaceSpot(vrm, posed, spot, side);
}

/** 손을 얹거나 기대는 몸. 팔은 손의 반대쪽, 무릎은 같은 쪽이다. */
export type StudioVrmHandSupport = "arm" | "chest" | "waist" | "knee" | "head";

/** 그 몸의 앞면이 바라보는 쪽(장면 좌표). 얹은 손은 이쪽에 있다. */
export function studioVrmHandSupportFront(posed: VRM, support: StudioVrmHandSupport, hand: "leftHand" | "rightHand"): Vector3 {
  const [side, other] = hand === "leftHand" ? ["left", "right"] as const : ["right", "left"] as const;
  if (support === "knee") return outOfKnee(posed, side);
  if (support === "arm") return frontOfArm(posed, other);
  const front = new Vector3(0, 0, 1);
  return support === "head" ? front.applyQuaternion(turnOfFace(posed)) : front;
}
