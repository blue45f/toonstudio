// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";
import { writeCharacterShaperDockHandoff } from "./studio-bg3d-character-handoff";

vi.mock("./StudioBg3dEditorSidebar", () => ({
  StudioBg3dEditorSidebar: () => <div data-testid="mock-pro-full-sidebar">전체 전문가 탭</div>,
}));

afterEach(cleanup);

function createMockHost(overrides: Record<string, unknown> = {}) {
  return {
    primitives: [{ id: "room-1", name: "교실 바닥" }],
    customModels: [
      {
        id: "char-1",
        modelId: "storage-lumi",
        name: "루미 (기본 주인공)",
        position: [0, 0, 0] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      },
    ],
    sharedCharacters: [],
    selectedIds: new Set(["char-1"]),
    selectedCustomModel: {
      id: "char-1",
      modelId: "storage-lumi",
      name: "루미 (기본 주인공)",
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    },
    selectedModelJoints: [
      { key: "j-hips", name: "J_Bip_C_Hips" },
      { key: "j-spine", name: "J_Bip_C_Spine" },
      { key: "j-chest", name: "J_Bip_C_Chest" },
      { key: "j-head", name: "J_Bip_C_Head" },
      { key: "j-arm-l", name: "J_Bip_L_UpperArm" },
      { key: "j-arm-r", name: "J_Bip_R_UpperArm" },
    ],
    selectedModelMorphTargets: [
      { key: "m-joy", name: "Face_Blendshape.Fcl_ALL_Joy" },
    ],
    genericModelClassifications: new Map([["storage-lumi", "character"]]),
    transformMode: "translate" as const,
    setTransformMode: vi.fn(),
    addSceneTemplate: vi.fn(() => true),
    updateCustomModelPose: vi.fn(),
    updateCustomModelMorph: vi.fn(),
    updateCustomModelTransform: vi.fn(),
    groundSelectedEntity: vi.fn(),
    focusSelectedEntity: vi.fn(),
    duplicateSelected: vi.fn(),
    deleteSelected: vi.fn(),
    handleInsert: vi.fn(),
    handleSaveToLibrary: vi.fn(),
    requestUserClose: vi.fn(),
    handlePanelTabChange: vi.fn(),
    ...overrides,
  };
}

describe("StudioUnifiedStageInspector", () => {
  it("renders 4 clear stage steps and places room templates directly in Stage 1 (build)", () => {
    const h = createMockHost();
    const onSelectStage = vi.fn();
    render(
      <StudioUnifiedStageInspector
        h={h}
        activeStage="build"
        onSelectStage={onSelectStage}
      />,
    );

    fireEvent.click(screen.getByTestId("unified-room-preset-classroom"));
    expect(h.addSceneTemplate).toHaveBeenCalledWith("classroom");

    fireEvent.click(screen.getByTestId("unified-inspector-stage-pose"));
    expect(onSelectStage).toHaveBeenCalledWith("pose");
  });

  it("controls character acting poses, expressions, and height directly inside Stage 2 (pose)", () => {
    const h = createMockHost();
    render(
      <StudioUnifiedStageInspector
        h={h}
        activeStage="pose"
        onSelectStage={vi.fn()}
      />,
    );

    expect(screen.getByText(/1명 배치됨/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("unified-pose-preset-dialogue-explain"));
    expect(h.updateCustomModelPose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "밝은 미소" }));
    expect(h.updateCustomModelMorph).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "신장·배치" }));
    fireEvent.click(screen.getByRole("button", { name: "182cm" }));
    expect(h.updateCustomModelTransform).toHaveBeenCalled();
  });

  it("supports progressive disclosure to full 6-tab pro controls and returns cleanly", () => {
    const h = createMockHost();
    render(
      <StudioUnifiedStageInspector
        h={h}
        activeStage="shot"
        onSelectStage={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("unified-stage-open-full-pro-tabs"));
    expect(h.handlePanelTabChange).toHaveBeenCalledWith("view");
    expect(screen.getByTestId("mock-pro-full-sidebar")).toBeTruthy();

    fireEvent.click(screen.getByTestId("unified-stage-return-streamlined-btn"));
    expect(screen.getByTestId("studio-unified-stage-inspector")).toBeTruthy();
  });

  it("uses canonical Korean 4-stage & action labels, renders Stage 2 handoff with height scaling, and links character/poser", async () => {
    sessionStorage.clear();
    writeCharacterShaperDockHandoff({
      modelName: "유나",
      bodyBaseId: "shonen-6",
      headRatio: 6,
      metricHeightMeters: 1.67,
    });
    const h = createMockHost({
      importMarketplaceModelFiles: vi.fn().mockResolvedValue(true),
      applyWebtoonAtmospherePreset: vi.fn(),
      setLineArtPreview: vi.fn(),
      updateCustomModelTransform: vi.fn(),
      groundSelectedEntity: vi.fn(),
    });
    render(
      <StudioUnifiedStageInspector
        h={h}
        activeStage="pose"
        onSelectStage={vi.fn()}
      />,
    );

    expect(screen.getByTestId("unified-inspector-stage-build").textContent).toContain("공간 조립");
    expect(screen.getByTestId("unified-inspector-stage-pose").textContent).toContain("캐릭터 포즈");
    expect(screen.getByTestId("unified-inspector-stage-shot").textContent).toContain("카메라 컷");
    expect(screen.getByTestId("unified-inspector-stage-ink").textContent).toContain("선화 굽기");
    expect(screen.getByRole("button", { name: "바닥에 맞추기 (X)" })).toBeTruthy();
    expect(screen.getByTestId("unified-stage-link-character").getAttribute("href")).toBe("/studio/character");
    expect(screen.getByTestId("unified-stage-link-poser").getAttribute("href")).toBe("/studio/poser");

    expect(screen.getByText(/셰이퍼 캐릭터 도착:/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "3D 배경 바닥 배치 · 조명 맞춤" }));
    await vi.waitFor(() => {
      expect(h.updateCustomModelTransform).toHaveBeenCalledWith(
        "char-1",
        "scale",
        0,
        Number((1.67 / 1.7).toFixed(3)),
      );
    });
    sessionStorage.clear();
  });

  it("applies 35mm optical prime focal presets in Stage 3 and auto-couples contour pen width in Stage 4", () => {
    const updateCameraLens = vi.fn();
    const updateLtLineSettings = vi.fn();
    const h = createMockHost({
      updateCameraLens,
      updateLtLineSettings,
      sceneBaseDocument: {
        camera: {
          fovDegrees: 15.9,
          position: [0, 1.52, 1.15] as const,
          target: [0, 1.48, 0] as const,
        },
      },
    });

    const { rerender } = render(
      <StudioUnifiedStageInspector h={h} activeStage="shot" onSelectStage={vi.fn()} />,
    );

    expect(screen.getByTestId("unified-lens-equivalent-readout").textContent).toContain("mm");
    fireEvent.click(screen.getByTestId("unified-focal-preset-85"));
    expect(updateCameraLens).toHaveBeenCalledTimes(1);

    rerender(<StudioUnifiedStageInspector h={h} activeStage="ink" onSelectStage={vi.fn()} />);
    const autoBtn = screen.getByTestId("unified-ink-auto-focal-couple-btn");
    expect(autoBtn.textContent).toContain("클로즈업 강조 태선");
    fireEvent.click(autoBtn);
    expect(updateLtLineSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: true,
      }),
    );
    const appliedWidth = updateLtLineSettings.mock.calls[0]?.[0]?.widthPx;
    expect(appliedWidth).toBeGreaterThanOrEqual(2.2);
    expect(appliedWidth).toBeLessThanOrEqual(4.0);
  });
});
