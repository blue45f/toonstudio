/**
 * 구조 지도 기기 저장 — 서버 저장 구조에 얹기 전까지 이 기기에만 둔다.
 * 읽기·쓰기 실패(용량 초과, 비공개 모드 등)는 조용히 무시하고 편집은 계속된다.
 */
import {
  parseStoryStructureMap,
  serializeStoryStructureMap,
} from "./story-structure-map-io";
import type { StoryStructureMap } from "./story-structure-map-model";

export function storyStructureMapStorageKey(projectId: string): string {
  return `toonstudio:story-structure-map:${projectId}`;
}

export function loadStoryStructureMap(key: string): StoryStructureMap | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? parseStoryStructureMap(raw) : null;
  } catch {
    return null;
  }
}

export function saveStoryStructureMap(key: string, map: StoryStructureMap): void {
  try {
    window.localStorage.setItem(key, serializeStoryStructureMap(map));
  } catch {
    // 저장 실패가 편집을 막으면 안 된다.
  }
}
