// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dAdvancedWorkbenchHub } from "./StudioBg3dAdvancedWorkbenchHub";
import { StudioBg3dDirectorLiveApplyBar } from "./StudioBg3dDirectorLiveApplyBar";
import { StudioBg3dStoryboardArchetypeBridgeBar } from "./StudioBg3dStoryboardArchetypeBridgeBar";
import {
  StudioBg3dProSuiteRuntimeContext,
  type StudioBg3dProSuiteRuntimeValue,
} from "./studio-bg3d-suite-runtime-context";
import { BG3D_SCENE_MEASUREMENT_PENDING_TAG } from "./studio-bg3d-5lens-choreography-bridge";
import {
  deconstructFreshIdeasThesis,
  ingestFreshIdeasSources,
} from "../editorial-remix/lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "../editorial-remix/lenses/orthogonal-lenses";
import { buildThreeCutStoryboardSeedPacket } from "../editorial-remix/storyboard/cut-seed-packet";

function createMockProSuiteRuntime(
  overrides: Partial<StudioBg3dProSuiteRuntimeValue> = {},
): StudioBg3dProSuiteRuntimeValue {
  return {
    disabled: false,
    baseCamera: {
      position: [0, 1.6, 5.0],
      target: [0, 1.35, 0],
      fovDegrees: 42,
      up: [0, 1, 0],
    },
    productionShots: [],
    sceneSummary: {
      nodeCount: 38,
      visibleNodeCount: 36,
      lockedNodeCount: 0,
      primitiveNodeCount: 32,
      modelNodeCount: 6,
      attachmentCount: 4,
      selectedNodeCount: 1,
      posedModelCount: 1,
      animatedModelCount: 0,
      constrainedModelCount: 0,
      activeShotId: null,
      lineOutputEnabled: true,
      lineArtPreview: false,
      toneMode: "cel",
      transparentBackground: false,
    },
    sixPassLt: {
      version: 1,
      shadowOpacity: 0.45,
      depthFogOpacity: 0.2,
      fogNearMeters: 5,
      fogFarMeters: 24,
      fogTintHex: "#ffffff",
    },
    onApplyCameraView: vi.fn(),
    onComposeLens: vi.fn(() => null),
    onSetLineArtPreview: vi.fn(),
    onSetSixPassLt: vi.fn(() => true),
    onCaptureCurrentShot: vi.fn(),
    onApplyProductionShot: vi.fn(),
    onMoveProductionShot: vi.fn(),
    onRemoveProductionShot: vi.fn(),
    onUseCurrentFrameAsAiReference: undefined,
    aiReferenceBusy: false,
    aiReferenceDisabled: true,
    ...overrides,
  };
}

describe("StudioBg3dDirectorLiveApplyBar & Hub proSuiteRuntime wiring", () => {
  afterEach(() => {
    cleanup();
  });

  it("disables apply cleanly and shows honest pending GLB audit when no live host is mounted", () => {
    render(
      <StudioBg3dDirectorLiveApplyBar
        lensId="contrarian-take"
        archetypeId="action-impact"
      />,
    );

    expect(
      screen.getByTestId("bg3d-5lens-glb-budget-audit").textContent,
    ).toContain(BG3D_SCENE_MEASUREMENT_PENDING_TAG);
    expect(screen.getByTestId("bg3d-5lens-live-apply-btn")).toHaveProperty(
      "disabled",
      true,
    );
    expect(screen.getByTestId("bg3d-5lens-live-undo-btn")).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("applies camera, lens composition, line-art preview, and sixPassLt to live proSuiteRuntime and restores everything on 1-click Undo", () => {
    const runtime = createMockProSuiteRuntime();
    const onStatusChange = vi.fn();

    render(
      <StudioBg3dProSuiteRuntimeContext value={runtime}>
        <StudioBg3dDirectorLiveApplyBar
          lensId="contrarian-take"
          archetypeId="action-impact"
          cameraShotCode="LOW"
          onStatusChange={onStatusChange}
        />
      </StudioBg3dProSuiteRuntimeContext>,
    );

    expect(
      screen.getByTestId("bg3d-5lens-glb-budget-audit").textContent,
    ).toContain("desktop-hero@1 · mobile-hero@1 모두 통과");

    fireEvent.click(screen.getByTestId("bg3d-5lens-live-apply-btn"));
    expect(runtime.onApplyCameraView).toHaveBeenCalledWith(
      expect.objectContaining({
        fovDegrees: 67.4,
        lensShift: [0, 0.14],
      }),
    );
    expect(runtime.onComposeLens).toHaveBeenCalledWith(67.4, true);
    expect(runtime.onSetLineArtPreview).toHaveBeenCalledWith(true);
    expect(runtime.onSetSixPassLt).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 1,
        shadowOpacity: 0.72,
      }),
    );

    fireEvent.click(screen.getByTestId("bg3d-5lens-capture-shot-btn"));
    expect(runtime.onCaptureCurrentShot).toHaveBeenCalledTimes(1);

    const undoBtn = screen.getByTestId("bg3d-5lens-live-undo-btn");
    expect(undoBtn).toHaveProperty("disabled", false);
    fireEvent.click(undoBtn);

    expect(runtime.onApplyCameraView).toHaveBeenLastCalledWith(runtime.baseCamera);
    expect(runtime.onSetLineArtPreview).toHaveBeenLastCalledWith(false);
    expect(runtime.onSetSixPassLt).toHaveBeenLastCalledWith(runtime.sixPassLt);
    expect(onStatusChange).toHaveBeenCalledWith(
      expect.stringContaining("되돌렸어요"),
    );
  });

  it("threads proSuiteRuntime from StudioBg3dAdvancedWorkbenchHub through to BlenderFantasyWebtoonPanel live 5-Lens bar", () => {
    const runtime = createMockProSuiteRuntime();

    render(
      <StudioBg3dProSuiteRuntimeContext value={runtime}>
        <StudioBg3dAdvancedWorkbenchHub defaultTab="blender-fantasy-webtoon" />
      </StudioBg3dProSuiteRuntimeContext>,
    );

    const applyBtn = screen.getByTestId("bg3d-5lens-live-apply-btn");
    expect(applyBtn).toHaveProperty("disabled", false);
    fireEvent.click(applyBtn);

    expect(runtime.onApplyCameraView).toHaveBeenCalledTimes(1);
    expect(runtime.onSetLineArtPreview).toHaveBeenCalledWith(true);
    expect(runtime.onSetSixPassLt).toHaveBeenCalledTimes(1);
  });

  it("syncs live camera, lens composition, line-art, and sixPassLt from StudioBg3dStoryboardArchetypeBridgeBar when proSuiteRuntime is connected", () => {
    const runtime = createMockProSuiteRuntime();
    const onSelectArchetypeId = vi.fn();
    const onApplyArchetypePreset = vi.fn();
    const bundle = ingestFreshIdeasSources([
      {
        id: "bg3d-bridge-src",
        title: "심연 대성채 클라이맥스",
        kind: "article",
        content:
          "기존 3D 배경은 인물과 광각이 어긋난다. 하지만 첫 컷에서 로우앵글과 클로즈업을 맞추면 몰입이 살아난다.",
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle), {
      preferredLensId: "contrarian-take",
    });
    const packet = buildThreeCutStoryboardSeedPacket({
      lens: lenses[0]!,
      sourceTitle: "심연 대성채 클라이맥스",
      cutCountOption: 3,
    });

    render(
      <StudioBg3dProSuiteRuntimeContext value={runtime}>
        <StudioBg3dStoryboardArchetypeBridgeBar
          packet={packet}
          lockMode="unlocked"
          onSelectArchetypeId={onSelectArchetypeId}
          onApplyArchetypePreset={onApplyArchetypePreset}
        />
      </StudioBg3dProSuiteRuntimeContext>,
    );

    fireEvent.click(screen.getByTestId("bg3d-apply-packet-archetype-btn"));
    expect(onSelectArchetypeId).toHaveBeenCalledTimes(1);
    expect(onApplyArchetypePreset).toHaveBeenCalledTimes(1);
    expect(runtime.onApplyCameraView).toHaveBeenCalledTimes(1);
    expect(runtime.onComposeLens).toHaveBeenCalledTimes(1);
    expect(runtime.onSetLineArtPreview).toHaveBeenCalledWith(true);
    expect(runtime.onSetSixPassLt).toHaveBeenCalledTimes(1);
  });
});
