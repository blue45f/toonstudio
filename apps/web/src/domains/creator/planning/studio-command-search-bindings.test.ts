// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_GUIDED_HELP_ARTICLES } from "../drawing/guided-help";
import { STUDIO_GUIDED_HELP_COMMANDS } from "../drawing/guided-help-commands";
import { STUDIO_MENU_BASE_STATE, STUDIO_MENU_STATES, studioMenuIn } from "../__fixtures__/studio-main-menu.test-fixture";
import { createStudioDrawingOptionCommandBindings } from "../studio-cuttoon-editor/studio-drawing-option-commands";
import { createStudioCommandExecutionBindings, type StudioCommandExecutionBinding } from "../hardware/command-execution-registry";
import { installStudioCommandKeys, subscribeStudioCommandKeys, studioCommandKeys } from "../shortcuts/studio-command-key-channel";
import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";
import { searchStudio } from "../studio-command-search";
import { readStudioCanvasFocusMode, setStudioCanvasFocusMode, STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY } from "../studio-shell/studio-canvas-focus-mode";
import { STUDIO_COMMAND_PLAIN_KOREAN_LABELS, studioSearchCommandBindings, studioSearchIndexWithMenuNames } from "./studio-command-search-bindings";
import { studioDiscoverableSearchIndex } from "./studio-command-search-unavailability";

const menu = (...ids: string[]): Map<string, StudioCommandExecutionBinding> =>
  new Map(ids.map((id) => [id, { commandId: id, label: id, execute: vi.fn(), disabled: false }]));
let stop = () => {};
afterEach(() => { stop(); vi.restoreAllMocks(); });

describe("검색에서 실행하는 명령", () => {
  it.each([
    ["표준 작업", "window.density-simple"],
    ["전체 기능", "window.density-full"],
    ["전체 레이아웃", "window.density-full"],
  ])("집중 작업 뒤 검색에서 '%s' 선택 시 집중 캔버스를 해제한다", (label, commandId) => {
    const commands = createStudioCommandExecutionBindings(studioMenuIn("ko", STUDIO_MENU_BASE_STATE));
    const bindings = new Map(commands.map((row) => [row.commandId, row]));
    const index = studioSearchIndexWithMenuNames(studioDiscoverableSearchIndex(), bindings);
    const select = (query: string, expectedId: string) => {
      const result = searchStudio(query, { kinds: ["command"] }, index).sections[0]?.results[0];
      expect(result?.entry.id).toBe(expectedId);
      const command = bindings.get(expectedId);
      expect(command?.disabled).toBe(false);
      command?.execute();
    };

    setStudioCanvasFocusMode("full-tools");
    try {
      select("집중 작업", "window.density-focus");
      expect(readStudioCanvasFocusMode(window.localStorage)).toBe("focus");
      select(label, commandId);
      expect(readStudioCanvasFocusMode(window.localStorage)).toBe("full-tools");
    } finally {
      window.localStorage.removeItem(STUDIO_CANVAS_FOCUS_MODE_STORAGE_KEY);
    }
  });

  it("메뉴에 없던 선택 도구와 새 레이어를 단축키와 같은 길로 실행한다", async () => {
    const run = vi.fn();
    stop = installStudioCommandKeys(run);
    const bindings = studioSearchCommandBindings(menu("insert.balloon"));
    bindings.get("tool.select")?.execute();
    expect(run).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(run).toHaveBeenLastCalledWith("tool-select"));
    bindings.get("layer.new-raster")?.execute();
    await vi.waitFor(() => expect(run).toHaveBeenLastCalledWith("new-layer"));
    expect(bindings.get("text.add-balloon")?.execute).toBe(bindings.get("insert.balloon")?.execute);
  });

  it("검색을 닫는 동안 원고가 바뀌면 다음 편집기에 이전 명령을 실행하지 않는다", async () => {
    const oldOwner = vi.fn(), newOwner = vi.fn();
    const removeOld = installStudioCommandKeys(oldOwner);
    const bindings = studioSearchCommandBindings(menu());
    bindings.get("layer.new-raster")?.execute();
    stop = installStudioCommandKeys(newOwner);
    removeOld();
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(oldOwner).not.toHaveBeenCalled();
    expect(newOwner).not.toHaveBeenCalled();
  });

  it("늦게 설치되거나 교체되는 명령 채널을 관찰하고 이전 cleanup은 새 채널을 지우지 않는다", () => {
    const changed = vi.fn();
    const unsubscribe = subscribeStudioCommandKeys(changed);
    const removeOld = installStudioCommandKeys(vi.fn());
    const next = vi.fn();
    stop = installStudioCommandKeys(next);
    removeOld();
    expect(studioCommandKeys()).toBe(next);
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
    expect(studioCommandKeys()).toBeNull();
    expect(changed).toHaveBeenCalledTimes(3);
    unsubscribe();
  });

  it("고른 요소가 있어야 하는 명령은 메뉴의 «복제»와 같은 이유로 막는다", () => {
    stop = installStudioCommandKeys(vi.fn());
    const base = menu("edit.duplicate");
    base.set("edit.duplicate", { ...base.get("edit.duplicate")!, disabled: true, unavailableReason: "요소를 먼저 고르세요." });
    const bindings = studioSearchCommandBindings(base);
    for (const id of ["layer.duplicate", "layer.group", "layer.merge-down", "transform.flip-selection-horizontal"]) {
      expect(bindings.get(id), id).toMatchObject({ disabled: true, unavailableReason: "요소를 먼저 고르세요." });
    }
    expect(bindings.get("tool.select")?.disabled).toBe(false);
    expect(studioSearchCommandBindings(menu("edit.duplicate")).get("layer.duplicate")?.disabled).toBe(false);
  });

  it("메뉴에 있는데 뺀 명령은 되살리지 않고, 편집기가 없으면 메뉴 명령만 쓴다", () => {
    const base = menu("tool.pen");
    expect(studioSearchCommandBindings(base)).toBe(base);
    stop = installStudioCommandKeys(vi.fn());
    const bindings = studioSearchCommandBindings(base);
    expect(bindings.get("tool.pen")).toBe(base.get("tool.pen"));
    for (const id of ["file.save-draft", "file.publish", "edit.clear-selection", "edit.undo"]) expect(bindings.has(id), id).toBe(false);
  });

  it("목록의 모든 명령은 검색에서 실행되고, 아래 명령만 도움말을 연다", () => {
    stop = installStudioCommandKeys(vi.fn());
    const rows = [
      ...createStudioCommandExecutionBindings(studioMenuIn("ko", STUDIO_MENU_BASE_STATE)),
      ...createStudioDrawingOptionCommandBindings({ run: () => true, blocked: false }),
    ];
    const bindings = studioSearchCommandBindings(new Map(rows.map((row) => [row.commandId, row])));
    expect(STUDIO_COMMAND_CATALOG.map(({ id }) => id).filter((id) => !bindings.has(id)).sort()).toEqual([
      // 되돌리기 어렵거나 원고 밖으로 나가는 일이라 메뉴에서만 한다.
      "collaboration.send-to-compare", "edit.clear-selection", "file.publish", "file.save-draft",
      // 지금 열려 있는 검색 자신이다.
      "help.command-search",
      // 끌거나 돌리거나 이어 누르는 손동작이다.
      "brush.opacity-step", "brush.recent-slot", "brush.save-slot", "brush.size-step", "brush.straighten-stroke",
      "edit.cancel", "edit.confirm-balloon", "edit.delete-selection", "layer.nudge-10px", "layer.nudge-1px",
      "view.pan", "view.zoom-at-pointer", "window.tool-properties",
    ].sort());
  });

  it("메뉴에 보이는 이름 그대로 검색하면 그 명령이 앞에 나온다", () => {
    const lost: string[] = [], tried = new Set<string>();
    for (const lang of ["ko", "en"] as const) {
      for (const state of STUDIO_MENU_STATES) {
        const bindings = new Map(createStudioCommandExecutionBindings(studioMenuIn(lang, state)).map((row) => [row.commandId, row]));
        const index = studioSearchIndexWithMenuNames(studioDiscoverableSearchIndex(), bindings);
        for (const { commandId, label } of bindings.values()) {
          if (tried.size === tried.add(`${commandId} ${label}`).size) continue;
          const found = searchStudio(label.replace(/…$/u, ""), {}, index).sections.flatMap(({ results }) => results).slice(0, 3);
          if (!found.some(({ entry }) => entry.id === commandId)) lost.push(`${lang} ${commandId} «${label}» → ${found.map(({ entry }) => entry.id).join(", ")}`);
        }
      }
    }
    expect(lost).toEqual([]);
    // 저장은 검색에서 바로 실행하지 않아 메뉴가 이름을 넘기지 않는다. 목록에 적어 둔 이름으로 찾는다.
    expect(searchStudio("저장하기").sections[0]?.results[0]?.entry.id).toBe("file.save-draft");
  });
});

it("길잡이 글이 있는 명령 목록이 실제 글과 같다", () => {
  expect([...STUDIO_GUIDED_HELP_COMMANDS].sort()).toEqual(STUDIO_GUIDED_HELP_ARTICLES.flatMap(({ commandId }) => commandId ?? []).sort());
});

it("쉬운 한글 표시 이름을 모두 검색 라벨로 올리고 기존 카탈로그 라벨도 별칭으로 유지한다", () => {
  const base = studioDiscoverableSearchIndex();
  const indexed = studioSearchIndexWithMenuNames(base, new Map());
  const byId = new Map(indexed.entries.map((entry) => [entry.id, entry]));

  for (const [id, plainLabel] of Object.entries(STUDIO_COMMAND_PLAIN_KOREAN_LABELS)) {
    const original = base.entries.find((entry) => entry.id === id);
    if (!original) continue;
    expect(byId.get(id)?.label, id).toBe(plainLabel);

    const query = plainLabel.replace(/…$/u, "");
    const matches = searchStudio(query, { totalLimit: 50, sectionLimit: 50 }, indexed)
      .sections.flatMap((section) => section.results);
    const hit = matches.find((row) => row.entry.id === id);
    expect(hit, `${id} (${query})`).toBeTruthy();

    if (original.label !== plainLabel) {
      const prevQuery = original.label.replace(/…$/u, "");
      const prevMatches = searchStudio(prevQuery, { totalLimit: 50, sectionLimit: 50 }, indexed)
        .sections.flatMap((section) => section.results);
      expect(prevMatches.some((row) => row.entry.id === id), `${id} previous (${prevQuery})`).toBe(true);
    }
  }

  const writerRoomExact = searchStudio("대본 작성실", {}, indexed).sections.flatMap((section) => section.results)
    .find((row) => row.entry.id === "comic.writer-room");
  expect(writerRoomExact?.matchedAlias).toBeUndefined();
  const writerRoom = searchStudio("작성실", {}, indexed).sections.flatMap((section) => section.results);
  expect(writerRoom.some((row) => row.entry.id === "comic.writer-room")).toBe(true);
});
