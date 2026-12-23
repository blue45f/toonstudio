// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AnchorTurnaroundRadarSvg } from "../anchor-consistency/ui/AnchorIdentityVisualRadar";
import { BrushKernelLiveOscilloscopeSvg, BrushNibAcousticAuditionBar } from "../brush/stroke-sandbox/BrushLabTactileAcoustics";
import { PdfTrimBleedPreviewSvg } from "../pdf-workbench/PdfBleedVisualDiagram";
import { PromoHookVisualDiagram, PromoSoundtrackQuickAudition } from "../promo/PromoVisualAudioHud";
import {
  StoryDraftVisualMeter,
  StoryDraftVoiceAuditionButton,
  StoryToolEmptyVisualPipeline,
} from "./StoryToolAudioVisualBar";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StoryToolAudioVisualBar & studio visual/audio-visual HUDs", () => {
  it("computes dialogue vs direction density and toggles table-read voice rehearsal", () => {
    render(
      <>
        <StoryToolEmptyVisualPipeline isKo />
        <StoryDraftVisualMeter
          text={"Panel 1\n민수: 안녕, 오랜만이야.\n하린: 기다리고 있었어.\n빗소리가 조용히 역사를 채운다."}
          limit={12000}
          isKo
        />
        <StoryDraftVoiceAuditionButton
          text="민수: 안녕, 오랜만이야."
          language="ko"
          disabled={false}
          isKo
        />
      </>,
    );

    expect(screen.getByTestId("story-tool-empty-visual-pipeline")).toBeTruthy();
    const meter = screen.getByTestId("story-draft-visual-meter");
    expect(meter.textContent).toContain("대사 67%");
    expect(meter.textContent).toContain("컷·장면 1");

    const voiceBtn = screen.getByTestId("story-draft-voice-audition-btn");
    expect(voiceBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(voiceBtn);
    expect(voiceBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("renders Brush oscilloscope + nib acoustics, Promo hook diagram + synth BGM audition", () => {
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:promo-wav");
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    render(
      <>
        <BrushKernelLiveOscilloscopeSvg kernelMode="rebelle-wet-pigment" stylusCurve="scurve-soft-ink" isKo={false} />
        <BrushNibAcousticAuditionBar recipeId="csp-real-gpen-aa" isKo={false} />
        <PromoHookVisualDiagram
          ratio="9:16"
          seconds={10}
          panelCount={3}
          maxPanels={6}
          hookArchetype="cliffhanger-0to3s"
          isKo
        />
        <PromoSoundtrackQuickAudition disabled={false} isKo />
      </>,
    );

    const osc = screen.getByTestId("brush-kernel-live-oscilloscope");
    expect(osc.textContent).toContain("Wet Bleed");
    expect(osc.textContent).not.toMatch(/[가-힣]/u);

    const nibBtn = screen.getByTestId("brush-lab-acoustic-preview-btn");
    expect(nibBtn.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.click(nibBtn);
    expect(nibBtn.getAttribute("aria-pressed")).toBe("true");

    expect(screen.getByTestId("promo-hook-visual-diagram").textContent).toContain("10s");
    const ambientPreview = screen.getByRole("button", { name: "앰비언트 미리듣기" });
    fireEvent.click(ambientPreview);
    expect(createUrlSpy).toHaveBeenCalledOnce();

    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });

  it("renders Anchor radar and PDF bleed blueprint with zero Hangul in en", () => {
    render(
      <>
        <AnchorTurnaroundRadarSvg
          anglePreset="front-side-back-4view"
          driftGuard="cosine-094-strict"
          frameCount={2}
          shotCount={3}
          isKo={false}
        />
        <PdfTrimBleedPreviewSvg
          trimSpec="a5-tankobon-spread"
          inkProfile="cmyk-japan-color-300pct"
          pageCount={16}
          isKo={false}
        />
      </>,
    );

    // 고리는 실제로 넣은 각도만 센다: 네 방향 가운데 두 장.
    expect(screen.getByTestId("anchor-turnaround-radar").textContent).toContain("2/4");
    expect(screen.getByTestId("anchor-turnaround-radar").textContent).not.toContain("0.962");
    expect(screen.getByTestId("anchor-turnaround-radar").textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("pdf-trim-bleed-preview").textContent).toContain("A5 Spread");
    expect(screen.getByTestId("pdf-trim-bleed-preview").textContent).not.toMatch(/[가-힣]/u);
  });
});
