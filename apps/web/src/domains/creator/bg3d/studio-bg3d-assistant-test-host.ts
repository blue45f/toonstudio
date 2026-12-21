import { BoxGeometry, Mesh } from "three";
import { vi } from "vitest";

import { patchStudioBg3dLtStyle } from "./studio-bg3d-lt-style-edit";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";

export function createHost(
  overrides: Partial<StudioBg3dSceneAssistantHost> = {},
): StudioBg3dSceneAssistantHost {
  let scene = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
  return {
    get ltLineSettings() { return scene.output.line; },
    get ltToneSettings() { return scene.output.tone; },
    open: true,
    operation: "insert",
    primitives: [],
    customModels: [],
    sharedCharacterCaptureElementIds: [],
    selectedIds: new Set<string>(),
    setSelectedIds: vi.fn(),
    modelLibrary: [],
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
    updateLtStyle: vi.fn<StudioBg3dSceneAssistantHost["updateLtStyle"]>((patch) => {
      scene = patchStudioBg3dLtStyle(scene, patch);
    }),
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
    ...overrides,
  };
}
export function geometryPort(...ids: string[]) {
  const objects = new Map(ids.map(id => [id, new Mesh(new BoxGeometry(2, 3, 1))]));
  const view = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera;
  return {
    primitiveObjectsRef: { current: objects },
    viewportApiRef: { current: { readFramingState: () => ({ view, viewportAspect: 1.6 }) } },
    updateCameraLens: vi.fn(() => true),
  };
}
