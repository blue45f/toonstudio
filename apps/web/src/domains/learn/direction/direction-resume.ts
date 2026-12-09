import { directionMode, type DirectionMode } from "./direction-lab-registry";

const RESUME_KEY = "toonstudio:direction:last-lesson";

/** 학습 내용·개인정보 없이 마지막으로 본 공개 강좌 ID만 기억한다. */
export function readDirectionResume(storage: Pick<Storage, "getItem"> | null): DirectionMode | null {
  try { return directionMode(storage?.getItem(RESUME_KEY) ?? ""); }
  catch { return null; }
}

export function rememberDirectionLesson(storage: Pick<Storage, "setItem"> | null, lessonId: string): boolean {
  if (!directionMode(lessonId) || !storage) return false;
  try { storage.setItem(RESUME_KEY, lessonId); return true; }
  catch { return false; }
}

export function directionStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; }
  catch { return null; }
}
