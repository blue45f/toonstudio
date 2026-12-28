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

export const STUDIO_COMMAND_PLAIN_KOREAN_LABELS: Readonly<Record<string, string>> = Object.freeze({
  "ai.assist": "AI 작업 보조", "canvas.apply-webtoon-canvas": "웹툰 세로 규격 (800×8000)",
  "comic.ai-super-suite": "AI 웹툰 제작 도구 모음", "comic.writer-room": "대본 작성실",
  "file.export-backup": "작업 백업 저장 (.json)", "file.import-interchange": "외부 작업 파일 가져오기…",
  "file.import-psd": "PSD 파일 가져오기…", "file.publish-package": "출고용 패키지 만들기",
  "file.publish-preflight": "출고 전 규격 점검", "file.rights-manifest": "소재 저작권·출처 표",
  "filter.jpeg-artifact-reduction": "사진 압축 깨짐 정리", "filter.rgb-noise": "색상 점 노이즈",
  "filter.scanline": "브라운관 주사선 효과", "help.terminology-search": "다른 그림 앱 용어 찾기",
  "insert.sculpt-3d": "3D 입체 조형", "section.element.bubble": "말풍선 모양·꼬리",
  "section.element.typography-appearance": "글자 외곽선·그림자",
  "text.localization-qa": "번역 대사 품질 점검", "tool.lettering": "글자 · 말풍선",
  "tutorial.ai-assist": "AI 작업 보조", "view.canvas-rulers": "캔버스 눈금자 (px)",
  "view.floating-layout": "떠 있는 창 · 배치 설정", "window.quick-hud": "빠른 동작 창",
});

/**
 * 지금 메뉴에 보이는 이름과 화면의 쉬운 한글 표시 이름으로도 찾게 한다. «타임라인 열기»와 «타임라인 닫기»처럼
 * 상태와 화면 언어에 따라 달라지는 이름은 명령 목록에 적어 둘 수 없어서, 메뉴가 넘긴 이름을 다른 이름으로 더한다.
 * 쉬운 한글 표시 이름은 라벨로 올리고 기존 카탈로그 라벨을 별칭으로 남겨 두어 이전 검색어도 함께 찾게 한다.
 */
export function studioSearchIndexWithMenuNames(index: StudioSearchIndex, bindings: Bindings): StudioSearchIndex {
  const entries = index.entries.map((entry) => {
    const plainKorean = STUDIO_COMMAND_PLAIN_KOREAN_LABELS[entry.id];
    const menuName = entry.kind === "command" ? bindings.get(entry.id)?.label : undefined;
    let nextLabel = entry.label;
    let nextAliases = entry.aliases;
    const addAlias = (raw: string) => {
      const term = raw.replace(/…$/u, "").trim();
      if (!term) return;
      const known = [nextLabel, entry.labelEn ?? "", ...nextAliases.map((alias) => alias.term)].map(normalizeStudioSearchText);
      if (known.includes(normalizeStudioSearchText(term))) return;
      const locale = /[가-힣]/u.test(term) ? "ko" as const : "en" as const;
      nextAliases = [...nextAliases, { vendor: "toonstudio" as const, locale, term }];
    };
    if (plainKorean && normalizeStudioSearchText(nextLabel) !== normalizeStudioSearchText(plainKorean.replace(/…$/u, ""))) {
      const previousLabel = nextLabel;
      nextLabel = plainKorean;
      addAlias(previousLabel);
    }
    if (menuName) addAlias(menuName);
    if (nextLabel === entry.label && nextAliases === entry.aliases) return entry;
    return { ...entry, label: nextLabel, aliases: nextAliases };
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
