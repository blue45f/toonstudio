// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as csvModule from "./webtoon-workflow-csv";
import {
  buildWebtoonWorkflowCsv,
  parseWorkflowQueryParam,
} from "./webtoon-workflow-csv";
import { WebtoonWorkflowPage } from "./WebtoonWorkflowPage";

import {
  WORKFLOW_HANDOFFS,
  WORKFLOW_STAGES,
} from "@/domains/marketing/public/workflow-stages";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/shared/components/site-experience/WorkflowIllustration", () => ({
  WorkflowIllustration: () => <span data-testid="workflow-illustration" />,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("WebtoonWorkflowPage CSV & URL filter", () => {
  it("parses query param and builds formula-safe UTF-8 BOM CSV", () => {
    expect(parseWorkflowQueryParam("  콘티  ")).toBe("콘티");
    expect(parseWorkflowQueryParam(null)).toBe("");

    const injectedStages = [
      {
        ...WORKFLOW_STAGES[0]!,
        ko: { ...WORKFLOW_STAGES[0]!.ko, title: "=PLAN()" },
      },
    ];
    const csv = buildWebtoonWorkflowCsv(injectedStages, WORKFLOW_HANDOFFS, "ko");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=PLAN()");
  });

  it.each([
    ["art", "/create"],
    ["save", "/studio/publish"],
    ["release", "/production"],
  ])("opens the tool for %s from a shared stage link", (stage, destination) => {
    const { container } = render(
      <MemoryRouter initialEntries={[`/about/workflow?stage=${stage}`]}>
        <WebtoonWorkflowPage />
      </MemoryRouter>,
    );
    const builder = container.querySelector("[data-stage-cut]");
    expect(builder?.getAttribute("data-stage-cut")).toBe(stage);
    const open = builder?.querySelector('[data-tone="fill"]');
    expect(open?.getAttribute("href")).toBe(destination);
    expect(builder?.querySelectorAll('[data-tone="fill"]')).toHaveLength(1);
  });

  it("reads the old #workflow-stage-N anchors as stages", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/workflow#workflow-stage-3"]}>
        <WebtoonWorkflowPage />
      </MemoryRouter>,
    );
    expect(container.querySelector("[data-stage-cut]")?.getAttribute("data-stage-cut")).toBe(WORKFLOW_STAGES[2]!.id);
  });

  it("hydrates ?q= into the open handoff list and resets it from the empty state", () => {
    const firstRoleTitle = WORKFLOW_HANDOFFS[0]!.ko.title;
    const { container } = render(
      <MemoryRouter initialEntries={[`/about/workflow?q=${encodeURIComponent(firstRoleTitle)}`]}>
        <WebtoonWorkflowPage />
      </MemoryRouter>,
    );
    const handoffs = container.querySelector("details");
    expect(handoffs?.hasAttribute("open")).toBe(true);
    if (!handoffs) throw new Error("인수인계 칸이 필요합니다.");
    expect(within(handoffs).getByText(firstRoleTitle)).toBeTruthy();
    expect(screen.getByTestId("workflow-search").className).toContain("min-h-11");

    fireEvent.change(screen.getByTestId("workflow-search"), { target: { value: "zzzzz" } });
    fireEvent.click(screen.getByRole("button", { name: /모든 역할 보기|Show all roles/ }));
    expect((screen.getByTestId("workflow-search") as HTMLInputElement).value).toBe("");
    expect(within(handoffs).getByText(WORKFLOW_HANDOFFS[1]!.ko.title)).toBeTruthy();
  });

  it("keeps copy-link and CSV export behind the single ⋯ menu", async () => {
    const csv = vi.spyOn(csvModule, "downloadWebtoonWorkflowCsv").mockImplementation(() => undefined);
    render(
      <MemoryRouter initialEntries={["/about/workflow"]}>
        <WebtoonWorkflowPage />
      </MemoryRouter>,
    );
    const more = screen.getByRole("button", { name: "더보기" });
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(more);
    const exportItem = await screen.findByText("제작 단계 표 받기 (CSV)");
    expect(screen.getByText("제작 과정 주소 복사")).toBeTruthy();
    fireEvent.click(exportItem);
    expect(csv).toHaveBeenCalledWith("toonstudio-webtoon-workflow-ko.csv", expect.stringContaining("\uFEFF"));
  });
});
