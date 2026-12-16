// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { episodeScope, type ProductionProjectAggregate, type ProductionTask } from "@toonstudio/contracts/production";

import { createProductionDemoProject, PRODUCTION_DEMO_ANCHOR_AT } from "./production-demo";
import { deriveProductionOperationsOverview } from "./production-episode-operations";
import { deriveDashboardTodos, deriveProductionDashboard } from "./production-project-dashboard-model";
import { episodeListPath, episodeViews, taskViews } from "./production-work-focus";
import { ProductionTaskQueue } from "./ProductionTaskQueue";

import { useI18n } from "@/shared/lib/i18n";

const now = new Date(PRODUCTION_DEMO_ANCHOR_AT);
const options = { now, viewerAssignmentIds: ["mine"], roleLens: "art" as const };

function fixture(): ProductionProjectAggregate {
  const project = createProductionDemoProject();
  const template = project.tasks[0];
  if (!template) throw new Error("샘플 작업이 없습니다.");
  const tasks = Array.from({ length: 9 }, (_, index): ProductionTask => ({
    ...template,
    id: `task-${index}`,
    title: `원고 ${index}`,
    scope: episodeScope(project.projectId, index === 6 ? "episode-13" : "episode-12"),
    dueAt: new Date(now.getTime() + (index - 1) * 86_400_000).toISOString(),
    assignmentIds: index === 5 || index === 8 ? ["other"] : ["mine"],
    reviewerAssignmentIds: index === 5 || index === 6 ? ["mine"] : [],
    status: index === 7 ? "done" : index === 5 || index === 6 ? "internal-review" : "ready",
  }));
  return { ...project, tasks };
}

function LocationProbe() {
  const { search, hash } = useLocation();
  return <span data-testid="location">{search}{hash}</span>;
}

afterEach(cleanup);

describe("production work focus", () => {
  it("filters the entire assignment queue before limiting rows and counts a dual role only once", () => {
    const aggregate = fixture();
    const dashboard = deriveProductionDashboard(aggregate, options);
    expect(dashboard.todos).toEqual(deriveDashboardTodos(aggregate, options).todos);
    expect(dashboard.todos).toHaveLength(5);
    const { groups, view } = taskViews(dashboard.todoQueue, "invalid");
    expect(view).toBe("all");
    expect(groups.all).toHaveLength(7);
    expect(groups.assigned).toHaveLength(6);
    expect(groups.review.map(({ task }) => task.id)).toEqual(["task-5", "task-6"]);
    expect(groups.overdue.map(({ task }) => task.id)).toEqual(["task-0"]);
  });

  it("keeps other URL state and opens the actual task, episode manuscript and review", () => {
    const project = fixture();
    const { todoQueue } = deriveProductionDashboard(project, options);
    render(
      <MemoryRouter initialEntries={["/overview?keep=1#focus"]}>
        <ProductionTaskQueue aggregate={project} todos={todoQueue} now={now.getTime()} />
        <LocationProbe />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "7건 모두 보기" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: /검수할 차례/u }));
    expect(screen.getByTestId("location").textContent).toBe("?keep=1&todoView=review#focus");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    const row = screen.getByText("원고 6").closest("li");
    if (!row) throw new Error("검수 대기 중인 작업이 없습니다.");
    const links = within(row).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(links).toEqual([
      "/production/projects/sample-project/production?task=task-6",
      "/production/projects/sample-project/manuscripts?episode=episode-13",
      "/production/projects/sample-project/review?task=task-6&episode=episode-13",
    ]);
  });

  it("only selects visible episodes and accepts an allowlisted return view, never an external path", () => {
    const project = fixture();
    const { todoQueue } = deriveProductionDashboard(project, options);
    const { rows, nextRelease } = deriveProductionOperationsOverview(project, now);
    const subset = todoQueue.filter((entry) => entry.episodeId === "episode-13");
    const result = episodeViews(rows, subset, "assigned", "episode-12", nextRelease);
    expect(result.selected?.episode.episodeId).toBe("episode-13");
    expect(result.selectedTasks.map(({ task }) => task.id)).toEqual(["task-6"]);
    expect(episodeViews(rows, [], "assigned", "episode-13", nextRelease).selected).toBeUndefined();
    expect(episodeListPath("p/q", "ep#1", { productionEpisodeView: "//other" }, true))
      .toBe("/production/projects/p%2Fq/episodes?episodeFocus=ep%231&episodeView=all");
  });

  it("labels review links in English and omits manuscript links for unknown episodes", () => {
    const previous = useI18n.getState().lang;
    try {
      act(() => useI18n.setState({ lang: "en" }));
      const project = fixture();
      const { todoQueue } = deriveProductionDashboard(project, options);
      const todos = todoQueue.map((entry) => ({ ...entry, episodeId: "stale" }));
      render(
        <MemoryRouter initialEntries={["/overview?todoView=review"]}>
          <ProductionTaskQueue aggregate={project} todos={todos} now={now.getTime()} />
        </MemoryRouter>,
      );
      expect(screen.getByRole("button", { name: /To review/u }).getAttribute("aria-pressed")).toBe("true");
      expect(screen.queryByRole("link", { name: /Manuscript/u })).toBeNull();
      expect(screen.getByRole("link", { name: /Review.*원고 6/u }).getAttribute("href"))
        .toBe("/production/projects/sample-project/review?task=task-6");
    } finally {
      act(() => useI18n.setState({ lang: previous }));
    }
  });
});
