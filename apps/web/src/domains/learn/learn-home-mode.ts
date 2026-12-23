import { trimTrailingSlashes } from "@/shared/lib/trim-trailing-slashes";

/** 학습 홈의 탭 묶음(오늘·경로·전체 강좌·역량)을 여는 주소 조건. */
export const LEARN_HUB_HASHES: readonly string[] = ["#learn-plan", "#learning-paths", "#learn-library", "#learn-practice", "#learn-mentor", "#learn-roadmap", "#learn-reset"];
export const LEARN_LIBRARY_FILTER_KEYS = ["q", "track", "level", "duration", "status", "skill", "sort"] as const;

/**
 * `/learn` 첫 화면은 장면 한 장과 강의 그림 타일이다. 탭 묶음은 주소가 직접 가리킬 때만 연다
 * (`?view=`, 강좌 필터, 탭 앵커). 나머지 학습 화면은 이 판단과 무관하다.
 */
export function isLearnSceneHome(pathname: string, search: string, hash: string): boolean {
  if ((trimTrailingSlashes(pathname) || "/") !== "/learn") return false;
  const params = new URLSearchParams(search);
  if (params.has("view")) return false;
  if (LEARN_LIBRARY_FILTER_KEYS.some((key) => params.has(key))) return false;
  return !LEARN_HUB_HASHES.includes(hash);
}

/** 강좌 한 편 화면. 셸 메뉴와 공유 단추 줄 없이 실습 칸이 첫 화면을 채운다. */
export function isLearnLessonPath(pathname: string): boolean {
  return (trimTrailingSlashes(pathname) || "/").startsWith("/learn/lessons/");
}

/** 쪽 머리(LearnSceneHead)가 이웃 화면 이름표와 공유 단추를 맡는 화면. 탭 허브와 제작 레시피만 셸 메뉴를 쓴다. */
export function hasLearnSceneHead(pathname: string): boolean {
  const path = trimTrailingSlashes(pathname) || "/";
  return path.startsWith("/learn/") && path !== "/learn/recipes" && !isLearnLessonPath(path);
}
