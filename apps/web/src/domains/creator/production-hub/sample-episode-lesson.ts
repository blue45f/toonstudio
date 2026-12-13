import { PRODUCTION_SAMPLE_PROJECT_ID } from "./production-sample-journey";

type SampleLesson = "episode-11" | "episode-13";

/** 예시 팀에서만 다른 회차의 원고를 빌리지 않고 해당 회차의 기록을 보여 준다. */
export function sampleLessonForEpisode(isDemo: boolean, projectId: string, episodeId: string): SampleLesson | null {
  if (!isDemo || projectId !== PRODUCTION_SAMPLE_PROJECT_ID) return null;
  return episodeId === "episode-11" || episodeId === "episode-13" ? episodeId : null;
}

const SCENES = {
  "episode-11": "/brand/ink-tide/night-mail-11.jpg",
  "episode-13": "/brand/ink-tide/night-mail-13.jpg",
} as const;

/** 돌아온 봉투의 실제 예시 원고와 표지는 12화에서 그대로 사용한다. */
export function sampleEpisodeScene(episodeId: string) {
  return episodeId === "episode-11" || episodeId === "episode-13"
    ? SCENES[episodeId]
    : undefined;
}
