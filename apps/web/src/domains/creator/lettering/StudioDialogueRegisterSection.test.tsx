// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import type { DialogueBatchItem } from "./studio-dialogue-batch";
import { StudioDialogueRegisterSection } from "./StudioDialogueRegisterSection";
import { StudioStoryEditorLauncherBar } from "./StudioStoryEditorLauncherBar";

const LINES: readonly (readonly [text: string, pageIndex: number])[] = [
  ["어디로 가시나요?", 0], ["우산은 하나뿐이야.", 0], ["정말 죄송해요. 내가 잘못했어.", 1], ["민지!", 1],
];

const CASUAL = "반말 (‘-다’로 끝나는 말 포함)";

const items = (lines = LINES): readonly DialogueBatchItem[] =>
  lines.map(([text, pageIndex], index) => ({
    id: `line-${index + 1}`, pageId: `page-${pageIndex + 1}`, pageIndex, elType: "bubble", text, hidden: false, locked: false,
  }));

const open = (title: string) => {
  const details = screen.getByText(title, { selector: "summary *" }).closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  return within(details);
};

afterEach(() => {
  cleanup();
  act(() => useI18n.setState({ lang: "ko" }));
});

describe("StudioDialogueRegisterSection", () => {
  it("말투별로 몇 개인지 보여 주고, 대사를 누르면 그 말풍선을 고른다", () => {
    const onSelectElement = vi.fn();
    render(<StudioDialogueRegisterSection items={items()} onSelectElement={onSelectElement} />);

    const casual = open(CASUAL);
    expect(casual.getAllByRole("button")).toHaveLength(2);
    fireEvent.click(casual.getByRole("button", { name: /우산은 하나뿐이야/u }));
    expect(onSelectElement).toHaveBeenCalledWith("page-1", "line-2");
    expect(open("존댓말").getByRole("button", { name: /어디로 가시나요/u }).textContent).toContain("1페이지");
    expect(open("말끝만으로 알 수 없는 말").getByRole("button", { name: /민지!/u })).toBeTruthy();
    // 대사가 하나도 없는 묶음은 보이지 않는다.
    expect(screen.queryByText("예스러운 말투")).toBeNull();
  });

  it("한 말풍선에 섞인 존댓말과 반말을 문장마다 짚어 준다", () => {
    const onSelectElement = vi.fn();
    render(<StudioDialogueRegisterSection items={items()} onSelectElement={onSelectElement} />);

    const mixed = within(screen.getByRole("region", { name: /존댓말과 반말이 함께 있는/u }));
    const row = mixed.getByRole("button");
    expect(row.textContent).toMatch(/2페이지.*존댓말.*정말 죄송해요\..*반말.*내가 잘못했어\./u);
    fireEvent.click(row);
    expect(onSelectElement).toHaveBeenCalledWith("page-2", "line-3");
  });

  it("점수를 매기지 않고, 화자를 모른다는 한계를 밝힌다", () => {
    const { container } = render(<StudioDialogueRegisterSection items={items()} onSelectElement={vi.fn()} />);
    expect(container.textContent).toContain("누가 말했는지는 알 수 없");
    expect(container.textContent).not.toMatch(/\d\s*(?:점|%)|일치율|일관성/u);
  });

  it("섞인 대사가 없거나 대사가 아예 없으면 그렇다고 말한다", () => {
    const { rerender } = render(<StudioDialogueRegisterSection items={items(LINES.slice(0, 2))} onSelectElement={vi.fn()} />);
    expect(screen.getByText(/섞인 대사는 없어요/u)).toBeTruthy();
    rerender(<StudioDialogueRegisterSection items={[]} onSelectElement={vi.fn()} />);
    expect(screen.getByText(/아직 대사가 없어요/u)).toBeTruthy();
    expect(screen.queryByText(/섞인 대사는 없어요/u)).toBeNull();
  });

  it("영어 화면에서는 안내가 모두 영어이고, 대사만 한국어로 남는다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    const { container } = render(<StudioDialogueRegisterSection items={items()} onSelectElement={vi.fn()} />);
    for (const line of container.querySelectorAll('[lang="ko"]')) line.remove();
    expect(container.textContent).toContain("Polite speech");
    expect(container.textContent).not.toMatch(/[가-힣]/u);
  });

  it("대사 편집 패널에서 이 원고의 대사로 열린다", () => {
    const onSelectElement = vi.fn();
    render(
      <StudioStoryEditorLauncherBar
        pages={[{ id: "page-1", elements: [{ id: "b1", type: "bubble", text: "같이 가자.", x: 0, y: 0 }] }] as never}
        currentPageId="page-1"
        selectedId={null}
        onSelectElement={onSelectElement}
        onApplyReplace={vi.fn()}
      />,
    );
    open("말투 점검 (존댓말·반말)");
    fireEvent.click(open(CASUAL).getByRole("button", { name: /같이 가자/u }));
    expect(onSelectElement).toHaveBeenCalledWith("page-1", "b1");
    // 화자 정보가 없어 언제나 비어 있던 점검은 더 보이지 않는다.
    expect(screen.queryByText(/말투 지문/u)).toBeNull();
  });
});
