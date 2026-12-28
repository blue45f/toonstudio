// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createProductionProjectAggregate } from "@toonstudio/contracts/production";

import { BatchEpisodeCadenceForm } from "./BatchEpisodeCadenceForm";
import type { ProductionClientCommand } from "./production-api";

afterEach(cleanup);

function makeAggregate() {
  const base = createProductionProjectAggregate({
    projectId: "proj-1",
    workId: "work-1",
    title: "연재 테스트",
    collaborationModel: "solo",
    ownerPartyId: "party-owner",
    ownerUserId: "user-1",
    ownerDisplayName: "작가",
    at: "2026-12-01T00:00:00.000Z",
  });
  return {
    ...base,
    episodes: [{
      id: "episode-collaboration-1",
      projectId: "proj-1",
      episodeId: "episode-1",
      revision: 1,
      state: "episode-planning" as const,
      narrativeRevisionRef: null,
      visualRevisionRef: null,
      integratedRevisionRef: null,
      activeHandoffId: null,
      openBlockerCount: 0,
      storyLockApproved: false,
      thumbnailLockApproved: false,
      jointProofApproved: false,
      creditPreflightPassed: false,
      publicationPreflightPassed: false,
      plannedReleaseAt: "2026-12-29T13:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    }],
  };
}

describe("BatchEpisodeCadenceForm", () => {
  it("미리 보기에서 기존 날짜를 건너뛰고 KST 22:00 기준으로 batch 명령을 제출한다", async () => {
    const execute = vi.fn(async (_cmd: ProductionClientCommand, _msg: string) => undefined);
    render(
      <BatchEpisodeCadenceForm
        aggregate={makeAggregate()}
        execute={execute}
        canEdit
        suggestedDate={new Date("2026-12-29T13:00:00.000Z")}
      />,
    );

    expect(screen.getByLabelText("공개 시각")).toHaveProperty("value", "22:00");
    expect(screen.getByText(/생성 3화 · 건너뜀 1화/)).toBeTruthy();
    expect(screen.getByText("건너뜀(같은 날짜)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "3개 회차 일괄 생성" }));
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));

    const [command] = execute.mock.calls[0]!;
    expect(command.type).toBe("batch-upsert-episode-operations");
    if (command.type !== "batch-upsert-episode-operations") return;
    expect(command.items).toHaveLength(3);
    expect(command.items[0]?.episodeId).toBe("episode-3");
    expect(command.items[0]?.episode?.plannedReleaseAt).toBe("2027-01-01T13:00:00.000Z");
    expect(command.items[0]?.tasks.every((task) => task.status === "draft")).toBe(true);
    await waitFor(() => {
      expect(screen.getByLabelText("시작 화수")).toHaveProperty("value", "6");
    });
  });

  it("요일을 모두 해제하면 경고를 보여 주고 제출을 막는다", () => {
    const execute = vi.fn(async () => undefined);
    render(
      <BatchEpisodeCadenceForm
        aggregate={makeAggregate()}
        execute={execute}
        canEdit
        suggestedDate={new Date("2026-12-29T13:00:00.000Z")}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "화" }));
    fireEvent.click(screen.getByRole("button", { name: "금" }));
    expect(screen.getByRole("alert").textContent).toContain("요일");
    expect(screen.getByRole("button", { name: "0개 회차 일괄 생성" })).toHaveProperty("disabled", true);
    expect(execute).not.toHaveBeenCalled();
  });

  it("저장 실패 시 오류를 표시하고 시작 화수와 입력값을 보존한다", async () => {
    const execute = vi.fn(async () => {
      throw new Error("네트워크 오류");
    });
    render(
      <BatchEpisodeCadenceForm
        aggregate={makeAggregate()}
        execute={execute}
        canEdit
        suggestedDate={new Date("2026-12-29T13:00:00.000Z")}
      />,
    );

    expect(screen.getByLabelText("시작 화수")).toHaveProperty("value", "2");
    fireEvent.change(screen.getByLabelText("제목 규칙"), { target: { value: "연재 {n}화" } });
    fireEvent.click(screen.getByRole("button", { name: "3개 회차 일괄 생성" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByLabelText("제목 규칙")).toHaveProperty("value", "연재 {n}화");
    expect(screen.getByLabelText("시작 화수")).toHaveProperty("value", "2");
  });

  it("execute가 false를 반환하면 시작 화수를 올리지 않는다", async () => {
    const execute = vi.fn(async () => false);
    render(
      <BatchEpisodeCadenceForm
        aggregate={makeAggregate()}
        execute={execute}
        canEdit
        suggestedDate={new Date("2026-12-29T13:00:00.000Z")}
      />,
    );

    expect(screen.getByLabelText("시작 화수")).toHaveProperty("value", "2");
    fireEvent.click(screen.getByRole("button", { name: "3개 회차 일괄 생성" }));
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "3개 회차 일괄 생성" })).toHaveProperty("disabled", false);
    });
    expect(screen.getByLabelText("시작 화수")).toHaveProperty("value", "2");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
