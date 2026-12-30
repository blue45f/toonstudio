// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRef, useState } from "react";

import { Studio3dGenerationHttpClient, type Studio3dGenerationJob } from "../ai/studio-3d-generation-client";
import { StudioAi3dGenerationPanel } from "../ai/StudioAi3dGenerationPanel";
import type { MultiHandGripPresetId } from "../bg3d/studio-head-guide-and-hand-sync";
import { createDefaultStudioBg3dSceneDocument } from "../bg3d/studio-bg3d-scene-document";
import { StudioBg3dViewPanel } from "../bg3d/StudioBg3dViewPanel";
import { createPanelImportRights } from "../panel-detect/panel-import-rights";
import type { LightingMoodId } from "../scene-3d/multi-actor-stage-types";
import type { Studio3dQuickPoseHandle, StudioMannequinApplyBody } from "../scene-3d/poser/studio-mannequin-poser-contracts";
import type { QuickExpressionPresetId } from "../scene-3d/studio-3d-tactile-pose-controls";
import * as mannequinStorage from "../scene-3d/studio-mannequin-bg3d-preset-sqlite-repository";
import { clampStudioMannequinBodyParams, STUDIO_MANNEQUIN_BODY_PRESETS, type StudioMannequinBodyPresetId } from "../scene-3d/studio-mannequin-model";
import { canonicalizeStudioMannequinHands, normalizeStudioMannequinPose, type StudioMannequinPose } from "../scene-3d/studio-mannequin-poses";
import { applyUserPosePreset as applyNativeUserPosePreset } from "../scene-3d/use-studio-mannequin-page-actions";
import type { StudioMannequinCameraRequest } from "../scene-3d/studio-mannequin-poser-panel-contract";
import {
  BG3D_REF_CAMERA_QUERY,
  stageBg3dCameraHandoff,
} from "./reverse-perspective-estimator";
import { usePoserExtractedPoseHandoff } from "./use-poser-extracted-pose-handoff";
import { stageRefPoseOverlay, type UserPosePresetRecord } from "./user-pose-preset-store";
import * as userPoseStore from "./user-pose-preset-store";
import { useToastStore } from "@/shared/lib/toast-store";

vi.mock("../bg3d/StudioBg3dViewPanelContent", () => ({
  StudioBg3dViewPanel: () => <div data-testid="mock-bg3d-view-content" />,
  StudioBg3dAiReferenceAction: () => null,
  StudioBg3dBabylonDiagnostic: () => null,
}));
vi.mock("../bg3d/StudioBg3dSceneryPanel", () => ({ StudioBg3dSceneryPanel: () => null }));
vi.mock("../bg3d/StudioBg3dStoryGallery", () => ({ StudioBg3dStoryGallery: () => null }));
vi.mock("../bg3d/StudioBg3dSpatialStoryboardLauncher", () => ({ StudioBg3dSpatialStoryboardLauncher: () => null }));
vi.mock("../bg3d/useStoryRenderInputs", () => ({ useStoryRenderInputs: () => ({ controls: null }) }));

const VALID_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const VALID_PNG_DATA_URL = `data:image/png;base64,${VALID_PNG_BASE64}`;
const SAMPLE_UUID = "323e4567-e89b-42d3-a456-426614174000";

function makePngFile(name: string): File {
  const bytes = Uint8Array.from(atob(VALID_PNG_BASE64), (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: "image/png" });
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
});

describe("reverse-kit cross-surface handoffs (VARCO seedFile · BG3D refCamera · Poser preset & extracted pose)", () => {
  it("StudioAi3dGenerationPanel 은 VARCO 3D 가 유일한 공급자일 때도 seedFile 을 단일 사진 입력에 자동 채운다", async () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:artwork");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const varcoJob: Studio3dGenerationJob = {
      id: "job-varco-seed",
      state: "generating-geometry",
      generation: 1,
      estimatedCredits: 1,
      createdAtMs: 100,
      updatedAtMs: 100,
      deadlineAtMs: 99_999,
      request: {
        mode: "image-to-3d",
        provider: "varco-3d",
        model: "VARCO-3D",
        tier: "studio",
        seed: 1,
        transport: "byok",
      },
    };
    const client = new Studio3dGenerationHttpClient({
      userId: "u-1",
      fetchImpl: vi.fn<typeof fetch>(),
    });
    vi.spyOn(client, "list").mockResolvedValue([]);
    const createSpy = vi.spyOn(client, "create").mockResolvedValue(varcoJob);

    render(
      <StudioAi3dGenerationPanel
        client={client}
        availableProviders={["varco-3d"]}
        seedFile={makePngFile("extracted-sword.png")}
        seedRequestId="seed-req-1"
      />,
    );

    // 발급처만 골라서는 원화를 전송할 수 없다.
    fireEvent.click(screen.getByRole("radio", { name: "NC OpenAPI" }));
    const submitBtn = screen.getByRole<HTMLButtonElement>("button", { name: "원화 보내고 3D 생성 시작" });
    expect(submitBtn.disabled).toBe(true);
    fireEvent.load(screen.getByRole("img", { name: "3D 생성에 사용할 원화" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /NC OpenAPI에 보내/u }));
    await waitFor(() => expect(submitBtn.disabled).toBe(false));
    fireEvent.click(submitBtn);

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(createSpy.mock.calls[0]?.[0]).toMatchObject({
      mode: "image-to-3d",
      images: [{ filename: "extracted-sword.png" }],
      options: { provider: "varco-3d", surface: "nc-openapi" },
    });
  });

  function renderReferenceCamera() {
    const staged = stageBg3dCameraHandoff(sessionStorage, {
      labelKo: "학교 복도",
      estimate: {
        perspectiveKind: "two-point",
        horizonYRatio: 0.34,
        pitchDeg: 24,
        angleId: "high",
        fovDegrees: 56,
        lensId: "wide",
        confidence: 0.85,
      },
      generateId: () => SAMPLE_UUID,
    });
    window.history.replaceState({}, "", `/studio/bg3d?${BG3D_REF_CAMERA_QUERY}=${staged.id}`);

    const source = createDefaultStudioBg3dSceneDocument();
    const sceneDoc = {
      ...source,
      camera: {
        ...source.camera, projection: "orthographic" as const, zoom: 2, orthographicHeight: 4,
        target: [3, 0.75, -2] as const, twoPointLocked: true, lensShift: [0.1, -0.12] as const,
      },
    };
    const appliedPatches: Partial<typeof source.camera>[] = [];
    const updateCameraLens = vi.fn((updater: (view: typeof source.camera) => Partial<typeof source.camera>) => {
      appliedPatches.push(updater(sceneDoc.camera));
      return true;
    });

    const mockContext = {
      isCapturing: false,
      isBatchRenderingShots: false,
      isRestoringScene: false,
      physicsInteractionLocked: false,
      sceneBaseDocument: sceneDoc,
      selectedIds: new Set<string>(),
      lineArtPreview: false,
      transparentInsert: false,
      selectedShotBatchPasses: [],
      shotBatchBlockedReason: null,
      recoveryScope: null,
      viewEditorSection: "camera",
      savedShots: [],
      setLineArtPreview: vi.fn(),
      updateBackgroundTransparency: vi.fn(),
      shotBatchSelectedIds: new Set<string>(),
      STUDIO_BG3D_SHOT_BATCH_PASSES: ["beauty", "lt-composite", "color", "tone", "texture-line", "main-line", "depth", "normal"] as const,
      STUDIO_BG3D_SHOT_BATCH_PASS_LABELS: {
        beauty: "뷰티", "lt-composite": "LT", color: "컬러", tone: "톤",
        "texture-line": "텍스처선", "main-line": "주선", depth: "깊이", normal: "법선",
      } as const,
      shotBatchExportHeight: "per-shot" as const,
      LT_EXPORT_HEIGHTS: [1080] as const,
      shotBatchIncludeLayeredPsd: false,
      shotBatchIncludeContactSheet: false,
      shotBatchProgress: null,
      shotBatchRecoverySummary: null,
      setShotBatchExcludedIds: vi.fn(),
      setShotBatchPasses: vi.fn(),
      setShotBatchExportHeight: vi.fn(),
      setShotBatchIncludeLayeredPsd: vi.fn(),
      setShotBatchIncludeContactSheet: vi.fn(),
      exportSavedShotsAsZip: vi.fn(async () => undefined),
      updateCameraLens,
      previewCameraLens: vi.fn(),
      finishCameraLensGesture: vi.fn(),
      captureCurrentShot: vi.fn(),
      applySavedShot: vi.fn(),
      moveSavedShot: vi.fn(),
      removeSavedShot: vi.fn(),
      updateBackgroundSettings: vi.fn(),
      updateLightingSettings: vi.fn(),
      finishLtDocumentGesture: vi.fn(),
    } as unknown as Parameters<typeof StudioBg3dViewPanel>[0]["context"];

    const mockProps = {
      context: mockContext,
      hidden: false,
    } as unknown as Parameters<typeof StudioBg3dViewPanel>[0];

    const { rerender } = render(<StudioBg3dViewPanel {...mockProps} />);
    return { mockProps, rerender, staged, updateCameraLens, appliedPatches };
  }

  it("원고에서 보낸 구도를 먼저 표시하고 확인하면 현재 중심을 기준으로 원근 카메라를 한 번만 적용한다", () => {
    const { mockProps, updateCameraLens, appliedPatches } = renderReferenceCamera();
    const preview = screen.getByTestId("bg3d-ref-camera-review");
    expect(preview.textContent).toContain("학교 복도");
    expect(preview.textContent).toContain("56°");
    expect(preview.textContent).toContain("24°");
    expect(preview.textContent).toContain("34%");
    expect(preview.textContent).toContain("평행 투영");
    expect(updateCameraLens).not.toHaveBeenCalled();
    expect(mockProps.context.previewCameraLens).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
    fireEvent.click(screen.getByTestId("bg3d-ref-camera-apply"));
    expect(updateCameraLens).toHaveBeenCalledTimes(1);
    expect(appliedPatches[0]).toMatchObject({
      projection: "perspective",
      fovDegrees: 56, zoom: 1, twoPointLocked: false, up: [0, 1, 0],
      target: [3, 0.816, -2], orthographicHeight: 4,
    });
    expect(appliedPatches[0]?.lensShift?.[1]).toBeCloseTo(-0.259, 3);
    expect(screen.getByTestId("bg3d-ref-camera-applied-notice")).toBeTruthy();
    expect(screen.queryByTestId("bg3d-ref-camera-apply")).toBeNull();
    expect(mockProps.context.captureCurrentShot).not.toHaveBeenCalled();
    expect(mockProps.context.sceneBaseDocument.camera.projection).toBe("orthographic");
  });

  it.each(["취소", "새 세션", "원고 전환", "저장한 시점 전환", "만료"])("%s 후 이전 구도는 적용할 수 없다", (reason) => {
    const { mockProps, rerender, staged, updateCameraLens } = renderReferenceCamera();
    const context = mockProps.context;
    expect(screen.getByTestId("bg3d-ref-camera-apply")).toBeTruthy();
    if (reason === "취소") fireEvent.click(screen.getByTestId("bg3d-ref-camera-dismiss"));
    if (reason === "새 세션") rerender(<StudioBg3dViewPanel {...mockProps} artworkCamera={{ scope: "other-cut", locked: false }} />);
    if (reason === "원고 전환") rerender(<StudioBg3dViewPanel {...mockProps} context={{
      ...context, recoveryScope: { durability: "memory", workId: "other-work", authUserId: "author", pageId: "p", elementId: "e" },
    }} />);
    if (reason === "저장한 시점 전환") rerender(<StudioBg3dViewPanel {...mockProps} context={{
      ...context, sceneBaseDocument: { ...context.sceneBaseDocument, activeShotId: "other-shot" },
    }} />);
    if (reason === "만료") {
      vi.spyOn(Date, "now").mockReturnValue(staged.expiresAt);
      fireEvent.click(screen.getByTestId("bg3d-ref-camera-apply"));
    }
    rerender(<StudioBg3dViewPanel {...mockProps} />);
    expect(screen.queryByTestId("bg3d-ref-camera-apply")).toBeNull();
    expect(context.previewCameraLens).not.toHaveBeenCalled();
    expect(updateCameraLens).not.toHaveBeenCalled();
  });

  it("usePoserExtractedPoseHandoff 는 ?refPose= 추출 포즈를 적용하고 저장 프리셋의 체형·표정·조명·손 파지를 모두 복원한다", async () => {
    const saveState = vi.fn<mannequinStorage.StudioMannequinStateSqliteRepository["save"]>(async value => value);
    vi.spyOn(mannequinStorage, "getProductStudioMannequinStateSqliteRepository")
      .mockReturnValue({ authority: "sqlite", load: async () => null, save: saveState });
    const rights = createPanelImportRights({
      confirmed: true,
      attestedAt: "2026-12-28T00:00:00.000Z",
      source: { fileName: "cut.png", mimeType: "image/png", sizeBytes: 120, width: 64, height: 64, sha256: "c".repeat(64) },
    });
    const staged = stageRefPoseOverlay({
      name: "전투 컷",
      pngDataUrl: VALID_PNG_DATA_URL,
      width: 64,
      height: 64,
      contentHash: `sha256:${"c".repeat(64)}`,
      sourceRights: rights,
      extractedPose: {
        status: "extracted",
        overallConfidence: 0.88,
        quality: "high",
        lowConfidenceGroups: [],
        mannequinJoints: { leftUpperArm: [0.2, 0, 0.4] },
        expressionId: "angry",
        expressionDetected: true,
        handGrips: { left: "fist", right: "fist" },
        handGripId: "fist",
        appliedJointCount: 8,
      },
      generateId: () => SAMPLE_UUID,
    });

    const applyBody = vi.fn<StudioMannequinApplyBody>(async () => true);
    const applyExpression = vi.fn();
    const applyLightingTimeOfDay = vi.fn();
    const applyHandGrip = vi.fn();
    const editedPose = { joints: { leftUpperArm: [0.1, 0.2, 0.3] as const }, pelvisOffset: [0.1, 0, 0] as const };
    const editedParams = { ...STUDIO_MANNEQUIN_BODY_PRESETS.hero.params, heightCm: 178 };
    const readUserPosePreset = vi.fn<NonNullable<Studio3dQuickPoseHandle["readUserPosePreset"]>>(
      () => ({ params: editedParams, pose: editedPose }),
    );
    const applyUserPosePreset = vi.fn<NonNullable<Studio3dQuickPoseHandle["applyUserPosePreset"]>>(async (_params, _pose, applyAppearance) => {
      applyAppearance();
      return "applied";
    });

    const { result } = renderHook(() => {
      const [cameraLens, setCameraLens] = useState<"manga-18mm-foreshorten" | "standard-35mm-dialogue">("standard-35mm-dialogue");
      const [jointSolver, setJointSolver] = useState<"com-gravity-balance" | "clavicle-auto-twist">("com-gravity-balance");
      const [selectedShotId, setSelectedShotId] = useState("bust");
      const [cameraRequest, setCameraRequest] = useState<StudioMannequinCameraRequest>({ fovDeg: 42, nonce: 0 });
      const [activePosePresetId, setActivePosePresetId] = useState<string | null>(null);
      const [activeBodyPreset, setActiveBodyPreset] = useState<StudioMannequinBodyPresetId>("neutral");
      const [activeExpression, setActiveExpression] = useState<QuickExpressionPresetId>("calm");
      const [lightingMoodRequest, setLightingMoodRequest] = useState<{ readonly moodId: LightingMoodId; readonly nonce: number }>({ moodId: "morning-sun", nonce: 0 });
      const [handGripRequest, setHandGripRequest] = useState<{ readonly gripId: MultiHandGripPresetId; readonly syncAllActors: boolean; readonly nonce: number }>({ gripId: "open-hand", syncAllActors: false, nonce: 0 });
      const applyBodyRef = useRef<StudioMannequinApplyBody | null>(applyBody);
      const quickActionRef = useRef<Studio3dQuickPoseHandle | null>({
        readUserPosePreset,
        applyUserPosePreset,
        setGizmoMode: vi.fn(),
        setPins: vi.fn(),
        selectBodyRegion: vi.fn(),
        mirrorPose: vi.fn(),
        copySideMirrored: vi.fn(),
        applyHandGrip,
        applyCameraLens: vi.fn(),
        applyExpression,
        applyLightingTimeOfDay,
      });

      const handoff = usePoserExtractedPoseHandoff({
        refPoseParam: staged.id,
        validLensIds: ["manga-18mm-foreshorten", "standard-35mm-dialogue"],
        validSolverIds: ["com-gravity-balance", "clavicle-auto-twist"],
        cameraLens,
        activeLensFovDeg: 42,
        selectedShotId,
        jointSolver,
        activePosePresetId,
        activeBodyPreset,
        activeExpression,
        lightingMoodId: lightingMoodRequest.moodId,
        handGripId: handGripRequest.gripId,
        applyBodyRef,
        quickActionRef,
        setCameraLens,
        setJointSolver,
        setSelectedShotId,
        setCameraRequest,
        setActivePosePresetId,
        setActiveBodyPreset,
        setActiveExpression,
        setLightingMoodRequest,
        setHandGripRequest,
        onReloadPanel: vi.fn(),
        pickLang: (ko) => ko,
      });

      return {
        handoff,
        cameraLens,
        jointSolver,
        selectedShotId,
        cameraRequest,
        activeBodyPreset,
        activeExpression,
        lightingMoodRequest,
        handGripRequest,
      };
    });

    // 1) ?refPose= 추출 포즈 자동 적용 검증
    await waitFor(() => expect(result.current.activeExpression).toBe("angry"));
    expect(saveState).toHaveBeenCalledTimes(1);
    expect(saveState).toHaveBeenCalledWith(expect.objectContaining({ rig: { expression: "angry" } }));
    expect(result.current.handoff.refPoseOverlay?.pngDataUrl).toBe(VALID_PNG_DATA_URL);
    expect(sessionStorage.getItem(`toonstudio:reverse-kit:ref-pose/null:${staged.id}`)).toBeNull();
    expect(result.current.handGripRequest.gripId).toBe("fist");
    expect(applyExpression).toHaveBeenCalledWith("angry");
    expect(applyHandGrip).toHaveBeenCalledWith("fist", false);

    // 2) 저장된 UserPosePresetRecord 전체 복원 검증 (bodyPreset · expression · lighting · handGrip)
    const savedPreset: UserPosePresetRecord = {
      id: "preset-hero-dusk",
      name: "노을 검술 자세",
      note: "",
      cameraLensId: "manga-18mm-foreshorten",
      cameraFovDeg: 64,
      shotId: "full",
      jointSolverId: "clavicle-auto-twist",
      posePresetId: "action-block",
      bodyPresetId: "hero",
      expressionId: "smile",
      lightingMoodId: "sunset-backlight",
      handGripId: "sword-hilt",
      createdAt: 1_000,
    };

    vi.spyOn(userPoseStore, "isStoredUserPosePresetCurrent").mockResolvedValue(true);
    await act(async () => {
      await result.current.handoff.handleApplyUserPreset(savedPreset);
    });

    expect(result.current.cameraLens).toBe("manga-18mm-foreshorten");
    expect(result.current.jointSolver).toBe("clavicle-auto-twist");
    expect(result.current.selectedShotId).toBe("full");
    expect(result.current.cameraRequest.fovDeg).toBe(64);
    expect(result.current.activeBodyPreset).toBe("hero");
    expect(result.current.activeExpression).toBe("smile");
    expect(result.current.lightingMoodRequest.moodId).toBe("sunset-backlight");
    expect(result.current.handGripRequest.gripId).toBe("sword-hilt");
    expect(applyBody).toHaveBeenCalledWith(
      STUDIO_MANNEQUIN_BODY_PRESETS.hero.params,
      "action-block",
    );
    expect(applyExpression).toHaveBeenCalledWith("smile");
    expect(applyLightingTimeOfDay).toHaveBeenCalledWith("dusk");
    expect(applyHandGrip).toHaveBeenCalledWith("sword-hilt", false);

    // Current edit must win over the original reference extraction and the base pose ID.
    let persisted = savedPreset;
    vi.spyOn(userPoseStore, "listUserPosePresets").mockImplementation(async () => [persisted]);
    const save = vi.spyOn(userPoseStore, "saveUserPosePreset").mockImplementation(async input => {
      persisted = { ...savedPreset, bodyParams: input.bodyParams, pose: input.pose, hands: input.hands, expressionId: input.expressionId };
      return persisted;
    });
    await act(async () => { await result.current.handoff.handleSaveUserPreset(); });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ pose: editedPose, bodyParams: editedParams }));
    applyBody.mockClear();
    await act(async () => { await result.current.handoff.handleApplyUserPreset(result.current.handoff.userPresets[0]!); });
    expect(applyUserPosePreset).toHaveBeenCalledWith(editedParams, editedPose, expect.any(Function));
    expect(applyBody).not.toHaveBeenCalled();

    // 양손 모양이 서로 다른 경우 빠른 파지나 추출 당시의 표정으로 되돌리지 않는다.
    const hands = canonicalizeStudioMannequinHands({
      fingerPose: { left: { index: [75, 80, 90] }, right: { index: [12, 17, 23] } },
    });
    readUserPosePreset.mockReturnValueOnce({ params: editedParams, pose: editedPose, hands, expressionId: "surprise" });
    await act(async () => { await result.current.handoff.handleSaveUserPreset(); });
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ hands, expressionId: "surprise" }));
    const current = result.current.handoff.userPresets[0];
    if (!current) throw new Error("편집한 포즈를 저장하지 못했어요.");
    applyHandGrip.mockClear();
    await act(async () => { await result.current.handoff.handleApplyUserPreset(current); });
    expect(applyUserPosePreset).toHaveBeenLastCalledWith(editedParams, editedPose, expect.any(Function), hands);
    expect(result.current.activeExpression).toBe("surprise");
    expect(applyHandGrip).not.toHaveBeenCalled();

    applyUserPosePreset.mockImplementationOnce(async (_params, _pose, applyAppearance) => {
      applyAppearance();
      return "applied-persistence-unconfirmed";
    });
    await act(async () => { await result.current.handoff.handleApplyUserPreset({ ...savedPreset, pose: editedPose, cameraFovDeg: 33, expressionId: "sad" }); });
    expect(result.current.cameraRequest.fovDeg).toBe(33);
    expect(result.current.activeExpression).toBe("sad");
    const notices = useToastStore.getState().toasts;
    expect(notices.some(item => item.message.includes("현재 화면에 적용했지만 저장을 확인하지 못했어요"))).toBe(true);
    for (const notice of notices) useToastStore.getState().dismiss(notice.id);
  });
  it("keeps an accepted preset locally on pre-write rejection and does not replay it over a newer edit", async () => {
    const originalBody = STUDIO_MANNEQUIN_BODY_PRESETS.neutral.params;
    const restoredBody = { ...STUDIO_MANNEQUIN_BODY_PRESETS.hero.params, heightCm: 178 };
    const newerBody = { ...originalBody, heightCm: 165 };
    const originalPose = normalizeStudioMannequinPose({ joints: { leftUpperArm: [0.1, 0, 0.2] }, pelvisOffset: [0, 0, 0] });
    const restoredPose = normalizeStudioMannequinPose({ joints: { leftUpperArm: [0.2, 0, 0.4] }, pelvisOffset: [0.1, 0, 0] });
    const newerPose = normalizeStudioMannequinPose({ joints: { leftUpperArm: [0.3, 0, 0.6] }, pelvisOffset: [0.2, 0, 0] });
    const gripPose = normalizeStudioMannequinPose({ joints: { leftUpperArm: [0.4, 0, 0.8] }, pelvisOffset: [0, 0, 0] });
    let body = originalBody;
    let pose = originalPose;
    let lens = "original";
    const history: StudioMannequinPose[] = [];
    const durable = { body, pose };
    const figure = {
      morphBaseParamsRef: { current: originalBody },
      setLastPosePresetId: vi.fn(),
      presetEdit: {
        jointLocksRef: { current: {} },
        commitParams: (params: typeof originalBody) => { body = params; },
        commitPoseWithHistory: (next: StudioMannequinPose) => { history.push(pose); pose = next; return pose; },
      },
    };
    const applyAppearance = vi.fn(() => { lens = "restored"; history.push(pose); pose = gripPose; });
    const rejectBeforeWrite = vi.fn(async () => { throw new Error("synthetic pre-write rejection"); });
    await expect(applyNativeUserPosePreset(figure, restoredBody, restoredPose, applyAppearance, rejectBeforeWrite))
      .resolves.toBe("applied-persistence-unconfirmed");
    expect(body).toEqual(clampStudioMannequinBodyParams(restoredBody));
    expect(pose).toEqual(normalizeStudioMannequinPose(restoredPose));
    expect(lens).toBe("restored");
    expect(history).toEqual([originalPose, gripPose]);
    expect(durable).toEqual({ body: originalBody, pose: originalPose });

    let finish!: (value: boolean) => void;
    const pending = new Promise<boolean>(resolve => { finish = resolve; });
    const applying = applyNativeUserPosePreset(figure, restoredBody, restoredPose, applyAppearance, () => pending);
    expect(applyAppearance).toHaveBeenCalledTimes(2);
    body = newerBody; pose = newerPose; lens = "newer";
    history.push(restoredPose);
    const newerHistory = [...history];
    finish(false);
    await expect(applying).resolves.toBe("applied-persistence-unconfirmed");
    expect({ body, pose, lens, history }).toEqual({ body: newerBody, pose: newerPose, lens: "newer", history: newerHistory });
    expect(applyAppearance).toHaveBeenCalledTimes(2);
  });

});
