import { PRODUCTION_SAMPLE_PROJECT_ID } from "./production-sample-journey";

type SampleLesson = "episode-11" | "episode-13";

/** 예시 팀에서만 다른 회차의 원고를 빌리지 않고 해당 회차의 기록을 보여 준다. */
export function sampleLessonForEpisode(isDemo: boolean, projectId: string, episodeId: string): SampleLesson | null {
  if (!isDemo || projectId !== PRODUCTION_SAMPLE_PROJECT_ID) return null;
  return episodeId === "episode-11" || episodeId === "episode-13" ? episodeId : null;
}

