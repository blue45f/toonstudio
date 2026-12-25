// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as autoApplyModule from "../assets/marketplace-deep-link-auto-apply";
import { openStudioMarketplaceCatalog } from "../assets/marketplace-catalog-open";
import { STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATALOG } from "../bg3d/studio-bg3d-cc0-surface-material-catalog";
import { StudioBg3dMatCapStudioPanel } from "../bg3d/StudioBg3dMatCapStudioPanel";
import { StudioBg3dMatCapWorkbenchSection } from "../bg3d/StudioBg3dMatCapWorkbenchSection";
import {
  createStudioHostMarketplaceApplyValue,
  shouldSwitchToPenForPaletteColor,
} from "../studio-cuttoon-editor/studio-host-marketplace-apply";
import { collectStudioFilterFrameChildSourceIds } from "./slices/useRasterFilterDialogSlice";
import { projectCreatorMarketplaceRecordToStudioPack } from "../workspace/community-marketplace";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";
import type { El, FrameEl } from "../studio-element-model";
import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";

afterEach(() => {
  cleanup();
});

describe("7-kind Studio tool round-trip polish", () => {
  it("Palette: 색을 소비하는 도구(도형·버킷·텍스트)를 유지하고 지우개/선택/손일 때만 펜으로 전환한다", () => {
    expect(shouldSwitchToPenForPaletteColor({ tool: "draw", drawMode: "shape" })).toBe(false);
    expect(shouldSwitchToPenForPaletteColor({ tool: "draw", drawMode: "pixel" })).toBe(false);
    expect(shouldSwitchToPenForPaletteColor({ tool: "draw", drawMode: "lasso-fill" })).toBe(false);
    expect(shouldSwitchToPenForPaletteColor({ tool: "select", advancedFillActive: true })).toBe(false);
    expect(shouldSwitchToPenForPaletteColor({ tool: "select", selectedElementType: "text" })).toBe(false);
    expect(shouldSwitchToPenForPaletteColor({ tool: "select", selectedElementType: "bubble" })).toBe(false);
    expect(shouldSwitchToPenForPaletteColor({ tool: "draw", drawMode: "eraser" })).toBe(true);
    expect(shouldSwitchToPenForPaletteColor({ tool: "select", selectedElementType: "image" })).toBe(true);
    expect(shouldSwitchToPenForPaletteColor({ tool: "hand" })).toBe(true);
  });

  it("Page Filter: 프레임 선택 시 내부 드로잉/이미지 자식 ID만 수집하고, busy skip 시 상태 안내를 덮어쓰지 않는다", async () => {
    const frame: FrameEl = {
      id: "frame-1",
      type: "frame",
      x: 100,
      y: 100,
      width: 400,
      height: 300,
    };
    const elements: El[] = [
      frame,
      { id: "draw-clipped", type: "draw", points: [10, 10, 20, 20], stroke: "#111", strokeWidth: 4, frameClipId: "frame-1" },
      { id: "draw-in-bounds", type: "draw", points: [150, 150, 250, 250], stroke: "#222", strokeWidth: 4 },
      { id: "draw-outside", type: "draw", points: [700, 700, 760, 760], stroke: "#333", strokeWidth: 4 },
      { id: "img-inside", type: "image", src: "data:image/png;base64,AA==", x: 150, y: 150, width: 100, height: 100, rotation: 0 },
      { id: "img-outside", type: "image", src: "data:image/png;base64,AA==", x: 700, y: 700, width: 100, height: 100, rotation: 0 },
      { id: "img-hidden", type: "image", src: "data:image/png;base64,AA==", x: 150, y: 150, width: 100, height: 100, rotation: 0, hidden: true },
      { id: "img-locked", type: "image", src: "data:image/png;base64,AA==", x: 150, y: 150, width: 100, height: 100, rotation: 0, locked: true },
    ];
    expect(collectStudioFilterFrameChildSourceIds(frame, elements, [], new Set())).toEqual([
      "draw-clipped",
      "draw-in-bounds",
      "img-inside",
    ]);

    const filterRecord = CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => item.kind === "filter")!;
    const projected = projectCreatorMarketplaceRecordToStudioPack(filterRecord);
    if (projected.status !== "installable") throw new Error("filter pack required");

    const setError = vi.fn();
    const setStatusNotice = vi.fn();
    const autoApplySpy = vi.spyOn(autoApplyModule, "applyInstalledStudioCreatorPackNow")
      .mockImplementationOnce(async (_pack, actions) => {
        const opened = await actions.openStudioFilter("film-camera-style", undefined);
        return opened === false
          ? { status: "skipped", message: "" }
          : { status: "applied", message: "열림" };
      });
    const applyValue = createStudioHostMarketplaceApplyValue({
      applySavedBrush: vi.fn(),
      setMenu: vi.fn(),
      setColor: vi.fn(),
      rememberColor: vi.fn(),
      activatePrimaryCanvasTool: vi.fn(),
      studioFilterPreparationBusy: true,
      openInspectorRoute: vi.fn(),
      isMobile: false,
      selected: null,
      openStudioFilter: vi.fn(async () => false),
      setError,
      setStatusNotice,
      announceDrawingShortcut: vi.fn(),
      collaborationDocumentLocked: false,
      activeSurfaceReviewLocked: false,
      setSceneSimilarAnchorId: vi.fn(),
      openBackground3dFromMenu: vi.fn(),
      setBg3dInitialScene: vi.fn(),
      messages: {
        filterPreviewFailed: () => "일반 오류",
        modelOpening: (name) => name,
        modelOpened: (name) => name,
        modelOpenFailed: () => "실패",
      },
    });
    const result = await applyValue.applyInstalledPack(projected.pack);
    autoApplySpy.mockRestore();
    expect(result.status).toBe("skipped");
    expect(result.message).toContain("준비하고 있어요");
    expect(setError).not.toHaveBeenCalled();

    // P2-5: 보정 레이어 선택 중이어도 studioFilterPreparationBusy면 applied로 오인하지 않고 skipped를 반환한다.
    const busyAdjSetMenu = vi.fn();
    const busyAdjStatus = vi.fn();
    const busyAdjSpy = vi.spyOn(autoApplyModule, "applyInstalledStudioCreatorPackNow")
      .mockImplementationOnce(async (_pack, actions) => {
        const opened = await actions.openStudioFilter("film-camera-style", undefined);
        return opened === false
          ? { status: "skipped", message: "" }
          : { status: "applied", message: "열림" };
      });
    const busyAdjApplyValue = createStudioHostMarketplaceApplyValue({
      applySavedBrush: vi.fn(),
      setMenu: busyAdjSetMenu,
      setColor: vi.fn(),
      rememberColor: vi.fn(),
      activatePrimaryCanvasTool: vi.fn(),
      studioFilterPreparationBusy: true,
      openInspectorRoute: vi.fn(),
      isMobile: false,
      selected: {
        id: "adj-1",
        type: "image",
        src: "data:image/png;base64,AA==",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        rotation: 0,
        adjustmentLayer: { version: 1, scope: "composite-below" },
      } as El,
      openStudioFilter: vi.fn(async () => false),
      setError: vi.fn(),
      setStatusNotice: busyAdjStatus,
      announceDrawingShortcut: vi.fn(),
      collaborationDocumentLocked: false,
      activeSurfaceReviewLocked: false,
      setSceneSimilarAnchorId: vi.fn(),
      openBackground3dFromMenu: vi.fn(),
      setBg3dInitialScene: vi.fn(),
      messages: {
        filterPreviewFailed: () => "일반 오류",
        modelOpening: (name) => name,
        modelOpened: (name) => name,
        modelOpenFailed: () => "실패",
      },
    });
    const busyAdjResult = await busyAdjApplyValue.applyInstalledPack(projected.pack);
    busyAdjSpy.mockRestore();
    expect(busyAdjResult.status).toBe("skipped");
    expect(busyAdjResult.message).toContain("준비하고 있어요");
    expect(busyAdjSetMenu).not.toHaveBeenCalled();
    expect(busyAdjStatus).not.toHaveBeenCalled();

    // busy가 아닐 때는 보정 레이어 안내와 함께 applied로 전환한다.
    const readyAdjSetMenu = vi.fn();
    const readyAdjSpy = vi.spyOn(autoApplyModule, "applyInstalledStudioCreatorPackNow")
      .mockImplementationOnce(async (_pack, actions) => {
        const opened = await actions.openStudioFilter("film-camera-style", undefined);
        return opened === false
          ? { status: "skipped", message: "" }
          : { status: "applied", message: "열림" };
      });
    const readyAdjApplyValue = createStudioHostMarketplaceApplyValue({
      applySavedBrush: vi.fn(),
      setMenu: readyAdjSetMenu,
      setColor: vi.fn(),
      rememberColor: vi.fn(),
      activatePrimaryCanvasTool: vi.fn(),
      studioFilterPreparationBusy: false,
      openInspectorRoute: vi.fn(),
      isMobile: false,
      selected: {
        id: "adj-1",
        type: "image",
        src: "data:image/png;base64,AA==",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        rotation: 0,
        adjustmentLayer: { version: 1, scope: "composite-below" },
      } as El,
      openStudioFilter: vi.fn(async () => false),
      setError: vi.fn(),
      setStatusNotice: vi.fn(),
      announceDrawingShortcut: vi.fn(),
      collaborationDocumentLocked: false,
      activeSurfaceReviewLocked: false,
      setSceneSimilarAnchorId: vi.fn(),
      openBackground3dFromMenu: vi.fn(),
      setBg3dInitialScene: vi.fn(),
      messages: {
        filterPreviewFailed: () => "일반 오류",
        modelOpening: (name) => name,
        modelOpened: (name) => name,
        modelOpenFailed: () => "실패",
      },
    });
    const readyAdjResult = await readyAdjApplyValue.applyInstalledPack(projected.pack);
    readyAdjSpy.mockRestore();
    expect(readyAdjResult.status).toBe("applied");
    expect(readyAdjResult.message).toContain("보정 레이어");
    expect(readyAdjSetMenu).toHaveBeenCalledWith(null);
  });

  it("BG3D Material: 선택 물체가 없어도 재질 카탈로그를 탐색할 수 있고 빈 무대에서는 샘플 바닥·벽 배치 버튼을 제공한다", () => {
    const onInsertScenePrimitives = vi.fn(() => true);
    const onSummary = vi.fn();
    render(
      <StudioBg3dMatCapWorkbenchSection
        disabled={false}
        applyReady={false}
        stageObjectCount={0}
        selectedObjectCount={0}
        onInsertScenePrimitives={onInsertScenePrimitives}
        onSummary={onSummary}
      />,
    );

    const toggle = screen.getByTestId("bg3d-cc0-surface-material-toggle");
    expect(toggle.hasAttribute("disabled")).toBe(false);
    fireEvent.click(toggle);
    expect(screen.getByTestId("bg3d-cc0-surface-cat-all").hasAttribute("disabled")).toBe(false);

    const sampleStageBtn = screen.getByTestId("bg3d-insert-sample-stage-btn");
    fireEvent.click(sampleStageBtn);
    expect(onInsertScenePrimitives).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ name: "샘플 무대 바닥" }),
        expect.objectContaining({ name: "샘플 무대 뒷벽" }),
      ]),
      "샘플 바닥·벽 무대",
    );

    cleanup();
    render(<StudioBg3dMatCapStudioPanel applyReady={false} stageObjectCount={2} selectedObjectCount={0} />);
    expect(screen.getByTestId("bg3d-surface-material-guidance").textContent).toContain(
      "적용할 3D 물체를 클릭해 선택해 주세요",
    );
  });

  it("BG3D 3d-preset 열기: 이미 선택된 bg3d 컷을 덮어쓰지 않고, 표면 재질 runtimeRef는 initialSurfaceMaterialId로 전달한다", async () => {
    const presetRecord = CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => item.kind === "3d-preset")!;
    const projected = projectCreatorMarketplaceRecordToStudioPack(presetRecord);
    if (projected.status !== "installable") throw new Error("3d-preset required");

    const openBackground3d = vi.fn();
    const setInitialScene = vi.fn();
    const preserved = await openStudioMarketplaceCatalog(projected.pack, {
      isCurrent: () => true,
      canMutate: () => true,
      openTemplate: vi.fn(),
      openBackground3d,
      setInitialScene,
      hasSelectedBg3dElement: () => true,
    });
    expect(preserved.status).toBe("opened");
    expect(openBackground3d).toHaveBeenCalledOnce();
    expect(setInitialScene).not.toHaveBeenCalled();

    const firstMaterial = STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATALOG[0]!;
    const firstEntry = projected.pack.entries[0]!;
    const surfacePack: StudioCreatorPackDefinition = {
      ...projected.pack,
      entries: [{
        id: firstEntry.id,
        name: firstEntry.name,
        kind: "3d-preset",
        delivery: {
          mode: "builtin-ref",
          runtimeRef: `studio-bg3d-preset:surface-material/${firstMaterial.id}`,
        },
      }],
    };
    const setInitialSurfaceMaterialId = vi.fn();
    const surfaceOpenBg3d = vi.fn();
    const surfaceSetScene = vi.fn();
    const surfaceResult = await openStudioMarketplaceCatalog(surfacePack, {
      isCurrent: () => true,
      canMutate: () => true,
      openTemplate: vi.fn(),
      openBackground3d: surfaceOpenBg3d,
      setInitialScene: surfaceSetScene,
      setInitialSurfaceMaterialId,
    });
    expect(surfaceResult.status).toBe("opened");
    expect(setInitialSurfaceMaterialId).toHaveBeenCalledWith(firstMaterial.id);
    expect(surfaceOpenBg3d).toHaveBeenCalledOnce();
    expect(surfaceSetScene).not.toHaveBeenCalled();
  });
});
