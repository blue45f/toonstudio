// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { validateBranchingCuttoon } from "./model";
import { BranchingCuttoonLabPage } from "./BranchingCuttoonLabPage";
import {
  buildBranchingCuttoonNodesCsv,
  parseBranchingLabQuery,
} from "./branching-cuttoon-nodes-csv";
import { createSampleBranchingGraph } from "./branching-cuttoon-sample";
import { memoryStore, tNow } from "./branching-cuttoon-test-kit";

import { useI18n } from "@/shared/lib/i18n";

describe("BranchingCuttoonLabPage query init, 44px controls, and node CSV export", () => {
  beforeEach(() => {
    useI18n.getState().setLang("ko");
    window.history.replaceState(null, "", "/studio/branching-cuttoon");
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useI18n.getState().setLang("ko");
    window.history.replaceState(null, "", "/studio/branching-cuttoon");
  });

  it("parses lab query params and builds formula-safe UTF-8 BOM node graph CSV", () => {
    expect(
      parseBranchingLabQuery("?mode=play&topology=multi-ending-tree&audit=memory-flag-budget"),
    ).toEqual({
      mode: "play",
      topologyMode: "multi-ending-tree",
      auditRule: "memory-flag-budget",
    });
    expect(parseBranchingLabQuery("?mode=other&topology=bad&audit=bad")).toEqual({
      mode: "edit",
      topologyMode: "diamond-convergence",
      auditRule: "deadend-zero-check",
    });

    const sampleGraph = {
      ...createSampleBranchingGraph(tNow),
      title: "@위험수식 그래프",
    };
    const report = validateBranchingCuttoon(sampleGraph);
    const csv = buildBranchingCuttoonNodesCsv(
      sampleGraph,
      report,
      "diamond-convergence",
      "deadend-zero-check",
    );
    expect(csv.startsWith("\uFEFFgraphTitle,topologyMode,auditRule,nodeId,kind,title,")).toBe(true);
    expect(csv).toContain("'@위험수식 그래프");
  });

  it("enforces 44px touch targets on REA controls, initializes from URL, and exports CSV", () => {
    window.history.replaceState(
      null,
      "",
      "/studio/branching-cuttoon?topology=affection-state-gate&audit=choice-reach-balance",
    );
    const store = memoryStore();
    render(<BranchingCuttoonLabPage storage={store.resolve} />);

    const topologyBtn = screen.getByTestId("branching-rea-topology-affection-state-gate");
    const auditBtn = screen.getByTestId("branching-rea-audit-choice-reach-balance");
    expect(topologyBtn.getAttribute("aria-pressed")).toBe("true");
    expect(auditBtn.getAttribute("aria-pressed")).toBe("true");
    expect(topologyBtn.className).toContain("min-h-11");
    expect(auditBtn.className).toContain("min-h-11");

    fireEvent.keyDown(screen.getByRole("button", { name: "화면 선택 · 새로 시작 · CSV" }), { key: "Enter" });
    const exportBtn = screen.getByRole("menuitem", { name: /CSV$/u });
    expect(exportBtn.className).toContain("more-menu__item");

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:branching-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
