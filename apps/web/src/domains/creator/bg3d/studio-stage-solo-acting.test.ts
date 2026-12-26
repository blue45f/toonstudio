import { Group, PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";

import { computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { prepareStageHandSurface } from "./studio-stage-hand-surface";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { STAGE_WAIST_HAND, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { planStageSoloActing, STAGE_SOLO_BOUNDS } from "./studio-stage-solo-acting";
import { WEBTOON_STAGE_CAST, webtoonStageModel } from "./studio-stage-webtoon-scenes";

function shot() {
  const camera = new PerspectiveCamera(45, 4 / 3);
  camera.position.set(0, 1.2, 4);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld();
  const frame = resolveStudioBg3dCaptureFrame({ viewportWidth: 800, viewportHeight: 600 });
  if (!frame) throw new Error("촬영 구도가 없습니다.");
  return {
    entry: webtoonStageModel("seoyun", "desktop"), camera, frame,
    position: [0.6, 0, 0] as const, right: { x: 1, z: 0 }, toward: { x: 0, z: 1 },
    objects: [], propsInFrame: [],
  };
}

it("카메라를 돌려도 화면 중앙 쪽으로 몸을 틀고 발점과 구도를 유지한다", () => {
  const view = shot();
  view.camera.position.set(4, 1.2, 0);
  view.camera.lookAt(0, 1, 0);
  view.camera.updateMatrixWorld();
  const before = view.camera.matrixWorld.clone();
  for (const sign of [-1, 1]) {
    const position = [0, 0, sign * 0.6] as const;
    const mark = planStageSoloActing({ ...view, position, right: { x: 0, z: -1 }, toward: { x: 1, z: 0 } });
    expect(mark?.position).toEqual(position);
    expect(mark?.rotationYRadians).toBeCloseTo(Math.PI / 2 + sign * Math.PI / 9);
  }
  expect(view.camera.matrixWorld).toEqual(before);
});

it("원본·신장 불일치, 단차, 가까운 가구, 소품 가림, 내보내기 잘림은 기존 자세로 넘긴다", () => {
  const view = shot();
  expect(planStageSoloActing(view)?.poseId).toBe("contrapposto-idle");
  expect(planStageSoloActing({ ...view, entry: { ...view.entry, sha256: "0".repeat(64) } })).toBeUndefined();
  expect(planStageSoloActing({ ...view, entry: { ...view.entry, defaultHeightMeters: 2 } })).toBeUndefined();
  expect(planStageSoloActing({ ...view, position: [0.6, 0.12, 0] })).toBeUndefined();
  expect(planStageSoloActing({ ...view, objects: [{ across: 0.13, half: 0.08, front: -0.2 }] })).toBeUndefined();
  expect(planStageSoloActing({ ...view, propsInFrame: [{ left: 0.13, right: 0.16 }] })).toBeUndefined();
  expect(planStageSoloActing({ ...view, frame: { ...view.frame, scaleX: 3 } })).toBeUndefined();
  expect(planStageSoloActing({ ...view, frame: { ...view.frame, scaleY: 2 } })).toBeUndefined();
});

it.each(["desktop", "mobile"] as const)("%s 원본에 연기를 적용해 손끝·밑창과 양방향 전신 여백을 검증한다", async profile => {
  const view = shot();
  for (const name of WEBTOON_STAGE_CAST) {
    const entry = webtoonStageModel(name, profile);
    const mark = planStageSoloActing({ ...view, entry });
    if (name === "dahye" || name === "hwayun") {
      expect(mark, name).toBeUndefined();
      continue;
    }
    const height = entry.defaultHeightMeters;
    if (!mark || !height) throw new Error("인물 배치 누락 · " + name);
    const { root } = await loadStageActor(name, profile);
    prepareStageHandSurface(root, "sha256:" + entry.sha256);
    const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
    root.scale.setScalar(normalizationScale);
    root.updateMatrixWorld(true);
    const joints = collectStudioBg3dThreeJoints(root);
    const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
      { root, normalizationScale, joints }, undefined, { ...mark, classification: "character", heightMeters: height });
    const [restored] = reopenStageActors([model], [entry]);
    const left = stageHandRig(joints, "left"), right = stageHandRig(joints, "right");
    const relaxed = STUDIO_STAGE_HAND_POSE_PRESETS.find(p => p.id === "relaxed-natural");
    if (!left || !right || !restored.pose || !relaxed) throw new Error("양손을 복원하지 못했습니다. " + name);
    expect(readStageHand(left, restored.pose.joints).values, name).toMatchObject(relaxed.spec);
    expect(readStageHand(right, restored.pose.joints).values, name).toMatchObject(STAGE_WAIST_HAND);
    expect(restored.rotation[1], name).toBeCloseTo(mark.rotationYRadians);
    const parent = new Group().add(root);
    parent.scale.set(...restored.scale);
    parent.position.set(...restored.position);
    parent.rotation.set(...restored.rotation);
    createStudioBg3dThreePoseController(root).applyFromRestPose(restored.pose);
    parent.updateMatrixWorld(true);
    const skin = findStageWebtoonSkin(root);
    if (!skin) throw new Error("신발을 찾지 못했습니다. " + name);
    expect(measureStageWebtoonSoleY(skin), name).toBeCloseTo(0, 4);
    const point = new Vector3(), pivot = new Vector3(...mark.position);
    const axis = new Vector3(0, 1, 0);
    const count = skin.body.geometry.getAttribute("position").count;
    for (let i = 0; i < count; i++) {
      skin.body.getVertexPosition(i, point).applyMatrix4(skin.body.matrixWorld).sub(pivot);
      const y = point.y / height;
      const part = STAGE_SOLO_BOUNDS.find(b => y >= b.bottom - 1e-5 && y <= b.top);
      if (!part) throw new Error(name + "의 머리나 발이 구도를 벗어났습니다.");
      for (const delta of [0, -2 * mark.rotationYRadians]) {
        if (delta) point.applyAxisAngle(axis, delta);
        if (point.x < part.left || point.x > part.right || point.z < part.back || point.z > part.front) {
          throw new Error(name + "의 연기 자세가 예상 공간을 벗어났습니다. " + point.toArray().join(", "));
        }
      }
    }
  }
}, 30_000);
