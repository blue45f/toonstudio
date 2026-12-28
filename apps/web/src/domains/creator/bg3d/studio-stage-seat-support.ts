import { SkinnedMesh, Vector3, type Object3D } from "three";

import type { StudioCharacterStageCast } from "../contracts/studio-character-stage-cast";
import { stageWorkshopBody } from "./studio-stage-model-contact";

export interface StageSeatSupport {
  /** 월드 좌표의 좌판 윗면 중심. */
  readonly center: readonly [number, number, number];
  /** 의자 정면을 +Z로 보았을 때의 Y축 회전(라디안). */
  readonly rotationY: number;
  readonly width: number;
  readonly depth: number;
  readonly floorY: number;
}

const boneName = (bone: Object3D) => bone.name.replace(/^mixamorig:?/u, "");

/** 한 인물의 몸과 신발을 찾는다. 일반 리그나 여러 배역을 합친 장면은 추측하지 않는다. */
export function findStageWebtoonSkin(root: Object3D) {
  return readSkin(root);
}

/** 공방의 53관절 배역은 발과 좌판에만 쓴다. 얼굴이나 손의 전용 리그로 판정하지 않는다. */
export function findStageContactSkin(root: Object3D) {
  return readSkin(root, stageWorkshopBody(root));
}

function readSkin(root: Object3D, workshop?: SkinnedMesh) {
  const bodies: SkinnedMesh[] = [];
  const soles: SkinnedMesh[] = [];
  root.traverseVisible(node => {
    if (!(node instanceof SkinnedMesh)) return;
    const body = node === workshop || node.skeleton?.bones.some(bone =>
      (node.name === "TS_Body" && bone.name === "TS_Jaw")
      || bone.name === "TS_HeadCrown" || bone.name === "TS_PortraitCrown");
    if (body) bodies.push(node);
    if (/^TS_HeroGar_.+_sole$/u.test(node.name)) soles.push(node);
  });
  const [body] = bodies;
  if (!body || bodies.length !== 1) return null;
  const bones = new Map(body.skeleton.bones.map(bone => [boneName(bone), bone]));
  const legs = (["Left", "Right"] as const).map(side => {
    const hip = bones.get(side + "UpLeg"), knee = bones.get(side + "Leg");
    const ankle = bones.get(side + "Foot"), toe = bones.get(side + "ToeBase");
    return hip && knee && ankle && toe ? { hip, knee, ankle, toe } : null;
  });
  const [left, right] = legs;
  if (!left || !right || !bones.has("Hips") || !bones.has("Spine2")) return null;
  return { body, soles, left, right };
}

type WebtoonSkin = NonNullable<ReturnType<typeof findStageWebtoonSkin>>;
type Region = "feet" | "seat";
const regions = new WeakMap<SkinnedMesh, Record<Region, number[]>>();

/** 스킨 가중치로 후보를 한 번 추린다. 포즈가 바뀌어도 원본 정점 번호는 같다. */
function contactVertices(mesh: SkinnedMesh, region: Region) {
  const cached = regions.get(mesh);
  if (cached) return cached[region];
  const indices = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  const count = mesh.geometry.getAttribute("position")?.count;
  if (!count || !mesh.skeleton?.bones.length || indices?.count !== count || weights?.count !== count
    || indices.itemSize !== 4 || weights.itemSize !== 4) return [];
  const names = mesh.skeleton.bones.map(boneName);
  const feet = names.map(name => /^(Left|Right)(Foot|ToeBase)$/u.test(name));
  const seat = names.map(name => /^(Hips|LeftUpLeg|RightUpLeg)$/u.test(name));
  const result: Record<Region, number[]> = { feet: [], seat: [] };
  for (let index = 0; index < count; index++) {
    let footWeight = 0, seatWeight = 0;
    for (let slot = 0; slot < 4; slot++) {
      const joint = indices.getComponent(index, slot);
      const weight = weights.getComponent(index, slot);
      if (!weight) continue;
      if (!(weight > 0 && weight <= 1) || !names[joint] || !mesh.skeleton.boneInverses[joint]) return [];
      if (feet[joint]) footWeight += weight;
      if (seat[joint]) seatWeight += weight;
    }
    if (footWeight >= 0.5) result.feet.push(index);
    if (seatWeight >= 0.5) result.seat.push(index);
  }
  regions.set(mesh, result);
  return result[region];
}

/** 긴 치마의 끝은 발보다 낮을 수 있다. 밑창이 없을 때만 맨발을 잰다. */
export function measureStageWebtoonSoleY({ body, soles }: WebtoonSkin) {
  const vertex = new Vector3();
  let min = Infinity;
  for (const mesh of soles.length ? soles : [body]) {
    for (const index of contactVertices(mesh, "feet")) {
      mesh.getVertexPosition(index, vertex).applyMatrix4(mesh.matrixWorld);
      min = Math.min(min, vertex.y);
    }
  }
  return min;
}

const point = (bone: Object3D) => new Vector3().setFromMatrixPosition(bone.matrixWorld);

function seatedThigh({ hip, knee, ankle, toe }: WebtoonSkin["left"]) {
  const thigh = point(knee).sub(point(hip));
  const shank = point(ankle).sub(point(knee)).normalize();
  const forward = point(toe).sub(point(ankle)).setY(0).normalize();
  // 양 무릎이 각 발끝 쪽으로 나오고 두 종아리가 아래를 향할 때만 지지면을 만든다.
  if (shank.y > -0.7 || Math.abs(thigh.y) > thigh.length() * 0.4) return null;
  thigh.setY(0);
  return thigh.dot(forward) > thigh.length() * 0.6 ? thigh : null;
}

type Legs = Pick<WebtoonSkin, "left" | "right">;

function seatedFrame(skin: Legs) {
  const a = seatedThigh(skin.left), b = seatedThigh(skin.right);
  if (!a || !b || a.dot(b) <= 0) return null;
  const forward = a.add(b).multiplyScalar(0.5);
  const reach = forward.length();
  if (!(reach > 1e-6)) return null;
  forward.normalize();
  const left = point(skin.left.hip), right = point(skin.right.hip);
  const span = Math.hypot(left.x - right.x, left.z - right.z);
  const center = left.add(right).multiplyScalar(0.5);
  const depth = Math.max(1.1 * reach, 1.65 * span);
  const width = Math.max(1.25 * reach, 2.5 * span);
  return { center, forward, width, depth };
}

// 모델을 교체하면 루트도 교체된다. 실제 포즈와 월드 위치는 캐시하지 않는다.
const planLegs = new WeakMap<Object3D, { legs: Legs | null; workshop?: SkinnedMesh }>();

/** 좌판 높이 판정에 필요한 정점 스키닝 없이 평면도에 표시할 위치와 방향만 읽는다. */
export function readStageSeatPlan(root: Object3D) {
  const workshop = stageWorkshopBody(root);
  let plan = planLegs.get(root);
  if (!plan || plan.workshop !== workshop) {
    const skin = findStageContactSkin(root);
    plan = { workshop, legs: skin && { left: skin.left, right: skin.right } };
    planLegs.set(root, plan);
  }
  const { legs } = plan;
  if (!legs) return null;
  legs.left.toe.updateWorldMatrix(true, false);
  legs.right.toe.updateWorldMatrix(true, false);
  const frame = seatedFrame(legs);
  if (!frame) return null;
  const { center, forward, depth } = frame;
  center.addScaledVector(forward, depth * 0.15);
  return { x: center.x, z: center.z, yaw: Math.atan2(forward.x, forward.z), seated: true };
}

/** 포즈와 배치가 반영된 인물 루트에서 의자에 닿는 신체 지점과 발밑을 함께 잰다. */
export function measureStageSeatSupport(root: Object3D): StageSeatSupport | null {
  const skin = findStageContactSkin(root);
  if (!skin) return null;
  root.parent?.updateWorldMatrix(true, false);
  root.updateMatrixWorld(true);
  const frame = seatedFrame(skin);
  if (!frame) return null;
  const { center, forward, width, depth } = frame;
  const vertex = new Vector3();
  let seatY = Infinity;
  for (const index of contactVertices(skin.body, "seat")) {
    skin.body.getVertexPosition(index, vertex).applyMatrix4(skin.body.matrixWorld);
    const x = vertex.x - center.x, z = vertex.z - center.z;
    // 허벅지 끝이 처져도 골반 근처만 받치도록 좌판 뒤쪽의 피부를 기준으로 한다.
    if (Math.abs(x * forward.z - z * forward.x) > width / 2
      || Math.abs(x * forward.x + z * forward.z) > depth * 0.36) continue;
    seatY = Math.min(seatY, vertex.y);
  }
  const floorY = measureStageWebtoonSoleY(skin);
  if (!(seatY > floorY && seatY < center.y) || ![seatY, floorY, width, depth].every(Number.isFinite)) return null;
  center.addScaledVector(forward, depth * 0.15).setY(seatY);
  return { center: [center.x, center.y, center.z], rotationY: Math.atan2(forward.x, forward.z), width, depth, floorY };
}

/** 새 장면은 원고의 루트 높이를 배치 좌표로 대체한다. 미리보기에서 잰 밑창과 루트의 간격만 옮긴다. */
export function groundSeatedStageLead(cast: StudioCharacterStageCast, root: Object3D | null | undefined): StudioCharacterStageCast {
  if (!root?.isObject3D) return cast;
  const support = measureStageSeatSupport(root);
  if (!support) return cast;
  const offset = root.getWorldPosition(new Vector3()).y - support.floorY;
  if (!Number.isFinite(offset) || Math.abs(offset) > 1.5) return cast;
  const [x, y, z] = cast.lead.position;
  return { ...cast, lead: { ...cast.lead, position: [x, y + offset, z] } };
}
