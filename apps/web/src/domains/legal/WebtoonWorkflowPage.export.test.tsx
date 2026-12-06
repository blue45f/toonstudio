// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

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

afterEach(cleanup);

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

  it("hydrates ?q= and provides 44px controls", () => {
    const firstRoleTitle = WORKFLOW_HANDOFFS[0]!.ko.title;
    render(
      <MemoryRouter initialEntries={[`/about/workflow?q=${encodeURIComponent(firstRoleTitle)}`]}>
        <WebtoonWorkflowPage />
      </MemoryRouter>,
    );

    expect(screen.getByText(firstRoleTitle)).toBeTruthy();
    expect(screen.getByTestId("workflow-copy-link").className).toContain("min-h-11");
    expect(screen.getByTestId("workflow-export-csv").className).toContain("min-h-11");

    fireEvent.change(screen.getByTestId("workflow-search"), { target: { value: "" } });
    expect(screen.getByText(WORKFLOW_HANDOFFS[1]!.ko.title)).toBeTruthy();
  });
});
