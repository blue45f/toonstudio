// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { StoryworldProject } from "../studio-storyworld-causality";
import { parseEpisodeSourcesFromText } from "./reverse-episode-parser";
import { analyzeReverseWorldview } from "./reverse-style-dna-extractor";
import { StudioReverseContinuityGuardPanel } from "./StudioReverseContinuityGuardPanel";

const EPISODE_TEXT = `
1화: 출발
서진: "오늘 꼭 살아 돌아오자."
유나: "알겠어요, 선배."

2화: 최후
유나: "서진 선배가 사망했다."
`.trim();

function makeProject(): StoryworldProject {
  return {
    id: "sw-test",
    title: "사망 회귀 점검",
    characters: [
      { id: "c-seojin", name: "서진" },
      { id: "c-yuna", name: "유나" },
    ],
    scenes: [
      {
        id: "scene-1",
        order: 0,
        episodeNumber: 1,
        title: "출발",
        locationId: "옥상",
        description: '서진: "오늘 꼭 살아 돌아오자."',
        participantIds: ["c-seojin", "c-yuna"],
        disabled: false,
      },
      {
        id: "scene-2",
        order: 1,
        episodeNumber: 2,
        title: "최후",
        locationId: "폐공장",
        description: '유나: "서진 선배가 사망했다."',
        participantIds: ["c-yuna"],
        disabled: false,
      },
    ],
    setupContracts: [],
    motifs: [],
  } as unknown as StoryworldProject;
}

afterEach(() => {
  cleanup();
});

describe("StudioReverseContinuityGuardPanel", () => {
  it("기본 다음 회차(3화)와 일치하는 스토리월드 장면이 없을 때 1화 대사를 대신 평가하지 않는다", () => {
    const report = analyzeReverseWorldview(parseEpisodeSourcesFromText(EPISODE_TEXT, "사망 회귀 점검"), {
      projectTitle: "사망 회귀 점검",
    });

    render(<StudioReverseContinuityGuardPanel project={makeProject()} report={report} />);
    fireEvent.click(screen.getByRole("button", { name: /활성 스토리월드 장면 점검/u }));

    const panel = screen.getByTestId("reverse-continuity-guard-panel");
    expect(panel.textContent).toContain("3화와 일치하는 스토리월드 장면이 없어요");
    expect(panel.textContent).toContain("보유 회차: 1, 2화");
    expect(panel.textContent).not.toContain("사망");

    const episodeInput = screen.getByLabelText("점검 대상 회차") as HTMLInputElement;
    fireEvent.change(episodeInput, { target: { value: "2" } });
    expect(panel.textContent).toContain("현재 스토리월드 2화 활성 장면 1개를");
  });
});
