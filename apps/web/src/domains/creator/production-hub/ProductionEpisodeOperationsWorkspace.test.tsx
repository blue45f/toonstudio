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
          executeStrict={execute}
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

describe("ProductionEpisodeOperationsWorkspace cadence save acknowledgement", () => {
  it("uses the strict mutation path and preserves the starting episode on rejection", async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const executeStrict = vi.fn().mockRejectedValue(new Error("실제 저장 실패"));
    render(
      <MemoryRouter>
        <ProductionEpisodeOperationsWorkspace
          aggregate={createProductionDemoProject()}
          execute={execute}
          executeStrict={executeStrict}
          canEdit
          roleLens="producer"
          viewerAssignmentIds={[]}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "회차 추가" }));
    fireEvent.click(screen.getByRole("tab", { name: "요일 일괄 생성" }));
    const start = screen.getByLabelText("시작 화수") as HTMLInputElement;
    const original = start.value;
    const submit = screen.getByRole("button", { name: /^[1-9][0-9]*개 회차 일괄 생성$/u });
    fireEvent.click(submit);
    await waitFor(() => expect(executeStrict).toHaveBeenCalledOnce());
    expect(executeStrict.mock.calls[0]?.[0]).toMatchObject({
      type: "batch-upsert-episode-operations",
    });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("실제 저장 실패"));
    expect(start.value).toBe(original);
    expect(execute).not.toHaveBeenCalled();
  });
});
