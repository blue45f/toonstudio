// @vitest-environment jsdom

/** 영어 화면의 «지금 도구 사용법» 도움말에 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";

import { STUDIO_GUIDED_HELP_ARTICLES, STUDIO_GUIDED_HELP_INTENTS, searchStudioGuidedHelp } from "./guided-help";
import { guidedHelpArticleCopy } from "./guided-help-english";
import { StudioGuidedHelpDialog } from "./StudioGuidedHelpDialog";

function open(initialToolCommandId: string | null = null): HTMLElement {
  render(
    <StudioGuidedHelpDialog
      open initialToolCommandId={initialToolCommandId} onClose={vi.fn()} onOpenSupport={vi.fn()} onOpenCommandSearch={vi.fn()} onOpenManual={vi.fn()}
    />,
  );
  return screen.getByRole("dialog");
}

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 길잡이 도움말", () => {
  it("첫 화면과 목적별 시작에 한글이 남지 않는다", () => {
    const dialog = open();
    expect(within(dialog).getByRole("heading", { name: "Describe what you are stuck on" })).toBeTruthy();
    expect(hangulOnScreen(dialog)).toEqual([]);
    for (const { articleId } of STUDIO_GUIDED_HELP_INTENTS) expect(STUDIO_GUIDED_HELP_ARTICLES.some(({ id }) => id === articleId)).toBe(true);
  });

  it.each(STUDIO_GUIDED_HELP_ARTICLES.filter(({ commandId }) => commandId).map(({ commandId }) => commandId!))("%s의 사용법에 한글이 남지 않는다", (commandId) => {
    const dialog = open(commandId);
    expect(within(dialog).getByRole("heading", { name: "Start in 30 seconds" })).toBeTruthy();
    expect(hangulOnScreen(dialog)).toEqual([]);
  });

  it("모든 글의 단계·확인·팁·문제 수가 한국어와 같고 영어에 한글이 없다", () => {
    for (const article of STUDIO_GUIDED_HELP_ARTICLES) {
      const english = guidedHelpArticleCopy((_ko, en) => en, article);
      const lines = [english.title, english.eyebrow, english.summary, english.outcome, english.primaryAction.label, ...english.steps.flatMap(Object.values),
        ...(english.checks ?? []), ...(english.tips ?? []), ...english.problems.flatMap(Object.values)] as string[];
      expect(lines.filter((line) => /[가-힣]/u.test(line)), article.id).toEqual([]);
    }
  });

  it("작업 흐름 글을 열고 이어 읽는 동안 한글이 남지 않는다", () => {
    const dialog = open();
    for (const name of [/^I want balloons and dialogue/u, /^I want to check before I export/u, /^I'm worried about saving/u]) {
      fireEvent.click(within(dialog).getByRole("button", { name }));
      expect(hangulOnScreen(dialog), String(name)).toEqual([]);
      fireEvent.click(within(dialog).getAllByRole("button", { name: /^Help home/u })[0]!);
    }
  });

  it("영어로 증상과 도구를 찾을 수 있다", () => {
    const dialog = open();
    const search = within(dialog).getByRole("searchbox", { name: "Search help" });
    for (const [words, title] of [["color leaks", "Fill a closed area with color"], ["lags behind", "Draw lines with the pen"], ["crop", "Crop the canvas"], ["quick mask", "Paint a selection with Quick Mask"]] as const) {
      fireEvent.change(search, { target: { value: words } });
      expect(within(dialog).getByText(title), words).toBeTruthy();
      expect(hangulOnScreen(dialog), words).toEqual([]);
    }
    fireEvent.change(search, { target: { value: "zzzz" } });
    expect(dialog.textContent).toContain("Not found in the written guides");
    expect(hangulOnScreen(dialog)).toEqual([]);
    expect(searchStudioGuidedHelp("Crop the canvas")[0]).toMatchObject({ article: { id: "tool.crop" }, matchedOn: "title" });
  });
});
