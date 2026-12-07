// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { StudioCreatorCopilotAndStyleSyncDrawer } from "./StudioCreatorCopilotAndStyleSyncDrawer";

const SAMPLE_PAGE = {
  id: "page-copilot-1",
  elements: [
    {
      id: "draw-stroke-1",
      type: "draw",
      points: [10, 12, 24, 18, 38, 15, 52, 24, 68, 20],
      pressures: [0.35, 0.48, 0.6, 0.52, 0.4],
      stroke: "#1f2937",
    },
    {
      id: "bubble-1",
      type: "text",
      text: "지금 바로 출발하자.",
    },
    {
      id: "bubble-2",
      type: "text",
      text: "어디로 가시나요?",
    },
  ],
};

describe("StudioCreatorCopilotAndStyleSyncDrawer", () => {
  afterEach(() => {
    act(() => {
      useI18n.setState({ lang: "ko" });
    });
  });

  it("wires live habits, OKLCH palette save, next brush prediction, style ΔE sync, dialogue tone, and macro execution", async () => {
    const onSelectColorHex = vi.fn();
    const onSavePaletteSwatches = vi.fn();
    const onSwitchBrushMode = vi.fn();

    const { container } = render(
      <StudioCreatorCopilotAndStyleSyncDrawer
        activePage={SAMPLE_PAGE}
        currentBrushId="pen"
        onSelectColorHex={onSelectColorHex}
        onSavePaletteSwatches={onSavePaletteSwatches}
        onSwitchBrushMode={onSwitchBrushMode}
      />,
    );

    const details = container.querySelector('[data-studio-copilot-style-drawer="true"]') as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);
    fireEvent.click(details.querySelector("summary")!);

    fireEvent.click(container.querySelector('[data-copilot-action="analyze-habits"]')!);
    await waitFor(() => {
      expect(container.querySelector('[data-copilot-habits-panel="true"]')).toBeTruthy();
    });
    fireEvent.click(container.querySelector('[data-copilot-save-palette="true"]')!);
    expect(onSavePaletteSwatches).toHaveBeenCalledTimes(1);
    fireEvent.click(container.querySelector('[data-copilot-switch-brush="true"]')!);
    expect(onSwitchBrushMode).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('[data-copilot-action="sync-style-dna"]')!);
    await waitFor(() => {
      expect(container.querySelector('[data-copilot-style-report="true"]')).toBeTruthy();
    });

    fireEvent.click(container.querySelector('[data-tone-option="informal"]')!);
    fireEvent.click(container.querySelector('[data-copilot-action="audit-dialogue-tone"]')!);
    await waitFor(() => {
      const report = container.querySelector('[data-copilot-tone-report="true"]');
      expect(report).toBeTruthy();
      expect(report!.textContent).toContain("이탈 1컷");
    });

    fireEvent.click(container.querySelector('[data-copilot-action="run-batch-macro"]')!);
    await waitFor(() => {
      const macro = container.querySelector('[data-copilot-macro-report="true"]');
      expect(macro).toBeTruthy();
      expect(macro!.textContent).toContain("24컷");
    });
  });

  it("renders clean English UI with zero stray Korean characters and preserves min-h-11 + anti-slop rules", () => {
    act(() => {
      useI18n.setState({ lang: "en" });
    });
    const { container } = render(<StudioCreatorCopilotAndStyleSyncDrawer activePage={SAMPLE_PAGE} />);
    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);

    const buttons = Array.from(container.querySelectorAll("button"));
    expect(buttons.length).toBeGreaterThan(0);
    for (const btn of buttons) {
      expect(btn.className).toContain("min-h-11");
    }

    const source = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/ai/StudioCreatorCopilotAndStyleSyncDrawer.tsx"),
      "utf8",
    );
    expect(source).not.toContain("Sparkles");
    expect(source).not.toContain("transition-all");
    expect(source).not.toContain("role=\"status\"");
  });
});
