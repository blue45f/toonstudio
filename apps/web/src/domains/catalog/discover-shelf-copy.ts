import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

import {
  currentKstWeekDay,
  englishWeekDay,
  type DiscoverHomeSnapshot,
  type DiscoverShelfId,
} from "./discover-home";

export interface ShelfCopy {
  readonly eyebrow: string;
  readonly title: string;
  readonly desc: string;
  readonly action: string;
}

type BilingualText = (ko: string, en: string) => string;

/**
 * 레일별 표시 문구. 요일은 스냅샷 생성 시점 값이므로, 방문 시점 KST 요일과 다르면
 * "오늘"이라 부르지 않고 해당 요일 연재로 표기한다(탐색 허브와 홈 요일 레일의 공통 규칙).
 */
export function discoverShelfCopies(
  bt: BilingualText,
  snapshot: DiscoverHomeSnapshot,
): Record<DiscoverShelfId, ShelfCopy> {
  const kstToday = currentKstWeekDay();
  const day = typeof snapshot.todayDay === "string" && snapshot.todayDay.trim().length > 0 ? snapshot.todayDay.trim() : kstToday;
  const isToday = day === kstToday;
  return {
    weekday: {
      eyebrow: "",
      title: isToday
        ? bt("오늘 업데이트되는 웹툰", "Webtoons updating today")
        : formatI18nTemplate(bt("{v0}요일 연재 인기작", "Popular {v0} serials"), { v0: bt(day, englishWeekDay(day)) }),
      desc: bt("연재 중인 웹툰 가운데 많이 보는 작품이에요.", "Popular webtoons that are still running."),
      action: bt("연재 캘린더", "Release calendar"),
    },
    "top-rated": {
      eyebrow: "",
      title: bt("평점 높은 작품", "Highest rated"),
      desc: bt("평점 랭킹에서 위에 있는 작품이에요.", "Stories near the top of the rating ranking."),
      action: bt("평점 랭킹 보기", "Rating ranking"),
    },
    free: {
      eyebrow: "",
      title: bt("무료·기다리면 무료로 시작", "Start free or wait-for-free"),
      desc: bt("무료 또는 기다리면 무료로 볼 수 있는 인기작이에요.", "Popular stories you can start free or wait-for-free."),
      action: bt("무료 작품 더 보기", "More free stories"),
    },
    newest: {
      eyebrow: "",
      title: bt("최근 공개된 작품", "Recently released"),
      desc: bt("공개 연도가 가까운 작품부터 보여 줘요.", "Stories with the most recent release year first."),
      action: bt("탐색에서 더 보기", "More in Explore"),
    },
  };
}
