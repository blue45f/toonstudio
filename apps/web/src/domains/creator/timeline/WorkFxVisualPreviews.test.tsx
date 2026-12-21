// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BranchingGraphVisualMap } from "../branching-cuttoon/BranchingGraphVisualMap";
import { createSampleBranchingGraph } from "../branching-cuttoon/branching-cuttoon-sample";
import { validateBranchingCuttoon } from "../branching-cuttoon/model";
import { CharacterCameraOrbitCompass } from "../character-conversion/CharacterConversionVisuals";
import { Lift3dCrossSectionGauge, Lift3dSubjectGeometryGlyph } from "../lift3d/StudioLift3dVisualDiagrams";
import { MotionVoiceAuditionButton } from "../motion-webtoon/MotionWebtoonVoiceAudition";
import { SpatialAutoAudioPulseBar, SpatialCurvaturePreviewSvg } from "../spatial-reader/SpatialReaderVisualGlyphs";
import { WorkFxBgmAuditionBar, WorkFxMarkDelayTrack, WorkFxMotionVisualGlyph } from "./WorkFxVisualPreviews";

const bgmPlayMock = vi.hoisted(() => vi.fn());
const bgmPauseMock = vi.hoisted(() => vi.fn());
const bgmDisposeMock = vi.hoisted(() => vi.fn());

vi.mock("../workspace/bgm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../workspace/bgm")>();
  return {
    ...actual,
    createBgmPlayer: () => ({
      play: bgmPlayMock,
      pause: bgmPauseMock,
      setVolume: vi.fn(),
      dispose: bgmDisposeMock,
    }),
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Wave 2 visual & audio-visual previews", () => {
  it("toggles BGM procedural preview playback and renders proportional sequence mark pins", () => {
    render(
      <>
        <WorkFxBgmAuditionBar bgmMood="calm" bgmUrl="" volume={0.65} />
        <WorkFxMotionVisualGlyph reveal="fade-up" ambient="rain" />
        <WorkFxMarkDelayTrack
          marks={[
            { anim: "focus", x: 0.3, y: 0.25, w: 0.2, h: 0.2, delayMs: 500 },
            { anim: "flash", x: 0.6, y: 0.7, w: 0.2, h: 0.2, delayMs: 2500 },
          ]}
        />
      </>,
    );

    const previewBtn = screen.getByRole("button", { name: "배경음악 미리 듣기" });
    expect(previewBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(previewBtn);
    expect(bgmPlayMock).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "배경음악 미리 듣기 정지" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "배경음악 미리 듣기 정지" }));
    expect(bgmPauseMock).toHaveBeenCalledOnce();

    const delayTrack = screen.getByTestId("work-fx-mark-delay-track");
    expect(delayTrack.textContent).toContain("0.0s");
    expect(delayTrack.textContent).toContain("10.0s");
  });

  it("renders interactive SVG DAG nodes for BranchingGraphVisualMap and selects nodes on click", () => {
    const graph = createSampleBranchingGraph((key) => key);
    const report = validateBranchingCuttoon(graph);
    const onSelectNode = vi.fn();

    render(
      <BranchingGraphVisualMap
        graph={graph}
        report={report}
        selectedNodeId={graph.startNodeId}
        onSelectNode={onSelectNode}
      />,
    );

    expect(screen.getByTestId("branching-graph-visual-map")).toBeTruthy();
    const targetNode = graph.nodes[1]!;
    fireEvent.click(screen.getByTestId(`branching-map-node-${targetNode.id}`));
    expect(onSelectNode).toHaveBeenCalledWith(targetNode.id, false);
  });

  it("renders 3D cross-section gauges, camera orbit compass, voice audition button, and spatial gaze HUD", () => {
    const onVoiceToggle = vi.fn();

    render(
      <>
        <Lift3dSubjectGeometryGlyph subject="character" />
        <Lift3dCrossSectionGauge mode="inflate" depthScale={0.5} frontRatio={0.65} layerBands={3} invertRelief={false} />
        <CharacterCameraOrbitCompass yaw={35} pitch={-15} fourViews />
        <MotionVoiceAuditionButton
          auditionKey="char-1"
          activeKey="char-1"
          text="안녕하세요"
          presetId="narrator"
          label="캐릭터 음성 미리 듣기"
          onToggle={onVoiceToggle}
        />
        <SpatialCurvaturePreviewSvg curvature="dome-120deg-cinema" gaze="all-panels" />
        <SpatialAutoAudioPulseBar panelIndex={1} panelCount={4} auto hasAudio isKo />
      </>,
    );

    expect(screen.getByTestId("lift3d-cross-section-gauge").textContent).toContain("앞 65% / 뒤 35%");
    const compass = screen.getByTestId("character-camera-orbit-compass");
    expect(compass.textContent).toContain("YAW 35°");
    expect(compass.textContent).toContain("PITCH -15°");
    expect(compass.textContent).toContain("4-VIEW");

    const voiceBtn = screen.getByRole("button", { name: "캐릭터 음성 미리 듣기" });
    expect(voiceBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(voiceBtn);
    expect(onVoiceToggle).toHaveBeenCalledWith("char-1", "안녕하세요", "narrator");

    expect(screen.getByTestId("spatial-curvature-preview-svg")).toBeTruthy();
    expect(screen.getByTestId("spatial-auto-audio-pulse-bar").textContent).toContain("2/4");
  });
});
