// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { createDefaultPreflightEpisode } from "./platform-publishing-specs";
import { StudioStripStitchAndProvenanceCard } from "./StudioStripStitchAndProvenanceCard";
import { buildStripStitchPackagePlan } from "./strip-stitch-provenance-planner";

afterEach(cleanup);

describe("멀티 폭 세로 스트립 스티처 · 800px/690px/720px 슬라이스 · C2PA 출처 점검", () => {
  it("800px 글로벌 웹툰 캔버스(1,280px 분할)와 무분할 세로 롱 PNG 마스터 패키지를 각각 계산한다", () => {
    const cuts = createDefaultPreflightEpisode(6);
    const sliced800 = buildStripStitchPackagePlan({
      presetId: "global-canvas-800",
      cuts,
      rerollQueuedCutIds: ["cut-002"],
      provenanceChecklist: {
        humanAuthoredDirectionVerified: true,
        preserveC2paAndWatermarkOnExport: true,
        platformAiPolicyReviewed: true,
      },
    });
    const longMaster = buildStripStitchPackagePlan({
      presetId: "continuous-long-png",
      cuts,
      provenanceChecklist: {
        humanAuthoredDirectionVerified: true,
        preserveC2paAndWatermarkOnExport: false,
        platformAiPolicyReviewed: true,
      },
    });

    expect(sliced800.preset.targetWidthPx).toBe(800);
    expect(sliced800.totalOutputFiles).toBeGreaterThan(1);
    expect(sliced800.rerollQueuedCutIds).toEqual(["cut-002"]);
    expect(sliced800.provenanceReady).toBe(true);

    expect(longMaster.totalOutputFiles).toBe(1);
    expect(longMaster.slicePlan).toBeNull();
    expect(longMaster.provenanceReady).toBe(false);
    expect(longMaster.provenanceMissingReasonsKo).toHaveLength(1);
  });

  it("UI 카드에서 폭 프리셋 전환, 단일 컷 및 일괄 리롤 예약이 정상 동작한다", () => {
    const cuts = createDefaultPreflightEpisode(6);
    render(<StudioStripStitchAndProvenanceCard cuts={cuts} />);

    expect(screen.getByTestId("ppf-stitch-width").textContent).toBe("800px");
    fireEvent.click(screen.getByTestId("ppf-stitch-preset-page-hybrid-720"));
    expect(screen.getByTestId("ppf-stitch-width").textContent).toBe("720px");

    fireEvent.click(screen.getByTestId("ppf-reroll-cut-1"));
    expect(screen.getByTestId("ppf-stitch-reroll-count").textContent).toBe("1컷");

    fireEvent.click(screen.getByTestId("ppf-reroll-whole-episode-btn"));
    expect(screen.getByTestId("ppf-stitch-reroll-count").textContent).toBe("6컷");
  });
});
