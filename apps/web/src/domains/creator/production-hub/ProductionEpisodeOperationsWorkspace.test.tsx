// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createProductionDemoProject } from "./production-demo";
import { ProductionEpisodeOperationsWorkspace } from "./ProductionEpisodeOperationsWorkspace";

afterEach(() => cleanup());

describe("ProductionEpisodeOperationsWorkspace next episode deadline suggestion", () => {
  it("preserves overview.cadenceDays across consecutive submissions even when seasonPlans omit releaseCadenceDays", async () => {
    const base = createProductionDemoProject();
    // 시즌 계획의 releaseCadenceDays가 없더라도 기존 회차 간격(14일)에서 도출한 overview.cadenceDays를 유지한다.
    const episodes = base.episodes.map((episode, index) => ({
      ...episode,
      plannedReleaseAt: new Date(Date.parse("2026-10-01T09:00:00.000Z") + index * 14 * 86_400_000).toISOString(),
    }));
    const aggregate = {
      ...base,
      seasonPlans: base.seasonPlans.map((plan) => ({
        ...plan,
        releaseCadenceDays: null,
      })),
      episodes,
    };
    const execute = vi.fn().mockResolvedValue(undefined);

    render(
      <MemoryRouter>
        <ProductionEpisodeOperationsWorkspace
          aggregate={aggregate}
          execute={execute}
          canEdit
          roleLens="producer"
          viewerAssignmentIds={[]}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "회차 추가" }));
    const deadlineInput = screen.getByLabelText("새 회차 게시 마감") as HTMLInputElement;
    const firstValue = deadlineInput.value;
    expect(firstValue).not.toBe("");

    fireEvent.click(screen.getByRole("button", { name: /화 생성$/u }));
    await waitFor(() => expect(execute).toHaveBeenCalledOnce());

    const nextDeltaDays = Math.round(
      (Date.parse(deadlineInput.value) - Date.parse(firstValue)) / 86_400_000,
    );
    expect(nextDeltaDays).toBe(14);
  });
});
