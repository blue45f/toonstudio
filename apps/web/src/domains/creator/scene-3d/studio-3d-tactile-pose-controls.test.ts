import { describe, expect, it, vi } from "vitest";
import { buildStudioMannequinSpec, clampStudioMannequinFingerPose, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "./studio-mannequin-model";
import { createStudioMannequinRestPose } from "./studio-mannequin-poses";
import { measureStudioMannequinBodyFloor } from "./studio-mannequin-pose-ground-contact";
import {
  applyPinPreservingPoseEdit,
  applyScreenSpaceDragToJoint,
  copyPoseSideMirrored,
  DEFAULT_ANATOMICAL_PIN_STATE,
  HAND_GRIP_QUICK_PRESETS,
  mirrorPoseAndHands,
  QUICK_BODY_REGION_OPTIONS,
  QUICK_CAMERA_LENS_PRESETS,
  recommendSceneStagingFromText,
  requestFreeGeminiSceneStaging,
  resolveHandGripQuickPreset,
  resolveTargetJointsForBodyRegion,
} from "./studio-3d-tactile-pose-controls";

describe("studio-3d-tactile-pose-controls", () => {
  const spec = buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS);

  it("keeps pinned feet anchored near ground Y=0 when spine or pelvis tilts", () => {
    const basePose = createStudioMannequinRestPose();
    const tiltedPose = {
      ...basePose,
      joints: { ...basePose.joints, pelvis: [0.22, 0, 0] as const, spine: [0.35, 0, 0] as const, head: [-0.25, 0, 0] as const },
    };
    const next = applyPinPreservingPoseEdit(spec, basePose, tiltedPose, DEFAULT_ANATOMICAL_PIN_STATE);
    const floor = measureStudioMannequinBodyFloor(spec, next);
    expect(floor.regionLowestY.leftFoot).toBeLessThanOrEqual(0.02);
    expect(floor.regionLowestY.rightFoot).toBeLessThanOrEqual(0.02);
    expect(floor.lowestY).toBeGreaterThanOrEqual(-0.01);
  });

  it("supports screen-space drag IK rotation, L↔R mirror, and directional side mirror copy", () => {
    const rest = createStudioMannequinRestPose();
    const dragged = applyScreenSpaceDragToJoint({
      pose: rest, jointId: "rightUpperArm", deltaX: 48, deltaY: -36, spec, pins: DEFAULT_ANATOMICAL_PIN_STATE,
    });
    expect(dragged.joints.rightUpperArm).toBeDefined();

    const leftRaised = {
      ...rest,
      joints: { ...rest.joints, leftUpperArm: [-0.7, 0.25, 0.4] as const, leftLowerArm: [-0.9, 0, 0] as const },
    };
    const fingers = clampStudioMannequinFingerPose({ left: { index: [60, 60, 60] } });
    const mirrored = mirrorPoseAndHands(leftRaised, fingers);
    expect(mirrored.pose.joints.rightUpperArm?.[0]).toBeCloseTo(-0.7, 4);
    expect(mirrored.pose.joints.rightUpperArm?.[2]).toBeCloseTo(-0.4, 4);
    expect(mirrored.fingerPose.right.index[0]).toBe(60);

    const copied = copyPoseSideMirrored(leftRaised, fingers, "left-to-right");
    expect(copied.pose.joints.leftUpperArm?.[0]).toBeCloseTo(-0.7, 4);
    expect(copied.pose.joints.leftUpperArm?.[2]).toBeCloseTo(0.4, 4);
    expect(copied.pose.joints.rightUpperArm?.[0]).toBeCloseTo(-0.7, 4);
    expect(copied.pose.joints.rightUpperArm?.[2]).toBeCloseTo(-0.4, 4);
    expect(copied.fingerPose.right.index[0]).toBe(60);
  });

  it("exposes 6 hand grips, 6 body regions, 4 camera lens presets, and deterministic AI staging recommendations", async () => {
    expect(HAND_GRIP_QUICK_PRESETS).toHaveLength(6);
    expect(QUICK_BODY_REGION_OPTIONS).toHaveLength(6);
    expect(QUICK_CAMERA_LENS_PRESETS).toHaveLength(4);
    expect(resolveTargetJointsForBodyRegion("head")).toEqual(["head", "neck"]);

    const grip = resolveHandGripQuickPreset("coffee-cup", "both");
    expect(grip.angles.leftHand).toBeDefined();
    expect(grip.angles.rightHand).toBeDefined();
    expect(grip.multiHandPresetId).toBe("coffee-cup");

    const combat = recommendSceneStagingFromText("검을 빼 들고 적과 맞서는 전투 장면");
    expect(combat.handGripId).toBe("sword-hilt");
    expect(combat.cameraLensId).toBe("low-18mm");
    expect(combat.lightingMoodId).toBe("sunset-backlight");

    const fetchSpy = vi.fn();
    const fallbackRec = await requestFreeGeminiSceneStaging("비가 내리는 밤 골목에서 주저앉다", fetchSpy as unknown as typeof fetch);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(fallbackRec.source).toBe("local-heuristic");
    expect(fallbackRec.lightingMoodId).toBe("night-neon");
  });
});
