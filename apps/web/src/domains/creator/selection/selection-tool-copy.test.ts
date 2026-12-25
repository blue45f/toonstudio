import { describe, expect, it } from "vitest";

import { SELECTION_OPERATION_MODES, SELECTION_TOOLS } from "../studio-selection-tools";
import { selectionModeCopy, selectionToolCopy } from "./selection-tool-copy";

import type { SelectionOperationMode, SelectionToolKind } from "../studio-selection-tools";

const english = (_ko: string, en: string) => en;

describe("선택 도구의 글", () => {
  it("모든 도구와 방식에 영어 이름과 설명이 있다", () => {
    const copies = [...SELECTION_TOOLS.map(({ id }) => selectionToolCopy(english, id)), ...SELECTION_OPERATION_MODES.map(({ id }) => selectionModeCopy(english, id))];
    for (const { name, tip } of copies) expect([name, tip].every((text) => text !== "" && !/[가-힣]/u.test(text))).toBe(true);
  });

  it("목록에 없는 도구와 방식이 와도 화면을 멈추지 않고 받은 이름을 보여 준다", () => {
    expect(selectionToolCopy(english, "later" as SelectionToolKind)).toEqual({ name: "later", tip: "" });
    expect(selectionModeCopy(english, undefined as unknown as SelectionOperationMode).tip).toBe("");
  });
});
