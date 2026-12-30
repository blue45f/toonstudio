import { Euler, MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from "three";

import { stageVrmArtworkPlate } from "./studio-stage-vrm-artwork-plate";
import { STUDIO_VRM_FINGER_BONES } from "../contracts/studio-vrm-scene-document";
import {
  createFittedDigitContactPass, readVrmPlateGripVertices, type VrmPlateSurface,
} from "../vrm/studio-vrm-microphone-thumb-contact";
import { fitVrmPlateToHand, phoneGripPose } from "../vrm/studio-vrm-phone-grip";
import { applyFingerRotations } from "../vrm/studio-vrm-poser-utils";

import type { VrmPropRigMetrics } from "../vrm/studio-vrm-prop-rig";
import type { StageArtworkGripGeometry, StageArtworkPlate } from "./studio-stage-artwork-grip-geometry";
import type { VRM } from "@pixiv/three-vrm";

interface ContactInput {
  readonly vrm: VRM;
  /** 현재 체형과 장면 크기를 반영한 손 실측값. 소켓은 정규화 손목의 로컬 좌표다. */
  readonly metrics: VrmPropRigMetrics;
  readonly side: "left" | "right";
  readonly locked?: readonly string[];
  /** 출처와 사용 권한을 확인한 원화 메시에서 얻은 단면만 받는다. */
  readonly geometry: StageArtworkGripGeometry;
  /** 원본 GLB에 적용할 장면 배율 × 캐시 정규화 배율. */
  readonly worldScale: number;
}

export interface StageVrmArtworkContact {
  /** 원화 원점(바닥) 기준 월드 행렬. 캐시 정규화 배율을 다시 곱하지 않는다. */
  readonly matrix: Matrix4;
  /** 표시를 확정하거나 촬영하기 직전에 현재 피부와 손목 기준을 확인한다. */
  verify(): boolean;
  /** 이 계산기가 마지막으로 쓴 마디만 복구한다. */
  release(): void;
}

const digits = ["Thumb", "Index", "Middle", "Ring", "Little"] as const;
const owners = new WeakSet<Object3D>();
const lerp = MathUtils.lerp;
const depth = (row: Float32Array, i: number, t: number) => lerp(row[i], row[i + 1], t);

/** 엄지와 나머지 손가락을 서로 반대 면에서 잰다. 판을 완전히 관통해도 음수다. */
function plateSurface({ rows, bottom, top }: StageArtworkPlate, scale: number) {
  const sample = { edge: 0, face: 0 };
  function at(point: Vector3, thumb: boolean) {
    const x = point.x / scale, y = point.y / scale;
    const row = MathUtils.clamp((y - bottom) * rows.length / (top - bottom) - 0.5, 0, rows.length - 1);
    const j = Math.min(Math.floor(row), rows.length - 2), t = row - j;
    const a = rows[j], b = rows[j + 1];
    const left = lerp(a.left, b.left, t), right = lerp(a.right, b.right, t);
    const steps = a.front.length - 1;
    const column = MathUtils.clamp((x - left) * steps / (right - left), 0, steps);
    const i = Math.min(Math.floor(column), steps - 1), u = column - i;
    const side = thumb ? "front" : "back";
    const z = lerp(depth(a[side], i, u), depth(b[side], i, u), t) * scale;
    sample.edge = Math.max(left - x, x - right, bottom - y, y - top) * scale;
    sample.face = thumb ? point.z - z : z - point.z;
    return sample;
  }
  const surface: VrmPlateSurface = (point, thumb, out) => {
    const { edge, face } = at(point, thumb);
    out.distance = Math.hypot(Math.max(0, edge), Math.max(0, face)) + Math.min(0, Math.max(edge, face));
    out.padGap = Math.max(0, edge + (thumb ? 0.006 : 0.003) * scale, -face);
  };
  return { at, surface };
}

/** 정규화 관절에서 계산한 자세가 최종 원본 스킨에도 닿았는지 확인한다. */
function skinGap(
  input: ContactInput, digit: typeof digits[number] | "Hand", inverse: Matrix4,
  profile: ReturnType<typeof plateSurface>,
) {
  let nearest = Infinity, penetration = 0;
  const point = new Vector3();
  for (const { mesh, vertex } of readVrmPlateGripVertices(input.vrm, input.side, digit)) {
    mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
    const { edge, face } = profile.at(point, digit === "Thumb");
    penetration = Math.min(penetration, Math.max(edge, face));
    if (edge < -0.002) nearest = Math.min(nearest, face);
  }
  // 모서리 한 점이 스쳐도 넓은 면 안쪽에 보이는 피부가 없으면 쥐기로 인정하지 않는다.
  if (!Number.isFinite(nearest) || !Number.isFinite(penetration)) return Infinity;
  return penetration < 0 ? Math.min(nearest, penetration) : nearest;
}

function fitPlate(input: ContactInput, hand: Object3D, plate: StageArtworkPlate) {
  const { vrm, metrics, side, geometry, worldScale, locked = [] } = input;
  const bone = `${side}Hand` as const;
  const socket = metrics.handSockets[bone];
  const scale = geometry.scale * worldScale;
  const position = new Vector3(...socket.position);
  const orientation = new Quaternion(...socket.rotationQuaternion).normalize();
  const offset = new Vector3(), x = new Vector3(), y = new Vector3(), z = new Vector3();
  if (!fitVrmPlateToHand(bone, metrics, 0, geometry.depth * worldScale / 2,
    position.length() * 2, offset, x, y, z)) return null;
  position.add(offset.applyQuaternion(orientation));
  orientation.multiply(new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z)));
  const center = hand.localToWorld(position.clone());
  const rotation = hand.getWorldQuaternion(new Quaternion()).multiply(orientation).normalize();
  const inverse = new Matrix4().makeRotationFromQuaternion(rotation).setPosition(center).invert();
  const profile = plateSurface(plate, scale);
  // 1차 소켓은 손목 비율을 따른다. 뒷면을 실제 피부에서 0.4mm 띄워 모서리와 두께를 반영한다.
  const gap = skinGap(input, "Hand", inverse, profile);
  if (!Number.isFinite(gap) || Math.abs(gap) > 0.016) return null;
  center.addScaledVector(z.set(0, 0, 1).applyQuaternion(rotation), 0.0004 - gap);
  inverse.makeRotationFromQuaternion(rotation).setPosition(center).invert();
  hand.worldToLocal(position.copy(center));
  const e = new Euler().setFromQuaternion(orientation);
  for (const digit of digits) {
    const pass = createFittedDigitContactPass(vrm, side, {
      bone, usesSmartRig: true, scale, socketPosition: position.toArray(),
      rotationDeg: [MathUtils.radToDeg(e.x), MathUtils.radToDeg(e.y), MathUtils.radToDeg(e.z)],
      anchor: { id: "artwork", role: "surface", position: [0, 0, 0], forward: [0, 0, 1], up: [0, 1, 0] },
    }, metrics[bone], locked, digit, undefined, profile.surface);
    if (!pass) return null;
    pass.run();
  }
  vrm.humanoid.update();
  vrm.scene.updateMatrixWorld(true);
  const verifySkin = () => {
    const gaps = [...digits, "Hand" as const].map(digit => skinGap(input, digit, inverse, profile));
    const [thumb, index, middle, ring, little] = gaps;
    return gaps.every(gap => gap > -0.0015 && gap < 0.0045)
      && Math.max(thumb, Math.min(index, middle, ring, little)) < 0.0025;
  };
  if (!verifySkin()) return null;
  const tilt = rotation.multiply(new Quaternion().setFromAxisAngle(y.set(0, 1, 0), geometry.yaw));
  const bottom = center.sub(new Vector3(...geometry.center).multiplyScalar(worldScale).applyQuaternion(tilt));
  const matrix = new Matrix4().compose(bottom, tilt, new Vector3().setScalar(worldScale));
  return matrix.elements.every(Number.isFinite) ? { matrix, verifySkin } : null;
}

/** 손목까지 원래 포즈를 적용한 뒤 한 번만 호출한다. 저장용 포즈나 원본 GLB에는 쓰지 않는다. */
export function fitStageVrmArtworkContact(input: ContactInput): StageVrmArtworkContact | null {
  const { vrm, metrics, side, geometry, worldScale, locked = [] } = input;
  const plate = stageVrmArtworkPlate(geometry, worldScale);
  const bone = `${side}Hand` as const;
  const hand = vrm.humanoid.getNormalizedBoneNode(bone);
  if (!plate || !hand || owners.has(hand) || !vrm.humanoid.getRawBoneNode(bone)
    || metrics.handSockets[bone].source !== "measured") return null;

  // 손목은 위치만 읽는다. 회전시킬 손가락의 마디가 하나라도 잠겨 있으면 전체를 보류한다.
  const joints = STUDIO_VRM_FINGER_BONES.filter(name => name.startsWith(side)).flatMap(name => {
    const node = vrm.humanoid.getNormalizedBoneNode(name), raw = vrm.humanoid.getRawBoneNode(name);
    if (!node || !raw || locked.includes(name)) return [];
    return [{ name, node, raw, original: node.quaternion.clone(), order: node.rotation.order, fitted: node.quaternion.clone() }];
  });
  if (joints.length !== 15 || new Set(joints.map(joint => joint.node)).size !== joints.length
    || new Set(joints.map(joint => joint.raw)).size !== joints.length) return null;
  let active = true, committed = false;
  owners.add(hand);
  const release = () => {
    if (!active) return;
    active = false;
    owners.delete(hand);
    for (const { node, name, fitted, original, order } of joints) {
      if (vrm.humanoid.getNormalizedBoneNode(name) !== node || (committed && !node.quaternion.equals(fitted))) continue;
      node.rotation.order = order;
      node.quaternion.copy(original);
    }
    vrm.humanoid.update();
    vrm.scene.updateMatrixWorld(true);
  };
  try {
    vrm.scene.updateWorldMatrix(true, true);
    if (!(hand.matrixWorld.determinant() > 1e-12)) return null;
    const wrist = hand.matrixWorld.clone();
    applyFingerRotations(vrm, phoneGripPose(bone, 1));
    const fit = fitPlate(input, hand, plate);
    if (!fit) return null;
    for (const joint of joints) joint.fitted.copy(joint.node.quaternion);
    const expected = fit.matrix.clone();
    const verify = () => {
      if (!active || !expected.equals(fit.matrix) || vrm.humanoid.getNormalizedBoneNode(bone) !== hand
        || joints.some(({ name, node, raw, fitted }) => vrm.humanoid.getNormalizedBoneNode(name) !== node
          || vrm.humanoid.getRawBoneNode(name) !== raw || !node.quaternion.equals(fitted))) return false;
      try {
        vrm.scene.updateWorldMatrix(true, true);
        return wrist.elements.every((value, i) => Math.abs(hand.matrixWorld.elements[i] - value) < 1e-7) && fit.verifySkin();
      } catch {
        // 측정했던 스킨이 교체·해제되는 동안에는 촬영을 확정하지 않는다.
        return false;
      }
    };
    committed = true;
    return { matrix: fit.matrix, verify, release };
  } catch {
    // 손 피부나 스켈레톤을 읽지 못한 경우에도 임시로 적용한 손가락부터 되돌린다.
    return null;
  } finally {
    if (!committed) release();
  }
}
