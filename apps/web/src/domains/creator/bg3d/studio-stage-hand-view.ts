import { Line3, SkinnedMesh, Vector3, type Object3D } from "three";

import { readStagePortraitRig } from "./studio-bg3d-portrait-framing";

type Side = "left" | "right";

function joints(root: Object3D, side: Side) {
  const rig = readStagePortraitRig(root);
  if (rig) {
    const wrist = rig.getRawBoneNode(`${side}Hand`);
    if (!wrist || !belongsTo(wrist, root)) return null;
    const other = side === "left" ? "right" : "left";
    return {
      wrist,
      index: rig.getRawBoneNode(`${side}IndexProximal`),
      middle: rig.getRawBoneNode(`${side}MiddleProximal`),
      ring: rig.getRawBoneNode(`${side}RingProximal`),
      little: rig.getRawBoneNode(`${side}LittleProximal`),
      opposite: rig.getRawBoneNode(`${other}Hand`),
      oppositeMiddle: rig.getRawBoneNode(`${other}MiddleProximal`),
      hips: rig.getRawBoneNode("hips"),
      head: rig.getRawBoneNode("head"),
    };
  }
  // 기본 배역은 화면용 보조 본이나 같은 이름의 소품 대신 스킨에 묶인 관절을 쓴다.
  const skins: SkinnedMesh[] = [];
  root.traverseVisible(node => { if (node instanceof SkinnedMesh) skins.push(node); });
  const bones = skins[0]?.skeleton?.bones;
  if (skins.length !== 1 || !bones) return null;
  const named = new Map(bones.map(bone => [bone.name.replace(/^mixamorig:?/u, ""), bone]));
  if (named.size !== bones.length) return null;
  const hand = side === "left" ? "LeftHand" : "RightHand";
  const other = side === "left" ? "RightHand" : "LeftHand";
  return {
    wrist: named.get(hand),
    index: named.get(hand + "Index1"),
    middle: named.get(hand + "Middle1"),
    ring: named.get(hand + "Ring1"),
    little: named.get(hand + "Pinky1"),
    opposite: named.get(other),
    oppositeMiddle: named.get(other + "Middle1"),
    hips: named.get("Hips"),
    head: named.get("Head"),
  };
}

function belongsTo(child: Object3D, ancestor: Object3D) {
  // 손목과 첫마디 사이에 손허리뼈가 있는 모델도 있다.
  for (let node = child.parent; node; node = node.parent) if (node === ancestor) return true;
  return false;
}

const point = (node: Object3D) => new Vector3().setFromMatrixPosition(node.matrixWorld);

/** 손 중심에서 카메라를 향하는 월드 단위벡터. 호출자가 갱신한 자세는 바꾸지 않는다. */
export function readStageHandViewDirection(root: Object3D, side: Side): Vector3 | null {
  const hand = joints(root, side);
  if (!hand) return null;
  const { wrist, index, middle, ring, little, opposite, oppositeMiddle, hips, head } = hand;
  if (!wrist || !index || !middle || !little || ![index, middle, little].every(node => belongsTo(node, wrist))) return null;
  if (opposite === wrist || (ring && !belongsTo(ring, wrist))) return null;
  const determinant = wrist.matrixWorld.determinant();
  if (!Number.isFinite(determinant) || !determinant) return null;

  // 손가락을 접어도 첫마디가 이루는 평면은 유지된다. 좌우와 반사 배율을 모두 반영해 손등을 찾는다.
  const center = point(middle);
  const along = center.clone().sub(point(wrist));
  const edge = point(little), across = point(index).sub(edge);
  const width = across.length(), length = along.length();
  if (!(length > 1e-8 && width > length * 0.2 && width < length * 1.6)) return null;
  along.normalize();
  across.normalize();
  // 잘못 연결된 좌우·검지·소지로 손바닥을 비추지 않도록 첫마디의 순서를 검사한다.
  const span = center.clone().sub(edge).dot(across);
  if (!(span > 0 && span < width)) return null;
  if (ring) {
    const offset = point(ring).sub(edge).dot(across);
    if (!(offset > 0 && offset < span)) return null;
  }
  const back = new Vector3().crossVectors(across, along);
  if (!(back.lengthSq() > 0.5)) return null;
  back.normalize().multiplyScalar((side === "left" ? 1 : -1) * Math.sign(determinant));

  // 엄지와 손끝 쪽에서 약 15° 비스듬히 보되, 반대 손이나 몸통으로 파고드는 성분은 뺀다.
  const direction = back.clone().addScaledVector(across, 0.24).addScaledVector(along, 0.14);
  const avoid: Vector3[] = [];
  if (opposite) avoid.push(point(oppositeMiddle ?? opposite));
  if (hips && head) avoid.push(new Line3(point(hips), point(head)).closestPointToPoint(center, true, new Vector3()));
  for (const target of avoid) {
    target.sub(center);
    if (!(target.lengthSq() > 1e-16)) return null;
    target.normalize();
    const toward = direction.dot(target);
    if (toward > 0) direction.addScaledVector(target, -toward);
  }
  direction.normalize();
  if (!(direction.dot(back) >= 0.8) || avoid.some(target => !(direction.dot(target) <= 1e-6))) return null;
  return direction;
}
