import type { RankingMeta } from "./ranking-board-types";
import type { RankAxis } from "@/shared/lib/ranking";
import type { Title } from "@/shared/lib/types";

import { formatCount } from "@/shared/lib/utils";


// countTo — 정수 스코어 지표(트렌드·몰입·완독률)만 진입 카운트업 대상으로 원시값을 함께 넘긴다.
// 단위 포맷 문자열(1.2만 등)·연도·소수점 평점은 카운트업이 어색하거나 포맷을 깨므로 제외.
export function metricFor(
  axis: RankAxis
): (t: Title) => { label: string; labelEn: string; value: string; countTo?: number; countSuffix?: string } {
  switch (axis) {
    case "trending":
      return (t) => {
        const n = Math.round(t.stats.trendingScore);
        return { label: "트렌드", labelEn: "Trend", value: String(n), countTo: n };
      };
    case "rating":
    case "hidden":
      return (t) => ({ label: "평점", labelEn: "Rating", value: t.stats.ratingAvg.toFixed(1) });
    case "favorites":
      return (t) => ({ label: "관심", labelEn: "Bookmarks", value: formatCount(t.stats.bookmarks) });
    case "binge":
      return (t) => {
        const n = Math.round(t.stats.bingeIndex);
        return { label: "몰입지수", labelEn: "Binge index", value: String(n), countTo: n };
      };
    case "completed":
      return (t) => {
        const n = Math.round(t.stats.completionRate);
        return { label: "완독률", labelEn: "Completion", value: `${n}%`, countTo: n, countSuffix: "%" };
      };
    case "rookie":
      return (t) => ({ label: "데뷔", labelEn: "Debut", value: String(t.releaseYear) });
    case "popular":
    default:
      return (t) => ({ label: "조회", labelEn: "Views", value: formatCount(t.stats.views) });
  }
}

export function formatUpdatedAt(value?: string, lang: "ko" | "en" = "ko") {
  if (!value) return lang === "ko" ? "대기 중" : "pending";
  const locale = lang === "ko" ? "ko-KR" : "en-US";
  return `${new Intl.DateTimeFormat(locale, {
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value))} ${new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value))}`;
}

export function confidenceTone(level?: RankingMeta["reliability"]["level"]) {
  if (level === "high") return "text-good";
  if (level === "medium") return "text-warn";
  return "text-bad";
}
