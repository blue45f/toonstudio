// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Studio3dRadialPieMenu } from "../studio-3d-ui/Studio3dRadialPieMenu";
import { STUDIO_3D_ACTION_LABELS, STUDIO_3D_STAGE_LABELS } from "../studio-3d-ui/studio-3d-terminology";
import { attachStudioMannequinCanvasInputListeners } from "../scene-3d/studio-mannequin-webgl-context";
import { StudioMannequinFramingHud } from "../scene-3d/StudioMannequinFramingHud";
import { StudioAsset3dInspectorWorkbench } from "../scene-3d/StudioAsset3dInspectorWorkbench";
import { StudioAsset3dViewportHud } from "../scene-3d/StudioAsset3dViewportHud";
import { createStudioAsset3dViewportHudState } from "../scene-3d/studio-asset3d-preview-inspector";
import { StudioAsset3dCatalogExecutionPanel } from "../scene-3d/StudioAsset3dCatalogExecutionPanel";
import { StudioBg3dMobileViewportToolbar } from "./StudioBg3dMobileViewportToolbar";
import { StudioBg3dProStagingDrawer } from "./StudioBg3dProStagingDrawer";
import { StudioBg3dStageStepperBar } from "./StudioBg3dStageStepperBar";
import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { DEFAULT_BG3D_WALL_CUTAWAY_CONFIG } from "./studio-bg3d-wall-cutaway-runtime";

afterEach(cleanup);

describe("3D workspaces ergonomics, Escape scoping, WebGL context, and unified plain Korean labels", () => {
  it("scopes Escape inside Studio3dRadialPieMenu and restores focus to trigger without parent modal exit", () => {
    const onParentEscape = vi.fn();
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") onParentEscape();
    });

    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" data-testid="pie-trigger" onClick={() => setOpen(true)}>
            파이 열기
          </button>
          <Studio3dRadialPieMenu
            open={open}
            menuId="quick-favorites"
            onSelectAction={vi.fn()}
            onClose={() => setOpen(false)}
          />
        </div>
      );
    }

    render(<Harness />);
    const trigger = screen.getByTestId("pie-trigger");
    trigger.focus();
    fireEvent.click(trigger);

    const menu = screen.getByTestId("studio-3d-radial-pie-menu");
    expect(menu.getAttribute("data-studio-escape-scope")).toBe("true");
    expect(document.activeElement).toBe(menu);

    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByTestId("studio-3d-radial-pie-menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(onParentEscape).not.toHaveBeenCalled();
  });

  it("scopes Escape & outside-click in StudioBg3dStageStepperBar cutaway popover and restores trigger focus", () => {
    render(
      <StudioBg3dStageStepperBar
        activeStage="build"
        onSelectStage={vi.fn()}
        wallCutawayConfig={DEFAULT_BG3D_WALL_CUTAWAY_CONFIG}
        onToggleWallCutaway={vi.fn()}
        onChangeWallCutawayConfig={vi.fn()}
      />,
    );

    expect(screen.getByTestId("studio-bg3d-stage-step-build").textContent).toContain(STUDIO_3D_STAGE_LABELS.build.shortKo);
    expect(screen.getByTestId("studio-bg3d-stage-step-pose").textContent).toContain(STUDIO_3D_STAGE_LABELS.pose.shortKo);
    expect(screen.getByTestId("studio-bg3d-stage-step-shot").textContent).toContain(STUDIO_3D_STAGE_LABELS.shot.shortKo);
    expect(screen.getByTestId("studio-bg3d-stage-step-live-ink").textContent).toContain(STUDIO_3D_STAGE_LABELS.ink.shortKo);

    const settingsBtn = screen.getByTestId("studio-bg3d-toolbar-wall-cutaway-settings-btn");
    settingsBtn.focus();
    fireEvent.click(settingsBtn);

    const popover = screen.getByTestId("studio-bg3d-toolbar-wall-cutaway-popover");
    expect(popover.getAttribute("data-studio-escape-scope")).toBe("true");
    fireEvent.keyDown(popover, { key: "Escape" });
    expect(screen.queryByTestId("studio-bg3d-toolbar-wall-cutaway-popover")).toBeNull();
    expect(document.activeElement).toBe(settingsBtn);

    fireEvent.click(settingsBtn);
    expect(screen.getByTestId("studio-bg3d-toolbar-wall-cutaway-popover")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId("studio-bg3d-toolbar-wall-cutaway-popover")).toBeNull();
  });

  it("bounds StudioBg3dProStagingDrawer scroll area, scopes Escape, and returns focus to staging button", () => {
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <div>
          <button type="button" data-testid="studio-bg3d-pro-staging-btn" onClick={() => setOpen(true)}>
            연출·조명 도구
          </button>
          {open ? (
            <StudioBg3dProStagingDrawer
              axis180Locked={false}
              axisSide="front"
              onToggleAxis180Lock={vi.fn()}
              onChangeAxisSide={vi.fn()}
              onStatusMessage={vi.fn()}
              onClose={() => setOpen(false)}
            />
          ) : null}
        </div>
      );
    }

    render(<Harness />);
    const drawer = screen.getByTestId("studio-bg3d-pro-staging-drawer");
    expect(drawer.getAttribute("data-studio-escape-scope")).toBe("true");
    expect(drawer.className).toContain("max-h-[42dvh]");
    expect(drawer.className).toContain("overscroll-contain");
    expect(drawer.className).toContain("overflow-y-auto");

    fireEvent.keyDown(drawer, { key: "Escape" });
    expect(screen.queryByTestId("studio-bg3d-pro-staging-drawer")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("studio-bg3d-pro-staging-btn"));
  });

  it("renders compact 1-row external mobile viewport toolbar with <=6 overflow popover items and Escape scoping", () => {
    render(
      <StudioBg3dMobileViewportToolbar
        transformMode="translate"
        transformSpace="world"
        lineArtPreview={false}
        snapEnabled={false}
        compositionGuideActive={false}
        isQuadView={false}
        controlsDisabled={false}
        groundDisabledReason={null}
        focusDisabledReason={null}
        onSelectTransformMode={vi.fn()}
        onToggleTransformSpace={vi.fn()}
        onResetCamera={vi.fn()}
        onToggleLineArtPreview={vi.fn()}
        onGroundSelected={vi.fn()}
        onFocusSelected={vi.fn()}
        onToggleSnap={vi.fn()}
        onCycleCompositionGuide={vi.fn()}
        onToggleQuadView={vi.fn()}
      />,
    );

    const toolbar = screen.getByTestId("bg3d-mobile-viewport-toolbar");
    expect(toolbar.className).toContain("sm:hidden");
    expect(toolbar.querySelectorAll("button")).toHaveLength(6);

    const moreBtn = screen.getByTestId("bg3d-mobile-viewport-more-btn");
    fireEvent.click(moreBtn);
    const popover = screen.getByTestId("bg3d-mobile-viewport-more-popover");
    expect(popover.getAttribute("data-studio-escape-scope")).toBe("true");
    expect(popover.querySelectorAll("button").length).toBeLessThanOrEqual(6);

    fireEvent.keyDown(popover, { key: "Escape" });
    expect(screen.queryByTestId("bg3d-mobile-viewport-more-popover")).toBeNull();
    expect(document.activeElement).toBe(moreBtn);
  });

  it("navigates SceneAssistant character/lift3d links through SPA React Router Link cleanly", () => {
    function RouteReadout() {
      const loc = useLocation();
      return <output data-testid="assistant-route">{loc.pathname}</output>;
    }
    const h = {
      primitives: [],
      customModels: [],
      selectedIds: new Set<string>(),
      applySceneTemplate: vi.fn(),
      addCustomModelToScene: vi.fn(),
      addPrimitive: vi.fn(),
      setLineArtPreview: vi.fn(),
      updateLtLineSettings: vi.fn(),
      updateLtToneSettings: vi.fn(),
      updateBackgroundSettings: vi.fn(),
      applyWebtoonAtmospherePreset: vi.fn(),
      applyCameraPreset: vi.fn(),
      focusSelectedEntity: vi.fn(),
      setTransformMode: vi.fn(),
      handleInsert: vi.fn(),
    } as never;

    render(
      <MemoryRouter initialEntries={["/studio/bg3d"]}>
        <RouteReadout />
        <Routes>
          <Route path="*" element={<StudioBg3dSceneAssistantWorkspace h={h} viewport={<div data-testid="mock-assistant-viewport" />} onOpenProfessional={vi.fn()} />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /인물·포즈/ }));
    fireEvent.click(screen.getByRole("link", { name: /새 캐릭터 만들기/ }));
    expect(screen.getByTestId("assistant-route").textContent).toBe("/studio/character");
  });

  it("attaches and disposes Mannequin WebGL context lost/restored listeners cleanly", () => {
    const canvas = document.createElement("canvas");
    const onLostState = vi.fn();
    const cancelFrame = vi.fn();
    const invalidate = vi.fn();
    const onContextLost = vi.fn();
    const onContextRestored = vi.fn();

    const dispose = attachStudioMannequinCanvasInputListeners(canvas, {
      pointerdown: vi.fn(),
      pointermove: vi.fn(),
      pointerup: vi.fn(),
      pointercancel: vi.fn(),
      lostpointercapture: vi.fn(),
      dblclick: vi.fn(),
      onContextLostStateChange: onLostState,
      cancelPendingFrame: cancelFrame,
      invalidate,
      onContextLost,
      onContextRestored,
    });

    const lostEv = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(lostEv);
    expect(lostEv.defaultPrevented).toBe(true);
    expect(onLostState).toHaveBeenCalledWith(true);
    expect(cancelFrame).toHaveBeenCalledOnce();
    expect(onContextLost).toHaveBeenCalledOnce();

    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(onLostState).toHaveBeenCalledWith(false);
    expect(invalidate).toHaveBeenCalledOnce();
    expect(onContextRestored).toHaveBeenCalledOnce();

    dispose();
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    expect(onContextLost).toHaveBeenCalledOnce();
  });

  it("keeps leaked internal tool tokens and #54e7fa out of primary HUD surfaces", () => {
    const { container } = render(
      <div>
        <StudioMannequinFramingHud
          fovDeg={35}
          quadView={false}
          onChangeFovDeg={vi.fn()}
          onCameraPreset={vi.fn()}
        />
        <StudioAsset3dInspectorWorkbench
          bodyValues={{
            heightScale: 1, headRatio: 7.5, shoulderWidth: 1, chestVolume: 1, waistWidth: 1,
            hipWidth: 1, armLength: 1, legLength: 1, muscleTone: 0.2,
          }}
          onChangeBodyValues={vi.fn()}
          onApplyPose={vi.fn()}
          onApplyToCanvas={vi.fn()}
        />
        <StudioAsset3dViewportHud
          state={createStudioAsset3dViewportHudState({})}
          onUpdateState={vi.fn()}
          onQuickAction={vi.fn()}
        />
        <StudioAsset3dCatalogExecutionPanel
          bodyValues={{
            heightScale: 1, headRatio: 7.5, shoulderWidth: 1, chestVolume: 1, waistWidth: 1,
            hipWidth: 1, armLength: 1, legLength: 1, muscleTone: 0.2,
          }}
          onApplyBodyValues={vi.fn()}
          onApplyPresetPose={vi.fn()}
        />
      </div>,
    );

    const html = container.innerHTML;
    expect(html).not.toContain("#54e7fa");
    expect(html).not.toContain("Blend-AI");
    const cloned = container.cloneNode(true) as HTMLElement;
    for (const d of cloned.querySelectorAll("details")) d.remove();
    expect(cloned.textContent ?? "").not.toContain("cd1e75d3");
    expect(html).not.toContain("(Normal)");
    expect(html).not.toContain("(TextureEdit)");
    expect(html).not.toContain("DCC 브리지");
    expect(STUDIO_3D_ACTION_LABELS.autoHideWalls).toBe("가림 벽 자동 숨김");
  });
});
