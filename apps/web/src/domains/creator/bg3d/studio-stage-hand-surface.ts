import { BufferAttribute, Vector3, type BufferGeometry, type Object3D, type SkinnedMesh } from "three";

import { rememberStudioBg3dShadedSurface } from "./studio-bg3d-material-compatibility";
import { rememberStageArmContact } from "./studio-stage-arm-contact";
import { releaseStageCoatHem } from "./studio-stage-coat-weights";
import { illustrated } from "./studio-stage-illustrated-models";
import { rememberStageThumbContact } from "./studio-stage-thumb-contact";

const verifiedActors = new Map<string, (typeof illustrated)[keyof typeof illustrated]>();
for (const entry of Object.values(illustrated)) {
  if (entry.kind !== "rigged-character") continue;
  verifiedActors.set("sha256:" + entry.desktop.sha256, entry);
  verifiedActors.set("sha256:" + entry.mobile.sha256, entry);
}
const prepared = new WeakSet<BufferGeometry>();

function ramp(x: number) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

interface Finger {
  readonly start: Vector3;
  readonly axis: Vector3;
  readonly middle: number;
  readonly last: number;
  tip: number;
}

interface Hand {
  readonly wrist: Vector3;
  readonly up: Vector3;
  readonly palm: Vector3;
  readonly length: number;
}

interface HandJoint {
  readonly hand: Hand;
  readonly finger?: Finger;
}

// 기본 포즈가 이미 변형된 배역도 있다. 정점과 같은 바인드 공간에서 손등 방향과 마디 위치를 구한다.
function handFrame(mesh: SkinnedMesh, side: "Left" | "Right", joints: (HandJoint | undefined)[]) {
  const prefix = side + "Hand";
  const { bones, boneInverses } = mesh.skeleton;
  const slots = new Map<string, { id: number; point: Vector3 }>();
  for (const [id, bone] of bones.entries()) {
    const name = bone.name.replace(/^mixamorig:?/u, "");
    if (!name.startsWith(prefix)) continue;
    const inverse = boneInverses[id];
    if (!inverse) return;
    slots.set(name.slice(prefix.length), { id, point: new Vector3().setFromMatrixPosition(inverse.clone().invert()) });
  }
  const wrist = slots.get(""), middle = slots.get("Middle1"), index = slots.get("Index1"), pinky = slots.get("Pinky1");
  if (!wrist || !middle || !index || !pinky) return;
  const up = middle.point.clone().sub(wrist.point);
  const length = up.length();
  const palm = up.clone().cross(index.point.clone().sub(pinky.point)).normalize().multiplyScalar(side === "Left" ? 1 : -1);
  if (!(length > 0 && palm.lengthSq() > 0.99)) return;
  const hand = { wrist: wrist.point, up: up.normalize(), palm, length };
  joints[wrist.id] = { hand };
  const fingers: Finger[] = [];
  for (const name of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
    const first = slots.get(name + 1), second = slots.get(name + 2), third = slots.get(name + 3), end = slots.get(name + 4);
    if (!first || !second || !third || !end) return;
    const start = first.point;
    const axis = end.point.sub(start).normalize();
    const finger = { start, axis, middle: second.point.sub(start).dot(axis), last: third.point.sub(start).dot(axis), tip: 0 };
    if (!(finger.middle > 0 && finger.last > finger.middle)) return;
    const joint = { hand, finger };
    for (const slot of [first, second, third, end]) joints[slot.id] = joint;
    fingers.push(finger);
  }
  return fingers;
}

function prepareActorSurface(mesh: SkinnedMesh, fitCoat: boolean) {
  const { geometry, material, skeleton } = mesh;
  if (prepared.has(geometry) || Array.isArray(material) || !("isMeshStandardMaterial" in material) || material.isMeshStandardMaterial !== true
    || !skeleton || skeleton.bones.length !== 65 || skeleton.boneInverses.length !== skeleton.bones.length
    || !skeleton.bones.some(bone => bone.name === "TS_HeadCrown" || bone.name === "TS_PortraitCrown")) return;
  const { position, normal, skinIndex, skinWeight, color } = geometry.attributes;
  if (!position || !normal || !skinIndex || !skinWeight || position.itemSize !== 3 || normal.itemSize !== 3
    || "isInterleavedBufferAttribute" in position || !(position.array instanceof Float32Array)
    || skinWeight.itemSize !== 4 || skinIndex.itemSize !== 4 || "isInterleavedBufferAttribute" in skinIndex
    || "isInterleavedBufferAttribute" in skinWeight || !skinWeight.normalized || skinIndex.normalized
    || !(skinIndex.array instanceof Uint8Array) || !(skinWeight.array instanceof Uint8Array || skinWeight.array instanceof Uint16Array)
    || ![normal, skinIndex, skinWeight].every(a => a.count === position.count)
    || color && (color.count !== position.count || color.itemSize !== 4 || !color.normalized
      || "isInterleavedBufferAttribute" in color || !(color.array instanceof Uint8Array))) return;

  const joints: (HandJoint | undefined)[] = Array.from({ length: skeleton.bones.length });
  const left = handFrame(mesh, "Left", joints), right = handFrame(mesh, "Right", joints);
  if (!left || !right) return;
  const point = new Vector3(), offset = new Vector3(), face = new Vector3();
  const slots = skinIndex.array, weights = skinWeight.array;
  const unit = weights instanceof Uint8Array ? 255 : 65535;
  const samples: number[] = [];
  // 두 프로필 모두 가중치 합은 1이다. 첫 칸만으로 손의 비율이 절반에 못 미치는 경우를 먼저 거른다.
  for (let base = 0; base < slots.length; base += 4) {
    if (!joints[slots[base]] && weights[base] > unit * 0.5) continue;
    let share = 0, digits = 0, best = 0, id = -1;
    for (let k = base; k < base + 4; k++) {
      const joint = joints[slots[k]];
      if (!joint) continue;
      const weight = weights[k];
      share += weight;
      if (joint.finger) digits += weight;
      if (weight > best) { best = weight; id = slots[k]; }
    }
    if (share < unit * 0.5) continue;
    const i = base / 4;
    samples.push(i, id, ramp((share / unit - 0.5) * 2), ramp((digits / unit - 0.36) / 0.64));
    const finger = joints[id]?.finger;
    if (finger) finger.tip = Math.max(finger.tip, point.fromArray(position.array, i * 3).sub(finger.start).dot(finger.axis));
  }
  if ([...left, ...right].some(f => !(f.tip > f.last))) return;

  // 법선의 길이를 1로 맞추면 8비트와 16비트의 배율 차이는 사라진다. 버퍼 안의 간격과 시작점은 유지한다.
  const stride = "isInterleavedBufferAttribute" in normal ? normal.data.stride : normal.itemSize;
  const start = "isInterleavedBufferAttribute" in normal ? normal.offset : 0;
  // 기존 선형 RGB에만 농담을 곱한다. 색이 없는 배역은 손 밖의 표면이 그대로 보이도록 흰색에서 시작한다.
  const colors = color?.array ?? new Uint8Array(position.count * 4).fill(255);
  for (let j = 0; j < samples.length; j += 4) {
    const i = samples[j], joint = joints[samples[j + 1]];
    if (!joint) continue;
    const { hand, finger } = joint;
    point.fromArray(position.array, i * 3);
    const palm = face.fromArray(normal.array, start + i * stride).normalize().dot(hand.palm);
    const fromWrist = offset.subVectors(point, hand.wrist).dot(hand.up) / hand.length;
    const mask = samples[j + 2] * ramp(fromWrist * 4);
    const side = 1 - Math.abs(palm);
    const pad = ramp(palm) * ramp(1 - Math.abs(fromWrist - 0.57) * 2.4);
    const palmFold = ramp(palm) * ramp(1 - Math.abs(fromWrist - 0.86) * 9);
    let dark = 0.14 * side + 0.055 * pad + 0.052 * palmFold;
    let warm = 0.045 * ramp(palm) + 0.028 * pad;
    if (finger) {
      const t = offset.subVectors(point, finger.start).dot(finger.axis);
      const along = t / finger.tip;
      const distance = Math.min(Math.abs(t - finger.middle), Math.abs(t - finger.last));
      const fold = 1 - ramp(distance / (0.043 * hand.length));
      const jointShade = fold * (0.01 + 0.095 * ramp(palm) + 0.04 * side);
      const nail = (t - finger.last) / (finger.tip - finger.last);
      const back = ramp((-palm - 0.43) / 0.45);
      const cuticle = nail - 0.27 - side * 0.47;
      const center = back * ramp(cuticle * 6) * ramp((0.93 - nail) * 7);
      const base = back * (1 - ramp(Math.abs(cuticle) * 6));
      const crease = (1 - ramp(Math.abs(along) * 4.5)) * side;
      const blend = samples[j + 3];
      dark += blend * (jointShade + 0.14 * side + 0.12 * crease + 0.27 * base - 0.10 * center);
      warm += blend * (0.115 * center + 0.053 * fold + 0.06 * crease + 0.043 * ramp(along));
    }
    const tint = Math.max(0, dark) * mask;
    const rgb = i * 4;
    colors[rgb] = Math.round(colors[rgb] * (1 - tint * 0.83));
    colors[rgb + 1] = Math.round(colors[rgb + 1] * Math.max(0, 1 - tint - warm * mask));
    colors[rgb + 2] = Math.round(colors[rgb + 2] * Math.max(0, 1 - tint * 0.97 - warm * mask * 0.84));
  }
  if (color) color.needsUpdate = true;
  else geometry.setAttribute("color", new BufferAttribute(colors, 4, true));
  rememberStudioBg3dShadedSurface(material, color ? "authored" : "generated");
  if (!material.vertexColors) {
    material.vertexColors = true;
    material.needsUpdate = true;
  }
  if (fitCoat && weights instanceof Uint8Array && releaseStageCoatHem(skeleton.bones, slots, weights)) {
    skinWeight.needsUpdate = true;
  }
  prepared.add(geometry);
}

function isSkin(object: Object3D): object is SkinnedMesh {
  return "isSkinnedMesh" in object && object.isSkinnedMesh === true;
}

/** 검증된 배역의 단일 메시를 복제·업로드하기 전에 한 번만 처리한다. */
export function prepareStageHandSurface(root: Object3D, verifiedHash: string): void {
  const actor = verifiedActors.get(verifiedHash);
  if (!actor) return;
  const meshes: Object3D[] = [];
  root.traverse(object => { if ("isMesh" in object && object.isMesh === true) meshes.push(object); });
  const mesh = meshes[0];
  if (meshes.length !== 1 || !mesh || !isSkin(mesh)) return;
  prepareActorSurface(mesh, actor === illustrated.taekyung);
  if (prepared.has(mesh.geometry) && "thumbContact" in actor) {
    rememberStageThumbContact(mesh.geometry, actor.thumbContact);
  }
  if (prepared.has(mesh.geometry) && actor.kind === "rigged-character") {
    rememberStageArmContact(mesh.geometry, actor);
  }
}
