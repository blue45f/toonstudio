import { readBrowserPreference, writeBrowserPreference, type StorageResolver } from "@/shared/lib/browser-preferences";

import {
  createDefaultShortcutAndDialProfile,
  exportShortcutProfileToJson,
  importShortcutProfileFromJson,
  type StudioShortcutAndDialProfile,
} from "./studio-shortcut-profile-engine";

export const STUDIO_QUICK_DIAL_STORAGE_KEY = "toonstudio.quick-dial.v1";

const browserStorage: StorageResolver = () => (typeof window === "undefined" ? undefined : window.localStorage);

/** 기억한 다이얼 설정. 단축키는 작가 설정이 정본이라 여기서 읽는 값은 쓰지 않는다. */
export function readStudioQuickDialProfile(resolveStorage: StorageResolver = browserStorage): StudioShortcutAndDialProfile {
  const saved = readBrowserPreference(resolveStorage, STUDIO_QUICK_DIAL_STORAGE_KEY);
  const result = saved ? importShortcutProfileFromJson(saved) : null;
  return result?.ok ? result.profile : createDefaultShortcutAndDialProfile();
}

/** 다이얼과 설정 창이 함께 쓴다. 저장이 막힌 브라우저에서는 이번 방문에만 적용한다. */
export function writeStudioQuickDialProfile(
  profile: StudioShortcutAndDialProfile,
  resolveStorage: StorageResolver = browserStorage,
): void {
  const dial = JSON.parse(exportShortcutProfileToJson(profile, { pretty: false })) as Record<string, unknown>;
  delete dial.shortcuts;
  writeBrowserPreference(resolveStorage, STUDIO_QUICK_DIAL_STORAGE_KEY, JSON.stringify(dial));
}
