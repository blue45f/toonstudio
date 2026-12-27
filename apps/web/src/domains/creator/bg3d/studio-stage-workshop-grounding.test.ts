import { Box3, Group, SkinnedMesh } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import {
  applyBgCustomModelPoseUpdate, planBgCustomModelPoseUpdate, type CustomModelPoseUpdateInput,
} from "./studio-bg3d-custom-model-updaters";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { groundBgCustomModelPose } from "./studio-bg3d-pose-grounding";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { WORKSHOP_CAST } from "./studio-stage-workshop";

describe("공방 53관절 인물의 밑창 높이", () => {
  it.each(WORKSHOP_CAST)("$id 착석부터 걷기까지 지지발과 사용자가 옮긴 높이를 유지한다", async entry => {
    const { root } = await loadStageMesh(entry.assetUrl);
    root.scale.setScalar(1.25);
    const joints = collectStudioBg3dThreeJoints(root);
    const id = "restored-" + entry.id;
    const record = createStudioBg3dCacheTestRecord(id, `sha256:${entry.sha256}`);
    const cached = { ...createStudioBg3dCacheTestEntry(record), root, joints, normalizationScale: root.scale.y };
    const cache = new Map([[studioBg3dModelCacheKey(id, "webgl"), cached]]);
    const edit = (model: BgCustomModelInstance, update: CustomModelPoseUpdateInput) => {
      const next = planBgCustomModelPoseUpdate([model], model.id, update, cache)?.customModels[0];
      if (!next) throw new Error("공방 인물의 포즈 변경 누락");
      return next;
    };

    // 접지 계산에 쓴 정점 목록과 무관하게 화면 복제본의 가장 낮은 실제 정점을 확인한다.
    const drawing = clone(root);
    const controller = createStudioBg3dThreePoseController(drawing);
    const frame = new Group().add(drawing);
    function lowestY(model: BgCustomModelInstance) {
      frame.position.fromArray(model.position);
      frame.rotation.set(...model.rotation);
      frame.scale.fromArray(model.scale);
      controller.applyFromRestPose(model.pose);
      frame.updateMatrixWorld(true);
      return new Box3().setFromObject(frame, true).min.y;
    }

    const floor = 0.32;
    let actor = placeStudioBg3dImportedModel(createBgCustomModelInstance(id, 0), cached, undefined, {
      classification: "character", heightMeters: 1.63, position: [-0.6, floor, 0.9],
      rotationYRadians: 0.84, poseId: "chair-seated",
    });
    expect(actor.position[1]).toBeLessThan(floor - 0.15);
    expect(lowestY(actor)).toBeCloseTo(floor, 4);
    const [x, , z] = actor.position;
    for (const preset of STUDIO_STAGE_ACTING_POSE_PRESETS) {
      actor = edit(actor, { joints: buildStagePoseJointOverrides(joints, preset) });
      expect(lowestY(actor), preset.id).toBeCloseTo(floor, 4);
      expect([actor.position[0], actor.position[2]]).toEqual([x, z]);
    }

    const moved = 0.47;
    actor = { ...actor, position: [x, actor.position[1] + moved, z] };
    const half = edit(actor, pose => ({ ...pose, weight: 0.5 }));
    const off = edit(half, pose => ({ ...pose, enabled: false }));
    for (const model of [half, off, edit(off, null)]) expect(lowestY(model)).toBeCloseTo(floor + moved, 4);
  });

  it("검증 해시와 다리 연결을 함께 확인하고 손만 움직이면 신발을 다시 계산하지 않는다", async () => {
    const [entry, other] = WORKSHOP_CAST;
    const { root } = await loadStageMesh(entry.assetUrl);
    const joints = collectStudioBg3dThreeJoints(root);
    const seat = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === "chair-seated");
    const finger = joints.find(joint => joint.name === "HandLoRA_Bip01_L_Finger1");
    if (!seat || !finger) throw new Error("공방 인물의 착석 자세와 손가락 관절 누락");
    const rest = createBgCustomModelInstance(entry.id, 0);
    const seated = applyBgCustomModelPoseUpdate(rest, { joints: buildStagePoseJointOverrides(joints, seat) });
    const hash = "sha256:" + entry.sha256;
    expect(groundBgCustomModelPose(rest, seated, root)).toBe(seated);
    expect(groundBgCustomModelPose(rest, seated, root, "sha256:" + other.sha256)).toBe(seated);
    const broken = clone(root);
    const toe = broken.getObjectByName("RightToeBase"), hips = broken.getObjectByName("Hips");
    if (!toe || !hips) throw new Error("발끝 또는 골반 누락");
    hips.add(toe);
    expect(groundBgCustomModelPose(rest, seated, broken, hash)).toBe(seated);

    const grounded = groundBgCustomModelPose(rest, seated, root, hash);
    expect(grounded.position[1]).toBeLessThan(-0.15);
    const hand = applyBgCustomModelPoseUpdate(grounded, pose => ({
      joints: [...pose.joints, { jointKey: finger.key, rotation: [0, 0.6, 0, 0.8] }],
    }));
    expect(hand.pose).not.toBe(grounded.pose);
    const skin = root.getObjectByProperty("isSkinnedMesh", true);
    if (!(skin instanceof SkinnedMesh)) throw new Error("공방 인물의 스킨 누락");
    const reads = vi.spyOn(SkinnedMesh.prototype, "getVertexPosition");
    try {
      expect(groundBgCustomModelPose(grounded, hand, root, hash)).toBe(hand);
      expect(reads).not.toHaveBeenCalled();
      const half = applyBgCustomModelPoseUpdate(hand, pose => ({ ...pose, weight: 0.5 }));
      const raised = groundBgCustomModelPose(hand, half, root, hash);
      expect(raised.position[1]).toBeGreaterThan(grounded.position[1]);
      expect(reads.mock.calls.length).toBeGreaterThan(0);
      expect(reads.mock.calls.length).toBeLessThan(skin.geometry.getAttribute("position").count);
    } finally {
      reads.mockRestore();
    }
    expect(groundBgCustomModelPose(rest, seated, root)).toBe(seated);
    expect(groundBgCustomModelPose({ ...rest, locked: true }, seated, root, hash)).toBe(seated);
  });
});
