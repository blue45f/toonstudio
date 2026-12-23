import type { StudioShortcutActionId } from "../studio-app-settings";

export type StudioCommandKeyAction = StudioShortcutActionId | "new-layer";

/** 메뉴에는 없고 단축키나 패널로만 쓰던 명령을 다른 곳에서 실행하는 길. 편집기가 열려 있는 동안만 있다. */
let runKey: ((action: StudioCommandKeyAction) => void) | null = null;
const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };

export function installStudioCommandKeys(run: (action: StudioCommandKeyAction) => void): () => void {
  runKey = run;
  notify();
  return () => { if (runKey === run) { runKey = null; notify(); } };
}

export const studioCommandKeys = (): typeof runKey => runKey;

export function subscribeStudioCommandKeys(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
