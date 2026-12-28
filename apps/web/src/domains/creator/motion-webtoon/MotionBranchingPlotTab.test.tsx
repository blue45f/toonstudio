// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { copyText } from "@/shared/lib/copy-text";

import { MotionBranchingPlotTab } from "./MotionBranchingPlotTab";
import {
  createDefaultBranchingPlot,
  validateBranchingPlotGraph,
} from "./motion-interactive-director";
import {
  defaultCutBgmCue,
  defaultCutDirection,
  type MotionEpisode,
} from "./motion-webtoon-model";

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

function makeEpisode(): MotionEpisode {
  return {
    id: "ep-branch-tab-test",
    titleKo: "갈림길 테스트",
    titleEn: "Crossroads Test",
    characters: [{ id: "char-1", nameKo: "서준", nameEn: "Seojun", presetId: "narrator" }],
    cuts: [
      {
        id: "cut-1",
        imageUrl: "/sample-1.webp",
        altKo: "옥상",
        altEn: "Rooftop",
        direction: { ...defaultCutDirection(), durationSeconds: 5 },
        transitionIn: "fade",
        bgm: { ...defaultCutBgmCue(), sceneMood: "romance" },
        dialogues: [],
      },
    ],
  };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("MotionBranchingPlotTab", () => {
  it("리더 링크 복사 후 언마운트 시 예약된 타이머를 정리한다", async () => {
    const episode = makeEpisode();
    const graph = createDefaultBranchingPlot(episode);
    const validation = validateBranchingPlotGraph(graph);
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");

    const { unmount } = render(
      <MotionBranchingPlotTab
        isKo={true}
        episode={episode}
        branchingGraph={graph}
        dagValidation={validation}
        simPath={[graph.rootNodeId]}
        btnClass="min-h-11 px-3 text-xs"
        onUpdateGraph={vi.fn()}
        onResetGraph={vi.fn()}
        onSelectSimTarget={vi.fn()}
        onRestartSim={vi.fn()}
        onDownloadFile={vi.fn()}
      />,
    );

    const copyBtn = screen.getByTestId("branching-copy-reader-link");
    fireEvent.click(copyBtn);
    await waitFor(() => expect(copyText).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(copyBtn.textContent).toContain("리더 링크 복사됨"));

    const clearsBeforeUnmount = clearTimeoutSpy.mock.calls.length;
    unmount();
    expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(clearsBeforeUnmount);
  });
});
