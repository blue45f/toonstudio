import { afterEach, describe, expect, it, vi } from "vitest";
import { setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { lockUserAi, setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION, type UserAiConfiguration } from "@/shared/ai/user-ai-types";
import { buildStudioMannequinSpec, clampStudioMannequinFingerPose, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "./studio-mannequin-model";
import { matchingHandGrip, quickHandGripEdit, quickSideEdit, rotateJointByStep } from "./studio-mannequin-quick-pose-edit";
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

  afterEach(() => {
    setUserAiConfiguration(structuredClone(EMPTY_AI_CONFIGURATION));
    lockUserAi();
  });

  it("손을 반전하거나 복사할 때 손가락 마디와 벌림을 같은 방향으로 옮긴다", () => {
    const pose = createStudioMannequinRestPose();
    const open = quickHandGripEdit(pose, "open-hand").hands;
    const coffee = quickHandGripEdit(pose, "coffee-cup").hands;
    const mixed = {
      fingerPose: { left: open.fingerPose.left, right: coffee.fingerPose.right },
      leftSplayDeg: open.leftSplayDeg,
      rightSplayDeg: coffee.rightSplayDeg,
    };
    expect(matchingHandGrip(mixed)).toBeNull();
    const reflected = quickSideEdit(pose, mixed, "mirror");
    expect(reflected.hands.leftSplayDeg).toEqual(coffee.leftSplayDeg);
    expect(reflected.hands.rightSplayDeg).toEqual(open.rightSplayDeg);
    expect(reflected.hands.fingerPose.left).toEqual(coffee.fingerPose.right);
    expect(quickSideEdit(pose, mixed, "left-to-right").hands).toEqual(open);
    expect(quickSideEdit(pose, mixed, "right-to-left").hands).toEqual(coffee);
    expect(quickSideEdit(reflected.pose, reflected.hands, "mirror").hands).toEqual(mixed);
  });

  it("방향키의 미세 회전과 비틀기는 선택한 인형의 기존 각도에서 시작한다", () => {
    const pose = createStudioMannequinRestPose();
    const hands = quickHandGripEdit(pose, "open-hand").hands;
    const rotate = (key: string, shiftKey = false, altKey = false) => rotateJointByStep(
      { key, shiftKey, altKey, repeat: false }, "head", pose, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, hands,
      { mode: "rotate", pins: DEFAULT_ANATOMICAL_PIN_STATE, rhythm: false, locks: {} },
    );
    const [x, y, z] = pose.joints.head ?? [0, 0, 0];
    expect(rotate("ArrowUp", true)?.joints.head?.[0]).toBeCloseTo(x - Math.PI / 360);
    expect(rotate("ArrowRight", false, true)?.joints.head?.[1]).toBeCloseTo(y + Math.PI / 90);
    expect(rotate("ArrowLeft")?.joints.head?.[2]).toBeCloseTo(z + Math.PI / 90);
    expect(rotate("Enter")).toBeNull();
  });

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

  it("rejects spoofed Gemini base URLs and only calls the official HTTPS Gemini host", async () => {
    const buildConfig = (baseUrl: string): UserAiConfiguration => ({
      ...structuredClone(EMPTY_AI_CONFIGURATION),
      connections: [
        {
          id: "quick-gemini",
          label: "Google Gemini",
          baseUrl,
          apiKey: "test-synthetic-gemini-scene-key",
          textModel: "gemini-2.5-flash",
          imageModel: "",
          imageGenerationPath: "/images/generations",
          imageEditPath: "/images/edits",
          chatCompletionsPath: "/chat/completions",
          costPolicy: "provider-free-tier",
          enabled: true,
          priority: 100,
        },
      ],
      assignments: { text: "quick-gemini", image: null, inference: null, "three-d": null },
    });

    for (const spoofedUrl of [
      "https://proxy.example.org/generativelanguage.googleapis.com",
      "https://generativelanguage.googleapis.com.example.org/v1beta",
    ]) {
      setUserAiConfiguration(buildConfig(spoofedUrl));
      const fetchSpy = vi.fn();
      const rec = await requestFreeGeminiSceneStaging("카페에서 대화하는 장면", fetchSpy as unknown as typeof fetch);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(rec.source).toBe("local-heuristic");
    }

    setUserAiConfiguration(buildConfig("https://generativelanguage.googleapis.com/v1beta/openai"));
    const fetchOk = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      posePresetId: "action-block",
                      expressionId: "angry",
                      handGripId: "sword-hilt",
                      cameraLensId: "low-18mm",
                      lightingMoodId: "sunset-backlight",
                      summaryKo: "공식 호스트 추천 적용",
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const officialRec = await requestFreeGeminiSceneStaging("카페에서 대화하는 장면", fetchOk as unknown as typeof fetch);
    expect(fetchOk).toHaveBeenCalledTimes(1);
    expect(officialRec.source).toBe("gemini-free-tier");
    expect(officialRec.summaryKo).toBe("공식 호스트 추천 적용");

    // 생성형 AI를 꺼 두면 키가 있어도 부르지 않고 정해진 규칙으로 추천한다.
    setGenerativeAiOn(false);
    try {
      expect((await requestFreeGeminiSceneStaging("카페에서 대화하는 장면", fetchOk as unknown as typeof fetch)).source).toBe("local-heuristic");
      expect(fetchOk).toHaveBeenCalledTimes(1);
    } finally { setGenerativeAiOn(true); }
  });
});
