import type { VRM } from "@pixiv/three-vrm";
import { Matrix3, Mesh, Plane, SkinnedMesh, Vector3, type Object3D } from "three";

import { sameStageHeldArtwork } from "../contracts/studio-shared-3d-actor-hands";
import type { StudioShared3dHeldArtwork } from "../contracts/studio-shared-3d-stage-collection-normalize";
import { readStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { visitStudioBg3dDrawnVertices } from "./studio-bg3d-vrm-sole";

type Detail = "headshot" | "leftHand" | "rightHand";
type Rig = Pick<VRM["humanoid"], "getRawBoneNode"> & Partial<Pick<VRM["humanoid"], "getNormalizedBoneNode">>;

type HeldView = StudioShared3dHeldArtwork & { readonly mesh: Mesh; readonly isCurrent: () => boolean };
const heldViews = new WeakMap<Object3D, HeldView>();

/** 소품은 VRM과 같은 부모 아래 그린다. 같은 배우를 다시 연 뒤 지난 표시의 해제가 늦어져도 새 표시를 지우지 않는다. */
export function registerStageVrmHeldView(root: Object3D, view: HeldView) {
  heldViews.set(root, view);
  return () => {
    if (heldViews.get(root) === view) heldViews.delete(root);
  };
}

function detailRegion(rig: Rig, shot: Detail) {
  const raw = rig.getRawBoneNode(shot === "headshot" ? "head" : shot);
  if (!raw) return null;
  const family = new Set<Object3D>();
  raw.traverse(node => family.add(node));
  if (shot !== "headshot") return { family };

  // 작업실이 붙인 앞머리·머리핀은 원본 스킨과 달리 정규화 머리 아래에 있다.
  const head = rig.getNormalizedBoneNode?.("head");
  head?.traverse(node => family.add(node));
  const neck = rig.getRawBoneNode("neck");
  const anchor = neck ?? rig.getRawBoneNode("chest") ?? rig.getRawBoneNode("spine");
  if (!anchor) return { family };

  // 긴 머리의 끝이 허리까지 내려와도 턱과 정수리·왕관이 구도의 중심에 남는다.
  const base = new Vector3().setFromMatrixPosition(anchor.matrixWorld);
  const top = new Vector3().setFromMatrixPosition(raw.matrixWorld);
  // VRM에서 목은 선택 관절이다. 없으면 가슴과 머리 사이의 위쪽 1/4만 담는다.
  if (!neck) base.lerp(top, 0.75);
  const up = head
    ? new Vector3(0, 1, 0).applyNormalMatrix(new Matrix3().getNormalMatrix(head.matrixWorld))
    : top.sub(base).normalize();
  return { family, floor: new Plane().setFromNormalAndCoplanarPoint(up, base) };
}

/** 같은 손목과 손가락 사이에 분산된 가중치를 더한다. 양손이 겹쳐도 가까운 손으로 바뀌지 않는다. */
function skinRegion(mesh: SkinnedMesh, family?: ReadonlySet<Object3D>) {
  const joints = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  const count = mesh.geometry.getAttribute("position")?.count;
  if (!mesh.skeleton || !count || joints?.count !== count || weights?.count !== count
    || joints.itemSize !== 4 || weights.itemSize !== 4) return null;
  const { bones, boneInverses } = mesh.skeleton;
  const selected = family && bones.map(bone => family.has(bone));
  return (vertex: number) => {
    let weight = 0, total = 0;
    for (let slot = 0; slot < 4; slot++) {
      const value = weights.getComponent(vertex, slot);
      if (value === 0) continue;
      const joint = joints.getComponent(vertex, slot);
      if (!(value > 0 && value <= 1) || !bones[joint] || !boneInverses[joint]) return null;
      if (selected?.[joint]) weight += value;
      total += value;
    }
    if (Math.abs(total - 1) > 0.01) return null;
    return !selected || weight >= total / 2;
  };
}

/** 호출자가 갱신한 월드 행렬로 현재 보이는 삼각형만 측정한다. 정점 배열을 공유하는 분할 메시도 각각의 인덱스를 쓴다. */
export function measureStageVrmDetail(
  root: Object3D,
  shot: "figure" | Detail,
  include: (vertex: Vector3) => void,
  rendered: (mesh: Mesh) => boolean,
  held?: StudioShared3dHeldArtwork | null,
): "joint" | "hidden" | "unavailable" | "loading" | null {
  const rig = readStagePortraitRig(root);
  if (!rig) return "unavailable";
  const region = shot === "figure" ? undefined : detailRegion(rig, shot);
  if (region === null) return "joint";

  let invalid = false;
  const point = new Vector3();
  function measure(mesh: Mesh, selected?: NonNullable<ReturnType<typeof skinRegion>>) {
    let measured = false;
    visitStudioBg3dDrawnVertices(mesh, vertex => {
      if (invalid) return;
      const belongs = selected?.(vertex);
      if (belongs === null) { invalid = true; return; }
      if (belongs === false) return;
      mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld);
      if (!Number.isFinite(point.lengthSq())) { invalid = true; return; }
      if (region?.floor && region.floor.distanceToPoint(point) < 0) return;
      include(point);
      measured = true;
    });
    return measured;
  }

  let actor = false;
  root.traverseVisible(mesh => {
    if (invalid || !(mesh instanceof Mesh) || !rendered(mesh)) return;
    const skin = mesh instanceof SkinnedMesh;
    if (region && !skin && !region.family.has(mesh)) return;
    const selected = skin ? skinRegion(mesh, region?.family) : undefined;
    if (selected === null) { invalid = true; return; }
    if (measure(mesh, selected)) actor = true;
  });
  if (invalid) return "unavailable";
  if (!actor) return "hidden";
  if (!held || (shot !== "figure" && shot !== held.side + "Hand")) return null;

  // 부모를 순회하면 다른 배우나 선택 도우미까지 담긴다. 확인을 마친 해당 손의 표시만 더한다.
  const view = heldViews.get(root);
  if (!view || !sameStageHeldArtwork(view, held)) return "loading";
  if (!root.parent || view.mesh.parent !== root.parent || !view.isCurrent()) return "unavailable";
  if (!view.mesh.visible || !rendered(view.mesh)) return "hidden";
  view.mesh.updateWorldMatrix(true, false);
  const measured = measure(view.mesh);
  return invalid ? "unavailable" : measured ? null : "hidden";
}
