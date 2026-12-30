// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import {
  STUDIO_STAGE_DYNAMIC_CROQUIS_DECK,
  computeForeshorteningCameraPlan,
  evaluatePoseCenterOfMassBalance,
  stepCroquisSessionState,
} from "./studio-stage-anatomy-croquis";
import {
  STUDIO_STAGE_TOON_AVATAR_LOOK_PRESETS,
  evaluateParametricHairCurveBundle,
} from "./studio-stage-avatar-groom-shader";
import {
  STUDIO_STAGE_COMIC_PANEL_BEATS,
  projectComicOverlayAnchorsToNormalizedCut,
  solveCharacterGazeTrackingAngles,
} from "./studio-stage-comic-cut-director";
import {
  STUDIO_STAGE_HAND_POSE_PRESETS,
  STUDIO_STAGE_PROPORTION_PRESETS,
  buildStageHandFingerJointOverrides,
  evaluateBodyProportionPlan,
  solveFootPinnedPelvisIkPose,
} from "./studio-stage-proportion-ik-rig";

afterEach(cleanup);

const MOCK_RIGGED_JOINTS = [
  { key: "j-hips", name: "J_Bip_C_Hips" },
  { key: "j-spine", name: "J_Bip_C_Spine" },
  { key: "j-chest", name: "J_Bip_C_Chest" },
  { key: "j-neck", name: "J_Bip_C_Neck" },
  { key: "j-head", name: "J_Bip_C_Head" },
  { key: "j-l-uleg", name: "J_Bip_L_UpperLeg" },
  { key: "j-l-lleg", name: "J_Bip_L_LowerLeg" },
  { key: "j-l-foot", name: "J_Bip_L_Foot" },
  { key: "j-r-uleg", name: "J_Bip_R_UpperLeg" },
  { key: "j-r-lleg", name: "J_Bip_R_LowerLeg" },
  { key: "j-r-foot", name: "J_Bip_R_Foot" },
  { key: "j-l-uarm", name: "J_Bip_L_UpperArm" },
  { key: "j-l-larm", name: "J_Bip_L_LowerArm" },
  { key: "j-r-uarm", name: "J_Bip_R_UpperArm" },
  { key: "j-r-larm", name: "J_Bip_R_LowerArm" },
  { key: "j-l-thumb1", name: "J_Bip_L_Thumb1" },
  { key: "j-l-index1", name: "J_Bip_L_Index1" },
  { key: "j-l-index2", name: "J_Bip_L_Index2" },
  { key: "j-r-index1", name: "J_Bip_R_Index1" },
  { key: "j-r-middle1", name: "J_Bip_R_Middle1" },
] as const;

describe("통합 3D 스테이지 클린룸 인체 비례·IK·크로키·만화 컷·헤어/툰 엔진 및 UI", () => {
  it("등신비·부위 비례 태그 스케일과 발바닥 Y=0 골반 높이를 정확히 계산한다", () => {
    const chibi = evaluateBodyProportionPlan(STUDIO_STAGE_PROPORTION_PRESETS[0]!.spec);
    const tall = evaluateBodyProportionPlan(STUDIO_STAGE_PROPORTION_PRESETS[3]!.spec);

    expect(chibi.clampedSpec.headUnits).toBeCloseTo(5.2, 1);
    expect(tall.clampedSpec.headUnits).toBeCloseTo(8.4, 1);
    expect(chibi.headLocalScale).toBeGreaterThan(tall.headLocalScale);
    expect(tall.rootScaleXYZ[1]).toBeGreaterThan(chibi.rootScaleXYZ[1]);
    expect(tall.groundedPelvisHeightM).toBeGreaterThan(chibi.groundedPelvisHeightM);
  });

  it("무릎과 발목 각도 보정 및 30관절 손가락 포저 쿼터니언을 생성한다", () => {
    const ik = solveFootPinnedPelvisIkPose(MOCK_RIGGED_JOINTS, {
      pelvisDropMeters: 0.25,
      weightShiftXMeters: 0.12,
      torsoForwardLeanDeg: 18,
    });
    expect(ik.kneeBendLeftDeg).toBeGreaterThan(30);
    expect(ik.kneeBendRightDeg).toBeGreaterThan(25);
    expect(ik.jointOverrides.length).toBeGreaterThanOrEqual(10);

    const pointFingers = buildStageHandFingerJointOverrides(MOCK_RIGGED_JOINTS, {
      ...STUDIO_STAGE_HAND_POSE_PRESETS.find((p) => p.id === "index-point")!.spec,
      side: "both",
    });
    expect(pointFingers.length).toBe(5);
  });

  it("해부학 무게중심(COM) 균형, 원근 과장 달리-줌 거리, 동세 크로키 타이머를 판정한다", () => {
    const stable = evaluatePoseCenterOfMassBalance({
      pelvis: [0, 0.92, 0],
      leftFoot: [-0.14, 0, 0],
      rightFoot: [0.14, 0, 0],
    });
    expect(stable.state).toBe("balanced");

    const offBalance = evaluatePoseCenterOfMassBalance({
      pelvis: [0.45, 0.85, 0.3],
      leftFoot: [-0.1, 0, 0],
      rightFoot: [0.1, 0, 0],
    });
    expect(offBalance.state).toBe("airborne-unbalanced");

    const wide14 = computeForeshorteningCameraPlan(82);
    const tele85 = computeForeshorteningCameraPlan(16);
    expect(wide14.compensatedCameraDistanceM).toBeLessThan(tele85.compensatedCameraDistanceM);
    expect(wide14.depthExaggerationRatio).toBeGreaterThan(2);

    const ticked = stepCroquisSessionState(
      { activeIndex: 0, durationSec: 30, remainingSec: 1, running: true, silhouetteContrastMode: false },
      1,
    );
    expect(ticked.activeIndex).toBe(1);
    expect(ticked.remainingSec).toBe(30);
    expect(STUDIO_STAGE_DYNAMIC_CROQUIS_DECK.length).toBeGreaterThanOrEqual(6);
  });

  it("시선/고개 자동 추적, 말풍선·감정 기호 2D 투영, 파라메트릭 헤어 곡선을 산출한다", () => {
    const gaze = solveCharacterGazeTrackingAngles({
      actorHeadWorld: [0, 1.55, 0],
      actorYawRadians: 0,
      targetWorld: [1.0, 1.55, 1.0],
    });
    expect(gaze.neckYawDeg).toBeGreaterThan(0);
    expect(gaze.headYawDeg).toBeGreaterThan(gaze.neckYawDeg);

    const overlays = projectComicOverlayAnchorsToNormalizedCut({
      actors: [
        { id: "a1", basePositionMeters: [-0.65, 0, 0] },
        { id: "a2", basePositionMeters: [0.65, 0, 0] },
      ],
      cameraPosition: [0, 1.5, 3.0],
      cameraTarget: [0, 1.3, 0],
      verticalFovDeg: 40,
      emotionSymbolId: "sweat-drop",
    });
    expect(overlays).toHaveLength(2);
    expect(overlays[0]!.headScreenUV[0]).toBeLessThan(overlays[1]!.headScreenUV[0]);
    expect(overlays[0]!.balloonCenterUV).not.toEqual(overlays[0]!.headScreenUV);

    const hair = evaluateParametricHairCurveBundle({
      region: "side-locks",
      length01: 0.75,
      volume01: 0.5,
      tipCurlDeg: -30,
      taper01: 0.8,
      strandCount: 5,
    });
    expect(hair.totalArcLengthMeters).toBeGreaterThan(0.2);
    expect(hair.guideSamples.length).toBe(9);
  });

  it("통합 스테이지에서 배역 체형을 한 번에 적용하고 손가락·만화 컷 구도·감정 기호를 조작한다", () => {
    const updateCustomModelTransform = vi.fn();
    const commitStageBodyProportions = vi.fn<NonNullable<StudioUnifiedStageHostLike["commitStageBodyProportions"]>>().mockReturnValue(true);
    const updateCustomModelPose = vi.fn();
    const updateCustomModelMorph = vi.fn();
    const updateCameraLens = vi.fn();
    const applyCameraPreset = vi.fn();
    const setLineArtPreview = vi.fn();
    const updateLtStyle = vi.fn();

    const mockHost = {
      primitives: [],
      customModels: [
        {
          id: "actor-1",
          modelId: "m-1",
          name: "서윤",
          position: [-0.5, 0, 0] as const,
          rotation: [0, 0, 0] as const,
          scale: [1, 1, 1] as const,
        },
      ],
      selectedIds: new Set(["actor-1"]),
      modelLibrary: [{ id: "m-1", contentHash: "sha256:" + webtoonStageModel("seoyun", "desktop").sha256 }],
      commitStageBodyProportions,
      genericModelClassifications: new Map([["m-1", "character"]]),
      sceneBaseDocument: { camera: { position: [0.1, 1.8, 3] as const } },
      selectedCustomModel: {
        id: "actor-1",
        modelId: "m-1",
        name: "서윤",
        position: [-0.5, 0, 0] as const,
        rotation: [0, 0, 0] as const,
        scale: [1, 1, 1] as const,
      },
      selectedModelJoints: MOCK_RIGGED_JOINTS,
      selectedModelMorphTargets: [{ key: "m-joy", name: "Fcl_ALL_Joy" }],
      updateCustomModelTransform,
      updateCustomModelPose,
      updateCustomModelMorph,
      updateCameraLens,
      applyCameraPreset,
      setLineArtPreview,
      updateLtStyle,
      groundSelectedEntity: vi.fn(),
    };

    const { rerender } = render(
      <MemoryRouter>
        <StudioUnifiedStageInspector
          h={mockHost}
          activeStage="pose"
          onSelectStage={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("unified-stage-com-badge").textContent).toContain("안정적 무게중심");
    fireEvent.click(screen.getByTestId("unified-proportion-preset-rofan-tall-lead"));
    expect(commitStageBodyProportions).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("stage-body-apply"));
    expect(commitStageBodyProportions).toHaveBeenCalledOnce();
    expect(commitStageBodyProportions).toHaveBeenCalledWith({
      actorId: "actor-1", actorModelId: "m-1", heightMeters: 1.86,
      proportions: { headScale: 0.893, shoulderRatio: 1.12, torsoRatio: 1.02, armRatio: 1.06, legRatio: 1.14 },
    });
    expect(updateCustomModelTransform).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("unified-hand-preset-index-point"));
    expect(updateCustomModelPose).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId(`unified-toon-look-${STUDIO_STAGE_TOON_AVATAR_LOOK_PRESETS[1]!.id}`));
    expect(setLineArtPreview).toHaveBeenCalledWith(true);
    expect(updateLtStyle).toHaveBeenCalledOnce();
    expect(updateLtStyle).toHaveBeenCalledWith({
      line: expect.objectContaining({ enabled: true, widthPx: 2.2 }),
      tone: expect.objectContaining({ mode: "cel", opacity: expect.any(Number) }),
    });

    rerender(
      <MemoryRouter>
        <StudioUnifiedStageInspector
          h={mockHost}
          activeStage="shot"
          onSelectStage={vi.fn()}
        />
      </MemoryRouter>,
    );
    updateCustomModelPose.mockClear();
    fireEvent.click(screen.getByTestId(`unified-comic-beat-${STUDIO_STAGE_COMIC_PANEL_BEATS[0]!.id}`));
    expect(applyCameraPreset).toHaveBeenCalledWith("front");
    expect(updateCustomModelPose).toHaveBeenCalledTimes(1);
    expect(updateCameraLens).toHaveBeenCalled();

    rerender(
      <MemoryRouter>
        <StudioUnifiedStageInspector
          h={mockHost}
          activeStage="ink"
          onSelectStage={vi.fn()}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId("unified-comic-symbol-sweat-drop"));
    expect(updateCustomModelMorph).not.toHaveBeenCalled();
    expect(screen.getByTestId("unified-comic-balloon-readout").textContent).toMatch(/말풍선 순서 1 추천:.*→ 꼬리/u);
  });
});
