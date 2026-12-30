import { BackSide, Box3, DoubleSide, InstancedMesh, Mesh, Ray, SkinnedMesh, Vector3 } from "three";
import type { Material, Matrix4, Object3D } from "three";

import type { StudioBg3dWorldBounds } from "./studio-bg3d-camera-application";
import type { StageCameraHost } from "./studio-bg3d-camera-composition";
import { resolveStudioBg3dCameraNearClip } from "./studio-bg3d-camera-orientation";
import { isStudioBg3dRendererHelper } from "./studio-bg3d-capture-exclusion";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { studioSixPassActorForObject } from "./studio-bg3d-six-pass-cast";
import type { StageDialogueActor } from "./studio-stage-dialogue-pair";

type Vec3 = StudioBg3dWorldBounds["min"];
type Face = {
  root: Object3D;
  bounds: StudioBg3dWorldBounds;
  base: Vec3;
  height: number;
  anchors?: { head?: Vec3; eyes?: Vec3 };
};
type View = StudioBg3dCameraSettings;
export type StageVisibilityObstacle = {
  mesh: Mesh;
  owner?: Face;
  box?: Box3;
  inverse: Matrix4;
  ranges: { start: number; end: number; side: number }[];
  weight: number;
};
type Visibility = "clear" | "blocked" | "unknown";

// 세 컷과 대안 전부가 한 예산을 쓴다. 매 프레임 검사하거나 큰 모델을 통째로 복제하지 않는다.
const MAX_NODES = 4096;
const MAX_MESHES = 512;
const MAX_GROUPS = 128;
export const STAGE_VISIBILITY_TRIANGLE_BUDGET = 180_000;

function opaque(material: Material | undefined) {
  return material?.visible && material.colorWrite && !material.transparent && material.opacity >= 1
    && !material.alphaTest && !material.alphaHash && !material.clippingPlanes?.length
    && !("displacementMap" in material && material.displacementMap)
    && !("transmission" in material && material.transmission);
}

export function stageVisibilityObstacles(
  h: StageCameraHost, actors: readonly StageDialogueActor[], pair: readonly Face[], exclude?: ReadonlySet<Object3D>,
) {
  const document = h.sceneBaseDocument;
  const render = document && "render" in document ? document.render : null;
  if (render && typeof render === "object" && "sectionPlanes" in render
    && Array.isArray(render.sectionPlanes) && render.sectionPlanes.length) return null;
  const camera = h.captureRef?.current?.camera;
  const objects = h.primitiveObjectsRef?.current;
  if ((objects?.size ?? 0) > MAX_NODES || actors.length > MAX_NODES
    || actors.some(actor => !actor.previewOnly && actor.status !== "ready")) return null;
  const roots = new Set(objects?.values());
  for (const face of pair) roots.add(face.root);
  // 연결 인물은 선택 상자와 별도로 등록된다. 동명이거나 교체된 원고의 모델은 쓰지 않는다.
  const remaining = new Map(actors.flatMap(({ linked, status, previewOnly }) =>
    linked && !previewOnly && status === "ready" ? [[linked.elementId, linked] as const] : []));
  for (const face of pair) {
    const actor = studioSixPassActorForObject(face.root);
    if (actor) remaining.delete(actor.elementId);
  }
  let budget = MAX_NODES;
  const pending = camera?.parent ? [camera.parent] : [];
  while (remaining.size && pending.length) {
    const node = pending.pop();
    budget -= 1;
    if (!node || budget < node.children.length + pending.length) return null;
    if (!node.visible || isStudioBg3dRendererHelper(node)) continue;
    const actor = remaining.get(node.userData.studioShared3dCharacterElementId);
    const source = actor && studioSixPassActorForObject(node);
    if (actor && source?.elementId === actor.elementId && source.sourceHash === actor.sourceHash
      && source.placementHash === actor.placementHash) {
      roots.add(node);
      remaining.delete(actor.elementId);
    } else pending.push(...node.children);
  }
  if (remaining.size) return null;
  const meshes: StageVisibilityObstacle[] = [];
  const visited = new Set<Object3D>();
  const stack = [...roots];
  while (stack.length) {
    const node = stack.pop();
    if (!node || visited.has(node) || exclude?.has(node)) continue;
    visited.add(node);
    budget -= 1;
    if (budget < node.children.length + stack.length) return null;
    if (!node.visible || isStudioBg3dRendererHelper(node)) continue;
    stack.push(...node.children);
    if (!(node instanceof Mesh) || (camera && !camera.layers.test(node.layers))) continue;
    let owner: Face | undefined, hidden = false, depth = 0;
    for (let parent: Object3D | null = node; parent; parent = parent.parent) {
      if (++depth > 128) return null;
      if (exclude?.has(parent) || !parent.visible || isStudioBg3dRendererHelper(parent)) { hidden = true; break; }
      owner ??= pair.find(face => face.root === parent);
    }
    if (hidden) continue;
    const { geometry, material } = node;
    const positions = geometry.getAttribute("position");
    const count = geometry.index?.count ?? positions?.count ?? 0;
    if (!count) continue;
    if (!positions || positions.itemSize < 3 || geometry.groups.length > MAX_GROUPS
      || meshes.length >= MAX_MESHES || node instanceof InstancedMesh) return null;
    const groups = Array.isArray(material) ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
    const ranges: StageVisibilityObstacle["ranges"] = [];
    for (const group of groups) {
      const surface = Array.isArray(material) ? material[group.materialIndex ?? 0] : material;
      if (!opaque(surface)) continue;
      const start = Math.max(group.start, geometry.drawRange.start);
      const end = Math.min(group.start + group.count, count, geometry.drawRange.start + geometry.drawRange.count);
      if (end - start >= 3) ranges.push({ start, end, side: surface.side });
    }
    if (!ranges.length) continue;
    node.updateWorldMatrix(true, false);
    if (!node.matrixWorld.elements.every(Number.isFinite) || Math.abs(node.matrixWorld.determinant()) < 1e-14) return null;
    // 스키닝·표정은 원본 지오메트리의 상자 밖까지 움직인다. 두 주연은 방금 실측한 범위를 쓴다.
    const skin = node instanceof SkinnedMesh;
    const morphs = geometry.morphAttributes.position?.length ?? 0;
    const box = owner ? new Box3(new Vector3(...owner.bounds.min), new Vector3(...owner.bounds.max))
      : skin || morphs ? undefined : geometry.boundingBox?.clone().applyMatrix4(node.matrixWorld);
    meshes.push({ mesh: node, owner, box, inverse: node.matrixWorld.clone().invert(), ranges, weight: (skin ? 4 : 1) + morphs });
  }
  return meshes;
}

/** 앞에 있는 실제 불투명 삼각형만 센다. 선택용 raycast 설정이나 자세 변경 전의 구체 캐시를 쓰지 않는다. */
function createProbe(meshes: readonly StageVisibilityObstacle[]) {
  const ray = new Ray(), local = new Ray(), point = new Vector3(), forward = new Vector3();
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  let remaining = STAGE_VISIBILITY_TRIANGLE_BUDGET;
  function probe(view: View, face: Face, eye: Vector3): Visibility {
    ray.origin.set(...view.position);
    forward.set(...view.target).sub(ray.origin).normalize();
    ray.direction.subVectors(eye, ray.origin);
    if (view.projection === "orthographic") {
      // 직교 투영에서는 눈앞을 지나는 평행 광선을 카메라 깊이에서 시작한다.
      ray.origin.copy(eye).addScaledVector(forward, -ray.direction.dot(forward));
      ray.direction.copy(forward);
    } else ray.direction.normalize();
    const far = ray.origin.distanceTo(eye) - face.height * 0.025;
    const near = resolveStudioBg3dCameraNearClip(view.nearClip) / forward.dot(ray.direction);
    if (!(far > near && near > 0)) return "unknown";
    for (const { mesh, owner, box, inverse, ranges, weight } of meshes) {
      if (owner === face) continue;
      if (box && !box.containsPoint(ray.origin)
        && (!ray.intersectBox(box, point) || point.distanceTo(ray.origin) > far)) continue;
      local.copy(ray).applyMatrix4(inverse);
      const index = mesh.geometry.index;
      for (const { start, end, side } of ranges) {
        for (let i = start; i + 2 < end; i += 3) {
          remaining -= weight;
          if (remaining < 0) return "unknown";
          mesh.getVertexPosition(index ? index.getX(i) : i, a);
          mesh.getVertexPosition(index ? index.getX(i + 1) : i + 1, b);
          mesh.getVertexPosition(index ? index.getX(i + 2) : i + 2, c);
          if (!Number.isFinite(a.lengthSq() + b.lengthSq() + c.lengthSq())) return "unknown";
          if (!local.intersectTriangle(side === BackSide ? c : a, b, side === BackSide ? a : c, side !== DoubleSide, point)) continue;
          const distance = point.applyMatrix4(mesh.matrixWorld).distanceTo(ray.origin);
          if (distance >= near && distance <= far) return "blocked";
        }
      }
    }
    return "clear";
  }
  return (view: View, faces: readonly Face[], alternative: boolean): Visibility => {
    for (const face of faces) {
      const head = face.anchors?.eyes ?? face.anchors?.head;
      if (!head) return "unknown";
      const center = new Vector3(...head);
      const axis = view.projection === "orthographic" ? view.target : head;
      const side = new Vector3(view.position[2] - axis[2], 0, axis[0] - view.position[0]).setLength(face.height * 0.031);
      const middle = probe(view, face, center);
      if (middle === "unknown" || (alternative && middle === "blocked")) return middle;
      if (middle === "clear" && !alternative) continue;
      // 원 구도는 중심과 한쪽 볼이 함께 가릴 때만 바꾸고, 새 구도는 세 점을 모두 확인한다.
      for (const direction of [-1, 1]) {
        const cheek = probe(view, face, center.clone().addScaledVector(side, direction));
        if (cheek !== "clear") return cheek;
      }
    }
    return "clear";
  };
}

function prepareProbe(h: StageCameraHost, actors: readonly StageDialogueActor[], pair: readonly Face[], exclude?: ReadonlySet<Object3D>) {
  try {
    const meshes = stageVisibilityObstacles(h, actors, pair, exclude);
    return meshes && createProbe(meshes);
  } catch {
    // 장면 교체 중 사라진 버퍼가 있어도 기존의 세 컷 계산과 저장은 계속한다.
    return null;
  }
}

/** 한 번의 촬영 또는 확인 요청에서 모든 인물이 같은 장애물 목록과 계산 한도를 쓴다. */
export function createStageFaceProbe(
  h: StageCameraHost, actors: readonly StageDialogueActor[], subjects: readonly Face[], exclude?: ReadonlySet<Object3D>,
) {
  let probe = prepareProbe(h, actors, subjects, exclude);
  return (view: View, faces: readonly Face[], alternative = false): Visibility => {
    try {
      return probe?.(view, faces, alternative) ?? "unknown";
    } catch {
      // 손상된 스키닝 데이터의 정점은 가림의 근거로 쓰지 않는다.
      probe = null;
      return "unknown";
    }
  };
}

export function createDialogueVisibilityCheck(
  h: StageCameraHost, actors: readonly StageDialogueActor[], pair: readonly [Face, Face], normal: Vec3,
) {
  const check = createStageFaceProbe(h, actors, pair);
  return (original: View, faces: readonly Face[], fit: (position: Vec3) => View | null) => {
    const result = check(original, faces, false);
    if (result !== "blocked") return { camera: original, visibility: result };
    const yaw = Math.atan2(original.position[0] - original.target[0], original.position[2] - original.target[2]);
    // 좌우로 조금씩 물러나거나 시점만 10도 높인다. 대화축을 넘는 대안은 채택하지 않는다.
    for (const degrees of [12, -12, 0, 24, -24]) {
      const angle = yaw + degrees * Math.PI / 180;
      const candidate = fit([Math.sin(angle), degrees ? 0 : Math.tan(Math.PI / 18), Math.cos(angle)]);
      if (!candidate || (candidate.position[0] - pair[0].base[0]) * normal[0]
        + (candidate.position[2] - pair[0].base[2]) * normal[2] <= 0) continue;
      const status = check(candidate, faces, true);
      if (status === "clear") return { camera: candidate, visibility: "adjusted" as const };
      if (status === "unknown") break;
    }
    return { camera: original, visibility: "blocked" as const };
  };
}
