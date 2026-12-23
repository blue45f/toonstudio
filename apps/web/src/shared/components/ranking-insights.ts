import type { RankingInsights, RankingResponse } from "./ranking-board-types";

/** 서버가 보내지 않은 신호는 빈 값으로 둔다. 화면은 빈 신호를 지어내지 않고 감춘다. */
export function completeRankingInsights(insights: RankingResponse["insights"]): RankingInsights {
  return {
    topGenres: insights?.topGenres ?? [],
    platformMix: insights?.platformMix ?? [],
    scoreSpread: insights?.scoreSpread ?? null,
    leader: insights?.leader ?? null,
    rising: insights?.rising ?? null,
  };
}
