// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StudioBg3dShaperCharacterStudioPanel } from "../../bg3d/StudioBg3dSculptCharacterStudioPanel";
import {
  applyTdCharacterStyleAcrossSceneCuts,
  applyTdSceneTemplateWithCharacterMapping,
  clampTdBoneValue,
  computeTdCameraCompositionTransform,
  createDefaultTdBodyBoneValues,
  evaluateTdBoneScaleMultipliers,
  setTdEyeGazeDirection,
  syncTdSymmetricExpression,
  TD_BONE_SLIDER_SPECS,
  TD_CAMERA_ANGLE_SPECS,
  TD_CAMERA_LENS_SPECS,
  TD_CAMERA_POSITION_SPECS,
  TD_ELEMENT_PRIMITIVES,
  TD_GAZE_GRID_3X3,
  TD_MEDIAPIPE_RETARGET_CONFIG,
  TD_SHOT_SIZE_SPECS,
  TD_STYLE_PART_CATEGORIES,
  CREATOR_PLUS_3D_ASSET_STORE_CATALOG,
  updateTdStylePartPreset,
  type TdFacialExpressionState,
} from "../studio-3d-character-studio-suite";

describe("Tooning 3D Studio (TD) & 3D Asset Store Engine", () => {
  it("defines all 21 bone transform sliders (-100 to +100), 7 style parts, 10 primitives, and 23 camera presets", () => {
    expect(TD_BONE_SLIDER_SPECS).toHaveLength(21);
    expect(TD_STYLE_PART_CATEGORIES).toHaveLength(7);
    expect(TD_ELEMENT_PRIMITIVES).toHaveLength(10);
    expect(TD_GAZE_GRID_3X3).toHaveLength(9);

    const totalCameraPresets =
      TD_SHOT_SIZE_SPECS.length +
      TD_CAMERA_ANGLE_SPECS.length +
      TD_CAMERA_POSITION_SPECS.length +
      TD_CAMERA_LENS_SPECS.length;
    expect(totalCameraPresets).toBe(23); // 7 + 5 + 8 + 3 = 23
    expect(CREATOR_PLUS_3D_ASSET_STORE_CATALOG.length).toBeGreaterThanOrEqual(5);
    expect(TD_MEDIAPIPE_RETARGET_CONFIG).toEqual({
      LANDMARK_Z_SCALE: 0.2,
      TORSO_HEMISPHERE_THRESHOLD: 0.2,
      QUATERNION_SLERP_FACTOR: 0.5,
    });
  });

  it("clamps bone values to [-100, +100] and computes exact scale multipliers", () => {
    expect(clampTdBoneValue(150)).toBe(100);
    expect(clampTdBoneValue(-180)).toBe(-100);

    const bones = {
      ...createDefaultTdBodyBoneValues(),
      shoulderWidth: 100,
      headSize: -100,
    };
    const scales = evaluateTdBoneScaleMultipliers(bones);
    expect(scales.shoulderWidth).toBe(1.35);
    expect(scales.headSize).toBe(0.65);
    expect(scales.neckLength).toBe(1);
  });

  it("handles symmetric/asymmetric 5-region facial expressions and linked/unlinked 3x3 eye gaze", () => {
    const baseState: TdFacialExpressionState = {
      isAsymmetric: true,
      leftEyebrowPreset: "a",
      leftEyebrowIntensity: 50,
      rightEyebrowPreset: "b",
      rightEyebrowIntensity: 60,
      leftEyePreset: "c",
      leftEyeIntensity: 70,
      rightEyePreset: "d",
      rightEyeIntensity: 80,
      mouthPreset: "e",
      mouthIntensity: 90,
      isDirectionLink: true,
      leftEyeGaze: "Center",
      rightEyeGaze: "Center",
    };

    const linkedGaze = setTdEyeGazeDirection(baseState, "left", "UpRight");
    expect(linkedGaze.leftEyeGaze).toBe("UpRight");
    expect(linkedGaze.rightEyeGaze).toBe("UpRight");

    const unlinkedGaze = setTdEyeGazeDirection(
      { ...baseState, isDirectionLink: false },
      "right",
      "DownLeft",
    );
    expect(unlinkedGaze.leftEyeGaze).toBe("Center");
    expect(unlinkedGaze.rightEyeGaze).toBe("DownLeft");

    const synced = syncTdSymmetricExpression(baseState, "eyebrow", "brow-angry", 95);
    expect(synced.leftEyebrowPreset).toBe("brow-angry");
    expect(synced.rightEyebrowPreset).toBe("brow-angry");
    expect(synced.leftEyebrowIntensity).toBe(95);
    expect(synced.rightEyebrowIntensity).toBe(95);
  });

  it("computes 3D world-space camera coordinates across ShotSize, Angle, Position, and Lens", () => {
    const telephotoClose = computeTdCameraCompositionTransform({
      shotSize: "ExtremeCloseUp",
      angle: "BirdEyesAngle",
      position: "Front",
      lens: "Telephoto",
      isLocked: true,
    });
    expect(telephotoClose.fovDeg).toBe(7);
    expect(telephotoClose.isLocked).toBe(true);
    expect(telephotoClose.cameraPositionWorld[1]).toBeGreaterThan(
      telephotoClose.lookAtTargetWorld[1],
    );

    const wideLow = computeTdCameraCompositionTransform({
      shotSize: "LongShot",
      angle: "WormsEyeAngle",
      position: "RightSide",
      lens: "WideAngle",
    });
    expect(wideLow.fovDeg).toBe(100);
    expect(wideLow.cameraPositionWorld[1]).toBeLessThan(wideLow.lookAtTargetWorld[1]);
  });

  it("preserves main color when isKeepMainColor is true and syncs character style/templates across cuts", () => {
    const kept = updateTdStylePartPreset(
      {
        partType: "HairFront",
        presetId: "hair-01",
        mainColorHex: "#112233",
        subColorHex: "#ffffff",
        isKeepMainColor: true,
      },
      "hair-02",
      "#999999",
    );
    expect(kept.mainColorHex).toBe("#112233");

    const replaced = updateTdStylePartPreset(
      { ...kept, isKeepMainColor: false },
      "hair-03",
      "#999999",
    );
    expect(replaced.mainColorHex).toBe("#999999");

    const cam = computeTdCameraCompositionTransform({
      shotSize: "BustShot",
      angle: "EyeLevelAngle",
      position: "Front",
      lens: "Standard",
    });

    const cuts = applyTdCharacterStyleAcrossSceneCuts(
      [
        {
          cutId: "c1",
          cutNumber: 1,
          storyboardContent: "컷 1",
          cutPrompt: "",
          aspectRatio: "9:16",
          camera: cam,
          lightType: "Directional",
          shadowMapSize: 4096,
          characters: [
            {
              characterId: "ch-1",
              characterName: "주인공",
              styleParts: [],
              bodyBones: createDefaultTdBodyBoneValues(),
              action: {
                animationType: "Pose",
                presetId: "pose-1",
                playTimePercent: 0,
                isPreserveCustomPose: true,
                webcamTrackingActive: false,
              },
              expression: {
                isAsymmetric: false,
                leftEyebrowPreset: "",
                leftEyebrowIntensity: 50,
                rightEyebrowPreset: "",
                rightEyebrowIntensity: 50,
                leftEyePreset: "",
                leftEyeIntensity: 50,
                rightEyePreset: "",
                rightEyeIntensity: 50,
                mouthPreset: "",
                mouthIntensity: 50,
                isDirectionLink: true,
                leftEyeGaze: "Center",
                rightEyeGaze: "Center",
              },
            },
          ],
        },
      ],
      "ch-1",
      [kept],
    );
    expect(cuts[0]?.characters[0]?.styleParts).toHaveLength(1);

    const templated = applyTdSceneTemplateWithCharacterMapping({
      cut: cuts[0]!,
      scope: "Both",
      templatePoseId: "pose-duel-99",
      templateCamera: cam,
      slotMap: { slotA: "ch-1" },
    });
    expect(templated.characters[0]?.action.presetId).toBe("pose-duel-99");
  });

  it("정밀 인스펙터에서 여섯 항목 중 선택한 조작부만 표시한다", () => {
    render(<StudioBg3dShaperCharacterStudioPanel />);
    const disclosure = screen.getByTestId("shaper-character-inspector-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));

    expect(screen.getByTestId("tooning-3d-studio-inspector-panel")).toBeTruthy();
    const sections = within(screen.getByRole("group", { name: "인스펙터 항목" }));
    expect(sections.getAllByRole("button")).toHaveLength(6);
    const body = sections.getByRole("button", { name: "체형 21항목", pressed: true });
    expect(body).toBe(screen.getByTestId("td-body-21-bones-tab"));

    const select = (name: string) => {
      const target = sections.getByRole("button", { name, pressed: false });
      fireEvent.click(target);
      expect(sections.getAllByRole("button", { pressed: true })).toEqual([target]);
      return target;
    };
    select("스타일");
    expect(screen.getByRole("combobox", { name: "헤어 모양" })).toBeTruthy();
    select("포즈·소품");
    expect(screen.getByRole("combobox", { name: "배치 포즈" })).toBeTruthy();
    expect(select("비대칭·시선")).toBe(screen.getByTestId("td-asymmetric-expression-tab"));
    expect(screen.getByRole("checkbox", { name: "좌우 비대칭" })).toBeTruthy();
    expect(select("23종 카메라")).toBe(screen.getByTestId("td-camera-23-presets-tab"));
    expect(screen.getByRole("combobox", { name: "샷 크기" })).toBeTruthy();
    expect(select("도형·배경")).toBe(screen.getByTestId("td-3d-asset-store-tab"));
    expect(screen.getByRole("combobox", { name: "기본 도형" })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "샷 크기" })).toBeNull();
  });
});
