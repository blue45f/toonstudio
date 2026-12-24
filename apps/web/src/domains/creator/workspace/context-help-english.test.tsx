// @vitest-environment jsdom

/** 영어 화면의 도움말 홈·명령 도움말·증상별 해결에 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { STUDIO_HELP_RECIPES } from "../inspector/help-content";
import { STUDIO_GUIDED_HELP_COMMANDS } from "../drawing/guided-help-commands";
import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";

import { StudioContextHelpDialog } from "./StudioContextHelpDialog";

function open(toolCommandId: string | null = null): HTMLElement {
  render(<StudioContextHelpDialog open toolCommandId={toolCommandId} onClose={vi.fn()} onOpenSection={vi.fn()} />);
  return screen.getByRole("dialog");
}

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 도움말 창", () => {
  it("도움말 홈에 한글이 남지 않는다", () => {
    const dialog = open();
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    expect(within(dialog).getByRole("heading", { level: 1 }).textContent).toBe("Help home");
    expect(hangulOnScreen(dialog)).toEqual([]);
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Current tool" })[0]!);
    expect(dialog.textContent).toContain("Cannot identify the current tool");
    expect(hangulOnScreen(dialog)).toEqual([]);
  });

  // 길잡이 글이 있는 도구는 다른 창으로 열린다. 나머지 명령은 모두 이 창으로 연다.
  it("길잡이 글이 없는 모든 명령의 도움말에 한글이 남지 않는다", () => {
    const left: Record<string, string[]> = {};
    for (const { id } of STUDIO_COMMAND_CATALOG.filter((entry) => !STUDIO_GUIDED_HELP_COMMANDS.has(entry.id))) {
      const hangul = hangulOnScreen(open(id));
      if (hangul.length > 0) left[id] = hangul;
      cleanup();
    }
    expect(left).toEqual({});
  });

  it("증상별 해결을 영어로 찾고 여는 동안 한글이 남지 않는다", () => {
    const dialog = open();
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Troubleshoot" })[0]!);
    expect(within(dialog).getByText(`Fixes: ${STUDIO_HELP_RECIPES.length}`)).toBeTruthy();
    expect(hangulOnScreen(dialog)).toEqual([]);
    const search = within(dialog).getByRole("searchbox", { name: "Search fixes" });
    for (const [words, title] of [["line doesn't show", "My strokes or eraser don't show"], ["fill leaks", "Fill leaks out or leaves an edge"], ["slow", "Lines lag or the canvas stutters"], ["recover", "I'm not sure my work was saved, or I want an earlier version"]] as const) {
      fireEvent.change(search, { target: { value: words } });
      expect(within(dialog).getByText(title), words).toBeTruthy();
      expect(hangulOnScreen(dialog), words).toEqual([]);
    }
    fireEvent.change(search, { target: { value: "zzzz" } });
    expect(dialog.textContent).toContain("No matching solution recipes");
    expect(hangulOnScreen(dialog)).toEqual([]);
  });

  it("홈에서 고른 증상은 그 글만 영어로 연다", () => {
    const dialog = open();
    fireEvent.click(within(dialog).getByRole("button", { name: /^Fill leaks out or leaves an edge/u }));
    expect(within(dialog).getByText("Fixes: 1")).toBeTruthy();
    expect(hangulOnScreen(dialog)).toEqual([]);
  });
});
