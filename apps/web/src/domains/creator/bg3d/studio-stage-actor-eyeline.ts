import { Euler, Matrix4, Vector3 } from "three";
import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import { stageSubjectObject, type StageCameraHost } from "./studio-bg3d-camera-composition";
import { readStageEyeAnchor } from "./studio-bg3d-portrait-framing";
import type { StageDialogueActor } from "./studio-stage-dialogue-pair";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { readWebtoonEyes } from "./studio-stage-webtoon-eyes";

type Vec3 = StageDialogueActor["position"];

function eyeAtHeight(base: Vec3, height: number): Vec3 {
  return [base[0], base[1] + height * 0.9, base[2]];
}

/** 안내 각도와 실제 시선 편집이 같은 눈 중심을 쓴다. 행렬은 복사해 원고와 장면의 배율을 건드리지 않는다. */
export function readStageActorEyeline(h: StageCameraHost, actor: StageDialogueActor) {
  if (actor.status !== "ready") return null;
  const root = stageSubjectObject(h, actor);
  let point: Vec3;
  let webtoon: ReturnType<typeof readWebtoonEyes>;
  const world = new Matrix4();
  if (root) {
    for (let node = root.parent; node; node = node.parent) if (!node.visible) return null;
    if (!root.visible) return null;
    root.updateWorldMatrix(true, false);
    world.copy(root.matrixWorld);
    if (actor.model) webtoon = readWebtoonEyes(root, createStageModelResolver(h)(actor.model).contentHash);
    const anchor = webtoon?.point ?? readStageEyeAnchor(root);
    if (anchor) {
      point = anchor;
    } else {
      // 본이 없는 모델에서는 두께·비균일 배율과 부모를 포함한 실제 높이를 사용한다.
      const bounds = readStudioBg3dObjectWorldBounds(root, { visibleOnly: true });
      if (!bounds || bounds.max[1] <= bounds.min[1]) return null;
      const { min, max } = bounds;
      point = eyeAtHeight([(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2], max[1] - min[1]);
    }
  } else {
    // 렌더러가 있는 동안에는 교체 중인 모델이나 이전 원고의 같은 ID를 추정값으로 대신하지 않는다.
    if (actor.linked ? h.captureRef?.current?.camera?.parent : h.primitiveObjectsRef) return null;
    if (!(actor.height > 0)) return null;
    const angles: Vec3 = actor.model?.rotation ?? [0, actor.yaw, 0];
    world.makeRotationFromEuler(new Euler(...angles));
    if (actor.model?.scale) world.scale(new Vector3(...actor.model.scale));
    world.setPosition(...actor.position);
    point = eyeAtHeight(actor.position, actor.height);
  }
  const determinant = world.determinant();
  if (!Number.isFinite(determinant) || determinant === 0 || !point.every(Number.isFinite)) return null;
  const base = new Vector3().setFromMatrixPosition(world).toArray();
  return { point, base, webtoon, worldToActor: world.invert() };
}
