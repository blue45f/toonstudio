/** 화면에 적을 명령의 키와 동작 이름. 작가가 설정이나 언어를 바꾸면 열려 있는 화면도 바로 따라간다. */
import { useSyncExternalStore } from "react";

import { getStudioShortcuts, studioShortcutFor, subscribeStudioShortcuts } from "./studio-command-shortcut";
import { studioShortcutActionName } from "./studio-shortcut-action-name";

import type { StudioShortcutActionId } from "../studio-app-settings";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** `written`은 편집기가 없을 때 적을 처음 키다. 작가가 키를 비웠으면 `undefined`다. */
export function useStudioShortcut(commandId: string, written: string): string | undefined {
  return studioShortcutFor(commandId, useSyncExternalStore(subscribeStudioShortcuts, getStudioShortcuts, getStudioShortcuts), written);
}

/** 이름 뒤에 키를 적는다. 키가 없으면 이름만 남긴다. */
export const nameWithShortcut = (name: string, shortcut: string | undefined) => (shortcut ? `${name} (${shortcut})` : name);

/** 화면 언어에 맞춘 동작 이름. */
export function useShortcutActionName() {
  const t = useT();
  const bt = useBilingual("studio.shortcutActionName");
  return (actionId: StudioShortcutActionId) => studioShortcutActionName(actionId, t, bt);
}
