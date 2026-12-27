import { Box3, Group, SkinnedMesh } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { describe, expect, it, vi } from "vitest";

import {
  createBgCustomModelInstance, createStudioBg3dEditableThreeClone, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import {
  applyBgCustomModelPoseUpdate, planBgCustomModelPoseUpdate, type CustomModelPoseUpdateInput,
} from "./studio-bg3d-custom-model-updaters";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { groundBgCustomModelPose } from "./studio-bg3d-pose-grounding";
import { loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import {
  applySelectedCharacterHeightMeters, arrangeStageDialogueOnHost, measureStageActorHeight, type StudioStageSpawnerHostLike,
} from "./studio-stage-actor-spawner";
import { STAGE_COMPANIONS_BY_MODEL } from "./studio-stage-character-props";
import { captureStageCompanionPlacement } from "./studio-stage-companion-placement";
import { stageBodySeat, stageModelSoleY } from "./studio-stage-floor-contact";
import { planStageFormationModels, type StageFormation } from "./studio-stage-formation";
import { forgetStageModelFootprint, readStageVerticalExtent, rememberStageModelFootprint } from "./studio-stage-model-contact";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { stageCafeSeatStatus } from "./studio-stage-cafe-seating";
import { measureStageCafeFixture } from "./studio-stage-seat-fixtures";
import { findStageContactSkin, findStageWebtoonSkin, readStageSeatPlan } from "./studio-stage-seat-support";
import { placedWorkshopSeat } from "./studio-stage-seat.test-fixture";
import { WORKSHOP_CAST, WORKSHOP_SEAT } from "./studio-stage-workshop";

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

  it.each(WORKSHOP_CAST)("$id 복원한 착석 자세와 기립 자세에서 같은 신장과 발밑을 기준으로 키를 조절한다", async entry => {
    const { root, byteLength } = await loadStageMesh(entry.assetUrl);
    root.scale.setScalar(1.25);
    const joints = collectStudioBg3dThreeJoints(root);
    const finger = joints.find(joint => joint.name === "HandLoRA_Bip01_L_Finger1");
    const explain = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === "dialogue-explain");
    if (!finger || !explain) throw new Error("공방 인물의 손가락 또는 설명 자세 누락");
    const hash = `sha256:${entry.sha256}` as const, floor = 0.47;
    const seated = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0), {
      root, joints, normalizationScale: root.scale.y, record: { contentHash: hash },
    }, undefined, {
      classification: "character", heightMeters: 1.63, position: [-0.6, floor, 0.9],
      rotationYRadians: 0.84, poseId: "chair-seated",
    });
    const [restored] = reopenStageActors([seated], [entry]);
    let actor: BgCustomModelInstance = { ...restored, name: "공방 주인" };
    const [x, , z] = actor.position;
    const drawing = clone(root), frame = new Group().add(drawing);
    const controller = createStudioBg3dThreePoseController(drawing);
    function render() {
      frame.position.fromArray(actor.position);
      frame.rotation.set(...actor.rotation);
      frame.scale.fromArray(actor.scale);
      controller.applyFromRestPose(actor.pose);
      frame.updateMatrixWorld(true);
      return new Box3().setFromObject(frame, true);
    }
    const chair = createBgCustomModelInstance(WORKSHOP_SEAT.entry.id, 1);
    const held = { id: "cup", modelId: "cup", parentId: actor.id, handGrip: { side: "right" } } as const;
    const record = { id: actor.modelId, contentHash: hash, byteSize: byteLength };
    const committed: number[] = [];
    const host: StudioStageSpawnerHostLike = {
      getSelectedCustomModel: () => actor,
      getCustomModels: () => [actor, chair, held],
      selectedModelCacheEntry: { root, record },
      attachmentByStorageModelIdRef: { current: new Map([[actor.modelId, { hash, byteSize: byteLength }]]) },
      primitiveObjectsRef: { current: new Map([[actor.id, frame]]) },
      updateCustomModelTransform(id, patch, options) {
        if (typeof patch === "string") throw new Error("위치와 배율을 한 번에 적용해야 합니다.");
        expect(id).toBe(actor.id);
        expect(options).toEqual({ snap: false });
        expect(Object.keys(patch).sort()).toEqual(["position", "scale"]);
        actor = { ...actor, ...patch };
        committed.push(patch.scale[1]);
      },
    };
    const expectHeight = (metres: number) => {
      const measurement = measureStageActorHeight(host, actor);
      expect(measurement?.height).toBeCloseTo(metres, 4);
      expect(measurement?.baseY).toBeCloseTo(floor, 4);
      expect([actor.position[0], actor.position[2]]).toEqual([x, z]);
    };
    try {
      const initial = render();
      const other = WORKSHOP_CAST.find(item => item.id !== entry.id);
      if (!other) throw new Error("검증에 쓸 다른 배역이 없어요.");
      rememberStageModelFootprint(frame, initial, drawing, "sha256:" + other.sha256);
      expect(findStageContactSkin(drawing)).toBeNull();
      expect(readStageSeatPlan(drawing)).toBeNull();
      rememberStageModelFootprint(frame, initial, drawing, hash);
      expect(findStageWebtoonSkin(drawing)).toBeNull();
      expect(findStageContactSkin(root)).toBeNull();
      const seat = stageBodySeat(frame);
      if (!seat) throw new Error("앉은 공방 인물을 찾지 못했어요.");
      expect(seat.floorY).toBeCloseTo(floor, 4);
      const plan = readStageSeatPlan(drawing);
      expect(plan?.x).toBeCloseTo(seat.center[0], 5);
      expect(plan?.z).toBeCloseTo(seat.center[2], 5);
      const stool = await placedWorkshopSeat(seat);
      const actual = measureStageCafeFixture(stool.kind, stool.group);
      if (!actual) throw new Error("배치한 작업 의자를 찾지 못했어요.");
      expect(stageCafeSeatStatus(seat, actual)).toBe("present");
      expect(actual.position[1] + actual.heightMeters).toBeCloseTo(seat.center[1], 4);
      expect(initial.min.y).toBeCloseTo(floor, 4);
      expectHeight(1.63);
      const hand = applyBgCustomModelPoseUpdate(actor, pose => ({
        joints: [...pose.joints.filter(joint => joint.jointKey !== finger.key), { jointKey: finger.key, rotation: [0, 0.6, 0, 0.8] }],
      }));
      expect(hand.pose).not.toEqual(actor.pose);
      actor = { ...actor, pose: hand.pose };
      const reads = vi.spyOn(SkinnedMesh.prototype, "getVertexPosition");
      try {
        expectHeight(1.63);
        expect(applySelectedCharacterHeightMeters(host, 1.78)).toBe(true);
        expectHeight(1.78);
        expect(applySelectedCharacterHeightMeters(host, 1.7)).toBe(true);
        expectHeight(1.7);
        expect(reads).not.toHaveBeenCalled();
      } finally {
        reads.mockRestore();
      }
      expect(actor.pose).toBe(hand.pose);
      expect(render().min.y).toBeCloseTo(floor, 4);

      // 화면은 설명 자세로 바뀌었지만 촬영 전까지 선택 경계는 착석 당시의 높이를 갖는다.
      const standing = applyBgCustomModelPoseUpdate(actor, { joints: buildStagePoseJointOverrides(joints, explain) });
      actor = groundBgCustomModelPose(actor, standing, root, hash);
      expect(render().min.y).toBeCloseTo(floor, 4);
      expect(readStageVerticalExtent(frame)?.base.y).toBeGreaterThan(floor + 0.15);
      expect(stageBodySeat(frame)).toBeNull();
      expect(readStageSeatPlan(drawing)).toBeNull();
      expect(stageModelSoleY(frame, false)).toBeCloseTo(floor, 4);
      expectHeight(1.7);
      expect(applySelectedCharacterHeightMeters(host, 1.55)).toBe(true);
      const captured = render();
      expect(captured.min.y).toBeCloseTo(floor, 4);
      rememberStageModelFootprint(frame, captured, drawing, hash);
      expectHeight(1.55);
      const jump = applyBgCustomModelPoseUpdate(actor, pose => ({ ...pose, weight: 0.5, soleLift: 0.12 }));
      actor = groundBgCustomModelPose(actor, jump, root, hash);
      expect(applySelectedCharacterHeightMeters(host, 1.68)).toBe(true);
      expect(render().min.y).toBeCloseTo(floor + 0.06 * actor.scale[1], 4);
      expect(applySelectedCharacterHeightMeters({
        ...host, getCustomModels: () => [actor, chair, { ...held, locked: true }],
      }, 1.8)).toBe(false);
      expect(applySelectedCharacterHeightMeters({
        ...host, selectedModelCacheEntry: { root, record: { ...record, id: "another" } },
      }, 1.8)).toBe(false);
      expect(applySelectedCharacterHeightMeters({ ...host, selectedModelCacheEntry: null }, 1.8)).toBe(false);
      expect(committed).toHaveLength(4);
    } finally {
      forgetStageModelFootprint(frame);
    }
  });

  it("앉은 두 사람을 다시 열어 일으킨 직후에도 코기와 두 인물을 같은 바닥에 배치한다", async () => {
    const explain = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === "dialogue-explain");
    if (!explain) throw new Error("설명 자세 누락");
    const entries = WORKSHOP_CAST.slice(0, 2);
    const bodies = await Promise.all(entries.map(async (entry, index) => {
      const { root } = await loadStageMesh(entry.assetUrl);
      const hash = `sha256:${entry.sha256}` as const;
      const joints = collectStudioBg3dThreeJoints(root);
      const seated = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, index), {
        root, joints, normalizationScale: 1, record: { contentHash: hash },
      }, undefined, {
        classification: "character", heightMeters: 1.63 + index * 0.1, poseId: "chair-seated",
        position: [index ? 0.8 : -0.8, 0, 0], rotationYRadians: index ? -0.84 : 0.84,
      });
      const drawing = await createStudioBg3dEditableThreeClone(root);
      const frame = new Group().add(drawing.root);
      function render(model: BgCustomModelInstance) {
        frame.position.fromArray(model.position);
        frame.rotation.set(...model.rotation);
        frame.scale.fromArray(model.scale);
        drawing.poseController.applyFromRestPose(model.pose);
        frame.updateMatrixWorld(true);
        return new Box3().setFromObject(frame, true);
      }
      return { root, hash, joints, seated, drawing, frame, render };
    }));
    try {
      const restored = reopenStageActors(bodies.map(body => body.seated), entries);
      const customModels = restored.map((seated, index) => {
        const { root, hash, joints, drawing, frame, render } = bodies[index];
        rememberStageModelFootprint(frame, render(seated), drawing.root, hash);
        const next = applyBgCustomModelPoseUpdate(seated, { joints: buildStagePoseJointOverrides(joints, explain) });
        const standing = groundBgCustomModelPose(seated, next, root, hash);
        expect(render(standing).min.y).toBeCloseTo(0, 4);
        expect(readStageVerticalExtent(frame)?.base.y).toBeGreaterThan(0.15);
        return standing;
      });
      const commitStageFormation = vi.fn((_formation: StageFormation) => true);
      const host = {
        customModels, commitStageFormation, selectedIds: new Set([customModels[0].id]),
        primitiveObjectsRef: { current: new Map(customModels.map((model, i) => [model.id, bodies[i].frame])) },
        attachmentByStorageModelIdRef: { current: new Map(customModels.map((model, i) => [model.modelId, { hash: bodies[i].hash }])) },
      };
      const corgi = STAGE_COMPANIONS_BY_MODEL["scarf-corgi"];
      const pet = captureStageCompanionPlacement(host, corgi.radiusMeters, corgi.furnitureHeightMeters);
      expect(pet?.positionOffset[1]).toBeCloseTo(0, 4);
      expect(pet?.isCurrent()).toBe(true);
      expect(arrangeStageDialogueOnHost(host, { metres: 1.3, turn: 90 })).toBe(true);
      expect(commitStageFormation).toHaveBeenCalledOnce();
      const { models: moves } = commitStageFormation.mock.calls[0][0];
      const placed = planStageFormationModels(customModels, moves, "redo", {});
      if (!placed) throw new Error("두 인물의 배치 누락");
      expect(planStageFormationModels(placed, moves, "undo", {})).toEqual(customModels);
      const saved = reopenStageActors(placed, entries.map((entry, i) => ({ ...entry, id: placed[i].modelId })));
      expect(saved[1].position[0] - saved[0].position[0]).toBeCloseTo(1.3, 4);
      saved.forEach((model, i) => expect(bodies[i].render(model).min.y).toBeCloseTo(0, 4));
    } finally {
      for (const { frame, drawing } of bodies) {
        forgetStageModelFootprint(frame);
        drawing.dispose();
      }
    }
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
