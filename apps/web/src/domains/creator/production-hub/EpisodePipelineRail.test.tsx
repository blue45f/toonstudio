// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { createProductionProjectAggregate, type ProductionProjectAggregate } from "@toonstudio/contracts/production";

import { EpisodePipelineRail } from "./EpisodePipelineRail";

const AT = "2026-12-16T00:00:00.000Z";

afterEach(() => cleanup());

function fixture(state: string | null): ProductionProjectAggregate {
  const base = createProductionProjectAggregate({
    projectId: "rail-project",
    workId: "rail-work",
    title: "레일 검증",
    collaborationModel: "studio-production",
    ownerPartyId: "party-owner",
    ownerUserId: "owner-user",
    ownerDisplayName: "담당자",
    at: AT,
  });
  if (!state) return base;
  return {
    ...base,
    episodes: [{
      id: "episode-collaboration-one",
      projectId: "rail-project",
      episodeId: "episode-one",
      revision: 1,
      state: state as ProductionProjectAggregate["episodes"][number]["state"],
      narrativeRevisionRef: null,
      visualRevisionRef: null,
      integratedRevisionRef: null,
      activeHandoffId: null,
      openBlockerCount: 0,
      storyLockApproved: true,
      thumbnailLockApproved: false,
      jointProofApproved: false,
      creditPreflightPassed: false,
      publicationPreflightPassed: false,
      updatedAt: AT,
    }],
  };
}

function renderRail(aggregate: ProductionProjectAggregate) {
  return render(
    <MemoryRouter>
      <EpisodePipelineRail aggregate={aggregate} />
    </MemoryRouter>,
  );
}

describe("EpisodePipelineRail", () => {
  it("7단계를 한 줄로 그리고 지금 단계와 다음 행동을 한 번의 탭으로 잇는다", () => {
    renderRail(fixture("thumbnailing"));
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /제작 흐름, 완료 \d+\/7단계/u }));
    const stages = screen.getAllByRole("link");
    // 단계 링크 7개 + 다음 행동 버튼 1개
    expect(stages.length).toBeGreaterThanOrEqual(8);
    const current = stages.find((link) => link.getAttribute("aria-current") === "step");
    expect(current?.textContent).toContain("콘티");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toMatch(/완료 \d+\/7단계/u);
  });

  it("근거가 없으면 상태를 지어내지 않고 확인 불가로만 보인다", () => {
    renderRail(fixture(null));
    fireEvent.click(screen.getByRole("button", { name: /제작 흐름, 확인 불가/u }));
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getAllByRole("link", { name: /확인 불가/u }).length).toBe(7);
  });
});
