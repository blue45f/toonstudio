import { BackSide, Box3, DoubleSide, Ray, Triangle, Vector3, type Object3D } from "three";
import type { StudioBg3dWorldBounds } from "./studio-bg3d-camera-application";
import type { StageCameraHost } from "./studio-bg3d-camera-composition";
import { resolveStudioBg3dCameraNearClip } from "./studio-bg3d-camera-orientation";
import {
  stageVisibilityObstacles, STAGE_VISIBILITY_TRIANGLE_BUDGET, type StageVisibilityObstacle,
} from "./studio-bg3d-dialogue-visibility";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { studioSixPassActorForObject } from "./studio-bg3d-six-pass-cast";
import type { StageDialogueActor } from "./studio-stage-dialogue-pair";

type Point = StudioBg3dWorldBounds["min"];
type View = StudioBg3dCameraSettings;
type Portrait = {
  root: Object3D;
  bounds: StudioBg3dWorldBounds;
  base: Point;
  height: number;
  anchors?: { head?: Point; eyes?: Point; chest?: Point; hips?: Point };
};
type Kind = "figure" | "waistUp" | "headshot" | "hands";
type Status = "clear" | "blocked" | "overlap" | "adjusted" | "unknown";
type Block = { box: Box3; start: number; end: number; side: number };

// 한 번의 구도 명령 안에서만 쓴다. 배경의 인접한 면을 묶어 모든 광선이 같은 범위를 재사용한다.
const BLOCK_INDICES = 16 * 3;

function indexSurfaces(meshes: readonly StageVisibilityObstacle[]) {
  let remaining = STAGE_VISIBILITY_TRIANGLE_BUDGET;
  const surfaces = [];
  const point = new Vector3();
  for (const { mesh, ranges, inverse, weight } of meshes) {
    const position = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
    const vertex = (i: number, out: Vector3) => {
      const id = index ? index.getX(i) : i;
      return weight === 1 ? out.fromBufferAttribute(position, id) : mesh.getVertexPosition(id, out);
    };
    const blocks: Block[] = [];
    for (const { start, end, side } of ranges) {
      const count = Math.floor((end - start) / 3);
      remaining -= count * weight;
      if (remaining < 0 || !Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(count)) return;
      const limit = start + count * 3;
      for (let first = start; first < limit; first += BLOCK_INDICES) {
        const last = Math.min(first + BLOCK_INDICES, limit);
        const box = new Box3();
        for (let i = first; i < last; i++) box.expandByPoint(vertex(i, point));
        if (!Number.isFinite(box.min.lengthSq() + box.max.lengthSq())) return;
        blocks.push({ box, start: first, end: last, side });
      }
    }
    surfaces.push({ mesh, inverse, blocks, vertex, weight });
  }
  return { surfaces, remaining };
}

type Index = NonNullable<ReturnType<typeof indexSurfaces>>;

/** 의자·손·옷깃 접촉과 구분하려고 머리와 몸통의 안쪽만 검사한다. */
function overlaps(index: Index, centers: readonly Vector3[], radius: number) {
  const core = new Box3().setFromPoints([...centers]).expandByScalar(radius);
  const bounds = new Box3(), triangle = new Triangle(), closest = new Vector3();
  const { a, b, c } = triangle;
  for (const { mesh, inverse, blocks, vertex, weight } of index.surfaces) {
    bounds.copy(core).applyMatrix4(inverse);
    for (const block of blocks) {
      if (!bounds.intersectsBox(block.box)) continue;
      for (let i = block.start; i < block.end; i += 3) {
        index.remaining -= weight;
        if (index.remaining < 0) return;
        vertex(i, a).applyMatrix4(mesh.matrixWorld);
        vertex(i + 1, b).applyMatrix4(mesh.matrixWorld);
        vertex(i + 2, c).applyMatrix4(mesh.matrixWorld);
        for (const center of centers) {
          if (triangle.closestPointToPoint(center, closest).distanceToSquared(center) < radius * radius) return true;
        }
      }
    }
  }
  return false;
}

function visibleFrom(index: Index, camera: View, focus: readonly Vector3[], height: number, alternative: boolean) {
  const eye = new Vector3(...camera.position);
  const forward = new Vector3(...camera.target).sub(eye).normalize();
  const side = new Vector3(-forward.z, 0, forward.x).normalize();
  if (!(side.lengthSq() > 0)) return;
  const ray = new Ray(), local = new Ray(), hit = new Vector3(), end = new Vector3();
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  const near = resolveStudioBg3dCameraNearClip(camera.nearClip);
  function blocked(target: Vector3) {
    const depth = end.subVectors(target, eye).dot(forward);
    if (!(depth > near)) return;
    if (camera.projection === "orthographic") ray.origin.copy(target).addScaledVector(forward, -depth);
    else ray.origin.copy(eye);
    ray.direction.subVectors(target, ray.origin).normalize();
    ray.origin.addScaledVector(ray.direction, near / forward.dot(ray.direction));
    const far = ray.origin.distanceTo(target) - height * 0.048;
    if (!(far > 0)) return;
    for (const { inverse, blocks, vertex, weight } of index.surfaces) {
      local.copy(ray).applyMatrix4(inverse);
      const lengthSq = ray.at(far, end).applyMatrix4(inverse).distanceToSquared(local.origin);
      for (const { box, start, end: last, side } of blocks) {
        if (!box.containsPoint(local.origin)
          && (!local.intersectBox(box, hit) || hit.distanceToSquared(local.origin) > lengthSq)) continue;
        for (let i = start; i < last; i += 3) {
          index.remaining -= weight;
          if (index.remaining < 0) return;
          vertex(i, a);
          vertex(i + 1, b);
          vertex(i + 2, c);
          if (local.intersectTriangle(side === BackSide ? c : a, b, side === BackSide ? a : c, side !== DoubleSide, hit)
            && hit.distanceToSquared(local.origin) <= lengthSq) return true;
        }
      }
    }
    return false;
  }
  for (const [i, center] of focus.entries()) {
    const middle = blocked(center);
    if (middle === undefined) return;
    if (alternative && middle) return false;
    if (!middle && !alternative) continue;
    // 원래 구도는 한 줄짜리 난간에 반응하지 않는다. 대안은 중심과 양옆 모두 확인한다.
    for (const sign of [-1, 1]) {
      const test = blocked(center.clone().addScaledVector(side, sign * height * (i ? 0.05 : 0.028)));
      if (test === undefined) return;
      if (test) return false;
    }
  }
  return true;
}

/** 가슴·머리가 가구에 들어갔을 때는 시점으로 해결한 것처럼 표시하지 않는다. */
export function stagePortraitVisibility(
  h: StageCameraHost, actor: StageDialogueActor, subject: Portrait, camera: View,
  alternative: (yawDegrees: number) => View | null, kind: Kind,
): { status: Status; camera: View } {
  const unknown = { status: "unknown", camera } as const;
  const { anchors, height } = subject;
  const face = anchors?.eyes ?? anchors?.head;
  const objects = h.primitiveObjectsRef?.current;
  if (!objects || !face || !(height > 0) || !Number.isFinite(height)
    || actor.status !== "ready" || actor.previewOnly || !subject.root.visible) return unknown;
  try {
    const focus = [new Vector3(...face)];
    const centers = anchors?.head ? [new Vector3(...anchors.head)] : [];
    if (kind !== "headshot" && anchors?.chest) {
      const chest = new Vector3(...anchors.chest);
      focus.push(chest);
      centers.push(chest);
      if (anchors.hips && chest.y > anchors.hips[1]) centers.push(chest.clone().lerp(new Vector3(...anchors.hips), 0.4));
    }
    if ([...focus, ...centers].some(p => !Number.isFinite(p.lengthSq()))) return unknown;
    const exclude = new Set([subject.root]);
    // 원고 인물의 선택 상자와 덧입힌 옷이 골격 루트의 형제로 들어올 수도 있다.
    if (actor.linked) {
      const source = studioSixPassActorForObject(subject.root);
      if (!source || source.elementId !== actor.linked.elementId || source.sourceHash !== actor.linked.sourceHash
        || source.placementHash !== actor.linked.placementHash) return unknown;
      let group = subject.root;
      while (group.parent && studioSixPassActorForObject(group.parent) === source) group = group.parent;
      exclude.add(group);
    }
    for (const model of h.customModels ?? []) {
      if (model.visible === false || model.id === actor.model?.id) continue;
      const object = objects.get(model.id);
      if (!object || h.failedCloneIds?.has(model.id) || (h.readyCloneIds && !h.readyCloneIds.has(model.id))) return unknown;
      if (actor.model && model.parentId === actor.model.id && model.handGrip) exclude.add(object);
    }
    const obstacles = stageVisibilityObstacles(h, [actor], [subject], exclude);
    const index = obstacles && indexSurfaces(obstacles);
    if (!index) return unknown;
    const overlap = overlaps(index, centers, height * 0.023);
    if (overlap === undefined) return unknown;
    if (overlap) return { status: "overlap", camera };
    const visible = visibleFrom(index, camera, focus, height, false);
    if (visible === undefined) return unknown;
    if (visible) return { status: "clear", camera };
    // 원래 구도를 유지할지는 얼굴과 가슴으로만 정한다. 새 전신 구도는 허리와 다리도 가리지 않아야 한다.
    if (kind === "figure" && anchors?.hips) {
      const hips = new Vector3(...anchors.hips);
      focus.push(hips, hips.clone().lerp(new Vector3(...subject.base), 0.55));
    }
    for (const angle of [12, -12, 24, -24, 36, -36]) {
      const candidate = alternative(angle);
      if (!candidate) continue;
      const clear = visibleFrom(index, candidate, focus, height, true);
      if (clear === undefined) return unknown;
      if (clear) return { status: "adjusted", camera: candidate };
    }
    return { status: "blocked", camera };
  } catch {
    // 마운트 교체 중이거나 스키닝 버퍼를 읽을 수 없으면 현재 구도를 유지한다.
    return unknown;
  }
}
