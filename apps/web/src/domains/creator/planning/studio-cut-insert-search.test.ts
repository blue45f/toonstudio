import { describe, expect, it, vi } from "vitest";

import { canStudioCommandExecuteFromSearch } from "../hardware/command-execution-registry";
import { searchStudio } from "../studio-command-search";
import { withDisabledMainMenuReasons } from "../workspace/main-menu-unavailable";
import { buildStudioComicMenuItems, buildStudioTextMenuItems, buildStudioVectorMenuItems } from "../workspace/main-menu-items-story";
import { studioDiscoverableSearchIndex } from "./studio-command-search-unavailability";

import type { StudioMainMenuBuilderState, StudioMainMenuItemContext } from "../studio-main-menu-contract";

const index = studioDiscoverableSearchIndex();
const commandsFor = (query: string) =>
  searchStudio(query, {}, index).sections.flatMap(({ results }) => results.map(({ entry }) => entry))
    .flatMap(({ target }) => (target.type === "command" ? [target.commandId as string] : []));

function menu(state: Partial<StudioMainMenuBuilderState> = {}) {
  const editor = { addPage: vi.fn(), addText: vi.fn(), addCut: vi.fn() };
  const ui = { openStudioMenu: vi.fn(), togglePageSequence: vi.fn() };
  const context = { state: { collaborationDocumentLocked: false, masterEditMode: false, ...state }, editor, ui } as unknown as StudioMainMenuItemContext;
  const comic = buildStudioComicMenuItems(context);
  const items = [...comic, ...buildStudioTextMenuItems(context), ...buildStudioVectorMenuItems(context)];
  const item = (commandId: string) => {
    const found = items.find((candidate) => candidate.commandId === commandId);
    if (!found) throw new Error(`메뉴에 없는 명령: ${commandId}`);
    return found;
  };
  return { editor, ui, item, comic, context };
}

describe("작가가 쓰는 말로 찾아 바로 넣는다", () => {
  it.each([
    ...["컷 추가", "컷 넣기", "컷 만들기", "새 컷", "칸 추가", "패널 추가", "프레임 추가", "직사각형 컷", "컷 테두리", "Add panel", "New panel"]
      .map((query) => [query, "insert.cut"]),
    ...["컷 나누기", "컷 분할", "컷 틀", "컷 템플릿", "컷 레이아웃", "사선 컷", "4컷", "컷선 분할", "컷 폴더 분할", "Split panel", "Panel layout"]
      .map((query) => [query, "insert.cut-tools"]),
    ...["컷 합치기", "컷 병합", "칸 합치기", "패널 합치기", "프레임 합치기", "컷 이어 붙이기", "Merge panels", "Merge cuts", "Combine frames"]
      .map((query) => [query, "insert.cut-tools"]),
    ...["글자 넣기", "글자 추가", "텍스트 추가", "텍스트"].map((query) => [query, "insert.text"]),
    ...["도형 추가", "도형 넣기", "사각형 넣기"].map((query) => [query, "insert.elements"]),
  ])("«%s»로 찾으면 %s 명령이 나오고, 고르면 실행된다", (query, commandId) => {
    expect(commandsFor(query)).toContain(commandId);
    expect(canStudioCommandExecuteFromSearch(menu().item(commandId))).toBe(true);
  });

  it.each(["컷 수 조절", "컷수", "컷 줄이기", "컷 늘리기", "컷 수 줄이기", "컷수 늘리기", "컷 개수", "Adjust panel count", "Fewer panels", "More panels"])(
    "«%s»는 컷을 즉시 추가하지 않고 미리 볼 수 있는 컷 도구를 먼저 제안한다", query => {
      expect(commandsFor(query)[0]).toBe("insert.cut-tools");
    },
  );

  it("«컷 추가»는 컷을 넣고, «컷 나누기 · 컷 템플릿…»은 컷 창을 연다", () => {
    const { editor, ui, item } = menu();
    item("insert.cut").onSelect();
    expect(editor.addCut).toHaveBeenCalledOnce();
    expect(ui.openStudioMenu).not.toHaveBeenCalled();
    item("insert.cut-tools").onSelect();
    expect(ui.openStudioMenu).toHaveBeenCalledExactlyOnceWith("cut");
  });

  it("영어 메뉴에서도 이름이 영어다", () => {
    const { item } = menu();
    for (const commandId of ["insert.cut", "insert.cut-tools"]) {
      expect(item(commandId).labelEn).toMatch(/^[\x20-\x7e·…]+$/u);
    }
  });

  it.each([
    ["협업 잠금", { collaborationDocumentLocked: true }, "협업 잠금"],
    ["마스터 편집", { masterEditMode: true }, "마스터"],
  ])("%s 중에는 «컷 추가»를 막고 이유를 알려 준다", (_when, state, reason) => {
    const { comic, item, context } = menu(state);
    expect(item("insert.cut").disabled).toBe(true);
    const [group] = withDisabledMainMenuReasons([{ id: "comic", label: "만화", items: comic }], context.state);
    expect(group!.items.find(({ commandId }) => commandId === "insert.cut")?.unavailableReason).toContain(reason);
  });
});
