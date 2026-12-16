import type { SeasonPlan } from "@toonstudio/contracts/production";

import {
  deriveNextEpisodeHandoff,
  type NextEpisodeHandoff,
  type PreviousEpisodePlanLike,
} from "./studio-episode-synopsis";

/** 작품·시즌 경계와 연재 순서를 확인한 뒤 기존 오프닝 인계 모델을 사용한다. */
export function deriveScopedEpisodeOpeningHandoff(
  season: SeasonPlan,
  plans: readonly PreviousEpisodePlanLike[],
  current: PreviousEpisodePlanLike,
): NextEpisodeHandoff {
  if (current.projectId !== season.projectId || current.seasonId !== season.seasonId) {
    return deriveNextEpisodeHandoff(null, [], current);
  }
  const currentIndex = season.episodeOrder.indexOf(current.episodeId);
  const previousPlans = plans.filter((candidate) => {
    if (candidate.projectId !== current.projectId || candidate.seasonId !== current.seasonId
      || candidate.episodeId === current.episodeId) return false;
    if (currentIndex < 0) return candidate.episodeNumber < current.episodeNumber;
    const candidateIndex = season.episodeOrder.indexOf(candidate.episodeId);
    // 순서표에 있는 첫 회차는 번호가 더 작은 후속 회차로 폴백하지 않는다.
    return candidateIndex >= 0 && candidateIndex < currentIndex;
  });
  return deriveNextEpisodeHandoff(season, previousPlans, current);
}
