import { Group, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { buildStageHandFingerJointOverrides, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";
import { WEBTOON_STAGE_CAST } from "./studio-stage-webtoon-scenes";

describe.each(["desktop", "mobile"] as const)("일러스트 인물의 양손 · %s", profile => {
  it.each(WEBTOON_STAGE_CAST)("%s의 실제 손을 쥐고 검지만 펼친 뒤 저장한 값과 손 위치를 복구한다", async name => {
    const { root } = await loadStageActor(name, profile);
    const initial = collectStudioBg3dThreeJoints(root);
    expect(initial).toHaveLength(65);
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
