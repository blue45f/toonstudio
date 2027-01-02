// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { STUDIO_PENDING_SCRIPT_SEED_KEY } from "../lettering/studio-pending-script-seed";
import { buildEpisodeAudioAutomationCurve } from "../motion-webtoon/motion-webtoon-ducking-envelope";
import { StudioStoryToWebtoonStartupWorkbench } from "./StudioStoryToWebtoonStartupWorkbench";

describe("StudioStoryToWebtoonStartupWorkbench deep pipeline presets", () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
  });

  it("wires all 6 pipeline preset controls into cut breakdown, canvas seed, motion seed, and storyboard launch", () => {
    const onInsertCanvasCuts = vi.fn();
    const onOpenMotionWebtoon = vi.fn();
    const onSelectWorkspacePreset = vi.fn();

    render(
      <StudioStoryToWebtoonStartupWorkbench
        locale="ko"
        onInsertCanvasCuts={onInsertCanvasCuts}
        onOpenMotionWebtoon={onOpenMotionWebtoon}
        onSelectWorkspacePreset={onSelectWorkspacePreset}
      />,
    );

    // Cycle all 6 deep pipeline presets away from their defaults
    fireEvent.click(screen.getByTestId("story-to-webtoon-lens-toggle")); // 35mm -> 18mm-6pass
    fireEvent.click(screen.getByTestId("story-to-webtoon-lens-toggle")); // 18mm -> 85mm-rim
    fireEvent.click(screen.getByTestId("story-to-webtoon-dubbing-toggle")); // lufs14 -> audio2face-60fps
    fireEvent.click(screen.getByTestId("story-to-webtoon-print-toggle")); // webtoon-800 -> jump-b4-600dpi
    fireEvent.click(screen.getByTestId("story-to-webtoon-glossary-toggle")); // locked true -> false
    fireEvent.click(screen.getByTestId("story-to-webtoon-mocap-toggle")); // cascadeur -> plask-webcam-60fps
    fireEvent.click(screen.getByTestId("story-to-webtoon-escrow-toggle")); // kitsu -> shotgrid-p4-lock

    const cut1Text = screen.getByTestId("story-to-webtoon-cut-1").textContent ?? "";
    expect(cut1Text).toContain("CUT 01 · 4:5");
    expect(cut1Text).toContain("85mm 림라이트");
    expect(cut1Text).toContain("Plask 60fps IK");
    expect(cut1Text).toContain("FLEX");
    expect(cut1Text).toContain("4.0s");

    const summary = screen.getByTestId("story-to-webtoon-pipeline-summary").textContent ?? "";
    expect(summary).toContain("85mm 림라이트");
    expect(summary).toContain("Audio2Face 60fps 립싱크");
    expect(summary).toContain("B4 600DPI");
    expect(summary).toContain("자유 번역");
    expect(summary).toContain("Plask 60fps IK");
    expect(summary).toContain("ShotGrid+P4");

    fireEvent.click(screen.getByTestId("story-to-webtoon-insert-canvas-cuts"));
    expect(onInsertCanvasCuts).toHaveBeenCalledTimes(1);
    const canvasSeed = onInsertCanvasCuts.mock.calls[0]?.[0];
    expect(canvasSeed).toMatchObject({
      autoLightingAtmosphere: true,
      autoPanelSlantGutter: false,
    });
    expect(canvasSeed.sourceLabelKo).toContain("jump-b4-600dpi/85mm-rim");
    expect(canvasSeed.scriptText).toContain("Plask 60fps IK");

    fireEvent.click(screen.getByTestId("story-to-webtoon-open-motion-webtoon"));
    expect(onOpenMotionWebtoon).toHaveBeenCalledTimes(1);
    const motionSeed = onOpenMotionWebtoon.mock.calls[0]?.[0];
    expect(motionSeed.lensIndexTag).toBe("85MM-RIM·JUMP-B4-600DPI");
    expect(motionSeed.lensAngleKo).toContain("ShotGrid+P4");
    expect(motionSeed.episode.bgmAutoDucking).toBe(false);
    const duckCurve = buildEpisodeAudioAutomationCurve(motionSeed.episode);
    expect(duckCurve.every((k) => k.gain === 1 && k.activeDuckingDb === 0)).toBe(true);

    fireEvent.click(screen.getByTestId("story-to-webtoon-apply-canvas"));
    expect(onSelectWorkspacePreset).toHaveBeenCalledWith("storyboard");
    const persisted = window.sessionStorage.getItem(STUDIO_PENDING_SCRIPT_SEED_KEY);
    expect(persisted).toContain("jump-b4-600dpi/85mm-rim");
    expect(JSON.parse(persisted ?? "{}")).toMatchObject({
      autoLightingAtmosphere: true,
      autoPanelSlantGutter: false,
    });
  });

  it.each([["ko", "모아레 미측정"], ["en", "Moire not measured"]] as const)("실제 측정 없이 모아레 성공값을 표시하지 않는다 (%s)", (locale, label) => {
    const { container } = render(<StudioStoryToWebtoonStartupWorkbench locale={locale} />);
    const summary = screen.getByTestId("story-to-webtoon-pipeline-summary");
    expect(summary.textContent).toContain(label);
    fireEvent.click(screen.getByTestId("story-to-webtoon-print-toggle"));
    expect(summary.textContent).toContain(label);
    expect(container.textContent).not.toMatch(/(?:모아레|Moire)\s*0%/iu);
  });

  it("keeps English pipeline summary free of Korean characters", () => {
    const { container } = render(<StudioStoryToWebtoonStartupWorkbench locale="en" />);
    expect(screen.getByTestId("story-to-webtoon-pipeline-summary").textContent).toContain("Webtoon 800px");
    expect(container.textContent).not.toMatch(/[가-힣]/u);
  });
});
