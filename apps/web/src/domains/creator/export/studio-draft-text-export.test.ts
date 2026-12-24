// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { setStudioDestructiveConfirmPresenter, type StudioDestructiveActionRequest, type StudioDestructiveAnswer } from "../workspace/destructive-action-preview";
import { getStudioDraftExportChoice, setStudioDraftExportChoice } from "./studio-draft-export";
import { askStudioDialoguePages, studioDialoguePagesAsChosen, useStudioDialoguePages } from "./studio-draft-text-export";
import { planStudioExportDialogueTxt } from "./studio-export-package-preflight";

import type { DialoguePageLike } from "../lettering/studio-dialogue-batch";

const text = (id: string, said: string, extra: object = {}) => ({ id, type: "text", text: said, x: 10, y: 10, width: 100, fill: "#111111", ...extra });
const page = (id: string, elements: object[]) => ({ id, groups: [], elements }) as unknown as DialoguePageLike;
const PAGES = [
  page("first", [text("said", "다녀올게"), text("note", "여기서 문이 닫힌다", { layerRole: "storyboard" }), text("old-note", "예전 메모", { layerRole: "rough", hidden: true })]),
  page("second", [text("reply", "조심히 가"), { id: "sketch", type: "draw", points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 2, layerRole: "rough" }]),
];

const written = (pages: readonly DialoguePageLike[]) => planStudioExportDialogueTxt({ pages, title: "원고" })?.text ?? "";
let asked: StudioDestructiveActionRequest[] = [];
const answer = (value: StudioDestructiveAnswer) => setStudioDestructiveConfirmPresenter((request) => { asked.push(request); return value; });

afterEach(() => {
  asked = [];
  setStudioDestructiveConfirmPresenter(null);
  setStudioDraftExportChoice("ask");
});

describe("대사 파일의 밑그림", () => {
  it("글이 든 밑그림이 보이면 그림과 같은 창으로 묻고, 빼면 밑그림의 글은 숨긴 것까지 들어가지 않는다", async () => {
    answer(true);
    const pages = await askStudioDialoguePages(PAGES, [0, 1]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.title).toBe("글이 든 밑그림이 2개 있어요");
    expect(asked[0]!.intro).toContain("밑그림에 적은 글이 파일에 들어가지 않아요");
    expect(getStudioDraftExportChoice()).toBe("exclude");
    expect(written(pages!)).toContain("다녀올게");
    expect(written(pages!)).toContain("조심히 가");
    expect(written(pages!)).not.toMatch(/문이 닫힌다|예전 메모/u);
  });

  it("함께로 답하면 지금까지처럼 모두 들어가고, 다음부터 묻지 않는다", async () => {
    answer(false);
    expect(await askStudioDialoguePages(PAGES, [0, 1])).toBe(PAGES);
    expect(await askStudioDialoguePages(PAGES, [0, 1])).toBe(PAGES);
    expect(asked).toHaveLength(1);
  });

  it("고르지 않고 창을 닫으면 만들지 않는다", async () => {
    answer("dismissed");
    expect(await askStudioDialoguePages(PAGES, [0])).toBeNull();
    expect(getStudioDraftExportChoice()).toBe("ask");
  });

  it("고른 페이지의 밑그림에 글이 없으면 묻지 않는다", async () => {
    answer(true);
    expect(await askStudioDialoguePages(PAGES, [1])).toBe(PAGES);
    expect(asked).toHaveLength(0);
  });

  it("보이지 않는 밑그림의 글도 실제 대사 파일에 들어가므로 묻고 제외 답을 지킨다", async () => {
    const hidden = [page("hidden", [text("said", "공개 대사"), text("note", "비밀 메모", { layerRole: "rough", hidden: true })])];
    answer(true);
    const pages = await askStudioDialoguePages(hidden, [0]);
    expect(asked).toHaveLength(1);
    expect(written(pages!)).not.toContain("비밀 메모");
    setStudioDraftExportChoice("exclude");
    expect(written((await askStudioDialoguePages(hidden, [0]))!)).not.toContain("비밀 메모");
  });

  it("고른 것이 바뀌면 보여 주고 세는 글도 따라 바뀐다", () => {
    const { result } = renderHook(() => useStudioDialoguePages(PAGES));
    expect(result.current).toBe(PAGES);
    act(() => setStudioDraftExportChoice("exclude"));
    expect(result.current!.map(({ elements }) => elements.map(({ id }) => id))).toEqual([["said"], ["reply"]]);
    expect(studioDialoguePagesAsChosen(PAGES)).toEqual(result.current);
  });
});
