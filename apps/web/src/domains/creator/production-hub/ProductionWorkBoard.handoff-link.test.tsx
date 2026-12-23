// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { episodeScope } from "@toonstudio/contracts/production";

import { smallBoardFixture } from "./board/board-fixtures";
import { ProductionWorkBoard } from "./ProductionWorkBoard";
import { handoffTaskDetailHref, readProductionBoardTaskLink } from "./production-handoff-task-link-model";

const base = smallBoardFixture();
const sourceEpisode = base.episodes[0]!;
const taskEpisode = { ...sourceEpisode, id: "episode-target", episodeId: "episode-target" };
const linkTask = { ...base.tasks[0]!, scope: episodeScope(base.projectId, taskEpisode.episodeId) };
const aggregate = { ...base, episodes: [sourceEpisode, taskEpisode], tasks: [linkTask, ...base.tasks.slice(1)] };

afterEach(cleanup);

function CurrentSearch() {
  return <output data-testid="current-query">{useLocation().search}</output>;
}

it("keeps the command-palette task address a one-time opening", async () => {
  const params = new URLSearchParams({ openTask: linkTask.id, productionView: "board" });
  const href = `/production/projects/${aggregate.projectId}/production?${params}`;
  render(<MemoryRouter initialEntries={[href]}><ProductionWorkBoard aggregate={aggregate} canEdit canManage execute={vi.fn()} persistOrder={false} /><CurrentSearch /></MemoryRouter>);
  expect(await screen.findByRole("dialog", { name: linkTask.title })).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId("current-query").textContent).not.toContain("openTask"));
  expect(screen.queryByRole("link", { name: "인계 작업함으로 돌아가기" })).toBeNull();
});

it("keeps the linked task address until closing and returns to its original handoff episode", async () => {
  const execute = vi.fn().mockResolvedValue(undefined);
  const href = handoffTaskDetailHref(aggregate.projectId, linkTask, sourceEpisode.episodeId);
  render(<MemoryRouter initialEntries={[href]}><ProductionWorkBoard aggregate={aggregate} canEdit canManage execute={execute} persistOrder={false} /><CurrentSearch /></MemoryRouter>);
  const drawer = await screen.findByRole("dialog", { name: linkTask.title });
  const readSearch = () => new URLSearchParams(screen.getByTestId("current-query").textContent ?? "");
  expect(readSearch().get("openTask")).toBe(linkTask.id);
  expect(readSearch().get("boardEpisode")).toBe(taskEpisode.episodeId);
  const detail = within(drawer);
  expect(detail.getByRole("link", { name: "인계 작업함으로 돌아가기" }).getAttribute("href"))
    .toBe(`/production/projects/${aggregate.projectId}/handoff?episode=${sourceEpisode.episodeId}`);
  const title = detail.getByRole<HTMLInputElement>("textbox", { name: "작업 제목" });
  fireEvent.change(title, { target: { value: "저장하지 않은 제목" } });
  expect(detail.getByRole<HTMLButtonElement>("button", { name: "인계 작업함으로 돌아가기" }).disabled).toBe(true);
  fireEvent.change(title, { target: { value: linkTask.title } });
  expect(detail.getByRole("link", { name: "인계 작업함으로 돌아가기" })).toBeTruthy();
  fireEvent.click(detail.getByRole("button", { name: "대화상자 닫기" }));
  expect(screen.queryByRole("dialog", { name: linkTask.title })).toBeNull();
  expect(readSearch().has("openTask")).toBe(false);
  expect(readSearch().has("handoffEpisode")).toBe(false);
  expect(readSearch().get("boardEpisode")).toBe(taskEpisode.episodeId);
  expect(execute).not.toHaveBeenCalled();
});

it("shows recovery for a mismatched episode and never opens another task", async () => {
  const href = new URL(handoffTaskDetailHref(aggregate.projectId, linkTask, sourceEpisode.episodeId), "https://test.invalid");
  href.searchParams.set("boardEpisode", sourceEpisode.episodeId);
  render(<MemoryRouter initialEntries={[href.pathname + href.search]}><ProductionWorkBoard aggregate={aggregate} canEdit={false} canManage={false} execute={vi.fn()} persistOrder={false} /></MemoryRouter>);
  expect(await screen.findByRole("heading", { name: "주소에 지정된 작업을 열 수 없어요" })).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("link", { name: "인계 작업함으로 돌아가기" }).getAttribute("href"))
    .toBe(`/production/projects/${aggregate.projectId}/handoff?episode=${sourceEpisode.episodeId}`);
  href.searchParams.append("openTask", linkTask.id);
  expect(readProductionBoardTaskLink(aggregate, href.searchParams).task).toBeNull();
  href.searchParams.delete("boardEpisode");
  href.searchParams.set("openTask", linkTask.id);
  expect(readProductionBoardTaskLink(aggregate, href.searchParams).task).toBeNull();
  href.searchParams.set("boardEpisode", taskEpisode.episodeId);
  href.searchParams.append("from", "other");
  expect(readProductionBoardTaskLink(aggregate, href.searchParams)).toMatchObject({ requested: true, task: null });
  href.searchParams.set("from", "handoff");
  href.searchParams.set("openTask", "missing-task");
  expect(readProductionBoardTaskLink(aggregate, href.searchParams)).toMatchObject({ requested: true, task: null });
});

it("거르기 값만으로 연 보드는 거르기를 풀어도 보드에 머문다", async () => {
  const href = `/production/projects/${aggregate.projectId}/production?boardFocus=overdue`;
  render(<MemoryRouter initialEntries={[href]}><ProductionWorkBoard aggregate={aggregate} canEdit canManage execute={vi.fn()} persistOrder={false} /><CurrentSearch /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "상세 필터와 팀 보기" }));
  fireEvent.click(screen.getByRole("button", { name: /^모든 작업/u }));
  await waitFor(() => {
    const search = new URLSearchParams(screen.getByTestId("current-query").textContent ?? "");
    expect(search.has("boardFocus")).toBe(false);
    expect(search.get("productionView")).toBe("board");
  });
});
