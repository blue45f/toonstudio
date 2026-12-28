// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dSceneAssistantWorkspace, type StudioBg3dSceneAssistantHost } from "./StudioBg3dSceneAssistantWorkspace";
import { STUDIO_BG3D_REVIEWED_PROPS } from "./studio-bg3d-reviewed-prop-catalog";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div data-testid="mock-scene-viewport" />,
}));

afterEach(cleanup);

function createPropHost(): StudioBg3dSceneAssistantHost {
  return {
    open: true,
    operation: "insert",
    primitives: [],
    customModels: [],
    sharedCharacterCaptureElementIds: [],
    selectedIds: new Set<string>(),
    setSelectedIds: vi.fn(),
    modelLibrary: STUDIO_BG3D_REVIEWED_PROPS.map(asset => ({
      id: asset.id, name: asset.name, thumbnail: asset.thumbnailUrl, canUse: true,
    })),
    genericModelClassifications: new Map(),
    transformMode: "translate",
    lineArtPreview: false,
    placementActive: false,
    placementSession: { phase: "idle" },
    isCapturing: false,
    isRestoringScene: false,
    isUploadingModel: false,
    isBatchRenderingShots: false,
    applyingTemplateId: null,
    deletingModelId: null,
    insertBlocked: false,
    immersiveSceneActive: false,
    sharedStageUpdateBlockedReason: null,
    groundSelectionDisabledReason: null,
    focusSelectionDisabledReason: null,
    error: null,
    addSceneTemplate: vi.fn(() => true),
    addCustomModelToScene: vi.fn().mockResolvedValue(true),
    addPrimitive: vi.fn(),
    applyCameraPreset: vi.fn(),
    zoomCameraBy: vi.fn(),
    setTransformMode: vi.fn(),
    setLineArtPreview: vi.fn(),
    updateLtStyle: vi.fn(),
    updateLtExportAspectRatio: vi.fn(),
    groundSelectedEntity: vi.fn(),
    focusSelectedEntity: vi.fn(),
    duplicateSelected: vi.fn(),
    deleteSelected: vi.fn(),
    handleSaveToLibrary: vi.fn(),
    handleInsert: vi.fn(),
    setActivePanelTab: vi.fn(),
    setModelsPanelActivated: vi.fn(),
    setViewEditorSection: vi.fn(),
    setLtEditorSection: vi.fn(),
  };
}

describe("장면 도우미의 검토 소품 선택", () => {
  it("인물 곁에 놓는 가구는 검색 서랍에 한 번만 나타난다", () => {
    const host = { ...createPropHost(), importMarketplaceModelFiles: vi.fn() };
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^놓을 것/ }));
    fireEvent.click(screen.getByRole("button", { name: /^소품$/u }));
    fireEvent.change(screen.getByRole("combobox", { name: "소품 종류" }), { target: { value: "furniture" } });
    for (const name of [/학교 책상/u, /편의점 자판기/u, /네온 벤치/u, /마법 보물상자/u]) {
      expect(screen.getAllByRole("button", { name })).toHaveLength(1);
    }
    expect(screen.getByRole("button", { name: /책상·의자 세트/u })).toBeTruthy();
    expect(host.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });

  it("벤치·책상·조명을 배경 목록과 구분해 소품에서 바로 배치한다", async () => {
    const host = createPropHost();
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    for (const asset of STUDIO_BG3D_REVIEWED_PROPS) {
      expect(screen.queryByRole("button", { name: new RegExp(asset.name, "u") })).toBeNull();
    }
    fireEvent.click(screen.getByRole("button", { name: /^놓을 것/ }));
    fireEvent.click(screen.getByRole("button", { name: /^소품$/u }));
    for (const asset of STUDIO_BG3D_REVIEWED_PROPS) {
      expect(screen.getByRole("button", { name: new RegExp(asset.name, "u") })).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button", { name: /목재 슬랫 공원 벤치/u }));
    expect(host.addCustomModelToScene).toHaveBeenCalledWith("ts-bg3d-neighborhood-bench-meshy-v1");
    await waitFor(() => expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("arrange"));
    expect(host.addSceneTemplate).not.toHaveBeenCalled();
  });
});
