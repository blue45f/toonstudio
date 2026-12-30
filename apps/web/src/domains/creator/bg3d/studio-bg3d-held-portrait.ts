import { Box3, MathUtils, Mesh, Ray, Vector3, type Matrix4, type Object3D } from "three";

import type { StudioBg3dWorldBounds } from "./studio-bg3d-camera-application";
import type { StageCameraHost } from "./studio-bg3d-camera-composition";
import { readStudioBg3dSelectionBounds } from "./studio-bg3d-camera-selection";
import { isStudioBg3dRendererHelper } from "./studio-bg3d-capture-exclusion";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { StageDialogueActor } from "./studio-stage-dialogue-pair";
import { readStageFaceViewDirection } from "./studio-stage-face-view";
import { findStageWebtoonSkin } from "./studio-stage-seat-support";
import { readWebtoonEyes } from "./studio-stage-webtoon-eyes";

type View = StudioBg3dCameraSettings;
type Bounds = StudioBg3dWorldBounds;
type Item = { bounds: Bounds; local: Box3; inverse: Matrix4 };

/** 화면에는 월드 경계를 담는다. 얇고 기울어진 휴대폰 앞을 큰 빈 상자로 판정하지 않도록 가림은 소품 축으로 잰다. */
function measureItem(h: StageCameraHost, object: Object3D): Item | undefined {
  const matrix = object.matrixWorld;
  if (!matrix.determinant()) return;
  const inverse = matrix.clone().invert();
  const local = new Box3(), world = new Box3(), point = new Vector3();
  object.traverseVisible(node => {
    if (!(node instanceof Mesh) || isStudioBg3dRendererHelper(node)
      || h.captureRef?.current?.camera?.layers.test(node.layers) === false || !node.geometry.drawRange.count) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    if (!materials.some(material => material.visible && material.opacity > 0)) return;
    const count = node.geometry.getAttribute("position")?.count ?? 0;
    for (let i = 0; i < count; i++) {
      node.getVertexPosition(i, point).applyMatrix4(node.matrixWorld);
      world.expandByPoint(point);
      local.expandByPoint(point.applyMatrix4(inverse));
    }
  });
  if (local.isEmpty() || !Number.isFinite(local.min.lengthSq() + local.max.lengthSq())) return;
  return { bounds: { min: world.min.toArray(), max: world.max.toArray() }, local, inverse };
}

/** 혼자 있거나 상대와 함께 있어도, 한 명의 손을 담을 때 손목 밖으로 뻗은 소품까지 포함한다. 원고의 소품 위치는 인물 기준 로컬 좌표다. */
export function measureHeldPortrait(
  h: StageCameraHost, actor: StageDialogueActor, { root, yaw }: { root: Object3D; yaw: number }, frame: Bounds,
) {
  const objects = h.primitiveObjectsRef?.current;
  if (!actor.model || !actor.contentHash || actor.previewOnly || actor.layerHidden || !objects || !root.visible) return;
  const held = new Map<"left" | "right", Item>();
  for (const model of h.customModels ?? []) {
    if (!model.handGrip || model.parentId !== actor.model.id || model.visible === false
      || h.effectivelyVisibleLayerIds?.has(model.id) === false) continue;
    const object = objects.get(model.id);
    if (!object || object.parent !== root || h.failedCloneIds?.has(model.id) || h.readyCloneIds?.has(model.id) === false
      || (object.userData.studioBg3dEntityId !== undefined && object.userData.studioBg3dEntityId !== model.id)) return;
    if (!object.visible || isStudioBg3dRendererHelper(object)) continue;
    const side = model.handGrip.side;
    if (held.has(side)) return;
    const item = measureItem(h, object);
    if (!item) return;
    held.set(side, item);
  }
  if (!held.size) return;
  // 눈 본이 없는 웹툰 배역은 두 해상도에서 실측한 원본 해시와 현재 머리 관절이 모두 있어야 한다.
  const eyes = readWebtoonEyes(root, actor.contentHash);
  if (!eyes) return;
  const props = [...held.values()];
  const bounds = readStudioBg3dSelectionBounds([frame, ...props.map(item => item.bounds)], box => box);
  if (!bounds) return;
  const skin = findStageWebtoonSkin(root);
  const front = skin && readStageFaceViewDirection(skin.body);
  return { bounds, eyes: eyes.point, front, yaw, props };
}

export type HeldPortrait = NonNullable<ReturnType<typeof measureHeldPortrait>>;

function degreesFrom(yaw: number, base: number) {
  const angle = yaw - base;
  return MathUtils.radToDeg(Math.atan2(Math.sin(angle), Math.cos(angle)));
}

/** 눈 중앙과 좌우 눈가에서 카메라까지의 선분만 확인한다. 눈 뒤쪽 소품은 가림으로 세지 않는다. */
function coversEyes(props: readonly Item[], eyes: Vector3, across: Vector3, view: View) {
  const ray = new Ray(), hit = new Vector3(), camera = new Vector3();
  const parallel = view.projection === "orthographic"
    ? new Vector3(...view.position).sub(new Vector3(...view.target)).normalize() : undefined;
  for (const { local, inverse } of props) {
    for (let side = -1; side <= 1; side++) {
      ray.origin.copy(eyes).addScaledVector(across, side);
      camera.fromArray(view.position);
      if (parallel) {
        const depth = camera.sub(ray.origin).dot(parallel);
        camera.copy(ray.origin).addScaledVector(parallel, depth);
      }
      ray.origin.applyMatrix4(inverse);
      camera.applyMatrix4(inverse);
      ray.direction.subVectors(camera, ray.origin).normalize();
      if (local.containsPoint(ray.origin) || (ray.intersectBox(local, hit)
        && ray.origin.distanceToSquared(hit) < ray.origin.distanceToSquared(camera))) return true;
    }
  }
  return false;
}

/** 고갯짓을 따라갈 때와 배경을 피할 때 같은 세 지점으로 손 소품의 가림을 확인한다. */
export function heldPortraitViews(
  held: HeldPortrait, view: View, height: number, alternative?: (degrees: number) => View | null,
) {
  const { front } = held;
  if (!front) return;
  const back = new Vector3(...view.position).sub(new Vector3(...view.target)).normalize();
  const start = degreesFrom(Math.atan2(back.x, back.z), held.yaw);
  const turn = degreesFrom(Math.atan2(front.x, front.z), held.yaw);
  // 고정 구도와 측면·위아래에서 직접 잡은 구도는 가림만 확인한다.
  const canTurn = view.projection !== "orthographic" && !view.twoPointLocked
    && (!view.up || (Math.abs(view.up[0]) + Math.abs(view.up[2]) <= 1e-6 && view.up[1] > 0))
    && Math.abs(start) <= 30 && Math.abs(back.y) <= 0.5 && Math.abs(turn) <= 75;
  const eyes = new Vector3(...held.eyes);
  const across = new Vector3(front.z, 0, -front.x).setLength(0.02 * height);
  const covered = (camera: View) => coversEyes(held.props, eyes, across, camera);
  const blocked = covered(view);
  const candidates: View[] = [];
  const result = { blocked, covered, candidates, canTurn, towardFace: turn < start ? -1 : 1 };
  if (!canTurn || !alternative) return result;
  const gaze = new Ray(eyes, front);
  if (!blocked && (Math.abs(turn) < 18 || !held.props.some(({ local, inverse }) =>
    gaze.clone().applyMatrix4(inverse).intersectsBox(local)))) return result;

  // 인물의 정면을 기준으로 절대각을 정한다. 비율 변경·대사 여백 재맞춤 때 회전이 쌓이지 않는다.
  const target = Math.sign(turn) * MathUtils.clamp(Math.abs(turn) - 14, 0, 24);
  const angles = [target, target * 2 / 3, target / 3];
  if (blocked) angles.push(0);
  const facing = (camera: View) => front.angleTo(new Vector3(...camera.position).sub(eyes));
  const original = facing(view);
  for (const angle of new Set(angles)) {
    if (Math.abs(angle - start) < 1e-4) continue;
    const candidate = alternative(angle - start);
    if (!candidate || covered(candidate)) continue;
    if (Math.abs(turn - angle) >= Math.abs(turn - start) || facing(candidate) >= original - MathUtils.degToRad(2)) continue;
    candidates.push(candidate);
  }
  return result;
}
