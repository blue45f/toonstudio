import { Mesh, SkinnedMesh, Vector3, type Object3D } from "three";

import { sameStageHeldArtwork } from "../contracts/studio-shared-3d-actor-hands";
import { createStageActorDetailFit, type StageDetailAngle } from "./studio-bg3d-actor-detail-fit";
import { stageSubjectObject, type StageCameraHost } from "./studio-bg3d-camera-composition";
import { isStudioBg3dRendererHelper } from "./studio-bg3d-capture-exclusion";
import { readStageFaceViewDirection } from "./studio-stage-face-view";
import { readStagePortraitRig } from "./studio-bg3d-portrait-framing";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { resolveStageCameraSubjects, type StudioStageModel } from "./studio-stage-dialogue-pair";
import { readStageHandViewDirection } from "./studio-stage-hand-view";
import { measureStageVrmDetail } from "./studio-stage-vrm-details";
import { createStageModelResolver, stageWebtoonActorForHash } from "./studio-stage-model-identity";

export type StageActorDetailShot = "figure" | "sideView" | "headshot" | "leftHand" | "rightHand";
/** 원래 구도로 돌아갈 기록과 별도로, 편집 도구를 잠시 가릴 동안만 보관한다. */
export interface StageActorDetailPreview {
  readonly portrait?: {
    readonly actorId: string;
    readonly propIds: readonly string[];
    readonly objects: { readonly current: ReadonlyMap<string, Object3D> };
  };
  readonly shot: StageActorDetailShot;
  readonly target: string;
  readonly view: StudioBg3dCameraSettings;
}

export type StageActorDetailResult =
  | { readonly ok: true; readonly camera: StudioBg3dCameraSettings; readonly original: StudioBg3dCameraSettings; readonly angleApplied?: boolean }
  | { readonly ok: false; readonly reason: "selection" | "hidden" | "loading" | "unavailable" | "joint" | "framing" };

type Host = StageCameraHost & Pick<StudioStageSpawnerHostLike,
  "getCustomModels" | "getSelectedCustomModel" | "selectedIdsRef"
> & {
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly sharedCharacterCaptureElementIds?: readonly string[];
  readonly includeSharedCharactersInCapture?: boolean;
};
type Detail = Exclude<StageActorDetailShot, "figure" | "sideView">;
type Regions = Record<Detail, number[]>;

const regions = new WeakMap<SkinnedMesh, Pick<SkinnedMesh, "geometry" | "skeleton"> & { parts: Regions }>();
const boneName = (bone: Object3D) => bone.name.replace(/^mixamorig:?/u, "");

/** 스킨에 실제 연결된 관절만 쓴다. 좌우가 뒤집힌 시점이나 팔짱에서도 같은 손을 고른다. */
function detailJoints(mesh: SkinnedMesh, shot: Detail) {
  const bones = mesh.skeleton.bones;
  const named = new Map(bones.map(bone => [boneName(bone), bone]));
  if (named.size !== bones.length) return null;
  if (shot === "headshot") {
    const head = named.get("Head"), neck = named.get("Neck");
    if (!neck || !head || head.parent !== neck) return null;
    // 정수리 보조 관절은 머리카락보다 한참 위에도 있다. 실제 메시와 목 윗부분을 담는다.
    return [head, neck];
  }
  const prefix = shot === "leftHand" ? "Left" : "Right";
  const wrist = named.get(prefix + "Hand");
  if (!wrist || !wrist.parent || wrist.parent !== named.get(prefix + "ForeArm")) return null;
  const points = [wrist];
  for (const digit of ["Thumb", "Index", "Middle", "Ring", "Pinky"]) {
    let parent = wrist;
    for (let index = 1; index <= 4; index++) {
      const joint = named.get(prefix + "Hand" + digit + index);
      if (!joint || joint.parent !== parent) return null;
      parent = joint;
    }
    points.push(parent);
  }
  return points;
}

/** 한 번 분류한 정점 번호만 보관한다. 손가락 회전·표정·이동이 반영된 좌표는 매번 읽는다. */
function detailVertices(mesh: SkinnedMesh) {
  const cached = regions.get(mesh);
  if (cached && cached.geometry === mesh.geometry && cached.skeleton === mesh.skeleton) return cached.parts;
  const indices = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  const count = mesh.geometry.getAttribute("position")?.count;
  if (!count || indices?.count !== count || weights?.count !== count
    || indices.itemSize !== 4 || weights.itemSize !== 4) return null;
  const parts = mesh.skeleton.bones.map(bone => {
    const name = boneName(bone);
    if (name.startsWith("LeftHand")) return "leftHand";
    if (name.startsWith("RightHand")) return "rightHand";
    return /^(?:Head|TS_(?:Head|Portrait)Crown)$/u.test(name) ? "headshot" : null;
  });
  const result: Regions = { headshot: [], leftHand: [], rightHand: [] };
  for (let index = 0; index < count; index++) {
    let head = 0, left = 0, right = 0;
    for (let slot = 0; slot < 4; slot++) {
      const weight = weights.getComponent(index, slot);
      if (weight === 0) continue;
      const joint = indices.getComponent(index, slot);
      if (!(weight > 0 && weight <= 1) || !mesh.skeleton.boneInverses[joint]) return null;
      if (parts[joint] === "headshot") head += weight;
      if (parts[joint] === "leftHand") left += weight;
      if (parts[joint] === "rightHand") right += weight;
    }
    if (head >= 0.5) result.headshot.push(index);
    if (left >= 0.5) result.leftHand.push(index);
    if (right >= 0.5) result.rightHand.push(index);
  }
  regions.set(mesh, { geometry: mesh.geometry, skeleton: mesh.skeleton, parts: result });
  return result;
}

function measure(mesh: Mesh, include: (vertex: Vector3) => void, indices?: readonly number[]) {
  const vertex = new Vector3();
  const count = indices?.length ?? mesh.geometry.getAttribute("position")?.count;
  if (!count) return false;
  for (let i = 0; i < count; i++) {
    mesh.getVertexPosition(indices ? indices[i] : i, vertex).applyMatrix4(mesh.matrixWorld);
    include(vertex);
  }
  return true;
}

function measureActor(mesh: SkinnedMesh, shot: StageActorDetailShot, include: (vertex: Vector3) => void) {
  if (shot === "figure" || shot === "sideView") return measure(mesh, include);
  const points = detailJoints(mesh, shot);
  if (!points) return false;
  const indices = detailVertices(mesh)?.[shot];
  if (!indices?.length || !measure(mesh, include, indices)) return false;
  const vertex = new Vector3();
  for (const bone of points) include(vertex.setFromMatrixPosition(bone.matrixWorld));
  return true;
}

function shown(h: Host, model: StudioStageModel) {
  return model.visible !== false && h.effectivelyVisibleLayerIds?.has(model.id) !== false;
}

function visible(root: Object3D) {
  for (let node: Object3D | null = root; node; node = node.parent) {
    if (!node.visible || isStudioBg3dRendererHelper(node)) return false;
  }
  return true;
}

function rendered(h: Host, mesh: Mesh) {
  const surfaces = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return visible(mesh) && h.captureRef?.current?.camera?.layers.test(mesh.layers) !== false
    && mesh.geometry.drawRange.count > 0 && surfaces.some(material => material.visible && material.opacity > 0);
}

function registeredObject(h: Host, model: StudioStageModel): Object3D | "unavailable" | "loading" | "hidden" {
  if (h.failedCloneIds?.has(model.id)) return "unavailable";
  const root = h.primitiveObjectsRef?.current.get(model.id);
  if (!root || h.readyCloneIds?.has(model.id) === false) return "loading";
  const id = root.userData.studioBg3dEntityId;
  if (id !== undefined && id !== model.id) return "loading";
  return visible(root) ? root : "hidden";
}

// 수동으로 묶은 다른 인물이나 소품도 배치 그룹 아래에 들어가므로 장면 객체 경계에서 멈춘다.
function actorSkin(h: Host, root: Object3D) {
  const entities = new Set(h.primitiveObjectsRef?.current.values());
  const pending = [root];
  let skin: SkinnedMesh | undefined;
  while (pending.length) {
    const node = pending.pop();
    if (!node || node !== root && entities.has(node)) continue;
    if (node instanceof SkinnedMesh) {
      if (skin) return null;
      skin = node;
    }
    pending.push(...node.children);
  }
  return skin;
}

interface DetailOptions {
  readonly handView: boolean;
  readonly faceView?: boolean;
  readonly faceYaw?: number;
  readonly previous?: StageDetailAngle;
}

/** 현재 양 어깨를 이은 축으로 몸의 정면을 잡는다. 소품과 머리 방향, 장면의 이전 카메라에 영향받지 않는다. */
function sideViewDirection(body: Object3D) {
  const rig = readStagePortraitRig(body);
  const bones = body instanceof SkinnedMesh ? body.skeleton.bones : [];
  const named = new Map(bones.map(bone => [boneName(bone), bone]));
  if (named.size !== bones.length) return null;
  const hips = rig ? rig.getRawBoneNode("hips") : named.get("Hips");
  const left = rig ? rig.getRawBoneNode("leftUpperArm") : named.get("LeftArm");
  const right = rig ? rig.getRawBoneNode("rightUpperArm") : named.get("RightArm");
  const leftLeg = rig ? rig.getRawBoneNode("leftUpperLeg") : named.get("LeftUpLeg");
  const rightLeg = rig ? rig.getRawBoneNode("rightUpperLeg") : named.get("RightUpLeg");
  if (!hips || !left || !right || !leftLeg || !rightLeg || (rig && !body.getObjectById(hips.id))) return null;
  const joints = [left, right, leftLeg, rightLeg];
  if (new Set(joints).size !== joints.length || joints.some(node => !hips.getObjectById(node.id))) return null;
  const point = (node: Object3D) => new Vector3().setFromMatrixPosition(node.matrixWorld);
  const across = point(left).sub(point(right)).setY(0);
  const pelvis = point(leftLeg).sub(point(rightLeg)).setY(0);
  const determinant = hips.matrixWorld.determinant();
  if (!Number.isFinite(determinant) || !determinant || !(across.lengthSq() > 1e-12 && pelvis.lengthSq() > 1e-12)
    || !(across.normalize().dot(pelvis.normalize()) > 0)) return null;
  // 반사 배율도 고려해 정면에서 인물의 왼쪽으로 60°, 위로 12° 이동한다.
  const forward = new Vector3(-across.z, 0, across.x).multiplyScalar(Math.sign(determinant));
  return forward.multiplyScalar(Math.cos(Math.PI / 3)).addScaledVector(across, Math.sin(Math.PI / 3))
    .setY(Math.tan(Math.PI / 15)).normalize();
}

function detailFit(h: Host, shot: StageActorDetailShot, body: Object3D, options?: DetailOptions) {
  const side = shot === "leftHand" ? "left" : shot === "rightHand" ? "right" : null;
  const direction = shot === "sideView" ? sideViewDirection(body)
    : options?.faceView && shot === "headshot" ? readStageFaceViewDirection(body, options.faceYaw)
    : options?.handView && side ? readStageHandViewDirection(body, side) : null;
  if ((shot === "sideView" || options?.faceYaw) && !direction) return "joint";
  return createStageActorDetailFit(h, shot === "figure" || shot === "sideView" ? 1.12 : 1.2, direction, options?.previous);
}

/** 원고 연결과 렌더된 몸의 원본 및 배치가 모두 같을 때만 확대한다. */
function resolveLinkedDetail(h: Host, shot: StageActorDetailShot, options?: DetailOptions): StageActorDetailResult {
  const source = h.effectiveSelectedSharedCharacter;
  if (!source || h.effectiveSelectedSharedCharacterElementId !== source.elementId || h.selectedPrimitive
    || h.selectedCustomModel || h.selectedIds?.size || h.selectedIdsRef?.current.size) return { ok: false, reason: "selection" };
  const actors = resolveStageCameraSubjects(h, []).actors.filter(actor => actor.linked?.elementId === source.elementId);
  const [actor] = actors;
  const current = h.sharedCharacters?.find(item => item.elementId === source.elementId);
  if (actors.length !== 1 || !actor?.linked || actor.linked.runtimeKey !== source.runtimeKey
    || !sameStageHeldArtwork(current?.heldArtwork, source.heldArtwork)
    || actor.linked.sourceHash !== source.sourceHash || actor.linked.placementHash !== source.placementHash) {
    return { ok: false, reason: "selection" };
  }
  if (actor.previewOnly || h.includeSharedCharactersInCapture === false
    || !h.sharedCharacterCaptureElementIds?.includes(source.elementId)) return { ok: false, reason: "hidden" };
  if (actor.status === "unavailable") return { ok: false, reason: "unavailable" };
  if (h.sharedCharacterStatuses?.[source.runtimeKey] !== "ready") return { ok: false, reason: "loading" };
  const root = stageSubjectObject(h, actor);
  if (!root) return { ok: false, reason: "loading" };
  try {
    root.parent?.updateWorldMatrix(true, false);
    root.updateMatrixWorld(true);
    const fit = detailFit(h, shot, root, options);
    if (fit === "joint") return { ok: false, reason: "joint" };
    if (!fit) return { ok: false, reason: "framing" };
    const reason = measureStageVrmDetail(
      root, shot === "sideView" ? "figure" : shot, fit.include, mesh => rendered(h, mesh), source.heldArtwork,
    );
    if (reason) return { ok: false, reason };
    const camera = fit.camera();
    return camera ? { ok: true, camera, original: fit.original, angleApplied: fit.angleApplied } : { ok: false, reason: "framing" };
  } catch {
    // 포즈 적용 중 원고가 교체되어 스킨이나 관절 연결이 사라졌다면 카메라는 그대로 둔다.
    return { ok: false, reason: "unavailable" };
  }
}

/** 구도 버튼을 누른 시점의 한 명만 측정한다. 선택·문서·카메라를 직접 바꾸지 않는다. */
export function resolveStageActorDetail(h: Host, shot: StageActorDetailShot, options?: DetailOptions): StageActorDetailResult {
  if (!h.selectedIds?.size && h.effectiveSelectedSharedCharacter) return resolveLinkedDetail(h, shot, options);
  const selected = h.selectedCustomModel;
  const ids = h.selectedIdsRef?.current ?? h.selectedIds;
  if (!selected?.modelId || h.selectedPrimitive || ids && (ids.size !== 1 || !ids.has(selected.id))) {
    return { ok: false, reason: "selection" };
  }
  const current = h.getSelectedCustomModel ? h.getSelectedCustomModel() : selected;
  const models = h.getCustomModels?.() ?? h.customModels ?? [selected];
  const matches = models.filter(item => item.id === selected.id);
  const [actor] = matches;
  if (current?.id !== selected.id || current.modelId !== selected.modelId || matches.length !== 1
    || !actor || actor.modelId !== selected.modelId) return { ok: false, reason: "loading" };
  if (!shown(h, actor) || !shown(h, selected) || !shown(h, current)) return { ok: false, reason: "hidden" };
  const identity = createStageModelResolver(h)(actor);
  if (identity.contentHash === null) return { ok: false, reason: "unavailable" };
  if (!stageWebtoonActorForHash(identity.contentHash)) return { ok: false, reason: "selection" };
  const root = registeredObject(h, actor);
  if (typeof root === "string") return { ok: false, reason: root };
  const skin = actorSkin(h, root);
  if (!skin) return { ok: false, reason: skin === null ? "joint" : "loading" };
  if (!rendered(h, skin)) return { ok: false, reason: "hidden" };
  const held = new Map<"left" | "right", Object3D>();
  for (const prop of models) {
    if (prop.parentId !== actor.id || !prop.handGrip || !shown(h, prop)
      || shot !== "figure" && shot !== "sideView" && shot !== prop.handGrip.side + "Hand") continue;
    const object = registeredObject(h, prop);
    if (typeof object === "string") return { ok: false, reason: object };
    if (object.parent !== root) return { ok: false, reason: "loading" };
    if (held.has(prop.handGrip.side)) return { ok: false, reason: "unavailable" };
    held.set(prop.handGrip.side, object);
  }
  // SkinnedMesh는 updateMatrixWorld에서 부착 모드의 역바인드 행렬도 갱신한다.
  root.parent?.updateWorldMatrix(true, false);
  root.updateMatrixWorld(true);
  try {
    const fit = detailFit(h, shot, skin, options);
    if (fit === "joint") return { ok: false, reason: "joint" };
    if (!fit) return { ok: false, reason: "framing" };
    if (!measureActor(skin, shot, fit.include)) return { ok: false, reason: "joint" };
    for (const prop of held.values()) {
      let found = false, measured = false;
      prop.traverse(node => {
        if (!(node instanceof Mesh)) return;
        found = true;
        if (rendered(h, node) && measure(node, fit.include)) measured = true;
      });
      if (!measured) return { ok: false, reason: found ? "hidden" : "loading" };
    }
    const camera = fit.camera();
    return camera ? { ok: true, camera, original: fit.original, angleApplied: fit.angleApplied } : { ok: false, reason: "framing" };
  } catch {
    // 모델 교체 도중 끊긴 본이나 정점 버퍼로 일부만 맞추지 않는다.
    return { ok: false, reason: "unavailable" };
  }
}
