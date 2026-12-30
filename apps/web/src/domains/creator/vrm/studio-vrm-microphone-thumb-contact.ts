import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "three";

import { readStudioVrmMorphedPosition } from "./studio-vrm-morphed-position";
import { PENCIL_BARREL_RADIUS } from "./studio-vrm-pencil";
import { pencilEraserGripY, pencilSurfaceDistance } from "./studio-vrm-pencil-grip";
import { phoneSurfaceDistance } from "./studio-vrm-phone-grip";
import { bookCoverDistance } from "./studio-vrm-book-cover-grip";
import {
  planStudioVrmContactReplay,
  releaseStudioVrmContactReplay,
  sameStudioVrmContactValues,
  type StudioVrmContactReplay,
} from "./studio-vrm-contact-refinement";
import { getStudioVrmJointLimit } from "./studio-vrm-joint-limits";
import { createStudioVrmVirtualFingertipProbe } from "./studio-vrm-virtual-fingertip";

import type { ResolvedPropAttachment } from "./studio-vrm-prop-rig";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";
import type { Material, Object3D, SkinnedMesh } from "three";

type Digit = "Thumb" | "Index" | "Middle" | "Ring" | "Little";
type Influence = { frame: number; local: Vector3; weight: number };
type SkinPoint = { influences: Influence[]; pad: boolean; radius: number };
type ContactPass = { run(): void; runUntil(deadline: number): boolean; release(): boolean };
type ContactFrame = Pick<ResolvedPropAttachment, "bone" | "anchor" | "socketPosition" | "rotationDeg" | "scale" | "usesSmartRig">;

/** 접점에서 본 판형 소품의 실제 단면. 점과 반환값의 단위는 월드 미터다. */
export type VrmPlateSurface = (point: Vector3, thumb: boolean, result: { distance: number; padGap: number }) => void;

const THUMB_JOINTS = ["Metacarpal", "Proximal", "Distal"] as const;
const FINGER_JOINTS = ["Proximal", "Intermediate", "Distal"] as const;
const AXES = ["x", "y", "z"] as const;
const MAX_POINTS = 192;
// Handle axial position and radius (metres) in the authored atelier_microphone GLB.
const SHAFT = [[-0.091, 0.008], [-0.087, 0.0105], [-0.06, 0.0117], [-0.025, 0.012],
  [0.03, 0.0128], [0.045, 0.014], [0.053, 0.013]] as const;

function shaftDistance(point: Vector3, scale: number, anchorY: number) {
  const y = point.y / scale + anchorY;
  let i = 1;
  while (i < SHAFT.length - 1 && y > SHAFT[i]![0]) i++;
  const [y0, r0] = SHAFT[i - 1]!;
  const [y1, r1] = SHAFT[i]!;
  const radius = r0 + (r1 - r0) * MathUtils.clamp((y - y0) / (y1 - y0), 0, 1);
  const radial = Math.hypot(point.x, point.z) - radius * scale;
  const cap = Math.max(SHAFT[0][0] - y, y - SHAFT[SHAFT.length - 1]![0]) * scale;
  return Math.hypot(Math.max(0, radial), Math.max(0, cap)) + Math.min(0, Math.max(radial, cap));
}

/** 해당 손가락에 가중된 실제 표시 피부만 선택한다. 각 가중치는 자기 마디를 따라간다. */
const drawnDigitIndices = new WeakMap<SkinnedMesh, WeakMap<Object3D, {
  geometry: SkinnedMesh["geometry"]; skeleton: SkinnedMesh["skeleton"]; drawKey: string; vertices: number[];
  skinIndex: object; skinWeight: object; order: object | null;
}>>();

/** 손가락별 가중치를 입히기 전에 체형 변형과 바인드 행렬만 적용한다. */
export function readStudioVrmGripUnskinnedPosition(mesh: SkinnedMesh, vertex: number, target: Vector3): Vector3 {
  return readStudioVrmMorphedPosition(mesh, vertex, target).applyMatrix4(mesh.bindMatrix);
}

type DrawnGripVertex = { mesh: SkinnedMesh; vertex: number; frameIndices: number[] };

function* drawnGripVertices(
  vrm: VRM, side: "left" | "right", raw: (Object3D | null)[], firstFrame: number, includePalm: boolean,
): Generator<void, DrawnGripVertex[]> {
  const key = raw[Math.floor(raw.length / 2)];
  if (!key || raw.some(bone => !bone)) return [];
  // 모든 손가락의 접점을 쓰는 소품은 한 번의 메시 순회로 색인한다.
  const families = (["Thumb", "Index", "Middle", "Ring", "Little"] as const).map(digit =>
    (digit === "Thumb" ? THUMB_JOINTS : FINGER_JOINTS).map(joint =>
      vrm.humanoid.getRawBoneNode(`${side}${digit}${joint}` as VRMHumanBoneName),
    ),
  );
  // 다른 손가락과 같은 색인을 사용하되 손바닥의 가중치는 한 번만 집계한다.
  if (includePalm) families.push([vrm.humanoid.getRawBoneNode(`${side}Hand`)]);
  const digitByBone = new Map<Object3D, number>();
  families.forEach((bones, digit) => bones.slice(firstFrame - 1).forEach(bone => {
    if (bone) digitByBone.set(bone, digit);
  }));
  const selected: DrawnGripVertex[] = [];
  const meshes: SkinnedMesh[] = [];
  // 배경은 장착 중 인물 전체를 감춘다. 자식부터 살펴 실제로 숨긴 피부와 의상만 제외한다.
  for (const child of vrm.scene.children) {
    child.traverseVisible(object => { if ((object as SkinnedMesh).isSkinnedMesh) meshes.push(object as SkinnedMesh); });
  }
  for (const mesh of meshes) {
    const frameIndices = mesh.skeleton.bones.map(bone => raw.findIndex(node => node === bone) + 1);
    if (!frameIndices.some(index => index >= firstFrame)) continue;
    const geometry = mesh.geometry;
    const indices = geometry.getAttribute("skinIndex");
    const weights = geometry.getAttribute("skinWeight");
    if (!indices || !weights) continue;
    const order = geometry.index;
    const material = mesh.material;
    const displayed = (part?: Material) => part?.visible && !(includePalm && part.transparent && part.opacity === 0);
    const groups = Array.isArray(material)
      ? geometry.groups.filter(group => displayed(material[group.materialIndex ?? 0]))
      : displayed(material) ? [{ start: 0, count: order?.count ?? indices.count }] : [];
    // Position/rotation sliders rebuild contact passes, but do not change the rig's skin membership.
    const version = (attribute: typeof indices) => "version" in attribute ? attribute.version : attribute.data.version;
    const drawKey = [firstFrame, includePalm, geometry.drawRange.start, geometry.drawRange.count, order?.version, version(indices), version(weights),
      ...groups.flatMap(group => [group.start, group.count])].join("/");
    let byDigit = drawnDigitIndices.get(mesh);
    if (!byDigit) { byDigit = new WeakMap(); drawnDigitIndices.set(mesh, byDigit); }
    const previous = byDigit.get(key);
    if (previous?.geometry === geometry && previous.skeleton === mesh.skeleton && previous.drawKey === drawKey
      && previous.skinIndex === indices && previous.skinWeight === weights && previous.order === order) {
      previous.vertices.forEach(vertex => selected.push({ mesh, vertex, frameIndices }));
      continue;
    }
    const vertexLists = families.map(() => [] as number[]);
    const digitByIndex = mesh.skeleton.bones.map(bone => digitByBone.get(bone) ?? -1);
    const digitWeights = new Float64Array(families.length);
    const seen = new Uint8Array(indices.count);
    for (const group of groups) {
      const end = Math.min(group.start + group.count, geometry.drawRange.start + geometry.drawRange.count, order?.count ?? indices.count);
      for (let n = Math.max(group.start, geometry.drawRange.start); n < end; n++) {
        if (n % 512 === 0) yield;
        const vertex = order ? order.getX(n) : n;
        if (seen[vertex]) continue;
        seen[vertex] = 1;
        let hasFingerWeight = false;
        for (let j = 0; j < 4; j++) {
          const digit = digitByIndex[indices.getComponent(vertex, j)];
          if (digit === undefined || digit < 0) continue;
          digitWeights[digit]! += weights.getComponent(vertex, j);
          hasFingerWeight = true;
        }
        if (!hasFingerWeight) continue;
        for (let digit = 0; digit < digitWeights.length; digit++) {
          if (digitWeights[digit]! >= 0.5) vertexLists[digit]!.push(vertex);
          digitWeights[digit] = 0;
        }
      }
    }
    for (const [digit, bones] of families.entries()) {
      const middle = bones[Math.floor(bones.length / 2)];
      if (!middle) continue;
      const vertices = vertexLists[digit]!;
      byDigit.set(middle, { geometry, skeleton: mesh.skeleton, skinIndex: indices, skinWeight: weights, order, drawKey, vertices });
      if (middle === key) vertices.forEach(vertex => selected.push({ mesh, vertex, frameIndices }));
    }
  }

  return selected;
}

/** 추정 손끝 대신 손바닥과 다섯 손가락의 현재 표시 피부를 모두 검사할 때 쓴다. */
export function readVrmPlateGripVertices(
  vrm: VRM, side: "left" | "right", digit: Digit | "Hand",
): readonly Pick<DrawnGripVertex, "mesh" | "vertex">[] {
  const joints = digit === "Thumb" ? THUMB_JOINTS : FINGER_JOINTS;
  const raw = digit === "Hand" ? [vrm.humanoid.getRawBoneNode(`${side}Hand`)]
    : joints.map(joint => vrm.humanoid.getRawBoneNode(`${side}${digit}${joint}` as VRMHumanBoneName));
  const task = drawnGripVertices(vrm, side, raw, 1, true);
  let result = task.next();
  while (!result.done) result = task.next();
  return result.value;
}

function* digitSkin(
  vrm: VRM, names: VRMHumanBoneName[], frames: Object3D[], firstFrame: number, budget: number, includePalm: boolean,
): Generator<void, SkinPoint[]> {
  const raw = names.map(name => vrm.humanoid.getRawBoneNode(name));
  const side = names[0]?.startsWith("right") ? "right" : "left";
  vrm.humanoid.update();
  vrm.scene.updateMatrixWorld(true);
  const selected = yield* drawnGripVertices(vrm, side, raw, firstFrame, includePalm);
  const cloud: SkinPoint[] = [];
  const count = Math.min(selected.length, budget);
  const base = new Vector3();
  for (let n = 0; n < count; n++) {
    if (n % 48 === 0) yield;
    const { mesh, vertex, frameIndices } = selected[Math.floor(n * selected.length / count)]!;
    const indices = mesh.geometry.getAttribute("skinIndex");
    const weights = mesh.geometry.getAttribute("skinWeight");
    readStudioVrmGripUnskinnedPosition(mesh, vertex, base);
    const influences: Influence[] = [];
    let terminalWeight = 0;
    for (let j = 0; j < 4; j++) {
      const weight = weights.getComponent(vertex, j);
      if (!(weight > 0)) continue;
      const index = indices.getComponent(vertex, j);
      const frame = frameIndices[index]!;
      const local = base.clone().applyMatrix4(mesh.skeleton.boneInverses[index]!)
        .applyMatrix4(mesh.skeleton.bones[index]!.matrixWorld).applyMatrix4(mesh.bindMatrixInverse)
        .applyMatrix4(mesh.matrixWorld);
      frames[frame]!.worldToLocal(local);
      influences.push({ frame, weight, local });
      if (frame === 3) terminalWeight += weight;
    }
    cloud.push({ influences, pad: terminalWeight >= 0.5, radius: 0 });
  }
  return cloud;
}

function phalanxCapsules(frames: Object3D[], handSize: number): SkinPoint[] {
  const proximal = frames[2]!;
  const distal = frames[3]!;
  const tip = createStudioVrmVirtualFingertipProbe({ distal, previousJoint: proximal, handSize, lengthRatio: 0.82 });
  if (!tip) return [];
  const end = proximal.worldToLocal(distal.getWorldPosition(new Vector3()));
  const radius = MathUtils.clamp(tip.sourceSegmentWorldLength * 0.29, handSize * 0.055, handSize * 0.14);
  const cloud: SkinPoint[] = [];
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    cloud.push({ influences: [{ frame: 2, local: end.clone().multiplyScalar(t), weight: 1 }], pad: false, radius });
    cloud.push({ influences: [{ frame: 3, local: new Vector3(...tip.localTip).multiplyScalar(t), weight: 1 }], pad: true, radius: radius * (1 - 0.4 * t) });
  }
  return cloud;
}

/** 자동 장착에서 손가락 피부와 소품 겉면 사이의 거리를 맞춘다. */
export function createFittedDigitContactPass(
  vrm: VRM,
  side: "left" | "right",
  resolved: ContactFrame,
  handSize: number,
  locked: readonly string[],
  digit: Digit = "Thumb",
  propId?: string,
  plate?: VrmPlateSurface,
): ContactPass | null {
  const handName = `${side}Hand` as const;
  const jointsForDigit = digit === "Thumb" ? THUMB_JOINTS : FINGER_JOINTS;
  const names = jointsForDigit.map(joint => `${side}${digit}${joint}` as VRMHumanBoneName);
  const mug = resolved.anchor.id === "handle-grip";
  const book = resolved.anchor.id === "cover-grip";
  const phone = !!plate || (propId === "smartphone" && resolved.anchor.id === "primary");
  const pencil = propId === "pencil";
  const microphone = propId === "mic" && resolved.anchor.id === "palm-grip";
  const thumbOnly = digit === "Thumb" && (mug || resolved.anchor.id === "palm-grip");
  // 손목은 접촉 위치를 재는 기준이다. 실제로 회전시킬 손가락 세 마디 중 하나가 잠겼을 때만 건너뛴다.
  if (resolved.bone !== handName || !(book || phone || pencil || microphone || thumbOnly) || !resolved.usesSmartRig
    || !Number.isFinite(handSize) || handSize <= 0 || !Number.isFinite(resolved.scale) || resolved.scale <= 0
    || names.some(name => locked.includes(name))) return null;
  const hand = vrm.humanoid?.getNormalizedBoneNode(handName);
  const bones = names.map(name => vrm.humanoid?.getNormalizedBoneNode(name));
  if (!hand || bones.some(bone => !bone)) return null;
  const joints = bones as Object3D[];
  const frames = [hand, ...joints];
  const limits = names.flatMap(name => AXES.map(axis => getStudioVrmJointLimit(name)[axis]));
  const localRotation = new Quaternion().setFromEuler(new Euler(
    MathUtils.degToRad(resolved.rotationDeg[0]), MathUtils.degToRad(resolved.rotationDeg[1]), MathUtils.degToRad(resolved.rotationDeg[2]),
  ));
  // 손잡이의 고리 중심·중심선 반경·도자기 두께는 everyday_mug 메시의 로컬 미터 값이다.
  const scale = resolved.scale;
  const eraserY = pencil && resolved.anchor.id === "primary" ? pencilEraserGripY(scale, handSize) : null;
  const eraserOffset = eraserY !== null ? new Vector3(0, (eraserY - resolved.anchor.position[1]) * scale, 0)
    .applyQuaternion(localRotation) : null;
  if (eraserOffset) localRotation.multiply(new Quaternion(1, 0, 0, 0));
  const radiusRatio = PENCIL_BARREL_RADIUS * scale / handSize;
  const slimPencil = pencil && radiusRatio < 0.05;
  const writingSteps = slimPencil ? [5, 2.5, 1.25, 0.625, 0.3125, 0.15625]
    : radiusRatio > 0.09 ? [12, 7, 3.5, 1.75, 0.875, 0.45] : [7, 3.5, 1.75, 0.875, 0.45];
  // 엄지와 검지는 육각 몸통의 반대 면을 누르고 중지는 아래쪽에서 받친다.
  const contactSide = (side === "left" ? 1 : -1) * (digit === "Thumb" ? 1 : -1);
  const ringCenterOffset = (resolved.anchor.position[0] - 0.045) * scale;
  const surfaceDistance = pencil ? (p: Vector3) => pencilSurfaceDistance(p, scale, eraserY)
    : phone ? (p: Vector3) => phoneSurfaceDistance(p, resolved.anchor, scale, digit === "Thumb") : mug
    ? (p: Vector3) => Math.hypot(Math.hypot(p.x + ringCenterOffset, p.y) - 0.026 * scale, p.z) - 0.0065 * scale
    : book ? (p: Vector3) => bookCoverDistance(p, resolved.anchor.position[0], resolved.anchor.position[1], scale)
      : (p: Vector3) => shaftDistance(p, scale, resolved.anchor.position[1]);
  const inverseGrip = new Matrix4();
  const worldScale = new Vector3(1, 1, 1);
  const rotation = new Quaternion();
  const center = new Vector3();
  const affine = frames.map(() => new Matrix4());
  const point = new Vector3(), sample = new Vector3();
  const contact = { distance: 0, padGap: 0 };
  let cloud: SkinPoint[] | null = null;
  let cache: StudioVrmContactReplay | null = null;
  let invalid = false;
  let pending: { task: Generator<void>; input: number[]; shape: number[]; context: number[] } | null = null;

  const read = () => joints.flatMap(bone => [bone.rotation.x, bone.rotation.y, bone.rotation.z]);
  const shape = () => joints.flatMap(bone => [...bone.position.toArray(), ...bone.scale.toArray()]);
  const apply = (values: readonly number[]) => {
    joints.forEach((bone, i) => bone.rotation.set(values[3 * i]!, values[3 * i + 1]!, values[3 * i + 2]!));
    joints[0]!.updateWorldMatrix(true, true);
  };
  const release = () => {
    pending = null;
    const previous = cache;
    cache = null;
    const original = releaseStudioVrmContactReplay(previous, read(), shape());
    if (!original) return false;
    apply(original);
    return true;
  };

  function score(input: readonly number[], trial: readonly number[]) {
    frames.forEach((bone, i) => affine[i]!.multiplyMatrices(inverseGrip, bone.matrixWorld));
    let penetration = 0, nearest = Infinity, terminal = Infinity;
    for (const skin of cloud!) {
      point.set(0, 0, 0);
      for (const { frame, local, weight } of skin.influences) {
        point.addScaledVector(sample.copy(local).applyMatrix4(affine[frame]!), weight);
      }
      if (plate) plate(point, digit === "Thumb", contact);
      const distance = (plate ? contact.distance : surfaceDistance(point)) - skin.radius;
      penetration = Math.max(penetration, -distance);
      nearest = Math.min(nearest, Math.abs(distance));
      if (slimPencil) {
        // 가는 축은 손끝 사이에서 반대편으로 넘어가거나 심만 스쳐도 거리가 작다.
        // 이 경우 몸통과 맞닿는 면 안에서만 손가락을 모은다.
        const outside = Math.max(-point.y - 0.024 * scale, point.y - 0.013 * scale,
          (digit === "Middle" ? point.x : point.z * contactSide) + 0.0024 * scale);
        penetration = Math.max(penetration, Math.min(0.001 * scale - distance, outside));
      }
      if (skin.pad) {
        // 엄지 끝은 앞표지, 받치는 손가락은 뒤표지에 닿게 한다.
        const faceGap = plate ? contact.padGap
          : phone ? Math.max(0, digit === "Thumb" ? Math.max(0.0107 * scale - point.z, Math.abs(point.x) - 0.025 * scale) : point.z - 0.0013 * scale)
          : pencil ? Math.max(0, Math.abs(point.y) - 0.0075 * scale,
            (digit === "Middle" ? point.x : point.z * contactSide) + 0.002 * scale)
          : book ? Math.max(0, 0.019 * scale - (digit === "Thumb" ? point.z : -point.z))
          : mug ? Math.max(0, 0.012 * scale - point.y) : 0;
        terminal = Math.min(terminal, Math.hypot(distance, faceGap));
      }
    }
    // A single grazing vertex must not hide a deeply intersecting phalanx.
    const angularCost = trial.reduce((sum, value, i) => sum + (value - input[i]!) ** 2, 0);
    const pad = Number.isFinite(terminal) ? terminal : nearest;
    const padCost = slimPencil ? 1.5 * Math.max(0, pad - 0.0002) ** 2 : 0.6 * Math.max(0, pad - 0.001) ** 2;
    let posture = 0;
    if (microphone && digit !== "Thumb") {
      // 손잡이의 +Y축에서 각 손가락이 자기 뿌리 앞을 감게 한다. 끝마디는 중간마디를 따라
      // 굽되 피부가 닿도록 여유를 둔다. 이웃 손가락의 보정 순서나 잠금에는 의존하지 않는다.
      const base = affine[1]!.elements[13];
      const middle = affine[2]!.elements[13] - base;
      const tip = affine[3]!.elements[13] - base;
      const curl = trial[8]! - trial[5]! * 2 / 3;
      posture = 0.1 * middle ** 2 + 0.05 * tip ** 2
        + (handSize * 0.1) ** 2 * (trial[0]! ** 2 + trial[1]! ** 2 + curl ** 2);
    }
    return posture + 25 * penetration ** 2 + Math.max(0, nearest - 0.0005) ** 2
      + padCost + angularCost * (handSize * (phone ? 0.036 : 0.009)) ** 2;
  }

  function* fit(input: number[], structure: number[], context: number[]) {
    apply(input);
    try {
      if (!cloud) {
        // 마이크의 가는 쪽은 새끼손가락 첫 마디까지 파고들 수 있어 세 마디를 함께 검사한다.
        const budget = plate ? 512 : (phone || pencil) && digit === "Thumb" ? 384 : MAX_POINTS;
        cloud = typeof vrm.humanoid.getRawBoneNode === "function" ? yield* digitSkin(vrm, names, frames, book || phone || pencil || microphone ? 1 : 2, budget, !!plate) : [];
        if (!cloud.length && !plate) cloud = phalanxCapsules(frames, handSize);
      }
      if (!cloud.length) return;
      let best = [...input], bestScore = score(input, input);
      if (!Number.isFinite(bestScore)) return;
      // Search opposition at CMC/MCP as well as flexion. Fixed budget, no per-frame skin scan.
      const keys = digit === "Thumb" ? [1, 2, 0, 4, 5, 8] : [2, 5, 8, 1, 0];
      // 자동 그립의 가운데 마디는 손바닥 쪽으로 굽혀져 있다. 반대 축의 리그는 굽힘 제한도 그 축에 맞춘다.
      const bend = input[5]!, middle = limits[5]!;
      const reversed = (microphone || pencil) && digit !== "Thumb" && (side === "right" ? bend < middle.hardMin : bend > middle.hardMax);
      const maxDelta = MathUtils.degToRad(48);
      const steps = pencil ? writingSteps : phone && digit !== "Thumb" ? [9, 4.5, 2.25, 1] : [24, 12, 6, 3, 1.5];
      for (const stepDeg of plate ? [...steps, 0.75, 0.375, 0.1875] : steps) {
        if (bestScore < (slimPencil ? 5e-10 : 1e-8)) break;
        const step = MathUtils.degToRad(stepDeg);
        for (const key of keys) {
          // 다음 프레임에 이어갈 때 시험 각도가 화면이나 원고에 남지 않게 한다.
          apply(input);
          yield;
          const pivot = best[key]!, limit = limits[key]!;
          const flip = reversed && key % 3 === 2;
          const lo = Math.max(input[key]! - maxDelta, Math.min(input[key]!, flip ? -limit.hardMax : limit.hardMin));
          const hi = Math.min(input[key]! + maxDelta, Math.max(input[key]!, flip ? -limit.hardMin : limit.hardMax));
          for (const sign of [-1, 1]) {
            const value = MathUtils.clamp(pivot + sign * step, lo, hi);
            if (Math.abs(value - pivot) < 1e-7) continue;
            const angles = [...best];
            angles[key] = value;
            apply(angles);
            const loss = score(input, angles);
            if (loss < bestScore) { best = angles; bestScore = loss; }
          }
        }
      }
      apply(best);
      cache = { input, output: best, shape: structure, context };
    } catch {
      invalid = true;
      cache = null;
    } finally {
      if (!cache || cache.input !== input) apply(input);
    }
  }
  function runUntil(deadline: number) {
    if (invalid) return true;
    if (frames.some((bone, idx) => bone !== vrm.humanoid.getNormalizedBoneNode(idx ? names[idx - 1]! : handName))) { release(); return true; }
    if (!hand) return true;
    hand.updateWorldMatrix(true, false);
    const det = hand.matrixWorld.determinant();
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12) { release(); return true; }
    // 손목에서의 거리 제한도 금속 띠가 아닌 실제로 집는 위치에 적용한다.
    hand.getWorldQuaternion(rotation);
    hand.localToWorld(center.set(...resolved.socketPosition));
    if (eraserOffset) center.add(sample.copy(eraserOffset).applyQuaternion(rotation));
    if (center.distanceTo(hand.getWorldPosition(sample)) > handSize * 1.8) { release(); return true; }
    rotation.multiply(localRotation).normalize();
    inverseGrip.compose(center, rotation, worldScale).invert();
    const context = affine[0]!.multiplyMatrices(inverseGrip, hand.matrixWorld).elements;
    const current = read(), structure = shape();
    if (![...current, ...structure, ...context].every(Number.isFinite)) { release(); return true; }
    if (!pending || !sameStudioVrmContactValues(current, pending.input)
      || !sameStudioVrmContactValues(structure, pending.shape) || !sameStudioVrmContactValues(context, pending.context)) {
      pending = null;
      const plan = planStudioVrmContactReplay(cache, current, structure, context);
      if (plan.kind === "unchanged") return true;
      if (plan.kind === "replay") { apply(plan.angles); return true; }
      const input = [...plan.angles], basis = [...context];
      pending = { task: fit(input, structure, basis), input, shape: structure, context: basis };
    }
    while (pending && (deadline === Infinity || performance.now() < deadline)) {
      if (pending.task.next().done) pending = null;
    }
    return !pending;
  }
  return { release, runUntil, run: () => { runUntil(Infinity); } };
}

export const createFittedThumbContactPass = createFittedDigitContactPass;
