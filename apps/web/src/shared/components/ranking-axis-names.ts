import type { RankAxis } from "@/shared/lib/ranking";

/** 랭킹 여덟 기준의 영어 이름과 한 줄 뜻, 산식. 한국어는 RANK_AXES가 정본이다. */
export const RANK_AXIS_EN: Readonly<Record<RankAxis, { readonly label: string; readonly desc: string; readonly formula: string }>> = {
  popular: {
    label: "Popular now", desc: "Views, interest and likes combined",
    formula: "(popularity percentile (exponential decay) × reach × confidence × multi-platform + Bayesian adjustment) × series freshness",
  },
  trending: {
    label: "Rising fast", desc: "Titles gaining readers fast",
    formula: "(rank gain×4 + trend×0.4 + popularity percentile×0.5×reach×multi-platform + Bayesian adjustment) × confidence × series freshness",
  },
  favorites: {
    label: "Most loved", desc: "Titles readers bookmark most",
    formula: "log(bookmarks)×14 + log(likes)×4 + Bayesian rating×6",
  },
  rating: {
    label: "Top rated", desc: "Proven by reader ratings",
    formula: "Bayesian rating (C·m = from the catalog distribution) ×20 + log(ratings)×2",
  },
  hidden: {
    label: "Hidden gems", desc: "Highly rated, still under-read",
    formula: "Bayesian rating×22 − log(views)×3.5 + log(ratings)×2",
  },
  binge: {
    label: "Binge-worthy", desc: "Hard to put down once started",
    formula: "binge index + completion rate×0.4",
  },
  completed: {
    label: "Completed", desc: "Finished series to read through",
    formula: "finished bonus + Bayesian rating×12 + completion rate×0.3 (finished titles only)",
  },
  rookie: {
    label: "Rookies", desc: "Recently debuted, rising titles",
    formula: "debut-year weight + trend×0.6 + Bayesian rating×6 (2022 on)",
  },
};
