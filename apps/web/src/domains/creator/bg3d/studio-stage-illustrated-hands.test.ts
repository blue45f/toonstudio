import { Box3, Group, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { computeAutoFitScale, createBgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { readStageHand, stageHandRig, STAGE_OPEN_HAND } from "./studio-stage-hand-values";
import { STAGE_VICTORY_HAND } from "./studio-stage-illustrated-hands";
import { buildStageHandFingerJointOverrides, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";
import { buildStagePoseJointOverrides, resolveStageHumanoidJointMap, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { portraitPose } from "./studio-stage-portrait-pose";
import { WEBTOON_STAGE_CAST } from "./studio-stage-webtoon-scenes";

describe.each(["desktop", "mobile"] as const)("일러스트 인물의 양손 · %s", profile => {
  it.each(WEBTOON_STAGE_CAST)("%s의 실제 손을 쥐고 검지만 펼친 뒤 저장한 값과 손 위치를 복구한다", async name => {
    const { root } = await loadStageActor(name, profile);
    const initial = collectStudioBg3dThreeJoints(root);
    expect(initial).toHaveLength(65);
    if (initial.some(joint => joint.name === "TS_PortraitCrown")) {
      const slots = resolveStageHumanoidJointMap(initial);
      const contacts = initial.filter(joint => joint.lapContact);
      expect(contacts.map(joint => joint.key).sort()).toEqual([slots.get("leftHand")?.key, slots.get("rightHand")?.key].sort());
      for (const preset of STUDIO_STAGE_ACTING_POSE_PRESETS) {
        const turns = portraitPose(initial, slots, preset);
        if (!turns) throw new Error(name + "의 연기 자세를 만들 수 없습니다. " + preset.id);
        expect(turns).toHaveLength(17);
        expect(new Set(turns.map(joint => joint.jointKey)).size).toBe(turns.length);
        expect(turns.every(turn => Math.abs(Math.hypot(...turn.rotation) - 1) < 1e-8)).toBe(true);
        expect(buildStagePoseJointOverrides(initial, preset)).toEqual(turns);
      }
    }
    const figure = new Group();
    figure.position.set(-3, 0.4, -0.2);
    figure.rotation.set(-0.2, 0.41, 0);
    figure.scale.setScalar(0.81);
    figure.add(root);
    root.rotation.y = 1.3;
    root.position.set(0.15, 0.35, 0.8);
    root.scale.setScalar(1.24);
    figure.updateMatrixWorld(true);
    const joints = collectStudioBg3dThreeJoints(root);
    const fist = STUDIO_STAGE_HAND_POSE_PRESETS.find(preset => preset.id === "closed-fist")!;
    const close = { side: "both", ...fist.spec } as const;
    const original = buildStageHandFingerJointOverrides(initial, close);
    const closed = buildStageHandFingerJointOverrides(joints, close);
    expect(closed).toHaveLength(30);
    expect(new Set(closed.map(item => item.jointKey)).size).toBe(30);
    for (const [i, change] of closed.entries()) {
      const dot = change.rotation.reduce((sum, value, n) => sum + value * original[i].rotation[n], 0);
      expect(Math.abs(dot)).toBeCloseTo(1, 6);
    }
    const controls = createStudioBg3dThreePoseController(root);
    const point = (key: string) => {
      const bone = root.getObjectByName("mixamorig" + key) ?? root.getObjectByName("mixamorig:" + key);
      if (!bone) throw new Error("관절을 찾지 못했습니다. " + key);
      return bone.getWorldPosition(new Vector3());
    };
    const readings = () => ["LeftHand", "RightHand"].map(hand => ({
      index: point(hand + "Index4"), wrist: point(hand), ring: point(hand + "Ring4"),
    }));
    const rest = readings();
    const apply = (changes: typeof closed) => {
      const saved = changes.map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
      controls.applyFromRestPose({ enabled: true, weight: 1, joints: saved });
      return saved;
    };
    for (const side of ["left", "right"] as const) {
      const rig = stageHandRig(joints, side, true);
      if (!rig) throw new Error("손 관절을 찾지 못했습니다.");
      const prefix = side === "left" ? "LeftHand" : "RightHand";
      const finger = (digit: string) => {
        const [a, b, c, d] = [1, 2, 3, 4].map(part => point(prefix + digit + part));
        const first = b.clone().sub(a), middle = c.clone().sub(b), last = d.clone().sub(c);
        return {
          bend: Math.max(first.angleTo(middle), middle.angleTo(last)) * 180 / Math.PI,
          direction: d.sub(a).normalize(),
        };
      };
      const open = apply(rig.pose(STAGE_OPEN_HAND));
      expect(readStageHand(rig, open).values).toEqual(STAGE_OPEN_HAND);
      const fan = ["Index", "Middle", "Ring", "Pinky"].map(finger);
      for (const [i, item] of fan.entries()) {
        expect(item.bend).toBeLessThan(6);
        if (i) expect(item.direction.angleTo(fan[i - 1].direction)).toBeGreaterThan(0.15);
      }
      const victory = apply(rig.pose(STAGE_VICTORY_HAND));
      expect(readStageHand(rig, victory).values).toEqual(STAGE_VICTORY_HAND);
      const [index, middle, ring, pinky] = ["Index", "Middle", "Ring", "Pinky"].map(finger);
      const opening = index.direction.angleTo(middle.direction) * 180 / Math.PI;
      expect(opening).toBeGreaterThan(22);
      expect(opening).toBeLessThan(29);
      expect(index.bend).toBeLessThan(6);
      expect(middle.bend).toBeLessThan(6);
      expect(ring.direction.dot(middle.direction)).toBeLessThan(0);
      expect(pinky.direction.dot(middle.direction)).toBeLessThan(0);
      expect(stageHandRig(joints, side)?.pose(STAGE_VICTORY_HAND)).toEqual([]);
    }
    apply(closed);
    const fistTips = readings();
    const pointing = buildStageHandFingerJointOverrides(joints, { ...close, keepIndexExtended: true });
    apply(pointing);
    for (const [i, { index, wrist, ring }] of readings().entries()) {
      expect(wrist.distanceTo(rest[i].wrist)).toBeLessThan(0.00001);
      expect(index.distanceTo(fistTips[i].index)).toBeGreaterThan(0.024);
      expect(ring.distanceTo(fistTips[i].ring)).toBeLessThan(0.00001);
      expect(ring.distanceTo(wrist)).toBeLessThan(rest[i].ring.distanceTo(wrist));
    }
    const adjust = { curl01: 0.72, spread01: 0.37, thumbOpposition01: 0.54, keepIndexExtended: true };
    const saved = apply(buildStageHandFingerJointOverrides(joints, { ...adjust, side: "left" }));
    const left = stageHandRig(joints, "left")!, right = stageHandRig(joints, "right")!;
    expect(readStageHand(left, saved).values).toMatchObject(adjust);
    expect(readStageHand(right, saved).touched).toBe(false);
    controls.applyFromRestPose(undefined);
    expect(readings()[0].index.distanceTo(rest[0].index)).toBeLessThan(0.00001);
  });
});

it.each(WEBTOON_STAGE_CAST)("%s의 앉은 자세와 손가락 조절을 원고의 배역에 보존한다", async name => {
  const { root, entry } = await loadStageActor(name, "mobile");
  const size = new Box3().setFromObject(root, true).getSize(new Vector3());
  const normalizationScale = computeAutoFitScale(size.toArray());
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const joints = collectStudioBg3dThreeJoints(root);
  const seated = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    { root, normalizationScale, joints }, undefined, { classification: "character", poseId: "chair-seated" });
  if (!seated.pose) throw new Error("앉은 자세를 적용하지 못했습니다.");
  const rig = stageHandRig(joints, "left")!;
  expect(readStageHand(rig, seated.pose.joints).values).toMatchObject(STUDIO_STAGE_HAND_POSE_PRESETS[0].spec);
  reopenStageActors([seated], [entry]);
  const flipped = seated.pose.joints.map(({ jointKey, rotationOffset }) => ({
    jointKey, rotation: rotationOffset.map(v => -v),
  }));
  const restored = applyBgCustomModelPoseUpdate(seated, { joints: flipped });
  expect(restored.pose?.joints.every(turn => turn.rotationOffset[3] >= 0)).toBe(true);
  reopenStageActors([restored], [entry]);
  expect(applyBgCustomModelPoseUpdate(seated, { joints: [...flipped, flipped[0]] })).toBe(seated);
});

it("앉을 때의 손 보정은 내장 골격의 손목에서만 범위와 형태를 확인해 읽는다", async () => {
  const { root } = await loadStageActor("dahye", "mobile");
  const wrist = root.getObjectByName("mixamorigLeftHand") ?? root.getObjectByName("mixamorig:LeftHand");
  const crown = root.getObjectByName("TS_PortraitCrown");
  if (!wrist || !crown) throw new Error("손목과 머리 기준점이 필요합니다.");
  const contact = () => collectStudioBg3dThreeJoints(root).find(joint => joint.name === wrist.name)?.lapContact;
  const fixture = [0.32, 2, 1];
  wrist.userData.toonstudioLapContact = fixture;
  const saved = contact();
  fixture[0] = 0.45;
  expect(saved).toEqual([0.32, 2, 1]);
  for (const invalid of [null, "0.4", [0.2, 3], [0.3, 1, 2, 3], [0.71, 0, 0], [0, 0, 0],
    [0.3, 0, -41], [0.33, 41, 0], [0.3, NaN, 0], [0.4, 0, "5"]]) {
    wrist.userData.toonstudioLapContact = invalid;
    expect(contact()).toBeUndefined();
  }
  wrist.userData.toonstudioLapContact = fixture;
  crown.name = "외부 기준점";
  expect(contact()).toBeUndefined();
});
