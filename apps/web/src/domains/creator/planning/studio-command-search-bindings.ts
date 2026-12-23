import { useMemo, useSyncExternalStore } from "react";

import {
  getStudioCommandExecutionBindings,
  subscribeStudioCommandExecutionBindings,
  type StudioCommandExecutionBinding,
} from "../hardware/command-execution-registry";
import { studioCommandKeys, subscribeStudioCommandKeys, type StudioCommandKeyAction } from "../shortcuts/studio-command-key-channel";
import { STUDIO_SHORTCUT_BY_COMMAND } from "../shortcuts/studio-command-shortcut";
import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";
import { normalizeStudioSearchText, type StudioSearchIndex } from "../studio-command-search";
import { studioDiscoverableSearchIndex } from "./studio-command-search-unavailability";

type Bindings = ReadonlyMap<string, StudioCommandExecutionBinding>;

const keyActionFor = (commandId: string): StudioCommandKeyAction | undefined =>
  commandId === "layer.new-raster" ? "new-layer" : STUDIO_SHORTCUT_BY_COMMAND[commandId];

/** 고른 요소가 있어야 하는 명령. 메뉴의 «복제»가 막힐 때 같은 이유로 막는다. 막지 않으면 눌러도 아무 일도 없다. */
const NEEDS_SELECTION: ReadonlySet<string> = new Set([
  "layer.duplicate", "layer.group", "layer.merge-down", "transform.flip-selection-horizontal", "transform.flip-selection-vertical",
]);

/** 검색창이 닫혀 초점이 편집기로 돌아온 뒤에 누른다. 창이 열린 동안에는 단축키를 받지 않는다. */
const afterSearchCloses = (run: () => void) => requestAnimationFrame(() => requestAnimationFrame(run));

/**
 * 메뉴 명령에, 메뉴 없이 단축키로만 쓰던 명령(선택 도구, 스포이드, 새 레이어, 좌우 반전 등)을 더한다.
 * 메뉴에 있는데 실행 목록에 없는 것은 일부러 뺀 것이다(저장, 게시, 삭제).
 */
export function studioSearchCommandBindings(menu: Bindings, owner = studioCommandKeys()): Bindings {
  if (!owner) return menu;
  const all = new Map(menu);
  for (const command of STUDIO_COMMAND_CATALOG) {
    const action = keyActionFor(command.id), duplicate = NEEDS_SELECTION.has(command.id) ? menu.get("edit.duplicate") : undefined;
    if (!action || all.has(command.id) || command.origins.some(({ source }) => source === "menu")) continue;
    all.set(command.id, {
      commandId: command.id,
      label: command.labels.find(({ locale }) => locale === "ko")?.label ?? command.id,
      execute: () => { afterSearchCloses(() => { if (studioCommandKeys() === owner) owner(action); }); },
      disabled: duplicate?.disabled === true,
      ...(duplicate?.unavailableReason ? { unavailableReason: duplicate.unavailableReason } : {}),
    });
  }
  // 다이얼과 빠른 메뉴의 «말풍선 추가»는 메뉴의 말풍선 넣기와 같은 일을 한다.
  const balloon = menu.get("insert.balloon");
  if (balloon && !all.has("text.add-balloon")) all.set("text.add-balloon", { ...balloon, commandId: "text.add-balloon" });
  return all;
}

/**
 * 지금 메뉴에 보이는 이름으로도 찾게 한다. «타임라인 열기»와 «타임라인 닫기»처럼 상태와 화면 언어에 따라 달라지는 이름은
 * 명령 목록에 적어 둘 수 없어서, 메뉴가 넘긴 이름을 다른 이름으로 더한다.
 */
export function studioSearchIndexWithMenuNames(index: StudioSearchIndex, bindings: Bindings): StudioSearchIndex {
  const entries = index.entries.map((entry) => {
    const name = entry.kind === "command" ? bindings.get(entry.id)?.label.replace(/…$/u, "") : undefined;
    if (!name) return entry;
    const known = [entry.label, entry.labelEn ?? "", ...entry.aliases.map(({ term }) => term)].map(normalizeStudioSearchText);
    if (known.includes(normalizeStudioSearchText(name))) return entry;
    const locale = /[가-힣]/u.test(name) ? "ko" as const : "en" as const;
    return { ...entry, aliases: [...entry.aliases, { vendor: "toonstudio" as const, locale, term: name }] };
  });
  return { ...index, entries };
}

export function useStudioSearchIndex(bindings: Bindings): StudioSearchIndex {
  return useMemo(() => studioSearchIndexWithMenuNames(studioDiscoverableSearchIndex(), bindings), [bindings]);
}

export function useStudioSearchCommandBindings(): Bindings {
  const menu = useSyncExternalStore(
    subscribeStudioCommandExecutionBindings, getStudioCommandExecutionBindings, getStudioCommandExecutionBindings,
  );
  const keyOwner = useSyncExternalStore(subscribeStudioCommandKeys, studioCommandKeys, studioCommandKeys);
  return useMemo(() => studioSearchCommandBindings(menu, keyOwner), [menu, keyOwner]);
}
