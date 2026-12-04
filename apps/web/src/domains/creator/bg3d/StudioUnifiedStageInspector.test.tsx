// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";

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
});
