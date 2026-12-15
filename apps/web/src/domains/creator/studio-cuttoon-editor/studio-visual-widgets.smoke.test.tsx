// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStyleDnaVisualDiagram } from "../auto-style-dna-pipeline/StudioStyleDnaVisualDiagram";
import { RebelleGravityCompassSvg, RebelleLightAnglePreviewSvg } from "../brush/StudioRebelleVisualWidgets";
import { StudioPuppetWarpMiniDiagram } from "../puppet-mesh-warp/StudioPuppetWarpMiniDiagram";
import { StudioExportLayoutVisualStrip } from "../export/StudioExportLayoutVisualStrip";
import { StudioProVisualPipelineWidget } from "../keymap-glossary/StudioProVisualPipelineWidget";
import { ProductionPortfolioVisualBar } from "../production-hub/ProductionPortfolioVisualBar";

afterEach(() => {
  cleanup();
});

describe("Studio inline visual diagram and widget smoke coverage", () => {
  it("renders Rebelle watercolor lighting and gravity compass visuals", () => {
    render(
      <div>
        <RebelleLightAnglePreviewSvg azimuthDeg={45} elevationDeg={30} />
        <RebelleGravityCompassSvg tiltXDeg={18} tiltYDeg={-12} />
      </div>,
    );

    expect(screen.getByTestId("rebelle-light-angle-preview-svg")).toBeTruthy();
    expect(screen.getByTestId("rebelle-gravity-compass-svg")).toBeTruthy();
  });

  it("renders Puppet Warp mini mesh diagram with moved and locked pin counts", () => {
    render(
      <StudioPuppetWarpMiniDiagram
        selectedLayerCount={2}
        pins={[
          { id: "p1", restX: 20, restY: 20, x: 45, y: 30, locked: false },
          { id: "p2", restX: 70, restY: 60, x: 70, y: 60, locked: true },
        ]}
      />,
    );

    const diagram = screen.getByTestId("puppet-warp-mini-diagram");
    expect(diagram.textContent).toContain("다중 2개 레이어 메쉬");
    expect(diagram.textContent).toContain("이동 핀 1개");
    expect(diagram.textContent).toContain("고정(앵커) 1개");
  });

  it("renders Export layout strip, Pro 7-stage pipeline, Style DNA diagram, and Production portfolio bar", () => {
    const onSelect = vi.fn();
    render(
      <div>
        <StudioExportLayoutVisualStrip exportFormat="png" exportPresetId="naver-webtoon" pageCount={6} />
        <StudioProVisualPipelineWidget activeSkinId="comic-paint-compat" activeRoleTitleKo="작화·선화 작가" />
        <StudioStyleDnaVisualDiagram
          version={3}
          driftScore01={0.12}
          toneScore01={0.91}
          edgeSharpness01={0.86}
          allRegionsCompliant={true}
        />
        <ProductionPortfolioVisualBar totalCount={10} attentionCount={2} filter="all" onSelect={onSelect} />
      </div>,
    );

    expect(screen.getByTestId("export-layout-visual-strip").textContent).toContain("6p / PNG");
    const proPipeline = screen.getByTestId("pro-onboarding-visual-pipeline");
    expect(proPipeline.textContent).toContain("작화·선화 작가");
    expect(proPipeline.textContent).toContain("식자");
    expect(screen.getByTestId("style-dna-visual-diagram").textContent).toContain("88%");
    const bar = screen.getByTestId("production-portfolio-visual-bar");
    expect(Array.from(bar.querySelectorAll("button strong"), (node) => node.textContent)).toEqual(["10", "2", "8"]);
    expect(bar.querySelector("button[data-health=all]")?.getAttribute("aria-pressed")).toBe("true");
    const risk = bar.querySelector("button[data-health=risk]");
    if (!risk) throw new Error("확인 필요 필터가 없습니다");
    fireEvent.click(risk);
    expect(onSelect).toHaveBeenCalledWith("risk");
  });
});
