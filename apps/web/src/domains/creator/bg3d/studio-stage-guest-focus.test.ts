import { Group, MathUtils, Mesh, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  buildCharacterStageCast, createDefaultDuoSceneState, DUO_PARTNER_MODEL_OPTIONS,
} from "../character-platform/sculpt-workspace/character-sculpt-duo-scene";
import { computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";

describe("세 사람의 주연 보기", () => {
  it.each(DUO_PARTNER_MODEL_OPTIONS)("$labelKo의 양쪽 자리에서 목·머리만 더 돌리고 손과 접지를 저장한다", async option => {
    const entry = findStudioStageActorCatalogEntry(option.id);
    if (!entry?.defaultHeightMeters) throw new Error(option.id);
    const { root } = await loadStageMesh(entry.assetUrl);
    let triangles = 0;
    root.traverse(node => {
      if (node instanceof Mesh) triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3;
    });
    const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
    root.scale.setScalar(normalizationScale);
    const rig = createStudioBg3dThreePoseController(root);
    const record = { contentHash: `sha256:${entry.sha256}` as const };
    const cached = { root, joints: rig.joints, record, normalizationScale };
    const head = root.getObjectByName("mixamorigHead");
    const left = root.getObjectByName("TS_EyeL"), right = root.getObjectByName("TS_EyeR");
    if (!head || !left || !right) throw new Error("인물의 머리와 눈 관절이 필요합니다.");
    const turns = new Set(rig.joints.filter(joint => /(?:Neck|Head)$/u.test(joint.name)).map(joint => joint.key));
    const fingers = new Set(rig.joints.filter(joint => /Hand.+[123]$/u.test(joint.name)).map(joint => joint.key));
    for (const [spacingMeters, swapped, targetY] of [
      [0.35, false, 1.43], [0.35, true, 0.85], [0.95, true, 1.71], [2, false, 1.62],
    ] as const) {
      const cast = buildCharacterStageCast({
        ...createDefaultDuoSceneState(), enabled: true, actorCount: 3, activePackId: "ensemble:trio-lead-focus",
        partnerModelId: entry.id, spacingMeters, swapped,
      });
      if (!cast) throw new Error("세 사람 배치 누락");
      const [guest, opposite] = cast.guests;
      if (!guest || !opposite) throw new Error("두 배역이 필요합니다.");
      expect(guest.rotationY).toBeCloseTo((swapped ? -1 : 1) * 0.65 * Math.atan2(spacingMeters, 0.5), 6);
      expect(opposite.rotationY).toBe(-guest.rotationY);
      const placement = {
        classification: "character", position: guest.position, rotationYRadians: guest.rotationY, poseId: guest.poseId,
        heightMeters: entry.defaultHeightMeters, relaxedPose: true, relaxedHands: true,
      } as const;
      const instance = createBgCustomModelInstance(entry.id, 0, [1, 1, 1]);
      const target = [0, targetY, 0.32] as const;
      const standing = placeStudioBg3dImportedModel(instance, cached, undefined, placement);
      const facing = placeStudioBg3dImportedModel(instance, cached, undefined, { ...placement, guestGazeTarget: target });
      expect(facing.position).toEqual(standing.position);
      expect(facing.pose?.joints.filter(j => fingers.has(j.jointKey))).toHaveLength(30);
      expect(facing.pose?.joints.filter(j => !turns.has(j.jointKey)))
        .toEqual(standing.pose?.joints.filter(j => !turns.has(j.jointKey)));
      const [saved] = reopenStageActors([facing], [{ ...entry, triangles }]);
      if (!saved) throw new Error("배역을 다시 열 수 없습니다.");
      expect(saved.position).toEqual(standing.position);
      expect(saved.rotation).toEqual([0, expect.closeTo(standing.rotation[1], 10), 0]);
      expect(saved).not.toHaveProperty("guestGazeTarget");
      const frame = new Group().add(root);
      frame.position.fromArray(saved.position);
      frame.rotation.set(...saved.rotation);
      frame.scale.fromArray(saved.scale);
      rig.applyFromRestPose(saved.pose);
      frame.updateMatrixWorld(true);
      const eyes = left.getWorldPosition(new Vector3()).lerp(right.getWorldPosition(new Vector3()), 0.5);
      const forward = new Vector3(0, 0, 1).applyQuaternion(head.getWorldQuaternion(new Quaternion()));
      const delta = new Vector3(...target).sub(eyes).normalize();
      const limit = MathUtils.degToRad(38);
      expect(Math.atan2(forward.x, forward.z)).toBeCloseTo(Math.atan2(delta.x, delta.z), 4);
      expect(Math.asin(forward.y)).toBeCloseTo(MathUtils.clamp(Math.asin(delta.y), -limit, limit), 4);
      frame.remove(root);
      rig.restoreRestPose();
    }
  });
});
