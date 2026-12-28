// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";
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
  vi.unstubAllGlobals();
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

  it.each([
    ["/about/workflow?stage=review&q=콘티", ""],
    ["/about/workflow?q=콘티#workflow-stage-4", ""],
    ["/about/workflow?stage=review&q=콘티#workflow-handoff-title", "#workflow-handoff-title"],
  ])("copies the displayed stage and preserves the role filter (%s)", async (start, expectedHash) => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    const { container } = render(<MemoryRouter initialEntries={[start]}><WebtoonWorkflowPage /></MemoryRouter>);
    fireEvent.change(screen.getByRole("slider", { name: "제작 단계" }), { target: { value: "1" } });
    expect(container.querySelector("[data-stage-cut]")?.getAttribute("data-stage-cut")).toBe("world");
    const more = screen.getByRole("button", { name: "더보기" });
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(more);
    fireEvent.click(await screen.findByText("제작 과정 주소 복사"));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const copied = new URL(String(writeText.mock.calls[0]?.[0]));
    expect(copied.pathname).toBe("/about/workflow");
    expect(copied.searchParams.getAll("stage")).toEqual(["world"]);
    expect(copied.searchParams.get("q")).toBe("콘티");
    expect(copied.hash).toBe(expectedHash);
  });

  it("updates a mounted workflow on navigation without resetting it for role filters", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/workflow?stage=review"]}>
        <WebtoonWorkflowPage />
        <Link to="/about/workflow?stage=save">저장 단계로 이동</Link>
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByRole("slider", { name: "제작 단계" }), { target: { value: "1" } });
    fireEvent.change(screen.getByTestId("workflow-search"), { target: { value: "콘티" } });
    expect(container.querySelector("[data-stage-cut]")?.getAttribute("data-stage-cut")).toBe("world");
    fireEvent.click(screen.getByRole("link", { name: "저장 단계로 이동" }));
    expect(container.querySelector("[data-stage-cut]")?.getAttribute("data-stage-cut")).toBe("save");
  });

  it("reports clipboard failure without claiming success", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    render(<MemoryRouter initialEntries={["/about/workflow?stage=review"]}><WebtoonWorkflowPage /></MemoryRouter>);
    const more = screen.getByRole("button", { name: "더보기" });
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(more);
    fireEvent.click(await screen.findByText("제작 과정 주소 복사"));
    expect(await screen.findByText(/주소를 복사하지 못했어요/u)).toBeTruthy();
    expect(screen.queryByText("제작 과정 주소를 복사했어요.")).toBeNull();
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

    const walkthroughFold = screen.getByTestId("workflow-vids-walkthrough-fold") as HTMLDetailsElement;
    expect(walkthroughFold.open).toBe(false);
    expect(screen.getByTestId("google-vids-walkthrough-dock-vids-workflow-5steps")).toBeTruthy();
  });
});
