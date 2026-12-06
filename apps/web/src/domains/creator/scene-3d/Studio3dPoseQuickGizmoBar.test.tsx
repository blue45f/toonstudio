// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Studio3dPoseQuickGizmoBar } from "./Studio3dPoseQuickGizmoBar";
import { DEFAULT_ANATOMICAL_PIN_STATE } from "./studio-3d-tactile-pose-controls";

describe("Studio3dPoseQuickGizmoBar", () => {
  it("renders 8 core 44px controls upfront, hides zero-Hangul violations in EN mode, and dispatches gizmo/pin/mirror/hand/AI callbacks", async () => {
    const onChangeGizmoMode = vi.fn();
    const onTogglePin = vi.fn();
    const onToggleFeetPin = vi.fn();
    const onSelectBodyRegion = vi.fn();
    const onMirrorPose = vi.fn();
    const onCopySideMirrored = vi.fn();
    const onToggleMultiHandSync = vi.fn();
    const onApplyHandGrip = vi.fn();
    const onApplyCameraLens = vi.fn();
    const onApplyExpression = vi.fn();
    const onApplyBodyPreset = vi.fn();
    const onApplyAiRecommendation = vi.fn();

    const { rerender } = render(
      <Studio3dPoseQuickGizmoBar
        isKo={true}
        gizmoMode="rotate"
        onChangeGizmoMode={onChangeGizmoMode}
        pins={DEFAULT_ANATOMICAL_PIN_STATE}
        onTogglePin={onTogglePin}
        onToggleFeetPin={onToggleFeetPin}
        activeRegion="head"
        onSelectBodyRegion={onSelectBodyRegion}
        onMirrorPose={onMirrorPose}
        onCopySideMirrored={onCopySideMirrored}
        activeHandGrip="open-hand"
        multiHandSync={true}
        onToggleMultiHandSync={onToggleMultiHandSync}
        onApplyHandGrip={onApplyHandGrip}
        activeCameraLens="low-18mm"
        onApplyCameraLens={onApplyCameraLens}
        activeExpression="calm"
        onApplyExpression={onApplyExpression}
        activeBodyPreset="neutral"
        onApplyBodyPreset={onApplyBodyPreset}
        onApplyAiRecommendation={onApplyAiRecommendation}
      />,
    );

    const toolbar = screen.getByRole("toolbar");
    expect(toolbar.querySelectorAll("button, select").length).toBe(8);

    fireEvent.click(screen.getByTestId("quick-gizmo-mode-screen-drag-ik"));
    expect(onChangeGizmoMode).toHaveBeenCalledWith("screen-drag-ik");

    fireEvent.click(screen.getByTestId("quick-mirror-lr-btn"));
    expect(onMirrorPose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("quick-mirror-copy-lr-btn"));
    expect(onCopySideMirrored).toHaveBeenCalledWith("left-to-right");

    fireEvent.click(screen.getByText(/핀 고정/u));
    fireEvent.click(screen.getByTestId("quick-hand-grip-sword-hilt"));
    expect(onApplyHandGrip).toHaveBeenCalledWith("sword-hilt");

    fireEvent.click(screen.getByText(/렌즈 프리셋/u));
    fireEvent.change(screen.getByTestId("quick-ai-scene-input"), { target: { value: "검을 빼 들고 적과 대치" } });
    fireEvent.click(screen.getByTestId("quick-ai-recommend-btn"));
    await waitFor(() => expect(screen.getByTestId("quick-ai-apply-btn")).toBeTruthy());
    fireEvent.click(screen.getByTestId("quick-ai-apply-btn"));
    expect(onApplyAiRecommendation).toHaveBeenCalledWith(expect.objectContaining({ handGripId: "sword-hilt", cameraLensId: "low-18mm" }));

    rerender(
      <Studio3dPoseQuickGizmoBar
        isKo={false}
        gizmoMode="rotate"
        onChangeGizmoMode={onChangeGizmoMode}
        pins={DEFAULT_ANATOMICAL_PIN_STATE}
        onTogglePin={onTogglePin}
        onToggleFeetPin={onToggleFeetPin}
        activeRegion="head"
        onSelectBodyRegion={onSelectBodyRegion}
        onMirrorPose={onMirrorPose}
        onCopySideMirrored={onCopySideMirrored}
        activeHandGrip="open-hand"
        multiHandSync={true}
        onToggleMultiHandSync={onToggleMultiHandSync}
        onApplyHandGrip={onApplyHandGrip}
        activeCameraLens="low-18mm"
        onApplyCameraLens={onApplyCameraLens}
        activeExpression="calm"
        onApplyExpression={onApplyExpression}
        activeBodyPreset="neutral"
        onApplyBodyPreset={onApplyBodyPreset}
        onApplyAiRecommendation={onApplyAiRecommendation}
      />,
    );
    expect(screen.getByTestId("studio-3d-pose-quick-gizmo-bar").textContent ?? "").not.toMatch(/[가-힣]/u);
  });
});
